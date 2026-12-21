export interface MonthlyCollectionPoint {
  monthNum: number;
  monthLabel: string;
  amount: number;
  count: number;
}

export type AgeDiscountBracketKey = 'under_70' | '70_75' | '75_80' | 'over_80';

export interface MemberYearBillingDetail {
  memberId: string;
  arrearsBF: number;
  annualAssessment: number;
  ageBracket: AgeDiscountBracketKey;
  discountRelief: number;
}

export interface InfographicAnalyticsData {
  year: number;
  monthlyCollections: MonthlyCollectionPoint[];
  billingDetails: MemberYearBillingDetail[];
}
