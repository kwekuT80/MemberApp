import Link from 'next/link';
import RegistrarShell from '@/components/layout/RegistrarShell';
import DegreesEditor from '@/components/member-sections/DegreesEditor';
import EmptyState from '@/components/shared/EmptyState';
import { requireRegistrar } from '@/lib/auth/requireRegistrar';
import { getMemberById } from '@/services/memberService';
import { getDegreesByMemberId, getSameDateCompanionsForMember } from '@/services/degreesService';
import { getDegreeTypeNames } from '@/services/lookupService';
import SameDateExemplificationPanel from '@/components/member-sections/SameDateExemplificationPanel';

export default async function RegistrarMemberExemplificationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireRegistrar();
  const { id } = await params;
  const member = await getMemberById(id);

  if (!member?.id) {
    return (
      <RegistrarShell title='Exemplification' subtitle='Member not found.'>
        <EmptyState message='This member record could not be loaded.' />
      </RegistrarShell>
    );
  }

  const [degrees, degreeTypes, sameDateCohorts] = await Promise.all([
    getDegreesByMemberId(member.id),
    getDegreeTypeNames(),
    getSameDateCompanionsForMember(member.id),
  ]);

  return (
    <RegistrarShell
      title='Exemplification'
      subtitle='Manage Knighthood exemplification and degree records for the selected brother.'
    >
      <div style={{ display: 'grid', gap: 18 }}>
        <Link
          href={`/registrar/members/${id}`}
          style={{ textDecoration: 'none', color: '#10233f', fontWeight: 700 }}
        >
          ← Back to Member Profile
        </Link>
        <DegreesEditor memberId={member.id} initialDegrees={degrees} degreeTypes={degreeTypes} member={member} />
        <SameDateExemplificationPanel cohorts={sameDateCohorts} isRegistrar={true} />
      </div>
    </RegistrarShell>
  );
}
