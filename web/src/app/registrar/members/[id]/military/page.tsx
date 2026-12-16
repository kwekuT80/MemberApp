import Link from 'next/link';
import RegistrarShell from '@/components/layout/RegistrarShell';
import MilitaryEditor from '@/components/member-sections/MilitaryEditor';
import EmptyState from '@/components/shared/EmptyState';
import { requireRegistrar } from '@/lib/auth/requireRegistrar';
import { getMemberById } from '@/services/memberService';
import { getMilitaryByMemberId } from '@/services/militaryService';
import { getRankRecordsByMemberId } from '@/services/rankRecordsService';
export default async function RegistrarMemberMilitaryPage({ params }: { params: Promise<{ id: string }> }) { await requireRegistrar(); const { id } = await params; const member = await getMemberById(id); if (!member?.id) return <RegistrarShell title='Uniform & Ranks' subtitle='Member not found.'><EmptyState message='This member record could not be loaded.' /></RegistrarShell>; const [military, ranks] = await Promise.all([getMilitaryByMemberId(member.id), getRankRecordsByMemberId(member.id)]); return <RegistrarShell title='Military' subtitle='Manage KSJI uniform status, officer ranks, and commissions for the selected member.'><div style={{ display:'grid', gap:18 }}><div><Link href={`/registrar/members/${id}`} className='ksji-pill-link'>← Back to Member</Link></div><MilitaryEditor memberId={member.id} initialMilitary={military} initialRanks={ranks} /></div></RegistrarShell>; }
