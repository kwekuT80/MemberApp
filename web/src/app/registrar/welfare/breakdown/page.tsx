'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import RegistrarShell from '@/components/layout/RegistrarShell';
import PrintReportButton from '@/components/reports/PrintReportButton';
import { getWelfareBreakdownDataset } from '@/services/welfareService';
import { formatDisplayDate, isEligibleWelfareMember } from '@/lib/utils/ksji-logic';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

function resolveContributionMonth(c: any): number {
  // For historical 2022-2025 unreferenced monthly rows (e.g., manual backfills tagged period_month=8),
  // derive the visual calendar month from payment_date so Jan-Dec columns remain accurate.
  if (
    c.period_year &&
    c.period_year < 2026 &&
    !(c.reference_no || '').startsWith('LEDGER-USER-VERIFIED-') &&
    Number(c.amount || 0) <= 25 &&
    c.payment_date
  ) {
    const dt = new Date(c.payment_date);
    if (!isNaN(dt.getTime())) return dt.getMonth() + 1;
  }
  if (c.period_month && c.period_month >= 1 && c.period_month <= 12) {
    return c.period_month;
  }
  if (c.payment_date) {
    const dt = new Date(c.payment_date);
    if (!isNaN(dt.getTime())) return dt.getMonth() + 1;
  }
  return 1;
}

function resolveReceiptYearMonth(c: any): { year: number; month: number } {
  const isoMatch = String(c.payment_date || '').match(/^(\d{4})-(\d{2})/);
  if (isoMatch) {
    return { year: Number(isoMatch[1]), month: Number(isoMatch[2]) };
  }
  if (c.payment_date) {
    const dt = new Date(c.payment_date);
    if (!isNaN(dt.getTime())) {
      return { year: dt.getFullYear(), month: dt.getMonth() + 1 };
    }
  }
  return {
    year: Number(c.period_year || new Date().getFullYear()),
    month: resolveContributionMonth(c),
  };
}

const fmt = (val: number) =>
  `GH₵ ${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function WelfareBreakdownContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tabParam = searchParams.get('tab');
  const yearParam = searchParams.get('year');

  const [loading, setLoading] = useState(true);
  const [members, setMembers] = useState<any[]>([]);
  const [contributions, setContributions] = useState<any[]>([]);
  const [disbursements, setDisbursements] = useState<any[]>([]);
  const [rates, setRates] = useState<any[]>([]);

  const [activeTab, setActiveTab] = useState<'grid' | 'cashflow'>(tabParam === 'cashflow' ? 'cashflow' : 'grid');
  const [cashflowBasis, setCashflowBasis] = useState<'receipt_date' | 'period_covered'>('receipt_date');
  const [selectedYear, setSelectedYear] = useState<number>(
    yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : new Date().getFullYear()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [gridFilter, setGridFilter] = useState<'all' | 'paid' | 'unpaid' | 'exempt'>('all');
  const [expandedMonth, setExpandedMonth] = useState<number | null>(null);

  useEffect(() => {
    setActiveTab(tabParam === 'cashflow' ? 'cashflow' : 'grid');
    if (yearParam && /^\d{4}$/.test(yearParam)) {
      setSelectedYear(Number(yearParam));
    }
  }, [tabParam, yearParam]);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const ds = await getWelfareBreakdownDataset();
        setMembers(ds.members);
        setContributions(ds.contributions);
        setDisbursements(ds.disbursements);
        setRates(ds.rates);
      } catch (err) {
        console.error('Failed to load welfare breakdown dataset:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const updateUrl = (nextTab: 'grid' | 'cashflow', nextYear: number) => {
    setActiveTab(nextTab);
    setSelectedYear(nextYear);
    setExpandedMonth(null);
    const params = new URLSearchParams();
    params.set('tab', nextTab);
    params.set('year', nextYear.toString());
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  const availableYears = useMemo(() => {
    const set = new Set<number>();
    contributions.forEach(c => {
      if (cashflowBasis === 'receipt_date' && activeTab === 'cashflow') {
        const rc = resolveReceiptYearMonth(c);
        if (rc.year) set.add(rc.year);
      } else if (c.period_year) {
        set.add(c.period_year);
      }
    });
    disbursements.forEach(d => {
      if (d.disbursement_date) {
        const y = new Date(d.disbursement_date).getFullYear();
        if (!isNaN(y)) set.add(y);
      }
    });
    if (set.size === 0) set.add(new Date().getFullYear());
    return Array.from(set).sort((a, b) => b - a);
  }, [contributions, disbursements, cashflowBasis, activeTab]);

  const ratesMap = useMemo(() => {
    const map = new Map<number, number>();
    rates.forEach(r => map.set(r.year, Number(r.monthly_rate || 25)));
    return map;
  }, [rates]);

  const membersMap = useMemo(() => {
    const map = new Map<string, any>();
    members.forEach(m => map.set(m.id, m));
    return map;
  }, [members]);

  // Tab 1: Member Jan–Dec Grid for selectedYear
  const gridData = useMemo(() => {
    const yearContribs = contributions.filter(c => c.period_year === selectedYear);
    const byMember = new Map<string, { months: Record<number, number>; total: number; ledgerTotal: number; manualTotal: number }>();

    yearContribs.forEach(c => {
      if (!c.member_id) return;
      if (!byMember.has(c.member_id)) {
        byMember.set(c.member_id, { months: {}, total: 0, ledgerTotal: 0, manualTotal: 0 });
      }
      const entry = byMember.get(c.member_id)!;
      const mo = resolveContributionMonth(c);
      const amt = Number(c.amount || 0);
      entry.months[mo] = (entry.months[mo] || 0) + amt;
      entry.total += amt;
      if ((c.reference_no || '').startsWith('LEDGER-USER-VERIFIED-')) {
        entry.ledgerTotal += amt;
      } else {
        entry.manualTotal += amt;
      }
    });

    // Include all active eligible members + any historical member who paid in selectedYear
    const rowMembers = members.filter(m => isEligibleWelfareMember(m) || byMember.has(m.id));
    rowMembers.sort((a, b) => {
      const sA = `${a.surname || ''} ${a.first_name || ''}`.toLowerCase();
      const sB = `${b.surname || ''} ${b.first_name || ''}`.toLowerCase();
      return sA.localeCompare(sB);
    });

    const rows = rowMembers.map(m => {
      const birthYear = m.date_of_birth ? new Date(m.date_of_birth).getFullYear() : null;
      const isSeniorExempt = Boolean(
        isEligibleWelfareMember(m) && birthYear && !isNaN(birthYear) && (selectedYear - birthYear >= 80)
      );
      const ledger = byMember.get(m.id) || { months: {}, total: 0, ledgerTotal: 0, manualTotal: 0 };
      const fullName = `${m.title ? m.title + ' ' : ''}${m.first_name || ''} ${m.other_names ? m.other_names + ' ' : ''}${m.surname || ''}`.replace(/\s+/g, ' ').trim();
      return {
        id: m.id,
        name: fullName,
        status: m.status || 'Active',
        isActiveEligible: isEligibleWelfareMember(m),
        isSeniorExempt,
        months: ledger.months,
        total: ledger.total,
        ledgerTotal: ledger.ledgerTotal,
        manualTotal: ledger.manualTotal,
      };
    });

    const columnTotals: Record<number, number> = {};
    for (let mo = 1; mo <= 12; mo++) columnTotals[mo] = 0;
    let grandTotal = 0;
    let ledgerGrand = 0;
    let manualGrand = 0;
    let contributorsCount = 0;

    rows.forEach(r => {
      if (r.total > 0) contributorsCount++;
      grandTotal += r.total;
      ledgerGrand += r.ledgerTotal;
      manualGrand += r.manualTotal;
      for (let mo = 1; mo <= 12; mo++) {
        columnTotals[mo] += r.months[mo] || 0;
      }
    });

    return { rows, columnTotals, grandTotal, ledgerGrand, manualGrand, contributorsCount };
  }, [members, contributions, selectedYear]);

  const filteredGridRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return gridData.rows.filter(r => {
      if (gridFilter === 'paid' && r.total <= 0) return false;
      if (gridFilter === 'unpaid' && (r.total > 0 || r.isSeniorExempt || !r.isActiveEligible)) return false;
      if (gridFilter === 'exempt' && !r.isSeniorExempt) return false;
      if (q && !r.name.toLowerCase().includes(q) && !r.status.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [gridData.rows, gridFilter, searchQuery]);

  // Tab 2: Yearly Summary & 12-Month Cashflow
  const yearlyStats = useMemo(() => {
    return availableYears.map(yr => {
      const yrContribs = contributions.filter(c =>
        cashflowBasis === 'receipt_date'
          ? resolveReceiptYearMonth(c).year === yr
          : c.period_year === yr
      );
      const yrDisbs = disbursements.filter(d => d.disbursement_date && new Date(d.disbursement_date).getFullYear() === yr);
      const totalCollected = yrContribs.reduce((s, c) => s + Number(c.amount || 0), 0);
      const benefitsPaid = yrDisbs.filter(d => !isExpenseCategory(d.category_name)).reduce((s, d) => s + Number(d.amount || 0), 0);
      const expensesPaid = yrDisbs.filter(d => isExpenseCategory(d.category_name)).reduce((s, d) => s + Number(d.amount || 0), 0);
      const totalDisbursed = benefitsPaid + expensesPaid;
      const contributors = new Set(yrContribs.map(c => c.member_id)).size;
      return {
        year: yr,
        monthlyRate: ratesMap.get(yr) ?? 25,
        totalCollected,
        benefitsPaid,
        expensesPaid,
        totalDisbursed,
        netGrowth: totalCollected - totalDisbursed,
        contributors,
        rowCount: yrContribs.length,
      };
    });
  }, [availableYears, contributions, disbursements, ratesMap, cashflowBasis]);

  const cashflowMonthly = useMemo(() => {
    const yrContribs = contributions.filter(c =>
      cashflowBasis === 'receipt_date'
        ? resolveReceiptYearMonth(c).year === selectedYear
        : c.period_year === selectedYear
    );
    const yrDisbs = disbursements.filter(d => d.disbursement_date && new Date(d.disbursement_date).getFullYear() === selectedYear);

    const months = MONTH_NAMES.map((monthName, idx) => {
      const monthNum = idx + 1;
      const mContribs = yrContribs.filter(c =>
        cashflowBasis === 'receipt_date'
          ? resolveReceiptYearMonth(c).month === monthNum
          : resolveContributionMonth(c) === monthNum
      );
      const mDisbs = yrDisbs.filter(d => {
        const dt = new Date(d.disbursement_date);
        return !isNaN(dt.getTime()) && dt.getMonth() + 1 === monthNum;
      });
      const collected = mContribs.reduce((s, c) => s + Number(c.amount || 0), 0);
      const benefits = mDisbs.filter(d => !isExpenseCategory(d.category_name)).reduce((s, d) => s + Number(d.amount || 0), 0);
      const expenses = mDisbs.filter(d => isExpenseCategory(d.category_name)).reduce((s, d) => s + Number(d.amount || 0), 0);
      const contributors = new Set(mContribs.map(c => c.member_id)).size;
      return {
        monthNum,
        monthName,
        collected,
        benefits,
        expenses,
        disbursed: benefits + expenses,
        net: collected - (benefits + expenses),
        contributors,
        contributions: mContribs,
        disbursements: mDisbs,
      };
    });

    const totalCollected = months.reduce((s, m) => s + m.collected, 0);
    const totalBenefits = months.reduce((s, m) => s + m.benefits, 0);
    const totalExpenses = months.reduce((s, m) => s + m.expenses, 0);
    return { months, totalCollected, totalBenefits, totalExpenses };
  }, [contributions, disbursements, selectedYear]);

  const exportGridCSV = () => {
    const headers = ['#', 'Brother', 'Status', ...SHORT_MONTHS, `${selectedYear} Total (GHc)`];
    const rows = filteredGridRows.map((r, i) => [
      i + 1,
      `"${r.name}"`,
      r.isSeniorExempt ? '80+ Exempt' : r.status,
      ...Array.from({ length: 12 }, (_, idx) => r.months[idx + 1] || 0),
      r.total.toFixed(2),
    ]);
    const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csv));
    link.setAttribute('download', `welfare_jan_dec_grid_${selectedYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const monthlyRate = ratesMap.get(selectedYear) ?? 25;

  return (
    <RegistrarShell
      title="Welfare Jan–Dec Monthly Grid & Cashflow"
      subtitle="Physical-book aligned Jan–Dec member ledger matrix and yearly welfare fund cashflow"
    >
      <div style={{ padding: '20px 0 60px', fontFamily: 'Inter, sans-serif' }}>
        {/* Top Action Bar */}
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Link href="/registrar/welfare" style={{ padding: '8px 14px', borderRadius: 8, background: 'white', border: '1px solid #CBD5E1', textDecoration: 'none', color: '#0F172A', fontWeight: 700, fontSize: 13 }}>
              ← Back to Welfare Hub
            </Link>
            <Link href="/registrar/welfare/audit-pack" style={{ padding: '8px 14px', borderRadius: 8, background: '#FFFBEB', border: '1px solid #FDE68A', textDecoration: 'none', color: '#92400E', fontWeight: 800, fontSize: 13 }}>
              📑 Executive Audit Pack →
            </Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {activeTab === 'grid' && (
              <button
                type="button"
                onClick={exportGridCSV}
                style={{ padding: '10px 16px', borderRadius: 10, border: '1px solid #CBD5E1', background: 'white', fontWeight: 700, fontSize: 13, cursor: 'pointer', color: '#0F172A' }}
              >
                📥 Export {selectedYear} Grid CSV
              </button>
            )}
            <PrintReportButton />
          </div>
        </div>

        {/* View Tabs + Year Selector */}
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 20, borderBottom: '1px solid #E2E8F0', paddingBottom: 14 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={() => updateUrl('grid', selectedYear)}
              style={{
                padding: '10px 18px',
                borderRadius: 10,
                border: 'none',
                fontWeight: 800,
                fontSize: 13,
                cursor: 'pointer',
                background: activeTab === 'grid' ? '#0F172A' : '#F1F5F9',
                color: activeTab === 'grid' ? '#FFFFFF' : '#475569',
              }}
            >
              🗓️ Member Jan–Dec Grid
            </button>
            <button
              onClick={() => updateUrl('cashflow', selectedYear)}
              style={{
                padding: '10px 18px',
                borderRadius: 10,
                border: 'none',
                fontWeight: 800,
                fontSize: 13,
                cursor: 'pointer',
                background: activeTab === 'cashflow' ? '#0F172A' : '#F1F5F9',
                color: activeTab === 'cashflow' ? '#FFFFFF' : '#475569',
              }}
            >
              📅 Multi-Year & Monthly Cashflow
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Fiscal Year:</span>
            {availableYears.map(yr => (
              <button
                key={yr}
                onClick={() => updateUrl(activeTab, yr)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 8,
                  border: yr === selectedYear ? '2px solid #0F172A' : '1px solid #CBD5E1',
                  background: yr === selectedYear ? '#0F172A' : 'white',
                  color: yr === selectedYear ? 'white' : '#334155',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                {yr}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div style={{ background: 'white', borderRadius: 16, padding: 48, textAlign: 'center', color: '#64748B', border: '1px solid #E2E8F0' }}>
            Loading complete 2022–2026 welfare matrix...
          </div>
        ) : activeTab === 'grid' ? (
          <div id="dossier-print">
            {/* Summary Banner */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16, marginBottom: 20 }}>
              <div style={{ background: 'white', borderRadius: 14, padding: 18, border: '1px solid #E2E8F0', borderLeft: '4px solid #059669' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>{selectedYear} Total Collected</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#059669', marginTop: 4, fontFamily: 'monospace' }}>{fmt(gridData.grandTotal)}</div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{gridData.contributorsCount} contributing brothers</div>
              </div>
              <div style={{ background: 'white', borderRadius: 14, padding: 18, border: '1px solid #E2E8F0', borderLeft: '4px solid #2563EB' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Ledger Import Stream</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#1E40AF', marginTop: 4, fontFamily: 'monospace' }}>{fmt(gridData.ledgerGrand)}</div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>Verified notebook entries</div>
              </div>
              <div style={{ background: 'white', borderRadius: 14, padding: 18, border: '1px solid #E2E8F0', borderLeft: '4px solid #D97706' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>Live / Manual Receipts</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#B45309', marginTop: 4, fontFamily: 'monospace' }}>{fmt(gridData.manualGrand)}</div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>Direct treasurer & post-import entries</div>
              </div>
              <div style={{ background: 'white', borderRadius: 14, padding: 18, border: '1px solid #E2E8F0', borderLeft: '4px solid #0F172A' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#64748B', textTransform: 'uppercase' }}>{selectedYear} Welfare Rate</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: '#0F172A', marginTop: 4, fontFamily: 'monospace' }}>{fmt(monthlyRate)}/mo</div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{fmt(monthlyRate * 12)} annual target</div>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
              <input
                type="text"
                placeholder="🔍 Search brother name or status..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ padding: '10px 14px', borderRadius: 8, border: '1px solid #CBD5E1', width: 280, fontSize: 13 }}
              />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[
                  { key: 'all', label: `All (${gridData.rows.length})` },
                  { key: 'paid', label: `Paid > 0 (${gridData.contributorsCount})` },
                  { key: 'unpaid', label: 'Zero Paid (Non-Exempt)' },
                  { key: 'exempt', label: '80+ Exempt' },
                ].map(f => (
                  <button
                    key={f.key}
                    onClick={() => setGridFilter(f.key as any)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid #CBD5E1',
                      background: gridFilter === f.key ? '#10233F' : 'white',
                      color: gridFilter === f.key ? 'white' : '#475569',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Jan–Dec Spreadsheet Grid */}
            <div style={{ background: 'white', borderRadius: 16, border: '1px solid #E2E8F0', overflowX: 'auto', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 980 }}>
                <thead>
                  <tr style={{ background: '#0F172A', color: 'white', textAlign: 'center' }}>
                    <th style={{ padding: '12px 10px', textAlign: 'left', width: 36 }}>#</th>
                    <th style={{ padding: '12px 12px', textAlign: 'left', minWidth: 210, position: 'sticky', left: 0, background: '#0F172A', zIndex: 2 }}>
                      {selectedYear} Member
                    </th>
                    {SHORT_MONTHS.map((m, idx) => (
                      <th
                        key={m}
                        style={{
                          padding: '12px 6px',
                          borderLeft: idx === 4 ? '2px solid #F59E0B' : '1px solid #334155',
                          minWidth: 54,
                        }}
                      >
                        {m.toUpperCase()}
                      </th>
                    ))}
                    <th style={{ padding: '12px 12px', textAlign: 'right', borderLeft: '2px solid #334155', minWidth: 96 }}>TOTAL</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGridRows.map((row, i) => (
                    <tr
                      key={row.id}
                      style={{
                        borderBottom: '1px solid #F1F5F9',
                        background: row.isSeniorExempt ? '#F8FAFC' : i % 2 === 0 ? '#FFFFFF' : '#FCFDFF',
                      }}
                    >
                      <td style={{ padding: '9px 10px', color: '#94A3B8', fontWeight: 700 }}>{i + 1}</td>
                      <td style={{ padding: '9px 12px', fontWeight: 700, color: '#0F172A', position: 'sticky', left: 0, background: row.isSeniorExempt ? '#F8FAFC' : i % 2 === 0 ? '#FFFFFF' : '#FCFDFF', zIndex: 1 }}>
                        <div>{row.name}</div>
                        {row.isSeniorExempt && (
                          <span style={{ fontSize: 10, background: '#EDE9FE', color: '#5B21B6', padding: '1px 6px', borderRadius: 4, fontWeight: 800 }}>
                            80+ EXEMPT
                          </span>
                        )}
                        {!row.isActiveEligible && (
                          <span style={{ fontSize: 10, background: '#FEF3C7', color: '#92400E', padding: '1px 6px', borderRadius: 4, fontWeight: 800 }}>
                            {row.status.toUpperCase()} (ARCHIVED)
                          </span>
                        )}
                      </td>
                      {SHORT_MONTHS.map((_, idx) => {
                        const val = row.months[idx + 1] || 0;
                        const isFull = val >= monthlyRate;
                        return (
                          <td
                            key={idx}
                            style={{
                              padding: '8px 4px',
                              textAlign: 'center',
                              fontFamily: 'monospace',
                              borderLeft: idx === 4 ? '2px solid #FDE68A' : '1px solid #F1F5F9',
                              fontWeight: val > 0 ? 800 : 400,
                              color: val > 0 ? (isFull ? '#065F46' : '#B45309') : '#CBD5E1',
                              background: val > 0 ? (isFull ? '#ECFDF5' : '#FFFBEB') : 'transparent',
                            }}
                          >
                            {val > 0 ? (Number.isInteger(val) ? val : val.toFixed(2)) : '—'}
                          </td>
                        );
                      })}
                      <td style={{ padding: '9px 12px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 900, borderLeft: '2px solid #E2E8F0', color: row.total > 0 ? '#059669' : '#94A3B8' }}>
                        {fmt(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr style={{ background: '#F8FAFC', borderTop: '2px solid #CBD5E1', fontWeight: 900 }}>
                    <td colSpan={2} style={{ padding: '12px', color: '#0F172A' }}>
                      MONTHLY COLLECTIONS ({selectedYear} ALL ROWS)
                    </td>
                    {SHORT_MONTHS.map((_, idx) => (
                      <td
                        key={idx}
                        style={{
                          padding: '12px 4px',
                          textAlign: 'center',
                          fontFamily: 'monospace',
                          borderLeft: idx === 4 ? '2px solid #F59E0B' : '1px solid #E2E8F0',
                          color: '#0F172A',
                        }}
                      >
                        {(gridData.columnTotals[idx + 1] || 0).toLocaleString('en-US')}
                      </td>
                    ))}
                    <td style={{ padding: '12px', textAlign: 'right', fontFamily: 'monospace', borderLeft: '2px solid #CBD5E1', color: '#059669', fontSize: 13 }}>
                      {fmt(gridData.grandTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ) : (
          /* Tab 2: Multi-Year & 12-Month Cashflow Breakdown */
          <div id="dossier-print">
            {/* Basis Toggle Banner */}
            <div style={{ background: 'white', borderRadius: 16, padding: '16px 24px', border: '1px solid #E2E8F0', marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A' }}>
                  Accounting Basis for Cashflow Figures
                </div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                  {cashflowBasis === 'receipt_date'
                    ? 'Grouping inflows by actual Cash Receipt Date (payment_date), including arrears & advance receipts.'
                    : 'Grouping inflows by Coverage Period (period_year / period_month) settled in the Welfare ledger.'}
                </div>
              </div>
              <div style={{ display: 'inline-flex', background: '#F1F5F9', padding: 4, borderRadius: 10, border: '1px solid #CBD5E1', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => { setCashflowBasis('receipt_date'); setExpandedMonth(null); }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 7,
                    border: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: cashflowBasis === 'receipt_date' ? '#0F172A' : 'transparent',
                    color: cashflowBasis === 'receipt_date' ? '#FDE047' : '#475569',
                  }}
                >
                  💵 Cash Receipt Date
                </button>
                <button
                  type="button"
                  onClick={() => { setCashflowBasis('period_covered'); setExpandedMonth(null); }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 7,
                    border: 0,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: cashflowBasis === 'period_covered' ? '#0F172A' : 'transparent',
                    color: cashflowBasis === 'period_covered' ? '#FDE047' : '#475569',
                  }}
                >
                  📅 Period Covered
                </button>
              </div>
            </div>

            <div style={{ background: 'white', borderRadius: 16, padding: 24, border: '1px solid #E2E8F0', marginBottom: 24, boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
              <h3 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                🏛️ Multi-Year Welfare Cashflow Summary ({cashflowBasis === 'receipt_date' ? 'By Cash Receipt Date' : 'By Period Covered'})
              </h3>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#F1F5F9', textAlign: 'left', color: '#334155' }}>
                      <th style={{ padding: '10px 14px' }}>Fiscal Year</th>
                      <th style={{ padding: '10px 14px' }}>Rate/Mo</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Contributions</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Member Benefits</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Operational Exp.</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Net Growth</th>
                      <th style={{ padding: '10px 14px', textAlign: 'center' }}>Contributors</th>
                      <th style={{ padding: '10px 14px', textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yearlyStats.map(s => (
                      <tr key={s.year} style={{ borderBottom: '1px solid #E2E8F0', background: s.year === selectedYear ? '#EFF6FF' : 'white' }}>
                        <td style={{ padding: '10px 14px', fontWeight: 800 }}>{s.year}</td>
                        <td style={{ padding: '10px 14px', fontFamily: 'monospace' }}>{fmt(s.monthlyRate)}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#059669' }}>{fmt(s.totalCollected)}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#B91C1C' }}>{fmt(s.benefitsPaid)}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#0369A1' }}>{fmt(s.expensesPaid)}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 900, color: s.netGrowth >= 0 ? '#065F46' : '#991B1B' }}>{fmt(s.netGrowth)}</td>
                        <td style={{ padding: '10px 14px', textAlign: 'center' }}>{s.contributors} brothers ({s.rowCount} rows)</td>
                        <td style={{ padding: '10px 14px', textAlign: 'center', display: 'flex', justifyContent: 'center', gap: 6 }}>
                          <button
                            onClick={() => updateUrl('cashflow', s.year)}
                            style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: s.year === selectedYear ? '#0F172A' : '#F8FAFC', color: s.year === selectedYear ? 'white' : '#334155', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                          >
                            Cashflow
                          </button>
                          <button
                            onClick={() => updateUrl('grid', s.year)}
                            style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #CBD5E1', background: '#ECFDF5', color: '#065F46', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}
                          >
                            Jan–Dec Grid
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Selected Year Monthly Cashflow Table */}
            <div style={{ background: 'white', borderRadius: 16, padding: 24, border: '1px solid #E2E8F0', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>📅 {selectedYear} Monthly Welfare Cashflow Matrix</h3>
                  <div style={{ fontSize: 13, color: '#64748B', marginTop: 4 }}>
                    Collected: <strong style={{ color: '#059669' }}>{fmt(cashflowMonthly.totalCollected)}</strong> • Benefits: <strong style={{ color: '#B91C1C' }}>{fmt(cashflowMonthly.totalBenefits)}</strong> • Expenses: <strong style={{ color: '#0369A1' }}>{fmt(cashflowMonthly.totalExpenses)}</strong>
                  </div>
                </div>
                <span style={{ fontSize: 12, color: '#64748B', fontStyle: 'italic' }}>Click any month row to inspect itemized transactions</span>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#F1F5F9', textAlign: 'left', color: '#334155' }}>
                      <th style={{ padding: '10px 14px' }}>Month</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Inflows (Collected)</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Benefits Paid</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Admin Expenses</th>
                      <th style={{ padding: '10px 14px', textAlign: 'right' }}>Net Monthly Balance</th>
                      <th style={{ padding: '10px 14px', textAlign: 'center' }}>Contributors</th>
                      <th style={{ padding: '10px 14px', textAlign: 'center' }}>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cashflowMonthly.months.map(m => {
                      const isExpanded = expandedMonth === m.monthNum;
                      return (
                        <React.Fragment key={m.monthNum}>
                          <tr
                            onClick={() => setExpandedMonth(isExpanded ? null : m.monthNum)}
                            style={{ borderBottom: '1px solid #E2E8F0', background: isExpanded ? '#EFF6FF' : 'white', cursor: 'pointer' }}
                          >
                            <td style={{ padding: '10px 14px', fontWeight: 700 }}>{m.monthName}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: m.collected > 0 ? '#059669' : '#94A3B8' }}>{fmt(m.collected)}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: m.benefits > 0 ? '#B91C1C' : '#94A3B8' }}>{fmt(m.benefits)}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: m.expenses > 0 ? '#0369A1' : '#94A3B8' }}>{fmt(m.expenses)}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: m.net >= 0 ? '#065F46' : '#991B1B' }}>{fmt(m.net)}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'center' }}>{m.contributors > 0 ? `${m.contributors} brothers` : '—'}</td>
                            <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: isExpanded ? '#1E40AF' : '#64748B' }}>
                              {isExpanded ? '▲ Hide' : `▼ View (${m.contributions.length + m.disbursements.length})`}
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr style={{ background: '#F8FAFC' }}>
                              <td colSpan={7} style={{ padding: '16px 24px', borderBottom: '2px solid #CBD5E1' }}>
                                {m.contributions.length === 0 && m.disbursements.length === 0 ? (
                                  <div style={{ textAlign: 'center', color: '#94A3B8', padding: 12 }}>No transactions in {m.monthName} {selectedYear}.</div>
                                ) : (
                                  <div style={{ display: 'grid', gap: 16 }}>
                                    {m.contributions.length > 0 && (
                                      <div>
                                        <div style={{ fontSize: 12, fontWeight: 800, color: '#065F46', marginBottom: 6 }}>Member Inflows ({m.contributions.length})</div>
                                        <table style={{ width: '100%', borderCollapse: 'collapse', background: 'white', border: '1px solid #E2E8F0', fontSize: 12 }}>
                                          <thead>
                                            <tr style={{ background: '#F1F5F9', textAlign: 'left' }}>
                                              <th style={{ padding: '6px 10px' }}>Date</th>
                                              <th style={{ padding: '6px 10px' }}>Brother</th>
                                              <th style={{ padding: '6px 10px' }}>Period Settled</th>
                                              <th style={{ padding: '6px 10px' }}>Method / Reference</th>
                                              <th style={{ padding: '6px 10px', textAlign: 'right' }}>Amount</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {m.contributions.map((c, idx) => {
                                              const mem = membersMap.get(c.member_id);
                                              const memName = mem ? `${mem.title ? mem.title + ' ' : ''}${mem.first_name} ${mem.surname}` : 'Unknown';
                                              const pMo = c.period_month >= 1 && c.period_month <= 12 ? SHORT_MONTHS[c.period_month - 1] : '';
                                              const periodTag = c.period_year ? `${pMo ? pMo + ' ' : ''}${c.period_year}` : '—';
                                              return (
                                                <tr key={c.id || idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                                  <td style={{ padding: '6px 10px' }}>{formatDisplayDate(c.payment_date)}</td>
                                                  <td style={{ padding: '6px 10px', fontWeight: 700 }}>{memName}</td>
                                                  <td style={{ padding: '6px 10px', color: c.period_year !== selectedYear ? '#B45309' : '#475569', fontWeight: c.period_year !== selectedYear ? 700 : 500 }}>{periodTag}</td>
                                                  <td style={{ padding: '6px 10px', color: '#64748B' }}>{c.payment_method?.toUpperCase()} • {c.reference_no || 'Manual'}</td>
                                                  <td style={{ padding: '6px 10px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#059669' }}>{fmt(Number(c.amount || 0))}</td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                    {m.disbursements.length > 0 && (
                                      <div>
                                        <div style={{ fontSize: 12, fontWeight: 800, color: '#991B1B', marginBottom: 6 }}>Outflows & Benefit Payouts ({m.disbursements.length})</div>
                                        <table style={{ width: '100%', borderCollapse: 'collapse', background: 'white', border: '1px solid #E2E8F0', fontSize: 12 }}>
                                          <thead>
                                            <tr style={{ background: '#F1F5F9', textAlign: 'left' }}>
                                              <th style={{ padding: '6px 10px' }}>Date</th>
                                              <th style={{ padding: '6px 10px' }}>Beneficiary</th>
                                              <th style={{ padding: '6px 10px' }}>Category & Notes</th>
                                              <th style={{ padding: '6px 10px', textAlign: 'right' }}>Payout</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {m.disbursements.map((d, idx) => {
                                              const isExp = isExpenseCategory(d.category_name);
                                              const benName = isExp || !d.members ? 'Commandery Welfare Operational Account' : `${d.members.first_name} ${d.members.surname}`;
                                              return (
                                                <tr key={d.id || idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                                  <td style={{ padding: '6px 10px' }}>{formatDisplayDate(d.disbursement_date)}</td>
                                                  <td style={{ padding: '6px 10px', fontWeight: 700 }}>{benName}</td>
                                                  <td style={{ padding: '6px 10px', color: '#64748B' }}>{d.category_name} — {d.notes || 'Approved'}</td>
                                                  <td style={{ padding: '6px 10px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: isExp ? '#0369A1' : '#B91C1C' }}>{fmt(Number(d.amount || 0))}</td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </RegistrarShell>
  );
}

export default function WelfareBreakdownPage() {
  return (
    <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', color: '#64748B' }}>Loading welfare breakdown...</div>}>
      <WelfareBreakdownContent />
    </Suspense>
  );
}
