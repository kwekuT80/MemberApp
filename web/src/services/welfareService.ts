'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import {
  calculateExpectedWelfare,
  allocateWelfareArrearsFIFO,
  isEligibleWelfareMember,
} from '@/lib/utils/ksji-logic';
import { fetchAllPaginated } from '@/lib/supabase/pagination';
import { buildSafeAuditEntry, resolveOfficerMaps, type SafeAuditEntry } from '@/lib/utils/auditJournal';
import { 
  WelfareCategory, 
  WelfareContribution, 
  WelfareDisbursement, 
  WelfareAuditEntry, 
  WelfareSummary,
  WelfareContributionRate,
  WelfareArrearsReport,
  WelfareYearlyArrearsItem,
  WelfareMemberArrearsItem
} from '@/types/welfare';


// Helper to log welfare audit trail entries
async function logWelfareAudit(params: {
  action: WelfareAuditEntry['action'];
  entityType: WelfareAuditEntry['entity_type'];
  entityId: string;
  memberId?: string | null;
  oldValues?: Record<string, any> | null;
  newValues?: Record<string, any> | null;
}) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    await supabase.from('welfare_audit_log').insert({
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      member_id: params.memberId || null,
      old_values: params.oldValues || null,
      new_values: params.newValues || null,
      changed_by: user?.id || null,
      changed_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Failed to insert welfare audit log:', err);
  }
}

export async function getAllWelfareContributions() {
  const supabase = await createClient();
  return fetchAllPaginated((from, to) =>
    supabase
      .from('welfare_contributions')
      .select('member_id, amount, period_year, period_month, payment_date')
      .range(from, to)
  );
}

function isMissingOpeningBalanceTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('welfare_opening_balances') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

/**
 * Fetches all pre-2022 brought-forward welfare opening arrears keyed by member_id.
 * Gracefully degrades to empty map if the SQL migration has not yet been applied.
 */
async function fetchWelfareOpeningBalancesMap(supabase: any): Promise<{
  map: Map<string, { openingArrears: number; notes: string | null }>;
  tableMissing: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('welfare_opening_balances')
      .select('member_id, opening_arrears, notes');

    if (error) {
      if (isMissingOpeningBalanceTableError(error)) {
        return { map: new Map(), tableMissing: true };
      }
      console.error('Error loading welfare_opening_balances:', error);
      return { map: new Map(), tableMissing: false };
    }

    const map = new Map<string, { openingArrears: number; notes: string | null }>();
    (data || []).forEach((row: any) => {
      if (row.member_id) {
        map.set(row.member_id, {
          openingArrears: Math.max(0, Number(row.opening_arrears) || 0),
          notes: row.notes || null,
        });
      }
    });
    return { map, tableMissing: false };
  } catch (err) {
    if (isMissingOpeningBalanceTableError(err)) {
      return { map: new Map(), tableMissing: true };
    }
    return { map: new Map(), tableMissing: false };
  }
}

export async function upsertWelfareOpeningBalance(payload: {
  memberId: string;
  openingArrears: number;
  notes?: string;
}): Promise<{ success: boolean; error?: string; tableMissing?: boolean }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: 'Not authenticated.' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, email')
    .eq('id', user.id)
    .single();

  if (!profile || !['super_admin', 'welfare_treasurer', 'registrar', 'financial_registrar'].includes(profile.role)) {
    return { success: false, error: 'Only a Super Admin, Registrar, Financial Registrar, or Welfare Treasurer may edit pre-2022 opening arrears.' };
  }

  const sanitizedAmount = Math.max(0, Number(payload.openingArrears) || 0);

  const { data: existing, error: fetchErr } = await supabase
    .from('welfare_opening_balances')
    .select('*')
    .eq('member_id', payload.memberId)
    .maybeSingle();

  if (fetchErr && isMissingOpeningBalanceTableError(fetchErr)) {
    return {
      success: false,
      tableMissing: true,
      error: 'The welfare_opening_balances table has not been created yet. Run the SQL migration shown on this page in Supabase SQL Editor first.',
    };
  }

  const { error } = await supabase
    .from('welfare_opening_balances')
    .upsert(
      {
        member_id: payload.memberId,
        opening_arrears: sanitizedAmount,
        as_of_year: 2022,
        notes: payload.notes?.trim() || null,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'member_id' }
    );

  if (error) {
    if (isMissingOpeningBalanceTableError(error)) {
      return {
        success: false,
        tableMissing: true,
        error: 'The welfare_opening_balances table has not been created yet. Run the SQL migration shown on this page in Supabase SQL Editor first.',
      };
    }
    return { success: false, error: error.message || 'Failed to save opening balance.' };
  }

  await logWelfareAudit({
    action: 'opening_balance_change',
    entityType: 'welfare_opening_balance',
    entityId: payload.memberId,
    memberId: payload.memberId,
    oldValues: existing
      ? { opening_arrears: existing.opening_arrears, notes: existing.notes }
      : { opening_arrears: 0, notes: null },
    newValues: {
      opening_arrears: sanitizedAmount,
      notes: payload.notes?.trim() || null,
      updated_by_email: profile.email,
    },
  });

  return { success: true };
}

export async function bulkUpsertWelfareOpeningBalances(
  entries: Array<{ memberId: string; openingArrears: number; notes?: string }>
): Promise<{ success: boolean; savedCount: number; error?: string; tableMissing?: boolean }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, savedCount: 0, error: 'Not authenticated.' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, email')
    .eq('id', user.id)
    .single();

  if (!profile || !['super_admin', 'welfare_treasurer', 'registrar', 'financial_registrar'].includes(profile.role)) {
    return { success: false, savedCount: 0, error: 'Insufficient permissions.' };
  }

  if (!entries || entries.length === 0) {
    return { success: true, savedCount: 0 };
  }

  const nowIso = new Date().toISOString();
  const rows = entries.map((e) => ({
    member_id: e.memberId,
    opening_arrears: Math.max(0, Number(e.openingArrears) || 0),
    as_of_year: 2022,
    notes: e.notes?.trim() || null,
    updated_by: user.id,
    updated_at: nowIso,
  }));

  const { error } = await supabase
    .from('welfare_opening_balances')
    .upsert(rows, { onConflict: 'member_id' });

  if (error) {
    if (isMissingOpeningBalanceTableError(error)) {
      return {
        success: false,
        savedCount: 0,
        tableMissing: true,
        error: 'The welfare_opening_balances table has not been created yet. Run the SQL migration first.',
      };
    }
    return { success: false, savedCount: 0, error: error.message || 'Bulk upsert failed.' };
  }

  await logWelfareAudit({
    action: 'opening_balance_change',
    entityType: 'welfare_opening_balance',
    entityId: 'bulk_import',
    newValues: {
      count: rows.length,
      updated_by_email: profile.email,
      total_opening_arrears: rows.reduce((s, r) => s + r.opening_arrears, 0),
    },
  });

  return { success: true, savedCount: rows.length };
}

// 1. Get Welfare Fund Summary Metrics
export async function getWelfareSummary(): Promise<WelfareSummary> {
  const supabase = await createClient();
  const currentYear = new Date().getFullYear();

  // Contributions total (paginated fetch across PostgREST 1000 row cap)
  const contributions = await getAllWelfareContributions();

  // Disbursements total (paginated fetch across PostgREST 1000 row cap)
  const disbursements = await fetchAllPaginated((from, to) =>
    supabase
      .from('welfare_disbursements')
      .select('amount, disbursement_date, category_name')
      .range(from, to)
  );

  // Categories count
  const { count: categoriesCount } = await supabase
    .from('welfare_categories')
    .select('id', { count: 'exact', head: true })
    .eq('is_active', true);

  // Active living members count (excluding Dismissed, Transfer-Out, Deceased - paginated)
  const allMembers = await fetchAllPaginated((from, to) =>
    supabase
      .from('members')
      .select('id, first_name, surname, date_of_birth, date_joined, status, is_deceased')
      .range(from, to)
  );

  const eligibleMembers = (allMembers || []).filter(isEligibleWelfareMember);
  const eligibleMemberIds = new Set(eligibleMembers.map(m => m.id));

  let totalContributions = 0;
  let contributionsThisYear = 0;
  const memberContribMap = new Map<string, number>();

  (contributions || []).forEach(c => {
    const amt = Number(c.amount) || 0;
    totalContributions += amt;
    if (c.period_year === currentYear) {
      contributionsThisYear += amt;
    }
    if (c.member_id && eligibleMemberIds.has(c.member_id)) {
      const prev = memberContribMap.get(c.member_id) || 0;
      memberContribMap.set(c.member_id, prev + amt);
    }
  });

  let totalDisbursements = 0;
  let disbursementsThisYear = 0;
  let totalWelfareBenefits = 0;
  let totalWelfareExpenses = 0;
  let benefitsThisYear = 0;
  let expensesThisYear = 0;

  (disbursements || []).forEach(d => {
    const amt = Number(d.amount) || 0;
    totalDisbursements += amt;
    const year = new Date(d.disbursement_date).getFullYear();
    if (year === currentYear) {
      disbursementsThisYear += amt;
    }

    const catName = (d.category_name || '').toLowerCase();
    const isExpense = catName.includes('operational') ||
      catName.includes('logistics') ||
      catName.includes('printing') ||
      catName.includes('stationery') ||
      catName.includes('bank') ||
      catName.includes('fee') ||
      catName.includes('charge');

    if (isExpense) {
      totalWelfareExpenses += amt;
      if (year === currentYear) expensesThisYear += amt;
    } else {
      totalWelfareBenefits += amt;
      if (year === currentYear) benefitsThisYear += amt;
    }
  });

  // Calculate cumulative arrears for active vs inactive standing using member-specific join dates, earliest ledger appearances & rates
  const currentMonth = new Date().getMonth() + 1;
  const [{ data: ratesData }, { map: openingBalancesMap }] = await Promise.all([
    supabase.from('welfare_contribution_rates').select('year, monthly_rate'),
    fetchWelfareOpeningBalancesMap(supabase),
  ]);
  const ratesMap = new Map<number, number>(
    (ratesData || []).map((r: any) => [r.year, Number(r.monthly_rate)])
  );

  // Determine earliest contribution per member
  const earliestContribMap = new Map<string, { year: number; month: number; payment_date: string | null }>();
  (contributions || []).forEach(c => {
    if (!c.member_id) return;
    const pYear = c.period_year || (c.payment_date ? new Date(c.payment_date).getFullYear() : null);
    const pMonth = c.period_month || (c.payment_date ? new Date(c.payment_date).getMonth() + 1 : 1);
    if (pYear) {
      const existing = earliestContribMap.get(c.member_id);
      if (!existing || pYear < existing.year || (pYear === existing.year && pMonth < existing.month)) {
        earliestContribMap.set(c.member_id, { year: pYear, month: pMonth, payment_date: c.payment_date });
      }
    }
  });

  let activeSubscribers = 0;
  let totalCumulativeArrears = 0;
  let currentYearArrears = 0;
  let pastYearsArrears = 0;
  let membersInArrearsCount = 0;

  // Track member contributions specifically in current year
  const currentYearContribMap = new Map<string, number>();
  (contributions || []).forEach(c => {
    if (!c.member_id) return;
    const pYear = c.period_year || (c.payment_date ? new Date(c.payment_date).getFullYear() : null);
    if (pYear === currentYear) {
      currentYearContribMap.set(c.member_id, (currentYearContribMap.get(c.member_id) || 0) + Number(c.amount));
    }
  });

  eligibleMembers.forEach(m => {
    const totalPaid = memberContribMap.get(m.id) || 0;
    const currentPaid = currentYearContribMap.get(m.id) || 0;
    const earliestContrib = earliestContribMap.get(m.id) || null;
    const openingPre2022Arrears = openingBalancesMap.get(m.id)?.openingArrears || 0;
    const { expectedCumulative, expectedCurrentYear, isSeniorExempt } = calculateExpectedWelfare({
      member: m,
      earliestContribution: earliestContrib,
      ratesMap,
      defaultMonthlyRate: 25.00,
      baseStartYear: 2022,
      currentYear,
      currentMonth,
      openingPre2022Arrears,
    });

    const fifo = allocateWelfareArrearsFIFO({
      expectedCumulative,
      expectedCurrentYear,
      totalPaid,
      currentYearCashPaid: currentPaid,
      isSeniorExempt,
      openingPre2022Arrears,
    });

    const arrears = fifo.cumulativeArrears;
    const curArrears = fifo.currentYearArrears;
    const pastArr = fifo.pastYearsArrears;

    if (isSeniorExempt || arrears <= 75.00) {
      activeSubscribers++;
    }

    if (!isSeniorExempt && arrears > 0) {
      totalCumulativeArrears += arrears;
      currentYearArrears += curArrears;
      pastYearsArrears += pastArr;
      membersInArrearsCount++;
    }
  });

  const totalMembers = eligibleMemberIds.size;
  const inactiveSubscribers = Math.max(0, totalMembers - activeSubscribers);

  return {
    totalContributions,
    totalDisbursements,
    totalWelfareBenefits,
    totalWelfareExpenses,
    netFundBalance: totalContributions - totalDisbursements,
    contributionsThisYear,
    disbursementsThisYear,
    benefitsThisYear,
    expensesThisYear,
    contributingMembersCount: activeSubscribers,
    inactiveMembersCount: inactiveSubscribers,
    totalMembersCount: totalMembers,
    activeCategoriesCount: categoriesCount || 0,
    totalCumulativeArrears,
    currentYearArrears,
    pastYearsArrears,
    membersInArrearsCount,
  };
}


// 2. Welfare Categories CRUD
export async function getWelfareCategories(): Promise<WelfareCategory[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('welfare_categories')
    .select('*')
    .order('name');
  if (error) throw error;
  return data || [];
}

export async function createWelfareCategory(payload: {
  name: string;
  description?: string;
  default_amount: number;
}): Promise<WelfareCategory> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('welfare_categories')
    .insert({
      name: payload.name,
      description: payload.description || null,
      default_amount: payload.default_amount,
      is_active: true,
    })
    .select()
    .single();

  if (error) throw error;

  await logWelfareAudit({
    action: 'category_change',
    entityType: 'welfare_category',
    entityId: data.id,
    newValues: data,
  });

  return data;
}

// 3. Welfare Contributions CRUD
const WELFARE_CONTRIB_LIST_SELECT =
  'id, member_id, amount, payment_date, period_year, period_month, payment_method, reference_no, notes, members:member_id (first_name, surname, title)';

export async function getWelfareContributions(filters?: {
  memberId?: string;
  year?: number;
  limit?: number;
}): Promise<WelfareContribution[]> {
  const supabase = await createClient();

  if (filters?.limit) {
    let query = supabase
      .from('welfare_contributions')
      .select(WELFARE_CONTRIB_LIST_SELECT)
      .order('payment_date', { ascending: false })
      .order('id', { ascending: true });

    if (filters.memberId) query = query.eq('member_id', filters.memberId);
    if (filters.year) query = query.eq('period_year', filters.year);
    query = query.limit(filters.limit);

    const { data, error } = await query;
    if (error) throw error;
    return (data || []) as unknown as WelfareContribution[];
  }

  return fetchAllPaginated<any>((from, to) => {
    let query = supabase
      .from('welfare_contributions')
      .select(WELFARE_CONTRIB_LIST_SELECT)
      .order('payment_date', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);

    if (filters?.memberId) query = query.eq('member_id', filters.memberId);
    if (filters?.year) query = query.eq('period_year', filters.year);
    return query;
  }) as Promise<WelfareContribution[]>;
}

export async function recordWelfareContribution(payload: {
  member_id: string;
  amount: number;
  payment_date: string;
  period_year: number;
  period_month?: number;
  payment_method: 'cash' | 'mobile_money' | 'bank_transfer' | 'cheque';
  reference_no?: string;
  notes?: string;
}): Promise<WelfareContribution> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) throw new Error('Not authenticated.');

  // Validate allowed roles: welfare_treasurer, financial_registrar, registrar, super_admin
  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  const allowedRoles = ['super_admin', 'registrar', 'welfare_treasurer', 'financial_registrar'];
  if (!profile || !allowedRoles.includes(profile.role)) {
    throw new Error('Access denied. Insufficient permissions to record welfare contributions.');
  }

  const admin = await createAdminClient();
  const { data, error } = await admin
    .from('welfare_contributions')
    .insert({
      member_id: payload.member_id,
      amount: payload.amount,
      payment_date: payload.payment_date,
      period_year: payload.period_year,
      period_month: payload.period_month || null,
      payment_method: payload.payment_method,
      reference_no: payload.reference_no || null,
      notes: payload.notes || null,
      recorded_by: user.id,
    })
    .select('*, members:member_id(first_name, surname)')
    .single();

  if (error) throw error;

  await logWelfareAudit({
    action: 'contribution_add',
    entityType: 'welfare_contribution',
    entityId: data.id,
    memberId: payload.member_id,
    newValues: data,
  });

  return data;
}

export async function deleteWelfareContribution(id: string): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) throw new Error('Not authenticated.');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  const allowedRoles = ['super_admin', 'registrar', 'welfare_treasurer', 'financial_registrar'];
  if (!profile || !allowedRoles.includes(profile.role)) {
    throw new Error('Access denied. Insufficient permissions to delete welfare contributions.');
  }

  const admin = await createAdminClient();
  const { data: existing } = await admin
    .from('welfare_contributions')
    .select('*')
    .eq('id', id)
    .single();

  const { error } = await admin
    .from('welfare_contributions')
    .delete()
    .eq('id', id);

  if (error) throw error;

  if (existing) {
    await logWelfareAudit({
      action: 'contribution_delete',
      entityType: 'welfare_contribution',
      entityId: id,
      memberId: existing.member_id,
      oldValues: existing,
    });
  }
}

// 4. Welfare Disbursements CRUD
export async function getWelfareDisbursements(filters?: {
  memberId?: string;
  limit?: number;
  excludeOperational?: boolean;
  onlyOperational?: boolean;
}): Promise<WelfareDisbursement[]> {
  const supabase = await createClient();
  let query = supabase
    .from('welfare_disbursements')
    .select('*, members:member_id (first_name, surname, title, status, is_deceased), profiles:disbursed_by (email)')
    .order('disbursement_date', { ascending: false });

  if (filters?.memberId) {
    query = query.eq('member_id', filters.memberId);
  }

  const { data, error } = await query;
  if (error) throw error;

  let list = data || [];

  if (filters?.excludeOperational) {
    list = list.filter(d => {
      const isSystem = !isEligibleWelfareMember(d.members || {});
      const cat = (d.category_name || '').toLowerCase();
      const isExpense = cat.includes('operational') || 
                        cat.includes('logistics') || 
                        cat.includes('printing') || 
                        cat.includes('stationery') || 
                        cat.includes('bank') || 
                        cat.includes('charge') || 
                        cat.includes('fee');
      return !isSystem && !isExpense;
    });
  }

  if (filters?.onlyOperational) {
    list = list.filter(d => {
      const isSystem = !isEligibleWelfareMember(d.members || {});
      const cat = (d.category_name || '').toLowerCase();
      const isExpense = cat.includes('operational') || 
                        cat.includes('logistics') || 
                        cat.includes('printing') || 
                        cat.includes('stationery') || 
                        cat.includes('bank') || 
                        cat.includes('charge') || 
                        cat.includes('fee');
      return isSystem || isExpense;
    });
  }

  if (filters?.limit) {
    list = list.slice(0, filters.limit);
  }

  return list;
}

export async function recordWelfareDisbursement(payload: {
  member_id: string;
  category_id?: string;
  category_name: string;
  amount: number;
  disbursement_date: string;
  payment_method: 'mobile_money' | 'bank_transfer' | 'cash' | 'cheque';
  reference_no?: string;
  notes?: string;
}): Promise<WelfareDisbursement> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from('welfare_disbursements')
    .insert({
      member_id: payload.member_id,
      category_id: payload.category_id || null,
      category_name: payload.category_name,
      amount: payload.amount,
      disbursement_date: payload.disbursement_date,
      payment_method: payload.payment_method,
      reference_no: payload.reference_no || null,
      notes: payload.notes || null,
      disbursed_by: user?.id || null,
    })
    .select('*, members:member_id(first_name, surname)')
    .single();

  if (error) throw error;

  await logWelfareAudit({
    action: 'disbursement_add',
    entityType: 'welfare_disbursement',
    entityId: data.id,
    memberId: payload.member_id,
    newValues: data,
  });

  return data;
}

export async function deleteWelfareDisbursement(id: string): Promise<void> {
  const supabase = await createClient();

  const { data: existing } = await supabase
    .from('welfare_disbursements')
    .select('*')
    .eq('id', id)
    .single();

  const { error } = await supabase
    .from('welfare_disbursements')
    .delete()
    .eq('id', id);

  if (error) throw error;

  if (existing) {
    await logWelfareAudit({
      action: 'disbursement_delete',
      entityType: 'welfare_disbursement',
      entityId: id,
      memberId: existing.member_id,
      oldValues: existing,
    });
  }
}

// 5. Welfare Audit Log Querying
export async function getWelfareAuditLog(filters?: {
  action?: string;
  memberId?: string;
  limit?: number;
}): Promise<SafeAuditEntry[]> {
  const supabase = await createClient();
  let query = supabase
    .from('welfare_audit_log')
    .select('action, entity_type, member_id, old_values, new_values, changed_by, changed_at, members:member_id (title, first_name, surname)')
    .order('changed_at', { ascending: false });

  if (filters?.action) {
    query = query.eq('action', filters.action);
  }
  if (filters?.memberId) {
    query = query.eq('member_id', filters.memberId);
  }
  const effectiveLimit = filters?.limit ?? 200;
  query = query.limit(effectiveLimit);

  const { data, error } = await query;
  if (error) throw error;
  const rows = data || [];

  const { nameByUserId, nameByEmail } = await resolveOfficerMaps(
    supabase,
    rows.flatMap((r: any) => [r.changed_by, r.old_values?.disbursed_by])
  );

  return rows.map((row: any, idx: number) => {
    const m = Array.isArray(row.members) ? row.members[0] : row.members;
    const targetMember = m
      ? `${m.title ? m.title + ' ' : ''}${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim()
      : row.new_values?.name
      ? String(row.new_values.name)
      : row.action === 'rate_change'
      ? 'Commandery Welfare Rate'
      : 'Commandery Welfare Fund';

    return buildSafeAuditEntry({
      row,
      index: idx,
      targetMember,
      nameByUserId,
      nameByEmail,
    });
  });
}

// 6. Welfare Contribution Rate Settings (monthly rate per year)
export async function getWelfareContributionRate(year: number): Promise<WelfareContributionRate | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('welfare_contribution_rates')
    .select('*')
    .eq('year', year)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function getAllWelfareContributionRates(): Promise<WelfareContributionRate[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('welfare_contribution_rates')
    .select('*')
    .order('year', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function upsertWelfareContributionRate(payload: {
  year: number;
  monthly_rate: number;
  notes?: string;
}): Promise<WelfareContributionRate> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated.');

  // ── Server-side role guard ──────────────────────────────────────
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, email')
    .eq('id', user.id)
    .single();

  if (!profile || !['super_admin', 'welfare_treasurer'].includes(profile.role)) {
    throw new Error('Access denied. Only a Super Administrator or Welfare Treasurer may set welfare contribution rates.');
  }

  // ── Read existing rate so we can record old values in the audit trail ─
  const { data: existing } = await supabase
    .from('welfare_contribution_rates')
    .select('*')
    .eq('year', payload.year)
    .maybeSingle();

  // ── Upsert ──────────────────────────────────────────────────────
  const { data, error } = await supabase
    .from('welfare_contribution_rates')
    .upsert({
      year: payload.year,
      monthly_rate: payload.monthly_rate,
      notes: payload.notes || null,
      set_by: user.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'year' })
    .select()
    .single();

  if (error) throw error;

  // ── Audit trail ─────────────────────────────────────────────────
  await logWelfareAudit({
    action: 'rate_change',
    entityType: 'welfare_rate',
    entityId: String(payload.year),
    oldValues: existing
      ? {
          year: existing.year,
          monthly_rate: existing.monthly_rate,
          annual_equivalent: existing.monthly_rate * 12,
          notes: existing.notes,
        }
      : null,
    newValues: {
      year: payload.year,
      monthly_rate: payload.monthly_rate,
      annual_equivalent: payload.monthly_rate * 12,
      notes: payload.notes || null,
      set_by_email: profile.email,
      set_by_role: profile.role,
      action: existing ? 'amended' : 'created',
    },
  });

  return data;
}


export async function reclassifyWelfareToDues(
  welfareContributionId: string,
  payload: {
    assessmentYear: number;
    month?: string;
    reason?: string;
  }
): Promise<{ success: boolean; error?: string; paymentId?: string }> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    // 1. Fetch the existing welfare contribution
    const { data: existing, error: fetchErr } = await supabase
      .from('welfare_contributions')
      .select('*, members:member_id(first_name, surname, title)')
      .eq('id', welfareContributionId)
      .single();

    if (fetchErr || !existing) {
      return { success: false, error: fetchErr?.message || 'Welfare contribution not found' };
    }

    // 2. Insert into financial_payments (Assessment Dues ledger)
    const { data: newPayment, error: insertErr } = await supabase
      .from('financial_payments')
      .insert({
        member_id: existing.member_id,
        assessment_year: payload.assessmentYear,
        month: payload.month || 'Jan',
        amount: existing.amount,
        payment_date: existing.payment_date,
        recorded_by: user?.id || existing.recorded_by || null,
      })
      .select()
      .single();

    if (insertErr || !newPayment) {
      return { success: false, error: insertErr?.message || 'Failed to create assessment payment record' };
    }

    // 3. Delete from welfare_contributions
    const { error: delErr } = await supabase
      .from('welfare_contributions')
      .delete()
      .eq('id', welfareContributionId);

    if (delErr) {
      console.error('Warning: Failed to delete source welfare record after reclassification:', delErr);
    }

    // 4. Log in financial audit log
    try {
      await supabase.from('financial_audit_log').insert({
        action: 'payment_reclassify_to_dues',
        entity_type: 'payment',
        entity_id: newPayment.id,
        member_id: existing.member_id,
        old_values: {
          source_fund: 'Welfare Contribution',
          welfare_contribution_id: existing.id,
          amount: existing.amount,
          period_year: existing.period_year,
          period_month: existing.period_month,
          payment_method: existing.payment_method,
        },
        new_values: {
          destination_fund: 'Commandery Assessment Dues',
          payment_id: newPayment.id,
          assessment_year: payload.assessmentYear,
          month: payload.month || 'Jan',
          amount: existing.amount,
          reclassification_reason: payload.reason || 'Miscategorized payment moved from Welfare to Assessment',
        },
        changed_by: user?.id || null,
        changed_at: new Date().toISOString(),
      });
    } catch (auditErr) {
      console.error('Audit logging failed for reclassification:', auditErr);
    }

    // 5. Log in welfare audit log
    await logWelfareAudit({
      action: 'contribution_delete',
      entityType: 'welfare_contribution',
      entityId: existing.id,
      memberId: existing.member_id,
      oldValues: existing,
      newValues: {
        reclassified_to_dues: true,
        destination_payment_id: newPayment.id,
        reason: payload.reason || 'Reclassified to Commandery Assessment Dues',
      },
    });

    return { success: true, paymentId: newPayment.id };
  } catch (err: any) {
    return { success: false, error: err.message || 'Unexpected server error' };
  }
}

function computeWelfareArrearsFromData(params: {
  allMembers: any[];
  contributions: any[];
  ratesData: any[];
  openingBalancesMap: Map<string, { openingArrears: number; notes: string | null }>;
  openingBalancesTableMissing: boolean;
}): WelfareArrearsReport {
  const { allMembers, contributions, ratesData, openingBalancesMap, openingBalancesTableMissing } = params;
  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const baseStartYear = 2022;

  const eligibleMembers = (allMembers || []).filter(isEligibleWelfareMember);
  const eligibleMemberIds = new Set(eligibleMembers.map(m => m.id));
  const ratesMap = new Map<number, number>(
    (ratesData || []).map((r: any) => [r.year, Number(r.monthly_rate)])
  );

  // 4. Map contributions per member & per year
  const memberContribMap = new Map<string, number>();
  const memberYearlyContribMap = new Map<string, Map<number, number>>();
  const earliestContribMap = new Map<string, { year: number; month: number; payment_date: string | null }>();

  (contributions || []).forEach(c => {
    if (!c.member_id || !eligibleMemberIds.has(c.member_id)) return;
    const amt = Number(c.amount) || 0;
    const pYear = c.period_year || (c.payment_date ? new Date(c.payment_date).getFullYear() : null);
    const pMonth = c.period_month || (c.payment_date ? new Date(c.payment_date).getMonth() + 1 : 1);

    memberContribMap.set(c.member_id, (memberContribMap.get(c.member_id) || 0) + amt);

    if (pYear) {
      if (!memberYearlyContribMap.has(c.member_id)) {
        memberYearlyContribMap.set(c.member_id, new Map<number, number>());
      }
      const yMap = memberYearlyContribMap.get(c.member_id)!;
      yMap.set(pYear, (yMap.get(pYear) || 0) + amt);

      const existing = earliestContribMap.get(c.member_id);
      if (!existing || pYear < existing.year || (pYear === existing.year && pMonth < existing.month)) {
        earliestContribMap.set(c.member_id, { year: pYear, month: pMonth, payment_date: c.payment_date });
      }
    }
  });

  // 5. Build Member Breakdown
  let totalCumulativeArrears = 0;
  let currentYearArrears = 0;
  let pastYearsArrears = 0;
  let totalPre2022OpeningArrears = 0;
  let totalPre2022RemainingArrears = 0;
  let total2022ToLastArrears = 0;
  let totalExpectedCumulative = 0;
  let totalPaidCumulative = 0;
  let activeSubscribersCount = 0;
  let delinquentCount = 0;
  let seniorExemptCount = 0;

  const memberBreakdown: WelfareMemberArrearsItem[] = eligibleMembers.map(m => {
    const totalPaid = memberContribMap.get(m.id) || 0;
    const earliestContrib = earliestContribMap.get(m.id) || null;
    const openingEntry = openingBalancesMap.get(m.id);
    const openingPre2022Arrears = openingEntry?.openingArrears || 0;

    const {
      expectedCumulative,
      expectedCurrentYear,
      isSeniorExempt,
      effectiveStartYear,
      effectiveStartMonth,
    } = calculateExpectedWelfare({
      member: m,
      earliestContribution: earliestContrib,
      ratesMap,
      defaultMonthlyRate: 25.00,
      baseStartYear,
      currentYear,
      currentMonth,
      openingPre2022Arrears,
    });

    const yearlyMap = memberYearlyContribMap.get(m.id) || new Map<number, number>();
    const currentYearPaid = yearlyMap.get(currentYear) || 0;
    let pre2022LedgerPaid = 0;
    let past2022ToLastLedgerPaid = 0;
    yearlyMap.forEach((yrAmt, yrKey) => {
      if (yrKey < 2022) {
        pre2022LedgerPaid += yrAmt;
      } else if (yrKey >= 2022 && yrKey < currentYear) {
        past2022ToLastLedgerPaid += yrAmt;
      }
    });

    const fifo = allocateWelfareArrearsFIFO({
      expectedCumulative,
      expectedCurrentYear,
      totalPaid,
      currentYearCashPaid: currentYearPaid,
      isSeniorExempt,
      openingPre2022Arrears,
    });

    const pastYearsExpected = fifo.pastYearsExpected;
    const pastYearsPaid = fifo.pastYearsPaid;
    const pastArr = fifo.pastYearsArrears;
    const curArr = fifo.currentYearArrears;
    const cumulativeArrears = fifo.cumulativeArrears;

    const isSubscriber = isSeniorExempt || cumulativeArrears <= 75.00;

    if (isSeniorExempt) {
      seniorExemptCount++;
    } else {
      totalExpectedCumulative += fifo.totalExpectedWithOpening;
      totalPaidCumulative += totalPaid;
      totalCumulativeArrears += cumulativeArrears;
      currentYearArrears += curArr;
      pastYearsArrears += pastArr;
      totalPre2022OpeningArrears += fifo.pre2022OpeningArrears;
      totalPre2022RemainingArrears += fifo.pre2022Arrears;
      total2022ToLastArrears += fifo.past2022ToLastArrears;
      if (cumulativeArrears > 75.00) {
        delinquentCount++;
      }
    }

    if (isSubscriber) {
      activeSubscribersCount++;
    }

    let joinLabel = '2022 (Genesis)';
    if (isSeniorExempt) {
      joinLabel = 'Senior (80+ Exempt)';
    } else if (effectiveStartYear > 2022) {
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      joinLabel = `${monthNames[effectiveStartMonth - 1]} ${effectiveStartYear}`;
    }

    return {
      id: m.id,
      name: `${m.first_name || ''} ${m.surname || ''}`.trim(),
      title: m.title || 'Bro.',
      status: m.status || 'Active',
      dateJoined: m.date_joined || null,
      joinLabel,
      isSeniorExempt,
      effectiveStartYear,
      effectiveStartMonth,
      pastYearsExpected,
      pastYearsPaid,
      pastYearsArrears: pastArr,
      past2022ToLastExpected: fifo.past2022ToLastExpected,
      past2022ToLastPaid: fifo.past2022ToLastPaid,
      past2022ToLastOpeningArrears: fifo.past2022ToLastOpeningArrears,
      past2022ToLastArrears: fifo.past2022ToLastArrears,
      pre2022OpeningArrears: fifo.pre2022OpeningArrears,
      pre2022LedgerPaid,
      past2022ToLastLedgerPaid,
      pre2022AtStartOfYear: fifo.pre2022AtStartOfYear,
      pre2022Paid: fifo.pre2022Paid,
      pre2022Arrears: fifo.pre2022Arrears,
      priorCreditCarriedIn: fifo.priorCreditCarriedIn,
      totalIndebtedness: fifo.totalIndebtedness,
      openingNotes: openingEntry?.notes || null,
      currentYearExpected: expectedCurrentYear,
      currentYearPaid,
      currentYearAppliedToPre2022: fifo.currentYearAppliedToPre2022,
      currentYearAppliedTo2022ToLast: fifo.currentYearAppliedTo2022ToLast,
      currentYearAppliedToPast: fifo.currentYearAppliedToPast,
      currentYearAppliedToCurrent: fifo.currentYearAppliedToCurrent,
      currentYearArrears: curArr,
      totalExpected: fifo.totalExpectedWithOpening,
      totalPaid,
      cumulativeArrears,
      isSubscriber,
    };
  });

  // Sort by surname/name ascending
  memberBreakdown.sort((a, b) => a.name.localeCompare(b.name));

  // 6. Build Yearly Breakdown (2022 to currentYear)
  const yearlyBreakdown: WelfareYearlyArrearsItem[] = [];
  for (let yr = baseStartYear; yr <= currentYear; yr++) {
    const monthlyRate = ratesMap.get(yr) || 25.00;
    const monthsInYear = yr === currentYear ? currentMonth : 12;

    let expectedTotal = 0;
    let collectedTotal = 0;

    eligibleMembers.forEach(m => {
      // Check 80+ senior exemption for that year
      let seniorInYear = false;
      if (m.date_of_birth) {
        const bYear = new Date(m.date_of_birth).getFullYear();
        if (!isNaN(bYear) && (yr - bYear >= 80)) seniorInYear = true;
      }
      if (seniorInYear) return;

      const earliest = earliestContribMap.get(m.id);
      const openingPre2022Arrears = openingBalancesMap.get(m.id)?.openingArrears || 0;
      const { effectiveStartYear, effectiveStartMonth } = calculateExpectedWelfare({
        member: m,
        earliestContribution: earliest,
        ratesMap,
        defaultMonthlyRate: 25.00,
        baseStartYear,
        currentYear: yr,
        currentMonth: monthsInYear,
        openingPre2022Arrears,
      });

      if (yr < effectiveStartYear) {
        // Not a member in this year
        return;
      }

      let activeMonths = monthsInYear;
      if (yr === effectiveStartYear) {
        activeMonths = Math.max(0, monthsInYear - effectiveStartMonth + 1);
      }
      expectedTotal += activeMonths * monthlyRate;

      const yMap = memberYearlyContribMap.get(m.id);
      if (yMap) {
        collectedTotal += yMap.get(yr) || 0;
      }
    });

    const arrearsTotal = Math.max(0, expectedTotal - collectedTotal);
    const complianceRate = expectedTotal > 0 ? Math.min(100, Math.round((collectedTotal / expectedTotal) * 100)) : 100;

    yearlyBreakdown.push({
      year: yr,
      monthlyRate,
      expectedTotal,
      collectedTotal,
      arrearsTotal,
      complianceRate,
    });
  }

  return {
    summary: {
      totalCumulativeArrears,
      currentYearArrears,
      pastYearsArrears,
      total2022ToLastArrears,
      totalPre2022OpeningArrears,
      totalPre2022RemainingArrears,
      totalExpectedCumulative,
      totalPaidCumulative,
      activeSubscribersCount,
      delinquentCount,
      seniorExemptCount,
      totalMembersCount: eligibleMembers.length,
    },
    openingBalancesTableMissing,
    yearlyBreakdown,
    memberBreakdown,
  };
}

export async function getWelfareArrearsDetailedReport(): Promise<WelfareArrearsReport> {
  const supabase = await createClient();

  const [allMembers, contributions, ratesRes, openingRes] = await Promise.all([
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('members')
        .select('id, first_name, surname, title, date_of_birth, date_joined, status, is_deceased, date_of_death, date_of_dismissal, transfer_to')
        .order('surname')
        .range(from, to)
    ),
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('welfare_contributions')
        .select('id, member_id, amount, payment_date, period_year, period_month')
        .range(from, to)
    ),
    supabase.from('welfare_contribution_rates').select('year, monthly_rate'),
    fetchWelfareOpeningBalancesMap(supabase),
  ]);

  return computeWelfareArrearsFromData({
    allMembers,
    contributions,
    ratesData: ratesRes.data || [],
    openingBalancesMap: openingRes.map,
    openingBalancesTableMissing: openingRes.tableMissing,
  });
}

export async function getWelfareBreakdownDataset(options?: { includeArrears?: boolean }) {
  const supabase = await createClient();

  const [members, contributions, disbursements, ratesRes, openingRes] = await Promise.all([
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('members')
        .select('id, title, first_name, other_names, surname, status, is_deceased, date_of_birth, date_joined, date_of_death, date_of_dismissal, transfer_to')
        .order('surname', { ascending: true })
        .order('first_name', { ascending: true })
        .range(from, to)
    ),
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('welfare_contributions')
        .select('id, member_id, amount, payment_date, period_year, period_month, payment_method, reference_no')
        .order('payment_date', { ascending: false })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAllPaginated<any>((from, to) =>
      supabase
        .from('welfare_disbursements')
        .select('id, member_id, category_name, amount, disbursement_date, payment_method, notes')
        .order('disbursement_date', { ascending: false })
        .range(from, to)
    ),
    supabase.from('welfare_contribution_rates').select('id, year, monthly_rate').order('year', { ascending: false }),
    fetchWelfareOpeningBalancesMap(supabase),
  ]);

  const memberNameLookup = new Map<string, { first_name: string; surname: string; title?: string }>();
  (members || []).forEach((m: any) => {
    memberNameLookup.set(m.id, { first_name: m.first_name, surname: m.surname, title: m.title });
  });

  const hydratedDisbursements = (disbursements || []).map((d: any) => ({
    ...d,
    members: d.member_id ? memberNameLookup.get(d.member_id) : undefined,
  }));

  const openingBalances: Array<{ member_id: string; opening_arrears: number; notes: string | null }> = [];
  openingRes.map.forEach((val, memberId) => {
    openingBalances.push({
      member_id: memberId,
      opening_arrears: val.openingArrears,
      notes: val.notes,
    });
  });

  const arrearsReport = options?.includeArrears
    ? computeWelfareArrearsFromData({
        allMembers: members || [],
        contributions: contributions || [],
        ratesData: ratesRes.data || [],
        openingBalancesMap: openingRes.map,
        openingBalancesTableMissing: openingRes.tableMissing,
      })
    : null;

  return {
    members: members || [],
    contributions: contributions || [],
    disbursements: hydratedDisbursements,
    rates: ratesRes.data || [],
    openingBalances,
    arrearsReport,
  };
}