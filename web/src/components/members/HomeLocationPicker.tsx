'use client';

import React, { useState } from 'react';

interface HomeLocationPickerProps {
  latitude?: number | null;
  longitude?: number | null;
  addressText?: string | null;
  onChange: (lat: number | null, lng: number | null) => void;
}

/**
 * Extracts latitude and longitude from pasted Google Maps links or "lat, lng" text.
 * Supports patterns like @5.55925,-0.271167, ?q=5.55925,-0.271167, !3d5.55925!4d-0.271167, or "5.55925, -0.271167".
 */
function parseCoordinatesInput(raw: string): { lat: number; lng: number } | null {
  const s = raw.trim();
  if (!s) return null;

  const patterns = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/,
  ];

  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      }
    }
  }
  return null;
}

export default function HomeLocationPicker({
  latitude,
  longitude,
  addressText,
  onChange,
}: HomeLocationPickerProps) {
  const [locating, setLocating] = useState(false);
  const [searching, setSearching] = useState(false);
  const [pasteInput, setPasteInput] = useState('');
  const [mapType, setMapType] = useState<'m' | 'k'>('m');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);

  const hasCoords =
    latitude !== null &&
    latitude !== undefined &&
    longitude !== null &&
    longitude !== undefined &&
    Number.isFinite(Number(latitude)) &&
    Number.isFinite(Number(longitude));

  const latNum = hasCoords ? Number(latitude) : null;
  const lngNum = hasCoords ? Number(longitude) : null;

  function handlePinCurrentGps() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatusErr('Browser geolocation is unavailable on this device.');
      return;
    }
    setLocating(true);
    setStatusErr(null);
    setStatusMsg(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        onChange(lat, lng);
        setStatusMsg(`Pinned current GPS location (${lat}, ${lng}). Save Profile to store it.`);
        setLocating(false);
      },
      (err) => {
        setStatusErr(err.message || 'Location permission denied. You can paste a Google Maps link or coordinates instead.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  async function handleGeocodeAddress() {
    const query = (addressText || '').trim();
    if (!query) {
      setStatusErr('Enter a Residential Address above first to locate it on the map.');
      return;
    }
    setSearching(true);
    setStatusErr(null);
    setStatusMsg(null);

    try {
      const searchQ = /ghana/i.test(query) ? query : `${query}, Ghana`;
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(searchQ)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!res.ok) throw new Error('Address lookup service unavailable.');
      const items = await res.json();
      if (!Array.isArray(items) || items.length === 0) {
        setStatusErr('Exact street not found automatically. Pin GPS while at home or paste a Google Maps link below.');
      } else {
        const lat = Number(parseFloat(items[0].lat).toFixed(6));
        const lng = Number(parseFloat(items[0].lon).toFixed(6));
        onChange(lat, lng);
        setStatusMsg('Located approximate area from address. Verify the pin on the map and Save Profile.');
      }
    } catch {
      setStatusErr('Could not look up address right now. You can paste a Google Maps link or coordinates below.');
    } finally {
      setSearching(false);
    }
  }

  function handleApplyPasted(val: string) {
    setPasteInput(val);
    setStatusErr(null);
    if (!val.trim()) return;
    const parsed = parseCoordinatesInput(val);
    if (parsed) {
      onChange(parsed.lat, parsed.lng);
      setStatusMsg(`Extracted pin (${parsed.lat}, ${parsed.lng}). Save Profile to store it.`);
    } else if (val.includes('maps.app.goo.gl') || val.includes('goo.gl/maps')) {
      setStatusErr('Short maps.app.goo.gl links do not contain raw coordinates. Open the link in your browser and copy the full URL (with @lat,lng), or type "lat, lng".');
    }
  }

  const embedUrl =
    latNum !== null && lngNum !== null
      ? `https://maps.google.com/maps?q=${latNum},${lngNum}&z=16&t=${mapType}&output=embed`
      : null;

  const googleMapsUrl =
    latNum !== null && lngNum !== null
      ? `https://www.google.com/maps/search/?api=1&query=${latNum},${lngNum}`
      : null;

  return (
    <div
      style={{
        gridColumn: '1 / -1',
        background: '#F8FAFC',
        border: '1px solid #E2E8F0',
        borderRadius: 12,
        padding: 16,
        display: 'grid',
        gap: 14,
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>📍</span>
            <span>Home Location Pin (Google Maps)</span>
          </div>
          <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
            Optional GPS pin stored alongside your written residential address for visitation &amp; welfare outreach.
          </div>
        </div>

        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            padding: '4px 10px',
            borderRadius: 20,
            background: hasCoords ? '#ECFDF5' : '#F1F5F9',
            color: hasCoords ? '#047857' : '#64748B',
            border: `1px solid ${hasCoords ? '#A7F3D0' : '#CBD5E1'}`,
            fontFamily: hasCoords ? 'monospace' : 'inherit',
          }}
        >
          {hasCoords ? `${latNum?.toFixed(5)}, ${lngNum?.toFixed(5)}` : 'No pin saved'}
        </span>
      </div>

      {/* Action buttons */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          type="button"
          onClick={handlePinCurrentGps}
          disabled={locating}
          style={actionBtnPrimary}
        >
          {locating ? 'Detecting GPS…' : '📌 Pin My Current GPS'}
        </button>

        <button
          type="button"
          onClick={handleGeocodeAddress}
          disabled={searching}
          style={actionBtnSecondary}
        >
          {searching ? 'Searching…' : '🔍 Locate from Address'}
        </button>

        {googleMapsUrl && (
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{ ...actionBtnSecondary, textDecoration: 'none' }}
          >
            🗺️ Open in Google Maps ↗
          </a>
        )}

        {hasCoords && (
          <button
            type="button"
            onClick={() => {
              onChange(null, null);
              setPasteInput('');
              setStatusMsg(null);
              setStatusErr(null);
            }}
            style={actionBtnClear}
          >
            Clear Pin
          </button>
        )}
      </div>

      {/* Coordinates & Google Maps URL parser */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <div className="input-group">
          <label className="label">Paste Google Maps URL or &quot;lat, lng&quot;</label>
          <input
            type="text"
            className="input"
            value={pasteInput}
            onChange={(e) => handleApplyPasted(e.target.value)}
            placeholder="e.g. 5.55925, -0.27117 or Maps URL"
            style={{ background: '#FFFFFF', fontSize: 13 }}
          />
        </div>
        <div className="input-group">
          <label className="label">Home Latitude</label>
          <input
            type="number"
            step="0.000001"
            className="input"
            value={latNum ?? ''}
            onChange={(e) => {
              const v = e.target.value.trim();
              if (!v) onChange(null, lngNum);
              else {
                const n = Number(v);
                if (Number.isFinite(n)) onChange(n, lngNum);
              }
            }}
            placeholder="e.g. 5.559250"
            style={{ background: '#FFFFFF', fontSize: 13 }}
          />
        </div>
        <div className="input-group">
          <label className="label">Home Longitude</label>
          <input
            type="number"
            step="0.000001"
            className="input"
            value={lngNum ?? ''}
            onChange={(e) => {
              const v = e.target.value.trim();
              if (!v) onChange(latNum, null);
              else {
                const n = Number(v);
                if (Number.isFinite(n)) onChange(latNum, n);
              }
            }}
            placeholder="e.g. -0.271167"
            style={{ background: '#FFFFFF', fontSize: 13 }}
          />
        </div>
      </div>

      {statusMsg && (
        <div style={{ fontSize: 12, color: '#047857', fontWeight: 600 }}>✓ {statusMsg}</div>
      )}
      {statusErr && (
        <div style={{ fontSize: 12, color: '#B45309', fontWeight: 600 }}>⚠️ {statusErr}</div>
      )}

      {/* Embedded Google Maps preview */}
      {embedUrl ? (
        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: 0.4 }}>
              Pinned Map Preview
            </span>
            <div style={{ display: 'inline-flex', background: '#E2E8F0', padding: 2, borderRadius: 6, gap: 2 }}>
              <button
                type="button"
                onClick={() => setMapType('m')}
                style={{
                  border: 0,
                  borderRadius: 4,
                  padding: '3px 10px',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: mapType === 'm' ? '#FFFFFF' : 'transparent',
                  color: mapType === 'm' ? '#0F172A' : '#475569',
                }}
              >
                Map
              </button>
              <button
                type="button"
                onClick={() => setMapType('k')}
                style={{
                  border: 0,
                  borderRadius: 4,
                  padding: '3px 10px',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: mapType === 'k' ? '#FFFFFF' : 'transparent',
                  color: mapType === 'k' ? '#0F172A' : '#475569',
                }}
              >
                Satellite
              </button>
            </div>
          </div>
          <iframe
            title="Home Location Google Map"
            src={embedUrl}
            width="100%"
            height="240"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            style={{ border: '1px solid #CBD5E1', borderRadius: 10, background: '#E2E8F0' }}
          />
        </div>
      ) : null}
    </div>
  );
}

const actionBtnPrimary: React.CSSProperties = {
  background: '#10233F',
  color: '#FFFFFF',
  border: '1px solid #10233F',
  borderRadius: 8,
  padding: '7px 12px',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
};

const actionBtnSecondary: React.CSSProperties = {
  background: '#FFFFFF',
  color: '#1E293B',
  border: '1px solid #CBD5E1',
  borderRadius: 8,
  padding: '7px 12px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 5,
};

const actionBtnClear: React.CSSProperties = {
  background: 'transparent',
  color: '#64748B',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '7px 10px',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
};
