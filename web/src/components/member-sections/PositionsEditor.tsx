'use client';

import React, { useMemo, useState } from 'react';
import { savePositions } from '@/services/positionsService';
import { PositionRecord } from '@/types/position';
import {
  formatDisplayDate,
  isPositionActive,
  isPositionConcluded,
} from '@/lib/utils/ksji-logic';

const toInputDate = (value?: string | null) => {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const mdy = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const [, mm, dd, yyyy] = mdy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return '';
};

const fromInputDate = (value?: string | null) => {
  if (!value) return null;
  return value;
};

const HIERARCHY_LEVELS = [
  'Local',
  'Battalion',
  'District',
  'Regiment',
  'Grand Commandery',
  'Supreme Subordinate Commandery',
  'Supreme Commandery',
  'Chevaliers (4th Degree)',
  'Nobles Temple',
];

const RANK_OPTIONS = [
  '2nd Lt.',
  '1st Lt.',
  'Capt.',
  'Major',
  'Lt. Col.',
  'Col.',
  'Brig. Gen.',
  'Maj. Gen.',
  'Lt. Gen.',
  'Gen.',
  'Adjutant Gen.',
  'Paymaster Gen.',
  'Judge-Advocate Gen.',
];

const POSITION_DATA: Record<string, string[]> = {
  'Local': [
    'President',
    '1st Vice President',
    '2nd Vice President',
    'Recording & Corresponding Secretary',
    'Assistant Secretary',
    'Financial Secretary',
    'Treasurer',
    '1st Trustee',
    '2nd Trustee',
    '3rd Trustee',
    'Commander',
    'First Vice Commander',
    'Second Vice Commander',
    'Messenger',
    'Sergeant-at-Arms',
    'Guard',
    'Cadet Organizer',
  ],
  'Battalion': [
    'Battalion Commander',
    '1st Vice Commander',
    '2nd Vice Commander',
    'Adjutant',
    'Inspector',
    'Paymaster',
    'Quartermaster',
  ],
  'District': [
    'District Commander',
    '1st Vice Commander',
    '2nd Vice Commander',
    'Adjutant',
    'Inspector',
    'Paymaster',
    'Quartermaster',
    'District Cadet Coordinator',
  ],
  'Regiment': [
    'Regimental Commander',
    '1st Vice Commander',
    '2nd Vice Commander',
    'Adjutant',
    'Inspector',
    'Paymaster',
    'Quartermaster',
    'Regimental Cadet Coordinator',
  ],
  'Grand Commandery': [
    'Spiritual Director',
    'Grand President',
    'Past Grand President',
    '1st Vice President',
    '2nd Vice President',
    'Grand Secretary',
    'Grand Treasurer',
    'Grand Financial Secretary',
    'Grand Judge Advocate',
    'Grand Trustee (1st)',
    'Grand Trustee (2nd)',
    'Grand Trustee (3rd)',
    'Grand Messenger',
    'Grand Sergeant-at-Arms',
    'Grand Guard',
    'Assistant Grand Secretary',
    'Grand Organizer',
    'Grand Deputy Organizer',
    'Grand Cadet Organizer',
  ],
  'Supreme Subordinate Commandery': [
    'Supreme Subordinate Spiritual Director',
    'Supreme Subordinate President',
    'Supreme Subordinate First Vice President',
    'Supreme Subordinate Second Vice President',
    'Supreme Subordinate Secretary',
    'Supreme Subordinate Treasurer',
    'Supreme Subordinate Judge Advocate',
    'Supreme Subordinate Trustee (1)',
    'Supreme Subordinate Trustee (2)',
  ],
  'Supreme Commandery': [
    'Supreme President',
    'Supreme First Vice-President',
    'Supreme Second Vice-President',
    'Supreme Secretary',
    'Supreme Treasurer',
    'Supreme Trustee (1)',
    'Supreme Trustee (2)',
    'Supreme Spiritual Director',
    'Supreme Counsel',
    'Inspector-General',
    'Quartermaster-General',
    'Supreme Organizer',
    'Aide-de-Camp',
  ],
  'Chevaliers (4th Degree)': [
    'Grand Master',
    '1st Vice Grand Master',
    '2nd Vice Grand Master',
    'Scribe',
    'Financial Secretary',
    'Treasurer',
    '1st Inspector',
    '2nd Inspector',
  ],
  'Nobles Temple': [
    'Noble Grand Master',
    '1st Vice Grand Master',
    '2nd Vice Grand Master',
    'Noble Scribe',
    'Noble Keeper of the Exchequer',
    'Spiritual Director',
  ],
};

function formatTenureRange(from?: string | null, to?: string | null): string {
  if (!from && !to) return 'Dates not recorded';
  const startLabel = from ? formatDisplayDate(from) : 'Start date unknown';
  const endLabel = to ? formatDisplayDate(to) : 'Present';
  return `${startLabel} – ${endLabel}`;
}

export default function PositionsEditor({
  memberId,
  initialPositions,
}: {
  memberId: string;
  initialPositions: any[];
}) {
  const normalizeInitial = () =>
    initialPositions.length
      ? initialPositions.map((p) => ({
          ...p,
          date_from: toInputDate(p.date_from),
          date_to: toInputDate(p.date_to),
        }))
      : [];

  const [positions, setPositions] = useState<PositionRecord[]>(normalizeInitial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  const sortedViewPositions = useMemo(() => {
    return [...positions].sort((a, b) => {
      const aActive = isPositionActive(a);
      const bActive = isPositionActive(b);
      if (aActive && !bActive) return -1;
      if (!aActive && bActive) return 1;

      const aDated = Boolean(a.date_from || a.date_to);
      const bDated = Boolean(b.date_from || b.date_to);
      if (aDated && !bDated) return -1;
      if (!aDated && bDated) return 1;

      return String(b.date_from || '').localeCompare(String(a.date_from || ''));
    });
  }, [positions]);

  const activeCount = useMemo(
    () => positions.filter((p) => isPositionActive(p)).length,
    [positions]
  );

  function update(index: number, key: string, value: string) {
    setPositions((items) =>
      items.map((item, i) => (i === index ? { ...item, [key]: value } : item))
    );
  }

  async function handleSave() {
    setBusy(true);
    setError(null);
    setMessage(null);

    const existingIds = initialPositions.filter((p) => p.id).map((p) => p.id) as string[];
    const currentIds = positions.filter((p) => p.id).map((p) => p.id) as string[];
    const toDelete = existingIds.filter((id) => !currentIds.includes(id));

    const formattedPositions = positions.map((p) => ({
      ...p,
      date_from: fromInputDate(p.date_from),
      date_to: fromInputDate(p.date_to),
      level: p.level || 'Local',
      rank: p.rank || null,
    }));

    const result = await savePositions(memberId, formattedPositions, toDelete);
    if (!result.success) {
      setError(result.error || 'Failed to save position records.');
      setBusy(false);
      return;
    }

    setMessage('Position records saved.');
    setBusy(false);
    setIsEditing(false);
    window.location.reload();
  }

  return (
    <div style={cardStyle}>
      {/* Clean Header */}
      <div style={headerRowStyle}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0F172A' }}>
            Leadership &amp; Offices Held
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748B' }}>
            {positions.length === 0
              ? 'Record appointments and elected offices across all Commandery levels.'
              : `${positions.length} ${positions.length === 1 ? 'office' : 'offices'} on record${
                  activeCount > 0 ? ` • ${activeCount} currently active` : ''
                }`}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {!isEditing ? (
            <button type="button" onClick={() => setIsEditing(true)} style={secondaryButton}>
              ✏️ Edit Records
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                setPositions((items) => [
                  ...items,
                  { position_title: '', date_from: '', date_to: '', level: 'Local', rank: '' },
                ])
              }
              style={secondaryButton}
            >
              + Add Position
            </button>
          )}
        </div>
      </div>

      {/* Minimalist View Mode */}
      {!isEditing && (
        <>
          {sortedViewPositions.length === 0 ? (
            <div style={emptyStateStyle}>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#334155' }}>
                No position records on file yet
              </div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 4 }}>
                Click <strong>Edit Records</strong> above to log Local, Battalion, District, Regimental, Grand, or Supreme offices.
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {sortedViewPositions.map((position, index) => {
                const level = position.level || 'Local';
                const active = isPositionActive(position);
                const concluded = isPositionConcluded(position);

                return (
                  <div
                    key={position.id || index}
                    style={{
                      ...timelineItemStyle,
                      borderLeft: `3px solid ${active ? '#10233F' : '#CBD5E1'}`,
                      background: active ? '#FAFBFD' : '#FFFFFF',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}>
                          {position.position_title || 'Untitled Office'}
                        </span>
                        <span style={levelPillStyle}>{level}</span>
                      </div>

                      {active ? (
                        <span style={activeBadgeStyle}>Active • Incumbent</span>
                      ) : concluded ? (
                        <span style={concludedBadgeStyle}>Concluded</span>
                      ) : (
                        <span style={undatedBadgeStyle}>Dates Unspecified</span>
                      )}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 14,
                        flexWrap: 'wrap',
                        fontSize: 13,
                        color: '#64748B',
                      }}
                    >
                      <span>{formatTenureRange(position.date_from, position.date_to)}</span>
                      {position.rank && (
                        <span>
                          • Military Rank: <strong style={{ color: '#334155', fontWeight: 600 }}>{position.rank}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Clean Edit Mode */}
      {isEditing && (
        <div style={{ display: 'grid', gap: 14 }}>
          {positions.length === 0 && (
            <div style={emptyStateStyle}>
              <div style={{ fontSize: 13, color: '#64748B' }}>
                Click <strong>+ Add Position</strong> above to add an office, or <strong>Save Changes</strong> to confirm removals.
              </div>
            </div>
          )}

          {positions.map((position, index) => {
            const currentLevel = position.level || 'Local';
            const availableTitles = POSITION_DATA[currentLevel] || [];
            const hasCustomTitle =
              Boolean(position.position_title) &&
              !availableTitles.includes(position.position_title as string);

            return (
              <div key={position.id || index} style={editRowStyle}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingBottom: 8,
                    borderBottom: '1px solid #E2E8F0',
                  }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.6, color: '#64748B' }}>
                    Position #{index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPositions((items) => items.filter((_, i) => i !== index))}
                    style={dangerLinkStyle}
                  >
                    Remove
                  </button>
                </div>

                <div style={editGridStyle}>
                  <label className="input-group">
                    <span className="label">Level of Jurisdiction</span>
                    <select
                      className="select"
                      value={currentLevel}
                      onChange={(e) => {
                        update(index, 'level', e.target.value);
                        update(index, 'position_title', '');
                      }}
                    >
                      {HIERARCHY_LEVELS.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="input-group">
                    <span className="label">Position Title</span>
                    <select
                      className="select"
                      value={position.position_title || ''}
                      onChange={(e) => update(index, 'position_title', e.target.value)}
                    >
                      <option value="">Select…</option>
                      {hasCustomTitle && (
                        <option value={position.position_title || ''}>
                          {position.position_title}
                        </option>
                      )}
                      {availableTitles.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="input-group">
                    <span className="label">Military Rank (if applicable)</span>
                    <select
                      className="select"
                      value={position.rank || ''}
                      onChange={(e) => update(index, 'rank', e.target.value)}
                    >
                      <option value="">None / Not Applicable</option>
                      {RANK_OPTIONS.map((rank) => (
                        <option key={rank} value={rank}>
                          {rank}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="input-group">
                    <span className="label">Start Date</span>
                    <input
                      type="date"
                      className="input"
                      value={position.date_from || ''}
                      onChange={(e) => update(index, 'date_from', e.target.value)}
                    />
                  </label>

                  <label className="input-group">
                    <span className="label">End Date (leave blank if incumbent)</span>
                    <input
                      type="date"
                      className="input"
                      value={position.date_to || ''}
                      onChange={(e) => update(index, 'date_to', e.target.value)}
                    />
                  </label>
                </div>
              </div>
            );
          })}

          <div
            style={{
              display: 'flex',
              gap: 10,
              alignItems: 'center',
              flexWrap: 'wrap',
              paddingTop: 14,
              borderTop: '1px solid #E2E8F0',
            }}
          >
            <button type="button" onClick={handleSave} disabled={busy} className="btn-primary">
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setError(null);
                setPositions(normalizeInitial());
              }}
              disabled={busy}
              style={secondaryButton}
            >
              Cancel
            </button>
            {message && <span style={{ color: '#047857', fontSize: 13, fontWeight: 600 }}>✓ {message}</span>}
            {error && <span style={{ color: '#B91C1C', fontSize: 13, fontWeight: 600 }}>⚠ {error}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#FFFFFF',
  padding: 24,
  borderRadius: 14,
  border: '1px solid #E2E8F0',
  boxShadow: '0 4px 16px rgba(15, 23, 42, 0.04)',
  display: 'grid',
  gap: 18,
};

const headerRowStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 12,
  paddingBottom: 14,
  borderBottom: '1px solid #E2E8F0',
};

const emptyStateStyle: React.CSSProperties = {
  padding: '28px 20px',
  textAlign: 'center',
  background: '#F8FAFC',
  border: '1px dashed #CBD5E1',
  borderRadius: 12,
};

const timelineItemStyle: React.CSSProperties = {
  padding: '14px 16px',
  borderTop: '1px solid #E2E8F0',
  borderRight: '1px solid #E2E8F0',
  borderBottom: '1px solid #E2E8F0',
  borderRadius: 10,
  display: 'grid',
  gap: 6,
};

const levelPillStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: '#475569',
  background: '#F1F5F9',
  border: '1px solid #E2E8F0',
  padding: '2px 8px',
  borderRadius: 6,
};

const activeBadgeStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: '#047857',
  background: '#ECFDF5',
  border: '1px solid #A7F3D0',
  padding: '3px 9px',
  borderRadius: 20,
};

const concludedBadgeStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: '#64748B',
  background: '#F8FAFC',
  border: '1px solid #E2E8F0',
  padding: '3px 9px',
  borderRadius: 20,
};

const undatedBadgeStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: '#B45309',
  background: '#FFFBEB',
  border: '1px solid #FDE68A',
  padding: '3px 9px',
  borderRadius: 20,
};

const editRowStyle: React.CSSProperties = {
  padding: 16,
  background: '#F8FAFC',
  border: '1px solid #E2E8F0',
  borderRadius: 12,
  display: 'grid',
  gap: 14,
};

const editGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
  gap: 14,
};

const secondaryButton: React.CSSProperties = {
  padding: '8px 14px',
  borderRadius: 8,
  border: '1px solid #CBD5E1',
  background: '#FFFFFF',
  color: '#1E293B',
  fontSize: 13,
  fontWeight: 700,
  cursor: 'pointer',
};

const dangerLinkStyle: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid transparent',
  color: '#B91C1C',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  padding: '2px 6px',
  borderRadius: 6,
};
