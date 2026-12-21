/**
 * Vercel Cron Entry Point for Annual Bill Generation (C2)
 *
 * Triggered by Vercel cron schedule (January 1st),
 * verifies CRON_SECRET, and runs the canonical annual assessment
 * carryover & age-discount generator in Next.js without depending
 * on an external edge function timeout.
 */

import { NextResponse } from 'next/server';
import { runAutomatedBillGenerationCron } from '@/services/financialService';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('Authorization');
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const targetYear = new Date().getFullYear();
    const result = await runAutomatedBillGenerationCron(targetYear);
    return NextResponse.json(result, { status: result.success ? 200 : 500 });
  } catch (error: any) {
    console.error('Bill generation cron job failed:', error);
    return NextResponse.json(
      { success: false, error: error?.message || String(error) },
      { status: 500 }
    );
  }
}
