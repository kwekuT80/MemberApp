'use server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { buildSafeAuditEntry, resolveOfficerMaps, type SafeAuditEntry } from '@/lib/utils/auditJournal';
import { getCurrentProfile } from '@/lib/auth/getCurrentProfile';

export type AuditAction = 'payment_amount_change' | 'rate_change' | 'assessment_edit' | 'payment_delete' | 'payment_reclassify_to_dues' | 'payment_reclassify_to_welfare';
export type EntityType = 'payment' | 'rate' | 'assessment';

interface LogEntryParams {
  action: AuditAction;
  entityType: EntityType;
  entityId: string;
  memberId?: string;
  oldValues: Record<string, any>;
  newValues: Record<string, any>;
}

export async function logFinancialChange(params: LogEntryParams) {
  const supabase = await createClient();

  // Get current user from session
  const { data: { user } } = await supabase.auth.getUser();

  const entry = {
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId,
    member_id: params.memberId ?? null,
    old_values: params.oldValues,
    new_values: params.newValues,
    changed_by: user?.id ?? null,
    changed_at: new Date().toISOString(),
  };

  const { error } = await supabase.from('financial_audit_log').insert(entry);
  if (error) throw error;
}

export async function getAuditLog(filters?: {
  action?: string;
  memberId?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
}) {
  const { user, profile } = await getCurrentProfile();
  if (!user || !['registrar', 'financial_registrar', 'super_admin'].includes(profile?.role || '')) {
    throw new Error('Unauthorized');
  }

  const admin = await createAdminClient();

  let query = admin
    .from('financial_audit_log')
    .select(`
      action,
      entity_type,
      member_id,
      old_values,
      new_values,
      changed_by,
      changed_at,
      members:member_id (title, first_name, surname)
    `);

  if (filters?.action) {
    query = query.eq('action', filters.action);
  }
  if (filters?.memberId) {
    query = query.eq('member_id', filters.memberId);
  }
  if (filters?.startDate) {
    query = query.gte('changed_at', filters.startDate);
  }
  if (filters?.endDate) {
    query = query.lte('changed_at', filters.endDate);
  }

  const limit = filters?.limit ?? 100;
  const { data, error } = await query.order('changed_at', { ascending: false }).limit(limit);
  if (error) throw error;
  const rows = data || [];

  const { nameByUserId, nameByEmail } = await resolveOfficerMaps(
    admin,
    rows.map((r: any) => r.changed_by)
  );

  return rows.map((row: any, idx: number): SafeAuditEntry => {
    const m = Array.isArray(row.members) ? row.members[0] : row.members;
    let targetMember = m
      ? `${m.title ? m.title + ' ' : ''}${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim()
      : '—';

    if (targetMember === '—' && row.entity_type === 'rate') {
      const yr = row.new_values?.year ?? row.old_values?.year;
      targetMember = yr ? `${yr} Membership Rates` : 'Annual Membership Rates';
    }

    return buildSafeAuditEntry({
      row,
      index: idx,
      targetMember,
      nameByUserId,
      nameByEmail,
    });
  });
}

export async function getRateAuditLogForYear(year: number): Promise<SafeAuditEntry[]> {
  const entries = await getAuditLog({ action: 'rate_change', limit: 200 });
  return entries.filter(
    e =>
      e.targetMember === `${year} Membership Rates` ||
      e.rateRevertData?.year === year ||
      e.recordedDetails.some(d => d.label === 'Year' && d.value === String(year)) ||
      e.previousDetails.some(d => d.label === 'Year' && d.value === String(year))
  );
}
