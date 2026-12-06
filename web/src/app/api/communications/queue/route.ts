import { NextRequest, NextResponse } from 'next/server';
import { getCurrentProfile } from '@/lib/auth/getCurrentProfile';
import {
  getSmsQueueOverview,
  retryFailedSmsJobs,
  cancelPendingSmsBatch,
  SmsQueueStatus,
} from '@/services/smsQueueService';

export const dynamic = 'force-dynamic';

const ALLOWED_ROLES = ['registrar', 'financial_registrar', 'super_admin'];

export async function GET(req: NextRequest) {
  try {
    const auth = await getCurrentProfile();
    if (!auth.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!ALLOWED_ROLES.includes(auth.profile?.role || '')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const statusParam = searchParams.get('status') as SmsQueueStatus | 'all' | null;
    const batchId = searchParams.get('batchId') || undefined;
    const limit = Math.min(200, Math.max(10, Number(searchParams.get('limit') || 100)));

    const overview = await getSmsQueueOverview({
      limit,
      statusFilter: statusParam || 'all',
      batchId,
    });

    return NextResponse.json({ success: true, ...overview });
  } catch (error: any) {
    console.error('[SMS Queue GET error]:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to load SMS dispatch queue' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await getCurrentProfile();
    if (!auth.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!ALLOWED_ROLES.includes(auth.profile?.role || '')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action;

    if (action === 'retry_failed') {
      const res = await retryFailedSmsJobs(body.batchId);
      return NextResponse.json({ success: true, ...res });
    }

    if (action === 'cancel_batch') {
      if (!body.batchId) {
        return NextResponse.json({ error: 'batchId is required' }, { status: 400 });
      }
      const res = await cancelPendingSmsBatch(body.batchId);
      return NextResponse.json({ success: true, ...res });
    }

    return NextResponse.json({ error: 'Invalid queue action' }, { status: 400 });
  } catch (error: any) {
    console.error('[SMS Queue POST error]:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update SMS queue' },
      { status: 500 }
    );
  }
}
