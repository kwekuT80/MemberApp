export const dynamic = 'force-dynamic';

import React from 'react';
import RegistrarShell from '@/components/layout/RegistrarShell';
import { requireRegistrar } from '@/lib/auth/requireRegistrar';
import { getMeetings } from '@/services/attendanceService';
import { searchMembers } from '@/services/memberService';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { isVoluntaryDuesPayment } from '@/lib/utils/carryoverSanity';
import RegistrarMeetingsClient from './RegistrarMeetingsClient';

export default async function RegistrarMeetingsPage() {
  const { profile } = await requireRegistrar();

  if (!profile || !profile.commandery_id) {
    return (
      <RegistrarShell title="Meeting & Attendance" subtitle="Manage Commandery meetings, check-ins, and absence excuses.">
        <div className="card" style={{ padding: 32, textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🛡️</div>
          <h3 style={{ margin: '0 0 8px', color: 'var(--navy)' }}>Commandery Unassigned</h3>
          <p style={{ margin: 0, color: '#64748b', fontSize: 14 }}>
            Your registrar profile does not have an assigned Commandery yet. Please assign a Commandery to start managing meetings.
          </p>
        </div>
      </RegistrarShell>
    );
  }

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;
  const isFirstHalf = currentMonth < 9;

  // 1. Fetch meetings, active roll, positions, and current-year dues standing in parallel
  const supabase = await createClient();
  const admin = await createAdminClient();

  const [meetings, allMembers, positionsRes, assessmentsRes, paymentsRes] = await Promise.all([
    getMeetings(profile.commandery_id),
    searchMembers(''),
    supabase
      .from('positions')
      .select('id, member_id, position_title, level, date_from, date_to')
      .eq('level', 'Local')
      .order('date_from', { ascending: false }),
    admin
      .from('financial_assessments')
      .select('member_id, arrears_brought_forward, annual_assessment')
      .eq('year', currentYear),
    admin
      .from('financial_payments')
      .select('member_id, amount, month')
      .eq('assessment_year', currentYear),
  ]);

  const commanderyMembers = allMembers.filter(
    (m) =>
      m.commandery_id === profile.commandery_id &&
      !['Dismissed', 'Transfer-Out', 'Deceased'].includes(m.status || '')
  );

  // Filter positions for members belonging to this Commandery
  const memberIdSet = new Set(commanderyMembers.map((m) => m.id));
  const commanderyPositions = (positionsRes.data || []).filter((p) => memberIdSet.has(p.member_id));

  // Evaluate financial good standing per member using canonical KSJI graduated benchmark
  const assByMember = new Map<string, { arrears: number; annual: number }>();
  (assessmentsRes.data || []).forEach((a: any) => {
    assByMember.set(a.member_id, {
      arrears: Number(a.arrears_brought_forward || 0),
      annual: Number(a.annual_assessment || 0),
    });
  });

  const paidByMember = new Map<string, number>();
  (paymentsRes.data || []).forEach((p: any) => {
    if (isVoluntaryDuesPayment(p)) return;
    paidByMember.set(p.member_id, (paidByMember.get(p.member_id) || 0) + Number(p.amount || 0));
  });

  const goodStandingByMember: Record<string, boolean> = {};
  commanderyMembers.forEach((m: any) => {
    const statusLower = String(m.status || 'Active').trim().toLowerCase();
    if (statusLower === 'suspended' || m.is_deceased === true) {
      goodStandingByMember[m.id] = false;
      return;
    }
    const ass = assByMember.get(m.id);
    if (!ass) {
      // Unassessed / exempt new initiates default to good standing unless suspended
      goodStandingByMember[m.id] = true;
      return;
    }
    const totalAssessed = ass.arrears + ass.annual;
    if (totalAssessed <= 0) {
      goodStandingByMember[m.id] = true;
      return;
    }
    const threshold = isFirstHalf ? ass.arrears + ass.annual * 0.5 : totalAssessed;
    const paid = paidByMember.get(m.id) || 0;
    goodStandingByMember[m.id] = paid + 0.01 >= threshold;
  });

  return (
    <RegistrarShell title="Meeting & Attendance" subtitle="Schedule geofenced meetings, review excuses, and trigger manual check-in overrides.">
      <RegistrarMeetingsClient
        profile={profile}
        initialMeetings={meetings}
        members={commanderyMembers}
        positions={commanderyPositions}
        goodStandingByMember={goodStandingByMember}
      />
    </RegistrarShell>
  );
}
