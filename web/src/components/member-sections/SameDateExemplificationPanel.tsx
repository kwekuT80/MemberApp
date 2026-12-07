'use client';

import React from 'react';
import Link from 'next/link';
import { MemberSameDateCohort } from '@/services/degreesService';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';

interface Props {
  cohorts: MemberSameDateCohort[];
  isRegistrar?: boolean;
}

export default function SameDateExemplificationPanel({
  cohorts,
  isRegistrar = false,
}: Props) {
  const cohortsWithMatches = cohorts.filter((c) => c.companions.length > 0);
  if (cohorts.length === 0) return null;

  return (
    <div
      className="card"
      style={{
        borderLeft: '4px solid #C9A84C',
        background: '#ffffff',
        display: 'grid',
        gap: 16,
      }}
    >
      <div>
        <div
          style={{
            fontSize: 11,
            fontWeight: 800,
            color: '#b45309',
            textTransform: 'uppercase',
            letterSpacing: 0.8,
          }}
        >
          Fraternal Memory Jogger • Historical Record Cross-Reference
        </div>
        <h3 style={{ margin: '4px 0 6px', fontSize: 17, fontWeight: 900, color: 'var(--navy)' }}>
          🤝 Brothers Sharing the Same Exemplification &amp; Date
        </h3>
        <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
          Note: Sharing an exemplification date does not automatically guarantee everyone attended the same ceremony or venue, but recorded locations below can help verify incomplete historical records.
        </p>
      </div>

      {cohortsWithMatches.length === 0 ? (
        <div
          style={{
            padding: '14px 16px',
            borderRadius: 10,
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            fontSize: 12.5,
            color: '#64748b',
          }}
        >
          No other brothers on file currently share an identical recorded exemplification &amp; date with these entries.
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {cohortsWithMatches.map((cohort) => (
            <div
              key={cohort.groupKey}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 12,
                padding: '14px 16px',
                background: '#f8fafc',
                display: 'grid',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontWeight: 900, fontSize: 14, color: '#0A1628' }}>
                    {cohort.degreeLabel} — {formatDisplayDate(cohort.degreeDate)}
                  </div>
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>
                    Recorded venue on this profile:{' '}
                    <strong style={{ color: cohort.selfPlace ? '#0f172a' : '#b45309' }}>
                      {cohort.selfPlace || 'Not recorded yet'}
                    </strong>
                    {cohort.knownPlaces.length > 0 && (
                      <span>
                        {' '}• Venues mentioned across group:{' '}
                        <strong>{cohort.knownPlaces.join(' / ')}</strong>
                      </span>
                    )}
                  </div>
                </div>

                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    background: '#e0f2fe',
                    color: '#0369a1',
                    padding: '3px 10px',
                    borderRadius: 999,
                  }}
                >
                  {cohort.companions.length} Other Brother{cohort.companions.length === 1 ? '' : 's'}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
                  gap: 8,
                }}
              >
                {cohort.companions.map((comp) => {
                  const inner = (
                    <div
                      style={{
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: 8,
                        padding: '8px 10px',
                        display: 'grid',
                        gap: 3,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 800, fontSize: 12.5, color: '#0A1628' }}>
                          {comp.fullName}
                        </span>
                        {comp.isDeceased && (
                          <span style={{ fontSize: 10, fontWeight: 700, background: '#f3e8ff', color: '#6b21a8', padding: '1px 6px', borderRadius: 4 }}>
                            🕊️ Memorial
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: comp.degreePlace ? '#15803d' : '#b45309', fontWeight: 600 }}>
                        {comp.degreePlace ? `📍 ${comp.degreePlace}` : '📍 Venue not recorded'}
                      </div>
                    </div>
                  );

                  return isRegistrar ? (
                    <Link
                      key={comp.memberId}
                      href={`/registrar/members/${comp.memberId}/exemplification`}
                      style={{ textDecoration: 'none' }}
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div key={comp.memberId}>{inner}</div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
