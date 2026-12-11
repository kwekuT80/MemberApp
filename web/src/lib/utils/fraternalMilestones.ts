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

function getFirstUniformUseDate(member: any): string | null {
  if (!member) return null;
  const mil = Array.isArray(member.military)
    ? member.military
    : member.military
    ? [member.military]
    : [];

  let earliest: string | null = null;
  for (const m of mil) {
    if (m?.first_uniform_use_date) {
      const val = String(m.first_uniform_use_date);
      if (!earliest || val < earliest) earliest = val;
    }
  }
  return earliest;
}

function checkHasUniformRecord(member: any): boolean {
  if (!member) return false;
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
 * using KSJI Commandery standards:
 * - 2nd & 3rd Degrees: >= 1 yr from initiation
 * - 4th Degree (Chevalier): >= 3 yrs from 1st Uniform Use date (`first_uniform_use_date`)
 * - 5th Degree (Noble): >= 10 yrs from 1st Uniform Use date OR >= 15 yrs total membership service
 *   (4th Degree is NOT a prerequisite for 5th Degree; both military and non-military paths are checked)
 */
export function computeExemplificationEligibility(
  members: any[],
  options: {
    minYearsFor2nd3rd?: number;
    minYearsFor4thFromUniform?: number;
    minYearsFor5thFromUniform?: number;
    minYearsFor5thFromJoin?: number;
    referenceDate?: Date;
  } = {}
): ExemplificationCandidate[] {
  const refDate = options.referenceDate ? new Date(options.referenceDate) : new Date();
  const min23 = options.minYearsFor2nd3rd ?? 1;
  const min4Uniform = options.minYearsFor4thFromUniform ?? 3;
  const min5Uniform = options.minYearsFor5thFromUniform ?? 10;
  const min5Join = options.minYearsFor5thFromJoin ?? 15;

  const results: ExemplificationCandidate[] = [];

  for (const m of members) {
    if (!isEligibleLivingMember(m)) continue;

    const degrees = Array.isArray(m.degrees) ? m.degrees : [];
    const titleUpper = String(m.title || '').toUpperCase();
    const alreadyNoble =
      hasAchieved5thDegree(degrees) ||
      titleUpper.includes('N/B') ||
      titleUpper.includes('NOBLE');

    const has4th = hasAchieved4thDegree(degrees);
    const { has2nd, has3rd, date23, date4 } = parseDegreeDates(degrees);
    const initRec = getMemberInitiationRecord(m);
    const initiationDate = initRec.initiationDate || m.date_joined || null;
    const firstUniformUseDate = getFirstUniformUseDate(m);

    if (!initiationDate && !firstUniformUseDate) continue;

    const yearsOfService = initiationDate ? diffYears(initiationDate, refDate) : 0;
    const yearsSinceUniform = firstUniformUseDate ? diffYears(firstUniformUseDate, refDate) : null;
    const hasUniformRecord = Boolean(firstUniformUseDate) || checkHasUniformRecord(m);
    const displayTitle = formatMemberTitle(m.title, degrees);
    const fullName = `${displayTitle} ${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim();

    const currentLevel: 1 | 2 | 3 | 4 | 5 = alreadyNoble
      ? 5
      : has4th
      ? 4
      : has3rd
      ? 3
      : has2nd
      ? 2
      : 1;
    const currentDegreeLabel = alreadyNoble
      ? '5th Degree (Noble)'
      : has4th
      ? '4th Degree (Chevalier)'
      : has3rd
      ? '3rd Degree'
      : has2nd
      ? '2nd Degree'
      : '1st Degree (Initiate)';

    // 1. 5th Degree (Noble Temple) — Independent of 4th Degree; check BOTH qualifying paths:
    //    Path A: >= 10 yrs from 1st Uniform Use Date
    //    Path B: >= 15 yrs total membership from initiation / joining
    const uniform5Ready = yearsSinceUniform !== null && yearsSinceUniform >= min5Uniform;
    const service5Ready = Boolean(initiationDate) && yearsOfService >= min5Join;
    const uniform5Approaching = yearsSinceUniform !== null && yearsSinceUniform >= min5Uniform - 0.5;
    const service5Approaching = Boolean(initiationDate) && yearsOfService >= min5Join - 0.5;

    if (!alreadyNoble && (uniform5Ready || service5Ready || uniform5Approaching || service5Approaching)) {
      const isDue = uniform5Ready || service5Ready;
      const qualifiedPaths: string[] = [];
      if (uniform5Ready) {
        qualifiedPaths.push(`${yearsSinceUniform} yrs since 1st uniform use (≥ ${min5Uniform}-yr path)`);
      } else if (uniform5Approaching && !isDue) {
        qualifiedPaths.push(`${yearsSinceUniform} yrs since 1st uniform use (approaching ${min5Uniform}-yr mark)`);
      }
      if (service5Ready) {
        qualifiedPaths.push(`${yearsOfService} yrs total service (≥ ${min5Join}-yr path)`);
      } else if (service5Approaching && !isDue) {
        qualifiedPaths.push(`${yearsOfService} yrs total service (approaching ${min5Join}-yr mark)`);
      }

      results.push({
        memberId: m.id,
        fullName,
        displayTitle,
        currentDegreeLabel,
        currentLevel,
        targetDegree: '5th_noble',
        targetLabel: '5th Degree (Noble Temple)',
        initiationDate,
        priorDegreeDate: uniform5Ready ? firstUniformUseDate : (date4 || initiationDate),
        yearsOfService,
        yearsInCurrentStage: yearsSinceUniform ?? yearsOfService,
        hasUniformRecord,
        readinessStatus: isDue ? 'ready' : 'approaching',
        readinessLabel: isDue ? '✅ Eligible for BOT Recommendation' : '⏳ Approaching Noble Eligibility',
        reason: qualifiedPaths.join(' • '),
        phone: m.phone || m.mobile || null,
        email: m.email || null,
      });
    }

    // 2. 4th Degree (Order of the Chevalier) — Measured strictly from 1st Uniform Use date (>= 3 yrs)
    if (!has4th) {
      if (yearsSinceUniform !== null && yearsSinceUniform >= min4Uniform - 0.5) {
        const isDue = yearsSinceUniform >= min4Uniform;
        results.push({
          memberId: m.id,
          fullName,
          displayTitle,
          currentDegreeLabel,
          currentLevel,
          targetDegree: '4th_chevalier',
          targetLabel: '4th Degree (Order of the Chevalier)',
          initiationDate,
          priorDegreeDate: firstUniformUseDate,
          yearsOfService,
          yearsInCurrentStage: yearsSinceUniform,
          hasUniformRecord: true,
          readinessStatus: isDue ? 'ready' : 'approaching',
          readinessLabel: isDue
            ? '✅ Due (≥ 3 Yrs from 1st Uniform Use)'
            : '⏳ Approaching 3-Yr Uniform Mark',
          reason: `${yearsSinceUniform} yrs since 1st uniform use (${String(firstUniformUseDate).slice(0, 4)}).`,
          phone: m.phone || m.mobile || null,
          email: m.email || null,
        });
      } else if (yearsSinceUniform === null && hasUniformRecord) {
        results.push({
          memberId: m.id,
          fullName,
          displayTitle,
          currentDegreeLabel,
          currentLevel,
          targetDegree: '4th_chevalier',
          targetLabel: '4th Degree (Order of the Chevalier)',
          initiationDate,
          priorDegreeDate: date23 || initiationDate,
          yearsOfService,
          yearsInCurrentStage: 0,
          hasUniformRecord: true,
          readinessStatus: 'uniform_needed',
          readinessLabel: '📅 1st Uniform Use Date Missing',
          reason: `Uniform/military record present (${yearsOfService} yrs service), but 1st Uniform Use date is not yet recorded.`,
          phone: m.phone || m.mobile || null,
          email: m.email || null,
        });
      }
    }

    // 3. 2nd & 3rd Degrees — >= 1 yr from initiation (only for 1st Degree brothers missing 2nd/3rd)
    if (!alreadyNoble && !has4th && !has3rd && !has2nd && initiationDate && yearsOfService >= min23 - 0.25) {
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

  // Sort: Ready first, then Missing Uniform Date, then Approaching; longest service first within group
  const priority = { ready: 0, uniform_needed: 1, approaching: 2 };
  return results.sort((a, b) => {
    if (priority[a.readinessStatus] !== priority[b.readinessStatus]) {
      return priority[a.readinessStatus] - priority[b.readinessStatus];
    }
    return b.yearsOfService - a.yearsOfService;
  });
}

export type DegreeCategoryKey = '1st_degree' | '2nd_3rd_degree' | '4th_degree' | '5th_degree';

export interface SameDateCompanion {
  memberId: string;
  degreeRecordId: string | null;
  fullName: string;
  rawDegreeType: string;
  degreeDate: string;
  degreePlace: string | null;
  status: string;
  isDeceased: boolean;
}

export interface SameDateExemplificationGroup {
  groupKey: string; // e.g. "4th_degree::2016-08-14"
  degreeCategory: DegreeCategoryKey;
  degreeLabel: string;
  degreeDate: string; // YYYY-MM-DD
  knownPlaces: string[];
  missingPlaceCount: number;
  companions: SameDateCompanion[];
}

export function normalizeDegreeCategory(rawType?: string | null): {
  key: DegreeCategoryKey;
  label: string;
} | null {
  const dt = String(rawType || '').trim().toLowerCase();
  if (!dt) return null;

  if (dt.includes('5th') || dt.includes('fifth') || dt.includes('noble')) {
    return { key: '5th_degree', label: '5th Degree (Noble Temple)' };
  }
  if (dt.includes('4th') || dt.includes('fourth') || dt.includes('chevalier')) {
    return { key: '4th_degree', label: '4th Degree (Order of the Chevalier)' };
  }
  if (
    dt.includes('2nd') ||
    dt.includes('second') ||
    dt.includes('3rd') ||
    dt.includes('third')
  ) {
    return { key: '2nd_3rd_degree', label: '2nd & 3rd Degrees' };
  }
  if (dt.includes('1st') || dt.includes('first') || dt.includes('initiation')) {
    return { key: '1st_degree', label: '1st Degree (Initiation)' };
  }
  return null;
}

function normalizeIsoDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

/**
 * Groups ALL non-system members (including deceased/transferred brothers, whose memories
 * often confirm historical ceremonies) by normalized Degree Category + Exact Date (YYYY-MM-DD).
 * Does NOT assume same venue; surfaces all recorded venues + missing gaps to help verify records.
 */
export function computeSameDateExemplificationGroups(
  members: any[]
): SameDateExemplificationGroup[] {
  const groupMap = new Map<string, SameDateExemplificationGroup>();

  for (const m of members) {
    if (!m || isSystemMember(m)) continue;

    const degrees = Array.isArray(m.degrees) ? m.degrees : [];
    const displayTitle = formatMemberTitle(m.title, degrees);
    const fullName = `${displayTitle} ${m.first_name || ''} ${m.surname || ''}`.replace(/\s+/g, ' ').trim();
    const isDeceased = Boolean(m.is_deceased) || String(m.status || '').toLowerCase() === 'deceased';
    const memberStatus = isDeceased ? 'Memorial Roll' : (m.status || 'Active');

    const perMemberSeenGroups = new Map<string, SameDateCompanion>();

    for (const d of degrees) {
      const cat = normalizeDegreeCategory(d?.degree_type);
      const dateStr = normalizeIsoDate(d?.degree_date);
      if (!cat || !dateStr) continue;

      const gKey = `${cat.key}::${dateStr}`;
      const place = d?.degree_place && String(d.degree_place).trim() ? String(d.degree_place).trim() : null;

      const existingComp = perMemberSeenGroups.get(gKey);
      if (!existingComp || (!existingComp.degreePlace && place)) {
        perMemberSeenGroups.set(gKey, {
          memberId: m.id,
          degreeRecordId: d?.id || null,
          fullName,
          rawDegreeType: d?.degree_type || cat.label,
          degreeDate: dateStr,
          degreePlace: place,
          status: memberStatus,
          isDeceased,
        });
      }
    }

    // Fallback: if brother has no 1st Degree row in degrees, include initiationDate if non-transferee
    const has1stInDegrees = Array.from(perMemberSeenGroups.keys()).some((k) => k.startsWith('1st_degree::'));
    if (!has1stInDegrees) {
      const initRec = getMemberInitiationRecord(m);
      const initDate = normalizeIsoDate(initRec.initiationDate);
      if (initDate) {
        const gKey = `1st_degree::${initDate}`;
        perMemberSeenGroups.set(gKey, {
          memberId: m.id,
          degreeRecordId: null,
          fullName,
          rawDegreeType: '1st Degree (Initiation)',
          degreeDate: initDate,
          degreePlace: initRec.initiationPlace || m.degree1_place || null,
          status: memberStatus,
          isDeceased,
        });
      }
    }

    for (const [gKey, companion] of perMemberSeenGroups.entries()) {
      const [catKey] = gKey.split('::') as [DegreeCategoryKey, string];
      const catMeta =
        catKey === '5th_degree'
          ? '5th Degree (Noble Temple)'
          : catKey === '4th_degree'
          ? '4th Degree (Order of the Chevalier)'
          : catKey === '2nd_3rd_degree'
          ? '2nd & 3rd Degrees'
          : '1st Degree (Initiation)';

      let group = groupMap.get(gKey);
      if (!group) {
        group = {
          groupKey: gKey,
          degreeCategory: catKey,
          degreeLabel: catMeta,
          degreeDate: companion.degreeDate,
          knownPlaces: [],
          missingPlaceCount: 0,
          companions: [],
        };
        groupMap.set(gKey, group);
      }

      group.companions.push(companion);
      if (companion.degreePlace) {
        if (!group.knownPlaces.includes(companion.degreePlace)) {
          group.knownPlaces.push(companion.degreePlace);
        }
      } else {
        group.missingPlaceCount++;
      }
    }
  }

  // Sort groups by date descending (newest first), and within each group alphabetically
  return Array.from(groupMap.values())
    .map((g) => ({
      ...g,
      companions: g.companions.sort((a, b) => a.fullName.localeCompare(b.fullName)),
    }))
    .sort((a, b) => b.degreeDate.localeCompare(a.degreeDate));
}
