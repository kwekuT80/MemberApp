export const dynamic = 'force-dynamic';

import { requireFinancialRegistrar } from '@/lib/auth/requireFinancialRegistrar';
import RegistrarShell from '@/components/layout/RegistrarShell';
import {
  getAllMemberSummaries,
  getAvailableAssessmentYears,
  getInfographicAnalytics,
} from '@/services/financialService';
import Link from 'next/link';
import FinancialSummaryExportButtons from '@/components/financials/FinancialSummaryExportButtons';
import InfographicDashboard from '@/components/financials/InfographicDashboard';

interface SummaryFilters {
  status?: string;
  search?: string;
  view?: string;
  year?: string;
}

export default async function MemberSummaryPage({
  searchParams,
}: {
  searchParams: Promise<SummaryFilters>;
}) {
  await requireFinancialRegistrar();
  const filters = await searchParams;
  const view = filters.view || 'table';

  const availableYears = await getAvailableAssessmentYears();
  const defaultYear = availableYears[0] || new Date().getFullYear();

  const selectedYear: number | 'all' =
    filters.year === 'all'
      ? 'all'
      : filters.year && !isNaN(Number(filters.year))
      ? Number(filters.year)
      : defaultYear;

  const isSingleYear = typeof selectedYear === 'number';
  const yearLabel = isSingleYear ? String(selectedYear) : 'All Years';

  const [summaries, infographicAnalytics] = await Promise.all([
    getAllMemberSummaries({
      status: filters.status,
      search: filters.search,
      year: selectedYear,
    }),
    view === 'infographic'
      ? getInfographicAnalytics(isSingleYear ? selectedYear : defaultYear)
      : Promise.resolve(null),
  ]);

  // Calculate aggregate statistics matching selected year (or cumulative all years)
  const totalAssessed = summaries.reduce((s, m) => s + parseFloat(String(m.total_assessed || 0)), 0);
  const totalAnnualBilled = summaries.reduce((s, m) => s + parseFloat(String(m.annual_assessment || 0)), 0);
  const totalPriorArrearsBF = summaries.reduce((s, m) => s + parseFloat(String(m.arrears_brought_forward || 0)), 0);
  const totalPaid = summaries.reduce((s, m) => s + parseFloat(String(m.total_paid || 0)), 0);
  const totalOutstanding = totalAssessed - totalPaid;
  const delinquentCount = summaries.filter(m => m.payment_status === 'delinquent').length;

  const collectionRate = totalAssessed > 0 ? (totalPaid / totalAssessed) * 100 : 0;

  const getLinkHref = (newView: string, extraParams?: Record<string, string>) => {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.status) params.set('status', filters.status);
    params.set('year', String(selectedYear));
    params.set('view', newView);
    if (extraParams) {
      Object.entries(extraParams).forEach(([k, v]) => {
        if (v) params.set(k, v);
        else params.delete(k);
      });
    }
    return `/registrar/financials/members?${params.toString()}`;
  };

  const fmtSigned = (n: number) =>
    n < 0
      ? `(₵${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
      : `₵${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <RegistrarShell
      title="Member Financial Overview"
      subtitle={
        isSingleYear
          ? `${selectedYear} dues billing, prior-year arrears/credits brought forward, and ending balances`
          : 'Consolidated cumulative multi-year billing and payment summary for all members'
      }
    >
      <div className={view === 'infographic' ? 'max-width-container-wide' : 'max-width-container'}>
        {/* ── Top Navigation & Back Link ── */}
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
              transition: 'all 0.15s ease',
            }}
          >
            ← Back to Financial Hub
          </Link>
        </div>

        {/* ── VIEW SWITCHER TABS ── */}
        <div className="tab-container">
          <Link href={getLinkHref('table')} className={`tab-btn ${view === 'table' ? 'active' : ''}`}>
            📋 Table View
          </Link>
          <Link href={getLinkHref('infographic')} className={`tab-btn ${view === 'infographic' ? 'active' : ''}`}>
            📊 Infographic Dashboard
          </Link>
        </div>

        {/* ── FILTER BAR ── */}
        <div className="filter-bar">
          <form method="GET" style={{ display: 'flex', width: '100%', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
            <input type="hidden" name="view" value={view} />

            <div className="filter-group" style={{ maxWidth: 210 }}>
              <label htmlFor="year" className="filter-label">Fiscal Year</label>
              <select
                id="year"
                name="year"
                defaultValue={String(selectedYear)}
                className="select"
              >
                {availableYears.map(yr => (
                  <option key={yr} value={String(yr)}>
                    {yr}{yr === defaultYear ? ' (Current Year)' : ''}
                  </option>
                ))}
                <option value="all">All Years (Cumulative)</option>
              </select>
            </div>

            <div className="filter-group">
              <label htmlFor="search" className="filter-label">Search Members</label>
              <input
                id="search"
                type="text"
                name="search"
                defaultValue={filters.search || ''}
                placeholder="Search by brother's name, email..."
                className="input"
              />
            </div>

            <div className="filter-group" style={{ maxWidth: 240 }}>
              <label htmlFor="status" className="filter-label">Payment Status</label>
              <select
                id="status"
                name="status"
                defaultValue={filters.status || ''}
                className="select"
              >
                <option value="">All Statuses</option>
                <option value="fully_paid">Fully Paid</option>
                <option value="partially_paid">Partially Paid</option>
                <option value="delinquent">Delinquent</option>
                <option value="exempt_senior">Exempt (Senior 80+)</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
              <div style={{ display: 'flex', gap: 12 }}>
                <button type="submit" className="btn btn-gold">
                  Apply Filter
                </button>
                <Link href={`/registrar/financials/members?view=${view}`} className="btn btn-secondary">
                  Reset
                </Link>
              </div>
              <div style={{ marginLeft: 'auto' }}>
                <FinancialSummaryExportButtons
                  summaries={summaries}
                  totalAssessed={totalAssessed}
                  totalAnnualBilled={totalAnnualBilled}
                  totalPriorArrearsBF={totalPriorArrearsBF}
                  totalPaid={totalPaid}
                  totalOutstanding={totalOutstanding}
                  delinquentCount={delinquentCount}
                  collectionRate={collectionRate}
                  selectedYear={selectedYear}
                />
              </div>
            </div>
          </form>
        </div>

        {view === 'table' ? (
          <>
            {/* ── AGGREGATE STATS BOARD (CLICKABLE CARDS) ── */}
            <div className="stats-grid">
              {/* Card 1: Billed / Assessed */}
              <Link
                href="/registrar/financials/rates"
                className="metric-card metric-card-navy"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label">
                      {isSingleYear ? `${yearLabel} Billed` : 'Total Assessed (All)'}
                    </p>
                    <span style={{ fontSize: 11, color: 'var(--gold)', fontWeight: 700 }}>Rates & Billing →</span>
                  </div>
                  <div className="metric-value">
                    ₵{(isSingleYear ? totalAnnualBilled : totalAssessed).toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                </div>
                <p className="metric-desc">
                  {isSingleYear
                    ? `Net Arrears/(Credit) B/F: ${fmtSigned(totalPriorArrearsBF)} • Total Due: ${fmtSigned(totalAssessed)}`
                    : 'Cumulative multi-year billing • Click to manage rates'}
                </p>
              </Link>

              {/* Card 2: Collected */}
              <Link
                href={getLinkHref('table', { status: 'fully_paid' })}
                className="metric-card metric-card-white"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label" style={{ color: 'var(--success)' }}>
                      {isSingleYear ? `${yearLabel} Collected` : 'Total Collected'}
                    </p>
                    <span style={{ fontSize: 11, color: 'var(--success)', fontWeight: 700 }}>Filter Paid →</span>
                  </div>
                  <div className="metric-value" style={{ color: 'var(--success)' }}>
                    ₵{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="progress-bar-container">
                  <div className="progress-bar-labels">
                    <span style={{ color: 'var(--grey)', fontSize: 10 }}>
                      {isSingleYear ? `${yearLabel} COLLECTION RATE` : 'COLLECTION RATE'}
                    </span>
                    <span style={{ color: 'var(--success)', fontWeight: 800 }}>{collectionRate.toFixed(1)}%</span>
                  </div>
                  <div className="progress-bar-bg">
                    <div className="progress-bar-fill" style={{ width: `${Math.min(Math.max(collectionRate, 0), 100)}%` }} />
                  </div>
                </div>
              </Link>

              {/* Card 3: Outstanding */}
              <Link
                href={getLinkHref('table', { status: 'partially_paid' })}
                className="metric-card metric-card-white"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label" style={{ color: 'var(--warning)' }}>Net Outstanding</p>
                    <span style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 700 }}>Filter Partial →</span>
                  </div>
                  <div className="metric-value" style={{ color: 'var(--warning)' }}>
                    {fmtSigned(totalOutstanding)}
                  </div>
                </div>
                <p className="metric-desc">
                  {isSingleYear
                    ? `Arrears B/F + ${yearLabel} Billed − ${yearLabel} Paid`
                    : 'Pending cumulative dues balance • Click to filter partially paid'}
                </p>
              </Link>

              {/* Card 4: Delinquent */}
              <Link
                href="/registrar/financials/delinquency"
                className="metric-card metric-card-white"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label" style={{ color: 'var(--danger)' }}>
                      {isSingleYear ? `Delinquent (${yearLabel})` : 'Delinquent'}
                    </p>
                    <span style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 700 }}>Aging Report →</span>
                  </div>
                  <div className="metric-value" style={{ color: 'var(--danger)' }}>
                    {delinquentCount} Brothers
                  </div>
                </div>
                <p className="metric-desc">
                  {isSingleYear
                    ? `Owing dues with ₵0 paid in ${yearLabel} • Aging report`
                    : 'Zero payments recorded • Click for delinquency report'}
                </p>
              </Link>
            </div>

            {isSingleYear && (
              <div
                style={{
                  marginBottom: 14,
                  padding: '10px 14px',
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: 8,
                  fontSize: 12.5,
                  color: '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <span>
                  <strong>How to read {yearLabel} figures:</strong>{' '}
                  <span style={{ color: '#64748B' }}>
                    <strong>Arrears / (Credit) B/F</strong> + <strong>{yearLabel} Billed</strong> − <strong>{yearLabel} Paid</strong> ={' '}
                    <strong>Outstanding Balance</strong>
                  </span>
                </span>
                <span style={{ fontSize: 11.5, color: '#64748B' }}>
                  Switch <strong>Fiscal Year</strong> above to view 2025 or All Years (Cumulative)
                </span>
              </div>
            )}

            {/* ── MEMBER TABLE ── */}
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="member-table-container">
                <table className="member-table">
                  <thead>
                    <tr>
                      <th>Brother&apos;s Name</th>
                      <th>Contact Info</th>
                      {isSingleYear ? (
                        <>
                          <th style={{ textAlign: 'right' }}>Arrears / (Credit) B/F</th>
                          <th style={{ textAlign: 'right' }}>{yearLabel} Billed</th>
                          <th style={{ textAlign: 'right' }}>{yearLabel} Paid</th>
                        </>
                      ) : (
                        <>
                          <th style={{ textAlign: 'right' }}>Total Assessed (All)</th>
                          <th style={{ textAlign: 'right' }}>Total Paid (All)</th>
                        </>
                      )}
                      <th style={{ textAlign: 'right' }}>Outstanding</th>
                      <th style={{ textAlign: 'center' }}>Status</th>
                      <th style={{ textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaries.length === 0 ? (
                      <tr>
                        <td colSpan={isSingleYear ? 8 : 7} style={{ padding: 40, textAlign: 'center', color: 'var(--grey)' }}>
                          No member financial summaries match the current filters.
                        </td>
                      </tr>
                    ) : (
                      summaries.map((m) => {
                        const arrearsBF = parseFloat(String(m.arrears_brought_forward || 0));
                        const annualBilled = parseFloat(String(m.annual_assessment || 0));
                        const totalAssessedNum = parseFloat(String(m.total_assessed || 0));
                        const totalPaidNum = parseFloat(String(m.total_paid || 0));
                        const balance = parseFloat(String(m.outstanding_balance || 0));

                        const isDeceased = m.is_deceased || m.status === 'Deceased' || m.payment_status === 'exempt_deceased';
                        const isSeniorExempt = !isDeceased && (m.is_senior_exempt || (m.age && m.age >= 80) || m.payment_status === 'exempt_senior');
                        const isUnassessedNew = !isDeceased && !isSeniorExempt && m.payment_status === 'unassessed_new';
                        const isFullyPaid = !isDeceased && !isSeniorExempt && !isUnassessedNew && (balance <= 0 || m.payment_status === 'fully_paid' || m.payment_status === 'paid');
                        const isPartiallyPaid = !isDeceased && !isSeniorExempt && !isUnassessedNew && !isFullyPaid && (totalPaidNum > 0 || m.payment_status === 'partially_paid');

                        return (
                          <tr key={m.id}>
                            <td>
                              <Link href={`/registrar/members/${m.id}`} style={{ fontWeight: 800, color: 'var(--navy)', textDecoration: 'none' }}>
                                {m.full_name}
                              </Link>
                              <span style={{ display: 'block', fontSize: 10, color: 'var(--grey)', marginTop: 4 }}>
                                ID: {m.id.substring(0, 8).toUpperCase()} {m.age ? `• Age ${m.age}` : ''}
                              </span>
                            </td>
                            <td>
                              <span style={{ display: 'block', fontWeight: 600 }}>{m.phone_number || m.phone || '—'}</span>
                              <span style={{ display: 'block', fontSize: 12, color: 'var(--grey)', marginTop: 2 }}>{m.email || '—'}</span>
                            </td>

                            {isSingleYear ? (
                              <>
                                <td
                                  style={{
                                    textAlign: 'right',
                                    fontWeight: 700,
                                    color: arrearsBF > 0 ? '#B91C1C' : arrearsBF < 0 ? '#15803D' : '#64748B',
                                  }}
                                >
                                  {fmtSigned(arrearsBF)}
                                  {arrearsBF !== 0 && (
                                    <span style={{ display: 'block', fontSize: 9.5, fontWeight: 700, color: arrearsBF > 0 ? '#DC2626' : '#16A34A' }}>
                                      {arrearsBF > 0 ? 'Arrears B/F' : 'Credit B/F'}
                                    </span>
                                  )}
                                </td>
                                <td style={{ textAlign: 'right', fontWeight: 700 }}>
                                  ₵{annualBilled.toFixed(2)}
                                </td>
                                <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success)' }}>
                                  ₵{totalPaidNum.toFixed(2)}
                                </td>
                              </>
                            ) : (
                              <>
                                <td style={{ textAlign: 'right', fontWeight: 700 }}>
                                  ₵{totalAssessedNum.toFixed(2)}
                                </td>
                                <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success)' }}>
                                  ₵{totalPaidNum.toFixed(2)}
                                </td>
                              </>
                            )}

                            <td
                              style={{
                                textAlign: 'right',
                                fontWeight: 900,
                                color:
                                  isDeceased || isSeniorExempt
                                    ? '#4338CA'
                                    : isUnassessedNew
                                    ? '#475569'
                                    : balance > 0
                                    ? 'var(--warning)'
                                    : 'var(--success)',
                              }}
                            >
                              {fmtSigned(balance)}
                              {balance < 0 && (
                                <span style={{ display: 'block', fontSize: 9.5, fontWeight: 700, color: '#16A34A' }}>
                                  Credit Balance
                                </span>
                              )}
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <span
                                className={`badge ${
                                  isDeceased
                                    ? 'badge-indigo'
                                    : isSeniorExempt
                                    ? 'badge-purple'
                                    : isUnassessedNew
                                    ? 'badge-slate'
                                    : isFullyPaid
                                    ? 'badge-green'
                                    : isPartiallyPaid
                                    ? 'badge-amber'
                                    : 'badge-red'
                                }`}
                                style={
                                  isDeceased
                                    ? { background: '#1E1B4B', color: '#F59E0B', border: '1px solid #4338CA', fontWeight: 800 }
                                    : isSeniorExempt
                                    ? { background: '#EEF2FF', color: '#4338CA', border: '1px solid #C7D2FE', fontWeight: 800 }
                                    : isUnassessedNew
                                    ? { background: '#F1F5F9', color: '#475569', border: '1px solid #CBD5E1', fontWeight: 700 }
                                    : undefined
                                }
                              >
                                {isDeceased
                                  ? 'Exempt (Roll of Honor)'
                                  : isSeniorExempt
                                  ? 'Exempt (Senior 80+)'
                                  : isUnassessedNew
                                  ? 'Not Billed (New Initiate)'
                                  : isFullyPaid
                                  ? 'Fully Paid'
                                  : isPartiallyPaid
                                  ? 'Partially Paid'
                                  : 'Delinquent'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'center' }}>
                              <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                                <Link href={`/registrar/members/${m.id}/dossier`} className="btn btn-primary btn-action">
                                  Dossier
                                </Link>
                                <Link
                                  href={`/registrar/members/${m.id}/statement`}
                                  className="btn btn-secondary btn-action"
                                  style={{ textDecoration: 'none' }}
                                >
                                  Statement
                                </Link>
                              </div>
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
        ) : (
          <InfographicDashboard summaries={summaries} analytics={infographicAnalytics} />
        )}
      </div>
    </RegistrarShell>
  );
}
