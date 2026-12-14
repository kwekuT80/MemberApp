'use client';

import React, { useEffect, useState } from 'react';
import RegistrarShell from '@/components/layout/RegistrarShell';
import {
  getWelfareArrearsDetailedReport,
  getWelfareContributions,
  upsertWelfareOpeningBalance,
  bulkUpsertWelfareOpeningBalances,
} from '@/services/welfareService';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';
import { WelfareArrearsReport, WelfareContribution, WelfareMemberArrearsItem } from '@/types/welfare';
import Link from 'next/link';

const OPENING_BALANCE_MIGRATION_SQL = `CREATE TABLE IF NOT EXISTS public.welfare_opening_balances (
  member_id UUID PRIMARY KEY REFERENCES public.members(id) ON DELETE CASCADE,
  opening_arrears NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (opening_arrears >= 0),
  as_of_year INTEGER NOT NULL DEFAULT 2022,
  notes TEXT,
  updated_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.welfare_opening_balances ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authenticated users can read welfare opening balances" ON public.welfare_opening_balances FOR SELECT TO authenticated USING (true);
CREATE POLICY "Elevated officers can manage welfare opening balances" ON public.welfare_opening_balances FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('super_admin', 'welfare_treasurer', 'registrar', 'financial_registrar'))) WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role IN ('super_admin', 'welfare_treasurer', 'registrar', 'financial_registrar')));`;

export default function WelfareArrearsPage() {
  const [report, setReport] = useState<WelfareArrearsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'delinquent' | 'current_year' | 'past_years' | 'exempt'>('all');

  // Pre-2022 Opening Balance Modals
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkSearch, setBulkSearch] = useState('');
  const [bulkEdits, setBulkEdits] = useState<Record<string, { amount: string; notes: string }>>({});
  const [savingBulk, setSavingBulk] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [singleAmount, setSingleAmount] = useState('');
  const [singleNotes, setSingleNotes] = useState('');
  const [savingSingle, setSavingSingle] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Per-member contribution audit drawer/modal
  const [inspectMember, setInspectMember] = useState<WelfareMemberArrearsItem | null>(null);
  const [inspectRows, setInspectRows] = useState<WelfareContribution[]>([]);
  const [loadingInspect, setLoadingInspect] = useState(false);

  const openMemberAudit = async (m: WelfareMemberArrearsItem) => {
    setInspectMember(m);
    setInspectRows([]);
    setLoadingInspect(true);
    try {
      const rows = await getWelfareContributions({ memberId: m.id });
      setInspectRows(rows);
    } catch (err) {
      console.error('Failed to load member contributions:', err);
    } finally {
      setLoadingInspect(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const data = await getWelfareArrearsDetailedReport();
      setReport(data);
    } catch (err) {
      console.error('Failed to load welfare arrears report:', err);
    } finally {
      setLoading(false);
    }
  }

  const downloadCSV = () => {
    if (!report || report.memberBreakdown.length === 0) return;
    const headers = [
      'Member Name',
      'Title',
      'Status',
      'Effective Start',
      'Pre-2022 Bal (GHS)',
      '2022-25 Billed (GHS)',
      '2022-25 Paid (GHS)',
      '2026 Charge (GHS)',
      '2026 Paid (GHS)',
      'Amount Now Due (GHS)',
      'Subscription Standing',
    ];

    const rows = report.memberBreakdown.map(m => {
      const pre22Entered = m.pre2022OpeningArrears || 0;
      const billed22to25 = m.past2022ToLastExpected || 0;
      const paid22to25 = Math.max(0, m.totalPaid - m.currentYearPaid);
      return [
        `"${m.name}"`,
        m.title,
        m.status,
        `"${m.joinLabel}"`,
        pre22Entered.toFixed(2),
        billed22to25.toFixed(2),
        paid22to25.toFixed(2),
        m.currentYearExpected.toFixed(2),
        m.currentYearPaid.toFixed(2),
        m.cumulativeArrears.toFixed(2),
        m.isSeniorExempt ? 'Senior (80+ Exempt)' : m.isSubscriber ? 'Active Subscriber' : 'Inactive / In Arrears',
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `welfare_arrears_report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const printReportPDF = () => {
    if (!report) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const rowsHtml = report.memberBreakdown.map((m, idx) => {
      const pre22Entered = m.pre2022OpeningArrears || 0;
      const billed22to25 = m.past2022ToLastExpected || 0;
      const paid22to25 = Math.max(0, m.totalPaid - m.currentYearPaid);
      return `
      <tr style="border-bottom: 1px solid #E2E8F0; font-size: 11px;">
        <td style="padding: 8px;">${idx + 1}</td>
        <td style="padding: 8px; font-weight: bold;">${m.name}</td>
        <td style="padding: 8px; color: #64748B;">${m.joinLabel}</td>
        <td style="padding: 8px; text-align: right; font-family: monospace;">GH₵ ${pre22Entered.toFixed(2)}</td>
        <td style="padding: 8px; text-align: right; font-family: monospace;">GH₵ ${billed22to25.toFixed(2)}</td>
        <td style="padding: 8px; text-align: right; font-family: monospace; color: #166534;">GH₵ ${paid22to25.toFixed(2)}</td>
        <td style="padding: 8px; text-align: right; font-family: monospace;">GH₵ ${m.currentYearExpected.toFixed(2)}</td>
        <td style="padding: 8px; text-align: right; font-family: monospace; color: #166534;">GH₵ ${m.currentYearPaid.toFixed(2)}</td>
        <td style="padding: 8px; text-align: right; font-family: monospace; font-weight: bold; color: ${m.cumulativeArrears > 0 ? '#DC2626' : '#166534'};">GH₵ ${m.cumulativeArrears.toFixed(2)}</td>
        <td style="padding: 8px; text-align: center;">
          <span style="padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; background: ${m.isSeniorExempt ? '#FEF3C7' : m.isSubscriber ? '#DCFCE7' : '#FEE2E2'}; color: ${m.isSeniorExempt ? '#92400E' : m.isSubscriber ? '#166534' : '#991B1B'};">
            ${m.isSeniorExempt ? 'Senior Exempt' : m.isSubscriber ? 'Active' : 'In Arrears'}
          </span>
        </td>
      </tr>
    `;
    }).join('');

    const yearlyRowsHtml = report.yearlyBreakdown.map(y => `
      <tr style="border-bottom: 1px solid #E2E8F0; font-size: 12px;">
        <td style="padding: 10px; font-weight: bold;">${y.year}</td>
        <td style="padding: 10px; text-align: right; font-family: monospace;">GH₵ ${y.monthlyRate.toFixed(2)}/mo</td>
        <td style="padding: 10px; text-align: right; font-family: monospace;">GH₵ ${y.expectedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
        <td style="padding: 10px; text-align: right; font-family: monospace; color: #166534; font-weight: bold;">GH₵ ${y.collectedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
        <td style="padding: 10px; text-align: right; font-family: monospace; color: ${y.arrearsTotal > 0 ? '#DC2626' : '#166534'}; font-weight: bold;">GH₵ ${y.arrearsTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
        <td style="padding: 10px; text-align: right; font-weight: bold;">${y.complianceRate}%</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>Commandery Welfare Arrears Report</title>
          <style>
            body { font-family: 'Segoe UI', Arial, sans-serif; padding: 40px; color: #10233F; }
            .header { text-align: center; border-bottom: 3px solid #C9A84C; padding-bottom: 16px; margin-bottom: 24px; }
            .header h1 { margin: 0; text-transform: uppercase; letter-spacing: 1px; font-size: 22px; }
            .header p { margin: 4px 0 0; color: #C9A84C; font-weight: bold; }
            .summary-box { display: flex; justify-content: space-around; background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px; margin-bottom: 24px; }
            .metric { text-align: center; }
            .metric-val { font-size: 18px; font-weight: 800; color: #10233F; font-family: monospace; }
            .metric-lbl { font-size: 11px; text-transform: uppercase; color: #64748B; font-weight: bold; margin-top: 4px; }
            table { width: 100%; border-collapse: collapse; margin-top: 14px; }
            th { text-align: left; padding: 10px 8px; background: #F1F5F9; border-bottom: 2px solid #10233F; font-size: 11px; text-transform: uppercase; }
            @page { size: landscape; margin: 1cm; }
          </style>
        </head>
        <body onload="window.print(); window.onafterprint = function() { window.close(); }">
          <div class="header">
            <h1>Knights of St. John International</h1>
            <p>Official Welfare Scheme Arrears & Yearly Collection Analysis</p>
            <div style="font-size: 12px; color: #64748B; margin-top: 6px;">Report Generated on: ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
          </div>

          <div class="summary-box">
            <div class="metric">
              <div class="metric-val" style="color: #DC2626;">GH₵ ${report.summary.totalCumulativeArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
              <div class="metric-lbl">Total Cumulative Arrears</div>
            </div>
            <div class="metric">
              <div class="metric-val" style="color: #EA580C;">GH₵ ${report.summary.currentYearArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
              <div class="metric-lbl">2026 Current Year Arrears</div>
            </div>
            <div class="metric">
              <div class="metric-val" style="color: #475569;">GH₵ ${report.summary.pastYearsArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
              <div class="metric-lbl">Past Years Rollover Arrears</div>
            </div>
            <div class="metric">
              <div class="metric-val" style="color: #166534;">GH₵ ${report.summary.totalPaidCumulative.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
              <div class="metric-lbl">Total Collections (2022–Present)</div>
            </div>
            <div class="metric">
              <div class="metric-val">${report.summary.activeSubscribersCount} / ${report.summary.totalMembersCount}</div>
              <div class="metric-lbl">Active Subscribers</div>
            </div>
          </div>

          <h3 style="margin: 20px 0 8px; font-size: 14px; text-transform: uppercase;">1. Yearly Collection & Arrears Breakdown</h3>
          <table>
            <thead>
              <tr>
                <th>Year</th>
                <th style="text-align: right;">Rate</th>
                <th style="text-align: right;">Expected</th>
                <th style="text-align: right;">Collected</th>
                <th style="text-align: right;">Arrears</th>
                <th style="text-align: right;">Compliance</th>
              </tr>
            </thead>
            <tbody>
              ${yearlyRowsHtml}
            </tbody>
          </table>

          <h3 style="margin: 30px 0 8px; font-size: 14px; text-transform: uppercase;">2. Member Arrears Ledger</h3>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Member Name</th>
                <th>Effective Start</th>
                <th style="text-align: right;">Pre-2022 Bal</th>
                <th style="text-align: right;">2022–25 Billed</th>
                <th style="text-align: right;">2022–25 Paid</th>
                <th style="text-align: right;">2026 Charge</th>
                <th style="text-align: right;">2026 Paid</th>
                <th style="text-align: right;">Amount Now Due</th>
                <th style="text-align: center;">Standing</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const openBulkOpeningModal = () => {
    if (!report) return;
    const init: Record<string, { amount: string; notes: string }> = {};
    report.memberBreakdown.forEach((m) => {
      if (!m.isSeniorExempt) {
        init[m.id] = {
          amount: (m.pre2022OpeningArrears || 0) > 0 ? String(m.pre2022OpeningArrears) : '',
          notes: m.openingNotes || '',
        };
      }
    });
    setBulkEdits(init);
    setBulkSearch('');
    setShowBulkModal(true);
  };

  const handleSaveBulkOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!report) return;
    setSavingBulk(true);
    try {
      const changed: Array<{ memberId: string; openingArrears: number; notes?: string }> = [];
      report.memberBreakdown.forEach((m) => {
        if (m.isSeniorExempt) return;
        const edit = bulkEdits[m.id];
        if (!edit) return;
        const nextVal = Math.max(0, parseFloat(edit.amount || '0') || 0);
        const prevVal = m.pre2022OpeningArrears || 0;
        const prevNotes = m.openingNotes || '';
        if (Math.abs(nextVal - prevVal) > 0.001 || edit.notes.trim() !== prevNotes) {
          changed.push({
            memberId: m.id,
            openingArrears: nextVal,
            notes: edit.notes.trim() || undefined,
          });
        }
      });

      if (changed.length === 0) {
        setShowBulkModal(false);
        return;
      }

      const res = await bulkUpsertWelfareOpeningBalances(changed);
      if (!res.success) {
        alert(res.error || 'Could not save pre-2022 opening balances.');
        return;
      }
      setShowBulkModal(false);
      await loadData();
    } finally {
      setSavingBulk(false);
    }
  };

  const handleSaveSingleOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMemberId) return;
    setSavingSingle(true);
    try {
      const val = Math.max(0, parseFloat(singleAmount || '0') || 0);
      const res = await upsertWelfareOpeningBalance({
        memberId: editingMemberId,
        openingArrears: val,
        notes: singleNotes.trim() || undefined,
      });
      if (!res.success) {
        alert(res.error || 'Could not update pre-2022 opening balance.');
        return;
      }
      setEditingMemberId(null);
      await loadData();
    } finally {
      setSavingSingle(false);
    }
  };

  const filteredMembers = (report?.memberBreakdown || []).filter(m => {
    const matchesSearch = m.name.toLowerCase().includes(search.toLowerCase()) || m.title.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;

    if (filterType === 'delinquent') return !m.isSeniorExempt && m.cumulativeArrears > 75.00;
    if (filterType === 'current_year') return !m.isSeniorExempt && m.currentYearArrears > 0;
    if (filterType === 'past_years') return !m.isSeniorExempt && m.pastYearsArrears > 0;
    if (filterType === 'exempt') return m.isSeniorExempt;
    return true;
  });

  return (
    <RegistrarShell
      title="Welfare Arrears & Delinquency Matrix"
      subtitle="Comprehensive breakdown of yearly arrears, current year obligations, and member delinquency aging"
    >
      <div style={{ maxWidth: 1200, margin: '0 auto', paddingBottom: 60 }}>

        {/* Back Link */}
        <div style={{ marginBottom: 20 }}>
          <Link href="/registrar/welfare" style={{ color: '#0F172A', textDecoration: 'none', fontWeight: 700, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            ← Back to Welfare Hub
          </Link>
        </div>

        {/* Loading State */}
        {loading ? (
          <div style={{ padding: 60, textAlign: 'center', background: 'white', borderRadius: 16, border: '1px solid #E2E8F0' }}>
            <div style={{ fontSize: 24, marginBottom: 12 }}>⏳</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#334155' }}>Calculating yearly arrears and member balances...</div>
            <div style={{ fontSize: 13, color: '#94A3B8', marginTop: 4 }}>Applying cohort start dates and 80+ senior exemptions</div>
          </div>
        ) : !report ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#EF4444' }}>Failed to load arrears report.</div>
        ) : (
          <>
            {report.openingBalancesTableMissing && (
              <div style={{
                background: '#FFFBEB',
                border: '1px solid #FCD34D',
                borderRadius: 12,
                padding: 16,
                marginBottom: 20,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 16,
                flexWrap: 'wrap',
              }}>
                <div style={{ fontSize: 13, color: '#92400E', lineHeight: 1.5 }}>
                  <strong>⚠️ Setup Needed for Pre-2022 Brought-Forward Arrears:</strong> Run the SQL migration{' '}
                  <code>20261210_welfare_opening_arrears.sql</code> in Supabase SQL Editor to store pre-2022 welfare arrears per brother.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(OPENING_BALANCE_MIGRATION_SQL);
                    setCopiedSql(true);
                    setTimeout(() => setCopiedSql(false), 3000);
                  }}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: '1px solid #F59E0B',
                    background: '#FFFFFF',
                    color: '#92400E',
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  {copiedSql ? '✓ SQL Copied' : '📋 Copy Migration SQL'}
                </button>
              </div>
            )}

            {/* Top KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginBottom: 28 }}>
              
              <div style={kpiCardStyle('#DC2626')}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', color: '#DC2626', letterSpacing: '0.5px' }}>
                      Total Amount Now Due
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 900, color: '#0F172A', fontFamily: 'monospace', marginTop: 6 }}>
                      GH₵ {report.summary.totalCumulativeArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <span style={{ fontSize: 24 }}>📉</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 10 }}>
                  Total unpaid welfare dues across all members (2022–present)
                </div>
              </div>

              <div style={kpiCardStyle('#EA580C')}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', color: '#EA580C', letterSpacing: '0.5px' }}>
                      2026 Current Year Arrears
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 900, color: '#EA580C', fontFamily: 'monospace', marginTop: 6 }}>
                      GH₵ {report.summary.currentYearArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <span style={{ fontSize: 24 }}>📅</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 10 }}>
                  Uncollected dues for the current 2026 calendar period
                </div>
              </div>

              <div style={kpiCardStyle('#475569')}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', color: '#475569', letterSpacing: '0.5px' }}>
                      Past Years Rollover Arrears
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 900, color: '#334155', fontFamily: 'monospace', marginTop: 6 }}>
                      GH₵ {report.summary.pastYearsArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <span style={{ fontSize: 24 }}>🏛️</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 10 }}>
                  2022–2025: <strong>GH₵ {(report.summary.total2022ToLastArrears ?? (report.summary.pastYearsArrears - (report.summary.totalPre2022RemainingArrears || 0))).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                  {' · '}
                  Pre-2022: <strong>GH₵ {(report.summary.totalPre2022RemainingArrears || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>
                </div>
              </div>

              <div style={kpiCardStyle('#166534')}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 800, textTransform: 'uppercase', color: '#166534', letterSpacing: '0.5px' }}>
                      Active Subscriber Health
                    </div>
                    <div style={{ fontSize: 24, fontWeight: 900, color: '#166534', marginTop: 6 }}>
                      {report.summary.activeSubscribersCount} <span style={{ fontSize: 14, fontWeight: 600, color: '#64748B' }}>/ {report.summary.totalMembersCount}</span>
                    </div>
                  </div>
                  <span style={{ fontSize: 24 }}>🤝</span>
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 10 }}>
                  {report.summary.delinquentCount} members currently in arrears (&gt; 3 months)
                </div>
              </div>

            </div>

            {/* Yearly Breakdown Table */}
            <div style={{ background: 'white', borderRadius: 16, border: '1px solid #E2E8F0', padding: 24, marginBottom: 32, boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <div>
                  <h3 style={{ fontSize: 17, fontWeight: 800, color: '#0F172A', margin: 0 }}>
                    📊 Year-by-Year Welfare Collection & Arrears Matrix (2022 – 2026)
                  </h3>
                  <p style={{ fontSize: 13, color: '#64748B', margin: '4px 0 0' }}>
                    Annual billing obligations, amounts collected, and outstanding arrears per calendar year
                  </p>
                </div>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0', color: '#475569', textAlign: 'left' }}>
                      <th style={{ padding: '12px 16px' }}>Year</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Monthly Rate</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Expected Subscriptions</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Collected Subscriptions</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Outstanding Arrears</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Compliance Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.yearlyBreakdown.map(y => (
                      <tr key={y.year} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '14px 16px', fontWeight: 800, color: '#0F172A' }}>
                          {y.year} {y.year === new Date().getFullYear() ? <span style={{ fontSize: 11, background: '#DCFCE7', color: '#166534', padding: '2px 8px', borderRadius: 100, fontWeight: 700, marginLeft: 6 }}>Current Year</span> : null}
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right', color: '#64748B', fontFamily: 'monospace' }}>
                          GH₵ {y.monthlyRate.toFixed(2)}/mo
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right', fontWeight: 700, fontFamily: 'monospace' }}>
                          GH₵ {y.expectedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right', fontWeight: 800, color: '#166534', fontFamily: 'monospace' }}>
                          GH₵ {y.collectedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right', fontWeight: 900, color: y.arrearsTotal > 0 ? '#DC2626' : '#166534', fontFamily: 'monospace' }}>
                          GH₵ {y.arrearsTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
                            <div style={{ width: 60, height: 8, background: '#E2E8F0', borderRadius: 10, overflow: 'hidden' }}>
                              <div style={{ width: `${y.complianceRate}%`, height: '100%', background: y.complianceRate >= 80 ? '#10B981' : y.complianceRate >= 50 ? '#F59E0B' : '#EF4444' }}></div>
                            </div>
                            <span style={{ fontWeight: 800, fontSize: 13, minWidth: 36, textAlign: 'right' }}>{y.complianceRate}%</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: '#F8FAFC', borderTop: '2px solid #CBD5E1', fontWeight: 900 }}>
                      <td style={{ padding: '14px 16px' }}>TOTAL CUMULATIVE</td>
                      <td style={{ padding: '14px 16px' }}></td>
                      <td style={{ padding: '14px 16px', textAlign: 'right', fontFamily: 'monospace' }}>
                        GH₵ {report.summary.totalExpectedCumulative.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'right', color: '#166534', fontFamily: 'monospace' }}>
                        GH₵ {report.summary.totalPaidCumulative.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'right', color: '#DC2626', fontFamily: 'monospace' }}>
                        GH₵ {report.summary.totalCumulativeArrears.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'right', color: '#0F172A' }}>
                        {report.summary.totalExpectedCumulative > 0 ? Math.round((report.summary.totalPaidCumulative / report.summary.totalExpectedCumulative) * 100) : 100}%
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Member Arrears Ledger */}
            <div style={{ background: 'white', borderRadius: 16, border: '1px solid #E2E8F0', padding: 24, boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
              
              {/* Header & Controls */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 16 }}>
                <div>
                  <h3 style={{ fontSize: 17, fontWeight: 800, color: '#0F172A', margin: 0 }}>
                    👥 Member Arrears Breakdown Ledger
                  </h3>
                  <p style={{ fontSize: 13, color: '#64748B', margin: '4px 0 0' }}>
                    Pre-2022 Bal + 2022–25 Billed &minus; 2022–25 Paid + 2026 Charge &minus; 2026 Paid = <strong>Amount Now Due</strong>
                  </p>
                </div>

                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <button
                    onClick={openBulkOpeningModal}
                    style={{
                      background: '#FFFBEB',
                      border: '1px solid #F59E0B',
                      padding: '8px 14px',
                      borderRadius: 8,
                      fontWeight: 700,
                      color: '#92400E',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                    }}
                  >
                    ⚖️ Pre-2022 Opening Balances
                  </button>

                  <button
                    onClick={downloadCSV}
                    style={{
                      background: 'white',
                      border: '1px solid #CBD5E1',
                      padding: '8px 16px',
                      borderRadius: 8,
                      fontWeight: 700,
                      color: '#334155',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                    }}
                  >
                    📥 Export CSV
                  </button>

                  <button
                    onClick={printReportPDF}
                    style={{
                      background: '#10233F',
                      border: 'none',
                      padding: '8px 16px',
                      borderRadius: 8,
                      fontWeight: 700,
                      color: '#D4AF37',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                    }}
                  >
                    🖨️ Print Arrears Report
                  </button>
                </div>
              </div>

              {/* Filters & Search */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 14 }}>
                <div style={{ position: 'relative', width: 300 }}>
                  <input
                    type="text"
                    placeholder="Search member name or title..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 14px 8px 34px',
                      borderRadius: 8,
                      border: '1px solid #CBD5E1',
                      fontSize: 13,
                      outline: 'none',
                    }}
                  />
                  <span style={{ position: 'absolute', left: 10, top: 8, color: '#94A3B8' }}>🔍</span>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    { key: 'all', label: `All Members (${report.memberBreakdown.length})` },
                    { key: 'delinquent', label: `In Arrears > 3 Mos (${report.summary.delinquentCount})` },
                    { key: 'past_years', label: 'Has Past Years Arrears' },
                    { key: 'current_year', label: '2026 Arrears Only' },
                    { key: 'exempt', label: `80+ Exempt (${report.summary.seniorExemptCount})` },
                  ].map(tab => (
                    <button
                      key={tab.key}
                      onClick={() => setFilterType(tab.key as any)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 6,
                        border: '1px solid',
                        borderColor: filterType === tab.key ? '#0F172A' : '#E2E8F0',
                        background: filterType === tab.key ? '#0F172A' : '#F8FAFC',
                        color: filterType === tab.key ? 'white' : '#475569',
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Members Table */}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', textAlign: 'left' }}>
                      <th style={{ padding: '12px 14px' }}>Member</th>
                      <th style={{ padding: '12px 14px' }}>Effective Start</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>Pre-2022 Bal</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>2022–25 Billed</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>2022–25 Paid</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>2026 Charge</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>2026 Paid</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right', background: '#FFF1F2', color: '#9F1239' }}>Amount Now Due</th>
                      <th style={{ padding: '12px 14px', textAlign: 'center' }}>Standing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMembers.length === 0 ? (
                      <tr>
                        <td colSpan={9} style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>
                          No members match the selected filter.
                        </td>
                      </tr>
                    ) : (
                      filteredMembers.map(m => {
                        const pre22Entered = m.pre2022OpeningArrears || 0;
                        const billed22to25 = m.past2022ToLastExpected || 0;
                        const ledgerPre22 = m.pre2022LedgerPaid || 0;
                        const paid22to25 = m.past2022ToLastLedgerPaid ?? Math.max(0, m.totalPaid - m.currentYearPaid);
                        return (
                        <tr key={m.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '12px 14px', fontWeight: 700, color: '#0F172A' }}>
                            <button
                              type="button"
                              onClick={() => openMemberAudit(m)}
                              title="Click to inspect every contribution row in the database for this brother"
                              style={{
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                font: 'inherit',
                                fontWeight: 700,
                                color: '#0F172A',
                                cursor: 'pointer',
                                textAlign: 'left',
                                textDecoration: 'underline',
                                textDecorationStyle: 'dotted',
                                textDecorationColor: '#94A3B8',
                              }}
                            >
                              {m.title} {m.name}
                            </button>
                          </td>
                          <td style={{ padding: '12px 14px', color: '#64748B', fontSize: 12 }}>
                            {m.joinLabel}
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace', color: pre22Entered > 0 ? '#DC2626' : '#64748B' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              <span>GH₵ {pre22Entered.toFixed(2)}</span>
                              {!m.isSeniorExempt && (
                                <button
                                  type="button"
                                  title="Edit Pre-2022 opening balance"
                                  onClick={() => {
                                    setEditingMemberId(m.id);
                                    setSingleAmount(pre22Entered > 0 ? String(pre22Entered) : '');
                                    setSingleNotes(m.openingNotes || '');
                                  }}
                                  style={{
                                    border: 'none',
                                    background: 'transparent',
                                    cursor: 'pointer',
                                    fontSize: 11,
                                    padding: 0,
                                    opacity: 0.7,
                                  }}
                                >
                                  ✏️
                                </button>
                              )}
                            </span>
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace', color: '#475569' }}>
                            GH₵ {billed22to25.toFixed(2)}
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace', color: '#166534', fontWeight: 700 }}>
                            <div>GH₵ {paid22to25.toFixed(2)}</div>
                            {ledgerPre22 > 0 && (
                              <div style={{ fontSize: 10, color: '#B45309', fontWeight: 600 }}>
                                + GH₵ {ledgerPre22.toFixed(2)} (&lt;2022)
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace', color: '#475569' }}>
                            GH₵ {m.currentYearExpected.toFixed(2)}
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace', color: '#166534', fontWeight: 700 }}>
                            GH₵ {m.currentYearPaid.toFixed(2)}
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 900, fontSize: 14, background: m.cumulativeArrears > 0 ? '#FFF1F2' : '#F0FDF4', color: m.cumulativeArrears > 0 ? '#BE123C' : '#166534' }}>
                            GH₵ {m.cumulativeArrears.toFixed(2)}
                          </td>
                          <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                            <span style={{
                              display: 'inline-block',
                              padding: '4px 10px',
                              borderRadius: 100,
                              fontSize: 11,
                              fontWeight: 800,
                              background: m.isSeniorExempt ? '#FEF3C7' : m.isSubscriber ? '#DCFCE7' : '#FEE2E2',
                              color: m.isSeniorExempt ? '#92400E' : m.isSubscriber ? '#166534' : '#991B1B',
                            }}>
                              {m.isSeniorExempt ? '👴 80+ Exempt' : m.isSubscriber ? '✅ Active Subscriber' : '⚠️ In Arrears'}
                            </span>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

            </div>
          </>
        )}

        {/* Member Contribution Audit Modal (Inspect exact DB rows behind any member's balance) */}
        {inspectMember && (
          <div style={{
            position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', zIndex: 1000,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}>
            <div style={{
              background: 'white', borderRadius: 16, maxWidth: 820, width: '100%', maxHeight: '88vh',
              display: 'flex', flexDirection: 'column', boxShadow: '0 25px 60px rgba(0,0,0,0.3)', overflow: 'hidden',
            }}>
              <div style={{ padding: '18px 24px', background: '#0F172A', color: 'white', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 17 }}>
                    🔍 Welfare Ledger Audit: {inspectMember.title} {inspectMember.name}
                  </h3>
                  <div style={{ fontSize: 12, color: '#CBD5E1', marginTop: 3 }}>
                    Exact database rows from <code>welfare_contributions</code> &amp; Pre-2022 balance ({inspectMember.joinLabel})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectMember(null)}
                  style={{ background: 'transparent', border: 'none', color: '#CBD5E1', fontSize: 20, cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>

              <div style={{ padding: '12px 24px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', flexWrap: 'wrap', gap: 18, fontSize: 12.5 }}>
                <div>Pre-2022 Open: <strong>GH₵ {(inspectMember.pre2022OpeningArrears || 0).toFixed(2)}</strong></div>
                <div>2022–25 Billed: <strong>GH₵ {(inspectMember.past2022ToLastExpected || 0).toFixed(2)}</strong></div>
                <div>2026 Charge: <strong>GH₵ {inspectMember.currentYearExpected.toFixed(2)}</strong></div>
                <div>Total DB Paid: <strong style={{ color: '#166534' }}>GH₵ {inspectMember.totalPaid.toFixed(2)}</strong></div>
                <div>Amount Now Due: <strong style={{ color: '#BE123C' }}>GH₵ {inspectMember.cumulativeArrears.toFixed(2)}</strong></div>
              </div>

              <div style={{ overflowY: 'auto', flex: 1, padding: '16px 24px' }}>
                {loadingInspect ? (
                  <div style={{ padding: 32, textAlign: 'center', color: '#64748B' }}>Loading recorded payments...</div>
                ) : inspectRows.length === 0 ? (
                  <div style={{ padding: 32, textAlign: 'center', color: '#94A3B8' }}>
                    No rows recorded in <code>welfare_contributions</code> for this brother.
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #E2E8F0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '8px 10px' }}>Payment Date</th>
                        <th style={{ padding: '8px 10px' }}>Credited Period</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Amount</th>
                        <th style={{ padding: '8px 10px' }}>Method</th>
                        <th style={{ padding: '8px 10px' }}>Reference / Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspectRows.map((r) => (
                        <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                            {formatDisplayDate(r.payment_date)}
                          </td>
                          <td style={{ padding: '8px 10px', fontWeight: 700, color: (r.period_year || 0) < 2022 ? '#B45309' : '#0F172A' }}>
                            {r.period_year}{r.period_month ? ` / M${String(r.period_month).padStart(2, '0')}` : ''}
                          </td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#166534' }}>
                            GH₵ {Number(r.amount || 0).toFixed(2)}
                          </td>
                          <td style={{ padding: '8px 10px', textTransform: 'capitalize', color: '#475569' }}>
                            {(r.payment_method || '').replace('_', ' ')}
                          </td>
                          <td style={{ padding: '8px 10px', color: '#64748B' }}>
                            {[r.reference_no, r.notes].filter(Boolean).join(' — ') || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div style={{ padding: '12px 24px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#64748B' }}>
                <span>You can edit or reclassify misattributed payments on <Link href="/registrar/welfare/contributions" style={{ color: '#2563EB', fontWeight: 700 }}>Welfare Dues</Link>.</span>
                <button
                  type="button"
                  onClick={() => setInspectMember(null)}
                  style={{ padding: '8px 16px', borderRadius: 8, border: '1px solid #CBD5E1', background: 'white', fontWeight: 700, cursor: 'pointer' }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Single Member Pre-2022 Opening Balance Modal */}
        {editingMemberId && report && (() => {
          const targetMember = report.memberBreakdown.find((x) => x.id === editingMemberId);
          if (!targetMember) return null;
          return (
            <div style={{
              position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)', zIndex: 1000,
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
            }}>
              <div style={{
                background: 'white', borderRadius: 16, maxWidth: 460, width: '100%', padding: 24,
                boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
              }}>
                <h3 style={{ margin: '0 0 6px', fontSize: 18, color: '#0F172A' }}>
                  Pre-2022 Brought-Forward Welfare Arrears
                </h3>
                <p style={{ margin: '0 0 16px', fontSize: 13, color: '#64748B' }}>
                  Member: <strong>{targetMember.title} {targetMember.name}</strong>. Entering the Treasurer&apos;s pre-2022 balance automatically allocates uploaded 2022–2026 payments FIFO against pre-2022 first.
                </p>
                <form onSubmit={handleSaveSingleOpening} style={{ display: 'grid', gap: 12 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4, color: '#334155' }}>
                      Pre-2022 Opening Balance (GH₵)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={singleAmount}
                      onChange={(e) => setSingleAmount(e.target.value)}
                      placeholder="e.g. 250.00"
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14 }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4, color: '#334155' }}>
                      Treasurer Ledger Reference / Note (optional)
                    </label>
                    <input
                      type="text"
                      value={singleNotes}
                      onChange={(e) => setSingleNotes(e.target.value)}
                      placeholder="e.g. Per Welfare Treasurer reconciliation book (2019–2021)"
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
                    />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
                    <button
                      type="button"
                      onClick={() => setEditingMemberId(null)}
                      style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid #CBD5E1', background: 'white', fontWeight: 700, cursor: 'pointer' }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingSingle}
                      style={{ padding: '9px 18px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#D4AF37', fontWeight: 800, cursor: 'pointer' }}
                    >
                      {savingSingle ? 'Saving...' : 'Save & Recalculate FIFO'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        {/* Bulk Pre-2022 Opening Balance Editor Modal */}
        {showBulkModal && report && (
          <div style={{
            position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.65)', zIndex: 1000,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
          }}>
            <div style={{
              background: 'white', borderRadius: 16, maxWidth: 820, width: '100%', maxHeight: '88vh',
              display: 'flex', flexDirection: 'column', boxShadow: '0 25px 60px rgba(0,0,0,0.3)', overflow: 'hidden',
            }}>
              <div style={{ padding: '18px 24px', background: '#0F172A', color: 'white', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 17 }}>⚖️ Pre-2022 Brought-Forward Welfare Balances</h3>
                  <div style={{ fontSize: 12, color: '#CBD5E1', marginTop: 3 }}>
                    Enter unpaid pre-2022 arrears per Welfare Treasurer&apos;s book. Uploaded 2022–2026 payments will clear pre-2022 first.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBulkModal(false)}
                  style={{ background: 'transparent', border: 'none', color: '#CBD5E1', fontSize: 20, cursor: 'pointer' }}
                >
                  ✕
                </button>
              </div>

              <div style={{ padding: '12px 24px', borderBottom: '1px solid #E2E8F0', background: '#F8FAFC' }}>
                <input
                  type="text"
                  placeholder="Filter brothers by name..."
                  value={bulkSearch}
                  onChange={(e) => setBulkSearch(e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
                />
              </div>

              <form onSubmit={handleSaveBulkOpening} style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1 }}>
                <div style={{ overflowY: 'auto', flex: 1, padding: '0 24px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ position: 'sticky', top: 0, background: 'white', borderBottom: '2px solid #E2E8F0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '10px 8px' }}>Brother</th>
                        <th style={{ padding: '10px 8px' }}>Effective Start</th>
                        <th style={{ padding: '10px 8px', width: 150 }}>Pre-2022 Arrears (GH₵)</th>
                        <th style={{ padding: '10px 8px' }}>Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.memberBreakdown
                        .filter((m) => !m.isSeniorExempt && (`${m.title} ${m.name}`).toLowerCase().includes(bulkSearch.toLowerCase()))
                        .map((m) => {
                          const edit = bulkEdits[m.id] || { amount: '', notes: '' };
                          return (
                            <tr key={m.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                              <td style={{ padding: '8px', fontWeight: 700, color: '#0F172A' }}>
                                {m.title} {m.name}
                              </td>
                              <td style={{ padding: '8px', color: '#64748B', fontSize: 12 }}>
                                {m.joinLabel}
                              </td>
                              <td style={{ padding: '8px' }}>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={edit.amount}
                                  placeholder="0.00"
                                  onChange={(e) =>
                                    setBulkEdits((prev) => ({
                                      ...prev,
                                      [m.id]: { ...edit, amount: e.target.value },
                                    }))
                                  }
                                  style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontFamily: 'monospace' }}
                                />
                              </td>
                              <td style={{ padding: '8px' }}>
                                <input
                                  type="text"
                                  value={edit.notes}
                                  placeholder="Optional ledger ref..."
                                  onChange={(e) =>
                                    setBulkEdits((prev) => ({
                                      ...prev,
                                      [m.id]: { ...edit, notes: e.target.value },
                                    }))
                                  }
                                  style={{ width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }}
                                />
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>

                <div style={{ padding: '14px 24px', borderTop: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setShowBulkModal(false)}
                    style={{ padding: '9px 16px', borderRadius: 8, border: '1px solid #CBD5E1', background: 'white', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingBulk}
                    style={{ padding: '9px 20px', borderRadius: 8, border: 'none', background: '#0F172A', color: '#D4AF37', fontWeight: 800, cursor: 'pointer' }}
                  >
                    {savingBulk ? 'Saving Balances...' : 'Save Changes & Recalculate'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </RegistrarShell>
  );
}

function kpiCardStyle(accentColor: string): React.CSSProperties {
  return {
    background: 'white',
    borderRadius: 16,
    padding: 20,
    border: '1px solid #E2E8F0',
    borderLeft: `5px solid ${accentColor}`,
    boxShadow: '0 4px 12px rgba(0,0,0,0.03)',
  };
}
