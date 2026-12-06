'use client';

import React, { useState, useCallback } from 'react';
import Link from 'next/link';
import type { SmsQueueOverview, SmsQueueStatus } from '@/services/smsQueueService';
import { SMS_QUEUE_MIGRATION_SQL } from '@/lib/constants/smsQueueSql';

interface Props {
  initialOverview: SmsQueueOverview;
}

export default function SmsQueueClient({ initialOverview }: Props) {
  const [overview, setOverview] = useState<SmsQueueOverview>(initialOverview);
  const [statusFilter, setStatusFilter] = useState<SmsQueueStatus | 'all'>('all');
  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [autoDraining, setAutoDraining] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const refreshQueue = useCallback(async (nextStatus = statusFilter, nextBatch = selectedBatchId) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (nextStatus && nextStatus !== 'all') params.set('status', nextStatus);
      if (nextBatch) params.set('batchId', nextBatch);
      const res = await fetch(`/api/communications/queue?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (json.success) {
        setOverview({
          tableReady: json.tableReady,
          counts: json.counts,
          batches: json.batches,
          items: json.items,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selectedBatchId]);

  const handleProcessNextBatch = async () => {
    setProcessing(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/communications/queue/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchSize: 8,
          batchId: selectedBatchId || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setStatusMessage(
          `Processed ${json.processed} jobs: ${json.dispatched} pushed to gateway, ${json.retried} scheduled retry, ${json.failed} failed. (${json.remaining} pending)`
        );
      } else {
        setStatusMessage(`Error: ${json.error || 'Failed to process batch'}`);
      }
      await refreshQueue();
    } finally {
      setProcessing(false);
    }
  };

  const handleAutoDrainAll = async () => {
    setAutoDraining(true);
    setStatusMessage('Starting automated chunked queue drain...');
    let totalDispatched = 0;
    let totalFailed = 0;
    let safetyRounds = 0;

    try {
      while (safetyRounds < 40) {
        safetyRounds++;
        const res = await fetch('/api/communications/queue/process', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            batchSize: 8,
            batchId: selectedBatchId || undefined,
          }),
        });
        const json = await res.json();
        if (!json.success) {
          setStatusMessage(`Stopped with error: ${json.error || 'Unknown error'}`);
          break;
        }
        totalDispatched += json.dispatched || 0;
        totalFailed += json.failed || 0;
        setStatusMessage(
          `Draining queue... Dispatched ${totalDispatched} so far (${json.remaining} remaining).`
        );
        await refreshQueue();
        if ((json.remaining || 0) === 0 || (json.processed || 0) === 0) {
          setStatusMessage(
            `Queue drain complete: ${totalDispatched} SMS pushed to HttpSMS gateway${totalFailed > 0 ? `, ${totalFailed} failed` : ''}.`
          );
          break;
        }
      }
    } finally {
      setAutoDraining(false);
    }
  };

  const handleRetryFailed = async (batchId?: string) => {
    setLoading(true);
    try {
      const res = await fetch('/api/communications/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retry_failed', batchId }),
      });
      const json = await res.json();
      if (json.success) {
        setStatusMessage(`Re-queued ${json.retriedCount} failed SMS jobs.`);
        await refreshQueue();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCancelBatch = async (batchId: string) => {
    if (!window.confirm('Cancel all remaining pending SMS messages in this broadcast batch?')) return;
    setLoading(true);
    try {
      const res = await fetch('/api/communications/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel_batch', batchId }),
      });
      const json = await res.json();
      if (json.success) {
        setStatusMessage(`Cancelled ${json.cancelledCount} pending SMS jobs.`);
        await refreshQueue();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(SMS_QUEUE_MIGRATION_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 3000);
  };

  const statusBadgeStyle = (status: string) => {
    switch (status) {
      case 'dispatched':
        return { bg: '#dcfce7', color: '#166534' };
      case 'pending':
        return { bg: '#fef3c7', color: '#92400e' };
      case 'processing':
        return { bg: '#dbeafe', color: '#1e40af' };
      case 'failed':
        return { bg: '#fee2e2', color: '#991b1b' };
      default:
        return { bg: '#f1f5f9', color: '#475569' };
    }
  };

  return (
    <div style={{ display: 'grid', gap: 22 }}>
      {/* Top Navigation */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <Link href="/registrar/communications" style={{ fontSize: 13, color: '#C9A84C', fontWeight: 700, textDecoration: 'none' }}>
            ← Communications Hub
          </Link>
          <span style={{ color: '#cbd5e1' }}>•</span>
          <Link href="/registrar/communications/send" style={{ fontSize: 13, color: '#2563eb', fontWeight: 700, textDecoration: 'none' }}>
            📢 Targeted Broadcast Composer
          </Link>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => refreshQueue()}
            disabled={loading || autoDraining}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#334155',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            🔄 Refresh
          </button>

          {overview.counts.failed > 0 && (
            <button
              type="button"
              onClick={() => handleRetryFailed(selectedBatchId || undefined)}
              disabled={loading || autoDraining}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: '1px solid #fca5a5',
                background: '#fef2f2',
                color: '#991b1b',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ↻ Retry Failed ({overview.counts.failed})
            </button>
          )}

          <button
            type="button"
            onClick={handleProcessNextBatch}
            disabled={processing || autoDraining || overview.counts.pending === 0}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              background: overview.counts.pending === 0 ? '#94a3b8' : '#10233F',
              color: '#ffffff',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: overview.counts.pending === 0 ? 'not-allowed' : 'pointer',
            }}
          >
            {processing ? '⏳ Processing…' : '▶️ Process Next 8'}
          </button>

          <button
            type="button"
            onClick={handleAutoDrainAll}
            disabled={autoDraining || processing || overview.counts.pending === 0}
            style={{
              padding: '8px 18px',
              borderRadius: 8,
              border: 'none',
              background: overview.counts.pending === 0 ? '#94a3b8' : '#047857',
              color: '#ffffff',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: overview.counts.pending === 0 ? 'not-allowed' : 'pointer',
            }}
          >
            {autoDraining ? '⚡ Draining Queue…' : `⚡ Drain All Pending (${overview.counts.pending})`}
          </button>
        </div>
      </div>

      {/* Table Setup Required Banner */}
      {!overview.tableReady && (
        <div
          className="card"
          style={{
            borderLeft: '5px solid #dc2626',
            background: '#fff5f5',
            padding: 24,
            display: 'grid',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h3 style={{ margin: 0, color: '#991b1b', fontWeight: 800, fontSize: 16 }}>
                ⚠️ Supabase Migration Required: `sms_dispatch_queue`
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: '#7f1d1d' }}>
                Run the SQL script below in your <strong>Supabase Dashboard → SQL Editor</strong> to activate persistent async SMS queuing.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopySql}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                border: 'none',
                background: '#991b1b',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              {copiedSql ? '✓ SQL Copied!' : '📋 Copy Migration SQL'}
            </button>
          </div>

          <pre
            style={{
              background: '#0f172a',
              color: '#e2e8f0',
              padding: 14,
              borderRadius: 8,
              fontSize: 11,
              overflowX: 'auto',
              maxHeight: 220,
              margin: 0,
            }}
          >
            {SMS_QUEUE_MIGRATION_SQL}
          </pre>
        </div>
      )}

      {/* Status Alert */}
      {statusMessage && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            color: '#1e40af',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          ℹ️ {statusMessage}
        </div>
      )}

      {/* KPI Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 14 }}>
        <div className="summary-card" style={{ padding: 18 }}>
          <div className="label">Pending Queue</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#d97706', marginTop: 4 }}>{overview.counts.pending}</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>{overview.counts.pendingSegments} SMS parts</div>
        </div>
        <div className="summary-card" style={{ padding: 18 }}>
          <div className="label">In Flight</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#2563eb', marginTop: 4 }}>{overview.counts.processing}</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>Claimed by worker</div>
        </div>
        <div className="summary-card" style={{ padding: 18 }}>
          <div className="label">Pushed to Gateway</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#16a34a', marginTop: 4 }}>{overview.counts.dispatched}</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>{overview.counts.dispatchedSegments} SMS parts</div>
        </div>
        <div className="summary-card" style={{ padding: 18 }}>
          <div className="label">Failed Jobs</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#dc2626', marginTop: 4 }}>{overview.counts.failed}</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>Max retries exhausted</div>
        </div>
        <div className="summary-card" style={{ padding: 18 }}>
          <div className="label">Total Logged</div>
          <div style={{ fontSize: 22, fontWeight: 900, color: 'var(--navy)', marginTop: 4 }}>{overview.counts.total}</div>
          <div style={{ fontSize: 11, color: '#64748b' }}>Across recent batches</div>
        </div>
      </div>

      {/* Recent Batches */}
      {overview.batches.length > 0 && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--navy)' }}>
              📦 Broadcast Batches
            </h3>
            {selectedBatchId && (
              <button
                type="button"
                onClick={() => {
                  setSelectedBatchId('');
                  refreshQueue(statusFilter, '');
                }}
                style={{ fontSize: 12, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700 }}
              >
                Show All Batches
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            {overview.batches.map((b) => (
              <div
                key={b.batchId}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: selectedBatchId === b.batchId ? '2px solid var(--navy)' : '1px solid #e2e8f0',
                  background: selectedBatchId === b.batchId ? '#f8fafc' : '#ffffff',
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: 13, color: 'var(--navy)' }}>{b.batchLabel}</div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    {new Date(b.createdAt).toLocaleString()} • {b.total} recipients • {b.totalSegments} segments
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6, background: '#dcfce7', color: '#166534' }}>
                    {b.dispatched} Dispatched
                  </span>
                  {b.pending > 0 && (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6, background: '#fef3c7', color: '#92400e' }}>
                      {b.pending} Pending
                    </span>
                  )}
                  {b.failed > 0 && (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6, background: '#fee2e2', color: '#991b1b' }}>
                      {b.failed} Failed
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = selectedBatchId === b.batchId ? '' : b.batchId;
                      setSelectedBatchId(next);
                      refreshQueue(statusFilter, next);
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {selectedBatchId === b.batchId ? 'Selected' : 'Inspect'}
                  </button>
                  {b.pending > 0 && (
                    <button
                      type="button"
                      onClick={() => handleCancelBatch(b.batchId)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        border: '1px solid #fca5a5',
                        background: '#fff1f2',
                        color: '#991b1b',
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Cancel Pending
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Individual Queue Jobs Table */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--navy)' }}>
            📨 Queued SMS Dispatch Items ({overview.items.length})
          </h3>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['all', 'pending', 'dispatched', 'failed', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  refreshQueue(st, selectedBatchId);
                }}
                style={{
                  padding: '5px 12px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: statusFilter === st ? '#10233F' : '#f1f5f9',
                  color: statusFilter === st ? '#ffffff' : '#475569',
                }}
              >
                {st.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {overview.items.length === 0 ? (
          <div style={{ padding: 36, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
            No queued SMS items match the selected filter.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="member-table">
              <thead>
                <tr>
                  <th>Recipient</th>
                  <th>Message Preview</th>
                  <th>Parts / Encoding</th>
                  <th>Scheduled Slot</th>
                  <th>Attempts</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {overview.items.map((item) => {
                  const badge = statusBadgeStyle(item.status);
                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{item.recipient_name}</div>
                        <div style={{ fontSize: 11, color: '#64748b', fontFamily: 'monospace' }}>{item.phone_number}</div>
                      </td>
                      <td style={{ maxWidth: 340 }}>
                        <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.4 }}>{item.message_body}</div>
                        {item.last_error && (
                          <div style={{ fontSize: 11, color: '#dc2626', marginTop: 4 }}>
                            Error: {item.last_error}
                          </div>
                        )}
                      </td>
                      <td>
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#0f172a' }}>
                          {item.segments_count} part{item.segments_count === 1 ? '' : 's'}
                        </span>
                        <div style={{ fontSize: 10, color: item.encoding === 'UCS-2' ? '#b45309' : '#16a34a', fontWeight: 700 }}>
                          {item.encoding}
                        </div>
                      </td>
                      <td style={{ fontSize: 11.5, color: '#475569' }}>
                        {new Date(item.scheduled_for).toLocaleString()}
                      </td>
                      <td style={{ fontSize: 12, textAlign: 'center' }}>
                        {item.attempts}/{item.max_attempts}
                      </td>
                      <td>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 9px',
                            borderRadius: 6,
                            fontSize: 11,
                            fontWeight: 800,
                            background: badge.bg,
                            color: badge.color,
                          }}
                        >
                          {item.status.toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
