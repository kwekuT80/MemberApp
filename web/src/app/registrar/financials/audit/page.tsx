export const dynamic = 'force-dynamic';

import React from 'react';
import RegistrarShell from '@/components/layout/RegistrarShell';
import { requireFinancialRegistrar } from '@/lib/auth/requireFinancialRegistrar';
import { getCarryoverSanityReport } from '@/services/financialService';
import CarryoverSanityCard from '@/components/financials/CarryoverSanityCard';
import AuditLogClient from './AuditLogClient';

export default async function AuditLogPage() {
  await requireFinancialRegistrar();
  const sanityRes = await getCarryoverSanityReport();

  return (
    <RegistrarShell title="Financial Audit Trail" subtitle="Track all payment and rate changes">
      <div className="max-w-6xl mx-auto">
        <CarryoverSanityCard initialReport={sanityRes?.report || null} />
      </div>
      <AuditLogClient />
    </RegistrarShell>
  );
}
