'use client';

import React, { useState, useMemo } from 'react';
import {
  DEFAULT_SMS_SEGMENT_COST_GHS,
  estimateSmsBroadcastMetrics,
  normalizeSmsToGsm7,
} from '@/lib/utils/smsCalculator';

interface SmsSegmentCalculatorProps {
  text: string;
  recipientCount: number;
  onNormalizeText?: (normalizedText: string) => void;
  pacingSeconds?: number;
  compact?: boolean;
}

export default function SmsSegmentCalculator({
  text,
  recipientCount,
  onNormalizeText,
  pacingSeconds = 30,
  compact = false,
}: SmsSegmentCalculatorProps) {
  const [costPerSegment, setCostPerSegment] = useState<number>(DEFAULT_SMS_SEGMENT_COST_GHS);

  const metrics = useMemo(
    () =>
      estimateSmsBroadcastMetrics({
        text,
        recipientCount,
        costPerSegmentGhs: costPerSegment,
        pacingSeconds,
      }),
    [text, recipientCount, costPerSegment, pacingSeconds]
  );

  const { analysis } = metrics;
  const isUcs2 = analysis.encoding === 'UCS-2';
  const fillPct =
    analysis.currentSegmentCapacity > 0
      ? Math.min(100, Math.round((analysis.charCount / analysis.currentSegmentCapacity) * 100))
      : 0;

  return (
    <div
      style={{
        background: isUcs2 ? '#fffbeb' : '#f8fafc',
        border: `1px solid ${isUcs2 ? '#fcd34d' : '#cbd5e1'}`,
        borderRadius: 10,
        padding: compact ? '10px 12px' : '12px 14px',
        display: 'grid',
        gap: 10,
      }}
    >
      {/* Top Row: Encoding Badge + Characters/Segments Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: 6,
              background: isUcs2 ? '#fef3c7' : '#dcfce7',
              color: isUcs2 ? '#b45309' : '#166534',
              border: `1px solid ${isUcs2 ? '#f59e0b' : '#86efac'}`,
            }}
          >
            {isUcs2 ? '⚠️ UCS-2 Unicode (70 chars/part)' : '✓ GSM-7 Standard (160 chars/part)'}
          </span>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>
            {analysis.charCount} / {analysis.currentSegmentCapacity} chars
          </span>
          <span style={{ fontSize: 11, color: '#64748b' }}>
            ({analysis.charsRemainingInSegment} left)
          </span>
        </div>

        <div style={{ fontSize: 12, fontWeight: 800, color: analysis.segments > 1 ? '#b45309' : '#15803d' }}>
          {analysis.segments} SMS Segment{analysis.segments === 1 ? '' : 's'} / recipient
        </div>
      </div>

      {/* Progress Meter */}
      <div style={{ height: 6, background: '#e2e8f0', borderRadius: 99, overflow: 'hidden' }}>
        <div
          style={{
            height: '100%',
            width: `${fillPct}%`,
            background: isUcs2 ? '#d97706' : analysis.segments > 2 ? '#ea580c' : '#16a34a',
            transition: 'width 0.2s ease',
          }}
        />
      </div>

      {/* UCS-2 Offending Characters Alert + One-Click GSM-7 Optimizer */}
      {isUcs2 && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            background: '#fef3c7',
            padding: '8px 10px',
            borderRadius: 8,
            fontSize: 11,
            color: '#78350f',
          }}
        >
          <div>
            <strong>Unicode Penalty Detected:</strong> Characters{' '}
            {analysis.offendingChars.slice(0, 6).map((c, idx) => (
              <code
                key={idx}
                style={{
                  background: '#ffffff',
                  padding: '1px 5px',
                  borderRadius: 4,
                  marginRight: 4,
                  border: '1px solid #fcd34d',
                }}
              >
                {c === '\u00A0' ? 'NBSP' : c}
              </code>
            ))}
            {analysis.offendingChars.length > 6 ? `+${analysis.offendingChars.length - 6} more ` : ''}
            cut per-SMS capacity from 160 to 70 chars.
          </div>

          {onNormalizeText && (
            <button
              type="button"
              onClick={() => onNormalizeText(normalizeSmsToGsm7(text))}
              style={{
                background: '#92400e',
                color: '#ffffff',
                border: 'none',
                padding: '4px 10px',
                borderRadius: 6,
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              ✨ Convert to GSM-7
            </button>
          )}
        </div>
      )}

      {/* Bottom Metrics Row: Total Segments, Rate, Estimated Cost & Pacing */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: compact ? 'repeat(2, 1fr)' : 'repeat(4, minmax(0, 1fr))',
          gap: 8,
          fontSize: 11.5,
          borderTop: '1px dashed #cbd5e1',
          paddingTop: 8,
        }}
      >
        <div>
          <div style={{ color: '#64748b', fontSize: 10.5 }}>Total Billable Segments</div>
          <div style={{ fontWeight: 800, color: '#0f172a', fontSize: 13 }}>
            {metrics.totalSegments.toLocaleString()} parts
          </div>
          <div style={{ color: '#94a3b8', fontSize: 10 }}>
            {recipientCount} recipients × {Math.max(1, analysis.segments)}
          </div>
        </div>

        <div>
          <div style={{ color: '#64748b', fontSize: 10.5 }}>Unit Rate (GHS / part)</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ fontWeight: 700, color: '#334155' }}>GHS</span>
            <input
              type="number"
              min="0"
              step="0.005"
              value={costPerSegment}
              onChange={(e) => setCostPerSegment(Math.max(0, Number(e.target.value) || 0))}
              style={{
                width: 64,
                padding: '2px 5px',
                borderRadius: 4,
                border: '1px solid #cbd5e1',
                fontSize: 12,
                fontWeight: 700,
              }}
            />
          </div>
        </div>

        <div>
          <div style={{ color: '#64748b', fontSize: 10.5 }}>Est. Carrier Cost / Credits</div>
          <div style={{ fontWeight: 800, color: '#0369a1', fontSize: 13 }}>
            GHS {metrics.estimatedCostGhs.toFixed(2)}
          </div>
          <div style={{ color: '#94a3b8', fontSize: 10 }}>Or bundle SMS units</div>
        </div>

        <div>
          <div style={{ color: '#64748b', fontSize: 10.5 }}>Radio Queue Pacing</div>
          <div style={{ fontWeight: 800, color: '#d97706', fontSize: 13 }}>
            ~{metrics.estimatedDurationMinutes} min{metrics.estimatedDurationMinutes === 1 ? '' : 's'}
          </div>
          <div style={{ color: '#94a3b8', fontSize: 10 }}>2 SMS/min (30s interval)</div>
        </div>
      </div>
    </div>
  );
}
