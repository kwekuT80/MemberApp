import { NextRequest, NextResponse } from 'next/server';
import { getCurrentProfile } from '@/lib/auth/getCurrentProfile';
import { processSmsDispatchQueue } from '@/services/smsQueueService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLES = ['registrar', 'financial_registrar', 'super_admin'];

/**
 * POST /api/communications/queue/process
 * Processes a bounded chunk (up to 10 items per call) of pending SMS jobs
 * safely within Vercel Hobbyist serverless timeout limits.
 */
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
    const batchSize = Math.min(12, Math.max(1, Number(body.batchSize || 8)));
    const batchId = typeof body.batchId === 'string' && body.batchId ? body.batchId : undefined;

    const result = await processSmsDispatchQueue({ batchSize, batchId });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error('[SMS Queue Process Error]:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to process SMS dispatch queue' },
      { status: 500 }
    );
  }
}
