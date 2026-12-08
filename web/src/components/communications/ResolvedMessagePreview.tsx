'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  resolveRecipientMessage,
  type TemplateId,
} from '@/lib/utils/messageTemplates';
import { analyzeSmsText } from '@/lib/utils/smsCalculator';

export interface PreviewRecipient {
  id: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  variables: Record<string, any>;
}

interface ResolvedMessagePreviewProps {
  recipients: PreviewRecipient[];
  channel: 'sms' | 'email' | 'both';
  templateId?: TemplateId;
  customSubject?: string;
  customSmsBody?: string;
  customEmailText?: string;
  customEmailHtml?: string;
  loading?: boolean;
  title?: string;
  compact?: boolean;
}

export default function ResolvedMessagePreview({
  recipients,
  channel,
  templateId,
  customSubject,
  customSmsBody,
  customEmailText,
  customEmailHtml,
  loading = false,
  title = 'True Resolved Message Preview',
  compact = false,
}: ResolvedMessagePreviewProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [emailViewMode, setEmailViewMode] = useState<'rendered' | 'text'>('rendered');

  // Keep index valid whenever recipient list changes size
  useEffect(() => {
    if (selectedIndex >= recipients.length) {
      setSelectedIndex(0);
    }
  }, [recipients.length, selectedIndex]);

  const activeRecipient = recipients[selectedIndex] || null;

  const resolved = useMemo(() => {
    if (!activeRecipient) return null;
    return resolveRecipientMessage({
      variables: activeRecipient.variables || {},
      templateId,
      customSubject,
      customSmsBody,
      customEmailText,
      customEmailHtml,
    });
  }, [
    activeRecipient,
    templateId,
    customSubject,
    customSmsBody,
    customEmailText,
    customEmailHtml,
  ]);

  const smsAnalysis = useMemo(() => {
    if (!resolved?.smsText) return null;
    return analyzeSmsText(resolved.smsText);
  }, [resolved?.smsText]);

  const wantsSms = channel === 'sms' || channel === 'both';
  const wantsEmail = channel === 'email' || channel === 'both';

  // Aggregate unresolved tokens across active channels
  const activeUnresolved = useMemo(() => {
    if (!resolved) return [];
    const tokens = new Set<string>();
    if (wantsSms) resolved.unresolvedSmsTokens.forEach((t) => tokens.add(t));
    if (wantsEmail) resolved.unresolvedEmailTokens.forEach((t) => tokens.add(t));
    return Array.from(tokens);
  }, [resolved, wantsSms, wantsEmail]);

  if (loading) {
    return (
      <div
        style={{
          background: '#f8fafc',
          border: '1px solid #cbd5e1',
          borderRadius: 12,
          padding: 16,
          fontSize: 12.5,
          color: '#475569',
        }}
      >
        Loading real recipient records to generate true message preview...
      </div>
    );
  }

  if (!activeRecipient || !resolved) {
    return (
      <div
        style={{
          background: '#fffbeb',
          border: '1px solid #fde68a',
          borderRadius: 12,
          padding: 14,
          fontSize: 12.5,
          color: '#92400e',
        }}
      >
        No eligible recipients matched your current selection to preview.
      </div>
    );
  }

  return (
    <div
      style={{
        background: '#f8fafc',
        border: '1px solid #cbd5e1',
        borderRadius: 12,
        padding: compact ? 12 : 16,
        display: 'grid',
        gap: 12,
      }}
    >
      {/* Header & Real Recipient Switcher */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          borderBottom: '1px solid #e2e8f0',
          paddingBottom: 10,
        }}
      >
        <div>
          <div
            style={{
              fontSize: 11,
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              color: '#0A1628',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span>🔎 {title}</span>
            <span
              style={{
                background: '#dcfce7',
                color: '#166534',
                padding: '2px 7px',
                borderRadius: 999,
                fontSize: 10,
                fontWeight: 700,
                textTransform: 'none',
              }}
            >
              Exact Send Output
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: '#475569', marginTop: 3 }}>
            Recipient {selectedIndex + 1} of {recipients.length}:{' '}
            <strong style={{ color: '#0f172a' }}>{activeRecipient.fullName}</strong>
            {' · '}
            <span>
              SMS:{' '}
              {activeRecipient.phone ? (
                <strong style={{ color: '#059669' }}>{activeRecipient.phone}</strong>
              ) : (
                <span style={{ color: '#b45309' }}>No phone (SMS skipped)</span>
              )}
            </span>
            {' · '}
            <span>
              Email:{' '}
              {activeRecipient.email ? (
                <strong style={{ color: '#1d4ed8' }}>{activeRecipient.email}</strong>
              ) : (
                <span style={{ color: '#b45309' }}>No email (Email skipped)</span>
              )}
            </span>
          </div>
        </div>

        {/* Prev / Selector / Next Controls */}
        {recipients.length > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              onClick={() =>
                setSelectedIndex((prev) => (prev - 1 + recipients.length) % recipients.length)
              }
              style={{
                padding: '4px 9px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontSize: 11.5,
                fontWeight: 700,
                color: '#334155',
                cursor: 'pointer',
              }}
            >
              ◀ Prev
            </button>

            <select
              value={selectedIndex}
              onChange={(e) => setSelectedIndex(Number(e.target.value))}
              aria-label="Select recipient to preview"
              style={{
                maxWidth: 210,
                padding: '4px 8px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontSize: 11.5,
                fontWeight: 600,
                color: '#0f172a',
              }}
            >
              {recipients.map((r, idx) => (
                <option key={r.id} value={idx}>
                  {idx + 1}. {r.fullName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setSelectedIndex((prev) => (prev + 1) % recipients.length)}
              style={{
                padding: '4px 9px',
                borderRadius: 6,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontSize: 11.5,
                fontWeight: 700,
                color: '#334155',
                cursor: 'pointer',
              }}
            >
              Next ▶
            </button>
          </div>
        )}
      </div>

      {/* Unresolved Placeholder Warning */}
      {activeUnresolved.length > 0 && (
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fca5a5',
            borderRadius: 8,
            padding: '10px 12px',
            color: '#991b1b',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          ⚠️ Unresolved placeholder detected:{' '}
          <span style={{ fontFamily: 'monospace', fontWeight: 800 }}>
            {activeUnresolved.join(', ')}
          </span>
          . Check spelling (supported tags:{' '}
          <code style={{ background: '#fee2e2', padding: '1px 4px', borderRadius: 4 }}>
            {'{memberName}'}
          </code>
          ,{' '}
          <code style={{ background: '#fee2e2', padding: '1px 4px', borderRadius: 4 }}>
            {'{firstName}'}
          </code>
          ,{' '}
          <code style={{ background: '#fee2e2', padding: '1px 4px', borderRadius: 4 }}>
            {'{degree}'}
          </code>
          ,{' '}
          <code style={{ background: '#fee2e2', padding: '1px 4px', borderRadius: 4 }}>
            {'{balance}'}
          </code>
          ) before sending.
        </div>
      )}

      {/* Channel Previews */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: wantsSms && wantsEmail && !compact ? '1fr 1fr' : '1fr',
          gap: 12,
        }}
      >
        {wantsSms && (
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderLeft: '4px solid #059669',
              borderRadius: 10,
              padding: 12,
              display: 'grid',
              gap: 8,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 11,
                fontWeight: 700,
                color: '#065f46',
              }}
            >
              <span>📱 Resolved SMS</span>
              {smsAnalysis && (
                <span style={{ color: '#475569', fontWeight: 600 }}>
                  {smsAnalysis.charCount} chars · {smsAnalysis.segments} segment
                  {smsAnalysis.segments === 1 ? '' : 's'} ({smsAnalysis.encoding})
                </span>
              )}
            </div>
            <div
              style={{
                fontSize: 12.5,
                color: '#0f172a',
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {resolved.smsText || <em style={{ color: '#94a3b8' }}>(Empty SMS message)</em>}
            </div>
          </div>
        )}

        {wantsEmail && (
          <div
            style={{
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderLeft: '4px solid #1d4ed8',
              borderRadius: 10,
              padding: 12,
              display: 'grid',
              gap: 8,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 11,
                fontWeight: 700,
                color: '#1e3a8a',
              }}
            >
              <span>📧 Resolved Email</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => setEmailViewMode('rendered')}
                  style={{
                    padding: '2px 7px',
                    borderRadius: 5,
                    border: '1px solid #cbd5e1',
                    background: emailViewMode === 'rendered' ? '#1e3a8a' : '#ffffff',
                    color: emailViewMode === 'rendered' ? '#ffffff' : '#475569',
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Formatted
                </button>
                <button
                  type="button"
                  onClick={() => setEmailViewMode('text')}
                  style={{
                    padding: '2px 7px',
                    borderRadius: 5,
                    border: '1px solid #cbd5e1',
                    background: emailViewMode === 'text' ? '#1e3a8a' : '#ffffff',
                    color: emailViewMode === 'text' ? '#ffffff' : '#475569',
                    fontSize: 10.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Plain Text
                </button>
              </div>
            </div>

            <div
              style={{
                fontSize: 12,
                fontWeight: 800,
                color: '#0A1628',
                background: '#f1f5f9',
                padding: '6px 10px',
                borderRadius: 6,
              }}
            >
              Subject: {resolved.emailSubject}
            </div>

            {emailViewMode === 'rendered' ? (
              <div
                style={{
                  fontSize: 12.5,
                  color: '#0f172a',
                  lineHeight: 1.5,
                  maxHeight: 260,
                  overflowY: 'auto',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  padding: 10,
                  background: '#ffffff',
                }}
                dangerouslySetInnerHTML={{ __html: resolved.emailHtml }}
              />
            ) : (
              <div
                style={{
                  fontSize: 12.5,
                  color: '#0f172a',
                  lineHeight: 1.5,
                  whiteSpace: 'pre-wrap',
                  maxHeight: 260,
                  overflowY: 'auto',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  padding: 10,
                  background: '#f8fafc',
                }}
              >
                {resolved.emailText}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
