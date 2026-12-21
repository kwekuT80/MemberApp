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

export interface CarryoverSanityReport {
  checkedAt: string;
  yearsEvaluated: number[];
  yearPairs: CarryoverYearPairSummary[];
  totalMembersChecked: number;
  discrepancyCount: number;
  totalAbsoluteDrift: number;
  drifts: CarryoverDriftItem[];
  excludedMemberWarnings: ExcludedAssessmentWarning[];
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
