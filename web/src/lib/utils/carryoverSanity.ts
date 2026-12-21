export interface CarryoverDriftItem {
  memberId: string;
  memberName: string;
  status: string;
  fromYear: number;
  toYear: number;
  fromStarting: number;
  fromAssessment: number;
  fromPaid: number;
  expectedNextStarting: number;
  actualNextStarting: number;
  drift: number;
}

export interface CarryoverYearPairSummary {
  fromYear: number;
  toYear: number;
  checkedCount: number;
  discrepancyCount: number;
  totalAbsoluteDrift: number;
}

export interface ExcludedAssessmentWarning {
  memberName: string;
  status: string;
  year: number;
  annualAssessment: number;
}

export interface PolicyAlertsAcknowledgement {
  signature: string;
  warningsCount: number;
  acknowledgedById: string;
  acknowledgedByName: string;
  acknowledgedAt: string;
  note?: string;
}

export interface CarryoverSanityReport {
  checkedAt: string;
  yearsEvaluated: number[];
  yearPairs: CarryoverYearPairSummary[];
  totalMembersChecked: number;
  discrepancyCount: number;
  totalAbsoluteDrift: number;
  drifts: CarryoverDriftItem[];
  excludedMemberWarnings: ExcludedAssessmentWarning[];
  warningsSignature: string;
  policyAlertsAcknowledgement: PolicyAlertsAcknowledgement | null;
}

export function computePolicyWarningsSignature(
  warnings: ExcludedAssessmentWarning[]
): string {
  if (!warnings || warnings.length === 0) return 'none';
  return [...warnings]
    .map(w => `${w.year}|${w.memberName}|${w.status}|${Number(w.annualAssessment || 0).toFixed(2)}`)
    .sort()
    .join(';;');
}

export function isVoluntaryDuesPayment(payment: { month?: string | null }): boolean {
  const m = String(payment?.month || '').toLowerCase();
  return (
    m.includes('voluntary') ||
    m.includes('appeal') ||
    m.includes('relief') ||
    m.includes('donation')
  );
}
