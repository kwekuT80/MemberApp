const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface AuditDetailField {
  label: string;
  value: string;
}

export interface SafeAuditEntry {
  key: string;
  action: string;
  changedAt: string;
  targetMember: string;
  executedBy: string;
  summaryLine: string;
  previousDetails: AuditDetailField[];
  recordedDetails: AuditDetailField[];
  reason: string | null;
  rateRevertData?: {
    year: number;
    regularRate: number;
    socialRate: number;
    studentRate: number;
  } | null;
}

const fmtCurrency = (val: number) =>
  `GH₵ ${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtMethod = (m?: string | null) => {
  if (!m) return '—';
  return m
    .replace(/_/g, ' ')
    .replace(/\b\w/g, ch => ch.toUpperCase());
};

const fmtDateOnly = (d?: string | null) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

function formatPeriodList(rows: any[]): string {
  if (!Array.isArray(rows) || rows.length === 0) return '—';
  const labels = rows.map(r => {
    const yr = r.period_year || (r.payment_date ? new Date(r.payment_date).getFullYear() : '');
    let mo = Number(r.period_month);
    if (!mo || mo < 1 || mo > 12) {
      mo = r.payment_date ? new Date(r.payment_date).getMonth() + 1 : 0;
    }
    const moName = mo >= 1 && mo <= 12 ? SHORT_MONTHS[mo - 1] : '';
    return moName ? `${moName} ${yr}` : `${yr}`;
  });
  if (labels.length <= 4) return labels.join(', ');
  return `${labels[0]} – ${labels[labels.length - 1]} (${labels.length} periods)`;
}

function extractSafeFields(obj: any): AuditDetailField[] {
  if (!obj || typeof obj !== 'object') return [];

  // Multi-row batch payloads (e.g. reconciliation add/delete)
  if (Array.isArray(obj.rows) && obj.rows.length > 0) {
    const rows = obj.rows;
    const totalAmt =
      typeof obj.total_added === 'number'
        ? obj.total_added
        : typeof obj.total_removed === 'number'
        ? obj.total_removed
        : typeof obj.total_restored === 'number'
        ? obj.total_restored
        : rows.reduce((s: number, r: any) => s + Number(r.amount || 0), 0);

    const methods = Array.from(new Set(rows.map((r: any) => fmtMethod(r.payment_method)).filter((x: string) => x !== '—')));
    const refs = Array.from(
      new Set(
        rows
          .map((r: any) => (r.reference_no ? String(r.reference_no) : ''))
          .filter(Boolean)
      )
    );
    const notes = Array.from(new Set(rows.map((r: any) => (r.notes ? String(r.notes).trim() : '')).filter(Boolean)));

    const fields: AuditDetailField[] = [
      { label: 'Total Amount', value: `${fmtCurrency(totalAmt)} (${rows.length} ${rows.length === 1 ? 'entry' : 'entries'})` },
      { label: 'Periods Covered', value: formatPeriodList(rows) },
    ];
    if (methods.length > 0) fields.push({ label: 'Payment Method', value: methods.join(', ') });
    if (refs.length > 0) fields.push({ label: 'Reference', value: refs.join(', ') });
    if (notes.length > 0) fields.push({ label: 'Notes', value: notes.join(' | ') });
    return fields;
  }

  const fields: AuditDetailField[] = [];

  if (obj.status) fields.push({ label: 'Status', value: String(obj.status) });
  if (obj.regular_rate !== undefined && obj.regular_rate !== null) {
    fields.push({ label: 'Regular Rate', value: fmtCurrency(Number(obj.regular_rate)) });
  }
  if (obj.social_rate !== undefined && obj.social_rate !== null) {
    fields.push({ label: 'Social Rate', value: fmtCurrency(Number(obj.social_rate)) });
  }
  if (obj.student_rate !== undefined && obj.student_rate !== null) {
    fields.push({ label: 'Student Rate', value: fmtCurrency(Number(obj.student_rate)) });
  }
  if (obj.category_name) fields.push({ label: 'Category', value: String(obj.category_name) });
  if (obj.source_fund) fields.push({ label: 'Source Fund', value: String(obj.source_fund) });
  if (obj.amount !== undefined && obj.amount !== null) fields.push({ label: 'Amount', value: fmtCurrency(Number(obj.amount)) });
  if (obj.opening_arrears !== undefined && obj.opening_arrears !== null) {
    fields.push({ label: 'Pre-2022 Opening Arrears', value: fmtCurrency(Number(obj.opening_arrears)) });
  }
  if (obj.monthly_rate !== undefined && obj.monthly_rate !== null) {
    fields.push({ label: 'Monthly Rate', value: fmtCurrency(Number(obj.monthly_rate)) });
  }
  if (obj.year !== undefined && obj.year !== null) fields.push({ label: 'Year', value: String(obj.year) });
  if (obj.assessment_year !== undefined && obj.assessment_year !== null) {
    fields.push({ label: 'Assessment Year', value: String(obj.assessment_year) });
  }
  if (obj.month) fields.push({ label: 'Period Label', value: String(obj.month) });
  if (obj.period_year) {
    const mo = obj.period_month && obj.period_month >= 1 && obj.period_month <= 12 ? SHORT_MONTHS[obj.period_month - 1] : null;
    fields.push({ label: 'Welfare Period', value: mo ? `${mo} ${obj.period_year}` : String(obj.period_year) });
  }
  if (obj.payment_date) fields.push({ label: 'Payment Date', value: fmtDateOnly(obj.payment_date) });
  if (obj.disbursement_date) fields.push({ label: 'Disbursement Date', value: fmtDateOnly(obj.disbursement_date) });
  if (obj.payment_method) fields.push({ label: 'Method', value: fmtMethod(obj.payment_method) });
  if (obj.reference_no) fields.push({ label: 'Reference', value: String(obj.reference_no) });
  if (obj.annual_assessment !== undefined) {
    fields.push({ label: 'Annual Assessment', value: fmtCurrency(Number(obj.annual_assessment)) });
  }
  if (obj.arrears_brought_forward !== undefined) {
    fields.push({ label: 'Arrears B/F', value: fmtCurrency(Number(obj.arrears_brought_forward)) });
  }
  if (obj.name) fields.push({ label: 'Rule Name', value: String(obj.name) });
  if (obj.default_amount !== undefined) fields.push({ label: 'Default Amount', value: fmtCurrency(Number(obj.default_amount)) });
  if (typeof obj.is_active === 'boolean') fields.push({ label: 'Active', value: obj.is_active ? 'Yes' : 'No' });
  if (obj.notes) fields.push({ label: 'Notes', value: String(obj.notes) });

  return fields;
}

export async function resolveOfficerMaps(supabase: any, userIds: (string | null | undefined)[]) {
  const uniqueIds = Array.from(new Set(userIds.filter((id): id is string => Boolean(id))));
  const nameByUserId = new Map<string, string>();
  const nameByEmail = new Map<string, string>();

  const elevatedRoles = '("super_admin","welfare_treasurer","registrar","financial_registrar")';
  const { data: allProfiles } = await supabase
    .from('profiles')
    .select('id, email, role, member_id')
    .or(
      uniqueIds.length > 0
        ? `role.in.${elevatedRoles},id.in.(${uniqueIds.join(',')})`
        : `role.in.${elevatedRoles}`
    );

  const memberIds = Array.from(
    new Set((allProfiles || []).map((p: any) => p.member_id).filter((id: any): id is string => Boolean(id)))
  );

  const memberNameMap = new Map<string, string>();
  if (memberIds.length > 0) {
    const { data: members } = await supabase
      .from('members')
      .select('id, title, first_name, surname')
      .in('id', memberIds);
    (members || []).forEach((m: any) => {
      const full = `${m.title ? m.title + ' ' : ''}${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim();
      if (full) memberNameMap.set(m.id, full);
    });
  }

  (allProfiles || []).forEach((p: any) => {
    const displayName = (p.member_id && memberNameMap.get(p.member_id)) || p.email || 'Commandery Officer';
    if (p.id) nameByUserId.set(p.id, displayName);
    if (p.email) nameByEmail.set(String(p.email).toLowerCase(), displayName);
  });

  return { nameByUserId, nameByEmail };
}

export function buildSafeAuditEntry(params: {
  row: any;
  index: number;
  targetMember: string;
  nameByUserId: Map<string, string>;
  nameByEmail: Map<string, string>;
}): SafeAuditEntry {
  const { row, index, targetMember, nameByUserId, nameByEmail } = params;
  const oldVal = row.old_values || null;
  const newVal = row.new_values || null;

  let executedBy = 'System Reconciliation';
  if (row.changed_by && nameByUserId.has(row.changed_by)) {
    executedBy = nameByUserId.get(row.changed_by)!;
  } else if (newVal?.updated_by_email && nameByEmail.has(String(newVal.updated_by_email).toLowerCase())) {
    executedBy = nameByEmail.get(String(newVal.updated_by_email).toLowerCase())!;
  } else if (oldVal?.disbursed_by && nameByUserId.has(oldVal.disbursed_by)) {
    executedBy = nameByUserId.get(oldVal.disbursed_by)!;
  }

  const previousDetails = extractSafeFields(oldVal);
  const recordedDetails = extractSafeFields(newVal);
  const reason =
    (newVal?.reason && String(newVal.reason).trim()) ||
    (newVal?.change_reason && String(newVal.change_reason).trim()) ||
    null;

  let rateRevertData: SafeAuditEntry['rateRevertData'] = null;
  if (
    row.action === 'rate_change' &&
    oldVal &&
    typeof oldVal.regular_rate === 'number' &&
    typeof oldVal.social_rate === 'number' &&
    typeof oldVal.student_rate === 'number'
  ) {
    const yr = Number(oldVal.year ?? newVal?.year);
    if (yr >= 1990) {
      rateRevertData = {
        year: yr,
        regularRate: Number(oldVal.regular_rate),
        socialRate: Number(oldVal.social_rate),
        studentRate: Number(oldVal.student_rate),
      };
    }
  }

  // Build concise single-line summary for CSV, Print, and row display
  const summaryParts: string[] = [];
  const primaryList = recordedDetails.length > 0 ? recordedDetails : previousDetails;
  for (const item of primaryList.slice(0, 4)) {
    summaryParts.push(`${item.label}: ${item.value}`);
  }
  if (reason) summaryParts.push(`Reason: ${reason}`);

  return {
    key: `journal-${row.changed_at || index}-${index}`,
    action: row.action,
    changedAt: row.changed_at,
    targetMember,
    executedBy,
    summaryLine: summaryParts.join(' • ') || 'Configuration / ledger update recorded',
    previousDetails,
    recordedDetails,
    reason,
    rateRevertData,
  };
}
