/**
 * ============================================================================
 * KSJI COMMANDERY #500 CANONICAL TRUTHS & BUSINESS DOMAIN CONSTANTS
 * ============================================================================
 */

export const KSJI_COMMANDERY_CONSTANTS = {
  COMMANDERY_NUMBER: 500,
  COMMANDERY_NAME: 'St. Margaret-Mary Commandery',
  PARISH: 'St. Margaret-Mary Catholic Parish, Dansoman',
  CHARTER_DATE: '1995-12-30', // 30th December 1995
  GENESIS_WELFARE_YEAR: 2022,
};

/**
 * Canonical Meeting Venue Presets & Geofence Coordinates
 * 1. St. Bernadette Soubirous School, Dansoman (Regular plenary / meeting grounds)
 * 2. St. Margaret Mary Hall, Dansoman (Parish Hall & Church compound)
 */
export const KSJI_VENUE_PRESETS = [
  {
    id: 'st_bernadette',
    name: 'St. Bernadette Soubirous School',
    full_name: 'St. Bernadette Soubirous School, Dansoman',
    short_name: 'St. Bernadette School',
    address: 'Sorghum St / Fancy Rd, Dansoman, Accra',
    plus_code: 'HP5H+MGX Accra',
    dms: `5°33'33.3"N 0°16'16.2"W`,
    latitude: 5.55925,
    longitude: -0.271167,
    default_radius_meters: 150, // 150m covers the full school grounds and hall
    icon: '🏫',
    description: 'Regular Plenary Meeting Grounds',
    is_default: true,
  },
  {
    id: 'st_margaret_mary_hall',
    name: 'St. Margaret Mary Hall',
    full_name: 'St. Margaret-Mary Parish Hall, Dansoman',
    short_name: 'St. Margaret Mary Hall',
    address: 'St. Margaret-Mary Catholic Parish Compound, Dansoman',
    plus_code: 'HP6J+955 Accra',
    dms: `5°33'37.7"N 0°16'11.5"W`,
    latitude: 5.560486,
    longitude: -0.269855,
    default_radius_meters: 120, // 120m covers the parish hall, church grounds, and parking
    icon: '🏛️',
    description: 'Parish Hall & Church Compound',
    is_default: false,
  },
] as const;

export const KSJI_MEETING_LOCATION = {
  VENUE_NAME: KSJI_VENUE_PRESETS[0].name,
  FULL_VENUE: KSJI_VENUE_PRESETS[0].full_name,
  ADDRESS: KSJI_VENUE_PRESETS[0].address,
  PLUS_CODE: KSJI_VENUE_PRESETS[0].plus_code,
  DMS: KSJI_VENUE_PRESETS[0].dms,
  LATITUDE: KSJI_VENUE_PRESETS[0].latitude,
  LONGITUDE: KSJI_VENUE_PRESETS[0].longitude,
  DEFAULT_RADIUS_METERS: KSJI_VENUE_PRESETS[0].default_radius_meters,
};

/**
 * Identifies if a coordinate matches one of our known venue presets within 100 meters.
 */
export function getMatchingVenuePreset(lat?: number | null, lon?: number | null) {
  if (lat == null || lon == null || isNaN(lat) || isNaN(lon)) return null;
  for (const preset of KSJI_VENUE_PRESETS) {
    const dLat = (lat - preset.latitude) * 111000;
    const dLon = (lon - preset.longitude) * 111000 * Math.cos((lat * Math.PI) / 180);
    const dist = Math.sqrt(dLat * dLat + dLon * dLon);
    if (dist <= 100) {
      return preset;
    }
  }
  return null;
}

/**
 * Checks if a given longitude appears to have the common mistyped extra zero
 * (e.g. -0.027... instead of -0.271...).
 */
export function hasMistypedAccraLongitude(lon: number | string): boolean {
  const n = typeof lon === 'string' ? parseFloat(lon) : lon;
  if (isNaN(n)) return false;
  // If between -0.08 and 0, user likely missed the 2 or typed -0.027 instead of -0.271
  return n > -0.1 && n < 0;
}

/**
 * ============================================================================
 * MEETING & EVENT CATEGORIZATION DOMAIN LOGIC
 * ============================================================================
 * Categorizes Commandery gatherings into:
 * 1. GENERAL_MEETING: Regular monthly meeting of all active members (60% attendance rule)
 * 2. TRUSTEES_MEETING: Monthly Board of Trustees meeting preceding the general meeting
 * 3. EVENT: Fraternal functions (Parades, Drills, Masses, Funerals, Retreats, Exemplifications)
 */

export type MeetingCategory = 'GENERAL_MEETING' | 'TRUSTEES_MEETING' | 'EVENT';

export interface MeetingCategoryConfig {
  id: MeetingCategory;
  label: string;
  shortLabel: string;
  icon: string;
  badgeBg: string;
  badgeColor: string;
  borderColor: string;
  description: string;
}

export const MEETING_CATEGORIES: Record<MeetingCategory, MeetingCategoryConfig> = {
  GENERAL_MEETING: {
    id: 'GENERAL_MEETING',
    label: 'Monthly General Meeting',
    shortLabel: 'General Meeting',
    icon: '👑',
    badgeBg: '#e0f2fe',
    badgeColor: '#0369a1',
    borderColor: '#7dd3fc',
    description: 'Regular monthly plenary meeting of all active members. Basis for the 60% Good Standing attendance requirement.',
  },
  TRUSTEES_MEETING: {
    id: 'TRUSTEES_MEETING',
    label: 'Board of Trustees Meeting',
    shortLabel: 'Board of Trustees',
    icon: '🏛️',
    badgeBg: '#f3e8ff',
    badgeColor: '#7e22ce',
    borderColor: '#d8b4fe',
    description: 'Precedes monthly general meeting. Attended by Board of Trustees, Past Worthy Presidents, and key officers.',
  },
  EVENT: {
    id: 'EVENT',
    label: 'Commandery Event / Fraternal Function',
    shortLabel: 'Event / Function',
    icon: '🎖️',
    badgeBg: '#fef3c7',
    badgeColor: '#b45309',
    borderColor: '#fcd34d',
    description: 'Fraternal activities including Church Parades, Drills & Inspections, Requiem Masses, Funerals, Exemplifications, and Retreats.',
  },
};

/**
 * Categorizes a meeting by title, detecting Board of Trustees meetings,
 * special events/parades/drills, or standard monthly general meetings.
 */
export function getMeetingCategory(titleOrMeeting: string | { title?: string; meeting_type?: string } | null | undefined): MeetingCategory {
  if (!titleOrMeeting) return 'GENERAL_MEETING';

  // 0. Explicit database column (highest precedence)
  if (typeof titleOrMeeting === 'object') {
    if (
      titleOrMeeting.meeting_type === 'TRUSTEES_MEETING' ||
      titleOrMeeting.meeting_type === 'EVENT' ||
      titleOrMeeting.meeting_type === 'GENERAL_MEETING'
    ) {
      return titleOrMeeting.meeting_type;
    }
  }

  const title = typeof titleOrMeeting === 'string' ? titleOrMeeting : (titleOrMeeting.title || '');
  const lower = title.toLowerCase();

  // 1. Board of Trustees Meeting (preceding general meeting)
  if (
    lower.includes('trustee') ||
    lower.includes('board of trustee') ||
    lower.includes('bot meeting') ||
    lower.includes('[bot]') ||
    lower.includes('[board of trustees]') ||
    lower.includes('bot session')
  ) {
    return 'TRUSTEES_MEETING';
  }

  // 2. Fraternal Events & Functions
  if (
    lower.includes('parade') ||
    lower.includes('inspection') ||
    lower.includes('drill') ||
    lower.includes('requiem') ||
    lower.includes('funeral') ||
    lower.includes('mass') ||
    lower.includes('retreat') ||
    lower.includes('exemplification') ||
    lower.includes('anniversary') ||
    lower.includes('harvest') ||
    lower.includes('picnic') ||
    lower.includes('[event]') ||
    lower.includes('fraternal function') ||
    lower.includes('special event') ||
    lower.includes('seminar') ||
    lower.includes('workshop') ||
    lower.includes('recollection')
  ) {
    return 'EVENT';
  }

  // 3. Default to Monthly General Meeting
  return 'GENERAL_MEETING';
}

/**
 * Returns configuration object for a meeting category.
 */
export function getMeetingCategoryConfig(titleOrMeeting: string | { title?: string } | null | undefined): MeetingCategoryConfig {
  const cat = getMeetingCategory(titleOrMeeting);
  return MEETING_CATEGORIES[cat] || MEETING_CATEGORIES.GENERAL_MEETING;
}

/**
 * Determines whether a brother was on the active roll of the Commandery
 * on the specific date of a meeting (point-in-time historical roll evaluation).
 *
 * Accounts for:
 * - Initiations later in the year (brothers are not marked absent prior to joining)
 * - Deceased members (brothers who passed away remain on the roll for sessions before their death)
 * - Transfers out & dismissals based on effective date
 */
export function isMemberActiveAtMeeting(
  member: {
    id: string;
    date_joined?: string | null;
    is_deceased?: boolean | null;
    status?: string | null;
    date_of_death?: string | null;
    transfer_date?: string | null;
    date_of_dismissal?: string | null;
  },
  meetingDate: string | Date,
  attMemberIds?: Set<string>,
  absMemberIds?: Set<string>
): boolean {
  if (attMemberIds && attMemberIds.has(member.id)) return true;
  if (absMemberIds && absMemberIds.has(member.id)) return true;

  const meetingDay = typeof meetingDate === 'string'
    ? meetingDate.substring(0, 10)
    : meetingDate.toISOString().substring(0, 10);

  // 1. Not yet joined / initiated
  if (member.date_joined) {
    const joinDay = member.date_joined.substring(0, 10);
    if (joinDay > meetingDay) return false;
  }

  // 2. Deceased:
  // If date_of_death is recorded, they were active if the meeting occurred before their death.
  if (member.is_deceased || member.status === 'Deceased' || member.date_of_death) {
    if (member.date_of_death) {
      const deathDay = member.date_of_death.substring(0, 10);
      if (deathDay <= meetingDay) return false;
    } else {
      return false;
    }
  }

  // 3. Transferred Out:
  if (member.status === 'Transfer-Out' || member.transfer_date) {
    if (member.transfer_date) {
      const transferDay = member.transfer_date.substring(0, 10);
      if (transferDay <= meetingDay) return false;
    } else {
      return false;
    }
  }

  // 4. Dismissed:
  if (member.status === 'Dismissed' || member.date_of_dismissal) {
    if (member.date_of_dismissal) {
      const dismissalDay = member.date_of_dismissal.substring(0, 10);
      if (dismissalDay <= meetingDay) return false;
    } else {
      return false;
    }
  }

  return true;
}

/**
 * Pre-defined Event & Meeting Title Presets for 1-Click scheduling
 */
export const EVENT_TEMPLATE_PRESETS = [
  {
    category: 'GENERAL_MEETING' as MeetingCategory,
    name: 'Monthly General Meeting',
    icon: '👑',
    defaultTitle: (month: string, year: number) => `${month} ${year} General Meeting`,
  },
  {
    category: 'TRUSTEES_MEETING' as MeetingCategory,
    name: 'Board of Trustees Meeting',
    subtitle: 'Preceding General Meeting',
    icon: '🏛️',
    defaultTitle: (month: string, year: number) => `Board of Trustees Meeting (${month} ${year})`,
  },
  {
    category: 'EVENT' as MeetingCategory,
    name: 'Church Parade & Mass',
    icon: '⛪',
    defaultTitle: (month: string, year: number) => `Church Parade & Thanksgiving Mass (${month} ${year})`,
  },
  {
    category: 'EVENT' as MeetingCategory,
    name: 'Commandery Drill & Inspection',
    icon: '⚔️',
    defaultTitle: (month: string, year: number) => `Commandery Drill & Uniform Inspection (${month} ${year})`,
  },
  {
    category: 'EVENT' as MeetingCategory,
    name: 'Requiem Mass / Funeral Turnout',
    icon: '🕯️',
    defaultTitle: (month: string, year: number) => `Requiem Mass & Fraternal Turnout`,
  },
  {
    category: 'EVENT' as MeetingCategory,
    name: 'Spiritual Retreat & Recollection',
    icon: '🕊️',
    defaultTitle: (month: string, year: number) => `Spiritual Retreat & Recollection (${year})`,
  },
  {
    category: 'EVENT' as MeetingCategory,
    name: 'Exemplification of Degrees',
    icon: '📜',
    defaultTitle: (month: string, year: number) => `Exemplification of Degrees (${year})`,
  },
] as const;


export const KSJI_TERMINOLOGY = {
  DEGREE_SECTION: 'Exemplification',
  EXEMPLIFIED: 'Exemplified into the',
  NOBLE_BROTHER: 'Noble Brother',
  ROLL_OF_HONOUR: 'Roll of Honour',
  REST_IN_PEACE: 'Rest in Peace',
  PASSED_TO_ETERNITY: 'Passed into Eternity',
  CHARTER_TRANSFEREE: 'Charter Foundation Member',
  CHARTER_CLASS: 'Charter Day Inauguration Class',
};

/**
 * 1. CHARTER & FOUNDATION TRUTHS:
 * - Commandery #500 received its charter and came into being on 30th December 1995.
 * - Any initiation date strictly BEFORE 1995-12-30 indicates the brother was initiated
 *   in a mother commandery and transferred into #500 on Charter Day as a founding roll member.
 * - 30th December 1995 is the Charter Day Inauguration Class (Entry 14 in Roll Book).
 * - 1996+ are locally initiated Commandery #500 cohorts.
 */
export function isPreCharterInitiation(dateStr: string | null | undefined): boolean {
  if (!dateStr) return false;
  const clean = dateStr.split('T')[0];
  return clean < KSJI_COMMANDERY_CONSTANTS.CHARTER_DATE;
}

export function isCharterDayInitiation(dateStr: string | null | undefined): boolean {
  if (!dateStr) return false;
  const clean = dateStr.split('T')[0];
  return clean === KSJI_COMMANDERY_CONSTANTS.CHARTER_DATE;
}

/**
 * Categorizes a date or year into its official historical era:
 * - CHARTER_FOUNDATION: 1964–1999 (Includes pre-1995 transferees + 1995 charter class + 1997–1999 local cohorts)
 * - ERA_2000s: 2000–2009
 * - ERA_2010s: 2010–2019
 * - ERA_2020s: 2020–Present
 */
export function getHistoricalEra(dateOrYear: string | number | null | undefined): 'CHARTER_FOUNDATION' | '2000s' | '2010s' | '2020s' | 'UNKNOWN' {
  if (!dateOrYear) return 'UNKNOWN';
  let year: number;
  if (typeof dateOrYear === 'number') {
    year = dateOrYear;
  } else {
    const yrStr = dateOrYear.substring(0, 4);
    year = parseInt(yrStr, 10);
  }
  if (isNaN(year)) return 'UNKNOWN';
  if (year < 2000) return 'CHARTER_FOUNDATION';
  if (year < 2010) return '2000s';
  if (year < 2020) return '2010s';
  return '2020s';
}

/**
 * Resolves the member's true initiation record into the Order of KSJI vs their Commandery #500 join date.
 * - For a brother initiated directly at #500: initiation date matches date_joined.
 * - For a brother who transferred into #500 (e.g. from Hohoe): initiation date is from his 1st Degree record.
 */
export function getMemberInitiationRecord(member: any): {
  initiationDate: string | null;
  initiationPlace: string | null;
  isTransferee: boolean;
  transferFrom: string | null;
} {
  if (!member) {
    return { initiationDate: null, initiationPlace: null, isTransferee: false, transferFrom: null };
  }

  const transferFrom = member.transfer_from && String(member.transfer_from).trim() ? String(member.transfer_from).trim() : null;
  const isTransferee = Boolean(transferFrom);

  // 1. Search in member.degrees for 1st Degree / Initiation
  if (Array.isArray(member.degrees) && member.degrees.length > 0) {
    const firstDeg = member.degrees.find((d: any) => {
      const type = String(d.degree_type || '').toLowerCase();
      return type.includes('1st') || type.includes('first') || type.includes('initiation');
    });
    if (firstDeg && firstDeg.degree_date) {
      return {
        initiationDate: firstDeg.degree_date,
        initiationPlace: firstDeg.degree_place || member.degree1_place || null,
        isTransferee,
        transferFrom
      };
    }
  }

  // 2. Fallback: If not a transferee and date_joined is present, that is their initiation date at #500
  if (!isTransferee && member.date_joined) {
    return {
      initiationDate: member.date_joined,
      initiationPlace: member.degree1_place || 'St. Margaret-Mary #500',
      isTransferee: false,
      transferFrom: null
    };
  }

  return {
    initiationDate: null,
    initiationPlace: member.degree1_place || null,
    isTransferee,
    transferFrom
  };
}

/**
 * 2. DECEASED, DISMISSED & MEMORIAL TRUTHS:
 * - Deceased members are NEVER deleted from the database.
 * - Avoid clinical/morbid words like "Necrology".
 * - If a brother died while an active member: "Roll of Honour / Rest in Peace" (🕊️).
 * - If a dismissed brother later died: "Passed into Eternity" (✝) — acknowledge their passing
 *   with Christian dignity without creating the impression they passed as an active brother.
 */
export function formatFraternalStanding(status: string | null | undefined, isDeceased?: boolean | null, transferTo?: string | null) {
  const isDec = Boolean(isDeceased || status === 'Deceased');
  const s = String(status || '').trim();

  if (s === 'Dismissed' && isDec) {
    return {
      label: 'Passed into Eternity (Dismissed)',
      badge: '✝ Passed into Eternity',
      bg: '#f1f5f9',
      color: '#475569',
      border: '#cbd5e1',
      memorialStyle: 'dismissed_deceased' as const,
      isMemorial: true,
    };
  }

  if (isDec || s === 'Deceased') {
    return {
      label: 'Roll of Honour (Rest in Peace)',
      badge: '🕊️ Roll of Honour',
      bg: '#ffedd5',
      color: '#c2410c',
      border: '#fdba74',
      memorialStyle: 'roll_of_honour' as const,
      isMemorial: true,
    };
  }

  if (s === 'Transfer-Out' || transferTo) {
    return {
      label: `Transferred Out${transferTo ? ` (${transferTo})` : ''}`,
      badge: '🔄 Transferred',
      bg: '#e0f2fe',
      color: '#0369a1',
      border: '#bae6fd',
      memorialStyle: 'none' as const,
      isMemorial: false,
    };
  }

  if (s === 'Dismissed') {
    return {
      label: 'Dismissed',
      badge: '🚫 Dismissed',
      bg: '#f1f5f9',
      color: '#64748b',
      border: '#cbd5e1',
      memorialStyle: 'none' as const,
      isMemorial: false,
    };
  }

  if (s === 'Archived Roll') {
    return {
      label: 'Archived Roll Book Record',
      badge: '📜 Roll Book',
      bg: '#fef3c7',
      color: '#92400e',
      border: '#fde68a',
      memorialStyle: 'none' as const,
      isMemorial: false,
    };
  }

  return {
    label: 'Active Member',
    badge: '🟢 Active',
    bg: '#dcfce7',
    color: '#15803d',
    border: '#86efac',
    memorialStyle: 'none' as const,
    isMemorial: false,
  };
}

/**
 * 3. BILLING, DUES & AUTOMATED COMMUNICATION EXCLUSIONS:
 * - Billing and dues assessment MUST explicitly filter out members who are:
 *   Deceased, Dismissed, or Transferred-Out.
 * - Deceased members remain archived forever, but should NEVER receive annual dues bills,
 *   welfare arrears warnings, or automated broadcast reminders.
 */
export function isBillableMember(m: {
  status?: string | null;
  is_deceased?: boolean | null;
  date_of_death?: string | null;
  date_of_dismissal?: string | null;
  transfer_to?: string | null;
  first_name?: string | null;
  surname?: string | null;
}): boolean {
  if (m.is_deceased === true || Boolean(m.date_of_death)) return false;
  if (Boolean(m.date_of_dismissal) || Boolean(m.transfer_to)) return false;
  const s = String(m.status || '').trim().toLowerCase();
  if (['deceased', 'dismissed', 'transfer-out', 'transferred', 'system'].includes(s)) return false;
  if (isSystemMember(m)) return false;
  return true;
}

/**
 * 4. INITIATION COHORT TRUTHS:
 * - A member's cohort is determined STRICTLY by their 1st Degree Initiation Date.
 * - Standing (Active/Deceased/Dismissed/Transferred) does not remove a brother from his cohort.
 * - Multiple cohorts can and do occur within the same calendar year.
 */
export function getCohortBadge(dateStr: string | null | undefined): {
  label: string;
  isPreCharter: boolean;
  isCharterDay: boolean;
} {
  if (isPreCharterInitiation(dateStr)) {
    return {
      label: '🏛️ Charter Foundation (Pre-1995 Transferees)',
      isPreCharter: true,
      isCharterDay: false,
    };
  }
  if (isCharterDayInitiation(dateStr)) {
    return {
      label: '🎉 Commandery #500 Charter Day Class (30-12-1995)',
      isPreCharter: false,
      isCharterDay: true,
    };
  }
  return {
    label: '⚔️ Commandery #500 Initiation Class',
    isPreCharter: false,
    isCharterDay: false,
  };
}

/**
 * Identifies fictitious/system accounts (such as Operational Outflows accounts)
 * that should be excluded from member rosters, member lists, search tables, and executive dashboards.
 */
export function isSystemMember(member: any): boolean {
  if (!member) return false;
  if (member.id === 'f0000000-0000-0000-0000-000000000000') return true;
  if (member.is_system === true || member.is_fictitious === true) return true;
  if (member.member_type === 'system' || member.member_type === 'fictitious' || member.member_type === 'operational') return true;

  const fullText = [
    member.title,
    member.first_name,
    member.other_names,
    member.surname,
    member.email
  ].filter(Boolean).join(' ').toLowerCase();

  return (
    fullText.includes('system account') ||
    fullText.includes('operational outflows') ||
    fullText.includes('operational outflow') ||
    fullText.includes('commandery welfare account') ||
    fullText.includes('welfare account (operational') ||
    fullText.includes('welfare account') ||
    fullText.includes('fictitious')
  );
}

/**
 * 5. DEGREE PROGRESSION, ADDRESS & HONORIFIC TITLES (CANONICAL TRUTHS):
 * - 1st Degree (Initiation): Addressed as Brother ("Bro.").
 * - 2nd & 3rd Degrees: Addressed as Brother ("Bro.").
 * - 4th Degree: Exemplified into the Fourth Degree; becomes a Chevalier
 *   and member of the Chapter of Chevaliers (e.g., Archbishop William Porter Chapter of Chevaliers).
 *   IMPORTANT: Chevaliers are NOT addressed as "Chevalier" in everyday fraternal life;
 *   they are still addressed and referred to as "Bro." / "Brother".
 * - 5th Degree ("Noble Degree"): Exemplified into / Attained the Fifth Degree; becomes a Noble Brother
 *   ("N/B") and member of the Nobles' Temple (e.g., Accra West Nobles' Temple).
 *
 * CANONICAL TRUTH & ADDRESS CONVENTIONS:
 * 1. "Bro." is the universal, standard form of address for ALL members who are yet to attain the Noble Degree.
 * 2. The title "Noble Brother" (N/B) is STRICTLY reserved for brothers who have achieved the 5th Degree.
 * 3. Chevaliers (4th Degree) hold the rank and Chapter affiliation of Chevalier, but their fraternal title remains "Bro.".
 * 4. Uniform Ranks Distinction: If a brother is in the uniform ranks (possesses a military uniform),
 *    he can optionally be addressed by a military rank/title that sets him apart, but this distinction
 *    is not rigidly enforced. Therefore, "Bro." remains standard and appropriate for all pre-Noble brothers.
 */
export function hasAchieved5thDegree(degrees?: Array<{ degree_type?: string | null }> | null): boolean {
  if (!degrees || !Array.isArray(degrees)) return false;
  return degrees.some(d => {
    const dt = String(d?.degree_type || '').toLowerCase();
    return dt.includes('5th') || dt.includes('fifth') || dt.includes('noble');
  });
}

export function hasAchieved4thDegree(degrees?: Array<{ degree_type?: string | null }> | null): boolean {
  if (!degrees || !Array.isArray(degrees)) return false;
  return degrees.some(d => {
    const dt = String(d?.degree_type || '').toLowerCase();
    return dt.includes('4th') || dt.includes('fourth') || dt.includes('chevalier');
  });
}

/**
 * Returns the fraternal rank/status of a member:
 * - 5th Degree -> 'Noble Brother'
 * - 4th Degree -> 'Chevalier' (institutionally in Chapter of Chevaliers)
 * - 1st/2nd/3rd Degree -> 'Brother'
 */
export function getCanonicalDegreeRank(
  degrees?: Array<{ degree_type?: string | null }> | null,
  options?: { short?: boolean }
): string {
  if (hasAchieved5thDegree(degrees)) {
    return options?.short ? 'N/B' : KSJI_TERMINOLOGY.NOBLE_BROTHER;
  }
  if (hasAchieved4thDegree(degrees)) {
    return 'Chevalier';
  }
  return options?.short ? 'Bro.' : 'Brother';
}

export interface OfficialDegreeDetail {
  degreeLevel: 1 | 2 | 3 | 4 | 5;
  degreeName: 'Noble' | 'Chevalier' | 'Knight';
  fullTitle: string;
  badgeLabel: string;
  templeAffiliation: string | null;
  icon: string;
}

/**
 * Resolves full degree credentials, temple affiliations, and badges.
 */
export function getOfficialDegreeDetail(
  degrees?: Array<{ degree_type?: string | null }> | null
): OfficialDegreeDetail {
  if (hasAchieved5thDegree(degrees)) {
    return {
      degreeLevel: 5,
      degreeName: 'Noble',
      fullTitle: 'Noble (5th Degree Temple)',
      badgeLabel: 'Noble (5th Degree)',
      templeAffiliation: "Nobles' Temple",
      icon: '👑',
    };
  }
  if (hasAchieved4thDegree(degrees)) {
    return {
      degreeLevel: 4,
      degreeName: 'Chevalier',
      fullTitle: 'Chevalier (4th Degree Temple)',
      badgeLabel: 'Chevalier (4th Degree)',
      templeAffiliation: 'Chevaliers Temple',
      icon: '⚔️',
    };
  }
  return {
    degreeLevel: 1,
    degreeName: 'Knight',
    fullTitle: 'Knight of St. John',
    badgeLabel: 'Knight (1st–3rd Degree)',
    templeAffiliation: null,
    icon: '🛡️',
  };
}

export interface LeadershipOfficeSummary {
  activeOffice: string | null;
  isCurrentPresident: boolean;
  isPastPresident: boolean;
  pastPresidentTitle: string | null;
  allOfficesHeld: string[];
}

export interface MemberLatestPositionResult {
  title: string;
  isCurrent: boolean;
  dateFrom?: string | null;
  dateTo?: string | null;
  level?: string | null;
}

/**
 * Returns true if the position level belongs to the Local Commandery (or is unspecified legacy Local).
 */
export function isLocalCommanderyLevel(level?: string | null): boolean {
  const normalized = String(level || '').trim().toLowerCase();
  return normalized === '' || normalized === 'local';
}

function normalizePositionDate(
  raw?: string | null,
  boundary: 'start' | 'end' = 'start'
): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{4}-\d{2}$/.test(s)) return `${s}-${boundary === 'start' ? '01' : '31'}`;
  if (/^\d{4}$/.test(s)) return `${s}-${boundary === 'start' ? '01-01' : '12-31'}`;
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

/**
 * Determines whether a leadership position record is currently active as of refDate.
 * Undated claims (missing both date_from and date_to) are never treated as active.
 */
export function isPositionActive(
  pos?: { date_from?: string | null; date_to?: string | null } | null,
  refDate: Date = new Date()
): boolean {
  if (!pos) return false;
  const fromIso = normalizePositionDate(pos.date_from, 'start');
  const toIso = normalizePositionDate(pos.date_to, 'end');
  if (!fromIso && !toIso) return false;

  const refIso = refDate.toISOString().slice(0, 10);
  if (fromIso && fromIso > refIso) return false;
  if (toIso && toIso < refIso) return false;
  return true;
}

/**
 * Determines whether a leadership position record has strictly concluded prior to refDate.
 */
export function isPositionConcluded(
  pos?: { date_to?: string | null } | null,
  refDate: Date = new Date()
): boolean {
  if (!pos) return false;
  const toIso = normalizePositionDate(pos.date_to, 'end');
  if (!toIso) return false;
  const refIso = refDate.toISOString().slice(0, 10);
  return toIso < refIso;
}

export function isCommanderyPresidentTitle(title?: string | null): boolean {
  const t = String(title || '').trim().toLowerCase();
  if (!t || t.includes('vice') || t.includes('past') || t === 'pwp') return false;
  return t === 'president' || t === 'worthy president';
}

/**
 * Resolves the true latest / current executive office or leadership position held by a member.
 *
 * Rules:
 * 1. Currently active positions covering today (date_from <= today && (!date_to || date_to >= today)) take highest priority.
 * 2. Local Commandery positions take precedence over external/other levels when both are active.
 * 3. Past positions with official dates take second priority, ordered descending by date_from.
 * 4. Undated position claims from forms (where neither date_from nor date_to are provided) have lowest priority
 *    and NEVER supersede dated appointments or official administration positions.
 * 5. If no relational positions exist, gracefully falls back to uniform_positions if populated.
 */
export function resolveMemberLatestPosition(
  positions?: Array<{
    position_title?: string | null;
    date_from?: string | null;
    date_to?: string | null;
    level?: string | null;
  }> | null,
  fallbackUniformPositions?: string | null
): MemberLatestPositionResult | null {
  const refDate = new Date();

  const valid = (positions || []).filter(
    (p) => p && typeof p.position_title === 'string' && p.position_title.trim() !== ''
  );

  if (valid.length === 0) {
    if (fallbackUniformPositions && fallbackUniformPositions.trim()) {
      const parts = fallbackUniformPositions.split(',').map((p) => p.trim()).filter(Boolean);
      return {
        title: parts[0] || fallbackUniformPositions.trim(),
        isCurrent: false,
      };
    }
    return null;
  }

  const sorted = [...valid].sort((a, b) => {
    const aHasDates = !!(normalizePositionDate(a.date_from, 'start') || normalizePositionDate(a.date_to, 'end'));
    const bHasDates = !!(normalizePositionDate(b.date_from, 'start') || normalizePositionDate(b.date_to, 'end'));

    // Dated appointments always supersede undated claims
    if (aHasDates && !bHasDates) return -1;
    if (!aHasDates && bHasDates) return 1;

    // Both dated: check if currently active
    const aIsActive = isPositionActive(a, refDate);
    const bIsActive = isPositionActive(b, refDate);

    if (aIsActive && !bIsActive) return -1;
    if (!aIsActive && bIsActive) return 1;

    // Prefer Local Commandery office over external level when tied
    const aLocal = isLocalCommanderyLevel(a.level);
    const bLocal = isLocalCommanderyLevel(b.level);
    if (aLocal && !bLocal) return -1;
    if (!aLocal && bLocal) return 1;

    // Sort by most recent start date
    const aStart = a.date_from || '';
    const bStart = b.date_from || '';
    if (bStart !== aStart) return bStart.localeCompare(aStart);

    const aEnd = a.date_to || '';
    const bEnd = b.date_to || '';
    return bEnd.localeCompare(aEnd);
  });

  const best = sorted[0];
  if (!best) return null;

  return {
    title: best.position_title!.trim(),
    isCurrent: isPositionActive(best, refDate),
    dateFrom: best.date_from,
    dateTo: best.date_to,
    level: best.level,
  };
}

/**
 * Evaluates leadership history to extract active executive offices, incumbent President, and Past Worthy President status.
 * Undated claims from forms never supersede dated records and are never assumed active.
 */
export function getLeadershipOfficeSummary(
  positions?: Array<{ position_title?: string | null; date_from?: string | null; date_to?: string | null; level?: string | null }> | null
): LeadershipOfficeSummary {
  if (!positions || !Array.isArray(positions) || positions.length === 0) {
    return { activeOffice: null, isCurrentPresident: false, isPastPresident: false, pastPresidentTitle: null, allOfficesHeld: [] };
  }

  const refDate = new Date();
  let activeOffice: string | null = null;
  let isCurrentPresident = false;
  let hasPastPresidency = false;
  const allOfficesHeld: string[] = [];

  // Sort positions so dated active Local positions rank first, then other active, then past dated, then undated
  const sorted = [...positions].sort((a, b) => {
    const aHasDates = !!(normalizePositionDate(a.date_from, 'start') || normalizePositionDate(a.date_to, 'end'));
    const bHasDates = !!(normalizePositionDate(b.date_from, 'start') || normalizePositionDate(b.date_to, 'end'));

    if (aHasDates && !bHasDates) return -1;
    if (!aHasDates && bHasDates) return 1;

    const aIsActive = isPositionActive(a, refDate);
    const bIsActive = isPositionActive(b, refDate);

    if (aIsActive && !bIsActive) return -1;
    if (!aIsActive && bIsActive) return 1;

    const aLocal = isLocalCommanderyLevel(a.level);
    const bLocal = isLocalCommanderyLevel(b.level);
    if (aLocal && !bLocal) return -1;
    if (!aLocal && bLocal) return 1;

    const aStart = a.date_from || '';
    const bStart = b.date_from || '';
    if (bStart !== aStart) return bStart.localeCompare(aStart);

    return (b.date_to || '').localeCompare(a.date_to || '');
  });

  for (const pos of sorted) {
    const title = (pos.position_title || '').trim();
    if (!title) continue;

    if (!allOfficesHeld.includes(title)) {
      allOfficesHeld.push(title);
    }

    const titleLower = title.toLowerCase();
    const isLocal = isLocalCommanderyLevel(pos.level);
    const active = isPositionActive(pos, refDate);
    const concluded = isPositionConcluded(pos, refDate);

    if (active && !activeOffice) {
      activeOffice = title;
    }

    if (isLocal && isCommanderyPresidentTitle(title)) {
      if (active) {
        isCurrentPresident = true;
      } else if (concluded) {
        hasPastPresidency = true;
      }
    } else if (isLocal && (titleLower.includes('past worthy president') || titleLower.includes('past president') || titleLower === 'pwp')) {
      hasPastPresidency = true;
    }
  }

  // Incumbent Worthy President must NEVER be flagged as a Past President while holding office
  const isPastPresident = hasPastPresidency && !isCurrentPresident;

  return {
    activeOffice,
    isCurrentPresident,
    isPastPresident,
    pastPresidentTitle: isPastPresident ? 'Past Worthy President (PWP)' : null,
    allOfficesHeld,
  };
}

/**
 * Returns the fraternal form of address (prefix title) for a member.
 * - 5th Degree: 'Noble Brother' (or 'N/B')
 * - 1st to 4th Degree: 'Bro.' (Chevaliers are still addressed as 'Bro.')
 * - Respects explicit military/clerical titles (e.g. 'Capt.', 'Col.', 'Rev. Fr.') if set.
 */
export function formatMemberTitle(
  title?: string | null,
  degrees?: Array<{ degree_type?: string | null }> | null
): string {
  // If member has attained 5th Degree, they are canonically Noble Brother
  if (hasAchieved5thDegree(degrees)) {
    return KSJI_TERMINOLOGY.NOBLE_BROTHER;
  }

  const raw = (title || '').trim();

  // If a brother only has up to 4th degree (or degrees unknown), but was erroneously labelled N/B,
  // revert to 'Bro.' because Noble Brother is strictly for 5th degree.
  if (raw.toUpperCase() === 'N/B' || raw.toLowerCase() === 'noble brother') {
    if (degrees && Array.isArray(degrees) && degrees.length > 0 && !hasAchieved5thDegree(degrees)) {
      return 'Bro.';
    }
    return KSJI_TERMINOLOGY.NOBLE_BROTHER;
  }

  // Pre-noble degrees: Chevaliers and 1st-3rd degree brothers are addressed as 'Bro.'
  if (!raw || raw.toLowerCase() === 'brother') {
    return 'Bro.';
  }

  // Return any existing specific title (e.g. 'Bro.', 'Sir Kt.', 'Capt.', 'Col.', 'Rev. Fr.')
  return raw;
}

/**
 * Strips leading fraternal honorifics (e.g. 'Bro.', 'Brother', 'N/B', 'Noble Brother')
 * from raw transcribed names so they do not duplicate when displayed next to a title badge.
 */
export function stripFraternalPrefix(name: string | null | undefined): string {
  if (!name) return '';
  return name.replace(/^(bro\.|brother|n\/b|noble\s+brother|capt\.|col\.|sir\s+kt\.?)\s+/i, '').trim();
}

/**
 * Formats a degree entry using official KSJI language
 */
export function formatExemplification(degreeType: string, date?: string | null, place?: string | null) {
  const year = date ? new Date(date).getFullYear() : '—';
  const action = KSJI_TERMINOLOGY.EXEMPLIFIED;

  return {
    year,
    narrative: `${action} ${degreeType}`,
    details: place ? `at ${place}` : null
  };
}

/**
 * Month names for formatting (index = month number, 0-indexed).
 */
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

// Helper to safely access month by index (bypasses strict TS indexing)
function getMonth(idx: number): string {
  return MONTHS[idx] ?? '';
}

// Level hierarchy order (lowest → highest) for comparing service levels

/**
 * Pads a number with leading zero if needed (e.g., "5" → "05").
 */
function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Helper to get day ordinal suffix (1st, 2nd, 3rd, 4th, 11th, 21st, 22nd, 23rd, 31st)
 */
export function getOrdinalSuffix(day: number): string {
  const d = Number(day);
  if (isNaN(d) || d < 1) return String(day);
  const j = d % 10;
  const k = d % 100;
  if (j === 1 && k !== 11) return `${d}st`;
  if (j === 2 && k !== 12) return `${d}nd`;
  if (j === 3 && k !== 13) return `${d}rd`;
  return `${d}th`;
}

/**
 * Formats a date string to ordinal format e.g. "1st Aug 2026" or "8th Jan 2026".
 *
 * Parses ISO dates manually to avoid UTC timezone shifts that would shift the displayed day.
 * Accepts YYYY-MM-DD (ISO), ISO timestamps (2026-08-01T14:30:00Z), or DD/MM/YYYY.
 */
export function formatDisplayDate(
  dateStr: string | null | undefined,
  options?: { numeric?: boolean }
): string {
  if (!dateStr || typeof dateStr !== 'string' || dateStr.trim() === '') return '—';

  // Extract date part if ISO timestamp (e.g., 2026-08-01T14:30:00Z)
  const cleanStr = dateStr.split('T')[0].trim();

  // Parse ISO YYYY-MM-DD manually to avoid UTC timezone shifts
  const isoMatch = cleanStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const m = Number(month);
    const d = Number(day);

    if (options?.numeric) {
      return `${pad(d)}-${pad(m)}-${year}`;
    }

    const monthName = getMonth(m - 1);
    const ordinalDay = getOrdinalSuffix(d);
    return `${ordinalDay} ${monthName} ${year}`;
  }

  // Parse slash formats (e.g. DD/MM/YYYY or YYYY/MM/DD)
  const parts = cleanStr.split('/');
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      // YYYY/MM/DD
      const year = parts[0];
      const m = Number(parts[1]);
      const d = Number(parts[2]);
      if (options?.numeric) return `${pad(d)}-${pad(m)}-${year}`;
      return `${getOrdinalSuffix(d)} ${getMonth(m - 1)} ${year}`;
    } else if (/^\d{1,2}$/.test(parts[0]) && /^\d{1,2}$/.test(parts[1])) {
      // DD/MM/YYYY
      const d = Number(parts[0]);
      const m = Number(parts[1]);
      const year = parts[2];
      if (options?.numeric) return `${pad(d)}-${pad(m)}-${year}`;
      return `${getOrdinalSuffix(d)} ${getMonth(m - 1)} ${year}`;
    }
  }

  // Fallback: Date object parsing
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    const day = d.getDate();
    const month = d.getMonth();
    const year = d.getFullYear();

    if (options?.numeric) {
      return `${pad(day)}-${pad(month + 1)}-${year}`;
    }

    return `${getOrdinalSuffix(day)} ${getMonth(month)} ${year}`;
  }

  return '—';
}

/**
 * Formats time from an ISO timestamp, datetime-local, or time string.
 * Example inputs:
 *  - '2026-10-10T08:00:00+00:00' -> '8:00 AM'
 *  - '2026-10-10T14:30:00' -> '2:30 PM'
 *  - '16:00' -> '4:00 PM'
 */
export function formatDisplayTime(dateStr: string | null | undefined): string {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const trimmed = dateStr.trim();
  if (!trimmed) return '';

  let timePart = '';
  if (trimmed.includes('T')) {
    timePart = trimmed.split('T')[1];
  } else if (trimmed.includes(' ')) {
    const parts = trimmed.split(' ');
    timePart = parts[1] || '';
  } else if (/^\d{1,2}:\d{2}/.test(trimmed)) {
    timePart = trimmed;
  }

  if (timePart) {
    const match = timePart.match(/^(\d{1,2}):(\d{2})/);
    if (match) {
      let hour = parseInt(match[1], 10);
      const min = match[2];
      const ampm = hour >= 12 ? 'PM' : 'AM';
      hour = hour % 12;
      if (hour === 0) hour = 12;
      return `${hour}:${min} ${ampm}`;
    }
  }

  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    let hour = d.getHours();
    const min = d.getMinutes();
    const ampm = hour >= 12 ? 'PM' : 'AM';
    hour = hour % 12;
    if (hour === 0) hour = 12;
    const padMin = min < 10 ? `0${min}` : `${min}`;
    return `${hour}:${padMin} ${ampm}`;
  }

  return '';
}

/**
 * Formats both Date and Time together, e.g. "10th Oct 2026 at 8:00 AM"
 */
export function formatDisplayDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const dateFormatted = formatDisplayDate(dateStr);
  const timeFormatted = formatDisplayTime(dateStr);
  if (timeFormatted) {
    return `${dateFormatted} at ${timeFormatted}`;
  }
  return dateFormatted;
}

// Level hierarchy order (lowest → highest) for comparing service levels
const LEVEL_ORDER = [
  'Local',
  'Battalion',
  'District',
  'Regiment',
  'Grand Commandery',
  'Supreme Subordinate Commandery',
  'Supreme Commandery',
  'Chevaliers (4th Degree)',
  'Nobles Temple',
];

// Levels that count as "above Commandery" for Case C
const ABOVE_COMMANDERY = [
  'Battalion',
  'District',
  'Regiment',
  'Grand Commandery',
  'Supreme Subordinate Commandery',
  'Supreme Commandery',
];

// The display label used in the narrative for each level
const LEVEL_NARRATIVE_LABEL: Record<string, string> = {
  Battalion: 'Battalion',
  District: 'District',
  Regiment: 'Regiment',
  'Grand Commandery': 'Grand Commandery',
  'Supreme Subordinate Commandery': 'Supreme Subordinate Commandery',
  'Supreme Commandery': 'Supreme Commandery',
};

// Maps exact position titles to their leadership role label used in the narrative
const LEADERSHIP_ROLE_MAP: Record<string, { role: 'President' | 'Commander' | 'Grand Master' | 'Noble Grand Master' }> = {
  'President':                      { role: 'President' },
  'Grand President':                { role: 'President' },
  'Supreme Subordinate President':  { role: 'President' },
  'Supreme President':              { role: 'President' },
  'Grand Master':                   { role: 'Grand Master' },
  'Noble Grand Master':             { role: 'Noble Grand Master' },
  'Battalion Commander':            { role: 'Commander' },
  'District Commander':             { role: 'Commander' },
  'Regimental Commander':           { role: 'Commander' },
};

function isHeadLeader(title: string | null | undefined): boolean {
  if (!title) return false;
  // Strip 'Past ' prefix for past-office detection
  const normalised = title.replace(/^Past\s+/i, '');
  return normalised in LEADERSHIP_ROLE_MAP;
}

function leadershipLabel(pos: { position_title?: string | null; level?: string | null }): { levelLabel: string; roleWord: string; preposition: string } {
  const level = pos.level || 'Local';
  const title = (pos.position_title || '').replace(/^Past\s+/i, '');
  const role = LEADERSHIP_ROLE_MAP[title]?.role || 'President';

  let levelLabel = level;
  let preposition = 'at the';

  if (level === 'Local') {
    levelLabel = 'his local commandery';
    preposition = 'of';
  } else if (level === 'Chevaliers (4th Degree)') {
    levelLabel = 'Chapter of Chevaliers';
  } else if (level === 'Nobles Temple') {
    levelLabel = "Nobles' Temple";
  }

  return { levelLabel, roleWord: role, preposition };
}

/**
 * Builds the official KSJI service narrative paragraph for a member's testimonial.
 *
 * @param member  - The member record (including transfer_from, transfer_date, date_joined)
 * @param positions - Array of the member's position records
 * @param degrees - Array of the member's degree records
 * @param joinedDate - Already-formatted joined date string (DD-MMM-YYYY or 'an unknown date')
 * @param displayTitle - The member's displayed title (e.g. 'Bro.', 'Noble Brother')
 * @param firstName  - First name
 * @param surname    - Surname
 * @param transferDate - Already-formatted transfer date string (optional)
 */
/**
 * Fraternal Jubilee Milestone interface
 */
export interface FraternalJubilee {
  years: number;
  title: string;
  anniversaryDate: string; // YYYY-MM-DD
  isReached: boolean;
  badge: string;
  icon: string;
  description: string;
}

/**
 * Calculates official KSJI Fraternal Service Jubilees based on initiation date.
 * Recognizes 10, 20, 25 (Silver), 30, 40 (Ruby), and 50 (Golden) years of unbroken service.
 */
export function getFraternalJubileeMilestones(initiationDateStr: string | null | undefined): FraternalJubilee[] {
  if (!initiationDateStr) return [];
  const clean = initiationDateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length < 3) return [];

  const initYear = parseInt(parts[0], 10);
  const month = parts[1];
  const day = parts[2];
  if (isNaN(initYear)) return [];

  const now = new Date();
  const currentYear = now.getFullYear();

  const milestones = [
    { years: 10, title: '10-Year Bronze Milestone', icon: '🥉', badge: '10 Years of Service', desc: 'A decade of faithful commitment to the ideals of St. John the Baptist.' },
    { years: 20, title: '20-Year Fraternal Milestone', icon: '🎖️', badge: '20 Years of Service', desc: 'Two decades of dedicated brotherly service and discipline.' },
    { years: 25, title: 'Silver Jubilee (25 Years)', icon: '🥈', badge: 'Silver Jubilee Veteran', desc: 'A quarter-century of steadfast fraternal leadership and charity.' },
    { years: 30, title: '30-Year Pearl Milestone', icon: '✨', badge: '30 Years of Service', desc: 'Three decades of unwavering loyalty to the altar and fraternal order.' },
    { years: 40, title: 'Ruby Jubilee (40 Years)', icon: '🔴', badge: 'Ruby Jubilee Patriarch', desc: 'Four decades of exemplary devotion and patriarchal guidance.' },
    { years: 50, title: 'Golden Jubilee (50 Years)', icon: '🥇', badge: 'Golden Jubilee Luminary', desc: 'A half-century of legendary fraternal stature and venerable wisdom.' },
  ];

  return milestones.map(m => {
    const annivYear = initYear + m.years;
    const annivDate = `${annivYear}-${month}-${day}`;
    const isReached = currentYear > annivYear || (currentYear === annivYear && now >= new Date(annivDate));
    return {
      years: m.years,
      title: m.title,
      anniversaryDate: annivDate,
      isReached,
      badge: m.badge,
      icon: m.icon,
      description: m.desc
    };
  });
}

/**
 * Returns the highest degree attained by a brother as a readable string
 */
export function getMemberHighestDegree(degrees?: Array<{ degree_type?: string | null }> | null): string {
  if (!degrees || !Array.isArray(degrees) || degrees.length === 0) return '1st Degree (Initiate)';
  if (hasAchieved5thDegree(degrees)) return '5th Degree (Noble Knight)';
  if (hasAchieved4thDegree(degrees)) return '4th Degree (Chevalier)';
  const has3rd = degrees.some(d => String(d?.degree_type || '').toLowerCase().includes('3rd') || String(d?.degree_type || '').toLowerCase().includes('third'));
  if (has3rd) return '3rd Degree';
  const has2nd = degrees.some(d => String(d?.degree_type || '').toLowerCase().includes('2nd') || String(d?.degree_type || '').toLowerCase().includes('second'));
  if (has2nd) return '2nd Degree';
  return '1st Degree';
}

/**
 * Checks whether a member has served as Worthy President (Local Commandery)
 */
export function isPastWorthyPresident(positions?: Array<{ position_title?: string | null }> | null): boolean {
  if (!positions || !Array.isArray(positions)) return false;
  return positions.some(p => {
    const title = String(p.position_title || '').trim().toLowerCase();
    return title.includes('worthy president') || title === 'president' || title.includes('past worthy president');
  });
}

/**
 * Returns the highest military rank title held from military records or member record
 */
export function getMemberHighestRank(military?: any[] | null, defaultRank?: string | null): string | null {
  if (defaultRank && defaultRank.trim()) return defaultRank.trim();
  if (Array.isArray(military) && military.length > 0) {
    const sorted = [...military].sort((a, b) => new Date(b.date_promoted || 0).getTime() - new Date(a.date_promoted || 0).getTime());
    if (sorted[0]?.rank) return sorted[0].rank;
  }
  return null;
}

/**
 * Builds the official KSJI service narrative paragraph for a member's testimonial.
 *
 * @param member  - The member record (including transfer_from, transfer_date, date_joined, is_deceased, date_of_death)
 * @param positions - Array of the member's position records
 * @param degrees - Array of the member's degree records
 * @param joinedDate - Already-formatted joined date string (DD-MMM-YYYY or 'an unknown date')
 * @param initiationPlace - Initiation Commandery venue
 * @param displayTitle - The member's displayed title (e.g. 'Bro.', 'Noble Brother')
 * @param firstName  - First name
 * @param surname    - Surname
 * @param transferDate - Already-formatted transfer date string (optional)
 * @param highestRank - Military uniformed rank title (e.g. 'Captain', 'Major')
 * @param isDeceased - Whether member is deceased
 * @param dateOfDeath - Formatted date of passing (if deceased)
 */
export function buildServiceNarrative(params: {
  member: { transfer_from?: string | null; date_joined?: string | null; transfer_date?: string | null; is_deceased?: boolean | null; date_of_death?: string | null; burial_place?: string | null };
  positions: Array<{ position_title?: string | null; level?: string | null; date_to?: string | null }>;
  degrees: Array<{ degree_type?: string | null }>;
  joinedDate: string;
  initiationPlace?: string | null;
  displayTitle: string;
  firstName: string;
  surname: string;
  transferDate?: string;
  highestRank?: string | null;
  isDeceased?: boolean | null;
  dateOfDeath?: string | null;
}): string {
  const { member, positions, degrees, joinedDate, initiationPlace, displayTitle, firstName, surname, transferDate, highestRank, isDeceased, dateOfDeath } = params;

  const sentences: string[] = [];

  // --- 1. Base Narrative ------------------------------------------------------
  const placePart = initiationPlace ? ` at ${initiationPlace}` : (member.transfer_from ? ` at ${member.transfer_from}` : '');
  let base = `${displayTitle} ${firstName} ${surname} was initiated into the Knights of St. John International on ${joinedDate}${placePart}.`;
  if (member.transfer_from) {
    const tDate = transferDate || (member.date_joined ? formatDisplayDate(member.date_joined) : null);
    if (tDate) {
      base += ` He subsequently transferred to and joined St. Margaret-Mary Commandery #500 on ${tDate}.`;
    } else {
      base += ` He subsequently transferred to and joined St. Margaret-Mary Commandery #500.`;
    }
  }
  base += ' Since then, he has remained a committed member of the Order, embodying the virtues of Charity, Fraternity, and Service.';
  sentences.push(base);

  // --- 2. Military Uniformed Rank ---------------------------------------------
  if (highestRank) {
    sentences.push(
      `In the Uniformed Ranks of the Order, he holds the commissioned rank of ${highestRank}, exemplifying military discipline and drill excellence.`
    );
  }

  // --- 3. Service Narrative ---------------------------------------------------
  const hasPositions = positions.length > 0;
  if (hasPositions) {
    const levelsServed = positions.map((p) => p.level || 'Local');
    const highestAbove = ABOVE_COMMANDERY.slice()
      .reverse()
      .find((lvl) => levelsServed.includes(lvl));

    if (highestAbove) {
      sentences.push(
        `Beginning at the Commandery level, he has extended his service through the ${LEVEL_NARRATIVE_LABEL[highestAbove]}, contributing to the work and leadership of the Order across multiple Commanderies.`
      );
    } else {
      sentences.push(
        'His service has been rooted at the Commandery level, where he has contributed to the strength and vitality of his local Commandery.'
      );
    }
  }

  // --- 4. Leadership Recognition (President / Commander) --------------------
  const leaderRoles = positions.filter((p) => isHeadLeader(p.position_title));

  let presidencyAdded = false;
  if (leaderRoles.length > 0) {
    const current = leaderRoles.filter((p) => !p.date_to || p.date_to.trim() === '');
    const pool = current.length > 0 ? current : leaderRoles;

    const best = pool.reduce((acc, p) => {
      const aIdx = LEVEL_ORDER.indexOf(p.level || 'Local');
      const bIdx = LEVEL_ORDER.indexOf(acc.level || 'Local');
      return aIdx > bIdx ? p : acc;
    });

    const isCurrent = !best.date_to || best.date_to.trim() === '';
    const { levelLabel, roleWord } = leadershipLabel(best);

    if (isCurrent) {
      sentences.push(
        `He currently serves as ${roleWord} at the ${levelLabel}, providing leadership and direction in the affairs of the Order.`
      );
    } else {
      sentences.push(
        `He has served as ${roleWord} at the ${levelLabel}, demonstrating leadership and a strong commitment to the advancement of the Order.`
      );
    }
    presidencyAdded = true;
  }

  // --- 5. Positions Emphasis (only if no presidency) -------------------------
  if (hasPositions && !presidencyAdded) {
    sentences.push(
      'The positions of trust he has held, outlined below, attest to the confidence reposed in him over the years.'
    );
  }

  // --- 6. Honours / Degree Narrative -----------------------------------------
  const has5th = hasAchieved5thDegree(degrees);
  const has4th = hasAchieved4thDegree(degrees);

  if (has5th) {
    sentences.push(
      "Having attained the Fifth Degree, he is a Noble and a member of the Accra West Nobles' Temple."
    );
  } else if (has4th) {
    sentences.push(
      'Having been exemplified into the Fourth Degree, he is a Chevalier and a member of the Archbishop William Porter Chapter of Chevaliers.'
    );
  }

  // --- 7. Jubilee Milestones -------------------------------------------------
  const jubilees = getFraternalJubileeMilestones(member.date_joined);
  const reachedJubilees = jubilees.filter(j => j.isReached);
  if (reachedJubilees.length > 0) {
    const highestJubilee = reachedJubilees[reachedJubilees.length - 1];
    sentences.push(
      `Celebrating his ${highestJubilee.title}, he stands as a ${highestJubilee.badge} with ${highestJubilee.years} years of steadfast fidelity to the altar and fraternity.`
    );
  }

  // --- 8. In Memoriam Conclusion (Deceased Brothers) ------------------------
  const isDec = Boolean(isDeceased || member.is_deceased);
  if (isDec) {
    const deathDateStr = dateOfDeath || (member.date_of_death ? formatDisplayDate(member.date_of_death) : null);
    if (deathDateStr) {
      sentences.push(
        `Called to eternal rest on ${deathDateStr}, he is permanently preserved on the Roll of Honour of Commandery #500. May his soul rest in perfect peace.`
      );
    } else {
      sentences.push(
        'Now resting in eternity, his life of service and piety is permanently enshrined on the Commandery #500 Roll of Honour. May he rest in peace.'
      );
    }
  }

  return sentences.join(' ');
}

/**
 * Builds a formal citation/commendation for a member's service.
 * This is more flowery and ceremonial than the standard narrative.
 */
export function buildFormalCitation(params: {
  displayTitle: string;
  firstName: string;
  surname: string;
  joinedDate: string;
  degrees: Array<{ degree_type?: string | null }>;
  positions: Array<{ position_title?: string | null; level?: string | null }>;
  highestRank?: string | null;
  isDeceased?: boolean | null;
}): string {
  const { displayTitle, firstName, surname, joinedDate, degrees, positions, highestRank, isDeceased } = params;
  const fullName = `${displayTitle} ${firstName} ${surname}`;

  const has5th = hasAchieved5thDegree(degrees);
  const has4th = hasAchieved4thDegree(degrees);

  let rankTerm = 'distinguished brother';
  if (has5th) rankTerm = 'Noble Brother';
  else if (has4th) rankTerm = 'Chevalier';

  const highestPos = positions[0]?.position_title || (highestRank ? `${highestRank}` : 'devoted member');

  const memorialPart = isDeceased 
    ? ' Though he has answered the final roll call into eternity, his legacy of discipline and faith shines brightly upon the altar of Commandery #500.' 
    : ' In witness of his exemplary character, steadfast fortitude, and faithful leadership, we hereby certify his standing as a true Knight of the Order.';

  return `This citation is proudly presented in recognition of ${fullName}, a ${rankTerm} of the Knights of St. John International. Having been initiated on ${joinedDate}, he has since exemplified the highest ideals of our Order through his dedicated service as ${highestPos} and beyond. His journey through the sacred stages of exemplification stands as an enduring testament to his faith, fraternity, and unwavering commitment to the growth of the Commandery.${memorialPart}`;
}

// ============================================================================
// WELFARE DUES & SUBSCRIPTION STANDING LOGIC
// ============================================================================

/**
 * Welfare calculation parameters for a member
 */
export interface MemberWelfareCalculationParams {
  member: {
    id?: string;
    date_joined?: string | null;
    date_of_birth?: string | null;
    status?: string | null;
    is_deceased?: boolean | null;
  };
  earliestContribution?: {
    year: number;
    month?: number | null;
    payment_date?: string | null;
  } | null;
  ratesMap?: Map<number, number>; // Map of year -> monthly_rate (e.g. 2025 -> 25, 2026 -> 25)
  defaultMonthlyRate?: number;    // Default: 25.00
  baseStartYear?: number;         // Default: 2022 (when digital welfare tracking started)
  currentYear?: number;           // Defaults to current year
  currentMonth?: number;          // Defaults to current month (1-12)
  openingPre2022Arrears?: number; // Unpaid pre-2022 balance brought forward into Jan 2022
}

export interface ExpectedWelfareResult {
  expectedCumulative: number;
  expectedCurrentYear: number;
  isSeniorExempt: boolean;
  effectiveStartYear: number;
  effectiveStartMonth: number;
  monthsActiveThisYear: number;
  startSource: 'date_joined' | 'earliest_welfare_ledger' | 'genesis_2022' | 'senior_exempt';
}

/**
 * Calculates a member's expected cumulative welfare contributions.
 *
 * To accurately determine when a brother joined and avoid billing for periods prior to his membership:
 * 1. Checks Senior 80+ exemption (expected = GH₵ 0.00).
 * 2. Checks `date_joined` on the member profile (if >= 2022).
 * 3. Cross-references the earliest period (year & month) the brother appears in the welfare ledger.
 *    If a brother has no `date_joined` entered or if his earliest ledger payment shows he joined between 2022 and 2026,
 *    his expected dues begin strictly from his earliest appearance in the welfare ledger.
 * 4. For members whose records/payments date back to inception (2022 M1 or earlier), defaults to Jan 2022.
 */
export function calculateExpectedWelfare(params: MemberWelfareCalculationParams): ExpectedWelfareResult {
  const currentYear = params.currentYear ?? new Date().getFullYear();
  const currentMonth = params.currentMonth ?? (new Date().getMonth() + 1);
  const baseStartYear = params.baseStartYear ?? 2022;
  const defaultMonthlyRate = params.defaultMonthlyRate ?? 25.00;
  const ratesMap = params.ratesMap ?? new Map<number, number>();
  const member = params.member;

  // Senior 80+ Exemption Rule
  let isSeniorExempt = false;
  if (member.date_of_birth) {
    const bYear = new Date(member.date_of_birth).getFullYear();
    if (!isNaN(bYear) && (currentYear - bYear >= 80)) {
      isSeniorExempt = true;
    }
  }

  if (isSeniorExempt) {
    return {
      expectedCumulative: 0,
      expectedCurrentYear: 0,
      isSeniorExempt: true,
      effectiveStartYear: currentYear,
      effectiveStartMonth: 1,
      monthsActiveThisYear: 0,
      startSource: 'senior_exempt',
    };
  }

  const hasPre2022Balance = (params.openingPre2022Arrears || 0) > 0;

  // 1. Check date_joined candidate
  let candidateYear: number | null = null;
  let candidateMonth: number | null = null;
  let candidateFromPre2022Join = false;

  if (member.date_joined) {
    const joined = new Date(member.date_joined);
    if (!isNaN(joined.getTime())) {
      const jYear = joined.getFullYear();
      const jMonth = joined.getMonth() + 1; // 1-12
      if (jYear >= baseStartYear) {
        candidateYear = jYear;
        candidateMonth = Math.min(Math.max(jMonth, 1), 12);
      } else {
        // Joined before baseStartYear (e.g. 2015 < 2022) — active from Jan 2022 genesis
        candidateYear = baseStartYear;
        candidateMonth = 1;
        candidateFromPre2022Join = true;
      }
    }
  }

  // 2. Check earliest welfare ledger entry
  let ecYear: number | null = params.earliestContribution?.year ?? null;
  let ecMonth: number = params.earliestContribution?.month ?? 1;

  if (!ecMonth && params.earliestContribution?.payment_date) {
    const pDate = new Date(params.earliestContribution.payment_date);
    if (!isNaN(pDate.getTime())) {
      ecMonth = pDate.getMonth() + 1;
    }
  }

  // 3. Resolve effective start year & month
  let effectiveStartYear = baseStartYear;
  let effectiveStartMonth = 1;
  let startSource: 'date_joined' | 'earliest_welfare_ledger' | 'genesis_2022' | 'senior_exempt' = 'genesis_2022';

  if (hasPre2022Balance || candidateFromPre2022Join) {
    effectiveStartYear = baseStartYear;
    effectiveStartMonth = 1;
    startSource = 'genesis_2022';
  } else if (candidateYear && ecYear) {
    // If both exist, take the earlier one
    if (ecYear < candidateYear || (ecYear === candidateYear && ecMonth < (candidateMonth || 1))) {
      effectiveStartYear = ecYear;
      effectiveStartMonth = ecMonth;
      startSource = 'earliest_welfare_ledger';
    } else {
      effectiveStartYear = candidateYear;
      effectiveStartMonth = candidateMonth || 1;
      startSource = 'date_joined';
    }
  } else if (candidateYear) {
    effectiveStartYear = candidateYear;
    effectiveStartMonth = candidateMonth || 1;
    startSource = 'date_joined';
  } else if (ecYear && ecYear > baseStartYear) {
    effectiveStartYear = ecYear;
    effectiveStartMonth = ecMonth;
    startSource = 'earliest_welfare_ledger';
  } else {
    effectiveStartYear = baseStartYear;
    effectiveStartMonth = 1;
    startSource = 'genesis_2022';
  }

  // If start is in the future
  if (effectiveStartYear > currentYear) {
    return {
      expectedCumulative: 0,
      expectedCurrentYear: 0,
      isSeniorExempt: false,
      effectiveStartYear,
      effectiveStartMonth,
      monthsActiveThisYear: 0,
      startSource,
    };
  }

  let expectedCumulative = 0;
  let expectedCurrentYear = 0;
  let monthsActiveThisYear = 0;

  for (let yr = effectiveStartYear; yr <= currentYear; yr++) {
    const monthlyRate = ratesMap.get(yr) ?? defaultMonthlyRate;
    const startM = (yr === effectiveStartYear) ? effectiveStartMonth : 1;
    const endM = (yr === currentYear) ? currentMonth : 12;

    if (endM >= startM) {
      const months = (endM - startM + 1);
      const yrExpected = months * monthlyRate;
      expectedCumulative += yrExpected;

      if (yr === currentYear) {
        expectedCurrentYear = yrExpected;
        monthsActiveThisYear = months;
      }
    }
  }

  return {
    expectedCumulative,
    expectedCurrentYear,
    isSeniorExempt: false,
    effectiveStartYear,
    effectiveStartMonth,
    monthsActiveThisYear,
    startSource,
  };
}

export interface WelfareFifoAllocationResult {
  pre2022OpeningArrears: number;
  pre2022AtStartOfYear: number;
  pre2022Paid: number;
  pre2022Arrears: number;
  past2022ToLastExpected: number;
  past2022ToLastPaid: number;
  past2022ToLastOpeningArrears: number;
  past2022ToLastArrears: number;
  priorCreditCarriedIn: number;
  totalIndebtedness: number;
  pastYearsExpected: number;
  pastYearsPaid: number;
  pastYearsArrears: number;
  currentYearCashPaid: number;
  currentYearAppliedToPre2022: number;
  currentYearAppliedTo2022ToLast: number;
  currentYearAppliedToPast: number;
  currentYearAppliedToCurrent: number;
  currentYearArrears: number;
  cumulativeArrears: number;
  totalExpectedWithOpening: number;
}

/**
 * Allocates cumulative welfare contributions strictly FIFO (First-In, First-Out) across 3 tiers:
 *   1. Pre-2022 brought-forward opening arrears (settled FIRST)
 *   2. 2022 -> last year digital-era obligations (settled SECOND)
 *   3. Current calendar year obligations (settled THIRD)
 */
export function allocateWelfareArrearsFIFO(params: {
  expectedCumulative: number;
  expectedCurrentYear: number;
  totalPaid: number;
  currentYearCashPaid: number;
  isSeniorExempt: boolean;
  openingPre2022Arrears?: number;
}): WelfareFifoAllocationResult {
  const {
    expectedCumulative,
    expectedCurrentYear,
    totalPaid,
    currentYearCashPaid,
    isSeniorExempt,
  } = params;

  const pre2022Opening = isSeniorExempt ? 0 : Math.max(0, Number(params.openingPre2022Arrears || 0));
  const past2022ToLastExpected = Math.max(0, expectedCumulative - expectedCurrentYear);
  const pastYearsExpected = pre2022Opening + past2022ToLastExpected;
  const totalExpectedWithOpening = pre2022Opening + expectedCumulative;

  if (isSeniorExempt) {
    return {
      pre2022OpeningArrears: 0,
      pre2022AtStartOfYear: 0,
      pre2022Paid: 0,
      pre2022Arrears: 0,
      past2022ToLastExpected: 0,
      past2022ToLastPaid: 0,
      past2022ToLastOpeningArrears: 0,
      past2022ToLastArrears: 0,
      priorCreditCarriedIn: 0,
      totalIndebtedness: 0,
      pastYearsExpected: 0,
      pastYearsPaid: 0,
      pastYearsArrears: 0,
      currentYearCashPaid,
      currentYearAppliedToPre2022: 0,
      currentYearAppliedTo2022ToLast: 0,
      currentYearAppliedToPast: 0,
      currentYearAppliedToCurrent: 0,
      currentYearArrears: 0,
      cumulativeArrears: 0,
      totalExpectedWithOpening: 0,
    };
  }

  // Tier 1: Pre-2022
  const pre2022Paid = Math.min(totalPaid, pre2022Opening);
  const pre2022Arrears = Math.max(0, pre2022Opening - totalPaid);
  const remainingAfterPre2022 = Math.max(0, totalPaid - pre2022Opening);

  // Tier 2: 2022 -> last year
  const past2022ToLastPaid = Math.min(remainingAfterPre2022, past2022ToLastExpected);
  const past2022ToLastArrears = Math.max(0, past2022ToLastExpected - remainingAfterPre2022);

  // Opening balances entering current calendar year (before currentYearCashPaid)
  const historicalCashPaid = Math.max(0, totalPaid - currentYearCashPaid);
  const pre2022AtStartOfYear = Math.max(0, pre2022Opening - historicalCashPaid);
  const remainingHistoricalAfterPre22 = Math.max(0, historicalCashPaid - pre2022Opening);
  const past2022ToLastOpeningArrears = Math.max(0, past2022ToLastExpected - remainingHistoricalAfterPre22);
  const priorCreditCarriedIn = Math.max(0, historicalCashPaid - pastYearsExpected);
  const totalIndebtedness = Math.max(
    0,
    pre2022AtStartOfYear + past2022ToLastOpeningArrears - priorCreditCarriedIn + expectedCurrentYear
  );

  const currentYearAppliedToPre2022 = Math.min(currentYearCashPaid, pre2022AtStartOfYear);
  const cashAfterPre22 = Math.max(0, currentYearCashPaid - currentYearAppliedToPre2022);
  const currentYearAppliedTo2022ToLast = Math.min(cashAfterPre22, past2022ToLastOpeningArrears);
  const currentYearAppliedToPast = currentYearAppliedToPre2022 + currentYearAppliedTo2022ToLast;
  const currentYearAppliedToCurrent = Math.max(0, currentYearCashPaid - currentYearAppliedToPast);

  const pastYearsArrears = pre2022Arrears + past2022ToLastArrears;
  const pastYearsPaid = pre2022Paid + past2022ToLastPaid;
  const paidTowardCurrentYear = Math.max(0, totalPaid - pastYearsExpected);
  const currentYearArrears = Math.max(0, expectedCurrentYear - paidTowardCurrentYear);
  const cumulativeArrears = Math.max(0, totalExpectedWithOpening - totalPaid);

  return {
    pre2022OpeningArrears: pre2022Opening,
    pre2022AtStartOfYear,
    pre2022Paid,
    pre2022Arrears,
    past2022ToLastExpected,
    past2022ToLastPaid,
    past2022ToLastOpeningArrears,
    past2022ToLastArrears,
    priorCreditCarriedIn,
    totalIndebtedness,
    pastYearsExpected,
    pastYearsPaid,
    pastYearsArrears,
    currentYearCashPaid,
    currentYearAppliedToPre2022,
    currentYearAppliedTo2022ToLast,
    currentYearAppliedToPast,
    currentYearAppliedToCurrent,
    currentYearArrears,
    cumulativeArrears,
    totalExpectedWithOpening,
  };
}


export function isEligibleWelfareMember(m: {
  first_name?: string | null;
  surname?: string | null;
  status?: string | null;
  is_deceased?: boolean | null;
  date_of_death?: string | null;
  date_of_dismissal?: string | null;
  transfer_to?: string | null;
}): boolean {
  if (m.is_deceased === true || Boolean(m.date_of_death)) return false;
  if (Boolean(m.date_of_dismissal) || Boolean(m.transfer_to)) return false;
  const s = String(m.status || '').trim().toLowerCase();
  if (['deceased', 'dismissed', 'transfer-out', 'transferred', 'system'].includes(s)) return false;
  const fullName = `${m.first_name || ''} ${m.surname || ''}`.toLowerCase();
  if (fullName.includes('system account') || 
      fullName.includes('operational outflow') || 
      fullName.includes('commandery welfare') ||
      fullName.includes('system')) {
    return false;
  }
  return true;
}

/**
 * Sanitizes phone numbers by stripping whitespace, dashes, parentheses, and dots.
 */
export function sanitizePhoneNumber(input: string | null | undefined): string {
  if (!input) return '';
  return String(input).replace(/[\s\-\(\)\.]/g, '').trim();
}

/**
 * Generates all valid PostgREST-safe query variations of a phone number
 * (e.g. local 024..., international +23324..., raw 23324..., and 9-digit core).
 * Completely eliminates spaces, punctuation, and syntax errors in PostgREST queries.
 */
export function getPhoneQueryVariants(rawPhone: string | null | undefined): string[] {
  const sanitized = sanitizePhoneNumber(rawPhone);
  if (!sanitized) return [];

  const variants = new Set<string>();
  variants.add(sanitized);

  // Extract core Ghana 9-digit subscriber number if applicable
  let core = '';
  if (sanitized.startsWith('+233') && sanitized.length === 13) {
    core = sanitized.slice(4);
  } else if (sanitized.startsWith('233') && sanitized.length === 12) {
    core = sanitized.slice(3);
  } else if (sanitized.startsWith('0') && sanitized.length === 10) {
    core = sanitized.slice(1);
  } else if (sanitized.length === 9 && !sanitized.startsWith('0')) {
    core = sanitized;
  }

  if (core && core.length === 9) {
    variants.add(`0${core}`);
    variants.add(`+233${core}`);
    variants.add(`233${core}`);
    variants.add(core);
  }

  return Array.from(variants);
}

/**
 * Resolves the canonical fraternal salutation address for a member:
 * - 5th Degree / Noble Brother: "Noble Brother {First} {Surname}"
 * - Clerical or Military title (e.g. Rev. Fr., Capt., Col., Sir Kt.): "{Title} {First} {Surname}"
 * - Standard pre-Noble brother: "Brother {First} {Surname}"
 */
export function getCanonicalFraternalSalutation(member: {
  title?: string | null;
  first_name?: string | null;
  firstName?: string | null;
  other_names?: string | null;
  otherNames?: string | null;
  surname?: string | null;
  isNoble?: boolean;
  degrees?: Array<{ degree_type?: string | null }> | null;
  highestDegree?: string;
}): string {
  const fName = member.first_name || member.firstName || '';
  const oName = member.other_names || member.otherNames || '';
  const sName = member.surname || '';
  const cleanName = [fName, oName, sName].filter(Boolean).join(' ').trim() || sName || 'Brother';

  const rawTitle = (member.title || '').trim();
  const titleLower = rawTitle.toLowerCase();

  const isNoble =
    member.isNoble === true ||
    (member.highestDegree && member.highestDegree.includes('Noble')) ||
    titleLower.includes('noble') ||
    titleLower === 'n/b' ||
    hasAchieved5thDegree(member.degrees);

  if (isNoble) {
    return `Noble Brother ${cleanName}`;
  }

  // Clerical or military officer titles
  if (
    titleLower.startsWith('rev') ||
    titleLower.startsWith('capt') ||
    titleLower.startsWith('col') ||
    titleLower.startsWith('maj') ||
    titleLower.startsWith('lt') ||
    titleLower.startsWith('sir kt')
  ) {
    return `${rawTitle} ${cleanName}`;
  }

  return `Brother ${cleanName}`;
}

/**
 * Builds the canonical variable dictionary for any member so both UI previews
 * and server-side email/SMS dispatchers resolve placeholders identically.
 */
export function buildCanonicalTemplateVariables(
  member: {
    title?: string | null;
    first_name?: string | null;
    firstName?: string | null;
    other_names?: string | null;
    otherNames?: string | null;
    surname?: string | null;
    full_name?: string | null;
    fullName?: string | null;
    isNoble?: boolean;
    degrees?: Array<{ degree_type?: string | null }> | null;
    highestDegree?: string | null;
    outstandingBalance?: number | string | null;
    outstanding_balance?: number | string | null;
    total_assessed?: number | string | null;
    total_paid?: number | string | null;
  },
  overrides?: Record<string, string | number | undefined | null>
): Record<string, string | number | undefined | null> {
  const fName = (member.first_name ?? member.firstName ?? '').trim();
  const oName = (member.other_names ?? member.otherNames ?? '').trim();
  const sName = (member.surname ?? '').trim();
  const salutationName = getCanonicalFraternalSalutation({
    ...member,
    highestDegree: member.highestDegree || undefined,
  });

  const cleanMemberName =
    [fName, oName, sName].filter(Boolean).join(' ') ||
    (member.full_name ?? member.fullName ?? '').trim() ||
    sName ||
    'Brother';

  const fullMemberName =
    [member.title, fName, oName, sName].filter(Boolean).join(' ') ||
    (member.full_name ?? member.fullName ?? '').trim() ||
    cleanMemberName;

  const computedDegree =
    member.highestDegree ||
    (member.degrees && member.degrees.length > 0
      ? getMemberHighestDegree(member.degrees)
      : undefined);

  const rawBal = member.outstanding_balance ?? member.outstandingBalance;
  const formattedBal =
    rawBal !== undefined && rawBal !== null && rawBal !== ''
      ? `GHS ${Number(rawBal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : undefined;

  const base: Record<string, string | number | undefined | null> = {
    memberName: salutationName,
    salutation: salutationName,
    cleanName: cleanMemberName,
    fullName: fullMemberName,
    firstName: fName || cleanMemberName,
    surname: sName,
    title: member.title || 'Bro.',
    ...(computedDegree ? { degree: computedDegree } : {}),
    ...(formattedBal !== undefined ? { balance: formattedBal } : {}),
    ...(member.total_assessed !== undefined && member.total_assessed !== null
      ? { assessed: member.total_assessed }
      : {}),
    ...(member.total_paid !== undefined && member.total_paid !== null
      ? { paid: member.total_paid }
      : {}),
  };

  if (overrides) {
    const protectedNonEmptyKeys = new Set([
      'memberName',
      'salutation',
      'cleanName',
      'fullName',
      'firstName',
    ]);
    for (const [k, v] of Object.entries(overrides)) {
      if (v === undefined || v === null) continue;
      if (protectedNonEmptyKeys.has(k) && String(v).trim() === '') continue;
      base[k] = v;
    }
  }

  return base;
}

/**
 * Resolves template tags/placeholders like {memberName}, {{memberName}}, { memberName }, {degree}, {balance}
 * with case-insensitive matching and duplicate title cleanup (e.g. "Dear Brother Bro. John" -> "Dear Brother John").
 */
export function interpolateTemplateVariables(
  content: string,
  variables: Record<string, any>
): string {
  if (!content) return '';
  let result = content.replace(/\{\{?\s*(\w+)\s*\}?\}/g, (match, key) => {
    if (variables[key] !== undefined && variables[key] !== null) {
      return String(variables[key]);
    }
    const lowerKey = key.toLowerCase();
    const found = Object.keys(variables).find((k) => k.toLowerCase() === lowerKey);
    if (found && variables[found] !== undefined && variables[found] !== null) {
      return String(variables[found]);
    }
    return match;
  });

  // Normalize duplicate or clashing fraternal greetings
  result = result.replace(/Dear\s+Brother\s+Brother\s+/gi, 'Dear Brother ');
  result = result.replace(/Dear\s+Brother\s+Bro\.\s+/gi, 'Dear Brother ');
  result = result.replace(/Dear\s+Brother\s+Noble\s+Brother\s+/gi, 'Dear Noble Brother ');
  result = result.replace(/Worthy\s+Brother\s+Noble\s+Brother\s+/gi, 'Worthy Noble Brother ');
  result = result.replace(/Worthy\s+Brother\s+Brother\s+/gi, 'Worthy Brother ');
  result = result.replace(/Worthy\s+Brother\s+Bro\.\s+/gi, 'Worthy Brother ');

  return result;
}

/**
 * Scans rendered SMS or Email text/HTML for any leftover unresolved template tokens
 * (e.g. {memberName}, {{balance}}, [Brother Name], [Name]) so senders can verify before dispatching.
 */
export function findUnresolvedPlaceholders(text: string): string[] {
  if (!text) return [];
  // Strip style/script blocks in HTML so CSS declarations are never misclassified as placeholders
  const stripped = text
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ');

  const found = new Set<string>();
  const braceMatches = stripped.match(/\{\{?\s*\w+\s*\}?\}/g) || [];
  for (const m of braceMatches) {
    found.add(m.trim());
  }

  const bracketPlaceholders = stripped.match(
    /\[(Brother Name|Member Name|Name|First Name|Surname|Degree|Balance|Amount|Date|Time|Venue|Location)\]/gi
  ) || [];
  for (const m of bracketPlaceholders) {
    found.add(m.trim());
  }

  return Array.from(found);
}

