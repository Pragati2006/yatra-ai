import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Compass,
  Copy,
  Lock,
  MapPin,
  Plane,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { fetchPublicSharedItinerary } from '../services/api';

function extractDayItems(day) {
  if (!day || typeof day !== 'object') return [];
  if (Array.isArray(day.activities) && day.activities.length > 0) return day.activities;
  if (Array.isArray(day.schedule) && day.schedule.length > 0) return day.schedule;
  if (Array.isArray(day.items) && day.items.length > 0) return day.items;
  if (Array.isArray(day.stops) && day.stops.length > 0) return day.stops;
  if (Array.isArray(day.places) && day.places.length > 0) return day.places;
  const fallback = [];
  if (day.morning) fallback.push({ time: 'Morning', title: day.morning });
  if (day.afternoon) fallback.push({ time: 'Afternoon', title: day.afternoon });
  if (day.evening) fallback.push({ time: 'Evening', title: day.evening });
  if (fallback.length === 0 && typeof day.description === 'string' && day.description.trim()) {
    fallback.push(day.description.trim());
  }
  return fallback;
}

function formatActivityRow(item) {
  if (typeof item === 'string') {
    return { title: item, time: '', detail: '', location: '' };
  }
  if (!item || typeof item !== 'object') {
    return { title: String(item || ''), time: '', detail: '', location: '' };
  }
  return {
    title: item.title || item.place || item.name || item.activity || item.spot || 'Planned Visit',
    time: item.time || item.slot || item.duration || '',
    detail: item.description || item.notes || item.detail || '',
    location: item.location || item.area || '',
  };
}

function collectSightseeingHighlights(itinerary) {
  const data = itinerary?.data && typeof itinerary.data === 'object' ? itinerary.data : {};
  const rawList = [];

  for (const key of ['recommendations', 'recommended_places', 'feasible_places', 'sightseeing', 'places', 'highlights']) {
    if (Array.isArray(data[key])) {
      for (const entry of data[key]) {
        if (typeof entry === 'string') rawList.push(entry);
        else if (entry && typeof entry === 'object') {
          const label = entry.name || entry.title || entry.place;
          if (label) rawList.push(label);
        }
      }
    }
  }

  const days = Array.isArray(data.days) ? data.days : [];
  for (const day of days) {
    if (!day || typeof day !== 'object') continue;
    for (const key of ['places', 'stops', 'sightseeing']) {
      if (Array.isArray(day[key])) {
        for (const p of day[key]) {
          if (typeof p === 'string') rawList.push(p);
          else if (p && typeof p === 'object') {
            const label = p.name || p.title || p.place;
            if (label) rawList.push(label);
          }
        }
      }
    }
  }

  const seen = new Set();
  const unique = [];
  for (const item of rawList) {
    const clean = String(item || '').trim();
    const norm = clean.toLowerCase();
    if (!clean || seen.has(norm)) continue;
    seen.add(norm);
    unique.push(clean);
  }
  return unique.slice(0, 18);
}

function formatExpiryLabel(expiresAt) {
  if (!expiresAt) return null;
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function classifyShareError(err) {
  const status = err?.response?.status || err?.status;
  const detail = err?.response?.data?.detail;
  const message =
    typeof detail === 'string'
      ? detail
      : detail?.message || err?.message || 'Unable to load this shared itinerary.';

  if (status === 410) {
    return {
      code: 410,
      title: 'Shared link no longer active',
      message: message || 'This share link has expired or been revoked by the itinerary owner.',
    };
  }
  if (status === 403) {
    return {
      code: 403,
      title: 'Invalid or restricted share link',
      message: message || 'This link is not valid for public itinerary viewing.',
    };
  }
  if (status === 404) {
    return {
      code: 404,
      title: 'Itinerary unavailable',
      message: 'The shared itinerary could not be found.',
    };
  }
  return {
    code: status || 500,
    title: 'Could not load shared itinerary',
    message,
  };
}

export default function SharedItineraryView({ token, onExitToApp }) {
  const [loading, setLoading] = useState(true);
  const [sharedItinerary, setSharedItinerary] = useState(null);
  const [errorInfo, setErrorInfo] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorInfo(null);
    setSharedItinerary(null);

    fetchPublicSharedItinerary(token)
      .then((res) => {
        if (!active) return;
        setSharedItinerary(res?.itinerary || null);
      })
      .catch((err) => {
        if (!active) return;
        setErrorInfo(classifyShareError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleCopyUrl = async () => {
    try {
      const urlToCopy = typeof window !== 'undefined' ? window.location.href : '';
      if (!urlToCopy || !navigator?.clipboard?.writeText) return;
      await navigator.clipboard.writeText(urlToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard errors on restricted browsers
    }
  };

  const data = sharedItinerary?.data && typeof sharedItinerary.data === 'object' ? sharedItinerary.data : {};
  const days = Array.isArray(data.days) ? data.days : [];
  const highlights = sharedItinerary ? collectSightseeingHighlights(sharedItinerary) : [];
  const destinations = Array.isArray(sharedItinerary?.destinations) && sharedItinerary.destinations.length > 0
    ? sharedItinerary.destinations
    : sharedItinerary?.destination
      ? [sharedItinerary.destination]
      : [];
  const travelSummary = sharedItinerary?.travel_summary && typeof sharedItinerary.travel_summary === 'object'
    ? sharedItinerary.travel_summary
    : {};
  const displayOrigin = sharedItinerary?.origin || travelSummary.origin || null;
  const redundantSummaryKeys = new Set(['destination', 'destinations', 'start_date', 'end_date', 'duration_days', 'travellers_count']);
  const travelEntries = Object.entries(travelSummary).filter(
    ([k, v]) => !redundantSummaryKeys.has(k) && v !== null && v !== undefined && String(v).trim() !== ''
  );
  if (data.preferences && typeof data.preferences === 'object') {
    for (const prefKey of ['transport_preference', 'hotel_preference', 'budget_tier']) {
      if (data.preferences[prefKey] && !travelSummary[prefKey]) {
        travelEntries.push([prefKey, data.preferences[prefKey]]);
      }
    }
  }
  const durationDays = sharedItinerary?.duration_days || days.length || 1;
  const nights = Math.max(0, durationDays - 1);
  const expiryLabel = formatExpiryLabel(sharedItinerary?.expires_at || sharedItinerary?.share_expires_at);

  return (
    <div className="yatra-shared-root" data-testid="shared-itinerary-view">
      <style>{`
        .yatra-shared-root {
          min-height: 100vh;
          background: var(--warm-ivory, #F7F1EB);
          color: var(--text-primary, #30272A);
          font-family: var(--font-sans, 'Plus Jakarta Sans', system-ui, sans-serif);
          overflow-x: hidden;
        }
        .yatra-shared-header {
          position: sticky;
          top: 0;
          z-index: 30;
          background: rgba(255, 252, 249, 0.94);
          backdrop-filter: blur(10px);
          border-bottom: 1px solid var(--border-default, #E9DED6);
        }
        .yatra-shared-header-inner {
          max-width: 980px;
          margin: 0 auto;
          padding: 0.85rem 1rem;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          flex-wrap: wrap;
        }
        .yatra-shared-brand {
          display: flex;
          align-items: center;
          gap: 0.65rem;
          min-width: 0;
        }
        .yatra-shared-brand-badge {
          width: 36px;
          height: 36px;
          border-radius: 10px;
          background: linear-gradient(135deg, #54152D 0%, #3D1022 100%);
          color: #FFFFFF;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .yatra-shared-actions {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          flex-wrap: wrap;
        }
        .yatra-shared-main {
          max-width: 980px;
          margin: 0 auto;
          padding: 1.25rem 1rem 3rem;
        }
        .yatra-shared-hero {
          background: linear-gradient(135deg, #54152D 0%, #3D1022 65%, #2D0A18 100%);
          color: #FFFCF9;
          border-radius: 20px;
          padding: 1.5rem;
          box-shadow: 0 12px 30px rgba(61, 16, 34, 0.16);
          border: 1px solid rgba(215, 194, 178, 0.35);
          margin-bottom: 1.25rem;
        }
        .yatra-shared-meta-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 0.75rem;
          margin-top: 1.15rem;
        }
        .yatra-shared-meta-pill {
          background: rgba(255, 252, 249, 0.11);
          border: 1px solid rgba(215, 194, 178, 0.28);
          border-radius: 12px;
          padding: 0.65rem 0.85rem;
          min-width: 0;
        }
        .yatra-shared-card {
          background: var(--surface-white, #FFFCF9);
          border: 1px solid var(--border-default, #E9DED6);
          border-radius: 16px;
          padding: 1.15rem;
          margin-bottom: 1rem;
          box-shadow: 0 2px 10px rgba(84, 21, 45, 0.04);
        }
        .yatra-shared-travel-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
          gap: 0.75rem;
        }
        .yatra-shared-day-card {
          background: var(--surface-white, #FFFCF9);
          border: 1px solid var(--border-default, #E9DED6);
          border-radius: 16px;
          padding: 1.15rem;
          box-shadow: 0 2px 10px rgba(84, 21, 45, 0.04);
        }
        @media (min-width: 640px) {
          .yatra-shared-hero {
            padding: 2rem;
          }
          .yatra-shared-card,
          .yatra-shared-day-card {
            padding: 1.35rem;
          }
        }
      `}</style>

      <header className="yatra-shared-header">
        <div className="yatra-shared-header-inner">
          <div className="yatra-shared-brand">
            <div className="yatra-shared-brand-badge">
              <Compass size={19} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: '0.98rem', color: '#54152D', letterSpacing: '0.02em' }}>
                Yatra AI
              </div>
              <div style={{ fontSize: '0.75rem', color: '#796D69', fontWeight: 600 }}>
                Shared Public Itinerary · Read-Only
              </div>
            </div>
          </div>

          <div className="yatra-shared-actions">
            {sharedItinerary && (
              <button
                type="button"
                data-testid="shared-copy-link-btn"
                onClick={handleCopyUrl}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: '#F7F1EB',
                  color: '#54152D',
                  border: '1px solid #D7C2B2',
                  borderRadius: '10px',
                  padding: '0.5rem 0.8rem',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? 'Link Copied' : 'Copy Link'}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="shared-open-planner-btn"
              onClick={onExitToApp}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                background: '#54152D',
                color: '#FFFFFF',
                border: '1px solid #54152D',
                borderRadius: '10px',
                padding: '0.5rem 0.9rem',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <ArrowLeft size={14} />
              <span>Open Yatra AI Planner</span>
            </button>
          </div>
        </div>
      </header>

      <main className="yatra-shared-main">
        {loading && (
          <div className="yatra-shared-card" data-testid="shared-itinerary-loading" style={{ textAlign: 'center', padding: '3rem 1.25rem' }}>
            <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#54152D', marginBottom: '0.4rem' }}>
              Loading shared itinerary...
            </div>
            <div style={{ fontSize: '0.88rem', color: '#796D69' }}>
              Preparing your read-only travel plan without requiring sign-in or app installation.
            </div>
          </div>
        )}

        {!loading && errorInfo && (
          <div
            className="yatra-shared-card"
            data-testid="shared-itinerary-error"
            data-error-code={errorInfo.code}
            style={{
              maxWidth: '580px',
              margin: '2rem auto',
              textAlign: 'center',
              padding: '2rem 1.4rem',
              borderColor: '#E5B4B7',
              background: '#FFF9FA',
            }}
          >
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '50%',
                background: '#FCE8EA',
                color: '#B53841',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '0.9rem',
              }}
            >
              <AlertCircle size={24} />
            </div>
            <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#54152D', margin: '0 0 0.5rem' }}>
              {errorInfo.title}
            </h1>
            <p style={{ fontSize: '0.92rem', color: '#5A4A4F', margin: '0 0 1.35rem', lineHeight: 1.55 }}>
              {errorInfo.message}
            </p>
            <button
              type="button"
              onClick={onExitToApp}
              style={{
                background: '#54152D',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '0.65rem 1.25rem',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer',
              }}
            >
              Plan Your Own Journey on Yatra AI
            </button>
          </div>
        )}

        {!loading && !errorInfo && sharedItinerary && (
          <>
            <section className="yatra-shared-hero">
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: 'rgba(255, 252, 249, 0.16)',
                    border: '1px solid rgba(215, 194, 178, 0.45)',
                    borderRadius: '999px',
                    padding: '0.25rem 0.7rem',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color: '#F5ECDA',
                  }}
                >
                  <ShieldCheck size={13} />
                  <span>Read-Only Shared Plan</span>
                </span>
                {expiryLabel && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      background: 'rgba(255, 252, 249, 0.1)',
                      borderRadius: '999px',
                      padding: '0.25rem 0.65rem',
                      fontSize: '0.74rem',
                      color: '#E9DCD1',
                    }}
                  >
                    <Clock size={12} />
                    <span>Link active until {expiryLabel}</span>
                  </span>
                )}
              </div>

              <h1
                data-testid="shared-itinerary-title"
                style={{
                  margin: '0 0 0.45rem',
                  fontSize: 'clamp(1.45rem, 3.6vw, 2.15rem)',
                  fontWeight: 800,
                  lineHeight: 1.2,
                  color: '#FFFFFF',
                }}
              >
                {sharedItinerary.title || `${sharedItinerary.destination || 'Pilgrimage'} Itinerary`}
              </h1>

              {destinations.length > 0 && (
                <div
                  data-testid="shared-itinerary-destinations"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    flexWrap: 'wrap',
                    color: '#F5ECDA',
                    fontSize: '0.94rem',
                    fontWeight: 600,
                  }}
                >
                  <MapPin size={15} />
                  <span>{destinations.join(' • ')}</span>
                  {displayOrigin && (
                    <span style={{ opacity: 0.85, fontWeight: 500 }}>
                      (from {displayOrigin})
                    </span>
                  )}
                </div>
              )}

              <div className="yatra-shared-meta-grid">
                <div className="yatra-shared-meta-pill">
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#D7C2B2', fontWeight: 700 }}>
                    Dates
                  </div>
                  <div
                    data-testid="shared-itinerary-dates"
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '0.2rem', fontWeight: 700, fontSize: '0.88rem' }}
                  >
                    <Calendar size={14} />
                    <span>
                      {sharedItinerary.start_date || 'Flexible Dates'}
                      {sharedItinerary.end_date && sharedItinerary.end_date !== sharedItinerary.start_date
                        ? ` → ${sharedItinerary.end_date}`
                        : ''}
                    </span>
                  </div>
                </div>

                <div className="yatra-shared-meta-pill">
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#D7C2B2', fontWeight: 700 }}>
                    Duration
                  </div>
                  <div
                    data-testid="shared-itinerary-duration"
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '0.2rem', fontWeight: 700, fontSize: '0.88rem' }}
                  >
                    <Clock size={14} />
                    <span>
                      {durationDays} {durationDays === 1 ? 'Day' : 'Days'} / {nights} {nights === 1 ? 'Night' : 'Nights'}
                    </span>
                  </div>
                </div>

                <div className="yatra-shared-meta-pill">
                  <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#D7C2B2', fontWeight: 700 }}>
                    Group Size
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '0.2rem', fontWeight: 700, fontSize: '0.88rem' }}>
                    <Users size={14} />
                    <span>
                      {sharedItinerary.travellers_count || 2}{' '}
                      {(sharedItinerary.travellers_count || 2) === 1 ? 'Traveller' : 'Travellers'}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {travelEntries.length > 0 && (
              <section className="yatra-shared-card" data-testid="shared-travel-summary">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.85rem' }}>
                  <Plane size={17} color="#54152D" />
                  <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#54152D' }}>
                    Travel & Logistics Summary
                  </h2>
                </div>
                <div className="yatra-shared-travel-grid">
                  {travelEntries.map(([key, value]) => (
                    <div
                      key={key}
                      style={{
                        background: '#F7F1EB',
                        border: '1px solid #E9DED6',
                        borderRadius: '12px',
                        padding: '0.7rem 0.9rem',
                      }}
                    >
                      <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', color: '#796D69' }}>
                        {key.replace(/_/g, ' ')}
                      </div>
                      <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#30272A', marginTop: '0.2rem', wordBreak: 'break-word' }}>
                        {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {highlights.length > 0 && (
              <section className="yatra-shared-card" data-testid="shared-sightseeing-list">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.8rem' }}>
                  <Sparkles size={17} color="#54152D" />
                  <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#54152D' }}>
                    Sacred Sites & Sightseeing Stops
                  </h2>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  {highlights.map((place) => (
                    <span
                      key={place}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        background: '#F2EAE4',
                        color: '#54152D',
                        border: '1px solid #D7C2B2',
                        borderRadius: '999px',
                        padding: '0.35rem 0.78rem',
                        fontSize: '0.83rem',
                        fontWeight: 700,
                      }}
                    >
                      <MapPin size={12} />
                      <span>{place}</span>
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section data-testid="shared-day-schedule" style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
              <h2 style={{ margin: '0.25rem 0 0', fontSize: '1.12rem', fontWeight: 800, color: '#54152D' }}>
                Day-by-Day Itinerary ({days.length} {days.length === 1 ? 'Day' : 'Days'})
              </h2>

              {days.length === 0 ? (
                <div className="yatra-shared-card" style={{ color: '#796D69', fontSize: '0.9rem' }}>
                  No detailed daily activities have been published for this itinerary yet.
                </div>
              ) : (
                days.map((day, idx) => {
                  const dayNum = day?.day_number || day?.day || idx + 1;
                  const dayItems = extractDayItems(day);
                  return (
                    <article key={dayNum} className="yatra-shared-day-card" data-testid={`shared-day-${dayNum}`}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.65rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <span
                            style={{
                              background: '#54152D',
                              color: '#FFFFFF',
                              borderRadius: '8px',
                              padding: '0.25rem 0.65rem',
                              fontSize: '0.78rem',
                              fontWeight: 800,
                            }}
                          >
                            Day {dayNum}
                          </span>
                          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#30272A' }}>
                            {day?.title || day?.theme || `Day ${dayNum} Plan`}
                          </h3>
                        </div>
                        {day?.date && (
                          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#796D69' }}>
                            {day.date}
                          </span>
                        )}
                      </div>

                      {day?.summary && (
                        <p style={{ margin: '0 0 0.75rem', fontSize: '0.9rem', color: '#5A4A4F', lineHeight: 1.55 }}>
                          {day.summary}
                        </p>
                      )}

                      {dayItems.length > 0 && (
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                          {dayItems.map((item, itemIdx) => {
                            const row = formatActivityRow(item);
                            return (
                              <li
                                key={`${dayNum}-${itemIdx}`}
                                style={{
                                  background: '#F7F1EB',
                                  border: '1px solid #EFE5DD',
                                  borderRadius: '11px',
                                  padding: '0.65rem 0.85rem',
                                }}
                              >
                                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '0.4rem' }}>
                                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#30272A' }}>
                                    {row.title}
                                  </span>
                                  {row.time && (
                                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#71364D' }}>
                                      {row.time}
                                    </span>
                                  )}
                                </div>
                                {row.location && (
                                  <div style={{ fontSize: '0.78rem', color: '#796D69', marginTop: '0.2rem' }}>
                                    {row.location}
                                  </div>
                                )}
                                {row.detail && (
                                  <div style={{ fontSize: '0.84rem', color: '#5A4A4F', marginTop: '0.25rem', lineHeight: 1.45 }}>
                                    {row.detail}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {day?.notes && (
                        <div style={{ marginTop: '0.75rem', fontSize: '0.83rem', color: '#71364D', background: '#F0E3E7', borderRadius: '8px', padding: '0.5rem 0.75rem' }}>
                          Note: {day.notes}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </section>

            <footer
              className="yatra-shared-card"
              style={{
                marginTop: '1.25rem',
                background: '#F2EAE4',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: '0.82rem', color: '#5A4A4F', flex: '1 1 280px' }}>
                <Lock size={15} color="#54152D" style={{ flexShrink: 0 }} />
                <span>
                  Privacy-protected public link: private chat transcripts, passenger details, and booking credentials are never exposed.
                </span>
              </div>
              <button
                type="button"
                onClick={onExitToApp}
                style={{
                  background: '#FFFCF9',
                  color: '#54152D',
                  border: '1px solid #D7C2B2',
                  borderRadius: '10px',
                  padding: '0.5rem 0.9rem',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Create Your Own Plan
              </button>
            </footer>
          </>
        )}
      </main>
    </div>
  );
}

