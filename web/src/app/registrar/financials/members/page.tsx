export const dynamic = 'force-dynamic';

import { requireFinancialRegistrar } from '@/lib/auth/requireFinancialRegistrar';
import RegistrarShell from '@/components/layout/RegistrarShell';
import { getAllMemberSummaries, getInfographicAnalytics } from '@/services/financialService';
import Link from 'next/link';
import FinancialSummaryExportButtons from '@/components/financials/FinancialSummaryExportButtons';
import InfographicDashboard from '@/components/financials/InfographicDashboard';
import MemberStatementActionButton from '@/components/financials/MemberStatementActionButton';

interface SummaryFilters {
  status?: string;
  search?: string;
  view?: string;
}

export default async function MemberSummaryPage({
  searchParams,
}: {
  searchParams: Promise<SummaryFilters>;
}) {
  await requireFinancialRegistrar();
  const filters = await searchParams;
  const view = filters.view || 'table';

  const summaries = await getAllMemberSummaries(filters);
  const currentYear = new Date().getFullYear();
  const infographicAnalytics = view === 'infographic' ? await getInfographicAnalytics(currentYear) : null;

  // Calculate aggregate statistics
  const totalAssessed = summaries.reduce((s, m) => s + parseFloat(String(m.total_assessed || 0)), 0);
  const totalPaid = summaries.reduce((s, m) => s + parseFloat(String(m.total_paid || 0)), 0);
  const totalOutstanding = totalAssessed - totalPaid;
  const delinquentCount = summaries.filter(m => m.payment_status === 'delinquent').length;
  
  const collectionRate = totalAssessed > 0 ? (totalPaid / totalAssessed) * 100 : 0;

  const getLinkHref = (newView: string) => {
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.status) params.set('status', filters.status);
    params.set('view', newView);
    return `/registrar/financials/members?${params.toString()}`;
  };

  return (
    <RegistrarShell title="Member Financial Overview" subtitle="Consolidated real-time billing and payment summary for all members">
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
              transition: 'all 0.15s ease'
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

            <div className="filter-group" style={{ maxWidth: 260 }}>
              <label htmlFor="status" className="filter-label">Payment Status</label>
              <select
                id="status"
                name="status"
                defaultValue={filters.status || ''}
                className="select"
              >
                <option value="">All Statuses</option>
                <option value="paid">Fully Paid</option>
                <option value="partially_paid">Partially Paid</option>
                <option value="delinquent">Delinquent</option>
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
                  totalPaid={totalPaid}
                  totalOutstanding={totalOutstanding}
                  delinquentCount={delinquentCount}
                  collectionRate={collectionRate}
                />
              </div>
            </div>

          </form>
        </div>

        {view === 'table' ? (
          <>
            {/* ── AGGREGATE STATS BOARD (CLICKABLE CARDS) ── */}
            <div className="stats-grid">
              
              {/* Card 1: Assessed */}
              <Link 
                href="/registrar/financials/rates" 
                className="metric-card metric-card-navy"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label">Total Assessed</p>
                    <span style={{ fontSize: 11, color: 'var(--gold)', fontWeight: 700 }}>Rates & Billing →</span>
                  </div>
                  <div className="metric-value">
                    ₵{totalAssessed.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <p className="metric-desc">Cumulative historical billing • Click to manage rates</p>
              </Link>

              {/* Card 2: Collected */}
              <Link 
                href="/registrar/financials/members?status=paid" 
                className="metric-card metric-card-white"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label" style={{ color: 'var(--success)' }}>Total Collected</p>
                    <span style={{ fontSize: 11, color: 'var(--success)', fontWeight: 700 }}>Filter Paid →</span>
                  </div>
                  <div className="metric-value" style={{ color: 'var(--success)' }}>
                    ₵{totalPaid.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="progress-bar-container">
                  <div className="progress-bar-labels">
                    <span style={{ color: 'var(--grey)', fontSize: 10 }}>COLLECTION RATE</span>
                    <span style={{ color: 'var(--success)', fontWeight: 800 }}>{collectionRate.toFixed(1)}%</span>
                  </div>
                  <div className="progress-bar-bg">
                    <div 
                      className="progress-bar-fill"
                      style={{ width: `${Math.min(collectionRate, 100)}%` }}
                    />
                  </div>
                </div>
              </Link>

              {/* Card 3: Outstanding */}
              <Link 
                href="/registrar/financials/members?status=partially_paid" 
                className="metric-card metric-card-white"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label" style={{ color: 'var(--warning)' }}>Outstanding</p>
                    <span style={{ fontSize: 11, color: 'var(--warning)', fontWeight: 700 }}>Filter Partial →</span>
                  </div>
                  <div className="metric-value" style={{ color: 'var(--warning)' }}>
                    ₵{totalOutstanding.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
                <p className="metric-desc">Pending dues balance • Click to filter partially paid</p>
              </Link>

              {/* Card 4: Delinquent */}
              <Link 
                href="/registrar/financials/delinquency" 
                className="metric-card metric-card-white"
                style={{ textDecoration: 'none', cursor: 'pointer', transition: 'transform 0.2s, box-shadow 0.2s' }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <p className="metric-label" style={{ color: 'var(--danger)' }}>Delinquent</p>
                    <span style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 700 }}>Aging Report →</span>
                  </div>
                  <div className="metric-value" style={{ color: 'var(--danger)' }}>
                    {delinquentCount} Brothers
                  </div>
                </div>
                <p className="metric-desc">Zero payments recorded • Click for delinquency report</p>
              </Link>

            </div>

            {/* ── MEMBER TABLE ── */}
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div className="member-table-container">
                <table className="member-table">
                  <thead>
                    <tr>
                      <th>Brother's Name</th>
                      <th>Contact Info</th>
                      <th style={{ textAlign: 'right' }}>Total Assessed</th>
                      <th style={{ textAlign: 'right' }}>Total Paid</th>
                      <th style={{ textAlign: 'right' }}>Outstanding</th>
                      <th style={{ textAlign: 'center' }}>Status</th>
                      <th style={{ textAlign: 'center' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaries.length === 0 ? (
                      <tr>
                        <td colSpan={7} style={{ padding: 40, textAlign: 'center', color: 'var(--grey)' }}>
                          No member financial summaries match the current filters.
                        </td>
                      </tr>
                    ) : (
                      summaries.map((m) => {
                        const totalAssessedNum = parseFloat(String(m.total_assessed || 0));
                        const totalPaidNum = parseFloat(String(m.total_paid || 0));
                        const balance = parseFloat(String(m.outstanding_balance || 0));

                        const isDeceased = m.is_deceased || m.status === 'Deceased' || m.payment_status === 'exempt_deceased';
                        const isSeniorExempt = !isDeceased && (m.is_senior_exempt || (m.age && m.age >= 80) || m.payment_status === 'exempt_senior');
                        const isUnassessedNew = !isDeceased && !isSeniorExempt && (totalAssessedNum <= 0 || m.payment_status === 'unassessed_new' || m.payment_status === 'unassessed');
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
                              <span style={{ display: 'block', fontWeight: 600 }}>{m.phone_number || '—'}</span>
                              <span style={{ display: 'block', fontSize: 12, color: 'var(--grey)', marginTop: 2 }}>{m.email || '—'}</span>
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>
                              ₵{totalAssessedNum.toFixed(2)}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success)' }}>
                              ₵{totalPaidNum.toFixed(2)}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 900, color: (isDeceased || isSeniorExempt) ? '#4338CA' : isUnassessedNew ? '#475569' : balance > 0 ? 'var(--warning)' : 'var(--success)' }}>
                              ₵{balance.toFixed(2)}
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
                              <Link href={`/registrar/members/${m.id}/dossier`} className="btn btn-primary btn-action">
                                View Dossier
                              </Link>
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

