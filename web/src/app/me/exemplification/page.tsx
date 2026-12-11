import Link from 'next/link';
import MemberShell from '@/components/layout/MemberShell';
import DegreesEditor from '@/components/member-sections/DegreesEditor';
import EmptyState from '@/components/shared/EmptyState';
import { requireUser } from '@/lib/auth/requireUser';
import { getMyMember } from '@/services/memberService';
import { getDegreesByMemberId, getSameDateCompanionsForMember } from '@/services/degreesService';
import { getDegreeTypeNames } from '@/services/lookupService';
import SameDateExemplificationPanel from '@/components/member-sections/SameDateExemplificationPanel';
import {
  computeExemplificationEligibility,
  computeJubileeTracker,
} from '@/lib/utils/fraternalMilestones';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';

export default async function MeExemplificationPage() {
  await requireUser();
  const member = await getMyMember();

  if (!member?.id) {
    return (
      <MemberShell title='Exemplification' subtitle='Create your main member record first.'>
        <EmptyState message='Please save your main member record before editing exemplification records.' />
      </MemberShell>
    );
  }

  const [degrees, degreeTypes, sameDateCohorts] = await Promise.all([
    getDegreesByMemberId(member.id),
    getDegreeTypeNames(),
    getSameDateCompanionsForMember(member.id),
  ]);

  const enrichedMember = { ...member, degrees };
  const eligibilities = computeExemplificationEligibility([enrichedMember]);
  const [upcomingJubilee] = computeJubileeTracker([enrichedMember], { upcomingWindowDays: 365 });

  return (
    <MemberShell
      title='Exemplification'
      subtitle='Solemn fraternal exemplifications in the Order (1st to 5th Degree).'
    >
      <div style={{ display: 'grid', gap: 18 }}>
        <Link href='/me' style={{ textDecoration: 'none', color: '#10233f', fontWeight: 700 }}>
          ← Back to Overview
        </Link>

        {/* Personal Exemplification Eligibility & Jubilee Banner */}
        {(eligibilities.length > 0 || upcomingJubilee) && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
            {eligibilities.map((eligibility) => (
              <div
                key={eligibility.targetDegree}
                style={{
                  background: eligibility.readinessStatus === 'ready' ? '#f0fdf4' : '#fffbeb',
                  border: `1.5px solid ${eligibility.readinessStatus === 'ready' ? '#86efac' : '#fcd34d'}`,
                  borderRadius: 12,
                  padding: '14px 18px',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 800, color: eligibility.readinessStatus === 'ready' ? '#15803d' : '#b45309', textTransform: 'uppercase' }}>
                  Next Advancement Readiness
                </div>
                <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a', marginTop: 4 }}>
                  ⚔️ {eligibility.targetLabel}
                </div>
                <div style={{ fontSize: 12.5, color: '#334155', marginTop: 4 }}>
                  {eligibility.readinessLabel} — {eligibility.reason}
                </div>
              </div>
            ))}

            {upcomingJubilee && (
              <div
                style={{
                  background: '#fffdf5',
                  border: '1.5px solid #d4af37',
                  borderRadius: 12,
                  padding: '14px 18px',
                }}
              >
                <div style={{ fontSize: 11, fontWeight: 800, color: '#b45309', textTransform: 'uppercase' }}>
                  Fraternal Jubilee Milestone
                </div>
                <div style={{ fontSize: 15, fontWeight: 900, color: '#0f172a', marginTop: 4 }}>
                  {upcomingJubilee.milestone.icon} {upcomingJubilee.milestone.title}
                </div>
                <div style={{ fontSize: 12.5, color: '#475569', marginTop: 4 }}>
                  Anniversary: <strong>{formatDisplayDate(upcomingJubilee.milestone.anniversaryDate)}</strong> ({upcomingJubilee.timingLabel})
                </div>
              </div>
            )}
          </div>
        )}

        <DegreesEditor memberId={member.id} initialDegrees={degrees} degreeTypes={degreeTypes} member={member} />
        <SameDateExemplificationPanel cohorts={sameDateCohorts} isRegistrar={false} />
      </div>
    </MemberShell>
  );
}
