import React from 'react';
import Link from 'next/link';
import { getMilestonesAndEligibilityData } from '@/services/milestonesService';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';

export default async function JubileeAndEligibilityWidget() {
  const data = await getMilestonesAndEligibilityData({ upcomingWindowDays: 180 });
  const { jubilees, allMajorJubileesCount, candidates, countsByTarget, botRecipients } = data;

  const topJubilees = jubilees.slice(0, 5);
  const topCandidates = candidates.slice(0, 5);

  const totalDueReady =
    countsByTarget.secondThirdReady + countsByTarget.fourthReady + countsByTarget.fifthReady;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
        gap: 20,
        marginBottom: 32,
      }}
    >
      {/* ── CARD 1: FRATERNAL JUBILEE TRACKER ── */}
      <div className="card" style={{ borderLeft: '4px solid #d4af37', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#b45309', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                Fraternal Anniversaries • Next 180 Days &amp; Current Year
              </div>
              <h3 style={{ margin: '2px 0 0', color: 'var(--navy)', fontWeight: 900, fontSize: 17 }}>
                🏆 Fraternal Jubilee Tracker
              </h3>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {allMajorJubileesCount > 0 && (
                <span style={{ fontSize: 11, fontWeight: 800, background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', padding: '3px 9px', borderRadius: 999 }}>
                  {allMajorJubileesCount} Major (25/40/50)
                </span>
              )}
              <span style={{ fontSize: 11, fontWeight: 800, background: '#f1f5f9', color: '#334155', padding: '3px 9px', borderRadius: 999 }}>
                {jubilees.length} Total
              </span>
            </div>
          </div>

          {topJubilees.length === 0 ? (
            <div style={{ padding: '20px 14px', textAlign: 'center', background: '#f8fafc', borderRadius: 10, color: '#64748b', fontSize: 13 }}>
              No brothers reaching 10, 20, 25, 30, 40, or 50-year milestones within this window.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {topJubilees.map((item) => (
                <div
                  key={`${item.memberId}-${item.milestone.years}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: item.isMajorJubilee ? '#fffbeb' : '#f8fafc',
                    border: `1px solid ${item.isMajorJubilee ? '#fcd34d' : '#e2e8f0'}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <span style={{ fontSize: 20, flexShrink: 0 }}>{item.milestone.icon}</span>
                    <div style={{ minWidth: 0 }}>
                      <Link
                        href={`/registrar/members/${item.memberId}`}
                        style={{
                          fontWeight: 800,
                          fontSize: 13.5,
                          color: 'var(--navy)',
                          textDecoration: 'none',
                          display: 'block',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.fullName}
                      </Link>
                      <div style={{ fontSize: 11.5, color: item.isMajorJubilee ? '#92400e' : '#475569', fontWeight: 700 }}>
                        {item.milestone.title}
                      </div>
                      <div style={{ fontSize: 10.5, color: '#64748b' }}>
                        Initiated {formatDisplayDate(item.initiationDate)} • Date: {formatDisplayDate(item.milestone.anniversaryDate)}
                      </div>
                    </div>
                  </div>

                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: '3px 9px',
                      borderRadius: 999,
                      whiteSpace: 'nowrap',
                      background: item.daysUntil === 0 ? '#dcfce7' : item.daysUntil > 0 ? '#e0f2fe' : '#f3e8ff',
                      color: item.daysUntil === 0 ? '#166534' : item.daysUntil > 0 ? '#0369a1' : '#6b21a8',
                    }}
                  >
                    {item.timingLabel}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, color: '#64748b' }}>
            {jubilees.length > 5 ? `+${jubilees.length - 5} more milestones in full tracker` : 'Plan scrolls, medals & BOT citations'}
          </span>
          <Link
            href="/registrar/governance/milestones?tab=jubilees"
            style={{
              fontSize: 12,
              fontWeight: 800,
              color: '#0A1628',
              background: '#D4AF37',
              padding: '7px 14px',
              borderRadius: 8,
              textDecoration: 'none',
            }}
          >
            View Jubilee Roll &amp; Notify →
          </Link>
        </div>
      </div>

      {/* ── CARD 2: EXEMPLIFICATION ELIGIBILITY TRACKER ── */}
      <div className="card" style={{ borderLeft: '4px solid #1e3a8a', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#1e3a8a', textTransform: 'uppercase', letterSpacing: 0.8 }}>
                Exemplification Advancement &amp; BOT Nominations
              </div>
              <h3 style={{ margin: '2px 0 0', color: 'var(--navy)', fontWeight: 900, fontSize: 17 }}>
                ⚔️ Exemplification Due Tracker
              </h3>
            </div>
            <span style={{ fontSize: 11, fontWeight: 800, background: '#dbeafe', color: '#1e40af', padding: '3px 10px', borderRadius: 999 }}>
              {totalDueReady} Qualified Now
            </span>
          </div>

          {/* 3 Tier Summary Counters */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 14 }}>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
              <div style={{ fontSize: 10, fontWeight: 800, color: '#64748b' }}>2nd &amp; 3rd Deg.</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#4f46e5' }}>{countsByTarget.secondThirdReady}</div>
              <div style={{ fontSize: 10, color: '#64748b' }}>due now</div>
            </div>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
              <div style={{ fontSize: 10, fontWeight: 800, color: '#64748b' }}>4th (Chevalier)</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#0369a1' }}>
                {countsByTarget.fourthReady}
                {countsByTarget.fourthUniformNeeded > 0 && (
                  <span style={{ fontSize: 11, color: '#d97706', fontWeight: 700 }}> +{countsByTarget.fourthUniformNeeded}</span>
                )}
              </div>
              <div style={{ fontSize: 10, color: '#64748b' }}>
                {countsByTarget.fourthUniformNeeded > 0 ? 'due + missing uniform date' : '≥ 3 yrs 1st uniform use'}
              </div>
            </div>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', textAlign: 'center' }}>
              <div style={{ fontSize: 10, fontWeight: 800, color: '#64748b' }}>5th (Noble)</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#b45309' }}>{countsByTarget.fifthReady}</div>
              <div style={{ fontSize: 10, color: '#64748b' }}>10yr uniform / 15yr svc</div>
            </div>
          </div>

          {topCandidates.length === 0 ? (
            <div style={{ padding: '16px 14px', textAlign: 'center', background: '#f8fafc', borderRadius: 10, color: '#64748b', fontSize: 13 }}>
              All active living brothers are currently up to date on recorded exemplifications.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {topCandidates.map((c) => (
                <div
                  key={`${c.memberId}-${c.targetDegree}`}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 12px',
                    borderRadius: 10,
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <Link
                      href={`/registrar/members/${c.memberId}`}
                      style={{
                        fontWeight: 800,
                        fontSize: 13,
                        color: 'var(--navy)',
                        textDecoration: 'none',
                        display: 'block',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {c.fullName}
                    </Link>
                    <div style={{ fontSize: 11, color: '#475569' }}>
                      {c.currentDegreeLabel} → <strong style={{ color: '#1e3a8a' }}>{c.targetLabel}</strong> ({c.yearsOfService} yrs)
                    </div>
                  </div>

                  <span
                    style={{
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: '3px 8px',
                      borderRadius: 6,
                      whiteSpace: 'nowrap',
                      background:
                        c.readinessStatus === 'ready'
                          ? '#dcfce7'
                          : c.readinessStatus === 'uniform_needed'
                          ? '#fef3c7'
                          : '#f1f5f9',
                      color:
                        c.readinessStatus === 'ready'
                          ? '#166534'
                          : c.readinessStatus === 'uniform_needed'
                          ? '#92400e'
                          : '#475569',
                    }}
                  >
                    {c.readinessStatus === 'ready'
                      ? 'Ready'
                      : c.readinessStatus === 'uniform_needed'
                      ? 'Needs Uniform'
                      : 'Approaching'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Link
            href="/registrar/governance/milestones?tab=same_date"
            style={{ fontSize: 11.5, color: '#1e3a8a', fontWeight: 700, textDecoration: 'none' }}
          >
            🤝 Same-Date Exemplification Groups →
          </Link>
          <Link
            href="/registrar/governance/milestones?tab=exemplifications"
            style={{
              fontSize: 12,
              fontWeight: 800,
              color: '#ffffff',
              background: '#10233F',
              padding: '7px 14px',
              borderRadius: 8,
              textDecoration: 'none',
            }}
          >
            Prompt Brothers / Notify BOT →
          </Link>
        </div>
      </div>
    </div>
  );
}
