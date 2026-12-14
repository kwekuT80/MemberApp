'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import RegistrarShell from '@/components/layout/RegistrarShell';
import PrintReportButton from '@/components/reports/PrintReportButton';
import { getWelfareArrearsDetailedReport, getWelfareBreakdownDataset } from '@/services/welfareService';
import { formatDisplayDate, isEligibleWelfareMember } from '@/lib/utils/ksji-logic';

const isExpenseCategory = (catName?: string | null) => {
  const cat = (catName || '').toLowerCase();
  return (
    cat.includes('operational') ||
    cat.includes('logistics') ||
    cat.includes('printing') ||
    cat.includes('stationery') ||
    cat.includes('bank') ||
    cat.includes('fee') ||
    cat.includes('charge')
  );
};

const fmt = (val: number) =>
  `GH₵ ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function WelfareAuditPackPage() {
  const [loading, setLoading] = useState(true);
  const [yearScope, setYearScope] = useState<'all' | number>('all');
  const [dataset, setDataset] = useState<{
    members: any[];
    contributions: any[];
    disbursements: any[];
    rates: any[];
    openingBalances: Array<{ member_id: string; opening_arrears: number; notes: string | null }>;
  }>({ members: [], contributions: [], disbursements: [], rates: [], openingBalances: [] });
  const [arrearsReport, setArrearsReport] = useState<any>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [ds, report] = await Promise.all([
          getWelfareBreakdownDataset(),
          getWelfareArrearsDetailedReport(),
        ]);
        setDataset(ds);
        setArrearsReport(report);
      } catch (err) {
        console.error('Failed to load welfare audit pack:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    dataset.contributions.forEach(c => { if (c.period_year) set.add(c.period_year); });
    dataset.disbursements.forEach(d => {
      if (d.disbursement_date) {
        const y = new Date(d.disbursement_date).getFullYear();
        if (!isNaN(y)) set.add(y);
      }
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [dataset.contributions, dataset.disbursements]);

  const yearlyReconciliation = useMemo(() => {
    return availableYears.map(yr => {
      const yrContribs = dataset.contributions.filter(c => c.period_year === yr);
      const yrDisbs = dataset.disbursements.filter(d => d.disbursement_date && new Date(d.disbursement_date).getFullYear() === yr);
      const ledgerAmt = yrContribs.filter(c => (c.reference_no || '').startsWith('LEDGER-USER-VERIFIED-')).reduce((s, c) => s + Number(c.amount || 0), 0);
      const manualAmt = yrContribs.filter(c => !(c.reference_no || '').startsWith('LEDGER-USER-VERIFIED-')).reduce((s, c) => s + Number(c.amount || 0), 0);
      const benefits = yrDisbs.filter(d => !isExpenseCategory(d.category_name)).reduce((s, d) => s + Number(d.amount || 0), 0);
      const expenses = yrDisbs.filter(d => isExpenseCategory(d.category_name)).reduce((s, d) => s + Number(d.amount || 0), 0);
      const totalCollected = ledgerAmt + manualAmt;
      const totalOutflow = benefits + expenses;
      return {
        year: yr,
        rowsCount: yrContribs.length,
        ledgerAmt,
        manualAmt,
        totalCollected,
        benefits,
        expenses,
        netChange: totalCollected - totalOutflow,
        contributors: new Set(yrContribs.map(c => c.member_id)).size,
      };
    });
  }, [availableYears, dataset.contributions, dataset.disbursements]);

  const grandTotals = useMemo(() => {
    return yearlyReconciliation.reduce(
      (acc, r) => ({
        rowsCount: acc.rowsCount + r.rowsCount,
        ledgerAmt: acc.ledgerAmt + r.ledgerAmt,
        manualAmt: acc.manualAmt + r.manualAmt,
        totalCollected: acc.totalCollected + r.totalCollected,
        benefits: acc.benefits + r.benefits,
        expenses: acc.expenses + r.expenses,
        netChange: acc.netChange + r.netChange,
      }),
      { rowsCount: 0, ledgerAmt: 0, manualAmt: 0, totalCollected: 0, benefits: 0, expenses: 0, netChange: 0 }
    );
  }, [yearlyReconciliation]);

  const scopedDisbursements = useMemo(() => {
    const list = yearScope === 'all'
      ? dataset.disbursements
      : dataset.disbursements.filter(d => d.disbursement_date && new Date(d.disbursement_date).getFullYear() === yearScope);
    return [...list].sort((a, b) => new Date(b.disbursement_date).getTime() - new Date(a.disbursement_date).getTime());
  }, [dataset.disbursements, yearScope]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { category: string; isExpense: boolean; count: number; total: number }>();
    scopedDisbursements.forEach(d => {
      const cat = d.category_name || 'Uncategorized';
      const isExp = isExpenseCategory(cat);
      if (!map.has(cat)) map.set(cat, { category: cat, isExpense: isExp, count: 0, total: 0 });
      const entry = map.get(cat)!;
      entry.count++;
      entry.total += Number(d.amount || 0);
    });
    return Array.from(map.values()).sort((a, b) => Number(a.isExpense) - Number(b.isExpense) || b.total - a.total);
  }, [scopedDisbursements]);

  const membersMeta = useMemo(() => {
    const memberMap = new Map(dataset.members.map(m => [m.id, m]));
    const activeEligible = dataset.members.filter(isEligibleWelfareMember);
    const currentYear = new Date().getFullYear();
    const seniors80 = activeEligible.filter(m => m.date_of_birth && currentYear - new Date(m.date_of_birth).getFullYear() >= 80);

    // Non-active members who still have retained historical contributions
    const retainedMap = new Map<string, { name: string; status: string; total: number }>();
    dataset.contributions.forEach(c => {
      const m = memberMap.get(c.member_id);
      if (m && !isEligibleWelfareMember(m)) {
        const name = `${m.first_name} ${m.surname}`;
        if (!retainedMap.has(m.id)) retainedMap.set(m.id, { name, status: m.status, total: 0 });
        retainedMap.get(m.id)!.total += Number(c.amount || 0);
      }
    });

    const openingList = dataset.openingBalances.map(ob => {
      const m = memberMap.get(ob.member_id);
      return {
        name: m ? `${m.first_name} ${m.surname}` : ob.member_id,
        opening_arrears: ob.opening_arrears,
        notes: ob.notes,
      };
    });

    return {
      activeCount: activeEligible.length,
      seniors80,
      retainedHistorical: Array.from(retainedMap.values()),
      openingList,
    };
  }, [dataset.members, dataset.contributions, dataset.openingBalances]);

  if (loading) {
    return (
      <RegistrarShell title="Executive Welfare Audit Pack" subtitle="Compiling multi-year welfare reconciliation statement">
        <div style={{ textAlign: 'center', padding: 48, color: '#64748B' }}>Preparing Welfare Audit Pack...</div>
      </RegistrarShell>
    );
  }

  const scopeLabel = yearScope === 'all' ? 'Multi-Year Cumulative (2022–2026)' : `Fiscal Year ${yearScope}`;

  return (
    <RegistrarShell
      title="Executive Welfare Audit Pack"
      subtitle="Official Commandery #500 Welfare Fund Financial Statement & Reconciliation Report"
    >
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '16px 0 60px', fontFamily: 'Inter, sans-serif' }}>
        {/* Navigation & Scope Controls */}
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Link href="/registrar/welfare" style={{ padding: '8px 14px', borderRadius: 8, background: 'white', border: '1px solid #CBD5E1', textDecoration: 'none', color: '#0F172A', fontWeight: 700, fontSize: 13 }}>
              ← Back to Welfare Hub
            </Link>
            <Link href="/registrar/welfare/breakdown" style={{ padding: '8px 14px', borderRadius: 8, background: '#EFF6FF', border: '1px solid #BFDBFE', textDecoration: 'none', color: '#1E40AF', fontWeight: 700, fontSize: 13 }}>
              🗓️ Jan–Dec Monthly Grid →
            </Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <select
              aria-label="Audit Scope Year"
              value={yearScope.toString()}
              onChange={e => setYearScope(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              style={{ padding: '9px 14px', borderRadius: 8, border: '1px solid #CBD5E1', fontWeight: 700, fontSize: 13, background: 'white' }}
            >
              <option value="all">All Years (2022–2026)</option>
              {[...availableYears].reverse().map(yr => (
                <option key={yr} value={yr.toString()}>Year {yr} Focus</option>
              ))}
            </select>
            <PrintReportButton />
          </div>
        </div>

        {/* Printable Document */}
        <div id="dossier-print" style={{ background: 'white', padding: '38px 46px', borderRadius: 16, border: '1px solid #E2E8F0', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
          {/* Header */}
          <div style={{ textAlign: 'center', borderBottom: '2px solid #10233F', paddingBottom: 20, marginBottom: 28 }}>
            <div style={{ fontSize: 12, fontWeight: 900, color: '#D4AF37', letterSpacing: 2, textTransform: 'uppercase' }}>
              KNIGHTS OF ST. JOHN INTERNATIONAL • COMMANDERY #500 WELFARE AUDIT PACK
            </div>
            <h1 style={{ fontSize: 25, fontWeight: 900, color: '#10233F', margin: '8px 0 4px' }}>
              Welfare Scheme Financial & Reconciliation Statement
            </h1>
            <div style={{ fontSize: 13, color: '#475569', fontWeight: 700 }}>
              Scope: {scopeLabel} • Active Eligible Roll: {membersMeta.activeCount} Brothers ({membersMeta.seniors80.length} Exempt 80+) • Audit Date: {formatDisplayDate(new Date().toISOString().split('T')[0])}
            </div>
          </div>

          {/* Section I: Multi-Year Welfare Fund Reconciliation */}
          <section style={{ marginBottom: 32 }}>
            <h2 style={sectionHeading}>I. Multi-Year Welfare Fund Cash Reconciliation (2022–2026)</h2>
            <table style={tblStyle}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  <th style={thS}>Year</th>
                  <th style={{ ...thS, textAlign: 'center' }}>Rows</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Ledger Imports</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Live / Manual</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Total Collected</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Member Benefits</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Op. Expenses</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Net Reserve Change</th>
                </tr>
              </thead>
              <tbody>
                {yearlyReconciliation.map(r => (
                  <tr key={r.year} style={{ background: yearScope === r.year ? '#EFF6FF' : 'white' }}>
                    <td style={{ ...tdS, fontWeight: 800 }}>{r.year}</td>
                    <td style={{ ...tdS, textAlign: 'center' }}>{r.rowsCount}</td>
                    <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace' }}>{fmt(r.ledgerAmt)}</td>
                    <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace' }}>{fmt(r.manualAmt)}</td>
                    <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#059669' }}>{fmt(r.totalCollected)}</td>
                    <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', color: '#B91C1C' }}>{fmt(r.benefits)}</td>
                    <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', color: '#0369A1' }}>{fmt(r.expenses)}</td>
                    <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: r.netChange >= 0 ? '#065F46' : '#991B1B' }}>{fmt(r.netChange)}</td>
                  </tr>
                ))}
                <tr style={{ background: '#0F172A', color: 'white', fontWeight: 900 }}>
                  <td style={tdS}>CUMULATIVE</td>
                  <td style={{ ...tdS, textAlign: 'center' }}>{grandTotals.rowsCount}</td>
                  <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace' }}>{fmt(grandTotals.ledgerAmt)}</td>
                  <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace' }}>{fmt(grandTotals.manualAmt)}</td>
                  <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', color: '#34D399' }}>{fmt(grandTotals.totalCollected)}</td>
                  <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', color: '#FCA5A5' }}>{fmt(grandTotals.benefits)}</td>
                  <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', color: '#7DD3FC' }}>{fmt(grandTotals.expenses)}</td>
                  <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', color: '#FBBF24' }}>{fmt(grandTotals.netChange)}</td>
                </tr>
              </tbody>
            </table>
          </section>

          {/* Section II: Membership Standing, Exemptions & FIFO Arrears */}
          {arrearsReport && (
            <section style={{ marginBottom: 32 }}>
              <h2 style={sectionHeading}>II. Subscriber Standing, 80+ Exemptions & FIFO Arrears Summary</h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 16 }}>
                <div style={miniBox}>
                  <div style={miniLbl}>Active Subscribers (&lt;3 mos arrears)</div>
                  <div style={{ ...miniVal, color: '#059669' }}>{arrearsReport.summary.activeSubscribersCount} / {arrearsReport.summary.totalMembersCount}</div>
                </div>
                <div style={miniBox}>
                  <div style={miniLbl}>Pre-2022 Opening Remaining</div>
                  <div style={{ ...miniVal, color: '#9A3412' }}>{fmt(arrearsReport.summary.totalPre2022RemainingArrears || 0)}</div>
                </div>
                <div style={miniBox}>
                  <div style={miniLbl}>2022–2025 Past Arrears</div>
                  <div style={{ ...miniVal, color: '#B91C1C' }}>{fmt(arrearsReport.summary.total2022ToLastArrears || 0)}</div>
                </div>
                <div style={miniBox}>
                  <div style={miniLbl}>Total Cumulative Arrears</div>
                  <div style={{ ...miniVal, color: '#991B1B' }}>{fmt(arrearsReport.summary.totalCumulativeArrears || 0)}</div>
                </div>
              </div>

              <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.7, background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 10, padding: '14px 18px' }}>
                <div>
                  <strong>• Active 80+ Senior Exempt Brothers ({membersMeta.seniors80.length}):</strong>{' '}
                  {membersMeta.seniors80.length > 0
                    ? membersMeta.seniors80.map(s => `${s.first_name} ${s.surname}`).join(', ')
                    : 'None'}
                </div>
                <div>
                  <strong>• Retained Historical Dismissed Contributors ({membersMeta.retainedHistorical.length}):</strong>{' '}
                  {membersMeta.retainedHistorical.length > 0
                    ? membersMeta.retainedHistorical.map(r => `${r.name} (${fmt(r.total)})`).join(', ')
                    : 'None'}
                </div>
                <div>
                  <strong>• Pre-2022 Opening Balances Anchored ({membersMeta.openingList.length}):</strong>{' '}
                  {membersMeta.openingList.length > 0
                    ? membersMeta.openingList.map(o => `${o.name}: ${fmt(o.opening_arrears)}${o.notes ? ` [${o.notes}]` : ''}`).join('; ')
                    : 'None'}
                </div>
              </div>
            </section>
          )}

          {/* Section III: Itemized Outflows */}
          <section style={{ marginBottom: 32 }}>
            <h2 style={sectionHeading}>III. Outflows Breakdown & Itemized Ledger ({scopeLabel})</h2>
            <table style={{ ...tblStyle, marginBottom: 16 }}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  <th style={thS}>Outflow Category</th>
                  <th style={{ ...thS, textAlign: 'center' }}>Stream Type</th>
                  <th style={{ ...thS, textAlign: 'center' }}>Entries</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Total Amount</th>
                </tr>
              </thead>
              <tbody>
                {categoryBreakdown.map(c => (
                  <tr key={c.category}>
                    <td style={{ ...tdS, fontWeight: 700 }}>{c.category}</td>
                    <td style={{ ...tdS, textAlign: 'center' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 100, background: c.isExpense ? '#E0F2FE' : '#FEE2E2', color: c.isExpense ? '#0369A1' : '#991B1B' }}>
                        {c.isExpense ? 'Operational Expense' : 'Constitutional Benefit'}
                      </span>
                    </td>
                    <td style={{ ...tdS, textAlign: 'center' }}>{c.count}</td>
                    <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', fontWeight: 800 }}>{fmt(c.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <table style={tblStyle}>
              <thead>
                <tr style={{ background: '#F8FAFC' }}>
                  <th style={thS}>Date</th>
                  <th style={thS}>Beneficiary / Entity</th>
                  <th style={thS}>Category</th>
                  <th style={thS}>Notes</th>
                  <th style={{ ...thS, textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {scopedDisbursements.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ ...tdS, textAlign: 'center', color: '#94A3B8' }}>No disbursements recorded for this scope.</td>
                  </tr>
                ) : (
                  scopedDisbursements.map((d, idx) => {
                    const isExp = isExpenseCategory(d.category_name);
                    const benName = isExp || !d.members ? 'Commandery Welfare Operational Account' : `${d.members.first_name} ${d.members.surname}`;
                    return (
                      <tr key={d.id || idx}>
                        <td style={{ ...tdS, whiteSpace: 'nowrap' }}>{formatDisplayDate(d.disbursement_date)}</td>
                        <td style={{ ...tdS, fontWeight: 700 }}>{benName}</td>
                        <td style={tdS}>{d.category_name}</td>
                        <td style={{ ...tdS, color: '#64748B', fontSize: 12 }}>{d.notes || 'Chairman offline resolution'}</td>
                        <td style={{ ...tdS, textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: isExp ? '#0369A1' : '#B91C1C' }}>{fmt(Number(d.amount || 0))}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </section>

          {/* Section IV: Audit Sign-Off */}
          <section style={{ marginTop: 40, borderTop: '1px solid #CBD5E1', paddingTop: 24 }}>
            <h2 style={sectionHeading}>IV. Verification & Officer Attestation</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 24, marginTop: 24 }}>
              <div>
                <div style={{ borderBottom: '1px solid #475569', height: 32 }} />
                <div style={{ fontSize: 12, fontWeight: 800, marginTop: 6, color: '#0F172A' }}>Welfare Treasurer</div>
                <div style={{ fontSize: 11, color: '#64748B' }}>Prepared & Reconciled</div>
              </div>
              <div>
                <div style={{ borderBottom: '1px solid #475569', height: 32 }} />
                <div style={{ fontSize: 12, fontWeight: 800, marginTop: 6, color: '#0F172A' }}>Financial Secretary / Registrar</div>
                <div style={{ fontSize: 11, color: '#64748B' }}>Verified Against Commandery Roll</div>
              </div>
              <div>
                <div style={{ borderBottom: '1px solid #475569', height: 32 }} />
                <div style={{ fontSize: 12, fontWeight: 800, marginTop: 6, color: '#0F172A' }}>Worthy President / Chairman BOT</div>
                <div style={{ fontSize: 11, color: '#64748B' }}>Approved for Commandery Archive</div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </RegistrarShell>
  );
}

const sectionHeading: React.CSSProperties = {
  fontSize: 14,
  fontWeight: 900,
  color: '#10233F',
  textTransform: 'uppercase',
  letterSpacing: 0.8,
  margin: '0 0 12px',
};

const tblStyle: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
  border: '1px solid #CBD5E1',
};

const thS: React.CSSProperties = {
  padding: '9px 10px',
  borderBottom: '1px solid #CBD5E1',
  textAlign: 'left',
  fontSize: 11.5,
  fontWeight: 800,
  color: '#334155',
};

const tdS: React.CSSProperties = {
  padding: '8px 10px',
  borderBottom: '1px solid #E2E8F0',
};

const miniBox: React.CSSProperties = {
  background: '#F8FAFC',
  border: '1px solid #E2E8F0',
  borderRadius: 10,
  padding: '12px 14px',
};

const miniLbl: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 800,
  color: '#64748B',
  textTransform: 'uppercase',
};

const miniVal: React.CSSProperties = {
  fontSize: 18,
  fontWeight: 900,
  marginTop: 4,
  fontFamily: 'monospace',
};
