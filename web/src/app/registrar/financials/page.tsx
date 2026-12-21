export const dynamic = 'force-dynamic';

import { requireFinancialRegistrar } from '@/lib/auth/requireFinancialRegistrar';
import RegistrarShell from '@/components/layout/RegistrarShell';
import Link from 'next/link';
import { getAssessmentsForYear, getPaymentsForYear, getCarryoverSanityReport } from '@/services/financialService';
import ActionCard from '@/components/financials/ActionCard';
import CarryoverSanityCard from '@/components/financials/CarryoverSanityCard';

export default async function FinancialsHubPage() {
  await requireFinancialRegistrar();
  const currentYear = new Date().getFullYear();

  let assessments: any[] = [];
  let payments: any[] = [];
  let sanityReport: any = null;
  let setupRequired = false;

  try {
    const [assData, payData, sanityRes] = await Promise.all([
      getAssessmentsForYear(currentYear),
      getPaymentsForYear(currentYear),
      getCarryoverSanityReport(),
    ]);
    assessments = assData;
    payments = payData;
    sanityReport = sanityRes?.report || null;
  } catch (err: any) {
    // Tables likely don't exist yet — show setup prompt instead of crashing
    setupRequired = true;
  }

  const isVoluntaryPayment = (p: any) => {
    const m = (p.month || '').toLowerCase();
    return m.includes('voluntary') || m.includes('appeal') || m.includes('relief') || m.includes('donation');
  };

  const assessmentPayments = payments.filter((p: any) => !isVoluntaryPayment(p));
  const voluntaryPayments = payments.filter((p: any) => isVoluntaryPayment(p));

  const totalAssessed = assessments.reduce(
    (sum: number, a: any) => sum + parseFloat(a.arrears_brought_forward || 0) + parseFloat(a.annual_assessment || 0), 0
  );

  // Pure budget tracking: Only Assessment Dues count toward Assessment Dues Collected & Arrears
  const duesCollected = assessmentPayments.reduce((sum: number, p: any) => sum + parseFloat(p.amount || 0), 0);
  const voluntaryCollected = voluntaryPayments.reduce((sum: number, p: any) => sum + parseFloat(p.amount || 0), 0);
  const totalOutstanding = totalAssessed - duesCollected;

  const fmt = (n: number) =>
    `GH¢ ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <RegistrarShell title="Financial Ledger" subtitle={`${currentYear} Assessment & Collections Management`}>

      {/* Database setup required banner */}
      {setupRequired && (
        <div className="card" style={{
          borderLeft: '5px solid #dc2626',
          padding: 28,
          marginBottom: 32,
          background: '#fff5f5',
        }}>
          <div style={{ fontSize: 28, marginBottom: 12 }}>⚠️</div>
          <div style={{ fontWeight: 800, fontSize: 18, color: '#dc2626', marginBottom: 8 }}>
            Database Setup Required
          </div>
          <p style={{ color: '#7f1d1d', lineHeight: 1.7, marginBottom: 16 }}>
            The Financial Ledger database tables have not been set up yet in Supabase.
            Please open your <strong>Supabase SQL Editor</strong> and run the master setup script
            located at <code>setup_financial_ledger_complete.sql</code> in the project root.
          </p>
          <div style={{ fontSize: 13, color: '#991b1b', background: '#fee2e2', padding: '12px 16px', borderRadius: 8 }}>
            This script is safe to re-run. It creates the tables, updates role permissions,
            and promotes your account to <code>super_admin</code>.
          </div>
        </div>
      )}

      {/* Stats Summary + Action Cards (only when setup is complete) */}
      {!setupRequired && <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16, marginBottom: 32 }}>
        <StatCard label="Members Billed" value={String(assessments.length)} icon="📋" color="var(--navy)" href="/registrar/financials/members" hint="View Summaries →" />
        <StatCard label="Total Assessed Dues" value={fmt(totalAssessed)} icon="📊" color="var(--navy)" href="/registrar/financials/rates" hint="Rates & Billing →" />
        <StatCard label="Assessment Dues Collected" value={fmt(duesCollected)} icon="✅" color="#166534" href="/registrar/financials/payments" hint="Dues Receipts →" />
        <StatCard label="Voluntary Relief & Appeals" value={fmt(voluntaryCollected)} icon="❤️" color="#7c3aed" href="/registrar/financials/payments" hint="Relief Log →" />
        <StatCard
          label="Outstanding Dues Balance"
          value={fmt(totalOutstanding)}
          icon={totalOutstanding > 0 ? '⚠️' : '🎉'}
          color={totalOutstanding > 0 ? '#991B1B' : '#166534'}
          href="/registrar/financials/delinquency"
          hint="Aging Report →"
        />
      </div>

      <CarryoverSanityCard initialReport={sanityReport} />

      <div className="grid-cols-3" style={{ marginBottom: 32 }}>
        <ActionCard href="/registrar/financials/breakdown" icon="📈" title="Monthly & Yearly Subtotals" description="Full multi-year comparison and month-by-month collection subtotals for Annual Dues assessments and Welfare contributions." buttonText="View Subtotals →" buttonBg="#0F172A" textColor="#FDE047" borderColor="#FDE047" />
        <ActionCard href="/registrar/financials/verify" icon="📱" title="MoMo Verification Queue" description="Review and approve member Mobile Money payment references. Automatically updates dues or welfare ledgers upon verification." buttonText="Review Queue →" buttonBg="#065f46" textColor="white" borderColor="#065f46" />
        <ActionCard href="/registrar/financials/audit-pack" icon="📑" title="Executive Financial Audit Pack" description="Printable multi-page financial statement and audit reconciliation pack with formal officer and trustee sign-off blocks." buttonText="View Audit Pack →" buttonBg="#10233F" textColor="#D4AF37" borderColor="#D4AF37" />
        <ActionCard href="/registrar/financials/rates" icon="⚙️" title="Set Rates & Generate Bills" description="Configure yearly assessment rates for Regular, Social, and Student members. Generate annual bills with age-based discounts and arrears rollover." buttonText="Manage Rates →" buttonBg="var(--navy)" textColor="var(--gold)" borderColor="var(--gold)" />
        <ActionCard href="/registrar/financials/rates/history" icon="📊" title="Rate History & Comparison" description="View the full audit timeline of rate changes. Compare rates across any two dates to track how assessments have evolved over time." buttonText="View History →" buttonBg="#1d4ed8" textColor="white" borderColor="#1d4ed8" />
        <ActionCard href="/registrar/financials/payments" icon="💳" title="Record Monthly Payments" description="Log payment receipts for individual members by month and amount. Members instantly see their updated financial standing upon login." buttonText="Log Payments →" buttonBg="#16a34a" textColor="white" borderColor="#16a34a" />
        <ActionCard href="/registrar/financials/members" icon="👥" title="Member Financial Summaries" description="Comprehensive per-member financial overview: total assessed, total paid, outstanding balance, and payment status — powered by a materialized view." buttonText="View Summaries →" buttonBg="#0369a1" textColor="white" borderColor="#0369a1" />
        <ActionCard href="/registrar/financials/dashboards" icon="🏥" title="Commandery Health Dashboard" description="Aggregate metrics for chapter oversight: payment compliance rate, delinquency count, total revenue collected, and active member ratio." buttonText="View Dashboard →" buttonBg="#7c3aed" textColor="white" borderColor="#7c3aed" />
        <ActionCard href="/registrar/financials/delinquency" icon="📉" title="Delinquency Aging Report" description="Members with outstanding balances bucketed by severity (90 days / 90–180 days / 180+ days). Includes contact info and printable report." buttonText="View Report →" buttonBg="#b91c1c" textColor="white" borderColor="#b91c1c" />
        <ActionCard href="/registrar/financials/audit" icon="📋" title="Financial Audit Trail" description="Full immutable log of all payment records and rate configuration changes for accountability and reconciliation." buttonText="View Audit Log →" buttonBg="#374151" textColor="white" borderColor="#374151" />
      </div>
      </>}

      {/* Discount Reference Card */}
      <div className="card">
        <h3 style={{ margin: '0 0 16px', color: 'var(--navy)', fontWeight: 800, fontSize: 16 }}>
          📖 Graduated Age Discount Schedule
        </h3>
        <table className="member-table">
          <thead>
            <tr>
              <th>Age Bracket</th>
              <th>Discount</th>
              <th style={{ textAlign: 'right' }}>Example (Regular @ GH¢ 1,050)</th>
            </tr>
          </thead>
          <tbody>
            {[
              { bracket: 'Over 80 years', discount: '100%', example: 'GH¢ 0.00' },
              { bracket: '75 – 80 years', discount: '50%', example: 'GH¢ 525.00' },
              { bracket: '70 – 75 years', discount: '25%', example: 'GH¢ 787.50' },
              { bracket: 'Under 70 years', discount: '0% (Full Rate)', example: 'GH¢ 1,050.00' },
            ].map(row => (
              <tr key={row.bracket}>
                <td style={{ fontWeight: 700 }}>{row.bracket}</td>
                <td>
                  <span className={row.discount === '100%' ? 'badge-gold' : 'badge-blue'}>
                    {row.discount}
                  </span>
                </td>
                <td style={{ textAlign: 'right', color: 'var(--grey)' }}>{row.example}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </RegistrarShell>
  );
}

function StatCard({ label, value, icon, color, href, hint }: { label: string; value: string; icon: string; color: string; href?: string; hint?: string }) {
  const content = (
    <div className="summary-card" style={{ padding: 20, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', cursor: href ? 'pointer' : 'default', transition: 'all 0.2s' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div className="label" style={{ marginBottom: 6 }}>{label}</div>
          <div style={{ fontSize: 22, fontWeight: 800, color }}>{value}</div>
        </div>
        <div style={{ fontSize: 28 }}>{icon}</div>
      </div>
      {hint && (
        <div style={{ marginTop: 12, fontSize: 11, fontWeight: 700, color: 'var(--grey)', textAlign: 'right' }}>
          {hint}
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} style={{ textDecoration: 'none' }}>
        {content}
      </Link>
    );
  }

  return content;
}
