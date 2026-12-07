export const dynamic = 'force-dynamic';

import React, { Suspense } from 'react';
import RegistrarShell from '@/components/layout/RegistrarShell';
import { requireRegistrar } from '@/lib/auth/requireRegistrar';
import { getMilestonesAndEligibilityData } from '@/services/milestonesService';
import MilestonesClient from './MilestonesClient';

export default async function MilestonesGovernancePage() {
  await requireRegistrar();
  const data = await getMilestonesAndEligibilityData({ upcomingWindowDays: 365 });

  return (
    <RegistrarShell
      title="Fraternal Jubilees & Exemplification Readiness"
      subtitle="Track milestone anniversaries, identify brothers due for degree advancement, and notify brothers or the Board of Trustees"
    >
      <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}>Loading milestone &amp; degree records...</div>}>
        <MilestonesClient data={data} />
      </Suspense>
    </RegistrarShell>
  );
}
