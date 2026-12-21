'use client';

import React, { useState } from 'react';
import {
  getCarryoverSanityReport,
  acknowledgeCarryoverPolicyAlerts,
  revokeCarryoverPolicyAcknowledgement,
} from '@/services/financialService';
import type { CarryoverSanityReport } from '@/lib/utils/carryoverSanity';

const fmt = (n: number) =>
  `GH₵ ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CarryoverSanityCard({
  initialReport,
}: {
  initialReport: CarryoverSanityReport | null;
}) {
  const [report, setReport] = useState<CarryoverSanityReport | null>(initialReport);
  const [checking, setChecking] = useState(false);
  const [acknowledging, setAcknowledging] = useState(false);
  const [ackNote, setAckNote] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleRunCheck() {
    setChecking(true);
    setError(null);
    try {
      const res = await getCarryoverSanityReport();
      if (!res.success || !res.report) {
        setError(res.error || 'Failed to run carryover verification.');
      } else {
        setReport(res.report);
      }
    } catch (e: any) {
      setError(e?.message || 'Error running carryover check.');
    } finally {
      setChecking(false);
    }
  }

  async function handleAcknowledge(customNote?: string) {
    setAcknowledging(true);
    setError(null);
    try {
      const res = await acknowledgeCarryoverPolicyAlerts({
        note: customNote ?? ackNote,
      });
      if (!res.success || !res.report) {
        setError(res.error || 'Failed to record alert acknowledgement.');
      } else {
        setReport(res.report);
        setAckNote('');
      }
    } catch (e: any) {
      setError(e?.message || 'Error acknowledging alerts.');
    } finally {
      setAcknowledging(false);
    }
  }

  async function handleRevokeAcknowledgement() {
    setAcknowledging(true);
    setError(null);
    try {
      const res = await revokeCarryoverPolicyAcknowledgement();
      if (!res.success || !res.report) {
        setError(res.error || 'Failed to reset acknowledgement.');
      } else {
        setReport(res.report);
      }
    } catch (e: any) {
      setError(e?.message || 'Error resetting acknowledgement.');
    } finally {
      setAcknowledging(false);
    }
  }

  if (!report && !error) return null;

  const hasUnacknowledgedWarnings =
    Boolean(report) &&
    report!.excludedMemberWarnings.length > 0 &&
    !report!.policyAlertsAcknowledgement;

  const isHealthy =
    Boolean(report) &&
    report!.discrepancyCount === 0 &&
    !hasUnacknowledgedWarnings;

  const ack = report?.policyAlertsAcknowledgement || null;

  return (
    <div
      className="card"
      style={{
        marginBottom: 24,
        borderLeft: `5px solid ${isHealthy ? '#16a34a' : '#dc2626'}`,
        background: isHealthy ? '#f0fdf4' : '#fef2f2',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 18 }}>{isHealthy ? '✅' : '⚠️'}</span>
            <h3
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 800,
                color: isHealthy ? '#166534' : '#991b1b',
              }}
            >
              Automated Carryover Sanity Checker
            </h3>
            {report && (
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 800,
                  padding: '3px 10px',
                  borderRadius: 999,
                  background: isHealthy ? '#dcfce7' : '#fee2e2',
                  color: isHealthy ? '#166534' : '#991b1b',
                  border: `1px solid ${isHealthy ? '#86efac' : '#fca5a5'}`,
                }}
              >
                {isHealthy
                  ? ack
                    ? `${fmt(0)} Drift • ${report.excludedMemberWarnings.length} Policy Alert(s) Reviewed ✓`
                    : `${fmt(0)} Drift • 0 Discrepancies`
                  : `${report.discrepancyCount} Carryover Drift(s) • ${report.excludedMemberWarnings.length} Policy Alert(s)`}
              </span>
            )}
          </div>
          {error ? (
            <p style={{ margin: '6px 0 0', fontSize: 12.5, color: '#991b1b' }}>{error}</p>
          ) : report ? (
            <p style={{ margin: '6px 0 0', fontSize: 12.5, color: isHealthy ? '#14532d' : '#7f1d1d' }}>
              Verifies <code>Starting(Y+1) = Starting(Y) + Assessment(Y) − Dues Paid(Y)</code> across{' '}
              <strong>{report.totalMembersChecked}</strong> continuing brother records
              {report.yearPairs.length > 0 &&
                ` (${report.yearPairs.map(p => `${p.fromYear} → ${p.toYear}`).join(', ')})`}
              .
              {ack && (
                <span style={{ display: 'inline-block', marginLeft: 8, fontWeight: 700, color: '#15803d' }}>
                  • Approved by {ack.acknowledgedByName} on{' '}
                  {new Date(ack.acknowledgedAt).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              )}
            </p>
          ) : null}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {hasUnacknowledgedWarnings && report!.discrepancyCount === 0 && (
            <button
              type="button"
              onClick={() => handleAcknowledge()}
              disabled={acknowledging || checking}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: '1px solid #15803d',
                background: '#16a34a',
                color: '#ffffff',
                fontSize: 12,
                fontWeight: 800,
                cursor: acknowledging ? 'wait' : 'pointer',
                opacity: acknowledging ? 0.7 : 1,
              }}
            >
              {acknowledging ? 'Confirming…' : '✓ Confirm & Okay Alerts'}
            </button>
          )}
          {report && (report.yearPairs.length > 0 || report.excludedMemberWarnings.length > 0) && (
            <button
              type="button"
              onClick={() => setExpanded(prev => !prev)}
              style={{
                padding: '7px 14px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#0f172a',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {expanded ? 'Hide Details ▲' : 'Inspect Details ▼'}
            </button>
          )}
          <button
            type="button"
            onClick={handleRunCheck}
            disabled={checking || acknowledging}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: 0,
              background: isHealthy ? '#166534' : '#991b1b',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 700,
              cursor: checking ? 'wait' : 'pointer',
              opacity: checking ? 0.65 : 1,
            }}
          >
            {checking ? 'Checking…' : '🔄 Re-Run Sanity Check'}
          </button>
        </div>
      </div>

      {expanded && report && (
        <div style={{ marginTop: 16, display: 'grid', gap: 12 }}>
          {report.yearPairs.map(pair => (
            <div
              key={`${pair.fromYear}-${pair.toYear}`}
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                padding: '10px 14px',
                fontSize: 12.5,
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span>
                <strong>
                  {pair.fromYear} → {pair.toYear}
                </strong>{' '}
                ({pair.checkedCount} members verified)
              </span>
              <span style={{ fontWeight: 700, color: pair.discrepancyCount === 0 ? '#166534' : '#991b1b' }}>
                {pair.discrepancyCount === 0
                  ? '✓ Exact Match (GH₵ 0.00 drift)'
                  : `${pair.discrepancyCount} mismatch(es) totaling ${fmt(pair.totalAbsoluteDrift)}`}
              </span>
            </div>
          ))}

          {report.drifts.length > 0 && (
            <div style={{ overflowX: 'auto', background: '#ffffff', borderRadius: 8, border: '1px solid #fecaca' }}>
              <table className="member-table" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>Brother</th>
                    <th>Transition</th>
                    <th>Y Start</th>
                    <th>Y Assessment</th>
                    <th>Y Paid</th>
                    <th>Expected Y+1 B/F</th>
                    <th>Actual Y+1 B/F</th>
                    <th>Drift</th>
                  </tr>
                </thead>
                <tbody>
                  {report.drifts.map(d => (
                    <tr key={`${d.memberId}-${d.fromYear}-${d.toYear}`}>
                      <td style={{ fontWeight: 700 }}>{d.memberName}</td>
                      <td>
                        {d.fromYear} → {d.toYear}
                      </td>
                      <td>{fmt(d.fromStarting)}</td>
                      <td>{fmt(d.fromAssessment)}</td>
                      <td>{fmt(d.fromPaid)}</td>
                      <td>{fmt(d.expectedNextStarting)}</td>
                      <td>{fmt(d.actualNextStarting)}</td>
                      <td style={{ fontWeight: 800, color: '#991b1b' }}>{fmt(d.drift)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {report.excludedMemberWarnings.length > 0 && (
            <div
              style={{
                background: ack ? '#ffffff' : '#fffbeb',
                border: `1px solid ${ack ? '#bbf7d0' : '#fcd34d'}`,
                borderRadius: 8,
                padding: '12px 14px',
                fontSize: 12,
                color: ack ? '#1e293b' : '#78350f',
                display: 'grid',
                gap: 10,
              }}
            >
              <div>
                <strong>Archival Billing Policy Alerts:</strong>{' '}
                {report.excludedMemberWarnings
                  .map(w => `${w.memberName} (${w.status}, ${w.year}: ${fmt(w.annualAssessment)})`)
                  .join('; ')}
              </div>

              {ack ? (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    paddingTop: 8,
                    borderTop: '1px solid #e2e8f0',
                  }}
                >
                  <span style={{ color: '#166534', fontWeight: 700 }}>
                    ✓ Reviewed &amp; Approved by {ack.acknowledgedByName} on{' '}
                    {new Date(ack.acknowledgedAt).toLocaleString('en-GB', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                    {ack.note ? ` — "${ack.note}"` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleRevokeAcknowledgement}
                    disabled={acknowledging}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: '1px solid #cbd5e1',
                      background: '#f8fafc',
                      color: '#475569',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: acknowledging ? 'wait' : 'pointer',
                    }}
                  >
                    Revoke Sign-Off
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    paddingTop: 8,
                    borderTop: '1px solid #fde68a',
                  }}
                >
                  <input
                    type="text"
                    value={ackNote}
                    onChange={e => setAckNote(e.target.value)}
                    placeholder="Optional audit note (e.g. Verified historical 2026 rows before dismissal/passing)"
                    style={{
                      flex: 1,
                      minWidth: 240,
                      padding: '6px 10px',
                      borderRadius: 6,
                      border: '1px solid #fcd34d',
                      background: '#ffffff',
                      fontSize: 12,
                      color: '#0f172a',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleAcknowledge()}
                    disabled={acknowledging}
                    style={{
                      padding: '7px 14px',
                      borderRadius: 6,
                      border: 0,
                      background: '#16a34a',
                      color: '#ffffff',
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: acknowledging ? 'wait' : 'pointer',
                    }}
                  >
                    {acknowledging ? 'Saving Sign-Off…' : '✓ Confirm I Have Reviewed & Okay Alerts'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
