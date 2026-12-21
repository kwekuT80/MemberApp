'use server';
import { revalidatePath } from 'next/cache';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { logFinancialChange, getRateAuditLogForYear, type AuditAction, type EntityType } from './auditService';
import { fetchAllPaginated } from '@/lib/supabase/pagination';
import { isSystemMember } from '@/lib/utils/ksji-logic';
import { getCurrentProfile } from '@/lib/auth/getCurrentProfile';
import {
  isVoluntaryDuesPayment,
  computePolicyWarningsSignature,
  type CarryoverSanityReport,
  type CarryoverDriftItem,
  type CarryoverYearPairSummary,
  type ExcludedAssessmentWarning,
  type PolicyAlertsAcknowledgement,
} from '@/lib/utils/carryoverSanity';
import type {
  InfographicAnalyticsData,
  MonthlyCollectionPoint,
  MemberYearBillingDetail,
  AgeDiscountBracketKey,
} from '@/lib/utils/infographicTypes';

function rateEntityUuid(year: number): string {
  const padded = String(Math.max(0, Math.min(9999, Math.trunc(year)))).padStart(4, '0');
  return `00000000-0000-4000-8000-00000000${padded}`;
}

async function assertFinancialOfficer() {
  const { user, profile } = await getCurrentProfile();
  if (!user || !['financial_registrar', 'super_admin'].includes(profile?.role || '')) {
    return null;
  }
  return { user, profile };
}

function getPaymentFields(payment: any) {
  return { amount: payment.amount, month: payment.month, assessment_year: payment.assessment_year };
}

function getFieldDiff<T>(key: keyof T, a: T, b: T): { hasChange: boolean; oldVal: any; newVal: any } {
  const av = a[key];
  const bv = b[key];
  return { hasChange: av !== bv, oldVal: av, newVal: bv };
}

function getRateFields(rate: any) {
  return { regular_rate: rate.regular_rate, social_rate: rate.social_rate, student_rate: rate.student_rate };
}

function getAssessmentFields(assessment: any) {
  return { annual_assessment: assessment.annual_assessment, arrears_brought_forward: assessment.arrears_brought_forward };
}

// ─── Rate Management ───────────────────────────────────────────────────────

export async function getAnnualRates(year: number) {
  const admin = await createAdminClient();
  const { data, error } = await admin
    .from('annual_assessment_rates')
    .select('*')
    .eq('year', year)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveAnnualRates(rates: {
  year: number;
  regular_rate: number;
  social_rate: number;
  student_rate: number;
  change_reason?: string;
}) {
  const auth = await assertFinancialOfficer();
  if (!auth) {
    return { success: false, error: 'Unauthorized: Financial Registrar or Super Admin access required.' };
  }

  const year = Number(rates.year);
  const regularRate = Number(rates.regular_rate);
  const socialRate = Number(rates.social_rate);
  const studentRate = Number(rates.student_rate);

  if (!Number.isInteger(year) || year < 1990 || year > 2100) {
    return { success: false, error: 'Invalid assessment year.' };
  }
  if ([regularRate, socialRate, studentRate].some(v => Number.isNaN(v) || v < 0)) {
    return { success: false, error: 'All membership rates must be valid non-negative numbers.' };
  }

  const admin = await createAdminClient();
  const { data: existing, error: fetchErr } = await admin
    .from('annual_assessment_rates')
    .select('*')
    .eq('year', year)
    .maybeSingle();
  if (fetchErr) return { success: false, error: fetchErr.message };

  if (existing) {
    const unchanged =
      Number(existing.regular_rate) === regularRate &&
      Number(existing.social_rate) === socialRate &&
      Number(existing.student_rate) === studentRate;
    if (unchanged) {
      return { success: true, unchanged: true, data: existing };
    }
  }

  const nowIso = new Date().toISOString();
  const reason =
    (rates.change_reason && rates.change_reason.trim()) ||
    (existing ? 'Rate amendment by Financial Officer' : `Initial ${year} rate configuration`);

  const upsertPayload = {
    year,
    regular_rate: regularRate,
    social_rate: socialRate,
    student_rate: studentRate,
    effective_from: nowIso,
    created_by: auth.user.id,
    change_reason: reason,
    active: true,
  };

  const result = await admin
    .from('annual_assessment_rates')
    .upsert(upsertPayload, { onConflict: 'year' })
    .select()
    .single();
  if (result.error) return { success: false, error: result.error.message };

  const oldValues = existing
    ? {
        year,
        regular_rate: Number(existing.regular_rate),
        social_rate: Number(existing.social_rate),
        student_rate: Number(existing.student_rate),
        change_reason: existing.change_reason || null,
      }
    : {
        year,
        status: 'Not Previously Configured',
      };

  const newValues = {
    year,
    regular_rate: regularRate,
    social_rate: socialRate,
    student_rate: studentRate,
    reason,
  };

  const { error: auditErr } = await admin.from('financial_audit_log').insert({
    action: 'rate_change',
    entity_type: 'rate',
    entity_id: rateEntityUuid(year),
    member_id: null,
    old_values: oldValues,
    new_values: newValues,
    changed_by: auth.user.id,
    changed_at: nowIso,
  });
  if (auditErr) {
    console.error('Rate audit log insert failed:', auditErr);
    return { success: false, error: `Rates saved, but audit logging failed: ${auditErr.message}` };
  }

  revalidatePath('/registrar/financials/rates');
  revalidatePath('/registrar/financials/rates/history');
  revalidatePath('/registrar/financials/audit');

  return { success: true, unchanged: false, data: result.data };
}

export async function revertAnnualRates(params: {
  year: number;
  regularRate: number;
  socialRate: number;
  studentRate: number;
  originalChangedAt?: string;
  reason?: string;
}) {
  const auth = await assertFinancialOfficer();
  if (!auth) {
    return { success: false, error: 'Unauthorized: Financial Registrar or Super Admin access required.' };
  }

  const year = Number(params.year);
  const regularRate = Number(params.regularRate);
  const socialRate = Number(params.socialRate);
  const studentRate = Number(params.studentRate);
  if ([regularRate, socialRate, studentRate].some(v => Number.isNaN(v) || v < 0)) {
    return { success: false, error: 'Invalid rollback rate values.' };
  }

  const admin = await createAdminClient();
  const { data: current } = await admin
    .from('annual_assessment_rates')
    .select('*')
    .eq('year', year)
    .maybeSingle();

  if (
    current &&
    Number(current.regular_rate) === regularRate &&
    Number(current.social_rate) === socialRate &&
    Number(current.student_rate) === studentRate
  ) {
    return { success: false, error: `The ${year} rates are already set to these values.` };
  }

  const nowIso = new Date().toISOString();
  const refDate = params.originalChangedAt
    ? new Date(params.originalChangedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : 'audit record';
  const revertReason =
    (params.reason && params.reason.trim()) || `Reversal of ${year} rate amendment (${refDate})`;

  const result = await admin
    .from('annual_assessment_rates')
    .upsert(
      {
        year,
        regular_rate: regularRate,
        social_rate: socialRate,
        student_rate: studentRate,
        effective_from: nowIso,
        created_by: auth.user.id,
        change_reason: revertReason,
        active: true,
      },
      { onConflict: 'year' }
    )
    .select()
    .single();

  if (result.error) return { success: false, error: result.error.message };

  const oldValues = current
    ? {
        year,
        regular_rate: Number(current.regular_rate),
        social_rate: Number(current.social_rate),
        student_rate: Number(current.student_rate),
        change_reason: current.change_reason || null,
      }
    : { year, status: 'Not Previously Configured' };

  const { error: auditErr } = await admin.from('financial_audit_log').insert({
    action: 'rate_change',
    entity_type: 'rate',
    entity_id: rateEntityUuid(year),
    member_id: null,
    old_values: oldValues,
    new_values: {
      year,
      regular_rate: regularRate,
      social_rate: socialRate,
      student_rate: studentRate,
      reason: revertReason,
    },
    changed_by: auth.user.id,
    changed_at: nowIso,
  });

  if (auditErr) {
    return { success: false, error: `Reverted rates, but failed to record reversal audit log: ${auditErr.message}` };
  }

  revalidatePath('/registrar/financials/rates');
  revalidatePath('/registrar/financials/rates/history');
  revalidatePath('/registrar/financials/audit');

  return { success: true, data: result.data };
}

export async function getRateYearBundle(year: number) {
  const auth = await assertFinancialOfficer();
  if (!auth) {
    return { success: false as const, error: 'Unauthorized' };
  }

  const [rates, assessments, rateAuditLogs] = await Promise.all([
    getAnnualRates(year),
    getAssessmentsForYear(year),
    getRateAuditLogForYear(year),
  ]);

  return {
    success: true as const,
    rates,
    assessments,
    rateAuditLogs,
  };
}

// ─── Age Discount Logic ────────────────────────────────────────────────────

function calcAgeDiscount(birthYear: number | null, assessmentYear: number): number {
  if (!birthYear) return 0;
  const age = assessmentYear - birthYear;
  if (age > 80) return 1.0;    // 100% discount
  if (age > 75) return 0.5;    // 50% discount
  if (age > 70) return 0.25;   // 25% discount
  return 0;
}

function calcBaseRate(
  membershipType: string,
  rates: { regular_rate: number; social_rate: number; student_rate: number }
): number {
  if (membershipType === 'Social') return rates.social_rate;
  if (membershipType === 'Student') return rates.student_rate;
  return rates.regular_rate;
}

// ─── Assessment Generation ─────────────────────────────────────────────────

async function executeAnnualBillGeneration(
  client: any,
  year: number,
  options?: { createMissingOnly?: boolean }
) {
  const { data: rates, error: ratesErr } = await client
    .from('annual_assessment_rates')
    .select('*')
    .eq('year', year)
    .maybeSingle();

  if (ratesErr) throw ratesErr;
  if (!rates) {
    return { missingRates: true as const, count: 0 };
  }

  const members = await fetchAllPaginated((from, to) =>
    client
      .from('members')
      .select('id, first_name, surname, title, date_of_birth, membership_type, status, is_deceased')
      .not('status', 'in', '("Dismissed","Transfer-Out","Deceased","System")')
      .range(from, to)
  );

  const eligibleLivingMembers = (members || []).filter((m: any) => {
    if (m.is_deceased === true) return false;
    const s = String(m.status || '').trim().toLowerCase();
    if (['deceased', 'dismissed', 'transfer-out'].includes(s)) return false;
    if (isSystemMember(m)) return false;
    return true;
  });

  const priorYear = year - 1;
  const [priorAssessments, priorPayments] = await Promise.all([
    fetchAllPaginated((from, to) =>
      client
        .from('financial_assessments')
        .select('member_id, arrears_brought_forward, annual_assessment')
        .eq('year', priorYear)
        .range(from, to)
    ),
    fetchAllPaginated((from, to) =>
      client
        .from('financial_payments')
        .select('member_id, amount, month')
        .eq('assessment_year', priorYear)
        .range(from, to)
    ),
  ]);

  const priorMap: Record<string, number> = {};
  (priorAssessments || []).forEach((a: any) => {
    priorMap[a.member_id] = parseFloat(a.arrears_brought_forward) + parseFloat(a.annual_assessment);
  });
  (priorPayments || []).forEach((p: any) => {
    if (isVoluntaryDuesPayment(p)) return;
    if (priorMap[p.member_id] !== undefined) {
      priorMap[p.member_id] -= parseFloat(p.amount);
    }
  });

  const upsertRows = eligibleLivingMembers.map((m: any) => {
    const birthYear = m.date_of_birth ? new Date(m.date_of_birth).getFullYear() : null;
    const discount = calcAgeDiscount(birthYear, year);
    const baseRate = calcBaseRate(m.membership_type || 'Regular', rates);
    const annualAssessment = parseFloat((baseRate * (1 - discount)).toFixed(2));
    const arrearsBF = parseFloat((priorMap[m.id] ?? 0).toFixed(2));

    return {
      member_id: m.id,
      year,
      arrears_brought_forward: arrearsBF,
      annual_assessment: annualAssessment,
    };
  });

  let rowsToWrite = upsertRows;
  if (options?.createMissingOnly) {
    const existingRows = await fetchAllPaginated((from, to) =>
      client
        .from('financial_assessments')
        .select('member_id')
        .eq('year', year)
        .range(from, to)
    );
    const existingSet = new Set((existingRows || []).map((r: any) => r.member_id));
    rowsToWrite = upsertRows.filter(r => !existingSet.has(r.member_id));
  }

  if (rowsToWrite.length > 0) {
    const { error: upsertErr } = await client
      .from('financial_assessments')
      .upsert(rowsToWrite, {
        onConflict: 'member_id,year',
        ignoreDuplicates: Boolean(options?.createMissingOnly),
      });
    if (upsertErr) throw upsertErr;
  }

  return {
    missingRates: false as const,
    processed: eligibleLivingMembers.length,
    count: rowsToWrite.length,
  };
}

export async function generateAnnualAssessments(year: number) {
  const auth = await assertFinancialOfficer();
  if (!auth) throw new Error('Unauthorized: Financial Registrar or Super Admin access required.');
  const admin = await createAdminClient();
  const res = await executeAnnualBillGeneration(admin, year, { createMissingOnly: false });
  if (res.missingRates) {
    throw new Error('Please set annual rates for ' + year + ' before generating bills.');
  }
  return { count: res.count };
}

export async function runAutomatedBillGenerationCron(year: number) {
  const admin = await createAdminClient();
  try {
    const res = await executeAnnualBillGeneration(admin, year, { createMissingOnly: true });
    if (res.missingRates) {
      await admin.from('bill_generation_log').insert({
        year_generated: year,
        members_processed: 0,
        bills_created: 0,
        status: 'skipped',
        error_message: `No assessment rates configured for ${year} yet.`,
      });
      return {
        success: true,
        skipped: true,
        year,
        message: `Skipped: no annual assessment rates configured for ${year}.`,
      };
    }

    await admin.from('bill_generation_log').insert({
      year_generated: year,
      members_processed: res.processed,
      bills_created: res.count,
      status: 'completed',
      error_message: null,
    });

    return {
      success: true,
      skipped: false,
      year,
      members_processed: res.processed,
      bills_created: res.count,
    };
  } catch (err: any) {
    await admin.from('bill_generation_log').insert({
      year_generated: year,
      members_processed: 0,
      bills_created: 0,
      status: 'failed',
      error_message: err?.message || String(err),
    });
    return {
      success: false,
      year,
      error: err?.message || String(err),
    };
  }
}

// ─── Assessment Viewing & Editing ──────────────────────────────────────────

export async function getAssessmentsForYear(year: number) {
  const supabase = await createClient();

  const [assessmentsRes, activeMembersRes] = await Promise.all([
    fetchAllPaginated((from, to) =>
      supabase
        .from('financial_assessments')
        .select('*, members(id, first_name, surname, title, membership_type, date_of_birth, status, is_deceased)')
        .eq('year', year)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAllPaginated((from, to) =>
      supabase
        .from('members')
        .select('id, first_name, surname, title, membership_type, date_of_birth, status, is_deceased')
        .not('status', 'in', '("Dismissed","Transfer-Out","Deceased")')
        .range(from, to)
    )
  ]);

  const existingMemberIds = new Set((assessmentsRes || []).map((a: any) => a.member_id));
  const missingMembers = (activeMembersRes || []).filter((m: any) => {
    if (m.is_deceased === true) return false;
    const s = String(m.status || '').trim().toLowerCase();
    if (['deceased', 'dismissed', 'transfer-out'].includes(s)) return false;
    if (isSystemMember(m)) return false;
    return !existingMemberIds.has(m.id);
  });

  const syntheticRows = missingMembers.map((m: any) => ({
    id: `unbilled-${m.id}`,
    member_id: m.id,
    year,
    arrears_brought_forward: 0,
    annual_assessment: 0,
    members: m,
    is_unbilled: true,
  }));

  return [...(assessmentsRes || []), ...syntheticRows];
}

export async function updateIndividualAssessment(
  id: string,
  arrears: number,
  annual: number
) {
  const supabase = await createClient();

  // Get existing assessment for diff comparison (audit log)
  const { data: existing } = await supabase
    .from('financial_assessments')
    .select('*')
    .eq('id', id)
    .single();

  const result = await supabase
    .from('financial_assessments')
    .update({ arrears_brought_forward: arrears, annual_assessment: annual })
    .eq('id', id)
    .select()
    .single();
  if (result.error) throw result.error;

  // Log assessment edit for audit trail
  if (existing) {
    const oldFields = getAssessmentFields(existing);
    const newFields = getAssessmentFields({ arrears_brought_forward: arrears, annual_assessment: annual });
    const hasAnyChange = Object.keys(oldFields).some(k => (oldFields as any)[k] !== (newFields as any)[k]);

    if (hasAnyChange) {
      await logFinancialChange({
        action: 'assessment_edit',
        entityType: 'assessment',
        entityId: existing.id,
        memberId: existing.member_id || undefined,
        oldValues: oldFields,
        newValues: newFields,
      });
    }
  }

  return result.data;
}

// ─── Payment Recording ──────────────────────────────────────────────────────

export async function recordPayment(payment: {
  member_id: string;
  assessment_year: number;
  month: string;
  amount: number;
  recorded_by: string;
}) {
  const supabase = await createClient();
  const result = await supabase
    .from('financial_payments')
    .insert(payment)
    .select()
    .single();
  if (result.error) throw result.error;

  // Log new payment for audit trail
  await logFinancialChange({
    action: 'payment_amount_change',
    entityType: 'payment',
    entityId: result.data.id,
    memberId: payment.member_id,
    oldValues: {},
    newValues: getPaymentFields(result.data),
  });

  return result.data;
}

export async function getPaymentsForYear(year: number) {
  const supabase = await createClient();
  return fetchAllPaginated((from, to) =>
    supabase
      .from('financial_payments')
      .select('*, members(first_name, surname, title)')
      .eq('assessment_year', year)
      .order('payment_date', { ascending: false })
      .range(from, to)
  );
}

export async function deletePayment(id: string) {
  const supabase = await createClient();

  // Get payment before deletion for audit log
  const { data: existing } = await supabase
    .from('financial_payments')
    .select('*')
    .eq('id', id)
    .single();

  const { error } = await supabase.from('financial_payments').delete().eq('id', id);
  if (error) throw error;

  // Log deleted payment for audit trail
  if (existing) {
    await logFinancialChange({
      action: 'payment_delete',
      entityType: 'payment',
      entityId: existing.id,
      memberId: existing.member_id || undefined,
      oldValues: getPaymentFields(existing),
      newValues: {},
    });
  }
}

export async function getActiveMembers() {
  const supabase = await createClient();
  const list = await fetchAllPaginated((from, to) =>
    supabase
      .from('members')
      .select('id, first_name, surname, title, membership_type')
      .not('status', 'in', '("Dismissed","Transfer-Out","Deceased")')
      .order('surname')
      .order('first_name')
      .range(from, to)
  );

  return (list || []).filter((m: any) => {
    const full = `${m.title || ''} ${m.first_name || ''} ${m.surname || ''}`.toLowerCase();
    return !full.includes('system account') && !full.includes('operational outflows') && !full.includes('welfare account') && !full.includes('fictitious');
  });
}

// ─── Member Financial Summaries ─────────────────────────────────────────────

export async function getAvailableAssessmentYears(): Promise<number[]> {
  const supabase = await createClient();
  const rows = await fetchAllPaginated((from, to) =>
    supabase
      .from('financial_assessments')
      .select('year')
      .range(from, to)
  );
  const yearSet = new Set<number>([new Date().getFullYear()]);
  for (const r of rows || []) {
    if (r?.year) yearSet.add(Number(r.year));
  }
  return Array.from(yearSet).sort((a, b) => b - a);
}

export async function getAllMemberSummaries(filters?: {
  status?: string;
  search?: string;
  year?: number | 'all';
}) {
  const supabase = await createClient();

  // Paginated query for all financial_payments to compute actual non-voluntary dues paid per member (all years + by year)
  const allPaymentsRows = await fetchAllPaginated((from, to) =>
    supabase
      .from('financial_payments')
      .select('member_id, amount, month, assessment_year')
      .range(from, to)
  );

  const isVoluntaryPayment = (p: any) => {
    const m = String(p.month || '').toLowerCase();
    const type = String(p.payment_type || p.payment_category || '').toLowerCase();
    return m.includes('voluntary') || m.includes('appeal') || m.includes('relief') || m.includes('donation') ||
           type.includes('voluntary') || type.includes('appeal') || type.includes('relief') || type.includes('donation');
  };

  const duesPaidByMember: Record<string, number> = {};
  const duesPaidByMemberYear: Record<string, number> = {};
  for (const p of allPaymentsRows || []) {
    if (!isVoluntaryPayment(p)) {
      const mid = p.member_id;
      const amt = parseFloat(p.amount || 0);
      duesPaidByMember[mid] = (duesPaidByMember[mid] || 0) + amt;
      const yr = Number(p.assessment_year || 0);
      if (yr > 0) {
        const yKey = `${mid}:${yr}`;
        duesPaidByMemberYear[yKey] = (duesPaidByMemberYear[yKey] || 0) + amt;
      }
    }
  }

  // Paginated query for member_financial_summary
  const summaryRows = await fetchAllPaginated((from, to) => {
    let query = supabase.from('member_financial_summary').select('*');
    if (filters?.search) {
      query = query.or(`full_name.ilike.%${filters.search}%,email.ilike.%${filters.search}%`);
    }
    return query.range(from, to);
  });

  // Filter out fictitious operational system accounts from member financial summary views
  const actualSummaryRows = (summaryRows || []).filter((row: any) => {
    const name = (row.full_name || '').toLowerCase();
    return !name.includes('system account') && !name.includes('operational outflows') && !name.includes('welfare account (operational') && !name.includes('commandery welfare account') && !name.includes('fictitious');
  });

  // Paginated query for financial_assessments (includes year, arrears_brought_forward, and annual_assessment)
  const assessmentRows = await fetchAllPaginated((from, to) =>
    supabase
      .from('financial_assessments')
      .select('member_id, year, arrears_brought_forward, annual_assessment')
      .range(from, to)
  );

  // Sum annual_assessment (excluding arrears_brought_forward) per member, plus index per (member, year)
  const annualSumByMember: Record<string, number> = {};
  const assessmentByMemberYear: Record<string, { arrearsBF: number; annualAssessment: number }> = {};
  for (const a of assessmentRows || []) {
    const id = a.member_id;
    const annual = parseFloat(a.annual_assessment || 0);
    const bf = parseFloat(a.arrears_brought_forward || 0);
    annualSumByMember[id] = (annualSumByMember[id] || 0) + annual;
    if (a.year) {
      assessmentByMemberYear[`${id}:${Number(a.year)}`] = {
        arrearsBF: bf,
        annualAssessment: annual,
      };
    }
  }

  // Fetch date_of_birth for members to evaluate Senior 80+ Exemption
  const memberDobRows = await fetchAllPaginated((from, to) =>
    supabase
      .from('members')
      .select('id, date_of_birth')
      .range(from, to)
  );

  const dobMap: Record<string, string | null> = {};
  for (const m of memberDobRows || []) {
    dobMap[m.id] = m.date_of_birth;
  }

  const currentYear = new Date().getFullYear();
  const targetYear = typeof filters?.year === 'number' && !isNaN(filters.year) ? filters.year : null;
  const evalYear = targetYear ?? currentYear;

  // Calculate actual dues paid, net outstanding, and accurate status per member
  const resultRows = actualSummaryRows.map((row: any) => {
    const memberId = row.member_id ?? row.id;
    const isDeceased = row.is_deceased === true || String(row.status || '').toLowerCase() === 'deceased' || Boolean(row.date_of_death);
    const isArchivedInactive = ['dismissed', 'transfer-out', 'transferred'].includes(String(row.status || '').toLowerCase()) || Boolean(row.date_of_dismissal) || Boolean(row.transfer_to);

    const dob = dobMap[memberId] || row.date_of_birth;
    const birthYear = dob ? new Date(dob).getFullYear() : null;
    const age = birthYear ? evalYear - birthYear : 0;
    const isSeniorExempt = age >= 80;

    const yearAss = assessmentByMemberYear[`${memberId}:${evalYear}`];
    const yearArrearsBF = yearAss ? yearAss.arrearsBF : 0;
    const yearAnnualBilled = yearAss ? yearAss.annualAssessment : 0;
    const yearPaid = duesPaidByMemberYear[`${memberId}:${evalYear}`] ?? 0;
    const yearTotalDue = yearArrearsBF + yearAnnualBilled;
    const yearBalance = yearTotalDue - yearPaid;

    let totalAssessed: number;
    let actualDuesPaid: number;
    let netOutstanding: number;
    let annualAssessmentSumForView: number;

    if (targetYear !== null) {
      totalAssessed = yearTotalDue;
      actualDuesPaid = yearPaid;
      netOutstanding = yearBalance;
      annualAssessmentSumForView =
        yearAnnualBilled > 0 || yearArrearsBF > 0 || yearPaid > 0
          ? yearAnnualBilled + Math.max(0, yearArrearsBF)
          : 0;
    } else {
      totalAssessed = parseFloat(row.total_assessed || 0);
      actualDuesPaid = duesPaidByMember[memberId] ?? 0;
      netOutstanding = totalAssessed - actualDuesPaid;
      annualAssessmentSumForView = annualSumByMember[memberId] ?? 0;
    }

    let paymentStatus = 'delinquent';
    if (isDeceased) {
      paymentStatus = 'exempt_deceased';
    } else if (isArchivedInactive) {
      paymentStatus = 'exempt_archived';
    } else if (isSeniorExempt) {
      paymentStatus = 'exempt_senior';
    } else if (
      targetYear !== null
        ? !yearAss && yearPaid <= 0
        : totalAssessed <= 0
    ) {
      paymentStatus = 'unassessed_new';
    } else if (netOutstanding <= 0) {
      paymentStatus = 'fully_paid';
    } else if (actualDuesPaid > 0) {
      paymentStatus = 'partially_paid';
    } else {
      paymentStatus = 'delinquent';
    }

    return {
      ...row,
      date_of_birth: dob,
      age,
      is_senior_exempt: isSeniorExempt,
      selected_year: targetYear ?? 'all',
      statement_year: evalYear,
      arrears_brought_forward: yearArrearsBF,
      annual_assessment: yearAnnualBilled,
      year_total_assessed: yearTotalDue,
      year_paid: yearPaid,
      year_outstanding: yearBalance,
      total_assessed: totalAssessed,
      total_paid: actualDuesPaid,
      outstanding_balance: netOutstanding,
      payment_status: paymentStatus,
      annual_assessment_sum: annualAssessmentSumForView,
    };
  });

  // Apply optional status filter (normalize 'paid' alias to 'fully_paid')
  let finalRows = resultRows;
  if (filters?.status) {
    const normalizedFilter = filters.status === 'paid' ? 'fully_paid' : filters.status;
    finalRows = finalRows.filter((r: any) => r.payment_status === normalizedFilter);
  }

  // Sort by net outstanding balance DESC
  return finalRows.sort((a: any, b: any) => b.outstanding_balance - a.outstanding_balance);
}

export async function getMemberDetailedSummary(memberId: string) {
  const supabase = await createClient();

  const { data: assessments, error: aErr } = await supabase
    .from('financial_assessments')
    .select('*')
    .eq('member_id', memberId)
    .order('year', { ascending: false });

  if (aErr) throw aErr;

  const { data: payments, error: pErr } = await supabase
    .from('financial_payments')
    .select('*')
    .eq('member_id', memberId)
    .order('payment_date', { ascending: true });

  if (pErr) throw pErr;

  const isVoluntaryPayment = (p: any) => {
    const m = String(p.month || '').toLowerCase();
    const type = String(p.payment_type || p.payment_category || '').toLowerCase();
    return m.includes('voluntary') || m.includes('appeal') || m.includes('relief') || m.includes('donation') ||
           type.includes('voluntary') || type.includes('appeal') || type.includes('relief') || type.includes('donation');
  };

  const totalAssessed = (assessments || []).reduce(
    (sum, a) => sum + parseFloat(a.annual_assessment as any || 0) + parseFloat(a.arrears_brought_forward as any || 0),
    0
  );

  const duesPayments = (payments || []).filter(p => !isVoluntaryPayment(p));
  const voluntaryPayments = (payments || []).filter(p => isVoluntaryPayment(p));

  const totalPaid = duesPayments.reduce((sum, p) => sum + parseFloat(p.amount as any || 0), 0);
  const totalVoluntaryPaid = voluntaryPayments.reduce((sum, p) => sum + parseFloat(p.amount as any || 0), 0);

  return {
    assessments: assessments || [],
    payments: duesPayments,
    voluntaryPayments: voluntaryPayments,
    totalAssessed,
    totalPaid,
    totalVoluntaryPaid,
    outstandingBalance: totalAssessed - totalPaid
  };
}

// ─── C1b: Notification Reminder Configuration ──────────────────────────────

export async function getReminderConfig() {
  const supabase = await createClient();
  const { data } = await supabase
    .from('reminder_config')
    .select('*');
  if (!data) return {};

  const config: Record<string, any> = {};
  for (const item of data) {
    config[item.config_key] = item.config_value?.value ?? item.config_value;
  }
  return config;
}

export async function saveReminderConfig(updates: Record<string, any>) {
  const supabase = await createClient();

  // Upsert each key-value pair
  for (const [key, value] of Object.entries(updates)) {
    const payload = {
      config_key: key,
      config_value: JSON.stringify(value),
    };

    await supabase.from('reminder_config').upsert(payload, { onConflict: 'config_key' });
  }
}

export async function getReminderHistory(params?: {
  member_id?: string;
  channel?: string;
  status?: string;
  limit?: number;
}) {
  const supabase = await createClient();

  let query = supabase
    .from('reminder_log')
    .select(`
      *,
      members!inner (first_name, surname)
    `);

  if (params?.member_id) query = query.eq('member_id', params.member_id);
  if (params?.channel) query = query.eq('channel', params.channel);
  if (params?.status) query = query.eq('status', params.status);

  const { data } = await query
    .order('sent_at', { ascending: false })
    .limit(params?.limit || 100);

  return data || [];
}

export async function reclassifyDuesToWelfare(
  financialPaymentId: string,
  payload: {
    periodYear: number;
    periodMonth?: number;
    paymentMethod?: 'cash' | 'mobile_money' | 'bank_transfer' | 'cheque';
    reason?: string;
  }
): Promise<{ success: boolean; error?: string; contributionId?: string }> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    // 1. Fetch the existing financial payment
    const { data: existing, error: fetchErr } = await supabase
      .from('financial_payments')
      .select('*, members:member_id(first_name, surname, title)')
      .eq('id', financialPaymentId)
      .single();

    if (fetchErr || !existing) {
      return { success: false, error: fetchErr?.message || 'Assessment payment record not found' };
    }

    // 2. Insert into welfare_contributions
    const { data: newContrib, error: insertErr } = await supabase
      .from('welfare_contributions')
      .insert({
        member_id: existing.member_id,
        amount: existing.amount,
        payment_date: existing.payment_date || new Date().toISOString(),
        period_year: payload.periodYear,
        period_month: payload.periodMonth || 1,
        payment_method: payload.paymentMethod || 'mobile_money',
        notes: `Reclassified from ${existing.assessment_year} Assessment Dues. ${payload.reason || ''}`.trim(),
        recorded_by: user?.id || existing.recorded_by || null,
      })
      .select()
      .single();

    if (insertErr || !newContrib) {
      return { success: false, error: insertErr?.message || 'Failed to create welfare contribution record' };
    }

    // 3. Delete from financial_payments
    const { error: delErr } = await supabase
      .from('financial_payments')
      .delete()
      .eq('id', financialPaymentId);

    if (delErr) {
      console.error('Warning: Failed to delete source assessment payment after reclassification:', delErr);
    }

    // 4. Log in financial audit log
    await logFinancialChange({
      action: 'payment_reclassify_to_welfare',
      entityType: 'payment',
      entityId: existing.id,
      memberId: existing.member_id,
      oldValues: {
        source_fund: 'Commandery Assessment Dues',
        payment_id: existing.id,
        assessment_year: existing.assessment_year,
        month: existing.month,
        amount: existing.amount,
      },
      newValues: {
        destination_fund: 'Welfare Contribution',
        welfare_contribution_id: newContrib.id,
        period_year: payload.periodYear,
        period_month: payload.periodMonth || 1,
        amount: existing.amount,
        reclassification_reason: payload.reason || 'Miscategorized payment moved from Assessment to Welfare',
      },
    });

    return { success: true, contributionId: newContrib.id };
  } catch (err: any) {
    return { success: false, error: err.message || 'Unexpected server error' };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// DISMISSED MEMBER ARREARS RECOVERY & REINSTATEMENT SERVICES
// ══════════════════════════════════════════════════════════════════════════════

export async function getDismissedMembers() {
  const admin = await createAdminClient();
  const { data, error } = await admin
    .from('members')
    .select('id, first_name, surname, title, membership_type, status')
    .eq('status', 'Dismissed')
    .order('surname');
  if (error) {
    console.error('Error fetching dismissed members:', error);
    return [];
  }
  return data || [];
}

export async function getDismissedMemberIndebtedness(memberId: string) {
  const admin = await createAdminClient();
  const [{ data: assessments }, { data: payments }] = await Promise.all([
    admin.from('financial_assessments').select('*').eq('member_id', memberId).order('year', { ascending: false }),
    admin.from('financial_payments').select('*').eq('member_id', memberId)
  ]);

  const isVoluntaryPayment = (p: any) => {
    const m = (p.month || '').toLowerCase();
    const type = (p.payment_type || '').toLowerCase();
    return (
      m.includes('voluntary') ||
      m.includes('appeal') ||
      m.includes('relief') ||
      m.includes('donation') ||
      type.includes('voluntary') ||
      type.includes('appeal') ||
      type.includes('relief') ||
      type.includes('donation')
    );
  };

  const duesPayments = (payments || []).filter(p => !isVoluntaryPayment(p));
  const totalRecovered = duesPayments.reduce((s, p) => s + Number(p.amount || 0), 0);

  // Configured debt is sum of annual_assessment + arrears_brought_forward across assessment records
  const configuredDebt = (assessments || []).reduce((s, a) => {
    return s + Number(a.annual_assessment || 0) + Number(a.arrears_brought_forward || 0);
  }, 0);

  const isConfigured = configuredDebt > 0;
  const remainingDebt = isConfigured ? Math.max(0, configuredDebt - totalRecovered) : 0;
  const isReinstatementReady = isConfigured && totalRecovered >= configuredDebt;

  return {
    memberId,
    configuredDebt,
    isConfigured,
    totalRecovered,
    remainingDebt,
    isReinstatementReady,
    paymentCount: duesPayments.length,
    payments: duesPayments,
    assessments: assessments || []
  };
}

export async function saveDismissedIndebtedness(memberId: string, amount: number) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Unauthorized. Please sign in.' };

    const admin = await createAdminClient();

    // Check if an assessment record exists
    const { data: existing } = await admin
      .from('financial_assessments')
      .select('*')
      .eq('member_id', memberId)
      .order('year', { ascending: false })
      .limit(1);

    if (existing && existing.length > 0) {
      const target = existing[0];
      const { error } = await admin
        .from('financial_assessments')
        .update({
          arrears_brought_forward: amount,
          annual_assessment: 0
        })
        .eq('id', target.id);
      if (error) return { success: false, error: error.message };
    } else {
      const { error } = await admin
        .from('financial_assessments')
        .insert({
          member_id: memberId,
          year: 2025,
          annual_assessment: 0,
          arrears_brought_forward: amount
        });
      if (error) return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error saving indebtedness' };
  }
}

export async function reinstateDismissedMember(memberId: string, reinstatementDate: string, notes?: string) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Unauthorized. Please sign in.' };

    const admin = await createAdminClient();

    const { data: member, error: memErr } = await admin
      .from('members')
      .update({
        status: 'Active',
        date_of_reinstatement: reinstatementDate
      })
      .eq('id', memberId)
      .select()
      .single();

    if (memErr) return { success: false, error: memErr.message };

    try {
      await admin.from('financial_audit_log').insert({
        action: 'assessment_edit',
        entity_type: 'assessment',
        entity_id: memberId,
        member_id: memberId,
        old_values: { status: 'Dismissed' },
        new_values: { status: 'Active', date_of_reinstatement: reinstatementDate, notes: notes || null },
        changed_by: user.id,
        changed_at: new Date().toISOString()
      });
    } catch (e) {
      console.warn('Audit log write error:', e);
    }

    return { success: true, member };
  } catch (err: any) {
    return { success: false, error: err.message || 'Error reinstating member' };
  }
}

// ─── Automated Carryover Audit Sanity Checker ──────────────────────────────

export async function getCarryoverSanityReport(): Promise<{
  success: boolean;
  report?: CarryoverSanityReport;
  error?: string;
}> {
  const { user, profile } = await getCurrentProfile();
  if (!user || !['registrar', 'financial_registrar', 'super_admin'].includes(profile?.role || '')) {
    return { success: false, error: 'Unauthorized' };
  }

  try {
    const admin = await createAdminClient();
    const [assessments, payments, members] = await Promise.all([
      fetchAllPaginated((from, to) =>
        admin
          .from('financial_assessments')
          .select('member_id, year, arrears_brought_forward, annual_assessment')
          .range(from, to)
      ),
      fetchAllPaginated((from, to) =>
        admin
          .from('financial_payments')
          .select('member_id, assessment_year, amount, month')
          .range(from, to)
      ),
      fetchAllPaginated((from, to) =>
        admin
          .from('members')
          .select('id, title, first_name, surname, status, is_deceased')
          .range(from, to)
      ),
    ]);

    const assByMemberYear = new Map<string, any>();
    const yearsSet = new Set<number>();
    (assessments || []).forEach((a: any) => {
      yearsSet.add(Number(a.year));
      assByMemberYear.set(`${a.member_id}:${a.year}`, a);
    });

    const paidByMemberYear = new Map<string, number>();
    (payments || []).forEach((p: any) => {
      if (isVoluntaryDuesPayment(p)) return;
      const key = `${p.member_id}:${p.assessment_year}`;
      paidByMemberYear.set(key, (paidByMemberYear.get(key) || 0) + Number(p.amount || 0));
    });

    const yearsEvaluated = Array.from(yearsSet).sort((a, b) => a - b);
    const yearPairs: CarryoverYearPairSummary[] = [];
    const drifts: CarryoverDriftItem[] = [];
    let totalMembersChecked = 0;

    for (let i = 0; i < yearsEvaluated.length - 1; i++) {
      const fromYear = yearsEvaluated[i];
      const toYear = yearsEvaluated[i + 1];
      let checkedCount = 0;
      let pairDriftCount = 0;
      let pairAbsDrift = 0;

      for (const m of members || []) {
        const a1 = assByMemberYear.get(`${m.id}:${fromYear}`);
        const a2 = assByMemberYear.get(`${m.id}:${toYear}`);
        if (!a1 || !a2) continue;

        checkedCount++;
        const fromStarting = Number(a1.arrears_brought_forward || 0);
        const fromAssessment = Number(a1.annual_assessment || 0);
        const fromPaid = Number(paidByMemberYear.get(`${m.id}:${fromYear}`) || 0);
        const expectedNextStarting = Number((fromStarting + fromAssessment - fromPaid).toFixed(2));
        const actualNextStarting = Number(Number(a2.arrears_brought_forward || 0).toFixed(2));
        const drift = Number((actualNextStarting - expectedNextStarting).toFixed(2));

        if (Math.abs(drift) >= 0.01) {
          pairDriftCount++;
          pairAbsDrift += Math.abs(drift);
          drifts.push({
            memberId: m.id,
            memberName: `${m.title ? m.title + ' ' : ''}${m.first_name || ''} ${m.surname || ''}`.trim(),
            status: m.status || 'Active',
            fromYear,
            toYear,
            fromStarting,
            fromAssessment,
            fromPaid,
            expectedNextStarting,
            actualNextStarting,
            drift,
          });
        }
      }

      totalMembersChecked += checkedCount;
      yearPairs.push({
        fromYear,
        toYear,
        checkedCount,
        discrepancyCount: pairDriftCount,
        totalAbsoluteDrift: Number(pairAbsDrift.toFixed(2)),
      });
    }

    const excludedMemberWarnings: ExcludedAssessmentWarning[] = [];
    const latestYear = yearsEvaluated[yearsEvaluated.length - 1];
    if (latestYear) {
      for (const m of members || []) {
        const st = String(m.status || '').trim().toLowerCase();
        const isExcluded = m.is_deceased === true || ['deceased', 'dismissed', 'transfer-out'].includes(st);
        if (!isExcluded) continue;
        const latestAss = assByMemberYear.get(`${m.id}:${latestYear}`);
        if (latestAss && Number(latestAss.annual_assessment || 0) > 0) {
          excludedMemberWarnings.push({
            memberName: `${m.title ? m.title + ' ' : ''}${m.first_name || ''} ${m.surname || ''}`.trim(),
            status: m.is_deceased ? 'Deceased' : m.status || 'Excluded',
            year: latestYear,
            annualAssessment: Number(latestAss.annual_assessment || 0),
          });
        }
      }
    }

    const totalAbsoluteDrift = Number(
      drifts.reduce((sum, d) => sum + Math.abs(d.drift), 0).toFixed(2)
    );

    const warningsSignature = computePolicyWarningsSignature(excludedMemberWarnings);
    let policyAlertsAcknowledgement: PolicyAlertsAcknowledgement | null = null;
    if (excludedMemberWarnings.length > 0) {
      const { data: ackRow } = await admin
        .from('reminder_config')
        .select('config_value')
        .eq('config_key', 'carryover_policy_acknowledgement')
        .maybeSingle();

      if (ackRow?.config_value) {
        try {
          const raw =
            typeof ackRow.config_value === 'string'
              ? JSON.parse(ackRow.config_value)
              : ackRow.config_value;
          const parsed = raw?.value ?? raw;
          if (parsed && parsed.signature === warningsSignature) {
            policyAlertsAcknowledgement = parsed as PolicyAlertsAcknowledgement;
          }
        } catch {
          policyAlertsAcknowledgement = null;
        }
      }
    }

    return {
      success: true,
      report: {
        checkedAt: new Date().toISOString(),
        yearsEvaluated,
        yearPairs,
        totalMembersChecked,
        discrepancyCount: drifts.length,
        totalAbsoluteDrift,
        drifts,
        excludedMemberWarnings,
        warningsSignature,
        policyAlertsAcknowledgement,
      },
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error running carryover verification' };
  }
}

export async function acknowledgeCarryoverPolicyAlerts(payload?: {
  note?: string;
}): Promise<{
  success: boolean;
  report?: CarryoverSanityReport;
  error?: string;
}> {
  const { user, profile } = await getCurrentProfile();
  if (!user || !['registrar', 'financial_registrar', 'super_admin'].includes(profile?.role || '')) {
    return { success: false, error: 'Unauthorized: Registrar or Admin role required.' };
  }

  try {
    const current = await getCarryoverSanityReport();
    if (!current.success || !current.report) {
      return { success: false, error: current.error || 'Could not compute carryover report.' };
    }

    const admin = await createAdminClient();
    let actorName = user.email || 'Financial Registrar';
    if (profile?.member_id) {
      const { data: actorMember } = await admin
        .from('members')
        .select('title, first_name, surname')
        .eq('id', profile.member_id)
        .maybeSingle();
      if (actorMember) {
        actorName = `${actorMember.title ? actorMember.title + ' ' : ''}${actorMember.first_name || ''} ${actorMember.surname || ''}`.trim();
      }
    }

    const trimmedNote = payload?.note?.trim() || undefined;
    const ackRecord: PolicyAlertsAcknowledgement = {
      signature: current.report.warningsSignature,
      warningsCount: current.report.excludedMemberWarnings.length,
      acknowledgedById: user.id,
      acknowledgedByName: actorName,
      acknowledgedAt: new Date().toISOString(),
      ...(trimmedNote ? { note: trimmedNote } : {}),
    };

    const { error: upsertErr } = await admin
      .from('reminder_config')
      .upsert(
        {
          config_key: 'carryover_policy_acknowledgement',
          config_value: JSON.stringify(ackRecord),
        },
        { onConflict: 'config_key' }
      );

    if (upsertErr) return { success: false, error: upsertErr.message };

    try {
      await admin.from('financial_audit_log').insert({
        action: 'assessment_edit',
        entity_type: 'assessment',
        entity_id: '00000000-0000-4000-8000-000000000002',
        old_values: { status: 'Unacknowledged Policy Alerts', count: current.report.excludedMemberWarnings.length },
        new_values: {
          event: 'Carryover policy alerts reviewed and okayed',
          acknowledgedBy: actorName,
          alerts: current.report.excludedMemberWarnings.map(w => `${w.memberName} (${w.status}, ${w.year})`),
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
        changed_by: user.id,
        changed_at: ackRecord.acknowledgedAt,
      });
    } catch (e) {
      console.warn('Audit log write error on policy acknowledgement:', e);
    }

    return await getCarryoverSanityReport();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error acknowledging carryover policy alerts' };
  }
}

export async function revokeCarryoverPolicyAcknowledgement(): Promise<{
  success: boolean;
  report?: CarryoverSanityReport;
  error?: string;
}> {
  const { user, profile } = await getCurrentProfile();
  if (!user || !['registrar', 'financial_registrar', 'super_admin'].includes(profile?.role || '')) {
    return { success: false, error: 'Unauthorized' };
  }

  try {
    const admin = await createAdminClient();
    await admin
      .from('reminder_config')
      .delete()
      .eq('config_key', 'carryover_policy_acknowledgement');
    return await getCarryoverSanityReport();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Error revoking acknowledgement' };
  }
}

export async function getInfographicAnalytics(year: number): Promise<InfographicAnalyticsData> {
  const supabase = await createClient();
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const [payments, assessments, rates] = await Promise.all([
    fetchAllPaginated((from, to) =>
      supabase
        .from('financial_payments')
        .select('amount, month, payment_date, assessment_year')
        .eq('assessment_year', year)
        .range(from, to)
    ),
    fetchAllPaginated((from, to) =>
      supabase
        .from('financial_assessments')
        .select('member_id, arrears_brought_forward, annual_assessment, members(date_of_birth, membership_type, status, is_deceased)')
        .eq('year', year)
        .range(from, to)
    ),
    getAnnualRates(year),
  ]);

  const monthTotals = Array.from({ length: 12 }, (_, idx): MonthlyCollectionPoint => ({
    monthNum: idx + 1,
    monthLabel: SHORT_MONTHS[idx],
    amount: 0,
    count: 0,
  }));

  const FULL_MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  (payments || []).forEach((p: any) => {
    if (isVoluntaryDuesPayment(p)) return;
    let mIdx = -1;

    // 1. Always prioritize p.month (matching BreakdownClient normalizeMonth) so batch-dated historical imports keep their ledger month
    if (p.month) {
      const clean = String(p.month).trim().toLowerCase();
      for (let i = 0; i < SHORT_MONTHS.length; i++) {
        if (clean.startsWith(SHORT_MONTHS[i].toLowerCase()) || clean.startsWith(FULL_MONTHS[i].toLowerCase())) {
          mIdx = i;
          break;
        }
      }
      if (mIdx < 0) {
        const parsedNum = parseInt(clean, 10);
        if (!isNaN(parsedNum) && parsedNum >= 1 && parsedNum <= 12) {
          mIdx = parsedNum - 1;
        }
      }
    }

    // 2. Fall back to p.payment_date only when p.month is non-month text (e.g. "Annual Assessment", "Arrears Recovery")
    if (mIdx < 0) {
      const isoMatch = String(p.payment_date || '').match(/^(\d{4})-(\d{2})/);
      if (isoMatch) {
        mIdx = Math.max(0, Math.min(11, Number(isoMatch[2]) - 1));
      } else if (p.payment_date) {
        const dt = new Date(p.payment_date);
        if (!isNaN(dt.getTime())) mIdx = dt.getMonth();
      }
    }

    if (mIdx < 0) mIdx = 0;
    monthTotals[mIdx].amount += Number(p.amount || 0);
    monthTotals[mIdx].count += 1;
  });

  const regRate = Number(rates?.regular_rate ?? 1050);
  const socRate = Number(rates?.social_rate ?? 700);
  const stuRate = Number(rates?.student_rate ?? 350);

  const billingDetails: MemberYearBillingDetail[] = [];
  (assessments || []).forEach((a: any) => {
    const m = Array.isArray(a.members) ? a.members[0] : a.members;
    if (!m || m.is_deceased === true) return;
    const st = String(m.status || '').trim().toLowerCase();
    if (['deceased', 'dismissed', 'transfer-out', 'system'].includes(st)) return;

    const birthYear = m.date_of_birth ? new Date(m.date_of_birth).getFullYear() : null;
    const age = birthYear && !isNaN(birthYear) ? year - birthYear : 0;

    let ageBracket: AgeDiscountBracketKey = 'under_70';
    let discountPct = 0;
    if (age > 80) {
      ageBracket = 'over_80';
      discountPct = 1.0;
    } else if (age > 75) {
      ageBracket = '75_80';
      discountPct = 0.5;
    } else if (age > 70) {
      ageBracket = '70_75';
      discountPct = 0.25;
    }

    const mType = String(m.membership_type || 'Regular');
    const baseRate = mType === 'Social' ? socRate : mType === 'Student' ? stuRate : regRate;
    const annualAss = Number(a.annual_assessment || 0);
    const relief = discountPct > 0 ? Math.max(0, Number((baseRate - annualAss).toFixed(2))) : 0;

    billingDetails.push({
      memberId: a.member_id,
      arrearsBF: Number(a.arrears_brought_forward || 0),
      annualAssessment: annualAss,
      ageBracket,
      discountRelief: relief,
    });
  });

  return {
    year,
    monthlyCollections: monthTotals,
    billingDetails,
  };
}
