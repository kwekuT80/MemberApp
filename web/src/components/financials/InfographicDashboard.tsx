'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  FaUsers,
  FaFileInvoiceDollar,
  FaCheckCircle,
  FaExclamationTriangle,
  FaDollarSign,
  FaBalanceScale,
  FaCalculator,
  FaLightbulb,
  FaDownload,
} from 'react-icons/fa';
import type { InfographicAnalyticsData } from '@/lib/utils/infographicTypes';
import {
  downloadInfographicCardPng,
  type InfographicExportPayload,
} from '@/lib/utils/infographicExport';

interface SummaryMember {
  id: string;
  full_name: string;
  phone_number?: string;
  email?: string;
  total_assessed: string | number;
  total_paid: string | number;
  outstanding_balance: string | number;
  payment_status: string;
  annual_assessment_sum?: number;
}

interface InfographicDashboardProps {
  summaries: SummaryMember[];
  analytics?: InfographicAnalyticsData | null;
}

export default function InfographicDashboard({
  summaries,
  analytics = null,
}: InfographicDashboardProps) {
  const [selectedCard, setSelectedCard] = useState<number | null>(null);
  const [downloadingCard, setDownloadingCard] = useState<number | 'all' | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const reportYear = analytics?.year || new Date().getFullYear();

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  // Exclude zero-annual-assessment members
  const infoMembers = summaries.filter(m => {
    if (m.annual_assessment_sum !== undefined) {
      return m.annual_assessment_sum > 0;
    }
    return parseFloat(String(m.total_assessed || 0)) > 0;
  });
  const totalMembersCount = infoMembers.length;

  // 1. Key Summary Calculations
  const totalAssessedSum = infoMembers.reduce(
    (sum, m) => sum + parseFloat(String(m.total_assessed || 0)),
    0
  );
  const totalPaidSum = infoMembers.reduce(
    (sum, m) => sum + parseFloat(String(m.total_paid || 0)),
    0
  );
  const netOutstandingSum = totalAssessedSum - totalPaidSum;

  const totalIndebtednessBeforeOffsets = infoMembers.reduce((sum, m) => {
    const bal = parseFloat(String(m.outstanding_balance || 0));
    return bal > 0 ? sum + bal : sum;
  }, 0);

  const totalOverpaymentsSum = infoMembers.reduce((sum, m) => {
    const bal = parseFloat(String(m.outstanding_balance || 0));
    return bal < 0 ? sum + Math.abs(bal) : sum;
  }, 0);

  // 2. Payment Status Breakdown
  const fullyPaidMembers = infoMembers.filter(
    m => parseFloat(String(m.outstanding_balance || 0)) <= 0
  );
  const delinquentMembers = infoMembers.filter(
    m => parseFloat(String(m.total_paid || 0)) === 0
  );
  const partiallyPaidMembers = infoMembers.filter(
    m =>
      parseFloat(String(m.outstanding_balance || 0)) > 0 &&
      parseFloat(String(m.total_paid || 0)) > 0
  );

  const fullyPaidCount = fullyPaidMembers.length;
  const delinquentCount = delinquentMembers.length;
  const partiallyPaidCount = partiallyPaidMembers.length;

  const fullyPaidPct = totalMembersCount > 0 ? (fullyPaidCount / totalMembersCount) * 100 : 0;
  const delinquentPct = totalMembersCount > 0 ? (delinquentCount / totalMembersCount) * 100 : 0;
  const partiallyPaidPct = totalMembersCount > 0 ? (partiallyPaidCount / totalMembersCount) * 100 : 0;

  // 3. Members By Outstanding Balance Range
  const bucketAbove2k = infoMembers.filter(
    m => parseFloat(String(m.outstanding_balance || 0)) > 2000
  );
  const bucket1kTo2k = infoMembers.filter(m => {
    const b = parseFloat(String(m.outstanding_balance || 0));
    return b >= 1000 && b <= 2000;
  });
  const bucket500To1k = infoMembers.filter(m => {
    const b = parseFloat(String(m.outstanding_balance || 0));
    return b >= 500 && b < 1000;
  });
  const bucket1To500 = infoMembers.filter(m => {
    const b = parseFloat(String(m.outstanding_balance || 0));
    return b > 0 && b < 500;
  });
  const bucketNilOrOverpaid = infoMembers.filter(
    m => parseFloat(String(m.outstanding_balance || 0)) <= 0
  );

  const bucketCounts = [
    { label: 'Above 2,000', shortLabel: '>2,000', count: bucketAbove2k.length, color: '#dc2626' },
    { label: '1,000 – 1,999', shortLabel: '1k–2k', count: bucket1kTo2k.length, color: '#ea580c' },
    { label: '500 – 999', shortLabel: '500–999', count: bucket500To1k.length, color: '#f59e0b' },
    { label: '1 – 499', shortLabel: '1–499', count: bucket1To500.length, color: '#16a34a' },
    { label: 'Nil or Overpaid', shortLabel: 'Nil/Credit', count: bucketNilOrOverpaid.length, color: '#64748b' },
  ];
  const maxBucketCount = Math.max(...bucketCounts.map(b => b.count), 1);

  // 4. Assessed vs Collected rates
  const collectionRate = totalAssessedSum > 0 ? (totalPaidSum / totalAssessedSum) * 100 : 0;
  const outstandingRate = 100 - collectionRate;

  // 5. Outstanding Balance Distribution (Amounts)
  const amtAbove2k = bucketAbove2k.reduce((sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)), 0);
  const amt1kTo2k = bucket1kTo2k.reduce((sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)), 0);
  const amt500To1k = bucket500To1k.reduce((sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)), 0);
  const amt1To500 = bucket1To500.reduce((sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)), 0);
  const amtNilOrOverpaid = bucketNilOrOverpaid.reduce(
    (sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)),
    0
  );

  const bucketAmounts = [
    { label: 'Above 2,000', amount: amtAbove2k, color: '#dc2626' },
    { label: '1,000 – 1,999', amount: amt1kTo2k, color: '#ea580c' },
    { label: '500 – 999', amount: amt500To1k, color: '#f59e0b' },
    { label: '1 – 499', amount: amt1To500, color: '#16a34a' },
    { label: 'Overpaid', amount: amtNilOrOverpaid, color: '#64748b' },
  ];
  const maxBucketAmount = Math.max(...bucketAmounts.map(b => Math.abs(b.amount)), 1);

  // 7. Payment Status - Members & Outstanding Amount
  const delinquentAmt = delinquentMembers.reduce(
    (sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)),
    0
  );
  const partiallyPaidAmt = partiallyPaidMembers.reduce(
    (sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)),
    0
  );
  const fullyPaidAmt = fullyPaidMembers.reduce(
    (sum, m) => sum + parseFloat(String(m.outstanding_balance || 0)),
    0
  );

  // 9. Statistics Calculations
  const allOutstandingValues = infoMembers.map(m => parseFloat(String(m.outstanding_balance || 0)));
  const positiveOutstandingValues = allOutstandingValues.filter(v => v > 0);
  const highestOutstanding = allOutstandingValues.length > 0 ? Math.max(...allOutstandingValues) : 0;
  const averageOutstandingAll = totalMembersCount > 0 ? netOutstandingSum / totalMembersCount : 0;
  const averageOutstandingExcludingOverpaid =
    positiveOutstandingValues.length > 0
      ? positiveOutstandingValues.reduce((sum, val) => sum + val, 0) / positiveOutstandingValues.length
      : 0;

  const getMedian = (values: number[]) => {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const half = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
  };
  const medianOutstanding =
    positiveOutstandingValues.length > 0 ? getMedian(positiveOutstandingValues) : 0;

  // 10-12. New Charts Calculations
  const monthlyCollections = useMemo(
    () =>
      analytics?.monthlyCollections ||
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(
        (m, idx) => ({ monthNum: idx + 1, monthLabel: m, amount: 0, count: 0 })
      ),
    [analytics]
  );

  const summaryMemberIdSet = useMemo(() => new Set(summaries.map(m => m.id)), [summaries]);
  const filteredBillingDetails = useMemo(() => {
    const all = analytics?.billingDetails || [];
    // Use full summaries set (not infoMemberIdSet) so 80+ 100%-exempt seniors remain represented in Charts 11 & 12
    const matched = all.filter(b => summaryMemberIdSet.has(b.memberId));
    return matched.length > 0 ? matched : all;
  }, [analytics, summaryMemberIdSet]);

  const composition = useMemo(() => {
    const totalArrearsBF = filteredBillingDetails.reduce((s, b) => s + b.arrearsBF, 0);
    const totalCurrentAssessment = filteredBillingDetails.reduce((s, b) => s + b.annualAssessment, 0);
    const totalBilled = totalArrearsBF + totalCurrentAssessment;
    return { totalArrearsBF, totalCurrentAssessment, totalBilled };
  }, [filteredBillingDetails]);

  const ageBrackets = useMemo(() => {
    const defs = [
      { key: 'under_70', label: 'Under 70', discountLabel: 'Full Rate (0% Off)', color: '#1E3A8A' },
      { key: '70_75', label: '70 – 75 yrs', discountLabel: '25% Discount', color: '#0284C7' },
      { key: '75_80', label: '75 – 80 yrs', discountLabel: '50% Discount', color: '#059669' },
      { key: 'over_80', label: 'Over 80 yrs', discountLabel: '100% Exempt', color: '#C9A84C' },
    ] as const;

    return defs.map(d => {
      const rows = filteredBillingDetails.filter(b => b.ageBracket === d.key);
      return {
        label: d.label,
        discountLabel: d.discountLabel,
        count: rows.length,
        billedAmount: rows.reduce((s, r) => s + r.annualAssessment, 0),
        discountRelief: rows.reduce((s, r) => s + r.discountRelief, 0),
        color: d.color,
      };
    });
  }, [filteredBillingDetails]);

  // Formatting helpers
  const fmt = (n: number) =>
    `GH₵${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtAbs = (n: number) => {
    if (n < 0) {
      return `(GH₵${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
    }
    return `GH₵${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };
  const fmtShort = (n: number) => {
    const abs = Math.abs(n || 0);
    return abs >= 1000 ? `₵${(abs / 1000).toFixed(1)}k` : `₵${abs.toFixed(0)}`;
  };

  const CARD_TITLES: Record<number, string> = {
    1: 'Key Summary',
    2: 'Payment Status Breakdown',
    3: 'Members By Balance Range',
    4: 'Assessed vs Collected',
    5: 'Balance Distribution (Amount)',
    6: 'Balance Flow (Waterfall)',
    7: 'Status - Members & Amounts',
    8: 'Balance Band Analysis',
    9: 'Balance Statistics',
    10: `${reportYear} Monthly Dues Collections`,
    11: `Prior Arrears vs ${reportYear} Billing`,
    12: `Senior Age-Discount Relief (${reportYear})`,
  };

  const buildExportPayload = (): InfographicExportPayload => ({
    year: reportYear,
    totalMembersCount,
    totalAssessedSum,
    totalPaidSum,
    netOutstandingSum,
    totalOverpaymentsSum,
    totalIndebtednessBeforeOffsets,
    fullyPaidCount,
    partiallyPaidCount,
    delinquentCount,
    fullyPaidPct,
    partiallyPaidPct,
    delinquentPct,
    collectionRate,
    outstandingRate,
    bucketCounts,
    bucketAmounts,
    delinquentAmt,
    partiallyPaidAmt,
    fullyPaidAmt,
    highestOutstanding,
    averageOutstandingAll,
    averageOutstandingExcludingOverpaid,
    medianOutstanding,
    monthlyCollections,
    composition,
    ageBrackets,
  });

  async function handleDownloadCard(cardNumber: number) {
    setDownloadingCard(cardNumber);
    try {
      await downloadInfographicCardPng(
        cardNumber,
        CARD_TITLES[cardNumber] || `Chart ${cardNumber}`,
        buildExportPayload()
      );
      notify(`Downloaded Chart #${cardNumber} PNG — ready to share on WhatsApp!`);
    } catch (e: any) {
      notify(`Export failed: ${e?.message || 'Unknown error'}`);
    } finally {
      setDownloadingCard(null);
    }
  }

  async function handleDownloadAll() {
    setDownloadingCard('all');
    try {
      const payload = buildExportPayload();
      for (let num = 1; num <= 12; num++) {
        await downloadInfographicCardPng(num, CARD_TITLES[num], payload);
        await new Promise(r => setTimeout(r, 180));
      }
      notify('Downloaded all 12 WhatsApp-ready PNG charts!');
    } catch (e: any) {
      notify(`Batch export failed: ${e?.message || 'Unknown error'}`);
    } finally {
      setDownloadingCard(null);
    }
  }

  // ─── CARD 1 RENDER ───
  const renderCard1 = (isModal: boolean) => (
    <div className="summary-tile-grid" style={isModal ? { gap: 16 } : undefined}>
      <div className="summary-tile" style={{ background: '#f0f4f8' }}>
        <div className="summary-tile-icon-bg" style={{ background: '#e1e7f0', color: 'var(--navy)' }}>
          <FaUsers />
        </div>
        <div className="summary-tile-content">
          <div className="summary-tile-label" style={isModal ? { fontSize: 11, whiteSpace: 'normal', overflow: 'visible' } : undefined}>Total Members</div>
          <div className="summary-tile-value" style={isModal ? { fontSize: 20, whiteSpace: 'normal', overflow: 'visible' } : undefined}>{totalMembersCount}</div>
        </div>
      </div>

      <div className="summary-tile" style={{ background: '#f0fdf4', border: '1px solid #dcfce7' }}>
        <div className="summary-tile-icon-bg" style={{ background: '#dcfce7', color: '#16a34a' }}>
          <FaFileInvoiceDollar />
        </div>
        <div className="summary-tile-content">
          <div className="summary-tile-label" style={isModal ? { fontSize: 11, whiteSpace: 'normal', overflow: 'visible', color: '#15803d' } : { color: '#15803d' }}>Total Assessed</div>
          <div className="summary-tile-value" style={isModal ? { fontSize: 18, whiteSpace: 'normal', overflow: 'visible', color: '#15803d' } : { color: '#15803d' }}>{fmt(totalAssessedSum)}</div>
        </div>
      </div>

      <div className="summary-tile" style={{ background: '#ecfdf5', border: '1px solid #d1fae5' }}>
        <div className="summary-tile-icon-bg" style={{ background: '#d1fae5', color: 'var(--success)' }}>
          <FaCheckCircle />
        </div>
        <div className="summary-tile-content">
          <div className="summary-tile-label" style={isModal ? { fontSize: 11, whiteSpace: 'normal', overflow: 'visible', color: 'var(--success)' } : { color: 'var(--success)' }}>Total Paid</div>
          <div className="summary-tile-value" style={isModal ? { fontSize: 18, whiteSpace: 'normal', overflow: 'visible', color: 'var(--success)' } : { color: 'var(--success)' }}>{fmt(totalPaidSum)}</div>
        </div>
      </div>

      <div className="summary-tile" style={{ background: '#fffbeb', border: '1px solid #fef3c7' }}>
        <div className="summary-tile-icon-bg" style={{ background: '#fef3c7', color: '#d97706' }}>
          <FaExclamationTriangle />
        </div>
        <div className="summary-tile-content">
          <div className="summary-tile-label" style={isModal ? { fontSize: 11, whiteSpace: 'normal', overflow: 'visible', color: '#b45309' } : { color: '#b45309' }}>Net Outstanding</div>
          <div className="summary-tile-value" style={isModal ? { fontSize: 18, whiteSpace: 'normal', overflow: 'visible', color: '#b45309' } : { color: '#b45309' }}>{fmt(netOutstandingSum)}</div>
        </div>
      </div>

      <div className="summary-tile" style={{ background: '#fff5f5', border: '1px solid #fee2e2' }}>
        <div className="summary-tile-icon-bg" style={{ background: '#fee2e2', color: 'var(--danger)' }}>
          <FaDollarSign />
        </div>
        <div className="summary-tile-content">
          <div className="summary-tile-label" style={isModal ? { fontSize: 11, whiteSpace: 'normal', overflow: 'visible', color: 'var(--danger)' } : { color: 'var(--danger)' }}>Total Overpayments</div>
          <div className="summary-tile-value" style={isModal ? { fontSize: 18, whiteSpace: 'normal', overflow: 'visible', color: 'var(--danger)' } : { color: 'var(--danger)' }}>{fmt(totalOverpaymentsSum)}</div>
        </div>
      </div>

      <div className="summary-tile" style={{ background: '#f5f3ff', border: '1px solid #edd9ff' }}>
        <div className="summary-tile-icon-bg" style={{ background: '#e8dbff', color: '#7c3aed' }}>
          <FaBalanceScale />
        </div>
        <div className="summary-tile-content">
          <div className="summary-tile-label" style={isModal ? { fontSize: 11, whiteSpace: 'normal', overflow: 'visible', color: '#6d28d9' } : { color: '#6d28d9' }}>Actual Indebtedness</div>
          <div className="summary-tile-value" style={isModal ? { fontSize: 18, whiteSpace: 'normal', overflow: 'visible', color: '#6d28d9' } : { color: '#6d28d9' }}>{fmt(totalIndebtednessBeforeOffsets)}</div>
        </div>
      </div>
    </div>
  );

  // ─── CARD 2 RENDER ───
  const renderCard2 = (isModal: boolean) => {
    const size = isModal ? 180 : 120;
    const r = isModal ? 70 : 50;
    const circ = 2 * Math.PI * r;
    const fp = (fullyPaidPct / 100) * circ;
    const pp = (partiallyPaidPct / 100) * circ;
    const del = (delinquentPct / 100) * circ;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: isModal ? 16 : 12 }}>
        <div style={{ display: 'flex', gap: isModal ? 30 : 20, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
              <circle cx={size / 2} cy={size / 2} r={r} fill="transparent" stroke="#f1f5f9" strokeWidth={isModal ? 16 : 12} />
              {fp > 0 && (
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="transparent"
                  stroke="#16a34a"
                  strokeWidth={isModal ? 16 : 12}
                  strokeDasharray={`${fp} ${circ}`}
                  strokeDashoffset={0}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              )}
              {pp > 0 && (
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="transparent"
                  stroke="#f59e0b"
                  strokeWidth={isModal ? 16 : 12}
                  strokeDasharray={`${pp} ${circ}`}
                  strokeDashoffset={-fp}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              )}
              {del > 0 && (
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="transparent"
                  stroke="#dc2626"
                  strokeWidth={isModal ? 16 : 12}
                  strokeDasharray={`${del} ${circ}`}
                  strokeDashoffset={-(fp + pp)}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              )}
            </svg>
            <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: isModal ? 28 : 18, fontWeight: 900, color: 'var(--navy)' }}>{totalMembersCount}</span>
              <span style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Members</span>
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: isModal ? 12 : 8, minWidth: 160 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 12, height: 12, borderRadius: 3, background: '#16a34a' }} />
              <div style={{ fontSize: isModal ? 14 : 11, fontWeight: 700 }}>
                Fully Paid <span style={{ color: 'var(--grey)' }}>({fullyPaidCount} - {fullyPaidPct.toFixed(1)}%)</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 12, height: 12, borderRadius: 3, background: '#f59e0b' }} />
              <div style={{ fontSize: isModal ? 14 : 11, fontWeight: 700 }}>
                Partially Paid <span style={{ color: 'var(--grey)' }}>({partiallyPaidCount} - {partiallyPaidPct.toFixed(1)}%)</span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 12, height: 12, borderRadius: 3, background: '#dc2626' }} />
              <div style={{ fontSize: isModal ? 14 : 11, fontWeight: 700 }}>
                Delinquent <span style={{ color: 'var(--grey)' }}>({delinquentCount} - {delinquentPct.toFixed(1)}%)</span>
              </div>
            </div>
          </div>
        </div>
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', fontSize: isModal ? 13 : 11, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)' }}>
          💡 {fullyPaidPct.toFixed(1)}% are settled in full, {partiallyPaidPct.toFixed(1)}% have made partial payments, and {delinquentCount} Brother{delinquentCount !== 1 ? 's' : ''} ({delinquentPct.toFixed(1)}%) {delinquentCount === 1 ? 'has' : 'have'} zero recorded payments.
        </div>
      </div>
    );
  };

  // ─── CARD 3 RENDER ───
  const renderCard3 = (isModal: boolean) => {
    const lowPct =
      totalMembersCount > 0
        ? (((bucket1To500.length + bucketNilOrOverpaid.length) / totalMembersCount) * 100).toFixed(1)
        : '0.0';
    const highPct =
      totalMembersCount > 0
        ? (((bucketAbove2k.length + bucket1kTo2k.length) / totalMembersCount) * 100).toFixed(1)
        : '0.0';
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: isModal ? 14 : 10 }}>
        {bucketCounts.map(b => {
          const widthPct = (b.count / maxBucketCount) * 100;
          return (
            <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: isModal ? 110 : 95, fontSize: isModal ? 12 : 10, fontWeight: 800, color: 'var(--grey)', textAlign: 'right' }}>
                {b.label}
              </div>
              <div style={{ flex: 1, height: isModal ? 24 : 16, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ width: `${widthPct}%`, height: '100%', background: b.color, borderRadius: 4 }} />
              </div>
              <div style={{ width: 28, fontSize: isModal ? 13 : 11, fontWeight: 900, color: 'var(--navy)' }}>
                {b.count}
              </div>
            </div>
          );
        })}
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)', marginTop: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div>• {lowPct}% of assessed members owe GH₵500 or less.</div>
          <div>• {highPct}% of assessed members owe GH₵1,000 or more.</div>
        </div>
      </div>
    );
  };

  // ─── CARD 4 RENDER ───
  const renderCard4 = (isModal: boolean) => {
    const size = isModal ? 180 : 120;
    const r = isModal ? 70 : 50;
    const circ = 2 * Math.PI * r;
    const coll = (Math.min(100, Math.max(0, collectionRate)) / 100) * circ;
    const out = (Math.max(0, outstandingRate) / 100) * circ;

    return (
      <>
        <div style={{ display: 'flex', gap: isModal ? 30 : 20, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
              <circle cx={size / 2} cy={size / 2} r={r} fill="transparent" stroke="#f1f5f9" strokeWidth={isModal ? 16 : 12} />
              {coll > 0 && (
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="transparent"
                  stroke="#16a34a"
                  strokeWidth={isModal ? 16 : 12}
                  strokeDasharray={`${coll} ${circ}`}
                  strokeDashoffset={0}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              )}
              {out > 0 && (
                <circle
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="transparent"
                  stroke="#dc2626"
                  strokeWidth={isModal ? 16 : 12}
                  strokeDasharray={`${out} ${circ}`}
                  strokeDashoffset={-coll}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
              )}
            </svg>
            <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: isModal ? 20 : 13, fontWeight: 950, color: '#16a34a' }}>{collectionRate.toFixed(1)}%</span>
              <span style={{ fontSize: isModal ? 9 : 7, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Collection</span>
            </div>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: isModal ? 12 : 10, minWidth: 180 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                <div style={{ width: 10, height: 10, borderRadius: 2, background: '#1D4ED8' }} />
                <span style={{ fontSize: isModal ? 11 : 9.5, fontWeight: 800, color: 'var(--grey)' }}>TOTAL ASSESSED (100%)</span>
              </div>
              <div style={{ fontSize: isModal ? 15 : 12, fontWeight: 900, color: 'var(--navy)' }}>{fmt(totalAssessedSum)}</div>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                <div style={{ width: 10, height: 10, borderRadius: 2, background: '#16a34a' }} />
                <span style={{ fontSize: isModal ? 11 : 9.5, fontWeight: 800, color: 'var(--success)' }}>TOTAL PAID ({collectionRate.toFixed(1)}%)</span>
              </div>
              <div style={{ fontSize: isModal ? 15 : 12, fontWeight: 900, color: 'var(--success)' }}>{fmt(totalPaidSum)}</div>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                <div style={{ width: 10, height: 10, borderRadius: 2, background: '#dc2626' }} />
                <span style={{ fontSize: isModal ? 11 : 9.5, fontWeight: 800, color: 'var(--danger)' }}>NET OUTSTANDING ({outstandingRate.toFixed(1)}%)</span>
              </div>
              <div style={{ fontSize: isModal ? 15 : 12, fontWeight: 900, color: 'var(--danger)' }}>{fmt(netOutstandingSum)}</div>
            </div>
          </div>
        </div>
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', fontSize: isModal ? 13 : 11, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)' }}>
          📈 We have collected {collectionRate.toFixed(1)}% of the total assessments. {fmt(netOutstandingSum)} remains outstanding.
        </div>
      </>
    );
  };

  // ─── CARD 5 RENDER ───
  const renderCard5 = (isModal: boolean) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: isModal ? 14 : 10 }}>
      {bucketAmounts.map(b => {
        const amtVal = Math.abs(b.amount);
        const widthPct = (amtVal / maxBucketAmount) * 100;
        return (
          <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: isModal ? 110 : 95, fontSize: isModal ? 12 : 10, fontWeight: 800, color: 'var(--grey)', textAlign: 'right' }}>
              {b.label}
            </div>
            <div style={{ flex: 1, height: isModal ? 24 : 16, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ width: `${widthPct}%`, height: '100%', background: b.color, borderRadius: 4 }} />
            </div>
            <div style={{ width: isModal ? 105 : 88, fontSize: isModal ? 12.5 : 10.5, fontWeight: 900, color: b.amount < 0 ? 'var(--danger)' : 'var(--navy)' }}>
              {fmtAbs(b.amount)}
            </div>
          </div>
        );
      })}
      <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)', marginTop: 4, display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, background: '#f0fdf4', border: '1px solid #dcfce7', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: '#15803d', textTransform: 'uppercase', marginBottom: 2 }}>Total Outstanding</div>
          <div style={{ fontSize: isModal ? 14 : 11, fontWeight: 900, color: '#15803d' }}>{fmt(netOutstandingSum)}</div>
        </div>
        <div style={{ flex: 1, background: '#fff5f5', border: '1px solid #fee2e2', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--danger)', textTransform: 'uppercase', marginBottom: 2 }}>Total Overpayments</div>
          <div style={{ fontSize: isModal ? 14 : 11, fontWeight: 900, color: 'var(--danger)' }}>{fmt(totalOverpaymentsSum)}</div>
        </div>
      </div>
    </div>
  );

  // ─── CARD 6 RENDER (Dynamic Proportional Waterfall) ───
  const renderCard6 = (isModal: boolean) => {
    const w = isModal ? 550 : 300;
    const h = isModal ? 220 : 145;
    const baselineY = isModal ? 185 : 122;
    const maxScaleH = isModal ? 150 : 100;
    const maxVal = Math.max(totalAssessedSum, totalPaidSum, netOutstandingSum, totalOverpaymentsSum, 1);

    const billedH = Math.max(8, (totalAssessedSum / maxVal) * maxScaleH);
    const paidH = Math.max(6, (totalPaidSum / maxVal) * maxScaleH);
    const owedH = Math.max(6, (Math.max(0, netOutstandingSum) / maxVal) * maxScaleH);
    const overH = Math.max(4, (totalOverpaymentsSum / maxVal) * maxScaleH);

    const billedY = baselineY - billedH;
    const paidY = billedY; // steps down from Billed top
    const owedY = baselineY - owedH;
    const overY = baselineY - overH;

    const barW = isModal ? 60 : 35;
    const xBilled = isModal ? 35 : 22;
    const xPaid = isModal ? 165 : 92;
    const xOwed = isModal ? 295 : 162;
    const xOver = isModal ? 425 : 232;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div style={{ width: '100%' }}>
          <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
            <line x1="0" y1={baselineY} x2={w} y2={baselineY} stroke="#cbd5e1" strokeWidth="1" />
            <rect x={xBilled} y={billedY} width={barW} height={billedH} fill="#1e3a8a" rx="3" />
            <rect x={xPaid} y={paidY} width={barW} height={paidH} fill="#16a34a" rx="3" />
            <rect x={xOwed} y={owedY} width={barW} height={owedH} fill="#dc2626" rx="3" />
            <rect x={xOver} y={overY} width={barW} height={overH} fill="#64748b" rx="3" />

            <line x1={xBilled + barW} y1={billedY} x2={xPaid} y2={paidY} stroke="#94a3b8" strokeWidth="1" strokeDasharray="3,3" />
            <line x1={xPaid + barW} y1={paidY + paidH} x2={xOwed} y2={owedY} stroke="#94a3b8" strokeWidth="1" strokeDasharray="3,3" />
            <line x1={xOwed + barW} y1={baselineY} x2={xOver} y2={baselineY} stroke="#94a3b8" strokeWidth="1" strokeDasharray="3,3" />
          </svg>

          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 4px', fontSize: isModal ? 10 : 7.5, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase', marginTop: 4 }}>
            <div style={{ width: isModal ? 90 : 58, textAlign: 'center' }}>Billed<br /><span style={{ color: 'var(--navy)' }}>{fmt(totalAssessedSum)}</span></div>
            <div style={{ width: isModal ? 90 : 58, textAlign: 'center' }}>Paid<br /><span style={{ color: 'var(--success)' }}>({fmt(totalPaidSum)})</span></div>
            <div style={{ width: isModal ? 90 : 58, textAlign: 'center' }}>Owed<br /><span style={{ color: 'var(--danger)' }}>{fmt(netOutstandingSum)}</span></div>
            <div style={{ width: isModal ? 90 : 58, textAlign: 'center' }}>Overpaid<br /><span style={{ color: '#64748b' }}>{fmt(totalOverpaymentsSum)}</span></div>
          </div>
        </div>
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)', display: 'flex', gap: 8, width: '100%' }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, background: '#f8fafc', padding: 8, borderRadius: 6, border: '1px solid #e2e8f0', textAlign: 'center' }}>
            <span style={{ fontSize: isModal ? 10 : 7.5, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Actual Debt (Before Offsets)</span>
            <span style={{ fontSize: isModal ? 14 : 10.5, fontWeight: 900, color: 'var(--navy)' }}>{fmt(totalIndebtednessBeforeOffsets)}</span>
          </div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2, background: '#f8fafc', padding: 8, borderRadius: 6, border: '1px solid #e2e8f0', textAlign: 'center' }}>
            <span style={{ fontSize: isModal ? 10 : 7.5, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Net Debt (After Offsets)</span>
            <span style={{ fontSize: isModal ? 14 : 10.5, fontWeight: 900, color: 'var(--navy)' }}>{fmt(netOutstandingSum)}</span>
          </div>
        </div>
      </div>
    );
  };

  // ─── CARD 7 RENDER ───
  const renderCard7 = (isModal: boolean) => {
    const w = isModal ? 550 : 300;
    const h = isModal ? 200 : 140;
    const baselineY = isModal ? 170 : 118;
    const partialSharePct =
      totalIndebtednessBeforeOffsets > 0
        ? ((partiallyPaidAmt / totalIndebtednessBeforeOffsets) * 100).toFixed(1)
        : '0.0';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', gap: 12, fontSize: isModal ? 11 : 9, fontWeight: 700, color: 'var(--grey)' }}>
          <span>▮ Bars: Members</span>
          <span style={{ color: '#dc2626' }}>● Line: Unpaid Debt</span>
        </div>
        <div style={{ width: '100%' }}>
          <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
            <line x1="0" y1={baselineY} x2={w} y2={baselineY} stroke="#cbd5e1" strokeWidth="1" />
            <line x1="0" y1={isModal ? 35 : 25} x2={w} y2={isModal ? 35 : 25} stroke="#f1f5f9" strokeWidth="1" />
            <line x1="0" y1={isModal ? 100 : 70} x2={w} y2={isModal ? 100 : 70} stroke="#f1f5f9" strokeWidth="1" />

            <rect
              x={isModal ? 65 : 35}
              y={baselineY - Math.max(12, (delinquentCount / Math.max(totalMembersCount, 1)) * (isModal ? 130 : 90))}
              width={isModal ? 50 : 30}
              height={Math.max(12, (delinquentCount / Math.max(totalMembersCount, 1)) * (isModal ? 130 : 90))}
              fill="#dc2626"
              opacity="0.16"
              rx="2"
            />
            <rect
              x={isModal ? 245 : 135}
              y={baselineY - Math.max(12, (partiallyPaidCount / Math.max(totalMembersCount, 1)) * (isModal ? 130 : 90))}
              width={isModal ? 50 : 30}
              height={Math.max(12, (partiallyPaidCount / Math.max(totalMembersCount, 1)) * (isModal ? 130 : 90))}
              fill="#f59e0b"
              opacity="0.16"
              rx="2"
            />
            <rect
              x={isModal ? 425 : 235}
              y={baselineY - Math.max(12, (fullyPaidCount / Math.max(totalMembersCount, 1)) * (isModal ? 130 : 90))}
              width={isModal ? 50 : 30}
              height={Math.max(12, (fullyPaidCount / Math.max(totalMembersCount, 1)) * (isModal ? 130 : 90))}
              fill="#16a34a"
              opacity="0.16"
              rx="2"
            />

            {(() => {
              const maxAmt = Math.max(delinquentAmt, partiallyPaidAmt, 1);
              const getY = (val: number) =>
                val <= 0 ? baselineY - 4 : baselineY - (val / maxAmt) * (isModal ? 120 : 84);

              const x1 = isModal ? 90 : 50;
              const x2 = isModal ? 270 : 150;
              const x3 = isModal ? 450 : 250;
              const y1 = getY(delinquentAmt);
              const y2 = getY(partiallyPaidAmt);
              const y3 = getY(fullyPaidAmt);

              return (
                <>
                  <path d={`M ${x1} ${y1} L ${x2} ${y2} L ${x3} ${y3}`} fill="none" stroke="#dc2626" strokeWidth={isModal ? 3.5 : 2.5} strokeLinecap="round" strokeLinejoin="round" />
                  <circle cx={x1} cy={y1} r={isModal ? 7 : 5} fill="#dc2626" stroke="#ffffff" strokeWidth="1.5" />
                  <circle cx={x2} cy={y2} r={isModal ? 7 : 5} fill="#dc2626" stroke="#ffffff" strokeWidth="1.5" />
                  <circle cx={x3} cy={y3} r={isModal ? 7 : 5} fill="#dc2626" stroke="#ffffff" strokeWidth="1.5" />

                  <text x={x1} y={y1 - 10} fontSize={isModal ? 10 : 8} fontWeight="800" textAnchor="middle" fill="#dc2626">{fmtAbs(delinquentAmt)}</text>
                  <text x={x2} y={y2 - 10} fontSize={isModal ? 10 : 8} fontWeight="800" textAnchor="middle" fill="#dc2626">{fmtAbs(partiallyPaidAmt)}</text>
                  <text x={x3} y={y3 - 10} fontSize={isModal ? 10 : 8} fontWeight="800" textAnchor="middle" fill="#dc2626">{fmtAbs(fullyPaidAmt)}</text>
                </>
              );
            })()}
          </svg>

          <div style={{ display: 'flex', justifyContent: 'space-around', fontSize: isModal ? 10.5 : 8.5, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase', marginTop: 4 }}>
            <div style={{ textAlign: 'center', width: isModal ? 120 : 80 }}>Delinquent<br /><span style={{ color: 'var(--navy)' }}>{delinquentCount} Members</span></div>
            <div style={{ textAlign: 'center', width: isModal ? 120 : 80 }}>Partial Paid<br /><span style={{ color: 'var(--navy)' }}>{partiallyPaidCount} Members</span></div>
            <div style={{ textAlign: 'center', width: isModal ? 120 : 80 }}>Fully Paid<br /><span style={{ color: 'var(--navy)' }}>{fullyPaidCount} Members</span></div>
          </div>
        </div>
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)', width: '100%' }}>
          💡 Partially paid members account for {partialSharePct}% of total unpaid debt.
        </div>
      </div>
    );
  };

  // ─── CARD 8 RENDER ───
  const renderCard8 = (isModal: boolean) => {
    const w = isModal ? 550 : 300;
    const h = isModal ? 205 : 145;
    const baselineY = isModal ? 175 : 120;
    const smallDebtPct =
      totalMembersCount > 0 ? ((bucket1To500.length / totalMembersCount) * 100).toFixed(1) : '0.0';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <div style={{ width: '100%' }}>
          <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
            <line x1="0" y1={isModal ? 35 : 25} x2={w} y2={isModal ? 35 : 25} stroke="#f1f5f9" strokeWidth="1" />
            <line x1="0" y1={isModal ? 105 : 72} x2={w} y2={isModal ? 105 : 72} stroke="#f1f5f9" strokeWidth="1" />
            <line x1="0" y1={baselineY} x2={w} y2={baselineY} stroke="#cbd5e1" strokeWidth="1" />

            {bucketCounts.map((b, idx) => {
              const colW = isModal ? 46 : 26;
              const colSpacing = isModal ? 100 : 56;
              const x = (isModal ? 30 : 15) + idx * colSpacing;
              const barHeight = b.count > 0 ? Math.max(8, (b.count / maxBucketCount) * (isModal ? 130 : 90)) : 0;
              const y = baselineY - barHeight;
              const pct = totalMembersCount > 0 ? ((b.count / totalMembersCount) * 100).toFixed(0) : '0';

              return (
                <g key={b.label}>
                  <rect x={x} y={y} width={colW} height={barHeight} fill={b.color} rx="3" />
                  <text x={x + colW / 2} y={y - 7} fontSize={isModal ? 10.5 : 8} fontWeight="800" textAnchor="middle" fill="var(--navy)">
                    {b.count} ({pct}%)
                  </text>
                </g>
              );
            })}
          </svg>

          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '0 2px', fontSize: isModal ? 9 : 7, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase', marginTop: 4 }}>
            <div style={{ width: isModal ? 68 : 48, textAlign: 'center' }}>&gt;2,000</div>
            <div style={{ width: isModal ? 68 : 48, textAlign: 'center' }}>1k–2k</div>
            <div style={{ width: isModal ? 68 : 48, textAlign: 'center' }}>500–999</div>
            <div style={{ width: isModal ? 68 : 48, textAlign: 'center' }}>1–499</div>
            <div style={{ width: isModal ? 68 : 48, textAlign: 'center' }}>Nil/Credit</div>
          </div>
        </div>
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)', textAlign: 'center', width: '100%' }}>
          🎯 <strong>{smallDebtPct}%</strong> of assessed members owe between GH₵1 and GH₵499.
        </div>
      </div>
    );
  };

  // ─── CARD 9 RENDER ───
  const renderCard9 = (isModal: boolean) => (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: isModal ? 16 : 10 }}>
        <div style={{ borderLeft: '3px solid #dc2626', paddingLeft: 8 }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Highest Owed</div>
          <div style={{ fontSize: isModal ? 15 : 11.5, fontWeight: 900, color: 'var(--navy)', marginTop: 2 }}>{fmt(highestOutstanding)}</div>
        </div>
        <div style={{ borderLeft: '3px solid #1D4ED8', paddingLeft: 8 }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Average (All)</div>
          <div style={{ fontSize: isModal ? 15 : 11.5, fontWeight: 900, color: 'var(--navy)', marginTop: 2 }}>{fmt(averageOutstandingAll)}</div>
        </div>
        <div style={{ borderLeft: '3px solid #ea580c', paddingLeft: 8 }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Average (Owed Only)</div>
          <div style={{ fontSize: isModal ? 15 : 11.5, fontWeight: 900, color: 'var(--navy)', marginTop: 2 }}>{fmt(averageOutstandingExcludingOverpaid)}</div>
        </div>
        <div style={{ borderLeft: '3px solid #16a34a', paddingLeft: 8 }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Median Owed</div>
          <div style={{ fontSize: isModal ? 15 : 11.5, fontWeight: 900, color: 'var(--navy)', marginTop: 2 }}>{fmt(medianOutstanding)}</div>
        </div>
        <div style={{ borderLeft: '3px solid #64748b', paddingLeft: 8 }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Total Overpaid</div>
          <div style={{ fontSize: isModal ? 15 : 11.5, fontWeight: 900, color: 'var(--navy)', marginTop: 2 }}>{fmt(totalOverpaymentsSum)}</div>
        </div>
        <div style={{ borderLeft: '3px solid #7c3aed', paddingLeft: 8 }}>
          <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 800, color: 'var(--grey)', textTransform: 'uppercase' }}>Debt Before Offsets</div>
          <div style={{ fontSize: isModal ? 15 : 11.5, fontWeight: 900, color: 'var(--navy)', marginTop: 2 }}>{fmt(totalIndebtednessBeforeOffsets)}</div>
        </div>
      </div>
      <div style={{ background: '#f5f3ff', border: '1px solid #edd9ff', borderRadius: 8, padding: '10px 12px', fontSize: isModal ? 13 : 11, fontWeight: 600, lineHeight: 1.5, color: '#6d28d9', marginTop: isModal ? 16 : 10, display: 'flex', alignItems: 'center', gap: 8 }}>
        <FaCalculator style={{ flexShrink: 0 }} />
        <span>Mean outstanding balance for those with active debt is <strong>{fmt(averageOutstandingExcludingOverpaid)}</strong>, while median is <strong>{fmt(medianOutstanding)}</strong>.</span>
      </div>
    </>
  );

  // ─── CARD 10 RENDER: Monthly Dues Collections ───
  const renderCard10 = (isModal: boolean) => {
    const w = isModal ? 560 : 320;
    const h = isModal ? 205 : 145;
    const baselineY = isModal ? 175 : 120;
    const maxAmt = Math.max(...monthlyCollections.map(m => m.amount), 1);
    const peak = monthlyCollections.reduce(
      (best, cur) => (cur.amount > best.amount ? cur : best),
      monthlyCollections[0] || { monthLabel: '—', amount: 0, count: 0 }
    );
    const ytdTotal = monthlyCollections.reduce((s, m) => s + m.amount, 0);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ width: '100%' }}>
          <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
            <line x1="0" y1={isModal ? 35 : 25} x2={w} y2={isModal ? 35 : 25} stroke="#f1f5f9" strokeWidth="1" />
            <line x1="0" y1={isModal ? 105 : 72} x2={w} y2={isModal ? 105 : 72} stroke="#f1f5f9" strokeWidth="1" />
            <line x1="0" y1={baselineY} x2={w} y2={baselineY} stroke="#cbd5e1" strokeWidth="1" />

            {monthlyCollections.map((m, idx) => {
              const slotW = w / 12;
              const colW = isModal ? 28 : 16;
              const x = idx * slotW + (slotW - colW) / 2;
              const barH = m.amount > 0 ? Math.max(8, (m.amount / maxAmt) * (isModal ? 130 : 88)) : 0;
              const y = baselineY - barH;
              const isPeak = m.amount > 0 && m.monthLabel === peak.monthLabel;

              return (
                <g key={m.monthLabel}>
                  <rect x={x} y={y} width={colW} height={barH} fill={isPeak ? '#C9A84C' : '#1e3a8a'} rx="2" />
                  {m.amount > 0 && (
                    <text x={x + colW / 2} y={y - 5} fontSize={isModal ? 8.5 : 6.2} fontWeight="800" textAnchor="middle" fill={isPeak ? '#92400e' : '#1e3a8a'}>
                      {fmtShort(m.amount)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', fontSize: isModal ? 9 : 7, fontWeight: 800, color: 'var(--grey)', textAlign: 'center', marginTop: 2 }}>
            {monthlyCollections.map(m => (
              <div key={m.monthLabel}>{m.monthLabel.slice(0, isModal ? 3 : 1)}</div>
            ))}
          </div>
        </div>
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)', width: '100%' }}>
          📅 {reportYear} Assessment Cash YTD: <strong>{fmt(ytdTotal)}</strong> • Peak: <strong>{peak.monthLabel}</strong> ({fmt(peak.amount)}).
        </div>
      </div>
    );
  };

  // ─── CARD 11 RENDER: Prior Arrears vs Current Year Billing ───
  const renderCard11 = (isModal: boolean) => {
    const rows = [
      { label: `${reportYear} Annual Billing`, amount: composition.totalCurrentAssessment, color: '#1e3a8a' },
      { label: 'Prior Arrears B/F', amount: composition.totalArrearsBF, color: composition.totalArrearsBF < 0 ? '#16a34a' : '#ea580c' },
      { label: 'Combined Assessed', amount: composition.totalBilled, color: '#0f172a' },
    ];
    const maxV = Math.max(...rows.map(r => Math.abs(r.amount)), 1);
    const currShare =
      composition.totalBilled > 0
        ? ((composition.totalCurrentAssessment / composition.totalBilled) * 100).toFixed(1)
        : '0.0';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: isModal ? 18 : 14 }}>
        {rows.map(r => {
          const widthPct = (Math.abs(r.amount) / maxV) * 100;
          return (
            <div key={r.label} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: isModal ? 13 : 10.5, fontWeight: 800 }}>
                <span style={{ color: 'var(--grey)' }}>{r.label}</span>
                <span style={{ color: r.color }}>{fmtAbs(r.amount)}</span>
              </div>
              <div style={{ height: isModal ? 22 : 14, background: '#f1f5f9', borderRadius: 6, overflow: 'hidden' }}>
                <div style={{ width: `${widthPct}%`, height: '100%', background: r.color, borderRadius: 6 }} />
              </div>
            </div>
          );
        })}
        <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--grey)', marginTop: 4 }}>
          ⚖️ <strong>{currShare}%</strong> of {reportYear} total obligations comes from new annual dues; net carryover from {reportYear - 1} is <strong>{fmtAbs(composition.totalArrearsBF)}</strong>.
        </div>
      </div>
    );
  };

  // ─── CARD 12 RENDER: Senior Age-Discount & Exemption Relief ───
  const renderCard12 = (isModal: boolean) => {
    const maxCount = Math.max(...ageBrackets.map(b => b.count), 1);
    const totalRelief = ageBrackets.reduce((s, b) => s + b.discountRelief, 0);
    const seniorCount = ageBrackets
      .filter(b => !b.discountLabel.startsWith('Full Rate'))
      .reduce((s, b) => s + b.count, 0);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: isModal ? 14 : 10 }}>
        {ageBrackets.map(b => {
          const widthPct = (b.count / maxCount) * 100;
          return (
            <div key={b.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: isModal ? 115 : 85, textAlign: 'right' }}>
                <div style={{ fontSize: isModal ? 12 : 10, fontWeight: 800, color: 'var(--navy)' }}>{b.label}</div>
                <div style={{ fontSize: isModal ? 10 : 8, fontWeight: 700, color: 'var(--grey)' }}>{b.discountLabel}</div>
              </div>
              <div style={{ flex: 1, height: isModal ? 24 : 16, background: '#f1f5f9', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ width: `${widthPct}%`, height: '100%', background: b.color, borderRadius: 4 }} />
              </div>
              <div style={{ width: isModal ? 110 : 85, fontSize: isModal ? 12 : 10, fontWeight: 800, color: 'var(--navy)' }}>
                {b.count} {b.discountRelief > 0 ? `(-${fmtShort(b.discountRelief)})` : 'Bros'}
              </div>
            </div>
          );
        })}
        <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '8px 12px', fontSize: isModal ? 13 : 10.5, fontWeight: 600, lineHeight: 1.5, color: '#1e3a8a', marginTop: 4 }}>
          🎖️ <strong>{seniorCount}</strong> Senior Brother{seniorCount !== 1 ? 's' : ''} (70+) receive graduated KSJI discounts totaling <strong>{fmt(totalRelief)}</strong> in {reportYear} relief.
        </div>
      </div>
    );
  };

  if (totalMembersCount === 0) {
    return (
      <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--grey)' }}>
        <FaExclamationTriangle style={{ fontSize: 40, color: 'var(--warning)', marginBottom: 16 }} />
        <h3 style={{ fontSize: 18, fontWeight: 800, color: 'var(--navy)', marginBottom: 8 }}>No Infographic Data Available</h3>
        <p style={{ maxWidth: 460, margin: '0 auto', fontSize: 13, lineHeight: 1.6 }}>
          All matching members have zero (GH₵0.00) assessments. Members with zero assessments are excluded from the infographic calculations.
        </p>
      </div>
    );
  }

  const cards: Array<{ num: number; render: (isModal: boolean) => React.ReactNode }> = [
    { num: 1, render: renderCard1 },
    { num: 2, render: renderCard2 },
    { num: 3, render: renderCard3 },
    { num: 4, render: renderCard4 },
    { num: 5, render: renderCard5 },
    { num: 6, render: renderCard6 },
    { num: 7, render: renderCard7 },
    { num: 8, render: renderCard8 },
    { num: 9, render: renderCard9 },
    { num: 10, render: renderCard10 },
    { num: 11, render: renderCard11 },
    { num: 12, render: renderCard12 },
  ];

  return (
    <div className="no-print">
      {/* Toast notification */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 24,
            right: 24,
            zIndex: 11000,
            background: '#061B33',
            color: '#FDE047',
            border: '1.5px solid #C9A84C',
            padding: '12px 20px',
            borderRadius: 10,
            fontWeight: 700,
            fontSize: 13,
            boxShadow: '0 8px 25px rgba(0,0,0,0.22)',
          }}
        >
          ✓ {toast}
        </div>
      )}

      {/* Top WhatsApp Export Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 16,
          padding: '12px 16px',
          background: '#F8FAFC',
          border: '1px solid #E2E8F0',
          borderRadius: 10,
        }}
      >
        <div style={{ fontSize: 12.5, color: '#475569', fontWeight: 600 }}>
          Click any chart card (#1–#12) to enlarge, or click <strong>📥 PNG</strong> on a chart to download an image for WhatsApp.
        </div>
        <button
          type="button"
          onClick={handleDownloadAll}
          disabled={downloadingCard !== null}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 16px',
            borderRadius: 8,
            border: '1.5px solid #C9A84C',
            background: '#061B33',
            color: '#FDE047',
            fontSize: 12.5,
            fontWeight: 800,
            cursor: downloadingCard ? 'wait' : 'pointer',
            opacity: downloadingCard ? 0.7 : 1,
          }}
        >
          <FaDownload />
          {downloadingCard === 'all' ? 'Exporting 12 Charts…' : 'Download All 12 Charts (PNG)'}
        </button>
      </div>

      {/* ─── 3x4 DASHBOARD GRID ─── */}
      <div className="info-grid">
        {cards.map(({ num, render }) => (
          <div
            key={num}
            className="info-card"
            onClick={() => setSelectedCard(num)}
            style={{ cursor: 'pointer' }}
          >
            <div className="info-card-header" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <span className="info-card-number" style={{ flexShrink: 0 }}>{num}</span>
                <h3 className="info-card-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {CARD_TITLES[num]}
                </h3>
              </div>
              <button
                type="button"
                title={`Download Chart #${num} PNG for WhatsApp`}
                onClick={e => {
                  e.stopPropagation();
                  handleDownloadCard(num);
                }}
                disabled={downloadingCard === num}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 9px',
                  borderRadius: 6,
                  border: '1px solid rgba(201, 168, 76, 0.75)',
                  background: 'rgba(255, 255, 255, 0.1)',
                  color: '#FDE047',
                  fontSize: 10.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <FaDownload size={10} />
                {downloadingCard === num ? '…' : 'PNG'}
              </button>
            </div>
            <div className="info-card-body" style={{ minHeight: 280 }}>
              {render(false)}
            </div>
          </div>
        ))}
      </div>

      {/* ─── BOTTOM FULL-WIDTH TAKEAWAY BANNER ─── */}
      <div className="takeaway-banner">
        <span className="takeaway-label">
          <FaLightbulb style={{ marginRight: 6, verticalAlign: 'middle', marginTop: -2 }} />
          Key Takeaway
        </span>
        <div className="takeaway-text">
          We have collected {collectionRate.toFixed(2)}% of total assessments ({fmt(totalPaidSum)} collected).{' '}
          {fmt(netOutstandingSum)} remains net outstanding after accounting for {fmt(totalOverpaymentsSum)} in overpayments.
        </div>
      </div>

      {/* ─── ENLARGED MODAL DIALOG ─── */}
      {selectedCard !== null && (
        <div className="modal-overlay" onClick={() => setSelectedCard(null)}>
          <div className="modal-container" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-header-title">
                <span className="info-card-number">{selectedCard}</span>
                <h3 className="info-card-title" style={{ color: '#FFFFFF', margin: 0 }}>
                  {CARD_TITLES[selectedCard]}
                </h3>
              </div>
              <button className="modal-close-btn" onClick={() => setSelectedCard(null)}>&times;</button>
            </div>
            <div className="modal-body">
              {cards.find(c => c.num === selectedCard)?.render(true)}

              <div
                style={{
                  marginTop: 24,
                  paddingTop: 16,
                  borderTop: '1px solid #e2e8f0',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <button
                  type="button"
                  onClick={() => handleDownloadCard(selectedCard)}
                  disabled={downloadingCard === selectedCard}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 18px',
                    borderRadius: 8,
                    border: '1.5px solid #061B33',
                    background: '#061B33',
                    color: '#FDE047',
                    fontWeight: 800,
                    fontSize: 13,
                    cursor: 'pointer',
                  }}
                >
                  <FaDownload />
                  {downloadingCard === selectedCard ? 'Rendering PNG…' : `Download Chart #${selectedCard} PNG (WhatsApp)`}
                </button>

                <Link
                  href={
                    selectedCard === 2
                      ? '/registrar/financials/members?status=paid'
                      : selectedCard === 3 || selectedCard === 8
                      ? '/registrar/financials/members?status=partially_paid'
                      : selectedCard === 7
                      ? '/registrar/financials/delinquency'
                      : selectedCard === 10
                      ? '/registrar/financials/breakdown'
                      : selectedCard === 12
                      ? '/registrar/financials/rates'
                      : '/registrar/financials/members'
                  }
                  className="btn btn-gold"
                  style={{ textDecoration: 'none', fontWeight: 800, padding: '10px 20px', borderRadius: 8 }}
                >
                  🔍 View Detailed Ledger →
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
