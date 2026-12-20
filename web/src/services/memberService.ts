'use server';
import { createClient } from '@/lib/supabase/server';
import { Member } from '@/types/member';
import {
  isSystemMember,
  getMemberInitiationRecord,
  getMeetingCategory,
  getMeetingCategoryConfig,
  calculateExpectedWelfare,
  allocateWelfareArrearsFIFO,
} from '@/lib/utils/ksji-logic';

const FULL_SELECT = `
  *,
  children(*),
  dependents(*),
  emergency_contacts(*),
  positions(*),
  degrees(*),
  spouse(*),
  military(*),
  uniformed_rank_records(*)
`;

function sanitizeQuery(query = '') { return query.trim().replace(/,/g, ' ').replace(/%/g, ''); }

export async function getMyMember(): Promise<any | null> {
  const supabase = await createClient();
  const { data:{ user } } = await supabase.auth.getUser();
  if (!user) return null;

  // 1. Fetch profile to see if they have a linked member_id
  const { data: profile } = await supabase
    .from('profiles')
    .select('member_id')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.member_id) {
    const { data, error } = await supabase
      .from('members')
      .select(FULL_SELECT)
      .eq('id', profile.member_id)
      .maybeSingle();
    if (!error && data) return data;
  }

  // 2. Fallback to user_id match with limit to avoid PGRST116 multiple rows exception
  const { data, error } = await supabase
    .from('members')
    .select(FULL_SELECT)
    .eq('user_id', user.id)
    .limit(1);

  if (error) throw error;
  return data && data.length > 0 ? data[0] : null;
}

export async function getMemberById(id: string): Promise<any | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('members').select(FULL_SELECT).eq('id', id).maybeSingle();
  if (error) throw error;
  return data || null;
}

export async function searchMembers(query = ''): Promise<Member[]> {
  const supabase = await createClient();
  let builder = supabase.from('members').select('*, children(id), positions(id, position_title, level, date_from, date_to, rank)').order('surname').order('first_name');
  const safeQuery = sanitizeQuery(query);
  if (safeQuery) {
    builder = builder.or(`surname.ilike.%${safeQuery}%,first_name.ilike.%${safeQuery}%,email.ilike.%${safeQuery}%,phone.ilike.%${safeQuery}%,mobile.ilike.%${safeQuery}%`);
  }
  const { data, error } = await builder;
  if (error) throw error;
  const list = (data || []) as Member[];
  return list.filter(m => !isSystemMember(m));
}

export async function getMemberCount(): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from('members')
    .select('*', { count: 'exact', head: true })
    .neq('status', 'System')
    .not('surname', 'ilike', '%Operational Outflows%');
  if (error) throw error;
  return count || 0;
}

/**
 * Fetch members with birthdays today or within the next 7 days.
 * Handles cross-month boundaries (e.g., Dec 30 → Jan 6).
 */
export async function getUpcomingBirthdayMembers(): Promise<Member[]> {
  const supabase = await createClient();
  const today = new Date();
  today.setHours(0, 0, 0, 0); // Crucial: remove time component so 'today' comparisons work correctly
  const currentMonth = today.getMonth() + 1;
  const nextMonth = (currentMonth % 12) + 1;

  // Fetch only active members whose celebration month is within the target window (current or next month)
  let membersData: any[] = [];
  const res = await supabase
    .from('members')
    .select(`
      id, title, first_name, surname, date_of_birth, birth_month, birth_day, status
    `)
    .eq('status', 'Active')
    .neq('status', 'Deceased')
    .in('birth_month', [currentMonth, nextMonth])
    .order('surname');

  if (res.error && (res.error.message?.includes('birth_month') || res.error.message?.includes('birth_day'))) {
    // Fallback if birth_month filter is not supported
    const fallback = await supabase
      .from('members')
      .select(`
        id, title, first_name, surname, date_of_birth, status
      `)
      .not('date_of_birth', 'is', null)
      .eq('status', 'Active')
      .neq('status', 'Deceased')
      .order('surname');
    if (fallback.error) throw fallback.error;
    membersData = fallback.data || [];
  } else if (res.error) {
    throw res.error;
  } else {
    membersData = res.data || [];
  }

  const members = (membersData || []).filter(m => !isSystemMember(m));

  // Helper: extract month & day, strictly prioritizing date_of_birth to prevent any double-counting
  const getBirthdayParts = (m: Member): { month: number; day: number } | null => {
    if (m.date_of_birth) {
      const parts = String(m.date_of_birth).split('-');
      if (parts.length >= 3) {
        const mm = parseInt(parts[1], 10);
        const dd = parseInt(parts[2], 10);
        if (!isNaN(mm) && !isNaN(dd)) return { month: mm, day: dd };
      }
    }
    if (m.birth_month && m.birth_day) {
      return { month: Number(m.birth_month), day: Number(m.birth_day) };
    }
    return null;
  };

  // Helper: days until birthday from today (handles year wrap)
  const daysUntilBirthday = (m: Member): number => {
    const parts = getBirthdayParts(m);
    if (!parts) return -1;
    const { month: bMonth, day: bDay } = parts;

    // Calculate days until this birthday
    let birthdayThisYear = new Date(today.getFullYear(), bMonth - 1, bDay);
    birthdayThisYear.setHours(0, 0, 0, 0);

    if (birthdayThisYear < today) {
      // Birthday already passed this year — check next year
      birthdayThisYear = new Date(today.getFullYear() + 1, bMonth - 1, bDay);
      birthdayThisYear.setHours(0, 0, 0, 0);
    }

    const diffMs = birthdayThisYear.getTime() - today.getTime();
    return Math.floor(diffMs / (1000 * 60 * 60 * 24));
  };

  // Filter: birthday is today OR within next 7 days (deduplicated by member.id)
  const seenIds = new Set<string>();
  const upcoming = members.filter(m => {
    if (!m.id || seenIds.has(m.id)) return false;
    const daysUntil = daysUntilBirthday(m);
    if (daysUntil >= 0 && daysUntil <= 7) {
      seenIds.add(m.id);
      return true;
    }
    return false;
  });

  // Sort by proximity (soonest first)
  upcoming.sort((a, b) => daysUntilBirthday(a) - daysUntilBirthday(b));

  return upcoming as Member[];
}

/**
 * Column-safe save function to prevent database pollution
 */
export async function saveMember(form: any): Promise<Member> {
  const supabase = await createClient();
  
  // Explicitly define the columns to extract from the form object
  const validColumns = [
    'user_id', 'photo_url', 'title', 'surname', 'first_name', 'other_names', 
    'date_of_birth', 'birth_month', 'birth_day', 'birth_town', 'birth_region', 'nationality', 
    'home_town', 'home_region', 'residential_address', 'home_latitude', 'home_longitude', 'postal_address', 
    'phone', 'mobile', 'email', 'fathers_name', 'mothers_name', 
    'marital_status', 'emp_status', 'occupation', 'workplace', 
    'job_status', 'work_address', 'uniform_positions', 'notes', 'date_joined',
    'degree1_place', 'degree23_place', 'degree4_place', 'degree_noble_place',
    'status', 'is_deceased', 'date_of_death', 'burial_date', 'burial_place',
    'transfer_from', 'transfer_to', 'transfer_date',
    'date_of_suspension', 'date_of_dismissal', 'date_of_reinstatement'
  ];

  const payload: any = {};
  validColumns.forEach(col => {
    if (form[col] !== undefined) {
      if (col === 'home_latitude' || col === 'home_longitude') {
        const num = form[col] === '' || form[col] === null ? null : Number(form[col]);
        payload[col] = num !== null && Number.isFinite(num) ? num : null;
      } else {
        payload[col] = (form[col] === '' || form[col] === undefined) ? null : form[col];
      }
    }
  });

  // Guard against double-counting and data drift:
  // If a full date_of_birth is present, automatically sync birth_month and birth_day to match it.
  if (payload.date_of_birth) {
    const parts = String(payload.date_of_birth).split('-');
    if (parts.length === 3) {
      const mm = parseInt(parts[1], 10);
      const dd = parseInt(parts[2], 10);
      if (!isNaN(mm) && !isNaN(dd)) {
        payload.birth_month = mm;
        payload.birth_day = dd;
      }
    }
  } else if (form.birth_month && form.birth_day) {
    payload.birth_month = parseInt(form.birth_month, 10);
    payload.birth_day = parseInt(form.birth_day, 10);
  } else if (form.birth_month === null || form.birth_month === '' || form.birth_day === null || form.birth_day === '') {
    payload.birth_month = null;
    payload.birth_day = null;
  }

  if (form.id) {
    const { data, error } = await supabase.from('members').update(payload).eq('id', form.id).select().single();
    if (error) {
      // Fallback if optional schema columns (birth_month/birth_day or home_latitude/home_longitude) are not yet applied remotely
      const msg = String(error.message || '');
      if (msg.includes('birth_month') || msg.includes('birth_day') || msg.includes('home_latitude') || msg.includes('home_longitude')) {
        const fallbackPayload = { ...payload };
        if (msg.includes('birth_month') || msg.includes('birth_day')) {
          delete fallbackPayload.birth_month;
          delete fallbackPayload.birth_day;
        }
        if (msg.includes('home_latitude') || msg.includes('home_longitude')) {
          delete fallbackPayload.home_latitude;
          delete fallbackPayload.home_longitude;
        }
        const { data: retryData, error: retryError } = await supabase.from('members').update(fallbackPayload).eq('id', form.id).select().single();
        if (retryError) throw retryError;
        return retryData;
      }
      throw error;
    }
    return data;
  } else {
    if (!payload.commandery_id) payload.commandery_id = 'b31c4884-9518-4fdf-bc55-98e3425189cc';
    const { data, error } = await supabase.from('members').insert(payload).select().single();
    if (error) {
      const msg = String(error.message || '');
      if (msg.includes('birth_month') || msg.includes('birth_day') || msg.includes('home_latitude') || msg.includes('home_longitude')) {
        const fallbackPayload = { ...payload };
        if (msg.includes('birth_month') || msg.includes('birth_day')) {
          delete fallbackPayload.birth_month;
          delete fallbackPayload.birth_day;
        }
        if (msg.includes('home_latitude') || msg.includes('home_longitude')) {
          delete fallbackPayload.home_latitude;
          delete fallbackPayload.home_longitude;
        }
        const { data: retryData, error: retryError } = await supabase.from('members').insert(fallbackPayload).select().single();
        if (retryError) throw retryError;
        return retryData;
      }
      throw error;
    }
    return data;
  }
}

export interface PersonalReportData {
  member: any;
  standing: 'In Good Standing' | 'Not In Good Standing' | 'Exempt (Roll of Honor)' | 'Exempt';
  standingReason: string;
  financialStanding: 'In Good Standing' | 'Not In Good Standing' | 'Exempt (Roll of Honor)' | 'Exempt';
  welfareStanding: 'In Good Standing' | 'Not In Good Standing' | 'Exempt (Roll of Honor)' | 'Exempt';
  financial: {
    currentYear: number;
    currentMonth: number;
    benchmarkName: string;
    requiredDuesThreshold: number;
    lastYearArrears: number;
    currentAssessment: number;
    totalAssessed: number;
    paymentsThisYear: number;
    outstandingThisYear: number;
    creditBalance: number;
    netBalance: number;
    yearStatus: string;
    voluntaryPayments: any[];
    totalVoluntaryContributed: number;
  };
  welfare: {
    lastYearBalance: number;
    currentAssessment: number;
    monthlyRate: number;
    contributionsThisYear: number;
    totalContributedAllTime: number;
    totalBenefitsReceived: number;
    totalWelfareAssessed: number;
    welfareOutstanding: number;
    welfareCredit: number;
    contributions?: any[];
    disbursements: any[];
  };
  attendance: {
    totalMeetings: number;
    attendedCount: number;
    excusedCount: number;
    absentCount: number;
    complianceRate: number;
    records: Array<{
      id: string;
      meetingTitle: string;
      meetingDate: string;
      status: string;
      checkInTime?: string;
    }>;
  };
}

export async function getMemberPersonalReport(memberId: string): Promise<PersonalReportData | null> {
  const supabase = await createClient();
  
  const { data: member, error: memberErr } = await supabase
    .from('members')
    .select('*, degrees(*), positions(*)')
    .eq('id', memberId)
    .maybeSingle();

  if (memberErr || !member || isSystemMember(member)) return null;

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1; // 1-12
  const lastYear = currentYear - 1;

  // 1. Dues & Assessments & Voluntary Relief Payments
  const [lastYearAssRes, currYearAssRes, allPaymentsRes] = await Promise.all([
    supabase.from('financial_assessments').select('*').eq('member_id', memberId).eq('year', lastYear).maybeSingle(),
    supabase.from('financial_assessments').select('*').eq('member_id', memberId).eq('year', currentYear).maybeSingle(),
    supabase.from('financial_payments').select('*').eq('member_id', memberId).order('payment_date', { ascending: false })
  ]);

  const lastYearAss = lastYearAssRes.data;
  const currAss = currYearAssRes.data;
  const allPayments = allPaymentsRes.data || [];

  const isVoluntaryPayment = (p: any) => {
    const m = String(p.month || '').toLowerCase();
    const type = String(p.payment_type || p.payment_category || '').toLowerCase();
    return m.includes('voluntary') || m.includes('appeal') || m.includes('relief') || m.includes('donation') ||
           type.includes('voluntary') || type.includes('appeal') || type.includes('relief') || type.includes('donation');
  };

  const currDuesPayments = allPayments.filter(p => Number(p.assessment_year) === currentYear && !isVoluntaryPayment(p));
  const voluntaryPayments = allPayments.filter(p => isVoluntaryPayment(p));
  const totalVoluntaryContributed = voluntaryPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0);

  const isMemberDeceased = member.is_deceased === true || String(member.status || '').toLowerCase() === 'deceased';

  const lastYearArrears = isMemberDeceased ? 0 : (currAss
    ? Number(currAss.arrears_brought_forward || 0)
    : (lastYearAss ? Math.max(0, (Number(lastYearAss.annual_assessment || 0) + Number(lastYearAss.arrears_brought_forward || 0))) : 0));

  const currentAssessment = isMemberDeceased ? 0 : (currAss ? Number(currAss.annual_assessment || 0) : 0);
  const totalAssessed = isMemberDeceased ? 0 : (lastYearArrears + currentAssessment);
  const paymentsThisYear = currDuesPayments.reduce((acc, p) => acc + Number(p.amount || 0), 0);
  const netBalance = isMemberDeceased ? 0 : (totalAssessed - paymentsThisYear); // positive = amount owed, negative = credit balance
  const outstandingThisYear = Math.max(0, netBalance);
  const creditBalance = netBalance < 0 ? Math.abs(netBalance) : 0;

  // Graduated Financial Dues Threshold:
  // Jan 1 - Aug 31 (months 1-8): Must pay 100% of prior arrears + at least 50% of current year assessment
  // Sep 1 - Dec 31 (months 9-12): Must pay 100% of total assessed dues (arrears + full current assessment)
  const isFirstHalf = currentMonth < 9;
  const benchmarkName = isMemberDeceased
    ? 'Exempt (Roll of Honor)'
    : (isFirstHalf ? '1st Half Benchmark (50% current assessment + prior arrears due by Aug 31)' : '2nd Half Benchmark (100% full settlement required by Sept 1)');
  const requiredDuesThreshold = isMemberDeceased ? 0 : (isFirstHalf ? (lastYearArrears + (currentAssessment * 0.5)) : totalAssessed);
  const hasAcceptableFinancialStanding = isMemberDeceased || totalAssessed <= 0 || paymentsThisYear >= requiredDuesThreshold;

  let yearStatus = 'Unpaid';
  if (isMemberDeceased) {
    yearStatus = 'Exempt (Roll of Honor)';
  } else if (creditBalance > 0) {
    yearStatus = 'Credit Balance';
  } else if (paymentsThisYear >= totalAssessed && totalAssessed > 0) {
    yearStatus = 'Fully Paid';
  } else if (paymentsThisYear >= requiredDuesThreshold && isFirstHalf) {
    yearStatus = '50%+ Paid (1st Half Standing)';
  } else if (paymentsThisYear > 0) {
    yearStatus = 'Partially Paid';
  }

  // 2. Welfare Scheme
  const [welfareContribsRes, welfareDisbRes, welfareCatsRes] = await Promise.all([
    supabase.from('welfare_contributions').select('*').eq('member_id', memberId).order('payment_date', { ascending: true }),
    supabase.from('welfare_disbursements').select('*').eq('member_id', memberId).order('disbursement_date', { ascending: false }),
    supabase.from('welfare_categories').select('*')
  ]);

  const welfareContribs = welfareContribsRes.data || [];
  const disbursements = welfareDisbRes.data || [];
  const categories = welfareCatsRes.data || [];

  const categoryMap = new Map(categories.map(c => [c.id, c.name]));
  const formattedDisbursements = disbursements.map(d => ({
    ...d,
    category_name: d.category_name || categoryMap.get(d.category_id) || 'General Benefit'
  }));

  const lastYearWelfareContribs = welfareContribs
    .filter(c => c.period_year === lastYear)
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);
  
  const currYearWelfareContribs = welfareContribs
    .filter(c => c.period_year === currentYear)
    .reduce((sum, c) => sum + Number(c.amount || 0), 0);

  const totalContributedAllTime = welfareContribs.reduce((sum, c) => sum + Number(c.amount || 0), 0);
  const totalBenefitsReceived = disbursements.reduce((sum, d) => sum + Number(d.amount || 0), 0);

  // 2b. Fetch configured welfare contribution rates & pre-2022 opening balance
  const [allRatesRes, openingBalRes] = await Promise.all([
    supabase
      .from('welfare_contribution_rates')
      .select('year, monthly_rate'),
    supabase
      .from('welfare_opening_balances')
      .select('opening_arrears')
      .eq('member_id', memberId)
      .maybeSingle(),
  ]);

  const DEFAULT_MONTHLY_RATE = 25.00;
  const ratesMap = new Map<number, number>(
    (allRatesRes.data || []).map((r: any) => [Number(r.year), Number(r.monthly_rate)])
  );
  const currMonthlyRate = Number(ratesMap.get(currentYear) ?? DEFAULT_MONTHLY_RATE);
  const openingPre2022Arrears = !openingBalRes.error && openingBalRes.data
    ? Math.max(0, Number(openingBalRes.data.opening_arrears) || 0)
    : 0;

  // Earliest welfare ledger entry
  let earliestContribution: { year: number; month?: number | null; payment_date?: string | null } | null = null;
  for (const c of welfareContribs) {
    const pYear = c.period_year || (c.payment_date ? new Date(c.payment_date).getFullYear() : null);
    const pMonth = c.period_month || (c.payment_date ? new Date(c.payment_date).getMonth() + 1 : 1);
    if (pYear) {
      if (
        !earliestContribution ||
        pYear < earliestContribution.year ||
        (pYear === earliestContribution.year && pMonth < (earliestContribution.month || 1))
      ) {
        earliestContribution = { year: pYear, month: pMonth, payment_date: c.payment_date };
      }
    }
  }

  // Annual (12-month) & pro-rata (up to currentMonth) cumulative calculations using FIFO + pre-2022 balance
  const annualWelfare = calculateExpectedWelfare({
    member,
    earliestContribution,
    ratesMap,
    defaultMonthlyRate: DEFAULT_MONTHLY_RATE,
    baseStartYear: 2022,
    currentYear,
    currentMonth: 12,
    openingPre2022Arrears,
  });

  const proRataWelfare = calculateExpectedWelfare({
    member,
    earliestContribution,
    ratesMap,
    defaultMonthlyRate: DEFAULT_MONTHLY_RATE,
    baseStartYear: 2022,
    currentYear,
    currentMonth,
    openingPre2022Arrears,
  });

  const isSeniorExempt = annualWelfare.isSeniorExempt;
  const isWelfareExempt = isMemberDeceased || isSeniorExempt;

  const annualFifo = allocateWelfareArrearsFIFO({
    expectedCumulative: annualWelfare.expectedCumulative,
    expectedCurrentYear: annualWelfare.expectedCurrentYear,
    totalPaid: totalContributedAllTime,
    currentYearCashPaid: currYearWelfareContribs,
    isSeniorExempt: isWelfareExempt,
    openingPre2022Arrears,
  });

  const proRataFifo = allocateWelfareArrearsFIFO({
    expectedCumulative: proRataWelfare.expectedCumulative,
    expectedCurrentYear: proRataWelfare.expectedCurrentYear,
    totalPaid: totalContributedAllTime,
    currentYearCashPaid: currYearWelfareContribs,
    isSeniorExempt: isWelfareExempt,
    openingPre2022Arrears,
  });

  const lastYearWelfareBalance = annualFifo.pastYearsArrears;
  const currentWelfareAssessment = annualWelfare.expectedCurrentYear;
  const totalWelfareAssessed = isWelfareExempt ? 0 : annualFifo.totalExpectedWithOpening;
  const netWelfareBalance = isWelfareExempt ? 0 : (totalWelfareAssessed - totalContributedAllTime);
  const welfareOutstanding = isWelfareExempt ? 0 : Math.max(0, netWelfareBalance);
  const welfareCredit = isWelfareExempt ? 0 : (netWelfareBalance < 0 ? Math.abs(netWelfareBalance) : 0);

  // Monthly Welfare Standing: Members remain in Good Standing if unpaid welfare dues do not exceed 3 months (GH₵ 75.00)
  const MAX_ALLOWED_WELFARE_ARREARS_MONTHS = 3;
  const maxAllowedWelfareArrears = currMonthlyRate * MAX_ALLOWED_WELFARE_ARREARS_MONTHS;

  // Pro-rata FIFO arrears across Pre-2022 + 2022-lastYear + current year up to currentMonth
  const currentProRataArrears = isWelfareExempt ? 0 : proRataFifo.cumulativeArrears;
  const hasAcceptableWelfareStanding = isWelfareExempt ? true : currentProRataArrears <= maxAllowedWelfareArrears;

  // 3. Binary Standing Calculation (Financial & Welfare & Overall)
  const isMemberActive = member.status === 'Active' && !isMemberDeceased;

  let financialStanding: 'In Good Standing' | 'Not In Good Standing' | 'Exempt (Roll of Honor)' | 'Exempt' = (isSeniorExempt || (isMemberActive && hasAcceptableFinancialStanding))
    ? (isSeniorExempt ? 'Exempt' : 'In Good Standing')
    : 'Not In Good Standing';

  let welfareStanding: 'In Good Standing' | 'Not In Good Standing' | 'Exempt (Roll of Honor)' | 'Exempt' = (isSeniorExempt || (isMemberActive && hasAcceptableWelfareStanding))
    ? (isSeniorExempt ? 'Exempt' : 'In Good Standing')
    : 'Not In Good Standing';

  let standing: 'In Good Standing' | 'Not In Good Standing' | 'Exempt (Roll of Honor)' | 'Exempt' = (isMemberActive && (hasAcceptableFinancialStanding || isSeniorExempt) && (hasAcceptableWelfareStanding || isSeniorExempt))
    ? 'In Good Standing'
    : 'Not In Good Standing';

  let standingReason = 'All financial dues, welfare contributions, and membership requirements are fully satisfied for the current period.';

  if (isMemberDeceased) {
    financialStanding = 'Exempt (Roll of Honor)';
    welfareStanding = 'Exempt (Roll of Honor)';
    standing = 'Exempt (Roll of Honor)';
    standingReason = 'Member is deceased and permanently archived on the Roll of Honor. Financial dues assessments, welfare contribution obligations, and standing evaluations are permanently retired.';
  } else if (isSeniorExempt) {
    financialStanding = 'Exempt';
    welfareStanding = 'Exempt';
    standing = 'In Good Standing';
    standingReason = 'Member is 80+ years of age and holds constitutional exemption from annual assessment dues and welfare contributions.';
  } else if (!isMemberActive) {
    financialStanding = 'Exempt';
    welfareStanding = 'Exempt';
    standing = 'Exempt';
    standingReason = `Member record is currently inactive (${member.status}). Standing evaluation is disengaged.`;
  } else {
    const financialReasonText = isFirstHalf
      ? `Member has paid GH₵ ${paymentsThisYear.toLocaleString('en-US', { minimumFractionDigits: 2 })} of GH₵ ${requiredDuesThreshold.toLocaleString('en-US', { minimumFractionDigits: 2 })} required for 1st Half standing (50% threshold of GH₵ ${(currentAssessment * 0.5).toLocaleString('en-US', { minimumFractionDigits: 2 })} plus prior arrears due by Aug 31).`
      : `Member has an outstanding dues balance of GH₵ ${outstandingThisYear.toLocaleString('en-US', { minimumFractionDigits: 2 })} for the ${currentYear} period (100% full payment required by Sept 1).`;

    const welfareReasonText = `Member has an outstanding welfare contribution balance of GH₵ ${currentProRataArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}, which exceeds the allowable ${MAX_ALLOWED_WELFARE_ARREARS_MONTHS}-month grace threshold.`;

    if (financialStanding === 'Not In Good Standing' && welfareStanding === 'Not In Good Standing') {
      standingReason = `${financialReasonText} Additionally, ${welfareReasonText}`;
    } else if (financialStanding === 'Not In Good Standing') {
      standingReason = financialReasonText;
    } else if (welfareStanding === 'Not In Good Standing') {
      standingReason = welfareReasonText;
    }
  }

  // 4. Meeting Attendance & Compliance Statistics
  let totalMeetings = 0;
  let attendedCount = 0;
  let excusedCount = 0;
  let absentCount = 0;
  let complianceRate = 100;
  let attendanceRecords: any[] = [];

  if (member.commandery_id) {
    const startOfYear = `${currentYear}-01-01`;
    const endOfYear = `${currentYear}-12-31`;

    const [meetingsRes, checkInsRes, excusesRes] = await Promise.all([
      supabase.from('meetings').select('*').eq('commandery_id', member.commandery_id).gte('date', startOfYear).lte('date', endOfYear).order('date', { ascending: false }),
      supabase.from('attendance').select('*').eq('member_id', memberId),
      supabase.from('absence_requests').select('*').eq('member_id', memberId)
    ]);

    const meetingsList = meetingsRes.data || [];
    const checkInsList = checkInsRes.data || [];
    const excusesList = excusesRes.data || [];

    const now = Date.now();
    const joinDay = member.date_joined ? String(member.date_joined).substring(0, 10) : '';
    const deathDay = member.date_of_death ? String(member.date_of_death).substring(0, 10) : '';

    // Only count meetings that occurred during the member's active tenure in the Commandery
    const pastMeetingsList = meetingsList.filter(m => {
      const hasCheckedIn = checkInsList.some(c => c.meeting_id === m.id);
      if (hasCheckedIn) return true;
      const mDay = String(m.date).substring(0, 10);
      if (joinDay && mDay < joinDay) return false;
      if (deathDay && mDay >= deathDay) return false;
      return new Date(m.date).getTime() <= now;
    });
    
    // Core constitutional compliance applies to General Meetings
    const generalPastMeetings = pastMeetingsList.filter(m => getMeetingCategory(m) === 'GENERAL_MEETING');
    const complianceMeetings = generalPastMeetings.length > 0 ? generalPastMeetings : pastMeetingsList;
    const complianceMeetingIds = new Set(complianceMeetings.map(m => m.id));
    totalMeetings = complianceMeetings.length;

    let complianceAttendedCount = 0;
    let complianceExcusedCount = 0;

    attendanceRecords = meetingsList.map(m => {
      const checkIn = checkInsList.find(c => c.meeting_id === m.id);
      const excuse = excusesList.find(e => e.meeting_id === m.id);
      const isUpcoming = new Date(m.date).getTime() > now && !checkIn;
      const category = getMeetingCategory(m);
      const catConfig = getMeetingCategoryConfig(m);
      const isComplianceTarget = complianceMeetingIds.has(m.id);

      const mDay = String(m.date).substring(0, 10);
      const isPriorToJoin = Boolean(joinDay && mDay < joinDay && !checkIn);
      const isPosthumous = Boolean(deathDay && mDay >= deathDay && !checkIn);

      let status = 'Absent';
      if (checkIn) {
        const isQr = checkIn.method === 'qr' || checkIn.method === 'qr_scan' || (checkIn.override_note && String(checkIn.override_note).includes('QR'));
        status = checkIn.method === 'gps' ? 'Present (GPS)' : isQr ? 'Present (QR Scan)' : 'Present (Manual)';
        attendedCount++;
        if (isComplianceTarget) complianceAttendedCount++;
      } else if (isPriorToJoin) {
        status = 'Prior to Joining';
      } else if (isPosthumous) {
        status = 'Posthumous';
      } else if (excuse && excuse.status === 'approved') {
        status = isUpcoming ? 'Upcoming (Excused)' : 'Excused';
        if (!isUpcoming) {
          excusedCount++;
          if (isComplianceTarget) complianceExcusedCount++;
        }
      } else if (excuse && excuse.status === 'pending') {
        status = isUpcoming ? 'Upcoming (Excuse Pending)' : 'Excuse Pending';
        if (!isUpcoming) absentCount++;
      } else if (isUpcoming) {
        status = 'Upcoming';
        // Note: Upcoming meetings that have not yet occurred are not counted as absent
      } else {
        absentCount++;
      }

      return {
        id: m.id,
        meetingTitle: m.title,
        meetingDate: m.date,
        status,
        category,
        categoryLabel: catConfig.shortLabel,
        categoryIcon: catConfig.icon,
        checkInTime: checkIn?.check_in_time || null
      };
    });

    complianceRate = isMemberDeceased ? 100 : (totalMeetings > 0 ? Math.min(100, Math.round(((complianceAttendedCount + complianceExcusedCount) / totalMeetings) * 100)) : 100);
  }

  return {
    member,
    standing,
    standingReason,
    financialStanding,
    welfareStanding,
    financial: {
      currentYear,
      currentMonth,
      benchmarkName,
      requiredDuesThreshold,
      lastYearArrears,
      currentAssessment,
      totalAssessed,
      paymentsThisYear,
      outstandingThisYear,
      creditBalance,
      netBalance,
      yearStatus,
      voluntaryPayments,
      totalVoluntaryContributed
    },
    welfare: {
      lastYearBalance: lastYearWelfareBalance,
      currentAssessment: currentWelfareAssessment,
      monthlyRate: currMonthlyRate,
      contributionsThisYear: currYearWelfareContribs,
      totalContributedAllTime,
      totalBenefitsReceived,
      totalWelfareAssessed,
      welfareOutstanding,
      welfareCredit,
      contributions: welfareContribs,
      disbursements: formattedDisbursements
    },
    attendance: {
      totalMeetings,
      attendedCount,
      excusedCount,
      absentCount,
      complianceRate,
      records: attendanceRecords
    }
  };
}

export async function getBatchMemberPersonalReports(memberIds: string[]): Promise<PersonalReportData[]> {
  const reports: PersonalReportData[] = [];
  const chunkSize = 10;
  for (let i = 0; i < memberIds.length; i += chunkSize) {
    const chunk = memberIds.slice(i, i + chunkSize);
    const results = await Promise.all(chunk.map(id => getMemberPersonalReport(id)));
    for (const r of results) {
      if (r) reports.push(r);
    }
  }
  return reports;
}


export async function enrollHistoricalBrother(data: {
  rollBookId?: string;
  title?: string;
  first_name: string;
  surname: string;
  other_names?: string;
  date_joined?: string;
  status: 'Active' | 'Deceased' | 'Transfer-Out' | 'Dismissed';
  is_deceased?: boolean;
  date_of_death?: string;
  burial_date?: string;
  burial_place?: string;
  transfer_to?: string;
  transfer_date?: string;
  date_of_dismissal?: string;
  occupation?: string;
  residential_address?: string;
  notes?: string;
}): Promise<any> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.role !== 'super_admin') {
    throw new Error('Unauthorized: Only super_admin can enroll historical brothers');
  }

  const payload: any = {
    commandery_id: 'b31c4884-9518-4fdf-bc55-98e3425189cc',
    title: data.title || 'Bro.',
    first_name: data.first_name.trim(),
    surname: data.surname.trim(),
    other_names: data.other_names ? data.other_names.trim() : null,
    date_joined: data.date_joined || null,
    status: data.status,
    is_deceased: data.status === 'Deceased' ? true : (data.is_deceased || false),
    date_of_death: data.date_of_death || null,
    burial_date: data.burial_date || null,
    burial_place: data.burial_place || null,
    transfer_to: data.transfer_to || null,
    transfer_date: data.transfer_date || null,
    date_of_dismissal: data.date_of_dismissal || null,
    occupation: data.occupation ? data.occupation.trim() : null,
    residential_address: data.residential_address ? data.residential_address.trim() : null,
    notes: data.notes ? data.notes.trim() : null
  };

  const { data: newMember, error } = await supabase
    .from('members')
    .insert(payload)
    .select()
    .single();

  if (error) throw error;

  if (data.date_joined && newMember?.id) {
    try {
      await supabase.from('degrees').insert({
        member_id: newMember.id,
        degree_type: '1st Degree',
        degree_date: data.date_joined,
        degree_place: "St Margaret - Mary - D'Man"
      });
    } catch (degErr) {
      console.error('Non-blocking degree insert note:', degErr);
    }
  }

    if (data.rollBookId && newMember?.id) {
    try {
      await supabase
        .from('roll_book_entries')
        .update({ enrolled_member_id: newMember.id })
        .eq('id', data.rollBookId);
    } catch (e) {}
  }

  return newMember;
}

export async function updateMemberArchivalStatus(
  id: string,
  status: 'Active' | 'Deceased' | 'Transfer-Out' | 'Dismissed',
  extra?: {
    date_of_death?: string;
    burial_date?: string;
    burial_place?: string;
    transfer_to?: string;
    transfer_date?: string;
    date_of_dismissal?: string;
    notes?: string;
  }
): Promise<any> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.role !== 'super_admin') {
    throw new Error('Unauthorized: Only super_admin can update member archival status');
  }

  const patch: any = {
    status,
    is_deceased: status === 'Deceased'
  };

  if (extra) {
    if (extra.date_of_death !== undefined) patch.date_of_death = extra.date_of_death || null;
    if (extra.burial_date !== undefined) patch.burial_date = extra.burial_date || null;
    if (extra.burial_place !== undefined) patch.burial_place = extra.burial_place || null;
    if (extra.transfer_to !== undefined) patch.transfer_to = extra.transfer_to || null;
    if (extra.transfer_date !== undefined) patch.transfer_date = extra.transfer_date || null;
    if (extra.date_of_dismissal !== undefined) patch.date_of_dismissal = extra.date_of_dismissal || null;
    if (extra.notes !== undefined) patch.notes = extra.notes || null;
  }

  const { data, error } = await supabase
    .from('members')
    .update(patch)
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function updateRollBookEntry(
  id: string,
  updates: {
    raw_name?: string;
    title?: string;
    first_name?: string;
    surname?: string;
    date_of_initiation?: string | null;
    cohort_year?: string;
    residence?: string | null;
    occupation?: string | null;
    age_at_initiation?: string | null;
    notes?: string | null;
  }
): Promise<any> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.role !== 'super_admin') {
    throw new Error('Unauthorized: Only super_admin can edit roll book records');
  }

  const { data, error } = await supabase
    .from('roll_book_entries')
    .update(updates)
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function linkRollBookToExistingMember(
  rollBookId: string,
  memberId: string,
  syncMissingData: boolean = true,
  removeRollBookEntry: boolean = true
): Promise<{
  success: boolean;
  updatedFields: Record<string, any>;
  removed: boolean;
  member: any;
}> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.role !== 'super_admin') {
    throw new Error('Unauthorized: Only super_admin can link roll book records');
  }

  // 1. Fetch roll book entry
  const { data: entry, error: fetchEntryErr } = await supabase
    .from('roll_book_entries')
    .select('*')
    .eq('id', rollBookId)
    .single();

  if (fetchEntryErr || !entry) throw new Error('Roll book entry not found');

  // 2. Fetch target member
  const { data: member, error: fetchMemberErr } = await supabase
    .from('members')
    .select('*')
    .eq('id', memberId)
    .single();

  if (fetchMemberErr || !member) throw new Error('Target registered member not found');

  const updatedFields: Record<string, any> = {};

  // 3. Backfill any missing/null data from roll book into member
  if (syncMissingData) {
    if (!member.date_joined && entry.date_of_initiation) {
      updatedFields.date_joined = entry.date_of_initiation;
    }
    if (!member.occupation && entry.occupation) {
      updatedFields.occupation = entry.occupation;
    }
    if (!member.residential_address && entry.residence) {
      updatedFields.residential_address = entry.residence;
    }
    if ((!member.title || member.title === 'Bro.') && entry.title && entry.title !== 'Bro.') {
      updatedFields.title = entry.title;
    }
    if (entry.notes) {
      const rollBookNote = `[Roll Book #${entry.entry_no || 'N/A'}]: ${entry.notes}`;
      if (!member.notes) {
        updatedFields.notes = rollBookNote;
      } else if (!member.notes.includes(entry.notes)) {
        updatedFields.notes = `${member.notes}\n${rollBookNote}`;
      }
    }

    if (Object.keys(updatedFields).length > 0) {
      const { error: updateErr } = await supabase
        .from('members')
        .update(updatedFields)
        .eq('id', memberId);

      if (updateErr) throw updateErr;
    }

    // Sync 1st degree if missing and date exists
    const initiationDate = updatedFields.date_joined || member.date_joined || entry.date_of_initiation;
    if (initiationDate) {
      const { data: deg } = await supabase
        .from('degrees')
        .select('id')
        .eq('member_id', memberId)
        .eq('degree_type', '1st Degree')
        .maybeSingle();

      if (!deg) {
        try {
          await supabase.from('degrees').insert({
            member_id: memberId,
            degree_type: '1st Degree',
            degree_date: initiationDate,
            degree_place: "St Margaret - Mary - D'Man"
          });
        } catch (e) {}
      }
    }
  }

  // 4. Remove roll book entry if removeRollBookEntry is true (or link foreign key)
  if (removeRollBookEntry) {
    const { error: delErr } = await supabase
      .from('roll_book_entries')
      .delete()
      .eq('id', rollBookId);

    if (delErr) throw delErr;
  } else {
    await supabase
      .from('roll_book_entries')
      .update({ enrolled_member_id: memberId })
      .eq('id', rollBookId);
  }

  return {
    success: true,
    updatedFields,
    removed: removeRollBookEntry,
    member: { ...member, ...updatedFields }
  };
}

export async function deleteRollBookEntry(rollBookId: string): Promise<void> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.role !== 'super_admin') {
    throw new Error('Unauthorized: Only super_admin can delete roll book records');
  }

  const { error } = await supabase
    .from('roll_book_entries')
    .delete()
    .eq('id', rollBookId);

  if (error) throw error;
}

export async function batchBackfillAndClearLinkedEntries(
  matchedPairs?: Array<{ rollBookId: string; memberId: string }>
): Promise<{
  processedCount: number;
  clearedCount: number;
}> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.role !== 'super_admin' && profile?.role !== 'registrar') {
    throw new Error('Unauthorized: Only super_admin or registrar can perform batch maintenance');
  }

  // Resolve pairs of (entry, memberId)
  const pairsToProcess: Array<{ entry: any; memberId: string }> = [];

  if (matchedPairs && Array.isArray(matchedPairs) && matchedPairs.length > 0) {
    const entryIds = matchedPairs.map(p => p.rollBookId);
    const { data: entries } = await supabase
      .from('roll_book_entries')
      .select('*')
      .in('id', entryIds);

    const entryMap = new Map((entries || []).map(e => [e.id, e]));
    for (const p of matchedPairs) {
      const entry = entryMap.get(p.rollBookId);
      if (entry) {
        pairsToProcess.push({ entry, memberId: p.memberId });
      }
    }
  } else {
    // Fallback: check roll_book_entries with enrolled_member_id or clean name matches
    const { data: entries } = await supabase
      .from('roll_book_entries')
      .select('*');

    const { data: allMembers } = await supabase
      .from('members')
      .select('id, first_name, surname');

    const cleanStr = (s: string | null | undefined) =>
      (s || '').toLowerCase().replace(/^(bro\.|brother|sir\s+kt\.?|capt\.?|col\.?|dr\.?)\s+/i, '').replace(/[^a-z0-9]/g, '').trim();

    for (const entry of (entries || [])) {
      if (entry.enrolled_member_id) {
        pairsToProcess.push({ entry, memberId: entry.enrolled_member_id });
      } else {
        const sName = cleanStr(entry.surname);
        const fName = cleanStr(entry.first_name);
        const candidates = (allMembers || []).filter(m => {
          const ms = cleanStr(m.surname);
          const mf = cleanStr(m.first_name);
          return ms.length >= 3 && mf.length >= 3 && ms === sName && mf === fName;
        });
        if (candidates.length === 1) {
          pairsToProcess.push({ entry, memberId: candidates[0].id });
        }
      }
    }
  }

  let processedCount = 0;
  let clearedCount = 0;

  for (const { entry, memberId } of pairsToProcess) {
    const { data: member } = await supabase
      .from('members')
      .select('*')
      .eq('id', memberId)
      .maybeSingle();

    if (member) {
      const updates: Record<string, any> = {};
      if (!member.date_joined && entry.date_of_initiation) {
        updates.date_joined = entry.date_of_initiation;
      }
      if (!member.occupation && entry.occupation) {
        updates.occupation = entry.occupation;
      }
      if (!member.residential_address && entry.residence) {
        updates.residential_address = entry.residence;
      }
      if ((!member.title || member.title === 'Bro.') && entry.title && entry.title !== 'Bro.') {
        updates.title = entry.title;
      }
      if (entry.notes) {
        const rollBookNote = `[Roll Book #${entry.entry_no || 'N/A'}]: ${entry.notes}`;
        if (!member.notes) {
          updates.notes = rollBookNote;
        } else if (!member.notes.includes(entry.notes)) {
          updates.notes = `${member.notes}\n${rollBookNote}`;
        }
      }

      if (Object.keys(updates).length > 0) {
        await supabase.from('members').update(updates).eq('id', member.id);
        processedCount++;
      }

      // Sync 1st Degree
      const initiationDate = updates.date_joined || member.date_joined || entry.date_of_initiation;
      if (initiationDate) {
        const { data: deg } = await supabase
          .from('degrees')
          .select('id')
          .eq('member_id', member.id)
          .eq('degree_type', '1st Degree')
          .maybeSingle();

        if (!deg) {
          try {
            await supabase.from('degrees').insert({
              member_id: member.id,
              degree_type: '1st Degree',
              degree_date: initiationDate,
              degree_place: "St Margaret - Mary - D'Man"
            });
          } catch (e) {}
        }
      }
    }

    // Delete the reconciled entry from roll_book_entries queue
    await supabase.from('roll_book_entries').delete().eq('id', entry.id);
    clearedCount++;
  }

  return { processedCount, clearedCount };
}

export async function unlinkRollBookEntry(rollBookId: string): Promise<any> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  if (profile?.role !== 'super_admin') {
    throw new Error('Unauthorized: Only super_admin can unlink roll book records');
  }

  const { data, error } = await supabase
    .from('roll_book_entries')
    .update({ enrolled_member_id: null })
    .eq('id', rollBookId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export interface MyCohortBrother {
  id: string;
  memberId: string | null;
  rollBookId: string | null;
  entryNo: string | null;
  fullName: string;
  title: string;
  firstName: string;
  surname: string;
  otherNames: string;
  status: string;
  isDeceased: boolean;
  dateOfBirth: string | null;
  formattedBirthday: string | null;
  phone: string | null;
  mobile: string | null;
  residence: string | null;
  occupation: string | null;
  ageAtInitiation: string | null;
  notes: string | null;
  photoUrl: string | null;
  transferTo: string | null;
  isCurrentUser: boolean;
  source: string;
}

export interface MyCohortResult {
  hasCohort: boolean;
  initiationDate: string | null;
  formattedDate: string | null;
  cohortYear: string | null;
  totalMembers: number;
  activeCount: number;
  deceasedCount: number;
  transferCount: number;
  archivedCount: number;
  isPreCharter: boolean;
  isCharterDay: boolean;
  isTransferee?: boolean;
  transferFrom?: string | null;
  orderInitiationDate?: string | null;
  orderInitiationPlace?: string | null;
  myMember: any | null;
  members: MyCohortBrother[];
}

function formatOrdinalDate(dateStr: string): string {
  if (!dateStr || dateStr.length < 10) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const day = date.getDate();
  const suffix = (n: number) => {
    if (n > 3 && n < 21) return 'th';
    switch (n % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  };
  const monthName = date.toLocaleDateString('en-GB', { month: 'long' });
  return `${day}${suffix(day)} ${monthName} ${y}`;
}

function formatBirthday(dobStr: string | null, birthMonth?: number | null, birthDay?: number | null): string | null {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const suffix = (n: number) => {
    if (n > 3 && n < 21) return 'th';
    switch (n % 10) {
      case 1: return 'st';
      case 2: return 'nd';
      case 3: return 'rd';
      default: return 'th';
    }
  };

  if (dobStr && dobStr.length >= 10) {
    const [y, m, d] = dobStr.split('-').map(Number);
    if (!isNaN(m) && !isNaN(d) && m >= 1 && m <= 12) {
      return `${d}${suffix(d)} ${MONTHS[m - 1]}`;
    }
  }

  if (birthMonth && birthDay && birthMonth >= 1 && birthMonth <= 12) {
    return `${birthDay}${suffix(birthDay)} ${MONTHS[birthMonth - 1]}`;
  }

  return null;
}

export async function getMyInitiationCohort(): Promise<MyCohortResult> {
  const myMember = await getMyMember();
  if (!myMember) {
    return {
      hasCohort: false,
      initiationDate: null,
      formattedDate: null,
      cohortYear: null,
      totalMembers: 0,
      activeCount: 0,
      deceasedCount: 0,
      transferCount: 0,
      archivedCount: 0,
      isPreCharter: false,
      isCharterDay: false,
      myMember: null,
      members: []
    };
  }

  const supabase = await createClient();

  const initRec = getMemberInitiationRecord(myMember);

  // 1. Determine logged-in member's Commandery #500 cohort date
  // For home initiates, date_joined or 1st degree; for transferees, their date_joined at #500
  let initiationDate: string | null = myMember.date_joined || initRec.initiationDate || null;

  if (!initiationDate) {
    const { data: rollMatch } = await supabase
      .from('roll_book_entries')
      .select('date_of_initiation')
      .eq('enrolled_member_id', myMember.id)
      .maybeSingle();
    if (rollMatch?.date_of_initiation) {
      initiationDate = rollMatch.date_of_initiation;
    }
  }

  if (!initiationDate) {
    return {
      hasCohort: false,
      initiationDate: null,
      formattedDate: null,
      cohortYear: null,
      totalMembers: 0,
      activeCount: 0,
      deceasedCount: 0,
      transferCount: 0,
      archivedCount: 0,
      isPreCharter: false,
      isCharterDay: false,
      myMember,
      members: []
    };
  }

  // 2. Fetch all members with this initiation date (or 1st degree date)
  const { data: allMembers } = await supabase
    .from('members')
    .select('id, title, first_name, surname, other_names, date_joined, date_of_birth, birth_month, birth_day, phone, mobile, residential_address, occupation, status, is_deceased, date_of_death, burial_place, transfer_to, transfer_date, photo_url, notes')
    .or(`date_joined.eq.${initiationDate}`)
    .order('surname', { ascending: true });

  // 3. Fetch all roll book entries for this initiation date
  const { data: rollEntries } = await supabase
    .from('roll_book_entries')
    .select('*')
    .eq('date_of_initiation', initiationDate)
    .order('entry_no', { ascending: true });

  const enrolledMap = new Map<string, any>();
  const linkedRollIds = new Set<string>();

  if (rollEntries) {
    rollEntries.forEach((r: any) => {
      if (r.enrolled_member_id) {
        enrolledMap.set(r.enrolled_member_id, r);
        linkedRollIds.add(r.id);
      }
    });
  }

  const cohortList: MyCohortBrother[] = [];

  // Add registered members
  if (allMembers) {
    allMembers.forEach((m: any) => {
      const linkedRoll = enrolledMap.get(m.id);
      let entryNo = linkedRoll?.entry_no || null;
      if (!entryNo && m.notes) {
        const match = m.notes.match(/Roll Book #?(\d+)/i) || m.notes.match(/Entry #?(\d+)/i);
        if (match) entryNo = match[1];
      }

      cohortList.push({
        id: m.id,
        memberId: m.id,
        rollBookId: linkedRoll?.id || null,
        entryNo: entryNo ? String(entryNo) : null,
        title: m.title || 'Bro.',
        firstName: m.first_name || '',
        surname: m.surname || '',
        otherNames: m.other_names || '',
        fullName: [m.title, m.first_name, m.other_names, m.surname].filter(Boolean).join(' '),
        status: m.status || (m.is_deceased ? 'Deceased' : 'Active'),
        isDeceased: Boolean(m.is_deceased || m.status === 'Deceased'),
        dateOfBirth: m.date_of_birth || null,
        formattedBirthday: formatBirthday(m.date_of_birth, m.birth_month, m.birth_day),
        phone: m.phone || null,
        mobile: m.mobile || null,
        residence: m.residential_address || linkedRoll?.residence || null,
        occupation: m.occupation || linkedRoll?.occupation || null,
        ageAtInitiation: linkedRoll?.age_at_initiation || null,
        notes: m.notes || linkedRoll?.notes || null,
        photoUrl: m.photo_url || null,
        transferTo: m.transfer_to || null,
        isCurrentUser: m.id === myMember.id,
        source: linkedRoll?.source || 'Registered Member'
      });
    });
  }

  // Add unlinked roll book entries for this date (e.g. historical brothers who haven't registered online)
  if (rollEntries) {
    rollEntries.forEach((r: any) => {
      if (linkedRollIds.has(r.id)) return;
      if (r.enrolled_member_id) return;

      cohortList.push({
        id: `roll-${r.id}`,
        memberId: null,
        rollBookId: r.id,
        entryNo: r.entry_no ? String(r.entry_no) : null,
        title: r.title || 'Bro.',
        firstName: r.first_name || '',
        surname: r.surname || '',
        otherNames: '',
        fullName: r.raw_name || [r.title, r.first_name, r.surname].filter(Boolean).join(' '),
        status: 'Archived Roll',
        isDeceased: false,
        dateOfBirth: null,
        formattedBirthday: null,
        phone: null,
        mobile: null,
        residence: r.residence || null,
        occupation: r.occupation || null,
        ageAtInitiation: r.age_at_initiation ? String(r.age_at_initiation) : null,
        notes: r.notes || null,
        photoUrl: null,
        transferTo: null,
        isCurrentUser: false,
        source: r.source || 'Roll Book Ledger'
      });
    });
  }

  // Sort cohort list: if entry numbers exist sort by entry number, otherwise alphabetical
  cohortList.sort((a, b) => {
    const numA = a.entryNo ? parseInt(a.entryNo, 10) : NaN;
    const numB = b.entryNo ? parseInt(b.entryNo, 10) : NaN;
    if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
    if (!isNaN(numA)) return -1;
    if (!isNaN(numB)) return 1;
    return a.fullName.localeCompare(b.fullName);
  });

  const isPreCharter = initiationDate < '1995-12-30';
  const isCharterDay = initiationDate === '1995-12-30';

  return {
    hasCohort: true,
    initiationDate,
    formattedDate: formatOrdinalDate(initiationDate),
    cohortYear: initiationDate.substring(0, 4),
    totalMembers: cohortList.length,
    activeCount: cohortList.filter(c => c.status === 'Active' && !c.isDeceased).length,
    deceasedCount: cohortList.filter(c => c.isDeceased || c.status === 'Deceased').length,
    transferCount: cohortList.filter(c => c.status === 'Transfer-Out' || c.transferTo).length,
    archivedCount: cohortList.filter(c => c.status === 'Archived Roll').length,
    isPreCharter,
    isCharterDay,
    isTransferee: initRec.isTransferee,
    transferFrom: initRec.transferFrom,
    orderInitiationDate: initRec.initiationDate,
    orderInitiationPlace: initRec.initiationPlace,
    myMember,
    members: cohortList
  };
}
