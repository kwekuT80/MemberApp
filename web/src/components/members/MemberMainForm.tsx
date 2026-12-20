'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { Member } from '@/types/member';
import { saveMember } from '@/services/memberService';
import { uploadMemberPhoto } from '@/services/photoService';
import { formatDisplayDate } from '@/lib/utils/ksji-logic';
import HomeLocationPicker from '@/components/members/HomeLocationPicker';

interface Props {
  initialMember: Member | null;
  mode: 'self' | 'registrar';
  redirectTo?: string;
}

const TITLES = ['Bro.', 'Sir', 'Rev.', 'Dr.', 'Prof.', 'N/B'];
const MARITAL = ['Married', 'Single', 'Widowed', 'Religious', 'Separated'];
const EMP_STATUS = ['Employed', 'Self-employed', 'Unemployed', 'Student', 'Retired'];
const STATUSES = ['Active', 'Suspended', 'Dismissed', 'Transfer-In', 'Transfer-Out', 'Deceased'];

function formatDegreeSummary(d: any): string {
  if (!d) return '';
  const parts: string[] = [];
  if (d.degree_date) parts.push(formatDisplayDate(d.degree_date));
  if (d.degree_place) parts.push(d.degree_place);
  return parts.join(' — ');
}

export default function MemberMainForm({ initialMember, mode, redirectTo }: Props) {
  const supabase = createClient();
  const TABS = mode === 'registrar' 
    ? ['Bio', 'Family', 'Employment', 'Exemplifications', 'Uniform & Ranks', 'Lifecycle']
    : ['Bio', 'Family', 'Employment'];
    
  const [activeTab, setActiveTab] = useState(0);
  const [form, setForm] = useState<any>(initialMember || { status: 'Active' });
  const [degreesList, setDegreesList] = useState<any[]>(
    Array.isArray((initialMember as any)?.degrees) ? (initialMember as any).degrees : []
  );
  const [positionsList, setPositionsList] = useState<any[]>(
    Array.isArray((initialMember as any)?.positions) ? (initialMember as any).positions : []
  );
  const [spouseRecord, setSpouseRecord] = useState<any>(
    Array.isArray((initialMember as any)?.spouse) ? (initialMember as any).spouse[0] : ((initialMember as any)?.spouse || null)
  );
  const [dependentsList, setDependentsList] = useState<any[]>(
    Array.isArray((initialMember as any)?.dependents) ? (initialMember as any).dependents : []
  );
  const [childrenList, setChildrenList] = useState<any[]>(
    Array.isArray((initialMember as any)?.children) ? (initialMember as any).children : []
  );

  const [regions, setRegions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Initialize degree fields from degrees table if currently empty
  useEffect(() => {
    if (degreesList.length > 0) {
      setForm((prev: any) => {
        const d1 = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('1st'));
        const d23 = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('2nd') || d.degree_type?.toLowerCase().includes('3rd'));
        const d4 = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('4th'));
        const dNoble = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('noble') || d.degree_type?.toLowerCase().includes('5th'));

        const updates: any = {};
        if (!prev.degree1_place && d1) updates.degree1_place = formatDegreeSummary(d1);
        if (!prev.degree23_place && d23) updates.degree23_place = formatDegreeSummary(d23);
        if (!prev.degree4_place && d4) updates.degree4_place = formatDegreeSummary(d4);
        if (!prev.degree_noble_place && dNoble) updates.degree_noble_place = formatDegreeSummary(dNoble);

        return Object.keys(updates).length > 0 ? { ...prev, ...updates } : prev;
      });
    }
  }, [degreesList]);

  // Auto-populate uniform positions from positionsList if empty (ordered most recent / current first)
  useEffect(() => {
    if (positionsList.length > 0) {
      setForm((prev: any) => {
        if (!prev.uniform_positions) {
          const sorted = [...positionsList].sort((a: any, b: any) => {
            const aHas = !!(a.date_from || a.date_to);
            const bHas = !!(b.date_from || b.date_to);
            if (aHas && !bHas) return -1;
            if (!aHas && bHas) return 1;
            return String(b.date_from || '').localeCompare(String(a.date_from || ''));
          });
          const titles = Array.from(new Set(sorted.map((p: any) => p.position_title).filter(Boolean))).join(', ');
          return titles ? { ...prev, uniform_positions: titles } : prev;
        }
        return prev;
      });
    }
  }, [positionsList]);

  // Fetch relational records if not loaded on initialMember
  useEffect(() => {
    async function loadRelationalData() {
      if (!form.id) return;

      if (degreesList.length === 0) {
        const { data: dData } = await supabase.from('degrees').select('*').eq('member_id', form.id).order('degree_date', { ascending: true });
        if (dData && dData.length > 0) setDegreesList(dData);
      }

      if (positionsList.length === 0) {
        const { data: pData } = await supabase.from('positions').select('*').eq('member_id', form.id);
        if (pData && pData.length > 0) setPositionsList(pData);
      }

      if (!spouseRecord) {
        const { data: sData } = await supabase.from('spouse').select('*').eq('member_id', form.id).maybeSingle();
        if (sData) setSpouseRecord(sData);
      }

      if (dependentsList.length === 0) {
        const { data: depData } = await supabase.from('dependents').select('*').eq('member_id', form.id);
        if (depData && depData.length > 0) setDependentsList(depData);
      }

      if (childrenList.length === 0) {
        const { data: chData } = await supabase.from('children').select('*').eq('member_id', form.id);
        if (chData && chData.length > 0) setChildrenList(chData);
      }
    }
    loadRelationalData();
  }, [form.id, supabase]);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);
    try {
      const url = await uploadMemberPhoto(file);
      updateField('photo_url', url);
      setMessage('Photo uploaded successfully.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  useEffect(() => {
    async function loadRegions() {
      const { data, error } = await supabase.from('regions').select('region_name').order('region_name');
      if (!error) {
        setRegions((data || []).map((item: any) => item.region_name || '').filter(Boolean));
      }
    }
    loadRegions();
  }, [supabase]);

  function updateField(key: string, value: any) {
    setForm((current: any) => {
      const updated = { ...current, [key]: value };
      if (key === 'date_of_birth') {
        if (value) {
          const parts = String(value).split('-');
          if (parts.length === 3) {
            const mm = parseInt(parts[1], 10);
            const dd = parseInt(parts[2], 10);
            if (!isNaN(mm) && !isNaN(dd)) {
              updated.birth_month = mm;
              updated.birth_day = dd;
            }
          }
        }
      }
      return updated;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      const wantedCoords = form.home_latitude != null && form.home_longitude != null;
      const saved = await saveMember(form);
      const coordsPersisted = saved.home_latitude != null && saved.home_longitude != null;

      setForm(saved);
      if (wantedCoords && !coordsPersisted) {
        setMessage('Textual profile saved. Run the members home_latitude/home_longitude SQL migration in Supabase to store the map pin.');
      } else {
        setMessage('Record updated successfully.');
      }

      const nextUrl = redirectTo || (mode === 'self' ? '/me' : `/registrar/members/${saved.id}`);
      if (nextUrl && !form.id) {
        window.location.href = nextUrl;
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div className="tab-container">
        {TABS.map((tab, i) => (
          <div 
            key={tab} 
            className={`tab ${activeTab === i ? 'tab-active' : ''}`}
            onClick={() => setActiveTab(i)}
          >
            {tab}
          </div>
        ))}
      </div>

      <form onSubmit={handleSubmit}>
        {/* TAB 0: BIO */}
        {activeTab === 0 && (
          <div style={{ display: 'grid', gap: 24 }}>
            {/* Understated Portrait & Identity Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 20,
                flexWrap: 'wrap',
                padding: 16,
                borderRadius: 12,
                background: '#F8FAFC',
                border: '1px solid #E2E8F0',
              }}
            >
              <div
                style={{
                  width: 96,
                  height: 96,
                  borderRadius: 12,
                  border: '2px dashed var(--gold)',
                  background: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                onClick={() => document.getElementById('photo-input')?.click()}
              >
                {form.photo_url ? (
                  <img src={form.photo_url} alt="Portrait" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <div style={{ textAlign: 'center', color: 'var(--navy)', opacity: 0.5 }}>
                    <div style={{ fontSize: 32 }}>👤</div>
                    <div style={{ fontSize: 10, fontWeight: 700 }}>{uploading ? 'Uploading...' : 'Upload'}</div>
                  </div>
                )}
              </div>
              <input
                id="photo-input"
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                style={{ display: 'none' }}
              />
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                  {[form.title, form.first_name, form.other_names, form.surname].filter(Boolean).join(' ') || 'Member Portrait'}
                </div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 3 }}>
                  Used on your Digital Membership ID Card, Member Directory, and Official Testimonials.
                </div>
                <button
                  type="button"
                  onClick={() => document.getElementById('photo-input')?.click()}
                  style={{
                    marginTop: 10,
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 700,
                    background: '#FFFFFF',
                    color: '#10233F',
                    border: '1px solid #CBD5E1',
                    borderRadius: 8,
                    cursor: 'pointer',
                  }}
                >
                  {uploading ? 'Uploading Photo…' : 'Change Portrait Photo'}
                </button>
              </div>
            </div>

            {/* Section 1: Identity & Birth */}
            <div style={{ display: 'grid', gap: 14 }}>
              <SectionHeading title="Personal & Birth Details" />
              <div className="grid-cols-2">
                <SelectField label="Title" value={form.title} options={TITLES} onChange={(v: string) => updateField('title', v)} />
                <InputField label="Surname" value={form.surname} onChange={(v: string) => updateField('surname', v)} />
                <InputField label="First Name" value={form.first_name} onChange={(v: string) => updateField('first_name', v)} />
                <InputField label="Other Names" value={form.other_names} onChange={(v: string) => updateField('other_names', v)} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <InputField
                    label="Date of Birth"
                    type="date"
                    value={form.date_of_birth || ''}
                    onChange={(v: string) => updateField('date_of_birth', v)}
                  />
                  {form.date_of_birth ? (
                    <div style={{ fontSize: 12, color: '#16A34A', fontWeight: 600 }}>
                      ✓ Birthday celebration auto-synced ({formatDisplayDate(form.date_of_birth)})
                    </div>
                  ) : (
                    <div style={{ marginTop: 2, padding: 12, background: '#F8FAFC', borderRadius: 8, border: '1px solid #E2E8F0' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>🎂</span> Birth Year Unknown? Enter Celebration Month &amp; Day
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        <div style={{ flex: 2 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: '#64748B', display: 'block', marginBottom: 4 }}>Month</label>
                          <select
                            className="select"
                            value={form.birth_month || ''}
                            onChange={e => updateField('birth_month', e.target.value ? Number(e.target.value) : null)}
                            style={{ width: '100%', padding: '6px 10px', fontSize: 13 }}
                          >
                            <option value="">-- Select Month --</option>
                            {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, idx) => (
                              <option key={m} value={idx + 1}>{m}</option>
                            ))}
                          </select>
                        </div>
                        <div style={{ flex: 1 }}>
                          <label style={{ fontSize: 11, fontWeight: 600, color: '#64748B', display: 'block', marginBottom: 4 }}>Day</label>
                          <select
                            className="select"
                            value={form.birth_day || ''}
                            onChange={e => updateField('birth_day', e.target.value ? Number(e.target.value) : null)}
                            style={{ width: '100%', padding: '6px 10px', fontSize: 13 }}
                          >
                            <option value="">-- Day --</option>
                            {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                              <option key={d} value={d}>{d}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div style={{ fontSize: 11, color: '#64748B', marginTop: 6 }}>
                        Populates monthly birthday lists while keeping dues calculations safe.
                      </div>
                    </div>
                  )}
                </div>
                <InputField label="Place of Birth" value={form.birth_town} onChange={(v: string) => updateField('birth_town', v)} />
                <SelectField label="Birth Region" value={form.birth_region} options={regions} onChange={(v: string) => updateField('birth_region', v)} />
                <InputField label="Nationality" value={form.nationality} onChange={(v: string) => updateField('nationality', v)} />
              </div>
            </div>

            {/* Section 2: Hometown & Origin */}
            <div style={{ display: 'grid', gap: 14 }}>
              <SectionHeading title="Hometown & Heritage" />
              <div className="grid-cols-2">
                <InputField label="Home Town" value={form.home_town} onChange={(v: string) => updateField('home_town', v)} />
                <SelectField label="Home Region" value={form.home_region} options={regions} onChange={(v: string) => updateField('home_region', v)} />
              </div>
            </div>

            {/* Section 3: Contact & Residence */}
            <div style={{ display: 'grid', gap: 14 }}>
              <SectionHeading title="Contact & Residence" />
              <div className="grid-cols-2">
                <InputField label="Phone" value={form.phone} onChange={(v: string) => updateField('phone', v)} />
                <InputField label="Mobile" value={form.mobile} onChange={(v: string) => updateField('mobile', v)} />
                <InputField label="Email" type="email" value={form.email} onChange={(v: string) => updateField('email', v)} />
                <InputField label="Postal Address" value={form.postal_address} onChange={(v: string) => updateField('postal_address', v)} placeholder="e.g. P.O. Box..." />
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="label">Residential Address</label>
                  <textarea
                    className="textarea"
                    value={form.residential_address || ''}
                    onChange={e => updateField('residential_address', e.target.value)}
                    rows={2}
                    placeholder="Street, House/Digital Address (GhanaPost GPS), Suburb, City"
                  />
                </div>
                <HomeLocationPicker
                  latitude={form.home_latitude}
                  longitude={form.home_longitude}
                  addressText={form.residential_address}
                  onChange={(lat, lng) => {
                    updateField('home_latitude', lat);
                    updateField('home_longitude', lng);
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 1: FAMILY */}
        {activeTab === 1 && (
          <div className="grid-cols-2">
            <div style={{ gridColumn: '1 / -1', marginBottom: 20, padding: 16, background: 'rgba(212, 175, 55, 0.05)', borderRadius: 12, border: '1px dashed var(--gold)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
               <div>
                 <div style={{ fontWeight: 800, color: 'var(--navy)' }}>Family, Spouse & Dependents Records</div>
                 <div style={{ fontSize: 12, opacity: 0.8, marginTop: 2 }}>
                   {spouseRecord ? `Spouse: ${spouseRecord.spouse_name || 'Recorded'} ${spouseRecord.spouse_is_sister ? `(${spouseRecord.auxiliary_name || "Ladies' Auxiliary"})` : ''}` : 'No spouse recorded'} • {dependentsList.length} dependent(s) • {childrenList.length} child(ren)
                 </div>
               </div>
               {form.id ? (
                 <div style={{ display: 'flex', gap: 8 }}>
                    <Link href={mode === 'self' ? '/me/family' : `/registrar/members/${form.id}/family`} className="tab tab-active">Manage Family & Dependents →</Link>
                 </div>
               ) : <span style={{ fontSize: 12, fontStyle: 'italic' }}>Save member first to manage family.</span>}
            </div>
            <InputField label="Father's Name" value={form.fathers_name} onChange={(v: string) => updateField('fathers_name', v)} />
            <InputField label="Mother's Name" value={form.mothers_name} onChange={(v: string) => updateField('mothers_name', v)} />
            <SelectField label="Marital Status" value={form.marital_status} options={MARITAL} onChange={(v: string) => updateField('marital_status', v)} />
          </div>
        )}

        {/* TAB 2: EMPLOYMENT */}
        {activeTab === 2 && (
          <div className="grid-cols-2">
            <SelectField label="Employment Status" value={form.emp_status} options={EMP_STATUS} onChange={(v: string) => updateField('emp_status', v)} />
            <InputField label="Occupation" value={form.occupation} onChange={(v: string) => updateField('occupation', v)} />
            <InputField label="Workplace" value={form.workplace} onChange={(v: string) => updateField('workplace', v)} />
            <InputField label="Job Role" value={form.job_status} onChange={(v: string) => updateField('job_status', v)} />
            <div className="input-group" style={{ gridColumn: '1 / -1' }}>
               <label className="label">Work Address</label>
               <textarea className="textarea" value={form.work_address || ''} onChange={e => updateField('work_address', e.target.value)} rows={3} />
            </div>
          </div>
        )}

        {/* TAB 3: DEGREES */}
        {activeTab === 3 && (() => {
          const deg1 = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('1st'));
          const deg23 = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('2nd') || d.degree_type?.toLowerCase().includes('3rd'));
          const deg4 = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('4th') || d.degree_type?.toLowerCase().includes('chevalier'));
          const degNoble = degreesList.find((d: any) => d.degree_type?.toLowerCase().includes('noble') || d.degree_type?.toLowerCase().includes('5th'));

          const standardSlots = [
            {
              key: '1st',
              title: '1st Degree Exemplification (Initiation into KSJI)',
              icon: '⚔️',
              record: deg1,
              legacy: form.degree1_place,
            },
            {
              key: '2nd3rd',
              title: '2nd & 3rd Degree (Knighthood Advancement)',
              icon: '🛡️',
              record: deg23,
              legacy: form.degree23_place,
            },
            {
              key: '4th',
              title: '4th Degree Exemplification (Chevalier Elevation)',
              icon: '🏅',
              record: deg4,
              legacy: form.degree4_place,
            },
            {
              key: 'noble',
              title: 'Noble Degree (5th Degree Elevation)',
              icon: '👑',
              record: degNoble,
              legacy: form.degree_noble_place,
            },
          ];

          const otherDegrees = degreesList.filter(
            (d: any) => d !== deg1 && d !== deg23 && d !== deg4 && d !== degNoble
          );

          const manageUrl = mode === 'self' 
            ? '/me/exemplification' 
            : `/registrar/members/${form.id}/exemplification`;

          return (
            <div style={{ display: 'grid', gridColumn: '1 / -1', gap: 16 }}>
              {/* Detailed Degree Header & Navigation */}
              <div style={{ padding: 16, background: 'rgba(212, 175, 55, 0.05)', borderRadius: 12, border: '1px dashed var(--gold)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 800, color: 'var(--navy)', fontSize: 15 }}>Exemplification Records</div>
                  <div style={{ fontSize: 12, opacity: 0.8, marginTop: 2 }}>
                    {degreesList.length > 0 
                      ? `${degreesList.length} exemplification record(s) on file. Click 'Manage Exemplifications' to edit dates, places, or add new exemplifications.`
                      : 'Exemplification records are displayed below. Click \'Manage Exemplifications\' to record or edit conferrals.'}
                  </div>
                </div>
                {form.id ? (
                  <Link href={manageUrl} className="tab tab-active">
                    Manage Exemplifications →
                  </Link>
                ) : (
                  <span style={{ fontSize: 12, fontStyle: 'italic' }}>Save member first to manage exemplifications.</span>
                )}
              </div>

              {/* Read-Only Degree Display Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
                {standardSlots.map((slot) => {
                  const hasRecord = Boolean(slot.record);
                  const hasLegacy = Boolean(!hasRecord && slot.legacy);
                  const isRecorded = hasRecord || hasLegacy;

                  return (
                    <div
                      key={slot.key}
                      style={{
                        background: isRecorded ? '#ffffff' : '#f8fafc',
                        border: isRecorded ? '1px solid #cbd5e1' : '1px dashed #e2e8f0',
                        borderRadius: 10,
                        padding: 16,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        boxShadow: isRecorded ? '0 1px 3px rgba(0,0,0,0.04)' : 'none',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 18 }}>{slot.icon}</span>
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy)' }}>
                            {slot.title}
                          </span>
                        </div>
                        {isRecorded ? (
                          <span style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: '#047857',
                            background: '#ecfdf5',
                            border: '1px solid #a7f3d0',
                            borderRadius: 6,
                            padding: '2px 8px',
                            whiteSpace: 'nowrap',
                          }}>
                            ✓ Recorded
                          </span>
                        ) : (
                          <span style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: '#94a3b8',
                            background: '#f1f5f9',
                            border: '1px solid #e2e8f0',
                            borderRadius: 6,
                            padding: '2px 8px',
                            whiteSpace: 'nowrap',
                          }}>
                            Not on file
                          </span>
                        )}
                      </div>

                      {hasRecord ? (
                        <div style={{ marginTop: 4, display: 'grid', gap: 4, fontSize: 12 }}>
                          {slot.record.degree_date && (
                            <div style={{ color: '#475569' }}>
                              <strong style={{ color: '#1e293b' }}>Date:</strong> {formatDisplayDate(slot.record.degree_date)}
                            </div>
                          )}
                          <div style={{ color: '#475569' }}>
                            <strong style={{ color: '#1e293b' }}>Place:</strong> {slot.record.degree_place || '—'}
                          </div>
                          {slot.record.certificate_number && (
                            <div style={{ color: '#64748b', fontSize: 11 }}>
                              Cert #: {slot.record.certificate_number}
                            </div>
                          )}
                        </div>
                      ) : hasLegacy ? (
                        <div style={{ marginTop: 4, fontSize: 12, color: '#334155' }}>
                          <strong style={{ color: '#1e293b' }}>On file:</strong> {slot.legacy}
                        </div>
                      ) : (
                        <div style={{ marginTop: 4, fontSize: 12, color: '#94a3b8', fontStyle: 'italic' }}>
                          No exemplification record logged yet.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Additional Degrees */}
              {otherDegrees.length > 0 && (
                <div style={{ marginTop: 4, padding: 16, background: '#ffffff', borderRadius: 10, border: '1px solid #cbd5e1' }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--navy)', textTransform: 'uppercase', marginBottom: 10, letterSpacing: '0.5px' }}>
                    Additional Exemplifications
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                    {otherDegrees.map((d: any, idx: number) => (
                      <div key={d.id || idx} style={{ background: '#f8fafc', padding: '10px 14px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                        <strong style={{ fontSize: 13, color: 'var(--navy)', display: 'block' }}>{d.degree_type}</strong>
                        <span style={{ fontSize: 12, color: '#64748b', display: 'block', marginTop: 2 }}>
                          {formatDisplayDate(d.degree_date)}
                        </span>
                        <span style={{ fontSize: 12, color: '#334155', fontWeight: 600, display: 'block', marginTop: 2 }}>
                          {d.degree_place || '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* TAB 4: MILITARY */}
        {activeTab === 4 && (
          <div className="grid-cols-2">
            <div style={{ gridColumn: '1 / -1', marginBottom: 20, padding: 16, background: 'rgba(212, 175, 55, 0.05)', borderRadius: 12, border: '1px dashed var(--gold)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
               <div>
                 <div style={{ fontWeight: 800, color: 'var(--navy)' }}>KSJI Uniform & Officer Rank Records</div>
                 <div style={{ fontSize: 12, opacity: 0.7 }}>Manage KSJI uniform status, officer ranks, commissions, and promotions.</div>
               </div>
               {form.id ? (
                 <Link href={mode === 'self' ? '/me/military' : `/registrar/members/${form.id}/military`} className="tab tab-active">Manage Uniform & Ranks →</Link>
               ) : <span style={{ fontSize: 12, fontStyle: 'italic' }}>Save member first to manage military.</span>}
            </div>
            <InputField label="Uniformed Position" value={form.uniform_positions} onChange={(v: string) => updateField('uniform_positions', v)} />
            <InputField label="Date Joined KSJI #500" type="date" value={form.date_joined} onChange={(v: string) => updateField('date_joined', v)} />

            {positionsList.length > 0 && (
              <div style={{ gridColumn: '1 / -1', marginTop: 12, padding: 16, background: '#f8fafc', borderRadius: 10, border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--navy)', textTransform: 'uppercase', marginBottom: 10, letterSpacing: '0.5px' }}>
                  Recorded Service Positions ({positionsList.length})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
                  {positionsList.map((p: any, idx: number) => (
                    <div key={p.id || idx} style={{ background: '#ffffff', padding: '8px 12px', borderRadius: 6, border: '1px solid #cbd5e1' }}>
                      <strong style={{ fontSize: 13, color: 'var(--navy)', display: 'block' }}>{p.position_title}</strong>
                      <span style={{ fontSize: 11, color: '#64748b' }}>{p.level || 'Local'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: LIFECYCLE */}
        {activeTab === 5 && (
          <div className="grid-cols-2">
            <SelectField 
              label="Membership Status" 
              value={form.status} 
              options={STATUSES} 
              onChange={(v: string) => {
                const today = new Date().toISOString().split('T')[0];
                const prevStatus = form.status;
                updateField('status', v);
                if (v === 'Deceased') {
                  updateField('is_deceased', true);
                } else if (v === 'Active') {
                  updateField('is_deceased', false);
                }

                if (v === 'Suspended') {
                  if (!form.date_of_suspension) {
                    updateField('date_of_suspension', today);
                  }
                  updateField('date_of_reinstatement', null);
                  updateField('date_of_dismissal', null);
                } else if (v === 'Dismissed') {
                  if (!form.date_of_dismissal) {
                    updateField('date_of_dismissal', today);
                  }
                  updateField('date_of_reinstatement', null);
                } else if (v === 'Active') {
                  if (prevStatus === 'Suspended' || prevStatus === 'Dismissed') {
                    updateField('date_of_reinstatement', today);
                  }
                }
              }} 
            />
            {form.status === 'Suspended' && (
              <InputField 
                label="Date of Suspension" 
                type="date" 
                value={form.date_of_suspension} 
                onChange={(v: string) => updateField('date_of_suspension', v)} 
              />
            )}
            {form.status === 'Dismissed' && (
              <>
                <InputField 
                  label="Date of Prior Suspension (if applicable)" 
                  type="date" 
                  value={form.date_of_suspension} 
                  onChange={(v: string) => updateField('date_of_suspension', v)} 
                />
                <InputField 
                  label="Date of Dismissal" 
                  type="date" 
                  value={form.date_of_dismissal} 
                  onChange={(v: string) => updateField('date_of_dismissal', v)} 
                />
                <SelectField
                  label="Deceased / Passed to Eternity?"
                  value={form.is_deceased ? 'Yes' : 'No'}
                  options={['No', 'Yes']}
                  onChange={(v: string) => {
                    const isDec = v === 'Yes';
                    updateField('is_deceased', isDec);
                  }}
                />
              </>
            )}
            {form.status !== 'Suspended' && form.status !== 'Dismissed' && form.date_of_suspension && (
              <InputField 
                label="Historical Date of Suspension" 
                type="date" 
                value={form.date_of_suspension} 
                onChange={(v: string) => updateField('date_of_suspension', v)} 
              />
            )}
            {form.date_of_reinstatement && (
              <InputField 
                label="Date of Reinstatement" 
                type="date" 
                value={form.date_of_reinstatement} 
                onChange={(v: string) => updateField('date_of_reinstatement', v)} 
              />
            )}
            {(form.status === 'Deceased' || form.is_deceased) && (
              <>
                {form.status === 'Dismissed' && (
                  <div style={{ gridColumn: '1 / -1', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '8px 12px', fontSize: '12px', color: '#475569' }}>
                    ✝ <strong>Dismissed Brother Passing</strong>: Record death date and burial location for biographical archives. He remains classified as <em>Dismissed (Deceased)</em> and is not listed on the active Commandery Roll of Honour.
                  </div>
                )}
                <InputField label="Date of Death" type="date" value={form.date_of_death} onChange={(v: string) => updateField('date_of_death', v)} />
                <InputField label="Burial Date" type="date" value={form.burial_date} onChange={(v: string) => updateField('burial_date', v)} />
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="label">Place of Burial / Cemetery</label>
                  <input className="input" value={form.burial_place || ''} onChange={e => updateField('burial_place', e.target.value)} />
                </div>
              </>
            )}
            <div style={{ gridColumn: '1 / -1', height: 1, background: '#eee', margin: '8px 0' }} />
            <InputField label="Transfer From (Previous Commandery)" value={form.transfer_from} onChange={(v: string) => updateField('transfer_from', v)} />
            <InputField label="Transfer To (New Commandery)" value={form.transfer_to} onChange={(v: string) => updateField('transfer_to', v)} />
            <InputField label="Transfer Date" type="date" value={form.transfer_date} onChange={(v: string) => updateField('transfer_date', v)} />
          </div>
        )}

        <div
          style={{
            marginTop: 28,
            paddingTop: 18,
            borderTop: '1px solid #E2E8F0',
            display: 'flex',
            gap: 14,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'Saving Profile…' : 'Save Profile'}
          </button>
          {message && (
            <span
              style={{
                color: '#047857',
                background: '#ECFDF5',
                border: '1px solid #A7F3D0',
                padding: '6px 12px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              ✓ {message}
            </span>
          )}
          {error && (
            <span
              style={{
                color: '#B91C1C',
                background: '#FEF2F2',
                border: '1px solid #FECACA',
                padding: '6px 12px',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              ⚠ {error}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}

function SectionHeading({ title }: { title: string }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 800,
        textTransform: 'uppercase',
        letterSpacing: 0.9,
        color: '#64748B',
        paddingBottom: 6,
        borderBottom: '1px solid #E2E8F0',
      }}
    >
      {title}
    </div>
  );
}

function InputField({ label, value, onChange, type = "text", placeholder = "" }: any) {
  return (
    <div className="input-group">
      <label className="label">{label}</label>
      <input 
        type={type} 
        className="input" 
        value={value || ''} 
        onChange={e => onChange(e.target.value)} 
        placeholder={placeholder}
      />
    </div>
  );
}

function SelectField({ label, value, options, onChange }: any) {
  return (
    <div className="input-group">
      <label className="label">{label}</label>
      <select className="select" value={value || ''} onChange={e => onChange(e.target.value)}>
        <option value="">Select...</option>
        {options.map((o: string) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}
