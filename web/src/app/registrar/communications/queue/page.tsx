export const dynamic = 'force-dynamic';

import React from 'react';
import RegistrarShell from '@/components/layout/RegistrarShell';
import { requireRegistrar } from '@/lib/auth/requireRegistrar';
import { getSmsQueueOverview } from '@/services/smsQueueService';
import SmsQueueClient from './SmsQueueClient';

export default async function SmsQueuePage() {
  await requireRegistrar();
  const initialOverview = await getSmsQueueOverview({ limit: 100 });

  return (
    <RegistrarShell
      title="Async SMS Dispatch Queue"
      subtitle="Zero-timeout cellular gateway queue, retry engine, and carrier slot monitor"
    >
      <SmsQueueClient initialOverview={initialOverview} />
    </RegistrarShell>
  );
}
