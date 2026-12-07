'use server';

import { createAdminClient, createClient } from '@/lib/supabase/server';
import { getGovernanceHubData } from '@/services/governanceService';
import { sendBulkCommunications } from '@/services/communicationService';
import {
  computeJubileeTracker,
  computeExemplificationEligibility,
  computeSameDateExemplificationGroups,
  JubileeTrackerItem,
  ExemplificationCandidate,
  SameDateExemplificationGroup,
} from '@/lib/utils/fraternalMilestones';
import { isSystemMember } from '@/lib/utils/ksji-logic';

export interface BotRecipientContact {
  memberId: string;
  fullName: string;
  botCapacity: string; // e.g., 'Chairman (Worthy President)', 'Elected Trustee', 'Life Trustee (PWP)'
  phone: string | null;
  email: string | null;
}

export interface MilestonesDashboardData {
  jubilees: JubileeTrackerItem[];
  allMajorJubileesCount: number;
  candidates: ExemplificationCandidate[];
  countsByTarget: {
    secondThirdReady: number;
    fourthReady: number;
    fourthUniformNeeded: number;
    fifthReady: number;
  };
  botRecipients: BotRecipientContact[];
  sameDateGroups: SameDateExemplificationGroup[];
}

export async function getMilestonesAndEligibilityData(options?: {
  upcomingWindowDays?: number;
}): Promise<MilestonesDashboardData> {
  const admin = await createAdminClient().catch(() => null);
  const db = admin || (await createClient());

  const [{ data: rawMembers, error: memErr }, governance] = await Promise.all([
    db
      .from('members')
      .select(`
        id,
        title,
        first_name,
        other_names,
        surname,
        phone,
        mobile,
        email,
        status,
        is_deceased,
        date_joined,
        transfer_from,
        degree1_place,
        rank,
        uniform_positions,
        degrees(id, degree_type, degree_date, degree_place),
        military(id, is_military, uniform_blessed_date, first_uniform_use_date, current_rank),
        uniformed_rank_records(id, rank)
      `)
      .order('surname', { ascending: true }),
    getGovernanceHubData().catch(() => null),
  ]);

  if (memErr) {
    console.error('[milestonesService] Error loading members:', memErr);
  }

  const eligibleMembers = (rawMembers || []).filter((m: any) => !isSystemMember(m));

  const jubilees = computeJubileeTracker(eligibleMembers, {
    upcomingWindowDays: options?.upcomingWindowDays ?? 180,
  });

  const candidates = computeExemplificationEligibility(eligibleMembers);
  const sameDateGroups = computeSameDateExemplificationGroups(eligibleMembers);

  const countsByTarget = {
    secondThirdReady: candidates.filter((c) => c.targetDegree === '2nd_3rd' && c.readinessStatus === 'ready').length,
    fourthReady: candidates.filter((c) => c.targetDegree === '4th_chevalier' && c.readinessStatus === 'ready').length,
    fourthUniformNeeded: candidates.filter((c) => c.targetDegree === '4th_chevalier' && c.readinessStatus === 'uniform_needed').length,
    fifthReady: candidates.filter((c) => c.targetDegree === '5th_noble' && c.readinessStatus === 'ready').length,
  };

  // Resolve living active Board of Trustees members
  const botMap = new Map<string, BotRecipientContact>();
  const memberContactMap = new Map<string, { phone: string | null; email: string | null }>();
  for (const m of eligibleMembers) {
    memberContactMap.set(m.id, {
      phone: m.phone || m.mobile || null,
      email: m.email || null,
    });
  }

  const addBotMember = (memberId: string | undefined, fullName: string, botCapacity: string, phone?: string | null, email?: string | null) => {
    if (!memberId) return;
    const rawM = eligibleMembers.find((m: any) => m.id === memberId);
    if (rawM && (rawM.is_deceased || ['deceased', 'dismissed', 'transfer-out', 'transferred'].includes(String(rawM.status || '').toLowerCase()))) {
      return;
    }
    const contact = memberContactMap.get(memberId);
    if (!botMap.has(memberId)) {
      botMap.set(memberId, {
        memberId,
        fullName,
        botCapacity,
        phone: phone || contact?.phone || null,
        email: email || contact?.email || null,
      });
    }
  };

  if (governance?.boardOfTrustees) {
    const bot = governance.boardOfTrustees;
    if (bot.chairman) {
      const chairName = `${bot.chairman.memberTitle || bot.chairman.title || ''} ${bot.chairman.firstName} ${bot.chairman.surname}`.replace(/\s+/g, ' ').trim();
      addBotMember(
        bot.chairman.memberId,
        chairName,
        'Chairman (Worthy President)',
        bot.chairman.phone,
        bot.chairman.email
      );
    }
    for (const t of bot.electedTrustees || []) {
      const tName = `${t.memberTitle || t.title || ''} ${t.firstName} ${t.surname}`.replace(/\s+/g, ' ').trim();
      addBotMember(
        t.memberId,
        tName,
        t.positionTitle || 'Elected Trustee',
        t.phone,
        t.email
      );
    }
    for (const eo of bot.executiveOfficers || []) {
      const eoName = `${eo.memberTitle || eo.title || ''} ${eo.firstName} ${eo.surname}`.replace(/\s+/g, ' ').trim();
      addBotMember(
        eo.memberId,
        eoName,
        eo.positionTitle || 'Executive Officer (BOT)',
        eo.phone,
        eo.email
      );
    }
    for (const lp of bot.activeLifeTrustees || []) {
      addBotMember(
        lp.memberId,
        `${lp.title || ''} ${lp.name}`.trim(),
        `Life Trustee (${lp.tenure})`
      );
    }
  }

  return {
    jubilees,
    allMajorJubileesCount: jubilees.filter((j) => j.isMajorJubilee).length,
    candidates,
    countsByTarget,
    botRecipients: Array.from(botMap.values()),
    sameDateGroups,
  };
}

/**
 * Prompts eligible brothers for upcoming Degree Exemplifications OR sends Jubilee congratulations.
 * Uses sendBulkCommunications so SMS routes through the async sms_dispatch_queue cleanly.
 */
export async function dispatchMilestoneNotification({
  memberIds,
  channel,
  subject,
  smsBody,
  emailBody,
  batchLabel,
}: {
  memberIds: string[];
  channel: 'sms' | 'email' | 'both';
  subject: string;
  smsBody: string;
  emailBody: string;
  batchLabel: string;
}): Promise<{
  success: boolean;
  sent: number;
  failed: number;
  batchId?: string;
  remaining?: number;
  processedNow?: number;
  queueTableMissing?: boolean;
  message: string;
}> {
  if (!memberIds || memberIds.length === 0) {
    return { success: false, sent: 0, failed: 0, message: 'No recipients selected.' };
  }

  let totalSent = 0;
  let totalFailed = 0;
  let batchId: string | undefined;
  let remaining = 0;
  let processedNow = 0;
  let queueTableMissing = false;

  if (channel === 'email' || channel === 'both') {
    const emailRes = await sendBulkCommunications({
      memberIds,
      type: 'email',
      templateId: 'general',
      subject,
      textContent: emailBody,
      htmlContent: `<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
        <h2 style="color: #0A1628; border-bottom: 2px solid #C9A84C; padding-bottom: 8px; margin-top: 0;">${subject}</h2>
        <div style="white-space: pre-line;">${emailBody}</div>
        <hr style="margin: 24px 0; border: none; border-top: 1px solid #e2e8f0;" />
        <p style="font-size: 11.5px; color: #64748b;">Issued by KSJI St. Margaret-Mary Commandery #500 Secretariat</p>
      </div>`,
      batchLabel,
    });
    totalSent += emailRes.sent;
    totalFailed += emailRes.failed;
  }

  if (channel === 'sms' || channel === 'both') {
    const smsRes = await sendBulkCommunications({
      memberIds,
      type: 'sms',
      templateId: 'general',
      smsBody,
      rateLimitPerMinute: 2,
      batchLabel,
    });
    totalSent += smsRes.sent;
    totalFailed += smsRes.failed;
    batchId = smsRes.batchId;
    remaining = smsRes.remaining || 0;
    processedNow = smsRes.processedNow || 0;
    queueTableMissing = Boolean(smsRes.queueTableMissing);
  }

  return {
    success: true,
    sent: totalSent,
    failed: totalFailed,
    batchId,
    remaining,
    processedNow,
    queueTableMissing,
    message:
      remaining > 0
        ? `Dispatched to ${memberIds.length} recipient(s). ${processedNow} SMS pushed immediately; ${remaining} remaining in async queue.`
        : `Successfully dispatched notification to ${memberIds.length} recipient(s) via ${channel.toUpperCase()}.`,
  };
}
