export const dynamic = 'force-dynamic';

import React from 'react';
import RegistrarShell from '@/components/layout/RegistrarShell';
import { createClient } from '@/lib/supabase/server';
import { isLocalCommanderyLevel, isPositionConcluded } from '@/lib/utils/ksji-logic';
import RollOfWorthyPresidentsClient, { PresidentItem } from '@/components/presidents/RollOfWorthyPresidentsClient';

export default async function RollOfWorthyPresidentsPage() {
  const supabase = await createClient();

  // Dynamically query positions table for all Presidents of the Commandery
  const { data: dbPositions } = await supabase
    .from('positions')
    .select(`
      id,
      position_title,
      level,
      date_from,
      date_to,
      members!inner (
        id,
        title,
        first_name,
        surname,
        status,
        is_deceased
      )
    `)
    .in('position_title', ['President', 'Worthy President'])
    .order('date_from', { ascending: true });

  // Group contiguous/sequential terms for each president dynamically
  const presidentsList: PresidentItem[] = [];
  const rawList = (dbPositions || []).filter((p: any) => isLocalCommanderyLevel(p.level));
  const currentYear = new Date().getFullYear();

  let currentSeq = 1;

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    const m = item.members as any;
    if (!m) continue;

    const fromYear = item.date_from ? item.date_from.substring(0, 4) : '';
    let lastDateTo = item.date_to || null;
    let toYear = item.date_to ? item.date_to.substring(0, 4) : '';
    let endYearNum = toYear ? parseInt(toYear, 10) : currentYear;

    // Check if next consecutive position is for the same member to combine terms (e.g. 2020-2021 & 2022-2023 -> 2020-2023)
    while (i + 1 < rawList.length && (rawList[i + 1].members as any)?.id === m.id) {
      i++;
      lastDateTo = rawList[i].date_to || null;
      const nextTo = rawList[i].date_to ? rawList[i].date_to.substring(0, 4) : '';
      if (nextTo) {
        toYear = nextTo;
        endYearNum = parseInt(nextTo, 10);
      } else {
        toYear = '';
      }
    }

    const startYearNum = fromYear ? parseInt(fromYear, 10) : 1996;
    const isIncumbent = !lastDateTo || !isPositionConcluded({ date_to: lastDateTo });

    let tenure = '';
    let duration = '';

    if (isIncumbent) {
      tenure = `${fromYear || currentYear}–Present`;
      duration = 'Incumbent';
    } else {
      tenure = `${fromYear}–${toYear}`;
      const diff = Math.max(1, endYearNum - startYearNum + 1);
      duration = `${diff} year${diff > 1 ? 's' : ''}`;
    }

    const isDeceased = m.is_deceased || String(m.status).toLowerCase() === 'deceased';

    const isTransferred = String(m.status).toLowerCase() === 'transfer-out';

    // Format title prefix according to app convention
    let formattedTitle = m.title || 'Bro.';
    if (formattedTitle === 'N Bro.' || formattedTitle === 'N Bro') {
      formattedTitle = 'N/B';
    }

    presidentsList.push({
      no: currentSeq++,
      memberId: m.id,
      title: formattedTitle,
      name: `${m.first_name || ''} ${m.surname || ''}`.trim(),
      tenure,
      duration,
      status: m.status || (isDeceased ? 'Deceased' : isTransferred ? 'Transfer-Out' : 'Active'),
      isDeceased,
      isIncumbent,
      isTransferred,
    });
  }

  return (
    <RegistrarShell 
      title="Roll of Worthy Presidents" 
      subtitle="St. Margaret-Mary Commandery No. 500 — Official Historical Succession of Worthy Presidents"
    >
      <div style={{ marginBottom: 16 }}>
        <a
          href="/registrar/governance?tab=trustees"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            fontWeight: 700,
            color: '#1E3A8A',
            textDecoration: 'none',
            background: '#EFF6FF',
            border: '1px solid #BFDBFE',
            padding: '6px 12px',
            borderRadius: 8,
          }}
        >
          🏛️ View in Constitutional Board of Trustees & Governance Hub →
        </a>
      </div>
      <RollOfWorthyPresidentsClient 
        presidentsList={presidentsList}
        isRegistrar={true}
      />
    </RegistrarShell>
  );
}
