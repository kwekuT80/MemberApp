'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { broadcastFinancialStatements } from '@/services/communicationService';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';
import { resolveRecipientMessage } from '@/lib/utils/messageTemplates';
import SmsSegmentCalculator from '@/components/communications/SmsSegmentCalculator';
import ResolvedMessagePreview, {
  type PreviewRecipient,
} from '@/components/communications/ResolvedMessagePreview';

interface BroadcastStatementsModalProps {
  isOpen: boolean;
  onClose: () => void;
  summaries: any[];
}

export default function BroadcastStatementsModal({
  isOpen,
  onClose,
  summaries = [],
}: BroadcastStatementsModalProps) {
  const [channel, setChannel] = useState<'sms' | 'email' | 'both'>('sms');
  const [target, setTarget] = useState<'outstanding_only' | 'all_active'>('outstanding_only');
  const [sending, setSending] = useState(false);
  const [drainStatus, setDrainStatus] = useState<string | null>(null);
  const [result, setResult] = useState<{
    success: boolean;
    message: string;
    totalQueued?: number;
    queueTableMissing?: boolean;
  } | null>(null);

  // Filter out deceased, dismissed, transfer-out, system, senior exempt (matches server dispatch)
  const eligibleMembers = useMemo(
    () =>
      summaries.filter((m) => {
        const s = String(m.status || '').trim().toLowerCase();
        if (m.is_deceased === true || ['deceased', 'dismissed', 'transfer-out', 'transferred', 'system'].includes(s)) {
          return false;
        }
        if (m.is_senior_exempt) return false;
        return true;
      }),
    [summaries]
  );

  const outstandingMembers = useMemo(
    () =>
      eligibleMembers.filter((m) => {
        const bal = parseFloat(String(m.outstanding_balance || 0));
        return bal > 0;
      }),
    [eligibleMembers]
  );

  const activeList = target === 'outstanding_only' ? outstandingMembers : eligibleMembers;

  const previewRecipients = useMemo<PreviewRecipient[]>(() => {
    const asOfDate = formatDisplayDate(new Date().toISOString());
    return activeList.slice(0, 60).map((m) => ({
      id: m.id,
      fullName: m.full_name || m.surname || 'Brother',
      phone: m.phone || m.mobile || null,
      email: m.email || null,
      variables: {
        memberName: m.full_name || 'Brother',
        year: m.statement_year || new Date().getFullYear(),
        arrearsBF: m.arrears_brought_forward ?? 0,
        annualBilled: m.annual_assessment ?? m.total_assessed,
        assessed: m.year_total_assessed ?? m.total_assessed,
        paid: m.year_paid ?? m.total_paid,
        balance: m.year_outstanding ?? m.outstanding_balance,
        statementDate: asOfDate,
      },
    }));
  }, [activeList]);

  if (!isOpen) return null;

  const targetCount = activeList.length;
  const firstResolvedSms = previewRecipients[0]
    ? resolveRecipientMessage({
        variables: previewRecipients[0].variables,
        templateId: 'financial_statement',
      }).smsText
    : '';

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setResult(null);
    setDrainStatus(null);

    try {
      const res = await broadcastFinancialStatements({
        channel,
        target,
      });

      setResult({
        success: res.success,
        message: res.message,
        totalQueued: res.totalQueued,
        queueTableMissing: res.queueTableMissing,
      });

      if (!res.queueTableMissing && res.batchId && (res.remaining || 0) > 0) {
        let rem = res.remaining || 0;
        let round = 0;
        let pushed = res.processedNow || 0;
        while (rem > 0 && round < 30) {
          round++;
          setDrainStatus(`Pushing background SMS queue (${pushed} pushed, ${rem} remaining)...`);
          const procRes = await fetch('/api/communications/queue/process', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ batchId: res.batchId, batchSize: 8 }),
          });
          const procJson = await procRes.json();
          if (!procJson.success) break;
          pushed += procJson.dispatched || 0;
          rem = procJson.remaining || 0;
          if ((procJson.processed || 0) === 0) break;
        }
        setDrainStatus(rem === 0 ? `✓ All queued SMS pushed to cellular gateway.` : `${rem} remaining in queue.`);
      }
    } catch (err: any) {
      setResult({
        success: false,
        message: err.message || 'Failed to dispatch financial statements',
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(10, 22, 40, 0.7)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: 16,
          maxWidth: 620,
          width: '100%',
          maxHeight: '92vh',
          overflowY: 'auto',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          border: '1px solid #e2e8f0',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '20px 24px',
            borderBottom: '1px solid #e2e8f0',
            background: 'linear-gradient(135deg, #0A1628 0%, #1e293b 100%)',
            color: '#ffffff',
            borderRadius: '16px 16px 0 0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#C9A84C' }}>
              📢 Broadcast Member Financial Statements
            </h3>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#94a3b8' }}>
              Knights of St. John International • Commandery No. 500
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              fontSize: 22,
              cursor: 'pointer',
              lineHeight: 1,
              padding: 4,
            }}
          >
            &times;
          </button>
        </div>

        {/* Modal Body */}
        <form onSubmit={handleDispatch} style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Channel Selection */}
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#1e293b', marginBottom: 8 }}>
              Delivery Channel
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
              {[
                { id: 'sms', label: '💬 Cellular SMS', desc: 'Via SIM 1 (+233)' },
                { id: 'email', label: '✉️ Official Email', desc: 'Glossy Ledger' },
                { id: 'both', label: '📲 Both (SMS + Email)', desc: 'Full Dispatch' },
              ].map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  onClick={() => setChannel(opt.id as any)}
                  style={{
                    padding: '12px 10px',
                    borderRadius: 10,
                    border: channel === opt.id ? '2px solid #C9A84C' : '1px solid #e2e8f0',
                    background: channel === opt.id ? '#fffdf7' : '#f8fafc',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: 13, color: channel === opt.id ? '#0A1628' : '#475569' }}>
                    {opt.label}
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Target Audience */}
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#1e293b', marginBottom: 8 }}>
              Recipient Group
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                type="button"
                onClick={() => setTarget('outstanding_only')}
                style={{
                  padding: '12px',
                  borderRadius: 10,
                  border: target === 'outstanding_only' ? '2px solid #C9A84C' : '1px solid #e2e8f0',
                  background: target === 'outstanding_only' ? '#fffdf7' : '#f8fafc',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13, color: target === 'outstanding_only' ? '#0A1628' : '#475569' }}>
                  ⚠️ Outstanding Balance Only
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  {outstandingMembers.length} brothers with pending balance (&gt; GHS 0.00)
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTarget('all_active')}
                style={{
                  padding: '12px',
                  borderRadius: 10,
                  border: target === 'all_active' ? '2px solid #C9A84C' : '1px solid #e2e8f0',
                  background: target === 'all_active' ? '#fffdf7' : '#f8fafc',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13, color: target === 'all_active' ? '#0A1628' : '#475569' }}>
                  👥 All Active Members
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  {eligibleMembers.length} active brothers on roll
                </div>
              </button>
            </div>
          </div>

          {/* Live SMS Segment & Cost Estimator */}
          {(channel === 'sms' || channel === 'both') && (
            <SmsSegmentCalculator
              text={firstResolvedSms}
              recipientCount={targetCount}
              compact={true}
            />
          )}

          {/* True Resolved Statement Preview */}
          <ResolvedMessagePreview
            recipients={previewRecipients}
            channel={channel}
            templateId="financial_statement"
            title="True Resolved Financial Statement Preview"
            compact={true}
          />

          {/* Result Banner */}
          {result && (
            <div
              style={{
                padding: 14,
                borderRadius: 8,
                background: result.success ? '#f0fdf4' : '#fef2f2',
                border: `1px solid ${result.success ? '#86efac' : '#fca5a5'}`,
                color: result.success ? '#166534' : '#991b1b',
                fontSize: 13,
                fontWeight: 600,
                display: 'grid',
                gap: 6,
              }}
            >
              <div>{result.success ? '✅ ' : '❌ '} {result.message}</div>
              {drainStatus && (
                <div style={{ fontSize: 12, color: '#0369a1' }}>⏱️ {drainStatus}</div>
              )}
              {result.success && (
                <div>
                  <Link href="/registrar/communications/queue" style={{ fontSize: 12, color: '#1d4ed8', fontWeight: 700 }}>
                    Open SMS Queue Monitor →
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 8 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              style={{
                padding: '10px 18px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#475569',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {result?.success ? 'Close' : 'Cancel'}
            </button>

            <button
              type="submit"
              disabled={sending || targetCount === 0}
              style={{
                padding: '10px 22px',
                borderRadius: 8,
                border: 'none',
                background: sending || targetCount === 0 ? '#94a3b8' : 'linear-gradient(135deg, #0A1628 0%, #1e293b 100%)',
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 800,
                cursor: sending || targetCount === 0 ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                boxShadow: '0 4px 6px -1px rgba(10, 22, 40, 0.3)',
              }}
            >
              {sending ? '⏳ Enqueuing Statements…' : `🚀 Dispatch to ${targetCount} Brothers`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
