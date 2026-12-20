'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Member } from '@/types/member';
import { formatDisplayDate, getMemberInitiationRecord } from '@/lib/utils/ksji-logic';

function value(v?: string | null) { return v && String(v).trim() ? v : '—'; }

export default function MemberSummaryCard({ member, editHref='/me/edit', showOwner=false }: { member: Member | null; editHref?: string; showOwner?: boolean }) {
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const copyToClipboard = (text: string, fieldName: string) => {
    if (!text || text === '—') return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  if (!member) return <div style={card}><h3 style={{ marginTop:0 }}>No member record found</h3><p style={{ color:'#53657d' }}>Your account exists, but your main member record has not been created yet.</p></div>;

  const emailText = member.email && member.email.trim() ? member.email.trim() : null;
  const phoneText = (member.phone || member.mobile) && String(member.phone || member.mobile).trim() ? String(member.phone || member.mobile).trim() : null;
  const initiationInfo = getMemberInitiationRecord(member);

  return (
    <div style={card}>
      <div style={{ display:'flex', justifyContent:'space-between', gap:16, alignItems:'start', flexWrap:'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '0 0 8px' }}>
            <h2 style={{ margin: 0 }}>
              {[member.title, member.first_name, member.other_names, member.surname].filter(Boolean).join(' ') || 'Unnamed member'}
            </h2>
            {member.status === 'Suspended' && (
              <span style={{ fontSize: 12, fontWeight: 800, padding: '3px 10px', borderRadius: 20, background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }}>
                ⚠️ Suspended {member.date_of_suspension ? `(${formatDisplayDate(member.date_of_suspension)})` : ''}
              </span>
            )}
            {member.status === 'Dismissed' && (
              <span style={{ fontSize: 12, fontWeight: 800, padding: '3px 10px', borderRadius: 20, background: '#fee2e2', color: '#991b1b', border: '1px solid #fecaca' }}>
                🚫 Dismissed {member.date_of_dismissal ? `(${formatDisplayDate(member.date_of_dismissal)})` : ''}
              </span>
            )}
            {(member.status === 'Deceased' || member.is_deceased) && (
              <span style={{ fontSize: 12, fontWeight: 800, padding: '3px 10px', borderRadius: 20, background: '#fdf4dc', color: '#854d0e', border: '1px solid #fde68a' }}>
                🕊️ Deceased
              </span>
            )}
            {member.status === 'Transfer-Out' && (
              <span style={{ fontSize: 12, fontWeight: 800, padding: '3px 10px', borderRadius: 20, background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' }}>
                📦 Transferred Out
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 14, color: '#53657d' }}>
            {emailText && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                ✉️ {emailText}
                <button
                  onClick={() => copyToClipboard(emailText, 'email')}
                  title="Copy email to clipboard"
                  style={copyBtnStyle}
                >
                  {copiedField === 'email' ? '✓ Copied' : '📋 Copy'}
                </button>
              </span>
            )}
            {phoneText && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                📞 {phoneText}
                <button
                  onClick={() => copyToClipboard(phoneText, 'phone')}
                  title="Copy phone to clipboard"
                  style={copyBtnStyle}
                >
                  {copiedField === 'phone' ? '✓ Copied' : '📋 Copy'}
                </button>
              </span>
            )}
            {!emailText && !phoneText && <span>No contact info registered</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Link href={showOwner && member.id ? `/registrar/members/${member.id}/id-card` : '/me/id-card'} style={{ textDecoration:'none', background:'#D4AF37', color:'#0f172a', padding:'10px 14px', borderRadius:10, fontWeight:800 }}>
            🪪 ID Card
          </Link>
          <Link href={editHref} style={{ textDecoration:'none', background:'#10233f', color:'#fff', padding:'10px 14px', borderRadius:10, fontWeight:700 }}>
            Edit main record
          </Link>
        </div>
      </div>

      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))', gap:16, marginTop:20 }}>
        <Field 
          label='Date of birth' 
          value={
            member.date_of_birth 
              ? formatDisplayDate(member.date_of_birth) 
              : (member.birth_month && member.birth_day 
                  ? `${member.birth_day} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][member.birth_month - 1]} (Year Unknown)` 
                  : '—')
          } 
        />
        <Field label='Nationality' value={value(member.nationality)} />
        <Field label='Home region' value={value(member.home_region)} />
        <Field label='Marital status' value={value(member.marital_status)} />
        <Field label='Employment' value={value(member.emp_status)} />
        <Field label='Occupation' value={value(member.occupation)} />
        <Field label='Workplace' value={value(member.workplace)} />
        <Field label='Residential address' value={value(member.residential_address)} />
        {member.home_latitude != null && member.home_longitude != null && (
          <div>
            <div style={{ fontSize: 12, color: '#53657d', marginBottom: 4 }}>Home Location Pin</div>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${member.home_latitude},${member.home_longitude}`}
              target='_blank'
              rel='noopener noreferrer'
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#047857',
                background: '#ECFDF5',
                border: '1px solid #A7F3D0',
                padding: '4px 10px',
                borderRadius: 6,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              📍 View on Google Maps ↗
            </a>
          </div>
        )}

        {/* 1. ORDER-WIDE INITIATION */}
        <div>
          <Field 
            label='Initiation Date (KSJI)' 
            value={
              initiationInfo.initiationDate 
                ? `${formatDisplayDate(initiationInfo.initiationDate)}${initiationInfo.initiationPlace ? ` (${initiationInfo.initiationPlace})` : ''}`
                : (initiationInfo.isTransferee ? `Prior to Transfer (${initiationInfo.transferFrom || 'Transfer'})` : '—')
            } 
          />
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
            Order-wide Fraternal Seniority
          </div>
        </div>

        {/* 2. LOCAL COMMANDERY #500 TENANCY */}
        <div>
          <Field label='Date joined KSJI #500' value={formatDisplayDate(member.date_joined)} />
          {member.transfer_from && (
            <div style={{ fontSize: 11, color: '#0369a1', marginTop: 2, fontWeight: 600 }}>
              Transferred from: {member.transfer_from}
            </div>
          )}
          {member.date_joined && (
            <div style={{ marginTop: 6 }}>
              <Link 
                href={`/registrar/members?cohort=${member.date_joined}`}
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#1d4ed8',
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  padding: '3px 8px',
                  borderRadius: 6,
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  lineHeight: 1.4,
                  transition: 'background 0.15s'
                }}
              >
                <span>👥</span> View Cohort Batch →
              </Link>
            </div>
          )}
        </div>

        {/* 3. LIFECYCLE & DISCIPLINARY STANDING */}
        {member.date_of_suspension && (
          <Field label='Date of suspension' value={formatDisplayDate(member.date_of_suspension)} />
        )}
        {member.date_of_dismissal && (
          <Field label='Date of dismissal' value={formatDisplayDate(member.date_of_dismissal)} />
        )}
        {member.date_of_reinstatement && (
          <Field label='Date of reinstatement' value={formatDisplayDate(member.date_of_reinstatement)} />
        )}
        {member.transfer_date && (
          <Field label='Date of transfer out' value={formatDisplayDate(member.transfer_date)} />
        )}
      </div>
    </div>
  );
}

function Field({ label, value }: { label:string; value:string }) { 
  return <div><div style={{ fontSize:12, color:'#53657d', marginBottom:4 }}>{label}</div><div style={{ fontWeight:600 }}>{value}</div></div>; 
}

const copyBtnStyle: React.CSSProperties = {
  background: '#f1f5f9',
  border: '1px solid #cbd5e1',
  borderRadius: 6,
  padding: '2px 8px',
  fontSize: 11,
  fontWeight: 600,
  color: '#334155',
  cursor: 'pointer',
  marginLeft: 4,
};

const card: React.CSSProperties = { background:'#fff', padding:20, borderRadius:16, boxShadow:'0 8px 24px rgba(16,35,63,0.08)' };

