import { NextResponse } from 'next/server';
import { processSmsDispatchQueue } from '@/services/smsQueueService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Scheduled Cron Worker: /api/cron/dispatch-sms
 * Secured by CRON_SECRET bearer token. Drains pending SMS queue batches
 * cleanly without hitting Vercel Hobbyist serverless timeouts.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('Authorization');

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized: Invalid cron authorization token' }, { status: 401 });
  }

  try {
    // Drain up to 24 jobs per cron trigger (3 safe chunks of 8)
    let totalProcessed = 0;
    let totalDispatched = 0;
    let totalFailed = 0;
    let totalRetried = 0;
    let remaining = 0;

    for (let round = 0; round < 3; round++) {
      const res = await processSmsDispatchQueue({ batchSize: 8 });
      if (res.tableMissing) {
        return NextResponse.json({
          success: false,
          tableMissing: true,
          message: 'sms_dispatch_queue table not initialized yet.',
        });
      }

      totalProcessed += res.processed;
      totalDispatched += res.dispatched;
      totalFailed += res.failed;
      totalRetried += res.retried;
      remaining = res.remaining;

      if (res.processed === 0 || res.remaining === 0) break;
    }

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      processed: totalProcessed,
      dispatched: totalDispatched,
      failed: totalFailed,
      retried: totalRetried,
      remaining,
    });
  } catch (error: any) {
    console.error('[Cron Dispatch SMS Error]:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Cron SMS dispatch error' },
      { status: 500 }
    );
  }
}
