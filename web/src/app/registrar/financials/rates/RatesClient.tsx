'use client';

import Link from 'next/link';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  getRateYearBundle,
  saveAnnualRates,
  revertAnnualRates,
  generateAnnualAssessments,
  updateIndividualAssessment,
} from '@/services/financialService';
import type { SafeAuditEntry } from '@/lib/utils/auditJournal';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';

type Member = {
  id: string;
  first_name: string;
  surname: string;
  title: string | null;
  membership_type: string | null;
  date_of_birth?: string | null;
};

type Assessment = {
  id: string;
  member_id: string;
  year: number;
  arrears_brought_forward: number;
  annual_assessment: number;
  members: Member;
  is_unbilled?: boolean;
};

type SavedRateRow = {
  year: number;
  regular_rate: number;
  social_rate: number;
  student_rate: number;
  effective_from?: string | null;
  change_reason?: string | null;
} | null;

export default function RatesAndBillingClient({
  initialYear,
  initialRates,
  initialAssessments,
  initialAuditLogs = [],
}: {
  initialYear: number;
  initialRates: SavedRateRow;
  initialAssessments: Assessment[];
  initialAuditLogs?: SafeAuditEntry[];
}) {
  const supabase = createClient();
  const [year, setYear] = useState(initialYear);
  const [savedRates, setSavedRates] = useState<SavedRateRow>(initialRates);
  const [regularRate, setRegularRate] = useState<string>(
    initialRates?.regular_rate !== undefined && initialRates?.regular_rate !== null
      ? String(initialRates.regular_rate)
      : ''
  );
  const [socialRate, setSocialRate] = useState<string>(
    initialRates?.social_rate !== undefined && initialRates?.social_rate !== null
      ? String(initialRates.social_rate)
      : ''
  );
  const [studentRate, setStudentRate] = useState<string>(
    initialRates?.student_rate !== undefined && initialRates?.student_rate !== null
      ? String(initialRates.student_rate)
      : ''
  );
  const [isAmending, setIsAmending] = useState(false);
  const [changeReason, setChangeReason] = useState('');
  const [auditLogs, setAuditLogs] = useState<SafeAuditEntry[]>(initialAuditLogs);

  const [assessments, setAssessments] = useState<Assessment[]>(initialAssessments);
  const [loadingYear, setLoadingYear] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [revertingKey, setRevertingKey] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editArrears, setEditArrears] = useState('');
  const [editAnnual, setEditAnnual] = useState('');
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');

  function showToast(msg: string, type: 'ok' | 'err') {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  }

  function applyRateSnapshot(rates: SavedRateRow) {
    setSavedRates(rates);
    if (rates) {
      setRegularRate(String(rates.regular_rate));
      setSocialRate(String(rates.social_rate));
      setStudentRate(String(rates.student_rate));
    } else {
      setRegularRate('');
      setSocialRate('');
      setStudentRate('');
    }
    setIsAmending(false);
    setChangeReason('');
  }

  async function refreshYearData(targetYear: number) {
    const bundle = await getRateYearBundle(targetYear);
    if (!bundle.success) {
      showToast(bundle.error || `Failed to load ${targetYear} data`, 'err');
      return false;
    }
    applyRateSnapshot(bundle.rates as SavedRateRow);
    setAssessments((bundle.assessments || []) as Assessment[]);
    setAuditLogs(bundle.rateAuditLogs || []);
    return true;
  }

  async function handleYearChange(newYear: number) {
    if (newYear === year && loadingYear === null) return;
    setLoadingYear(newYear);
    setEditingId(null);
    setYear(newYear);
    await refreshYearData(newYear);
    setLoadingYear(null);
  }

  function handleStartAmendment() {
    if (savedRates) {
      setRegularRate(String(savedRates.regular_rate));
      setSocialRate(String(savedRates.social_rate));
      setStudentRate(String(savedRates.student_rate));
    }
    setChangeReason('');
    setIsAmending(true);
  }

  function handleCancelAmendment() {
    applyRateSnapshot(savedRates);
  }

  const hasSavedRates = savedRates !== null;
  const inputsLocked = hasSavedRates && !isAmending;

  const parsedReg = parseFloat(regularRate);
  const parsedSoc = parseFloat(socialRate);
  const parsedStu = parseFloat(studentRate);
  const allRatesValid =
    regularRate.trim() !== '' &&
    socialRate.trim() !== '' &&
    studentRate.trim() !== '' &&
    !Number.isNaN(parsedReg) &&
    !Number.isNaN(parsedSoc) &&
    !Number.isNaN(parsedStu) &&
    parsedReg >= 0 &&
    parsedSoc >= 0 &&
    parsedStu >= 0;

  const hasRateChanges =
    !savedRates ||
    parsedReg !== Number(savedRates.regular_rate) ||
    parsedSoc !== Number(savedRates.social_rate) ||
    parsedStu !== Number(savedRates.student_rate);

  async function handleSaveRates() {
    if (!allRatesValid) {
      showToast('Please enter valid non-negative rates for all three categories.', 'err');
      return;
    }
    if (hasSavedRates && !hasRateChanges) {
      showToast('No changes detected from the current rates on file.', 'err');
      return;
    }
    if (hasSavedRates && !changeReason.trim()) {
      showToast('Please enter a brief reason for amending the rates on file.', 'err');
      return;
    }

    setSaving(true);
    try {
      const res = await saveAnnualRates({
        year,
        regular_rate: parsedReg,
        social_rate: parsedSoc,
        student_rate: parsedStu,
        change_reason: changeReason.trim() || undefined,
      });

      if (!res.success) {
        showToast('Error saving rates: ' + (res.error || 'Unknown error'), 'err');
        return;
      }

      if (res.unchanged) {
        showToast('Rates match current values on file.', 'ok');
        handleCancelAmendment();
        return;
      }

      await refreshYearData(year);
      showToast(
        hasSavedRates
          ? `${year} rates amended and recorded in the audit trail.`
          : `${year} membership rates saved and locked on file.`,
        'ok'
      );
    } catch (e: any) {
      showToast('Error saving rates: ' + (e.message || 'Unknown error'), 'err');
    } finally {
      setSaving(false);
    }
  }

  async function handleRevertAmendment(entry: SafeAuditEntry) {
    if (!entry.rateRevertData) return;
    const { year: targetYear, regularRate: r, socialRate: s, studentRate: st } = entry.rateRevertData;
    const ok = window.confirm(
      `Revert ${targetYear} membership rates back to:\n• Regular: GH₵ ${r.toFixed(2)}\n• Social: GH₵ ${s.toFixed(2)}\n• Student: GH₵ ${st.toFixed(2)}\n\nThis will restore those values and record a new reversal entry in the audit trail.`
    );
    if (!ok) return;

    setRevertingKey(entry.key);
    try {
      const res = await revertAnnualRates({
        year: targetYear,
        regularRate: r,
        socialRate: s,
        studentRate: st,
        originalChangedAt: entry.changedAt,
      });
      if (!res.success) {
        showToast(res.error || 'Failed to revert rates.', 'err');
        return;
      }
      await refreshYearData(targetYear);
      showToast(`${targetYear} rates reverted and logged to the audit trail.`, 'ok');
    } catch (e: any) {
      showToast('Revert error: ' + (e.message || 'Unknown error'), 'err');
    } finally {
      setRevertingKey(null);
    }
  }

  function promptGenerateBills() {
    if (!savedRates) {
      showToast(`Save membership rates for ${year} before generating bills.`, 'err');
      return;
    }
    if (isAmending) {
      showToast('Save or cancel your pending rate amendment before generating bills.', 'err');
      return;
    }
    setConfirmInput('');
    setShowConfirm(true);
  }

  async function handleGenerateBills() {
    setShowConfirm(false);
    setGenerating(true);
    try {
      const result = await generateAnnualAssessments(year);
      await refreshYearData(year);
      showToast(`Generated bills for ${result.count} members!`, 'ok');
    } catch (e: any) {
      showToast('Error generating bills: ' + e.message, 'err');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveEdit(assessmentItem: any) {
    const memberId = assessmentItem.member_id || assessmentItem.members?.id;
    const isSynthetic = String(assessmentItem.id).startsWith('unbilled-') || assessmentItem.is_unbilled;
    const arrearsNum = parseFloat(editArrears || '0');
    const annualNum = parseFloat(editAnnual || '0');

    try {
      if (isSynthetic) {
        const { data: newRow, error } = await supabase
          .from('financial_assessments')
          .upsert(
            {
              member_id: memberId,
              year,
              arrears_brought_forward: arrearsNum,
              annual_assessment: annualNum,
            },
            { onConflict: 'member_id,year' }
          )
          .select('*, members(id, first_name, surname, title, membership_type, date_of_birth)')
          .single();

        if (error) {
          showToast('Error creating bill: ' + error.message, 'err');
          return;
        }
        setAssessments(prev => prev.map(a => (a.id === assessmentItem.id ? (newRow as Assessment) : a)));
      } else {
        await updateIndividualAssessment(assessmentItem.id, arrearsNum, annualNum);
        setAssessments(prev =>
          prev.map(a =>
            a.id === assessmentItem.id
              ? { ...a, arrears_brought_forward: arrearsNum, annual_assessment: annualNum }
              : a
          )
        );
      }

      setEditingId(null);
      showToast('Assessment updated!', 'ok');
    } catch (e: any) {
      showToast('Error updating: ' + (e.message || 'Unknown error'), 'err');
    }
  }

  const filtered = assessments.filter(a => {
    const name = `${a.members?.first_name || ''} ${a.members?.surname || ''}`.toLowerCase();
    return name.includes(search.toLowerCase());
  });

  const billedAssessments = assessments.filter(a => !a.is_unbilled && !String(a.id).startsWith('unbilled-'));
  const maxBilledAnnual = billedAssessments.reduce(
    (max, a) => Math.max(max, parseFloat(String(a.annual_assessment || 0))),
    0
  );

  const fmt = (n: number) => `GH¢ ${parseFloat(n as any).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
  const years = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - 2 + i);
  const CONFIRM_PHRASE = 'GENERATE BILLS';

  return (
    <div style={{ width: '100%' }}>
      {/* Toast */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 24,
            right: 24,
            zIndex: 9999,
            background: toast.type === 'ok' ? '#166534' : '#991B1B',
            color: 'white',
            padding: '14px 24px',
            borderRadius: 12,
            fontWeight: 700,
            fontSize: 14,
            boxShadow: '0 8px 30px rgba(0,0,0,0.2)',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          {toast.msg}
        </div>
      )}

      {/* Confirmation Modal for Generate Annual Bills */}
      {showConfirm && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0,0,0,0.55)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              background: 'white',
              borderRadius: 16,
              padding: '36px 40px',
              maxWidth: 480,
              width: '90%',
              boxShadow: '0 24px 60px rgba(0,0,0,0.3)',
            }}
          >
            <div style={{ fontSize: 36, marginBottom: 12, textAlign: 'center' }}>⚠️</div>
            <h2 style={{ margin: '0 0 8px', color: '#991B1B', fontWeight: 900, fontSize: 20, textAlign: 'center' }}>
              Destructive Action
            </h2>
            <p style={{ color: '#374151', lineHeight: 1.7, marginBottom: 4, fontSize: 14 }}>
              Generating bills for <strong>{year}</strong> will <strong>overwrite</strong> any existing {year}{' '}
              assessments in the database with auto-calculated values.
            </p>
            <p style={{ color: '#6B7280', fontSize: 13, marginBottom: 20, lineHeight: 1.6 }}>
              Age discounts are applied automatically (100% over 80, 50% over 75, 25% over 70) and prior-year
              outstanding balances are rolled in as arrears.
            </p>
            <div
              style={{
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                borderRadius: 10,
                padding: '12px 16px',
                marginBottom: 20,
              }}
            >
              <div style={{ fontWeight: 700, color: '#991B1B', fontSize: 13, marginBottom: 6 }}>
                To confirm, type exactly:
              </div>
              <code style={{ fontWeight: 900, fontSize: 15, color: '#7F1D1D', letterSpacing: 1 }}>
                {CONFIRM_PHRASE}
              </code>
            </div>
            <input
              className="input"
              autoFocus
              placeholder={CONFIRM_PHRASE}
              value={confirmInput}
              onChange={e => setConfirmInput(e.target.value)}
              style={{
                width: '100%',
                padding: '12px 14px',
                fontSize: 14,
                marginBottom: 16,
                border: confirmInput === CONFIRM_PHRASE ? '2px solid #16a34a' : '2px solid #D1D5DB',
                borderRadius: 10,
                boxSizing: 'border-box',
              }}
            />
            <div style={{ display: 'flex', gap: 12 }}>
              <button
                onClick={() => setShowConfirm(false)}
                style={{
                  flex: 1,
                  padding: '12px 0',
                  borderRadius: 10,
                  border: '2px solid #D1D5DB',
                  background: 'white',
                  color: '#374151',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: 14,
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleGenerateBills}
                disabled={confirmInput !== CONFIRM_PHRASE}
                style={{
                  flex: 1,
                  padding: '12px 0',
                  borderRadius: 10,
                  border: 0,
                  background: confirmInput === CONFIRM_PHRASE ? '#DC2626' : '#D1D5DB',
                  color: 'white',
                  fontWeight: 800,
                  cursor: confirmInput === CONFIRM_PHRASE ? 'pointer' : 'not-allowed',
                  fontSize: 14,
                  transition: 'background 0.2s',
                }}
              >
                ⚡ Yes, Generate Bills
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Navigation & Back Link */}
      <div style={{ marginBottom: 20 }}>
        <Link
          href="/registrar/financials"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            textDecoration: 'none',
            color: '#10233F',
            fontWeight: 700,
            fontSize: 14,
            padding: '8px 16px',
            background: '#FFFFFF',
            border: '1px solid #CBD5E1',
            borderRadius: 8,
            boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
          }}
        >
          ← Back to Financial Hub
        </Link>
      </div>

      {/* Single Assessment Year Selector & History / Audit Links */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 24,
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <div className="card" style={{ margin: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div className="label" style={{ marginBottom: 0 }}>
              Assessment Year
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {years.map(y => (
                <button
                  key={y}
                  type="button"
                  disabled={loadingYear !== null}
                  onClick={() => handleYearChange(y)}
                  className={year === y ? 'tab tab-active' : 'tab'}
                  style={{ padding: '8px 18px', opacity: loadingYear !== null && loadingYear !== y ? 0.6 : 1 }}
                >
                  {y}
                </button>
              ))}
            </div>
            {loadingYear !== null && (
              <span style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}>
                Loading {loadingYear}…
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Link
            href="/registrar/financials/rates/history"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '12px 18px',
              borderRadius: 10,
              textDecoration: 'none',
              fontSize: 13,
              fontWeight: 700,
              backgroundColor: 'white',
              border: '1px solid #cbd5e1',
              color: '#1e293b',
            }}
          >
            <span>📉</span>
            <span>View Rate History</span>
          </Link>
          <Link
            href="/registrar/financials/audit"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '12px 18px',
              borderRadius: 10,
              textDecoration: 'none',
              fontSize: 13,
              fontWeight: 700,
              backgroundColor: 'white',
              border: '1px solid #cbd5e1',
              color: '#1e293b',
            }}
          >
            <span>🧾</span>
            <span>Full Audit Trail</span>
          </Link>
        </div>
      </div>

      {/* Rate Setup & Amendment Card */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 16,
          }}
        >
          <h3 style={{ margin: 0, color: 'var(--navy)', fontWeight: 800 }}>
            ⚙️ {year} Membership Rates
          </h3>
          {hasSavedRates ? (
            isAmending ? (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  padding: '5px 12px',
                  borderRadius: 999,
                  background: '#FEF3C7',
                  color: '#92400E',
                  border: '1px solid #F59E0B',
                }}
              >
                ✏️ Amending Saved Rates
              </span>
            ) : (
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  padding: '5px 12px',
                  borderRadius: 999,
                  background: '#ECFDF5',
                  color: '#065F46',
                  border: '1px solid #A7F3D0',
                }}
              >
                🔒 On File (Read-Only)
              </span>
            )
          ) : (
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                padding: '5px 12px',
                borderRadius: 999,
                background: '#FEF2F2',
                color: '#991B1B',
                border: '1px solid #FECACA',
              }}
            >
              ⚠️ No Rates Saved On File
            </span>
          )}
        </div>

        {/* Status Banner */}
        {hasSavedRates && !isAmending && (
          <div
            style={{
              background: '#F8FAFC',
              border: '1px solid #E2E8F0',
              borderRadius: 10,
              padding: '12px 16px',
              marginBottom: 18,
              fontSize: 13,
              color: '#334155',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div>
              <strong>Current {year} rates on file</strong> are locked to prevent accidental overwrites.
              {savedRates?.effective_from && (
                <span style={{ color: '#64748B', marginLeft: 8 }}>
                  Last updated: {formatDisplayDate(savedRates.effective_from)}
                </span>
              )}
              {savedRates?.change_reason && (
                <span style={{ color: '#475569', marginLeft: 8 }}>
                  • Reason: <em>{savedRates.change_reason}</em>
                </span>
              )}
            </div>
          </div>
        )}

        {hasSavedRates && isAmending && (
          <div
            style={{
              background: '#FFFBEB',
              border: '1px solid #FCD34D',
              borderRadius: 10,
              padding: '12px 16px',
              marginBottom: 18,
              fontSize: 13,
              color: '#78350F',
              lineHeight: 1.6,
            }}
          >
            <div>
              <strong>Current {year} Rates On File:</strong> Regular{' '}
              <strong>GH₵ {Number(savedRates?.regular_rate).toFixed(2)}</strong> • Social{' '}
              <strong>GH₵ {Number(savedRates?.social_rate).toFixed(2)}</strong> • Student{' '}
              <strong>GH₵ {Number(savedRates?.student_rate).toFixed(2)}</strong>
            </div>
            <div style={{ fontSize: 12, marginTop: 4 }}>
              All rate amendments are recorded in the Financial Audit Trail with previous &amp; new figures so they
              can be verified and reverted if needed.
              {billedAssessments.length > 0 && (
                <span style={{ display: 'block', marginTop: 4, color: '#991B1B', fontWeight: 600 }}>
                  Note: {billedAssessments.length} brother assessment(s) already exist for {year}. Amending the rate
                  table does not overwrite existing member bills unless you re-run Generate Annual Bills.
                </span>
              )}
            </div>
          </div>
        )}

        {!hasSavedRates && (
          <div
            style={{
              background: '#F8FAFC',
              border: '1px solid #CBD5E1',
              borderRadius: 10,
              padding: '12px 16px',
              marginBottom: 18,
              fontSize: 13,
              color: '#334155',
              lineHeight: 1.6,
            }}
          >
            <strong>No rate configuration is stored on file for {year}.</strong> Enter the official rates below and save
            to record them for {year}.
            {billedAssessments.length > 0 && (
              <div style={{ marginTop: 4, fontSize: 12, color: '#475569' }}>
                Historical note: {billedAssessments.length} billed member assessment(s) exist in the {year} ledger
                {maxBilledAnnual > 0 ? ` (highest annual assessment: ${fmt(maxBilledAnnual)})` : ''}.
              </div>
            )}
          </div>
        )}

        {/* Rate Fields */}
        <div className="grid-cols-3" style={{ marginBottom: 16 }}>
          <div className="input-group">
            <label className="label">Regular Member Rate (GH¢)</label>
            <input
              className="input"
              type="number"
              placeholder={hasSavedRates ? undefined : 'e.g. 1050'}
              value={regularRate}
              readOnly={inputsLocked}
              disabled={inputsLocked}
              onChange={e => setRegularRate(e.target.value)}
              min={0}
              step={0.01}
              style={
                inputsLocked
                  ? { backgroundColor: '#F1F5F9', color: '#334155', cursor: 'not-allowed', fontWeight: 700 }
                  : undefined
              }
            />
          </div>
          <div className="input-group">
            <label className="label">Social Member Rate (GH¢)</label>
            <input
              className="input"
              type="number"
              placeholder={hasSavedRates ? undefined : 'e.g. 700'}
              value={socialRate}
              readOnly={inputsLocked}
              disabled={inputsLocked}
              onChange={e => setSocialRate(e.target.value)}
              min={0}
              step={0.01}
              style={
                inputsLocked
                  ? { backgroundColor: '#F1F5F9', color: '#334155', cursor: 'not-allowed', fontWeight: 700 }
                  : undefined
              }
            />
          </div>
          <div className="input-group">
            <label className="label">Student Member Rate (GH¢)</label>
            <input
              className="input"
              type="number"
              placeholder={hasSavedRates ? undefined : 'e.g. 350'}
              value={studentRate}
              readOnly={inputsLocked}
              disabled={inputsLocked}
              onChange={e => setStudentRate(e.target.value)}
              min={0}
              step={0.01}
              style={
                inputsLocked
                  ? { backgroundColor: '#F1F5F9', color: '#334155', cursor: 'not-allowed', fontWeight: 700 }
                  : undefined
              }
            />
          </div>
        </div>

        {/* Reason Input (shown when amending existing rates OR configuring a new year) */}
        {(!hasSavedRates || isAmending) && (
          <div className="input-group" style={{ marginBottom: 18 }}>
            <label className="label">
              {hasSavedRates ? 'Reason for Rate Amendment (Required for Audit Trail)' : 'Configuration Note (Optional)'}
            </label>
            <input
              className="input"
              type="text"
              placeholder={
                hasSavedRates
                  ? 'e.g. General meeting resolution amending 2026 dues rate'
                  : `e.g. Official ${year} annual dues schedule`
              }
              value={changeReason}
              onChange={e => setChangeReason(e.target.value)}
            />
          </div>
        )}

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {inputsLocked ? (
            <button
              type="button"
              onClick={handleStartAmendment}
              style={{
                background: 'var(--navy)',
                color: 'var(--gold)',
                padding: '13px 24px',
                borderRadius: 12,
                fontWeight: 800,
                border: 0,
                cursor: 'pointer',
                fontSize: 14,
              }}
            >
              ✏️ Request Rate Amendment
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSaveRates}
                disabled={saving || !allRatesValid || (hasSavedRates && (!hasRateChanges || !changeReason.trim()))}
                style={{
                  fontSize: 14,
                  opacity:
                    saving || !allRatesValid || (hasSavedRates && (!hasRateChanges || !changeReason.trim()))
                      ? 0.55
                      : 1,
                }}
              >
                {saving
                  ? 'Saving…'
                  : hasSavedRates
                  ? '💾 Save Amended Rates'
                  : `💾 Save ${year} Rates`}
              </button>
              {hasSavedRates && (
                <button
                  type="button"
                  onClick={handleCancelAmendment}
                  disabled={saving}
                  style={{
                    background: '#F1F5F9',
                    color: '#334155',
                    padding: '13px 20px',
                    borderRadius: 12,
                    fontWeight: 700,
                    border: '1px solid #CBD5E1',
                    cursor: 'pointer',
                    fontSize: 14,
                  }}
                >
                  Cancel Amendment
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={promptGenerateBills}
            disabled={generating || !hasSavedRates || isAmending}
            title={
              !hasSavedRates
                ? `Save ${year} rates first`
                : isAmending
                ? 'Save or cancel rate amendment first'
                : `Generate ${year} bills`
            }
            style={{
              background: generating || !hasSavedRates || isAmending ? '#9ca3af' : '#16a34a',
              color: 'white',
              padding: '14px 28px',
              borderRadius: 12,
              fontWeight: 800,
              textTransform: 'uppercase',
              border: 0,
              cursor: generating || !hasSavedRates || isAmending ? 'not-allowed' : 'pointer',
              fontSize: 14,
            }}
          >
            {generating ? 'Generating...' : '⚡ Generate Annual Bills'}
          </button>
        </div>

        <p style={{ margin: '12px 0 0', fontSize: 12, color: 'var(--grey)' }}>
          ⚠️ Generating bills will apply age discounts automatically (100% over 80, 50% over 75, 25% over 70) and roll
          prior-year outstanding balances as arrears.
        </p>
      </div>

      {/* Rate Amendment Audit Trail & Reversal Section */}
      <div className="card" style={{ marginBottom: 24 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 14,
          }}
        >
          <div>
            <h3 style={{ margin: 0, color: 'var(--navy)', fontWeight: 800, fontSize: 16 }}>
              🧾 {year} Rate Amendment Audit Trail
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
              Every initial setup, amendment, or reversal for {year} is logged here for verification and rollback.
            </p>
          </div>
          <Link
            href="/registrar/financials/audit"
            style={{ fontSize: 12.5, fontWeight: 700, color: '#1D4ED8', textDecoration: 'none' }}
          >
            Open Full Financial Audit Trail →
          </Link>
        </div>

        {auditLogs.length === 0 ? (
          <div
            style={{
              background: '#F8FAFC',
              border: '1px dashed #CBD5E1',
              borderRadius: 10,
              padding: '16px 18px',
              fontSize: 13,
              color: '#64748B',
            }}
          >
            No rate amendments have been logged for {year} yet. Future amendments will appear here with before/after
            values and a revert option.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {auditLogs.map((entry, idx) => {
              const canRevert = idx === 0 && Boolean(entry.rateRevertData);
              return (
                <div
                  key={entry.key}
                  style={{
                    border: '1px solid #E2E8F0',
                    borderRadius: 10,
                    padding: '14px 16px',
                    background: idx === 0 ? '#FFFFFF' : '#F8FAFC',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      flexWrap: 'wrap',
                      marginBottom: 10,
                    }}
                  >
                    <div style={{ fontSize: 13 }}>
                      <strong style={{ color: '#0F172A' }}>{entry.executedBy}</strong>
                      <span style={{ color: '#64748B', marginLeft: 8 }}>
                        {formatDisplayDate(entry.changedAt)}{' '}
                        {new Date(entry.changedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {canRevert && entry.rateRevertData && (
                      <button
                        type="button"
                        onClick={() => handleRevertAmendment(entry)}
                        disabled={revertingKey === entry.key}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 8,
                          border: '1px solid #F59E0B',
                          background: '#FEF3C7',
                          color: '#92400E',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {revertingKey === entry.key ? 'Reverting…' : '↩️ Revert to Previous Rates'}
                      </button>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                      gap: 10,
                      fontSize: 12.5,
                    }}
                  >
                    <div
                      style={{
                        background: '#FEF2F2',
                        border: '1px solid #FECACA',
                        borderRadius: 8,
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#991B1B', marginBottom: 4 }}>Previous Rates</div>
                      {entry.previousDetails
                        .filter(d => d.label !== 'Year')
                        .map((d, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#7F1D1D' }}>{d.label}:</span>
                            <strong>{d.value}</strong>
                          </div>
                        ))}
                    </div>
                    <div
                      style={{
                        background: '#ECFDF5',
                        border: '1px solid #A7F3D0',
                        borderRadius: 8,
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontWeight: 700, color: '#065F46', marginBottom: 4 }}>Recorded Amendment</div>
                      {entry.recordedDetails
                        .filter(d => d.label !== 'Year')
                        .map((d, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: '#065F46' }}>{d.label}:</span>
                            <strong>{d.value}</strong>
                          </div>
                        ))}
                    </div>
                  </div>

                  {entry.reason && (
                    <div style={{ marginTop: 8, fontSize: 12, color: '#475569' }}>
                      <strong>Reason:</strong> {entry.reason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Assessments Grid */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--bg)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <h3 style={{ margin: 0, color: 'var(--navy)', fontWeight: 800 }}>
            {year} Member Assessments ({filtered.length})
          </h3>
          <input
            className="input"
            placeholder="Search members..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 240, padding: '10px 14px', fontSize: 13 }}
          />
        </div>
        {assessments.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--grey)' }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
            <div style={{ fontWeight: 700 }}>No assessments yet for {year}</div>
            <div style={{ fontSize: 13, marginTop: 8 }}>Save rates above, then click Generate Annual Bills.</div>
          </div>
        ) : (
          <table className="member-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Type</th>
                <th>Age ({year})</th>
                <th>Arrears B/F</th>
                <th>Annual Assessment</th>
                <th>Total Due</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(a => {
                const m = a.members;
                const birthYear = (m as any)?.date_of_birth ? new Date((m as any).date_of_birth).getFullYear() : null;
                const age = birthYear ? year - birthYear : '—';
                const discount = typeof age === 'number' ? (age > 80 ? '100%' : age > 75 ? '50%' : age > 70 ? '25%' : '') : '';
                const total = parseFloat(a.arrears_brought_forward as any) + parseFloat(a.annual_assessment as any);
                const isEditing = editingId === a.id;

                return (
                  <tr key={a.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>
                        {m?.title || 'Bro.'} {m?.first_name} {m?.surname}
                      </div>
                    </td>
                    <td>
                      <span className="badge-blue">{m?.membership_type || 'Regular'}</span>
                    </td>
                    <td>
                      {age}
                      {discount && (
                        <span className="badge-gold" style={{ marginLeft: 6 }}>
                          {discount} off
                        </span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          className="input"
                          type="number"
                          value={editArrears}
                          onChange={e => setEditArrears(e.target.value)}
                          style={{ width: 110, padding: '6px 10px', fontSize: 13 }}
                        />
                      ) : (
                        <span
                          style={{
                            color:
                              parseFloat(a.arrears_brought_forward as any) < 0
                                ? '#166534'
                                : parseFloat(a.arrears_brought_forward as any) > 0
                                ? '#991B1B'
                                : 'var(--grey)',
                            fontWeight: 600,
                          }}
                        >
                          {fmt(parseFloat(a.arrears_brought_forward as any))}
                        </span>
                      )}
                    </td>
                    <td>
                      {isEditing ? (
                        <input
                          className="input"
                          type="number"
                          value={editAnnual}
                          onChange={e => setEditAnnual(e.target.value)}
                          style={{ width: 110, padding: '6px 10px', fontSize: 13 }}
                        />
                      ) : (
                        <span style={{ fontWeight: 600 }}>{fmt(parseFloat(a.annual_assessment as any))}</span>
                      )}
                    </td>
                    <td style={{ fontWeight: 800 }}>{fmt(total)}</td>
                    <td style={{ textAlign: 'right' }}>
                      {isEditing ? (
                        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                          <button
                            onClick={() => handleSaveEdit(a)}
                            style={{
                              background: '#16a34a',
                              color: 'white',
                              border: 0,
                              borderRadius: 6,
                              padding: '6px 14px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              fontSize: 12,
                            }}
                          >
                            Save
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            style={{
                              background: 'var(--bg)',
                              color: 'var(--navy)',
                              border: 0,
                              borderRadius: 6,
                              padding: '6px 14px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              fontSize: 12,
                            }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingId(a.id);
                            setEditArrears(String(a.arrears_brought_forward));
                            setEditAnnual(String(a.annual_assessment));
                          }}
                          style={{
                            background: 'var(--navy)',
                            color: 'var(--gold)',
                            border: 0,
                            borderRadius: 6,
                            padding: '6px 14px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            fontSize: 12,
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
