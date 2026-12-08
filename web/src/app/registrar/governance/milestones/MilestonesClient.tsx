'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  MilestonesDashboardData,
  dispatchMilestoneNotification,
} from '@/services/milestonesService';
import { backfillBlankDegreePlaces } from '@/services/degreesService';
import {
  DegreeCategoryKey,
  ExemplificationTarget,
  SameDateExemplificationGroup,
} from '@/lib/utils/fraternalMilestones';
import {
  formatDisplayDate,
  buildCanonicalTemplateVariables,
} from '@/lib/utils/ksji-logic';
import { resolveRecipientMessage } from '@/lib/utils/messageTemplates';
import SmsSegmentCalculator from '@/components/communications/SmsSegmentCalculator';
import ResolvedMessagePreview, {
  type PreviewRecipient,
} from '@/components/communications/ResolvedMessagePreview';

interface Props {
  data: MilestonesDashboardData;
}

type ActiveTab = 'exemplifications' | 'jubilees' | 'same_date';

export default function MilestonesClient({ data }: Props) {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  const initialTab: ActiveTab =
    tabParam === 'jubilees'
      ? 'jubilees'
      : tabParam === 'same_date'
      ? 'same_date'
      : 'exemplifications';

  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab);

  // Exemplification filters & selections
  const [targetFilter, setTargetFilter] = useState<'all' | ExemplificationTarget>('all');
  const [readinessFilter, setReadinessFilter] = useState<'all' | 'ready' | 'uniform_needed' | 'approaching'>('all');
  const [selectedCandidateKeys, setSelectedCandidateKeys] = useState<Set<string>>(new Set());

  // Jubilee filters & selections
  const [onlyMajorJubilees, setOnlyMajorJubilees] = useState<boolean>(false);
  const [selectedJubileeIds, setSelectedJubileeIds] = useState<Set<string>>(new Set());

  // Same-date group filters & local mutable mirror for backfill feedback
  const [sameDateGroups, setSameDateGroups] = useState<SameDateExemplificationGroup[]>(
    () => data.sameDateGroups || []
  );
  const [sameDateDegreeFilter, setSameDateDegreeFilter] = useState<'all' | DegreeCategoryKey>('all');
  const [onlyMultiBrotherGroups, setOnlyMultiBrotherGroups] = useState<boolean>(true);
  const [onlyGroupsMissingVenue, setOnlyGroupsMissingVenue] = useState<boolean>(false);
  const [sameDateSearch, setSameDateSearch] = useState<string>('');
  const [backfillingGroupKey, setBackfillingGroupKey] = useState<string | null>(null);

  // Action Composer Modal State
  const [modalMode, setModalMode] = useState<'prompt_brothers' | 'notify_bot' | 'congratulate_jubilees' | null>(null);
  const [channel, setChannel] = useState<'both' | 'sms' | 'email'>('both');
  const [subject, setSubject] = useState('');
  const [smsBody, setSmsBody] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [selectedBotIds, setSelectedBotIds] = useState<Set<string>>(
    () => new Set(data.botRecipients.map((b) => b.memberId))
  );
  const [sending, setSending] = useState(false);
  const [dispatchNotice, setDispatchNotice] = useState<{
    success: boolean;
    message: string;
    drainStatus?: string;
  } | null>(null);

  const filteredCandidates = useMemo(() => {
    return data.candidates.filter((c) => {
      if (targetFilter !== 'all' && c.targetDegree !== targetFilter) return false;
      if (readinessFilter !== 'all' && c.readinessStatus !== readinessFilter) return false;
      return true;
    });
  }, [data.candidates, targetFilter, readinessFilter]);

  const filteredJubilees = useMemo(() => {
    return data.jubilees.filter((j) => (!onlyMajorJubilees ? true : j.isMajorJubilee));
  }, [data.jubilees, onlyMajorJubilees]);

  const filteredSameDateGroups = useMemo(() => {
    const q = sameDateSearch.trim().toLowerCase();
    return sameDateGroups.filter((g) => {
      if (sameDateDegreeFilter !== 'all' && g.degreeCategory !== sameDateDegreeFilter) return false;
      if (onlyMultiBrotherGroups && g.companions.length < 2) return false;
      if (onlyGroupsMissingVenue && g.missingPlaceCount === 0) return false;
      if (q) {
        const hit =
          g.degreeDate.includes(q) ||
          g.degreeLabel.toLowerCase().includes(q) ||
          g.knownPlaces.some((p) => p.toLowerCase().includes(q)) ||
          g.companions.some((c) => c.fullName.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [sameDateGroups, sameDateDegreeFilter, onlyMultiBrotherGroups, onlyGroupsMissingVenue, sameDateSearch]);

  const handleBackfillGroupVenue = async (group: SameDateExemplificationGroup, venuePlace: string) => {
    const blankIds = group.companions
      .filter((c) => !c.degreePlace && c.degreeRecordId)
      .map((c) => c.degreeRecordId!);

    if (blankIds.length === 0) {
      alert('No editable blank degree rows found in this date group.');
      return;
    }

    const ok = window.confirm(
      `Apply "${venuePlace}" to ${blankIds.length} brother(s) in "${group.degreeLabel} (${formatDisplayDate(group.degreeDate)})" who currently have no venue recorded?\n\nNote: Existing recorded venues will NOT be overwritten. Only confirm if you have verified these brothers attended that ceremony.`
    );
    if (!ok) return;

    setBackfillingGroupKey(group.groupKey);
    try {
      const res = await backfillBlankDegreePlaces({
        degreeRecordIds: blankIds,
        venuePlace,
      });
      if (!res.success) {
        alert(res.error || 'Could not update blank venues.');
        return;
      }

      setSameDateGroups((prev) =>
        prev.map((g) => {
          if (g.groupKey !== group.groupKey) return g;
          const updatedCompanions = g.companions.map((c) =>
            !c.degreePlace && c.degreeRecordId ? { ...c, degreePlace: venuePlace } : c
          );
          const knownPlaces = Array.from(
            new Set(updatedCompanions.map((c) => c.degreePlace).filter(Boolean) as string[])
          );
          const missingPlaceCount = updatedCompanions.filter((c) => !c.degreePlace).length;
          return {
            ...g,
            companions: updatedCompanions,
            knownPlaces,
            missingPlaceCount,
          };
        })
      );
      alert(`Updated ${res.updatedCount} blank degree record(s) with "${venuePlace}".`);
    } finally {
      setBackfillingGroupKey(null);
    }
  };

  const selectedCandidatesList = useMemo(() => {
    return data.candidates.filter((c) =>
      selectedCandidateKeys.has(`${c.memberId}:${c.targetDegree}`)
    );
  }, [data.candidates, selectedCandidateKeys]);

  const selectedJubileesList = useMemo(() => {
    return data.jubilees.filter((j) => selectedJubileeIds.has(j.memberId));
  }, [data.jubilees, selectedJubileeIds]);

  const toggleCandidate = (memberId: string, target: ExemplificationTarget) => {
    const key = `${memberId}:${target}`;
    setSelectedCandidateKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectAllFilteredCandidates = () => {
    setSelectedCandidateKeys(
      new Set(filteredCandidates.map((c) => `${c.memberId}:${c.targetDegree}`))
    );
  };

  const selectReadyCandidates = () => {
    setSelectedCandidateKeys(
      new Set(
        filteredCandidates
          .filter((c) => c.readinessStatus === 'ready')
          .map((c) => `${c.memberId}:${c.targetDegree}`)
      )
    );
  };

  const toggleJubileeMember = (memberId: string) => {
    setSelectedJubileeIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const toggleBotMember = (memberId: string) => {
    setSelectedBotIds((prev) => {
      const next = new Set(prev);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  // Open Action Modal Helpers
  const openPromptBrothersModal = (preselectSingle?: typeof filteredCandidates[0]) => {
    const list = preselectSingle ? [preselectSingle] : selectedCandidatesList;
    if (list.length === 0) {
      alert('Please select at least one brother to prompt.');
      return;
    }
    if (preselectSingle) {
      setSelectedCandidateKeys(
        new Set([`${preselectSingle.memberId}:${preselectSingle.targetDegree}`])
      );
    }

    const targets = Array.from(new Set(list.map((c) => c.targetLabel)));
    const targetPhrase = targets.length === 1 ? targets[0] : 'your next KSJI Degree Advancement';

    setSubject(`KSJI #500: Eligibility Notice for ${targetPhrase}`);
    setSmsBody(
      `KSJI #500: Dear {memberName}, Commandery records indicate you are eligible for advancement to ${targetPhrase}. Please liaise with the Secretary & Financial Secretary to confirm standing/uniform readiness.`
    );
    setEmailBody(
      `Dear {memberName},\n\nFraternal greetings in Christ.\n\nA review of St. Margaret-Mary Commandery #500 records shows that you have reached the tenure requirement for advancement to ${targetPhrase}.\n\nPlease contact the Recording Secretary and Financial Secretary to confirm your good standing, uniform readiness (if advancing to the 4th Degree Chevalier Chapter), and registration for the next scheduled exemplification.\n\nFor God and Country,\nKSJI Commandery #500 Secretariat`
    );
    setDispatchNotice(null);
    setModalMode('prompt_brothers');
  };

  const openNotifyBotModal = (source: 'exemplifications' | 'jubilees') => {
    if (source === 'exemplifications') {
      const list = selectedCandidatesList.length > 0 ? selectedCandidatesList : filteredCandidates.slice(0, 15);
      const count23 = list.filter((c) => c.targetDegree === '2nd_3rd').length;
      const count4 = list.filter((c) => c.targetDegree === '4th_chevalier').length;
      const count5 = list.filter((c) => c.targetDegree === '5th_noble').length;

      const summaryParts: string[] = [];
      if (count23 > 0) summaryParts.push(`${count23} for 2nd/3rd Deg`);
      if (count4 > 0) summaryParts.push(`${count4} for 4th Deg Chevalier`);
      if (count5 > 0) summaryParts.push(`${count5} for 5th Deg Noble`);

      const candidateLines = list
        .slice(0, 20)
        .map((c, idx) => `${idx + 1}. ${c.fullName} — ${c.currentDegreeLabel} -> ${c.targetLabel} (${c.readinessLabel.replace(/[^\w\s-()/&]/g, '').trim()})`)
        .join('\n');

      setSubject(`BOT Advisory: Brothers Eligible for Degree Exemplification (${list.length})`);
      setSmsBody(
        `KSJI #500 BOT Notice: Dear {memberName}, ${list.length} brothers are due for exemplification (${summaryParts.join(', ')}). Check email or Registrar Portal for full BOT vetting list.`
      );
      setEmailBody(
        `Dear {memberName},\n\nAs a member of the Board of Trustees of St. Margaret-Mary Commandery #500, kindly find below the list of brothers currently due or approaching eligibility for Degree Exemplification & BOT recommendation:\n\n${candidateLines}${list.length > 20 ? `\n...and ${list.length - 20} additional brothers in the Registry Hub.` : ''}\n\nPlease review at the next Board of Trustees session for endorsement and encouragement.\n\nFraternally,\nKSJI Commandery #500 Secretariat`
      );
    } else {
      const list = selectedJubileesList.length > 0 ? selectedJubileesList : filteredJubilees.slice(0, 15);
      const jubileeLines = list
        .slice(0, 20)
        .map(
          (j, idx) =>
            `${idx + 1}. ${j.fullName} — ${j.milestone.title} (${formatDisplayDate(j.milestone.anniversaryDate)}, ${j.timingLabel})`
        )
        .join('\n');

      setSubject(`BOT Advisory: Upcoming Fraternal Jubilees (${list.length} Celebrants)`);
      setSmsBody(
        `KSJI #500 BOT Notice: Dear {memberName}, ${list.length} brothers are celebrating KSJI Fraternal Jubilees (${list.filter((j) => j.isMajorJubilee).length} major 25/40/50-yr). See email for honors planning.`
      );
      setEmailBody(
        `Dear {memberName},\n\nKindly note the following brothers reaching Fraternal Service Jubilees for Board of Trustees recognition, citations, medals, or scrolls:\n\n${jubileeLines}\n\nFraternally,\nKSJI Commandery #500 Secretariat`
      );
    }

    setDispatchNotice(null);
    setModalMode('notify_bot');
  };

  const openCongratulateJubileeModal = (singleItem?: typeof filteredJubilees[0]) => {
    const list = singleItem ? [singleItem] : selectedJubileesList;
    if (list.length === 0) {
      alert('Please select at least one celebrating brother.');
      return;
    }
    if (singleItem) {
      setSelectedJubileeIds(new Set([singleItem.memberId]));
    }
    const milestoneDesc =
      list.length === 1 ? list[0].milestone.title : 'Fraternal Service Jubilee';

    setSubject(`Congratulations on Your KSJI ${milestoneDesc}!`);
    setSmsBody(
      `KSJI #500 Congratulations: Dear {memberName}, St. Margaret-Mary Commandery #500 warmly celebrates your ${milestoneDesc} of faithful service in the Order! For God and Country.`
    );
    setEmailBody(
      `Dear {memberName},\n\nOn behalf of the Worthy President, Board of Trustees, and entire brotherhood of St. Margaret-Mary Commandery #500, we extend heartfelt congratulations on reaching your ${milestoneDesc} in the Knights of St. John International!\n\nThank you for your steadfast faith, fraternity, and service to God and Country.\n\nFraternally Yours,\nKSJI Commandery #500 Secretariat`
    );
    setDispatchNotice(null);
    setModalMode('congratulate_jubilees');
  };

  const handleConfirmSend = async (e: React.FormEvent) => {
    e.preventDefault();
    let targetIds: string[] = [];
    let batchLabel = 'Milestones Notification';

    if (modalMode === 'prompt_brothers') {
      targetIds = Array.from(new Set(selectedCandidatesList.map((c) => c.memberId)));
      batchLabel = 'Exemplification Eligibility Prompt';
    } else if (modalMode === 'congratulate_jubilees') {
      targetIds = Array.from(selectedJubileeIds);
      batchLabel = 'Fraternal Jubilee Congratulations';
    } else if (modalMode === 'notify_bot') {
      targetIds = Array.from(selectedBotIds);
      batchLabel = 'Board of Trustees Advisory';
    }

    if (targetIds.length === 0) {
      alert('No recipients selected.');
      return;
    }

    // Guard against unresolved placeholders before dispatch
    const sampleRecipient = modalPreviewRecipients[0];
    if (sampleRecipient) {
      const checkRes = resolveRecipientMessage({
        variables: sampleRecipient.variables,
        customSubject: subject,
        customSmsBody: smsBody,
        customEmailText: emailBody,
        customEmailHtml: milestoneEmailHtmlEnvelope,
      });
      const unresolved: string[] = [
        ...(channel === 'sms' || channel === 'both' ? checkRes.unresolvedSmsTokens : []),
        ...(channel === 'email' || channel === 'both' ? checkRes.unresolvedEmailTokens : []),
      ];
      if (unresolved.length > 0) {
        alert(
          `Cannot send: unresolved placeholder(s) detected (${Array.from(new Set(unresolved)).join(', ')}). Please fix them or inspect the True Resolved Message Preview below.`
        );
        return;
      }
    }

    setSending(true);
    setDispatchNotice(null);
    try {
      const res = await dispatchMilestoneNotification({
        memberIds: targetIds,
        channel,
        subject,
        smsBody,
        emailBody,
        batchLabel,
      });

      let drainText = '';
      if (!res.queueTableMissing && res.batchId && (res.remaining || 0) > 0) {
        let rem = res.remaining || 0;
        let round = 0;
        while (rem > 0 && round < 20) {
          round++;
          const proc = await fetch('/api/communications/queue/process', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ batchId: res.batchId, batchSize: 8 }),
          });
          const pJson = await proc.json();
          if (!pJson.success) break;
          rem = pJson.remaining || 0;
          if ((pJson.processed || 0) === 0) break;
        }
        drainText = rem === 0 ? 'All queued SMS pushed to cellular gateway.' : `${rem} remaining in queue.`;
      }

      setDispatchNotice({
        success: res.success,
        message: res.message,
        drainStatus: drainText || undefined,
      });
    } catch (err: any) {
      setDispatchNotice({
        success: false,
        message: err?.message || 'Failed to dispatch notifications.',
      });
    } finally {
      setSending(false);
    }
  };

  const activeModalRecipientCount =
    modalMode === 'prompt_brothers'
      ? new Set(selectedCandidatesList.map((c) => c.memberId)).size
      : modalMode === 'congratulate_jubilees'
      ? selectedJubileeIds.size
      : selectedBotIds.size;

  const modalPreviewRecipients = useMemo<PreviewRecipient[]>(() => {
    const toSalutationVars = (item: {
      fullName: string;
      displayTitle?: string;
      degreeLabel?: string;
    }) => {
      const strippedName = item.fullName
        .replace(/^(Bro\.|Brother|Noble Brother|Sir Kt\.|Rev\. Fr\.|Rev\.|Capt\.|Col\.|Maj\.|Lt\.)\s+/i, '')
        .trim();
      const titleHint =
        item.displayTitle ||
        (item.fullName.toLowerCase().startsWith('noble') ? 'Noble Brother' : 'Bro.');
      return buildCanonicalTemplateVariables(
        {
          title: titleHint,
          first_name: strippedName,
          full_name: item.fullName,
          highestDegree: item.degreeLabel,
        },
        {
          // Use canonical display salutation cleanly
          memberName: item.fullName.toLowerCase().startsWith('noble')
            ? `Noble Brother ${strippedName}`
            : /^(rev|capt|col|maj|lt|sir kt)/i.test(titleHint)
            ? `${titleHint} ${strippedName}`
            : `Brother ${strippedName}`,
        }
      );
    };

    if (modalMode === 'prompt_brothers') {
      const seen = new Set<string>();
      const out: PreviewRecipient[] = [];
      for (const c of selectedCandidatesList) {
        if (seen.has(c.memberId)) continue;
        seen.add(c.memberId);
        out.push({
          id: c.memberId,
          fullName: c.fullName,
          phone: c.phone || null,
          email: c.email || null,
          variables: toSalutationVars({
            fullName: c.fullName,
            displayTitle: c.displayTitle,
            degreeLabel: c.currentDegreeLabel,
          }),
        });
      }
      return out;
    }

    if (modalMode === 'congratulate_jubilees') {
      return selectedJubileesList.map((j) => ({
        id: j.memberId,
        fullName: j.fullName,
        phone: j.phone || null,
        email: j.email || null,
        variables: toSalutationVars({
          fullName: j.fullName,
          displayTitle: j.displayTitle,
          degreeLabel: j.currentDegree,
        }),
      }));
    }

    if (modalMode === 'notify_bot') {
      return data.botRecipients
        .filter((b) => selectedBotIds.has(b.memberId))
        .map((b) => ({
          id: b.memberId,
          fullName: b.fullName,
          phone: b.phone || null,
          email: b.email || null,
          variables: toSalutationVars({ fullName: b.fullName }),
        }));
    }

    return [];
  }, [modalMode, selectedCandidatesList, selectedJubileesList, data.botRecipients, selectedBotIds]);

  const milestoneEmailHtmlEnvelope = useMemo(
    () => `<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b; max-width: 620px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 10px;">
        <h2 style="color: #0A1628; border-bottom: 2px solid #C9A84C; padding-bottom: 8px; margin-top: 0;">${subject}</h2>
        <div style="white-space: pre-line;">${emailBody}</div>
        <hr style="margin: 24px 0; border: none; border-top: 1px solid #e2e8f0;" />
        <p style="font-size: 11.5px; color: #64748b;">Issued by KSJI St. Margaret-Mary Commandery #500 Secretariat</p>
      </div>`,
    [subject, emailBody]
  );

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      {/* Top Navigation & Tabs */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <Link href="/registrar" style={{ fontSize: 13, color: '#C9A84C', fontWeight: 700, textDecoration: 'none' }}>
            ← Registrar Dashboard
          </Link>
          <span style={{ color: '#cbd5e1' }}>•</span>
          <Link href="/registrar/governance" style={{ fontSize: 13, color: '#2563eb', fontWeight: 700, textDecoration: 'none' }}>
            🏛️ Governance &amp; Temples Hub
          </Link>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => setActiveTab('exemplifications')}
            style={{
              padding: '9px 18px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontWeight: 800,
              fontSize: 13,
              background: activeTab === 'exemplifications' ? '#10233F' : '#e2e8f0',
              color: activeTab === 'exemplifications' ? '#ffffff' : '#334155',
            }}
          >
            ⚔️ Exemplification Due ({data.candidates.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('jubilees')}
            style={{
              padding: '9px 18px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontWeight: 800,
              fontSize: 13,
              background: activeTab === 'jubilees' ? '#10233F' : '#e2e8f0',
              color: activeTab === 'jubilees' ? '#ffffff' : '#334155',
            }}
          >
            🏆 Fraternal Jubilees ({data.jubilees.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('same_date')}
            style={{
              padding: '9px 18px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontWeight: 800,
              fontSize: 13,
              background: activeTab === 'same_date' ? '#10233F' : '#e2e8f0',
              color: activeTab === 'same_date' ? '#ffffff' : '#334155',
            }}
          >
            📅 Same-Date Exemplification Groups ({sameDateGroups.filter((g) => g.companions.length >= 2).length})
          </button>
        </div>
      </div>

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: DEGREE EXEMPLIFICATION ELIGIBILITY & BOT NOTIFICATIONS */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'exemplifications' && (
        <>
          {/* Filter & Action Toolbar */}
          <div
            className="card"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}
          >
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {[
                { id: 'all', label: `All (${data.candidates.length})` },
                { id: '2nd_3rd', label: '2nd & 3rd Degrees' },
                { id: '4th_chevalier', label: '4th (Chevalier)' },
                { id: '5th_noble', label: '5th (Noble)' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTargetFilter(pill.id as any)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: 'none',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: targetFilter === pill.id ? '#10233F' : '#f1f5f9',
                    color: targetFilter === pill.id ? '#ffffff' : '#475569',
                  }}
                >
                  {pill.label}
                </button>
              ))}

              <select
                value={readinessFilter}
                onChange={(e) => setReadinessFilter(e.target.value as any)}
                style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12, fontWeight: 700 }}
              >
                <option value="all">All Readiness States</option>
                <option value="ready">✅ Qualified Now Only</option>
                <option value="uniform_needed">🥋 Uniform Required Only</option>
                <option value="approaching">⏳ Approaching Tenure</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={selectReadyCandidates}
                style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                ✓ Select All Ready
              </button>
              <button
                type="button"
                onClick={selectAllFilteredCandidates}
                style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Select Filtered ({filteredCandidates.length})
              </button>
              <button
                type="button"
                onClick={() => openPromptBrothersModal()}
                disabled={selectedCandidatesList.length === 0}
                style={{
                  padding: '8px 14px',
                  borderRadius: 8,
                  border: 'none',
                  background: selectedCandidatesList.length === 0 ? '#94a3b8' : '#047857',
                  color: '#ffffff',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: selectedCandidatesList.length === 0 ? 'not-allowed' : 'pointer',
                }}
              >
                📩 Prompt Selected Brothers ({selectedCandidatesList.length})
              </button>
              <button
                type="button"
                onClick={() => openNotifyBotModal('exemplifications')}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#C9A84C',
                  color: '#0A1628',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                🏛️ Notify BOT ({data.botRecipients.length})
              </button>
            </div>
          </div>

          {/* Eligibility Criteria Legend */}
          <div style={{ fontSize: 12, color: '#475569', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '10px 16px', borderRadius: 10 }}>
            <strong>KSJI Eligibility Standards Applied:</strong> Active living brothers only •{' '}
            <strong>2nd &amp; 3rd Degrees:</strong> ≥ 1 yr from initiation •{' '}
            <strong>4th Degree (Chevalier):</strong> ≥ 3 yrs service + 2nd/3rd Degree + Uniform verified •{' '}
            <strong>5th Degree (Noble):</strong> 4th Degree Chevalier with ≥ 3 yrs post-4th tenure (for BOT consideration).
          </div>

          {/* Candidates Table */}
          <div className="card" style={{ overflowX: 'auto' }}>
            {filteredCandidates.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>
                No brothers match the selected exemplification filter.
              </div>
            ) : (
              <table className="member-table">
                <thead>
                  <tr>
                    <th style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        checked={
                          filteredCandidates.length > 0 &&
                          filteredCandidates.every((c) =>
                            selectedCandidateKeys.has(`${c.memberId}:${c.targetDegree}`)
                          )
                        }
                        onChange={(e) => {
                          if (e.target.checked) selectAllFilteredCandidates();
                          else setSelectedCandidateKeys(new Set());
                        }}
                      />
                    </th>
                    <th>Brother</th>
                    <th>Current Exemplification</th>
                    <th>Due For</th>
                    <th>Service &amp; Criteria</th>
                    <th>Readiness</th>
                    <th style={{ textAlign: 'right' }}>Quick Prompt</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredCandidates.map((c) => {
                    const key = `${c.memberId}:${c.targetDegree}`;
                    const checked = selectedCandidateKeys.has(key);
                    return (
                      <tr key={key} style={{ background: checked ? '#f0fdf4' : undefined }}>
                        <td>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCandidate(c.memberId, c.targetDegree)}
                          />
                        </td>
                        <td>
                          <Link
                            href={`/registrar/members/${c.memberId}`}
                            style={{ fontWeight: 800, color: 'var(--navy)', textDecoration: 'none' }}
                          >
                            {c.fullName}
                          </Link>
                          <div style={{ fontSize: 11, color: '#64748b' }}>
                            Initiated: {c.initiationDate ? formatDisplayDate(c.initiationDate) : 'N/A'}
                          </div>
                        </td>
                        <td style={{ fontSize: 12.5 }}>{c.currentDegreeLabel}</td>
                        <td style={{ fontWeight: 800, color: '#1e3a8a', fontSize: 12.5 }}>{c.targetLabel}</td>
                        <td style={{ fontSize: 12, color: '#475569', maxWidth: 280 }}>{c.reason}</td>
                        <td>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              padding: '3px 9px',
                              borderRadius: 6,
                              background:
                                c.readinessStatus === 'ready'
                                  ? '#dcfce7'
                                  : c.readinessStatus === 'uniform_needed'
                                  ? '#fef3c7'
                                  : '#f1f5f9',
                              color:
                                c.readinessStatus === 'ready'
                                  ? '#166534'
                                  : c.readinessStatus === 'uniform_needed'
                                  ? '#92400e'
                                  : '#475569',
                            }}
                          >
                            {c.readinessLabel}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => openPromptBrothersModal(c)}
                            style={{
                              padding: '5px 11px',
                              borderRadius: 6,
                              border: 'none',
                              background: '#10233F',
                              color: '#ffffff',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            📩 Prompt
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: FRATERNAL JUBILEES ROLL */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'jubilees' && (
        <>
          <div
            className="card"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}
          >
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setOnlyMajorJubilees(false)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 8,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: !onlyMajorJubilees ? '#10233F' : '#f1f5f9',
                  color: !onlyMajorJubilees ? '#ffffff' : '#475569',
                }}
              >
                All Milestones ({data.jubilees.length})
              </button>
              <button
                type="button"
                onClick={() => setOnlyMajorJubilees(true)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 8,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: onlyMajorJubilees ? '#b45309' : '#fef3c7',
                  color: onlyMajorJubilees ? '#ffffff' : '#92400e',
                }}
              >
                🥈 Major Jubilees 25/40/50 Yrs ({data.allMajorJubileesCount})
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => openCongratulateJubileeModal()}
                disabled={selectedJubileesList.length === 0}
                style={{
                  padding: '8px 14px',
                  borderRadius: 8,
                  border: 'none',
                  background: selectedJubileesList.length === 0 ? '#94a3b8' : '#047857',
                  color: '#ffffff',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: selectedJubileesList.length === 0 ? 'not-allowed' : 'pointer',
                }}
              >
                🎉 Send Congratulations ({selectedJubileesList.length})
              </button>
              <button
                type="button"
                onClick={() => openNotifyBotModal('jubilees')}
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#C9A84C',
                  color: '#0A1628',
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                🏛️ Notify BOT for Scrolls/Medals ({data.botRecipients.length})
              </button>
            </div>
          </div>

          <div className="card" style={{ overflowX: 'auto' }}>
            {filteredJubilees.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>
                No fraternal jubilees fall within the selected window and filter.
              </div>
            ) : (
              <table className="member-table">
                <thead>
                  <tr>
                    <th style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        checked={
                          filteredJubilees.length > 0 &&
                          filteredJubilees.every((j) => selectedJubileeIds.has(j.memberId))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedJubileeIds(new Set(filteredJubilees.map((j) => j.memberId)));
                          } else {
                            setSelectedJubileeIds(new Set());
                          }
                        }}
                      />
                    </th>
                    <th>Brother</th>
                    <th>Current Exemplification</th>
                    <th>Initiated</th>
                    <th>Jubilee Milestone</th>
                    <th>Anniversary Date</th>
                    <th>Timing</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredJubilees.map((j) => {
                    const checked = selectedJubileeIds.has(j.memberId);
                    return (
                      <tr key={`${j.memberId}-${j.milestone.years}`} style={{ background: checked ? '#fffbeb' : undefined }}>
                        <td>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleJubileeMember(j.memberId)}
                          />
                        </td>
                        <td>
                          <Link
                            href={`/registrar/members/${j.memberId}`}
                            style={{ fontWeight: 800, color: 'var(--navy)', textDecoration: 'none' }}
                          >
                            {j.fullName}
                          </Link>
                        </td>
                        <td style={{ fontSize: 12 }}>{j.currentDegree}</td>
                        <td style={{ fontSize: 12 }}>{formatDisplayDate(j.initiationDate)}</td>
                        <td style={{ fontWeight: 800, color: j.isMajorJubilee ? '#b45309' : '#0f172a' }}>
                          {j.milestone.icon} {j.milestone.title}
                        </td>
                        <td style={{ fontSize: 12.5 }}>{formatDisplayDate(j.milestone.anniversaryDate)}</td>
                        <td>
                          <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>
                            {j.timingLabel}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            onClick={() => openCongratulateJubileeModal(j)}
                            style={{
                              padding: '5px 11px',
                              borderRadius: 6,
                              border: 'none',
                              background: '#047857',
                              color: '#ffffff',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            🎉 Celebrate
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* TAB 3: SAME-DATE DEGREE EXEMPLIFICATION GROUPS (MEMORY JOGGER) */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'same_date' && (
        <>
          <div
            style={{
              fontSize: 12.5,
              color: '#78350f',
              background: '#fffbeb',
              border: '1px solid #fcd34d',
              padding: '12px 16px',
              borderRadius: 10,
              lineHeight: 1.5,
            }}
          >
            <strong>Same-Date Exemplification Memory Jogger:</strong> Groups brothers exemplified into the same degree on the exact same calendar date.
            Sharing a date does <strong>not</strong> automatically mean everyone attended the same venue — use recorded venues below to jog memories and optionally backfill verified blank venue fields.
          </div>

          <div
            className="card"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}
          >
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {[
                { id: 'all', label: 'All Exemplifications' },
                { id: '1st_degree', label: '1st Degree' },
                { id: '2nd_3rd_degree', label: '2nd & 3rd' },
                { id: '4th_degree', label: '4th (Chevalier)' },
                { id: '5th_degree', label: '5th (Noble)' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setSameDateDegreeFilter(pill.id as any)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: 'none',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: sameDateDegreeFilter === pill.id ? '#10233F' : '#f1f5f9',
                    color: sameDateDegreeFilter === pill.id ? '#ffffff' : '#475569',
                  }}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={onlyMultiBrotherGroups}
                  onChange={(e) => setOnlyMultiBrotherGroups(e.target.checked)}
                />
                <span>2+ Brothers Only</span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={onlyGroupsMissingVenue}
                  onChange={(e) => setOnlyGroupsMissingVenue(e.target.checked)}
                />
                <span>Missing Venues Only</span>
              </label>

              <input
                type="text"
                placeholder="🔍 Name, venue, or date..."
                value={sameDateSearch}
                onChange={(e) => setSameDateSearch(e.target.value)}
                style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5, minWidth: 210 }}
              />
            </div>
          </div>

          {filteredSameDateGroups.length === 0 ? (
            <div className="card" style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>
              No exemplification date groups match these filters. Try unchecking &ldquo;2+ Brothers Only&rdquo; or clearing your search.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 16 }}>
              {filteredSameDateGroups.map((group) => {
                const editableBlankCount = group.companions.filter((c) => !c.degreePlace && c.degreeRecordId).length;
                return (
                  <div key={group.groupKey} className="card" style={{ borderLeft: '4px solid #C9A84C', display: 'grid', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 800, color: '#1e3a8a', textTransform: 'uppercase', letterSpacing: 0.6 }}>
                          {group.degreeLabel}
                        </div>
                        <h3 style={{ margin: '2px 0 4px', fontSize: 17, fontWeight: 900, color: '#0A1628' }}>
                          📅 {formatDisplayDate(group.degreeDate)} ({group.companions.length} Brother{group.companions.length === 1 ? '' : 's'})
                        </h3>
                        <div style={{ fontSize: 12, color: '#475569' }}>
                          Recorded venues in group:{' '}
                          {group.knownPlaces.length > 0 ? (
                            <strong style={{ color: '#15803d' }}>{group.knownPlaces.join(' | ')}</strong>
                          ) : (
                            <span style={{ color: '#b45309', fontWeight: 700 }}>None recorded yet</span>
                          )}
                          {group.missingPlaceCount > 0 && (
                            <span style={{ color: '#b45309', marginLeft: 8 }}>
                              • {group.missingPlaceCount} blank venue{group.missingPlaceCount === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                      </div>

                      {group.knownPlaces.length > 0 && editableBlankCount > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          {group.knownPlaces.map((place) => (
                            <button
                              key={place}
                              type="button"
                              disabled={backfillingGroupKey === group.groupKey}
                              onClick={() => handleBackfillGroupVenue(group, place)}
                              style={{
                                padding: '6px 12px',
                                borderRadius: 8,
                                border: '1px solid #86efac',
                                background: '#f0fdf4',
                                color: '#166534',
                                fontSize: 11.5,
                                fontWeight: 800,
                                cursor: backfillingGroupKey === group.groupKey ? 'not-allowed' : 'pointer',
                              }}
                            >
                              ✨ Fill {editableBlankCount} Blank with &ldquo;{place.slice(0, 26)}{place.length > 26 ? '…' : ''}&rdquo;
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 8 }}>
                      {group.companions.map((c) => (
                        <Link
                          key={c.memberId}
                          href={`/registrar/members/${c.memberId}/exemplification`}
                          style={{
                            textDecoration: 'none',
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            borderRadius: 8,
                            padding: '9px 12px',
                            display: 'grid',
                            gap: 3,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontWeight: 800, fontSize: 12.5, color: '#0A1628' }}>{c.fullName}</span>
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: 4,
                                background: c.isDeceased ? '#f3e8ff' : '#e2e8f0',
                                color: c.isDeceased ? '#6b21a8' : '#334155',
                              }}
                            >
                              {c.isDeceased ? '🕊️ Memorial' : c.status}
                            </span>
                          </div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>Record: {c.rawDegreeType}</div>
                          <div style={{ fontSize: 11, fontWeight: 700, color: c.degreePlace ? '#15803d' : '#b45309' }}>
                            {c.degreePlace ? `📍 ${c.degreePlace}` : '📍 Venue Not Recorded (click to edit)'}
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* NOTIFICATION COMPOSER MODAL (BROTHERS / BOT) */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      {modalMode && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(10, 22, 40, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: 16,
              maxWidth: 680,
              width: '100%',
              maxHeight: '92vh',
              overflowY: 'auto',
              boxShadow: '0 25px 50px rgba(0,0,0,0.28)',
              border: '1px solid #e2e8f0',
            }}
          >
            <div
              style={{
                padding: '18px 24px',
                background: 'linear-gradient(135deg, #0A1628 0%, #1e293b 100%)',
                color: '#ffffff',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#C9A84C' }}>
                  {modalMode === 'notify_bot'
                    ? '🏛️ Notify Board of Trustees (BOT)'
                    : modalMode === 'congratulate_jubilees'
                    ? '🎉 Send Jubilee Recognition Notice'
                    : '📩 Prompt Eligible Brothers for Exemplification'}
                </h3>
                <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 2 }}>
                  {activeModalRecipientCount} selected recipient(s) • SMS paced via Async Queue
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: 22, cursor: 'pointer' }}
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleConfirmSend} style={{ padding: 22, display: 'grid', gap: 16 }}>
              {/* BOT Recipient Checkboxes when notifying BOT */}
              {modalMode === 'notify_bot' && (
                <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--navy)', marginBottom: 8 }}>
                    Board of Trustees Recipients ({selectedBotIds.size} of {data.botRecipients.length} selected)
                  </div>
                  <div style={{ maxHeight: 150, overflowY: 'auto', display: 'grid', gap: 4 }}>
                    {data.botRecipients.map((b) => (
                      <label key={b.memberId} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={selectedBotIds.has(b.memberId)}
                          onChange={() => toggleBotMember(b.memberId)}
                        />
                        <span style={{ fontWeight: 700 }}>{b.fullName}</span>
                        <span style={{ fontSize: 11, color: '#64748b' }}>({b.botCapacity})</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Channel Selector */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {[
                  { id: 'both', label: '📲 Both (SMS + Email)' },
                  { id: 'sms', label: '💬 SMS Only' },
                  { id: 'email', label: '✉️ Email Only' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setChannel(opt.id as any)}
                    style={{
                      padding: '10px',
                      borderRadius: 8,
                      border: channel === opt.id ? '2px solid #C9A84C' : '1px solid #cbd5e1',
                      background: channel === opt.id ? '#fffdf7' : '#ffffff',
                      fontWeight: 700,
                      fontSize: 12.5,
                      cursor: 'pointer',
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {(channel === 'email' || channel === 'both') && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, color: '#334155', display: 'block', marginBottom: 4 }}>
                      Email Subject
                    </label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      required
                      style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, color: '#334155', display: 'block', marginBottom: 4 }}>
                      Email Body
                    </label>
                    <textarea
                      rows={5}
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      required
                      style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12.5 }}
                    />
                  </div>
                </div>
              )}

              {(channel === 'sms' || channel === 'both') && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, color: '#334155', display: 'block', marginBottom: 4 }}>
                      SMS Message
                    </label>
                    <textarea
                      rows={3}
                      value={smsBody}
                      onChange={(e) => setSmsBody(e.target.value)}
                      required
                      style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #fcd34d', fontSize: 12.5 }}
                    />
                  </div>
                  <SmsSegmentCalculator
                    text={smsBody}
                    recipientCount={activeModalRecipientCount}
                    onNormalizeText={(cleaned) => setSmsBody(cleaned)}
                    compact={true}
                  />
                </div>
              )}

              {/* True Resolved Message Preview */}
              <ResolvedMessagePreview
                recipients={modalPreviewRecipients}
                channel={channel}
                customSubject={subject}
                customSmsBody={smsBody}
                customEmailText={emailBody}
                customEmailHtml={milestoneEmailHtmlEnvelope}
                title="True Resolved Recipient Preview"
                compact={true}
              />

              {dispatchNotice && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    background: dispatchNotice.success ? '#f0fdf4' : '#fef2f2',
                    border: `1px solid ${dispatchNotice.success ? '#86efac' : '#fca5a5'}`,
                    color: dispatchNotice.success ? '#166534' : '#991b1b',
                    fontSize: 12.5,
                    fontWeight: 600,
                  }}
                >
                  <div>{dispatchNotice.success ? '✅ ' : '❌ '} {dispatchNotice.message}</div>
                  {dispatchNotice.drainStatus && (
                    <div style={{ fontSize: 11.5, color: '#0369a1', marginTop: 4 }}>⏱️ {dispatchNotice.drainStatus}</div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  style={{ padding: '9px 18px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 700, cursor: 'pointer' }}
                >
                  {dispatchNotice?.success ? 'Done' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={sending || activeModalRecipientCount === 0}
                  style={{
                    padding: '9px 22px',
                    borderRadius: 8,
                    border: 'none',
                    background: sending || activeModalRecipientCount === 0 ? '#94a3b8' : '#10233F',
                    color: '#ffffff',
                    fontWeight: 800,
                    cursor: sending ? 'not-allowed' : 'pointer',
                  }}
                >
                  {sending ? '⏳ Dispatching...' : `🚀 Send to ${activeModalRecipientCount} Recipient(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
