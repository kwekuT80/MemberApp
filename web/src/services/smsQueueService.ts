'use server';

import { createAdminClient, createClient } from '@/lib/supabase/server';
import { createSMSProvider } from '@/services/messaging';
import {
  isSystemMember,
  sanitizePhoneNumber,
} from '@/lib/utils/ksji-logic';
import { analyzeSmsText } from '@/lib/utils/smsCalculator';

export type SmsQueueStatus = 'pending' | 'processing' | 'dispatched' | 'failed' | 'cancelled';

export interface SmsQueueItem {
  id: string;
  batch_id: string;
  batch_label: string;
  member_id: string | null;
  recipient_name: string;
  phone_number: string;
  message_body: string;
  template_id: string | null;
  encoding: 'GSM-7' | 'UCS-2';
  segments_count: number;
  scheduled_for: string;
  status: SmsQueueStatus;
  attempts: number;
  max_attempts: number;
  last_error: string | null;
  provider_message_id: string | null;
  dispatched_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface EnqueueSmsJobInput {
  memberId: string;
  recipientName: string;
  phoneNumber: string;
  messageBody: string;
  templateId?: string;
}

export interface EnqueueSmsBatchResult {
  success: boolean;
  batchId: string;
  enqueued: number;
  skippedNoPhone: number;
  processedNow: number;
  dispatchedNow: number;
  failedNow: number;
  remaining: number;
  totalSegments: number;
  queueTableMissing?: boolean;
  message: string;
}

export interface ProcessSmsQueueResult {
  tableMissing?: boolean;
  processed: number;
  dispatched: number;
  failed: number;
  retried: number;
  remaining: number;
  errors: Record<string, string>;
}

export interface SmsQueueOverview {
  tableReady: boolean;
  counts: {
    pending: number;
    processing: number;
    dispatched: number;
    failed: number;
    cancelled: number;
    total: number;
    pendingSegments: number;
    dispatchedSegments: number;
  };
  batches: Array<{
    batchId: string;
    batchLabel: string;
    createdAt: string;
    total: number;
    pending: number;
    dispatched: number;
    failed: number;
    totalSegments: number;
  }>;
  items: SmsQueueItem[];
}

function isQueueTableMissingError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('sms_dispatch_queue') && (msg.includes('does not exist') || msg.includes('could not find'))
  );
}

/**
 * Resolves the highest current client/admin Supabase client cleanly.
 */
async function getDbClient() {
  try {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return await createAdminClient();
    }
  } catch {
    // Fallback to user session client
  }
  return await createClient();
}

/**
 * Enqueues a bulk batch of personalized SMS jobs into `sms_dispatch_queue` in <500ms,
 * automatically spacing scheduled_for timestamps at 30-second intervals (2 SMS/min)
 * after any already-pending jobs so carrier radio slots never collide.
 * Then runs a quick, safe initial mini-batch (up to 5 messages) so small dispatches
 * finish right away without ever hitting Vercel serverless timeouts.
 */
export async function enqueueSmsBatch({
  jobs,
  batchLabel = 'Commandery SMS Broadcast',
  pacingSeconds = 30,
  createdBy,
  processInitialChunk = true,
  initialChunkSize = 5,
}: {
  jobs: EnqueueSmsJobInput[];
  batchLabel?: string;
  pacingSeconds?: number;
  createdBy?: string;
  processInitialChunk?: boolean;
  initialChunkSize?: number;
}): Promise<EnqueueSmsBatchResult> {
  const db = await getDbClient();
  const batchId = crypto.randomUUID();

  // Filter out missing/invalid phone numbers
  const validJobs = jobs.filter((j) => {
    const clean = sanitizePhoneNumber(j.phoneNumber);
    return clean.length >= 7 && j.messageBody.trim().length > 0;
  });
  const skippedNoPhone = jobs.length - validJobs.length;

  if (validJobs.length === 0) {
    return {
      success: true,
      batchId,
      enqueued: 0,
      skippedNoPhone,
      processedNow: 0,
      dispatchedNow: 0,
      failedNow: 0,
      remaining: 0,
      totalSegments: 0,
      message: 'No valid phone numbers found for SMS queue.',
    };
  }

  // Determine the next available cellular slot after any currently pending jobs
  let baseSlotMs = Date.now();
  const { data: latestPending, error: latestErr } = await db
    .from('sms_dispatch_queue')
    .select('scheduled_for')
    .in('status', ['pending', 'processing'])
    .order('scheduled_for', { ascending: false })
    .limit(1);

  if (latestErr && isQueueTableMissingError(latestErr)) {
    return {
      success: false,
      batchId,
      enqueued: 0,
      skippedNoPhone,
      processedNow: 0,
      dispatchedNow: 0,
      failedNow: 0,
      remaining: 0,
      totalSegments: 0,
      queueTableMissing: true,
      message: 'SMS queue table (sms_dispatch_queue) has not been created in Supabase yet.',
    };
  }

  if (latestPending && latestPending.length > 0 && latestPending[0].scheduled_for) {
    const existingMax = new Date(latestPending[0].scheduled_for).getTime();
    if (!Number.isNaN(existingMax) && existingMax + pacingSeconds * 1000 > baseSlotMs) {
      baseSlotMs = existingMax + pacingSeconds * 1000;
    }
  }

  let totalSegments = 0;
  const rowsToInsert = validJobs.map((job, idx) => {
    const analysis = analyzeSmsText(job.messageBody);
    const segments = Math.max(1, analysis.segments);
    totalSegments += segments;

    return {
      batch_id: batchId,
      batch_label: batchLabel,
      member_id: job.memberId || null,
      recipient_name: job.recipientName,
      phone_number: job.phoneNumber,
      message_body: job.messageBody,
      template_id: job.templateId || 'general',
      encoding: analysis.encoding,
      segments_count: segments,
      scheduled_for: new Date(baseSlotMs + idx * pacingSeconds * 1000).toISOString(),
      status: 'pending' as SmsQueueStatus,
      attempts: 0,
      max_attempts: 3,
      created_by: createdBy || null,
    };
  });

  // Bulk insert in chunks of 100 rows
  for (let i = 0; i < rowsToInsert.length; i += 100) {
    const chunk = rowsToInsert.slice(i, i + 100);
    const { error: insertErr } = await db.from('sms_dispatch_queue').insert(chunk);
    if (insertErr) {
      if (isQueueTableMissingError(insertErr)) {
        return {
          success: false,
          batchId,
          enqueued: 0,
          skippedNoPhone,
          processedNow: 0,
          dispatchedNow: 0,
          failedNow: 0,
          remaining: 0,
          totalSegments,
          queueTableMissing: true,
          message: 'SMS queue table (sms_dispatch_queue) has not been created in Supabase yet.',
        };
      }
      throw new Error(`Failed to enqueue SMS batch: ${insertErr.message}`);
    }
  }

  // Safely process an immediate starter chunk within timeout budget
  let processedNow = 0;
  let dispatchedNow = 0;
  let failedNow = 0;
  let remaining = rowsToInsert.length;

  if (processInitialChunk) {
    const workerRes = await processSmsDispatchQueue({
      batchSize: Math.min(initialChunkSize, rowsToInsert.length),
      batchId,
    });
    processedNow = workerRes.processed;
    dispatchedNow = workerRes.dispatched;
    failedNow = workerRes.failed;
    remaining = workerRes.remaining;
  }

  return {
    success: true,
    batchId,
    enqueued: rowsToInsert.length,
    skippedNoPhone,
    processedNow,
    dispatchedNow,
    failedNow,
    remaining,
    totalSegments,
    queueTableMissing: false,
    message:
      remaining > 0
        ? `Enqueued ${rowsToInsert.length} SMS jobs (${totalSegments} segments). ${processedNow} pushed to cellular gateway; ${remaining} remaining in background queue.`
        : `Successfully queued & pushed all ${rowsToInsert.length} SMS jobs (${totalSegments} segments) to cellular gateway.`,
  };
}

/**
 * Processes a safe chunk of `pending` jobs from `sms_dispatch_queue`.
 * Uses atomic row claiming (`status: pending -> processing`) so parallel requests never double-send.
 */
export async function processSmsDispatchQueue({
  batchSize = 8,
  batchId,
}: {
  batchSize?: number;
  batchId?: string;
} = {}): Promise<ProcessSmsQueueResult> {
  const db = await getDbClient();
  const smsProvider = createSMSProvider();

  let pollQuery = db
    .from('sms_dispatch_queue')
    .select('*')
    .eq('status', 'pending')
    .order('scheduled_for', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(Math.max(1, Math.min(batchSize, 20)));

  if (batchId) {
    pollQuery = pollQuery.eq('batch_id', batchId);
  }

  const { data: candidates, error: pollErr } = await pollQuery;

  if (pollErr) {
    if (isQueueTableMissingError(pollErr)) {
      return {
        tableMissing: true,
        processed: 0,
        dispatched: 0,
        failed: 0,
        retried: 0,
        remaining: 0,
        errors: {},
      };
    }
    throw new Error(`Failed to poll sms_dispatch_queue: ${pollErr.message}`);
  }

  let processed = 0;
  let dispatched = 0;
  let failed = 0;
  let retried = 0;
  const errors: Record<string, string> = {};

  for (const job of (candidates || []) as SmsQueueItem[]) {
    // Atomic claim: only claim if still pending
    const { data: claimed, error: claimErr } = await db
      .from('sms_dispatch_queue')
      .update({
        status: 'processing',
        updated_at: new Date().toISOString(),
      })
      .eq('id', job.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (claimErr || !claimed) {
      // Another worker picked this job up concurrently
      continue;
    }

    processed++;

    // Ensure scheduled_for is not in the distant past for HttpSMS
    const scheduledTimeMs = new Date(job.scheduled_for).getTime();
    const effectiveSendAt =
      !Number.isNaN(scheduledTimeMs) && scheduledTimeMs > Date.now() + 2000
        ? new Date(scheduledTimeMs)
        : undefined;

    const result = await smsProvider.sendSMS({
      to: job.phone_number,
      name: job.recipient_name,
      body: job.message_body,
      sendAt: effectiveSendAt,
    });

    const nowIso = new Date().toISOString();

    if (result.status !== 'failed' && !result.error) {
      dispatched++;

      await db
        .from('sms_dispatch_queue')
        .update({
          status: 'dispatched',
          attempts: (job.attempts || 0) + 1,
          provider_message_id: result.messageId || null,
          dispatched_at: nowIso,
          last_error: null,
          updated_at: nowIso,
        })
        .eq('id', job.id);

      // Write permanent audit trail record to member_communications
      if (job.member_id) {
        await db.from('member_communications').insert({
          member_id: job.member_id,
          type: 'sms',
          subject: job.batch_label || 'SMS Notification',
          content_preview: job.message_body.trim().substring(0, 255),
          status: 'sent',
          provider_message_id: result.messageId || null,
          template_id: job.template_id || 'general',
        });
      }
    } else {
      const nextAttempts = (job.attempts || 0) + 1;
      const errMsg = result.error || 'Unknown SMS gateway error';
      errors[job.id] = errMsg;

      const maxAttempts = job.max_attempts || 3;
      const isPermanentConfigError =
        errMsg.toLowerCase().includes('not configured') ||
        errMsg.toLowerCase().includes('invalid or missing recipient') ||
        errMsg.toLowerCase().includes('cannot be empty');

      if (!isPermanentConfigError && nextAttempts < maxAttempts) {
        retried++;
        const backoffMs = nextAttempts * 2 * 60 * 1000;
        await db
          .from('sms_dispatch_queue')
          .update({
            status: 'pending',
            attempts: nextAttempts,
            scheduled_for: new Date(Date.now() + backoffMs).toISOString(),
            last_error: errMsg,
            updated_at: nowIso,
          })
          .eq('id', job.id);
      } else {
        failed++;
        await db
          .from('sms_dispatch_queue')
          .update({
            status: 'failed',
            attempts: nextAttempts,
            last_error: errMsg,
            updated_at: nowIso,
          })
          .eq('id', job.id);

        if (job.member_id) {
          await db.from('member_communications').insert({
            member_id: job.member_id,
            type: 'sms',
            subject: job.batch_label || 'SMS Notification',
            content_preview: job.message_body.trim().substring(0, 255),
            status: 'failed',
            provider_message_id: result.messageId || null,
            template_id: job.template_id || 'general',
          });
        }
      }
    }
  }

  // Count remaining pending jobs (scoped to batchId if provided)
  let remQuery = db
    .from('sms_dispatch_queue')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  if (batchId) {
    remQuery = remQuery.eq('batch_id', batchId);
  }
  const { count: remCount } = await remQuery;

  return {
    tableMissing: false,
    processed,
    dispatched,
    failed,
    retried,
    remaining: remCount || 0,
    errors,
  };
}

/**
 * Loads live dashboard overview, recent batches, and filtered queue items.
 */
export async function getSmsQueueOverview({
  limit = 100,
  statusFilter,
  batchId,
}: {
  limit?: number;
  statusFilter?: SmsQueueStatus | 'all';
  batchId?: string;
} = {}): Promise<SmsQueueOverview> {
  const db = await getDbClient();

  const emptyOverview: SmsQueueOverview = {
    tableReady: false,
    counts: {
      pending: 0,
      processing: 0,
      dispatched: 0,
      failed: 0,
      cancelled: 0,
      total: 0,
      pendingSegments: 0,
      dispatchedSegments: 0,
    },
    batches: [],
    items: [],
  };

  let itemsQuery = db
    .from('sms_dispatch_queue')
    .select('id, batch_id, batch_label, member_id, recipient_name, phone_number, message_body, template_id, encoding, segments_count, scheduled_for, status, attempts, max_attempts, last_error, provider_message_id, dispatched_at, created_at, updated_at')
    .order('scheduled_for', { ascending: false })
    .limit(limit);

  if (statusFilter && statusFilter !== 'all') {
    itemsQuery = itemsQuery.eq('status', statusFilter);
  }
  if (batchId) {
    itemsQuery = itemsQuery.eq('batch_id', batchId);
  }

  // Query rollup rows and filtered queue items in parallel
  const [{ data: statsRows, error: statsErr }, { data: itemsData }] = await Promise.all([
    db
      .from('sms_dispatch_queue')
      .select('id, batch_id, batch_label, status, segments_count, created_at')
      .order('created_at', { ascending: false })
      .limit(1000),
    itemsQuery,
  ]);

  if (statsErr) {
    if (isQueueTableMissingError(statsErr)) {
      return emptyOverview;
    }
    throw new Error(`Failed to load SMS queue overview: ${statsErr.message}`);
  }

  const counts = {
    pending: 0,
    processing: 0,
    dispatched: 0,
    failed: 0,
    cancelled: 0,
    total: 0,
    pendingSegments: 0,
    dispatchedSegments: 0,
  };

  const batchMap = new Map<
    string,
    {
      batchId: string;
      batchLabel: string;
      createdAt: string;
      total: number;
      pending: number;
      dispatched: number;
      failed: number;
      totalSegments: number;
    }
  >();

  for (const r of statsRows || []) {
    counts.total++;
    const segs = Number(r.segments_count || 1);
    if (r.status === 'pending') {
      counts.pending++;
      counts.pendingSegments += segs;
    } else if (r.status === 'processing') {
      counts.processing++;
      counts.pendingSegments += segs;
    } else if (r.status === 'dispatched') {
      counts.dispatched++;
      counts.dispatchedSegments += segs;
    } else if (r.status === 'failed') {
      counts.failed++;
    } else if (r.status === 'cancelled') {
      counts.cancelled++;
    }

    if (r.batch_id) {
      let b = batchMap.get(r.batch_id);
      if (!b) {
        b = {
          batchId: r.batch_id,
          batchLabel: r.batch_label || 'SMS Broadcast',
          createdAt: r.created_at,
          total: 0,
          pending: 0,
          dispatched: 0,
          failed: 0,
          totalSegments: 0,
        };
        batchMap.set(r.batch_id, b);
      }
      b.total++;
      b.totalSegments += segs;
      if (r.status === 'pending' || r.status === 'processing') b.pending++;
      if (r.status === 'dispatched') b.dispatched++;
      if (r.status === 'failed') b.failed++;
    }
  }

  return {
    tableReady: true,
    counts,
    batches: Array.from(batchMap.values()).slice(0, 15),
    items: (itemsData || []) as SmsQueueItem[],
  };
}

/**
 * Re-queues failed SMS jobs (either all or for a specific batch) with fresh staggered schedules.
 */
export async function retryFailedSmsJobs(batchId?: string): Promise<{ retriedCount: number }> {
  const db = await getDbClient();

  let fetchQuery = db
    .from('sms_dispatch_queue')
    .select('id')
    .eq('status', 'failed')
    .limit(200);

  if (batchId) {
    fetchQuery = fetchQuery.eq('batch_id', batchId);
  }

  const { data: failedRows } = await fetchQuery;
  if (!failedRows || failedRows.length === 0) {
    return { retriedCount: 0 };
  }

  const now = Date.now();
  await Promise.all(
    failedRows.map((row: any, idx: number) =>
      db
        .from('sms_dispatch_queue')
        .update({
          status: 'pending',
          attempts: 0,
          last_error: null,
          scheduled_for: new Date(now + idx * 30000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id)
    )
  );

  return { retriedCount: failedRows.length };
}

/**
 * Cancels all remaining pending SMS jobs for a given batch.
 */
export async function cancelPendingSmsBatch(batchId: string): Promise<{ cancelledCount: number }> {
  const db = await getDbClient();

  const { data } = await db
    .from('sms_dispatch_queue')
    .update({
      status: 'cancelled',
      updated_at: new Date().toISOString(),
    })
    .eq('batch_id', batchId)
    .eq('status', 'pending')
    .select('id');

  return { cancelledCount: (data || []).length };
}

/**
 * Helper to fetch live safe eligible members (strictly excluding Deceased / Dismissed / Transfer-Out / System).
 */
export async function filterEligibleSmsMemberIds(memberIds: string[]): Promise<any[]> {
  const db = await getDbClient();
  const { data } = await db
    .from('members')
    .select('id, title, first_name, other_names, surname, full_name, phone, mobile, email, status, is_deceased')
    .in('id', memberIds);

  return (data || []).filter((m: any) => {
    if (isSystemMember(m)) return false;
    const s = String(m.status || '').trim().toLowerCase();
    return !m.is_deceased && !['deceased', 'dismissed', 'transfer-out', 'transferred', 'system'].includes(s);
  });
}
