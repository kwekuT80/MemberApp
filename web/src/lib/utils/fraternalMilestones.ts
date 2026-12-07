import {
  FraternalJubilee,
  getFraternalJubileeMilestones,
  getMemberInitiationRecord,
  hasAchieved4thDegree,
  hasAchieved5thDegree,
  formatMemberTitle,
  isSystemMember,
} from './ksji-logic';

export type ExemplificationTarget = '2nd_3rd' | '4th_chevalier' | '5th_noble';

export interface JubileeTrackerItem {
  memberId: string;
  fullName: string;
  displayTitle: string;
  currentDegree: string;
  initiationDate: string;
  yearsCompleted: number;
  milestone: FraternalJubilee;
  daysUntil: number; // <0 = celebrated earlier this year, 0 = today, >0 = upcoming
  isMajorJubilee: boolean; // 25, 40, 50
  timingLabel: string;
  phone?: string | null;
  email?: string | null;
}

export interface ExemplificationCandidate {
  memberId: string;
  fullName: string;
  displayTitle: string;
  currentDegreeLabel: string;
  currentLevel: 1 | 2 | 3 | 4 | 5;
  targetDegree: ExemplificationTarget;
  targetLabel: string;
  initiationDate: string | null;
  priorDegreeDate: string | null;
  yearsOfService: number;
  yearsInCurrentStage: number;
  hasUniformRecord: boolean;
  readinessStatus: 'ready' | 'uniform_needed' | 'approaching';
  readinessLabel: string;
  reason: string;
  phone?: string | null;
  email?: string | null;
}

function isEligibleLivingMember(member: any): boolean {
  if (!member || isSystemMember(member)) return false;
  const s = String(member.status || 'Active').trim().toLowerCase();
  if (member.is_deceased === true) return false;
  if (['deceased', 'dismissed', 'transfer-out', 'transferred', 'suspended', 'system'].includes(s)) {
    return false;
  }
  return true;
}

function parseDegreeDates(degrees: any[] = []) {
  let has2nd = false;
  let has3rd = false;
  let date23: string | null = null;
  let date4: string | null = null;

  for (const d of degrees) {
    const dt = String(d?.degree_type || '').toLowerCase();
    const dateVal = d?.degree_date || null;
    if (dt.includes('2nd') || dt.includes('second')) {
      has2nd = true;
      if (dateVal && (!date23 || dateVal < date23)) date23 = dateVal;
    }
    if (dt.includes('3rd') || dt.includes('third')) {
      has3rd = true;
      if (dateVal && (!date23 || dateVal > date23)) date23 = dateVal;
    }
    if (dt.includes('4th') || dt.includes('fourth') || dt.includes('chevalier')) {
      if (dateVal && (!date4 || dateVal < date4)) date4 = dateVal;
    }
  }

  return { has2nd, has3rd, date23, date4 };
}

function checkHasUniformRecord(member: any): boolean {
  if (!member) return false;
  if (member.rank && String(member.rank).trim()) return true;
  if (member.uniform_positions && String(member.uniform_positions).trim()) return true;

  const mil = Array.isArray(member.military)
    ? member.military
    : member.military
    ? [member.military]
    : [];
  if (
    mil.some(
      (m: any) =>
        m &&
        (m.is_military === true ||
          Boolean(m.uniform_blessed_date) ||
          Boolean(m.first_uniform_use_date) ||
          Boolean(m.current_rank))
    )
  ) {
    return true;
  }

  const ranks = Array.isArray(member.uniformed_rank_records)
    ? member.uniformed_rank_records
    : member.uniformed_rank_records
    ? [member.uniformed_rank_records]
    : [];
  return ranks.length > 0;
}

function diffYears(fromDateStr: string | null | undefined, refDate: Date): number {
  if (!fromDateStr) return 0;
  const parsed = new Date(fromDateStr);
  if (Number.isNaN(parsed.getTime())) return 0;
  const diffMs = refDate.getTime() - parsed.getTime();
  return Math.max(0, Number((diffMs / (1000 * 60 * 60 * 24 * 365.25)).toFixed(1)));
}

/**
 * Computes active living brothers reaching/celebrating fraternal Jubilees
 * (within current calendar year OR upcoming within `upcomingWindowDays`).
 */
export function computeJubileeTracker(
  members: any[],
  options: { upcomingWindowDays?: number; referenceDate?: Date } = {}
): JubileeTrackerItem[] {
  const refDate = options.referenceDate ? new Date(options.referenceDate) : new Date();
  refDate.setHours(0, 0, 0, 0);
  const windowDays = options.upcomingWindowDays ?? 180;
  const currentYear = refDate.getFullYear();

  const items: JubileeTrackerItem[] = [];

  for (const m of members) {
    if (!isEligibleLivingMember(m)) continue;

    const initRec = getMemberInitiationRecord(m);
    const initiationDate = initRec.initiationDate || m.date_joined;
    if (!initiationDate) continue;

    const milestones = getFraternalJubileeMilestones(initiationDate);
    if (milestones.length === 0) continue;

    const yearsCompleted = Math.floor(diffYears(initiationDate, refDate));
    const displayTitle = formatMemberTitle(m.title, m.degrees);
    const fullName = `${displayTitle} ${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim();

    let currentDegree = 'Knight (1st–3rd Degree)';
    if (hasAchieved5thDegree(m.degrees)) currentDegree = 'Noble (5th Degree)';
    else if (hasAchieved4thDegree(m.degrees)) currentDegree = 'Chevalier (4th Degree)';

    for (const ms of milestones) {
      const anniv = new Date(ms.anniversaryDate);
      if (Number.isNaN(anniv.getTime())) continue;
      anniv.setHours(0, 0, 0, 0);

      const daysUntil = Math.round((anniv.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24));
      const annivYear = anniv.getFullYear();

      const inWindow =
        annivYear === currentYear || (daysUntil >= 0 && daysUntil <= windowDays);

      if (!inWindow) continue;

      let timingLabel = '';
      if (daysUntil === 0) timingLabel = 'Today!';
      else if (daysUntil > 0) timingLabel = `In ${daysUntil} day${daysUntil === 1 ? '' : 's'}`;
      else timingLabel = `Celebrated in ${annivYear}`;

      items.push({
        memberId: m.id,
        fullName,
        displayTitle,
        currentDegree,
        initiationDate,
        yearsCompleted,
        milestone: ms,
        daysUntil,
        isMajorJubilee: ms.years === 25 || ms.years === 40 || ms.years === 50,
        timingLabel,
        phone: m.phone || m.mobile || null,
        email: m.email || null,
      });
    }
  }

  // Sort: upcoming today/soonest first, then major jubilees in current year
  return items.sort((a, b) => {
    const aUpcoming = a.daysUntil >= 0;
    const bUpcoming = b.daysUntil >= 0;
    if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
    if (aUpcoming) return a.daysUntil - b.daysUntil;
    return b.milestone.years - a.milestone.years;
  });
}

/**
 * Evaluates active living brothers who are due or approaching eligibility
 * for 2nd/3rd Degree, 4th Degree (Chevalier), or 5th Degree (Noble).
 */
export function computeExemplificationEligibility(
  members: any[],
  options: {
    minYearsFor2nd3rd?: number;
    minYearsFor4th?: number;
    minYearsFor5thFrom4th?: number;
    referenceDate?: Date;
  } = {}
): ExemplificationCandidate[] {
  const refDate = options.referenceDate ? new Date(options.referenceDate) : new Date();
  const min23 = options.minYearsFor2nd3rd ?? 1;
  const min4 = options.minYearsFor4th ?? 3;
  const min5 = options.minYearsFor5thFrom4th ?? 3;

  const results: ExemplificationCandidate[] = [];

  for (const m of members) {
    if (!isEligibleLivingMember(m)) continue;

    const degrees = Array.isArray(m.degrees) ? m.degrees : [];
    const has5th = hasAchieved5thDegree(degrees);
    if (has5th) continue; // Already reached highest 5th Degree

    const has4th = hasAchieved4thDegree(degrees);
    const { has2nd, has3rd, date23, date4 } = parseDegreeDates(degrees);
    const initRec = getMemberInitiationRecord(m);
    const initiationDate = initRec.initiationDate || m.date_joined || null;
    if (!initiationDate) continue;

    const yearsOfService = diffYears(initiationDate, refDate);
    const hasUniformRecord = checkHasUniformRecord(m);
    const displayTitle = formatMemberTitle(m.title, degrees);
    const fullName = `${displayTitle} ${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim();

    // Case 1: Chevalier -> Eligible for 5th Degree (Noble Temple)
    if (has4th) {
      const yearsSince4th = date4 ? diffYears(date4, refDate) : yearsOfService;
      if (yearsSince4th < min5 - 0.5) continue; // Not close yet

      const isDue = yearsSince4th >= min5;
      results.push({
        memberId: m.id,
        fullName,
        displayTitle,
        currentDegreeLabel: '4th Degree (Chevalier)',
        currentLevel: 4,
        targetDegree: '5th_noble',
        targetLabel: '5th Degree (Noble Temple)',
        initiationDate,
        priorDegreeDate: date4,
        yearsOfService,
        yearsInCurrentStage: yearsSince4th,
        hasUniformRecord,
        readinessStatus: isDue ? 'ready' : 'approaching',
        readinessLabel: isDue ? '✅ Eligible for BOT Recommendation' : '⏳ Approaching Eligibility',
        reason: date4
          ? `${yearsSince4th} yrs as Chevalier (since ${date4.slice(0, 4)}); ${yearsOfService} yrs total service.`
          : `${yearsOfService} yrs service as Chevalier (4th Degree date unrecorded).`,
        phone: m.phone || m.mobile || null,
        email: m.email || null,
      });
      continue;
    }

    // Case 2: Has 2nd or 3rd Degree -> Evaluate for 4th Degree (Chevalier)
    if (has3rd || has2nd) {
      if (yearsOfService < min4 - 0.5) continue;

      const isTenureMet = yearsOfService >= min4;
      const readinessStatus: ExemplificationCandidate['readinessStatus'] =
        isTenureMet && hasUniformRecord
          ? 'ready'
          : isTenureMet && !hasUniformRecord
          ? 'uniform_needed'
          : 'approaching';

      const readinessLabel =
        readinessStatus === 'ready'
          ? '✅ Due & Qualified (Uniformed)'
          : readinessStatus === 'uniform_needed'
          ? '🥋 Tenure Met — Uniform Needed'
          : '⏳ Approaching 3-Yr Mark';

      results.push({
        memberId: m.id,
        fullName,
        displayTitle,
        currentDegreeLabel: has3rd ? '3rd Degree' : '2nd Degree',
        currentLevel: has3rd ? 3 : 2,
        targetDegree: '4th_chevalier',
        targetLabel: '4th Degree (Order of the Chevalier)',
        initiationDate,
        priorDegreeDate: date23,
        yearsOfService,
        yearsInCurrentStage: date23 ? diffYears(date23, refDate) : yearsOfService,
        hasUniformRecord,
        readinessStatus,
        readinessLabel,
        reason: hasUniformRecord
          ? `${yearsOfService} yrs since initiation; Uniform verified on record.`
          : `${yearsOfService} yrs since initiation; Uniformed rank/blessing record not yet logged.`,
        phone: m.phone || m.mobile || null,
        email: m.email || null,
      });
      continue;
    }

    // Case 3: Only 1st Degree -> Evaluate for 2nd & 3rd Degrees
    // Note: If a brother has 3+ years and NO 2nd/3rd recorded, surface them under 2nd/3rd Degree Catch-Up
    if (yearsOfService >= min23 - 0.25) {
      const isDue = yearsOfService >= min23;
      results.push({
        memberId: m.id,
        fullName,
        displayTitle,
        currentDegreeLabel: '1st Degree (Initiate)',
        currentLevel: 1,
        targetDegree: '2nd_3rd',
        targetLabel: '2nd & 3rd Degrees',
        initiationDate,
        priorDegreeDate: initiationDate,
        yearsOfService,
        yearsInCurrentStage: yearsOfService,
        hasUniformRecord,
        readinessStatus: isDue ? 'ready' : 'approaching',
        readinessLabel: isDue ? '✅ Due for 2nd & 3rd Degrees' : '⏳ Approaching 1-Yr Mark',
        reason: `${yearsOfService} yrs since initiation (eligible after ${min23} yr active service).`,
        phone: m.phone || m.mobile || null,
        email: m.email || null,
      });
    }
  }

  // Sort: Ready first, then Uniform Needed, then Approaching; longest service first within group
  const priority = { ready: 0, uniform_needed: 1, approaching: 2 };
  return results.sort((a, b) => {
    if (priority[a.readinessStatus] !== priority[b.readinessStatus]) {
      return priority[a.readinessStatus] - priority[b.readinessStatus];
    }
    return b.yearsOfService - a.yearsOfService;
  });
}
