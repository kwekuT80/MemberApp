'use server';

import { createClient, createAdminClient } from '@/lib/supabase/server';
import {
  createMessagingProvider,
  createSMSProvider,
  MessagePayload,
  DeliveryResult,
} from '@/services/messaging';
import { getAllMemberSummaries } from '@/services/financialService';
import {
  isSystemMember,
  formatDisplayDate,
  formatDisplayTime,
  formatDisplayDateTime,
  getMatchingVenuePreset,
  interpolateTemplateVariables,
  getCanonicalFraternalSalutation,
} from '@/lib/utils/ksji-logic';
import {
  enqueueSmsBatch,
  EnqueueSmsJobInput,
} from '@/services/smsQueueService';

// Communication template types and renderers
export type CommunicationType = 'email' | 'sms';

export type TemplateId =
  | 'payment_reminder'
  | 'meeting_notice'
  | 'financial_statement'
  | 'general';

export interface TemplateVariables {
  memberName: string;
  [key: string]: string | number | undefined | null;
}

// Template engine for Email & Cellular SMS
function renderTemplate(
  templateId: TemplateId,
  variables: TemplateVariables
): {
  subject?: string;
  html: string;
  text: string;
} {
  const name = variables.memberName || 'Brother';

  switch (templateId) {
    case 'financial_statement': {
      const assessed = Number(variables.assessed || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
      const paid = Number(variables.paid || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
      const balance = Number(variables.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
      const asOf = variables.statementDate || formatDisplayDate(new Date().toISOString());

      return {
        subject: `KSJI St. John Dues & Assessment Statement - ${name}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
            <div style="text-align: center; border-bottom: 2px solid #800020; padding-bottom: 15px; margin-bottom: 20px;">
              <h2 style="color: #800020; margin: 0;">Knights of St. John International</h2>
              <h4 style="color: #4a5568; margin: 5px 0 0 0;">Commandery No. 500 &mdash; Financial Statement</h4>
            </div>
            <p>Dear <strong>${name}</strong>,</p>
            <p>Here is your dues and assessment ledger standing as of <strong>${asOf}</strong>:</p>
            <table style="width: 100%; border-collapse: collapse; margin: 20px 0; background-color: #f8fafc;">
              <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0;">Total Assessed:</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold;">GHS ${assessed}</td>
              </tr>
              <tr>
                <td style="padding: 10px; border: 1px solid #e2e8f0;">Total Paid / Credited:</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: #16a34a;">GHS ${paid}</td>
              </tr>
              <tr style="background-color: #fef2f2;">
                <td style="padding: 10px; border: 1px solid #e2e8f0; font-weight: bold; color: #991b1b;">Outstanding Balance:</td>
                <td style="padding: 10px; border: 1px solid #e2e8f0; text-align: right; font-weight: bold; color: #991b1b;">GHS ${balance}</td>
              </tr>
            </table>
            <p style="font-size: 0.9em; color: #64748b;">
              Please arrange with the Financial Registrar or via Mobile Money to settle your account promptly. Thank you for your continued commitment and fraternity.
            </p>
            <p style="margin-top: 25px; border-top: 1px solid #e2e8f0; padding-top: 15px; color: #475569;">
              Fraternally,<br/>
              <strong>Financial Registrar</strong><br/>
              KSJI Commandery No. 500
            </p>
          </div>
        `,
        text: `KSJI Commandery No. 500 Statement (${asOf})\nDear ${name},\nAssessed: GHS ${assessed}\nPaid: GHS ${paid}\nBalance Due: GHS ${balance}\nPlease settle with the Fin Registrar. Fraternally, KSJI 500.`,
      };
    }

    case 'meeting_notice': {
      const title = variables.meetingTitle || 'Commandery Monthly Meeting';
      const date = variables.meetingDate || 'Upcoming Meeting';
      const time = variables.meetingTime ? `${variables.meetingTime}` : '';
      const location =
        variables.meetingLocation &&
        String(variables.meetingLocation).trim().toLowerCase() !== 'commandery hall'
          ? variables.meetingLocation
          : 'St. Bernadette School';
      const dateTimeStr = time ? `${date} at ${time}` : date;
      const uniform = variables.uniform ? `\nUniform: ${variables.uniform}.` : '';
      const specialNote = variables.note ? `\nNote: ${variables.note}` : '';
      const mapUrl = variables.mapUrl ? String(variables.mapUrl) : '';
      const address = variables.venueAddress ? ` (${variables.venueAddress})` : '';

      return {
        subject: `Notice of Meeting: ${title} - ${dateTimeStr}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
            <h2 style="color: #800020; margin-top: 0;">${title}</h2>
            <p>Dear <strong>${name}</strong>,</p>
            <p>You are fraternally invited to attend the following Commandery session:</p>
            <ul>
              <li><strong>Date:</strong> ${date}</li>
              ${time ? `<li><strong>Time:</strong> ${time}</li>` : ''}
              <li><strong>Venue:</strong> ${location}${address}</li>
              ${mapUrl ? `<li><strong>Directions:</strong> <a href="${mapUrl}" target="_blank" style="color: #1d4ed8; font-weight: bold;">View on Google Maps</a></li>` : ''}
              ${variables.uniform ? `<li><strong>Uniform:</strong> ${variables.uniform}</li>` : ''}
              ${variables.note ? `<li><strong>Note:</strong> ${variables.note}</li>` : ''}
            </ul>
            <p>Brothers are kindly requested to be punctual.</p>
            <p>Fraternally in St. John,<br/><strong>Registrar</strong><br/>KSJI Commandery No. 500</p>
          </div>
        `,
        text: `KSJI Notice: Dear ${name}, you are invited to ${title} on ${dateTimeStr} at ${location}.${mapUrl ? ` Map: ${mapUrl}.` : ''}${uniform}${specialNote}\nFraternally, KSJI 500.`,
      };
    }

    case 'payment_reminder': {
      const amount = variables.amount || '0.00';
      const dueDate = variables.dueDate || 'N/A';
      return {
        subject: `Payment Reminder - Due ${dueDate}`,
        html: `<p>Dear ${name},</p><p>This is a friendly reminder that your payment of <strong>GHS ${amount}</strong> is due on <strong>${dueDate}</strong>.</p><p>Please contact the Financial Registrar to reconcile.</p><br/><p>Kind regards,<br/>KSJI Commandery No. 500</p>`,
        text: `Dear ${name}, this is a reminder that payment of GHS ${amount} is due on ${dueDate}. Please contact the Financial Registrar. KSJI No. 500.`,
      };
    }

    case 'general':
    default:
      return {
        subject: typeof variables.subject === 'string' ? variables.subject : 'Notice from KSJI Commandery No. 500',
        html: `<p>Dear ${name},</p><div>${variables.content || ''}</div><br/><p>Kind regards,<br/>KSJI Commandery No. 500</p>`,
        text: `Dear ${name},\n\n${variables.content || ''}\n\nKind regards,\nKSJI Commandery No. 500`,
      };
  }
}

// Send a single communication to one member — records it in the database
export async function sendCommunication(payload: {
  memberId: string;
  member?: any;
  type: CommunicationType;
  templateId?: TemplateId;
  subject?: string;
  htmlContent?: string;
  textContent?: string;
  smsBody?: string;
  variables?: TemplateVariables;
  sendAt?: string | Date;
}): Promise<{
  success: boolean;
  messageId?: string;
  error?: string;
}> {
  try {
    const supabase = await createClient();

    // Get member details (use provided member or fetch if not preloaded)
    let member = payload.member;
    if (!member) {
      const { data: fetchedMember } = await supabase
        .from('members')
        .select('id, title, first_name, other_names, surname, email, phone, mobile')
        .eq('id', payload.memberId)
        .single();
      member = fetchedMember;
    }

    if (!member) {
      return { success: false, error: 'Member not found' };
    }

    const salutationName = getCanonicalFraternalSalutation(member);
    const cleanMemberName = [member.first_name, member.other_names, member.surname].filter(Boolean).join(' ') || member.surname || 'Brother';
    const fullMemberName = [member.title, member.first_name, member.other_names, member.surname].filter(Boolean).join(' ') || cleanMemberName;

    const mergedVariables: TemplateVariables = {
      memberName: salutationName,
      salutation: salutationName,
      cleanName: cleanMemberName,
      fullName: fullMemberName,
      firstName: member.first_name || cleanMemberName,
      surname: member.surname || '',
      title: member.title || 'Bro.',
      ...(payload.variables || {}),
    };

    let payloadData: MessagePayload = {
      to: '',
      name: fullMemberName,
      body: payload.smsBody || '',
      sendAt: payload.sendAt,
    };

    if (payload.type === 'email') {
      payloadData.to = member.email || '';
      payloadData.subject = payload.subject;
      payloadData.html = payload.htmlContent;
      payloadData.text = payload.textContent;
    } else {
      payloadData.to = member.phone || member.mobile || '';
    }

    // If template provided, render it if custom content was not supplied
    if (payload.templateId) {
      const rendered = renderTemplate(payload.templateId, mergedVariables);

      if (!payload.htmlContent) {
        payloadData.html = rendered.html;
      }
      if (!payload.textContent) {
        payloadData.text = rendered.text;
      }
      if (!payload.smsBody) {
        payloadData.body = rendered.text;
      }
      if (!payload.subject) {
        payloadData.subject = rendered.subject;
      }
    }

    // Always interpolate placeholders across subject, body, text, and html
    if (payloadData.subject) {
      payloadData.subject = interpolateTemplateVariables(payloadData.subject, mergedVariables);
    }
    if (payloadData.body) {
      payloadData.body = interpolateTemplateVariables(payloadData.body, mergedVariables);
    }
    if (payloadData.text) {
      payloadData.text = interpolateTemplateVariables(payloadData.text, mergedVariables);
    }
    if (payloadData.html) {
      payloadData.html = interpolateTemplateVariables(payloadData.html, mergedVariables);
    }

    // Send via provider
    let result: DeliveryResult;

    if (payload.type === 'email') {
      const emailProvider = createMessagingProvider();
      result = await emailProvider.sendEmail(payloadData);
    } else {
      const smsProvider = createSMSProvider();
      result = await smsProvider.sendSMS(payloadData);
    }

    // Prepare human-readable plain text preview for database
    const rawPreview = payloadData.body || payloadData.text || (payloadData.html ? payloadData.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') : '');
    const cleanPreview = rawPreview.trim().substring(0, 255);

    // Record in database for audit trail
    // For SMS, 'sent' means queued for transmission on the Android device
    const initialStatus = payload.type === 'sms'
      ? (result.status === 'failed' ? 'failed' : 'sent')
      : (result.status === 'sent' ? 'delivered' : result.status);

    await supabase.from('member_communications').insert({
      member_id: payload.memberId,
      type: payload.type,
      subject: payloadData.subject || (payload.type === 'sms' ? 'SMS Notification' : 'Notice'),
      content_preview: cleanPreview,
      status: initialStatus,
      provider_message_id: result.messageId,
      template_id: payload.templateId,
    });

    if (result.error) {
      return { success: false, error: result.error };
    }

    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error('Communication send failed:', error);
    return { success: false, error: String(error) };
  }
}

// Get communication history for a member
export async function getMemberCommunications(memberId: string): Promise<any[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('member_communications')
    .select('*')
    .eq('member_id', memberId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) return [];
  return data || [];
}

// Get all communications with optional filtering
export async function getAllCommunications(filters?: {
  type?: CommunicationType;
  status?: string;
  memberId?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<any[]> {
  const supabase = await createClient();

  let query = supabase
    .from('member_communications')
    .select('*, members(first_name, surname)');

  if (filters?.type) {
    query = query.eq('type', filters.type);
  }
  if (filters?.status) {
    query = query.eq('status', filters.status);
  }
  if (filters?.memberId) {
    query = query.eq('member_id', filters.memberId);
  }
  if (filters?.dateFrom) {
    query = query.gte('created_at', filters.dateFrom);
  }
  if (filters?.dateTo) {
    query = query.lte('created_at', filters.dateTo);
  }

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return [];
  return data || [];
}

// Send bulk communications: SMS routes through async sms_dispatch_queue (30s interval); email sends cleanly
export async function sendBulkCommunications(payload: {
  memberIds: string[];
  type: CommunicationType;
  templateId?: TemplateId;
  subject?: string;
  htmlContent?: string;
  textContent?: string;
  smsBody?: string;
  variables?: Record<string, TemplateVariables>;
  rateLimitPerMinute?: number;
  batchLabel?: string;
}): Promise<{
  sent: number;
  failed: number;
  errors: Map<string, string>;
  rateLimitPerMinute?: number;
  batchId?: string;
  enqueued?: number;
  processedNow?: number;
  remaining?: number;
  totalSegments?: number;
  queueTableMissing?: boolean;
}> {
  let sent = 0;
  let failed = 0;
  const errors = new Map<string, string>();

  if (!payload.memberIds || payload.memberIds.length === 0) {
    return { sent: 0, failed: 0, errors };
  }

  // Pre-fetch all target members in a single query and enforce archival exclusion rules
  const supabase = await createClient();
  const { data: memberRows } = await supabase
    .from('members')
    .select('id, title, first_name, other_names, surname, email, phone, mobile, status, is_deceased')
    .in('id', payload.memberIds);

  const safeMembers = (memberRows || []).filter((m: any) => {
    if (isSystemMember(m)) return false;
    const s = String(m.status || '').trim().toLowerCase();
    return !m.is_deceased && !['deceased', 'dismissed', 'transfer-out', 'transferred', 'system'].includes(s);
  });
  const memberMap = new Map(safeMembers.map((m: any) => [m.id, m]));

  const isSms = payload.type === 'sms';
  const rateLimit = payload.rateLimitPerMinute || (isSms ? 2 : 10);
  const pacingSeconds = isSms ? 30 : Math.max(1, Math.floor(60 / rateLimit));

  // ASYNC SMS QUEUE PATH: Prevents Vercel Hobbyist serverless timeouts by inserting into sms_dispatch_queue
  if (isSms) {
    const queueJobs: EnqueueSmsJobInput[] = [];

    for (const memberId of payload.memberIds) {
      const member = memberMap.get(memberId);
      if (!member) continue;

      const phone = member.phone || member.mobile || '';
      if (!phone.trim()) continue;

      const salutationName = getCanonicalFraternalSalutation(member);
      const cleanMemberName =
        [member.first_name, member.other_names, member.surname].filter(Boolean).join(' ') ||
        member.surname ||
        'Brother';
      const fullMemberName =
        [member.title, member.first_name, member.other_names, member.surname].filter(Boolean).join(' ') ||
        cleanMemberName;

      const mergedVariables: TemplateVariables = {
        memberName: salutationName,
        salutation: salutationName,
        cleanName: cleanMemberName,
        fullName: fullMemberName,
        firstName: member.first_name || cleanMemberName,
        surname: member.surname || '',
        title: member.title || 'Bro.',
        ...(payload.variables?.[memberId] || {}),
      };

      let resolvedBody = payload.smsBody || '';
      if (payload.templateId && !resolvedBody) {
        resolvedBody = renderTemplate(payload.templateId, mergedVariables).text;
      }
      if (!resolvedBody && payload.textContent) {
        resolvedBody = payload.textContent;
      }
      resolvedBody = interpolateTemplateVariables(resolvedBody, mergedVariables);

      if (resolvedBody.trim()) {
        queueJobs.push({
          memberId,
          recipientName: fullMemberName,
          phoneNumber: phone,
          messageBody: resolvedBody,
          templateId: payload.templateId || 'general',
        });
      }
    }

    const enqueueRes = await enqueueSmsBatch({
      jobs: queueJobs,
      batchLabel: payload.batchLabel || payload.subject || `SMS Broadcast (${payload.templateId || 'general'})`,
      pacingSeconds,
      processInitialChunk: true,
      initialChunkSize: 5,
    });

    if (!enqueueRes.queueTableMissing) {
      return {
        sent: enqueueRes.enqueued,
        failed: enqueueRes.failedNow,
        errors,
        rateLimitPerMinute: rateLimit,
        batchId: enqueueRes.batchId,
        enqueued: enqueueRes.enqueued,
        processedNow: enqueueRes.processedNow,
        remaining: enqueueRes.remaining,
        totalSegments: enqueueRes.totalSegments,
        queueTableMissing: false,
      };
    }

    // Graceful fallback if sql migration has not been executed yet: cap immediate loop at 8 so it never times out
    const baseTime = Date.now();
    const cappedIds = payload.memberIds.filter((id) => memberMap.has(id)).slice(0, 8);
    for (let i = 0; i < cappedIds.length; i++) {
      const memberId = cappedIds[i];
      const sendAt = i > 0 ? new Date(baseTime + i * pacingSeconds * 1000) : undefined;
      const result = await sendCommunication({
        memberId,
        member: memberMap.get(memberId),
        type: 'sms',
        templateId: payload.templateId,
        variables: payload.variables?.[memberId] || { memberName: '' },
        subject: payload.subject,
        htmlContent: payload.htmlContent,
        textContent: payload.textContent,
        smsBody: payload.smsBody,
        sendAt,
      });
      if (result.success) sent++;
      else {
        failed++;
        errors.set(memberId, result.error || 'Unknown error');
      }
    }

    return {
      sent,
      failed,
      errors,
      rateLimitPerMinute: rateLimit,
      remaining: Math.max(0, queueJobs.length - cappedIds.length),
      queueTableMissing: true,
    };
  }

  // EMAIL PATH (Resend supports fast batch API calls)
  for (let i = 0; i < payload.memberIds.length; i++) {
    const memberId = payload.memberIds[i];
    const member = memberMap.get(memberId);
    if (!member) continue;

    const result = await sendCommunication({
      memberId,
      member,
      type: payload.type,
      templateId: payload.templateId,
      variables: payload.variables?.[memberId] || { memberName: '' },
      subject: payload.subject,
      htmlContent: payload.htmlContent,
      textContent: payload.textContent,
      smsBody: payload.smsBody,
    });

    if (result.success) {
      sent++;
    } else {
      failed++;
      errors.set(memberId, result.error || 'Unknown error');
    }
  }

  return {
    sent,
    failed,
    errors,
    rateLimitPerMinute: rateLimit,
  };
}

/**
 * High-Level Action: Broadcast Meeting Notice & Reminders via SMS, Email, or Both.
 * Automatically paces SMS messages at 2/min (30s interval) to protect cellular carrier health.
 */
export async function broadcastMeetingNotice({
  meetingId,
  channel = 'both',
  target = 'all_active',
  meetingTime,
  uniform,
  specialNote,
}: {
  meetingId: string;
  channel: 'sms' | 'email' | 'both';
  target?: 'all_active' | 'unconfirmed_only';
  meetingTime?: string;
  uniform?: string;
  specialNote?: string;
}): Promise<{
  success: boolean;
  totalQueued: number;
  batchId?: string;
  processedNow?: number;
  remaining?: number;
  queueTableMissing?: boolean;
  message: string;
}> {
  const admin = await createAdminClient();

  // 1. Fetch meeting
  const { data: meeting } = await admin
    .from('meetings')
    .select('*')
    .eq('id', meetingId)
    .single();

  if (!meeting) {
    throw new Error('Meeting not found');
  }

  // 2. Fetch target members
  const { data: allActive } = await admin
    .from('members')
    .select('id, title, first_name, other_names, surname, phone, mobile, email, status, degrees(degree_type)')
    .eq('status', 'Active')
    .order('surname');

  let targetMembers = (allActive || []).filter(m => !isSystemMember(m));

  // If unconfirmed only, filter out members who already checked in
  if (target === 'unconfirmed_only') {
    const { data: checkIns } = await admin
      .from('attendance')
      .select('member_id')
      .eq('meeting_id', meetingId);

    const checkedInIds = new Set((checkIns || []).map(c => c.member_id));
    targetMembers = targetMembers.filter(m => !checkedInIds.has(m.id));
  }

  if (targetMembers.length === 0) {
    return { success: true, totalQueued: 0, message: 'No target members found for broadcast.' };
  }

  const mDateStr = formatDisplayDate(meeting.date);
  const mTimeStr = (meetingTime && meetingTime.trim()) || formatDisplayTime(meeting.date) || '';

  // Match meeting coordinates against venue presets
  const preset = (meeting.latitude && meeting.longitude)
    ? getMatchingVenuePreset(Number(meeting.latitude), Number(meeting.longitude))
    : null;
  const rawLoc = String(meeting.location_name || '').trim();
  const cleanLoc = rawLoc && rawLoc.toLowerCase() !== 'commandery hall' ? rawLoc : '';
  const venueName = preset ? preset.short_name : (cleanLoc || 'St. Bernadette School');
  const venueAddress = preset ? preset.address : '';
  const mapUrl = (meeting.latitude && meeting.longitude)
    ? `https://maps.google.com/?q=${meeting.latitude},${meeting.longitude}`
    : '';

  const variablesMap: Record<string, TemplateVariables> = {};
  targetMembers.forEach(m => {
    const salutation = getCanonicalFraternalSalutation(m);
    variablesMap[m.id] = {
      memberName: salutation,
      meetingTitle: meeting.title,
      meetingDate: mDateStr,
      meetingTime: mTimeStr,
      meetingLocation: venueName,
      venueAddress: venueAddress,
      mapUrl: mapUrl,
      uniform: uniform || '',
      note: specialNote || '',
    };
  });

  let totalQueued = 0;
  let smsBatchId: string | undefined;
  let smsProcessedNow = 0;
  let smsRemaining = 0;
  let queueTableMissing = false;

  // Filter by channel eligibility
  const emailEligibleIds = targetMembers.filter(m => Boolean(m.email && m.email.trim())).map(m => m.id);
  const smsEligibleIds = targetMembers.filter(m => Boolean((m.phone || m.mobile) && (m.phone || m.mobile).trim())).map(m => m.id);

  // Dispatch Email
  if ((channel === 'email' || channel === 'both') && emailEligibleIds.length > 0) {
    await sendBulkCommunications({
      memberIds: emailEligibleIds,
      type: 'email',
      templateId: 'meeting_notice',
      variables: variablesMap,
    });
    totalQueued += emailEligibleIds.length;
  }

  // Dispatch SMS with 30-second rate limiting (2 SMS/min) via Async Queue
  if ((channel === 'sms' || channel === 'both') && smsEligibleIds.length > 0) {
    const smsRes = await sendBulkCommunications({
      memberIds: smsEligibleIds,
      type: 'sms',
      templateId: 'meeting_notice',
      variables: variablesMap,
      rateLimitPerMinute: 2, // 1 message every 30 seconds
      batchLabel: `Meeting Notice: ${meeting.title}`,
    });
    totalQueued += smsRes.sent;
    smsBatchId = smsRes.batchId;
    smsProcessedNow = smsRes.processedNow || 0;
    smsRemaining = smsRes.remaining || 0;
    queueTableMissing = Boolean(smsRes.queueTableMissing);
  }

  return {
    success: true,
    totalQueued,
    batchId: smsBatchId,
    processedNow: smsProcessedNow,
    remaining: smsRemaining,
    queueTableMissing,
    message:
      smsRemaining > 0
        ? `Notice queued for ${targetMembers.length} active brothers. ${smsProcessedNow} SMS pushed immediately; ${smsRemaining} remaining in background queue.`
        : `Broadcast initiated for ${targetMembers.length} active brothers (${channel.toUpperCase()}).`,
  };
}

/**
 * High-Level Action: Broadcast Assessment Standing Statements via Email, SMS, or Both.
 * Automatically paces SMS messages at 2/min (30-second interval).
 */
export async function broadcastFinancialStatements({
  channel = 'both',
  target = 'outstanding_only',
}: {
  channel: 'sms' | 'email' | 'both';
  target?: 'outstanding_only' | 'all_active';
}): Promise<{
  success: boolean;
  totalQueued: number;
  batchId?: string;
  processedNow?: number;
  remaining?: number;
  queueTableMissing?: boolean;
  message: string;
}> {
  // Fetch summaries
  const summaries = await getAllMemberSummaries();

  // Filter out deceased, dismissed, system members
  let targetSummaries = summaries.filter(m => {
    const s = String(m.status || '').trim().toLowerCase();
    if (m.is_deceased === true || ['deceased', 'dismissed', 'transfer-out', 'transferred', 'system'].includes(s)) return false;
    if (m.is_senior_exempt) return false;
    if (target === 'outstanding_only') {
      const bal = parseFloat(String(m.outstanding_balance || 0));
      return bal > 0;
    }
    return true;
  });

  if (targetSummaries.length === 0) {
    return { success: true, totalQueued: 0, message: 'No members matching statement criteria.' };
  }

  const memberIds = targetSummaries.map(m => m.id);
  const asOfDate = formatDisplayDate(new Date().toISOString());

  const variablesMap: Record<string, TemplateVariables> = {};
  targetSummaries.forEach(m => {
    variablesMap[m.id] = {
      memberName: m.full_name,
      assessed: m.total_assessed,
      paid: m.total_paid,
      balance: m.outstanding_balance,
      statementDate: asOfDate,
    };
  });

  let totalQueued = 0;
  let smsBatchId: string | undefined;
  let smsProcessedNow = 0;
  let smsRemaining = 0;
  let queueTableMissing = false;

  // Dispatch Email
  if (channel === 'email' || channel === 'both') {
    await sendBulkCommunications({
      memberIds,
      type: 'email',
      templateId: 'financial_statement',
      variables: variablesMap,
    });
    totalQueued += memberIds.length;
  }

  // Dispatch SMS with 2 messages/minute rate limiting (30-second interval for multipart safety) via Async Queue
  if (channel === 'sms' || channel === 'both') {
    const smsRes = await sendBulkCommunications({
      memberIds,
      type: 'sms',
      templateId: 'financial_statement',
      variables: variablesMap,
      rateLimitPerMinute: 2, // 1 message every 30 seconds
      batchLabel: `Financial Statements (${target === 'outstanding_only' ? 'Outstanding Balances' : 'All Active'})`,
    });
    totalQueued += smsRes.sent;
    smsBatchId = smsRes.batchId;
    smsProcessedNow = smsRes.processedNow || 0;
    smsRemaining = smsRes.remaining || 0;
    queueTableMissing = Boolean(smsRes.queueTableMissing);
  }

  return {
    success: true,
    totalQueued,
    batchId: smsBatchId,
    processedNow: smsProcessedNow,
    remaining: smsRemaining,
    queueTableMissing,
    message:
      smsRemaining > 0
        ? `Statements queued for ${targetSummaries.length} brothers. ${smsProcessedNow} SMS pushed immediately; ${smsRemaining} remaining in async queue.`
        : `Dispatched statements to ${targetSummaries.length} brothers (${channel.toUpperCase()}) queued at 2 SMS/min (30s interval).`,
  };
}

/**
 * High-Level Action: Send Single Member Statement immediately via SMS and/or Email.
 */
export async function sendSingleMemberStatement({
  memberId,
  channel = 'sms',
}: {
  memberId: string;
  channel: 'sms' | 'email' | 'both';
}): Promise<{ success: boolean; message: string }> {
  const summaries = await getAllMemberSummaries();
  const summary = summaries.find(s => s.id === memberId);

  if (!summary) {
    throw new Error('Member financial summary not found');
  }

  const vars: TemplateVariables = {
    memberName: summary.full_name,
    assessed: summary.total_assessed,
    paid: summary.total_paid,
    balance: summary.outstanding_balance,
    statementDate: formatDisplayDate(new Date().toISOString()),
  };

  if (channel === 'email' || channel === 'both') {
    await sendCommunication({
      memberId,
      type: 'email',
      templateId: 'financial_statement',
      variables: vars,
    });
  }

  if (channel === 'sms' || channel === 'both') {
    await sendCommunication({
      memberId,
      type: 'sms',
      templateId: 'financial_statement',
      variables: vars,
    });
  }

  return {
    success: true,
    message: `Statement sent to Brother ${summary.full_name} via ${channel.toUpperCase()}.`,
  };
}

/**
 * High-Level Action: Broadcast a Custom Segment Announcement or Directive via SMS, Email, or Both.
 * Strictly adheres to statutory compliance & data protection:
 * Excludes deceased, dismissed, or transferred members from communications.
 * Automatically paces SMS messages at 2/min (30-second interval) to prevent cellular carrier blocks.
 */
export async function broadcastCustomSegmentMessage({
  memberIds,
  channel = 'both',
  subject,
  smsBody,
  htmlContent,
  textContent,
}: {
  memberIds: string[];
  channel: 'sms' | 'email' | 'both';
  subject?: string;
  smsBody?: string;
  htmlContent?: string;
  textContent?: string;
}): Promise<{ success: boolean; totalQueued: number; message: string }> {
  if (!memberIds || memberIds.length === 0) {
    return { success: true, totalQueued: 0, message: 'No recipients provided.' };
  }

  const admin = await createAdminClient();

  // Safety check: ensure no deceased, dismissed, or transfer-out members are in the recipient list
  const { data: validMembers } = await admin
    .from('members')
    .select('id, full_name, is_deceased, status')
    .in('id', memberIds);

  const safeMemberIds = (validMembers || [])
    .filter(m => {
      const s = String(m.status || '').trim().toLowerCase();
      return !m.is_deceased && !['deceased', 'dismissed', 'transfer-out', 'transferred', 'system'].includes(s);
    })
    .map(m => m.id);

  if (safeMemberIds.length === 0) {
    return { success: true, totalQueued: 0, message: 'No eligible active recipients after statutory compliance checks.' };
  }

  let totalQueued = 0;

  // Dispatch Email
  if (channel === 'email' || channel === 'both') {
    await sendBulkCommunications({
      memberIds: safeMemberIds,
      type: 'email',
      templateId: 'general',
      subject: subject || 'Commandery Communication',
      htmlContent: htmlContent || `<p>${(textContent || smsBody || '').replace(/\n/g, '<br/>')}</p>`,
      textContent: textContent || smsBody || '',
    });
    totalQueued += safeMemberIds.length;
  }

  // Dispatch SMS with 2 messages/minute rate limiting (30-second interval for multipart safety)
  if (channel === 'sms' || channel === 'both') {
    await sendBulkCommunications({
      memberIds: safeMemberIds,
      type: 'sms',
      templateId: 'general',
      smsBody: smsBody || textContent || subject || 'Commandery Announcement',
      rateLimitPerMinute: 2, // 1 message every 30 seconds
    });
    totalQueued += safeMemberIds.length;
  }

  return {
    success: true,
    totalQueued,
    message: `Dispatched message to ${safeMemberIds.length} brothers (${channel.toUpperCase()}) queued at 2 SMS/min (30s interval).`,
  };
}

/**
 * Diagnostic helper: Checks the live connectivity and heartbeat of the HttpSMS Android cellular gateway.
 */
export async function getHttpSmsGatewayStatus(): Promise<{
  configured: boolean;
  activePhone?: string;
  sim?: string;
  lastHeartbeat?: string;
  isOnline: boolean;
  ageMinutes?: number;
  error?: string;
}> {
  const apiKey = process.env.HTTPSMS_API_KEY;
  if (!apiKey) {
    return { configured: false, isOnline: false, error: 'HTTPSMS_API_KEY not configured in environment variables' };
  }

  const fromPhone = process.env.HTTPSMS_FROM_PHONE || '+233246258166';

  try {
    const res = await fetch(`https://api.httpsms.com/v1/heartbeats?owner=${encodeURIComponent(fromPhone)}`, {
      headers: {
        'x-api-key': apiKey,
        'Accept': 'application/json',
      },
      next: { revalidate: 60 },
    });

    if (!res.ok) {
      return {
        configured: true,
        activePhone: fromPhone,
        sim: 'SIM1',
        isOnline: false,
        error: `HttpSMS API returned HTTP ${res.status}`,
      };
    }

    const json = await res.json();
    const heartbeats = json.data || [];
    const latest = heartbeats[0];

    if (!latest || !latest.timestamp) {
      return {
        configured: true,
        activePhone: fromPhone,
        sim: 'SIM1',
        isOnline: false,
        error: 'No heartbeat received from Android device yet. Please open HttpSMS app on the gateway phone.',
      };
    }

    const ageMs = Date.now() - new Date(latest.timestamp).getTime();
    const ageMinutes = Math.round(ageMs / 60000);
    // Considered online if checked in within the last 60 minutes
    const isOnline = ageMinutes <= 60;

    return {
      configured: true,
      activePhone: fromPhone,
      sim: 'SIM1',
      lastHeartbeat: latest.timestamp,
      ageMinutes,
      isOnline,
    };
  } catch (err: any) {
    return {
      configured: true,
      activePhone: fromPhone,
      sim: 'SIM1',
      isOnline: false,
      error: err.message || 'Failed to query HttpSMS gateway',
    };
  }
}
