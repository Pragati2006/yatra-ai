import React, { useState, useEffect } from 'react';
import { Building2, MapPin, Globe, ArrowLeft, Search, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { getAccommodation } from '../services/api';
import { useLanguage } from '../i18n/LanguageContext';
import {
  ACCOMMODATION_CATEGORIES,
  CURATED_KATRA_ACCOMMODATIONS,
  mergeAccommodationsCatalog,
  normalizeAccommodationCategory,
} from '../utils/accommodationCatalog';

/**
 * AccommodationView for Yatra AI Web.
 * Displays all 15 verified properties from the Katra catalog without duplicates or truncation.
 */
export default function AccommodationView({ onReturnToAssistant, onBookAccommodation }) {
  const { isRTL, t } = useLanguage();
  const [accommodations, setAccommodations] = useState(CURATED_KATRA_ACCOMMODATIONS);
  const [selectedCat, setSelectedCat] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [detailHotel, setDetailHotel] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadAccommodations();
  }, []);

  const loadAccommodations = async () => {
    setLoading(true);
    try {
      const data = await getAccommodation({});
      if (data && data.hotels && Array.isArray(data.hotels) && data.hotels.length > 0) {
        setAccommodations(mergeAccommodationsCatalog(data.hotels, CURATED_KATRA_ACCOMMODATIONS));
      }
    } catch {
      // Keep curated 15-property catalog
    } finally {
      setLoading(false);
    }
  };

  const filtered = accommodations.filter((item) => {
    const matchesCat =
      selectedCat === 'All' ||
      normalizeAccommodationCategory(item) === selectedCat ||
      item.type === selectedCat;
    const matchesSearch =
      (item.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.address || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.location || '').toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  });

  return (
    <div
      data-testid="accommodation-view"
      style={{
        maxWidth: '1000px',
        margin: '0 auto',
        width: '100%',
        padding: '1.25rem 1rem 3rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
      }}
    >
      {/* Top Return Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <button
          type="button"
          onClick={onReturnToAssistant}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: 'var(--surface-white, #FFFCF9)',
            border: '1px solid var(--border-default, #E9DED6)',
            borderRadius: '999px',
            padding: '6px 14px',
            fontSize: '0.82rem',
            fontWeight: 600,
            color: 'var(--royal-plum, #54152D)',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <ArrowLeft size={14} style={{ transform: isRTL ? 'rotate(180deg)' : 'none' }} />
          <span>{t('common.backToAssistant', 'Return to Yatra AI Companion')}</span>
        </button>
        <button
          type="button"
          onClick={loadAccommodations}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: 'transparent',
            border: 'none',
            fontSize: '0.78rem',
            color: 'var(--champagne-taupe, #A3826C)',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>{t('common.refresh', 'Refresh')}</span>
        </button>
      </div>

      {/* Screen Title Banner */}
      <div>
        <h1
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 'clamp(1.35rem, 2.5vw, 1.75rem)',
            fontWeight: 800,
            color: 'var(--royal-plum, #54152D)',
            marginBottom: '4px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <Building2 size={24} color="var(--royal-plum, #54152D)" />
          <span>{t('accommodation.title', 'Shrine Board Bhawans & Accommodation')}</span>
        </h1>
        <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary, #796D69)' }}>
          {t('accommodation.subtitle', 'Verified shrine complexes at Katra, Ardhkuwari, and Holy Bhawan, alongside trusted devotee hotels.')}
        </p>
      </div>

      {/* Search & Category Filter Section */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: 'var(--surface-white, #FFFCF9)',
            border: '1px solid var(--border-default, #E9DED6)',
            borderRadius: '12px',
            padding: '8px 14px',
          }}
        >
          <Search size={16} color="var(--text-secondary, #796D69)" />
          <input
            type="text"
            placeholder={t('common.search', 'Search bhawans, rest houses, hotels by name or location...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              width: '100%',
              fontSize: '0.85rem',
              color: 'var(--text-primary, #30272A)',
            }}
          />
        </div>

        {/* Category Filter Pills */}
        <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
          {ACCOMMODATION_CATEGORIES.map((cat) => {
            const isActive = selectedCat === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCat(cat)}
                style={{
                  background: isActive ? 'var(--royal-plum, #54152D)' : 'var(--surface-white, #FFFCF9)',
                  border: `1px solid ${isActive ? 'var(--royal-plum, #54152D)' : 'var(--border-default, #E9DED6)'}`,
                  color: isActive ? '#FFFFFF' : 'var(--text-primary, #30272A)',
                  padding: '5px 14px',
                  borderRadius: '999px',
                  fontSize: '0.78rem',
                  fontWeight: isActive ? 700 : 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Accommodation Cards Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
          gap: '14px',
        }}
      >
        {filtered.map((item) => (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            data-testid={`accommodation-card-${item.id}`}
            onClick={() => setDetailHotel(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setDetailHotel(item);
              }
            }}
            style={{
              background: 'var(--surface-white, #FFFCF9)',
              border: '1px solid var(--border-default, #E9DED6)',
              borderRadius: '14px',
              padding: '1.15rem',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '10px',
              boxShadow: '0 2px 8px rgba(84, 21, 45, 0.03)',
              cursor: 'pointer',
            }}
          >
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <span
                  style={{
                    background: item.type === 'Shrine Board' ? 'var(--soft-plum-surface, #F0E3E7)' : 'var(--secondary-bg, #F2EAE4)',
                    color: item.type === 'Shrine Board' ? 'var(--royal-plum, #54152D)' : 'var(--text-secondary, #796D69)',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: '6px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <ShieldCheck size={11} />
                  <span>{item.type}</span>
                </span>
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--royal-plum, #54152D)' }}>
                  {item.tariff}
                </span>
              </div>

              <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--royal-plum, #54152D)', marginBottom: '4px' }}>
                {item.name}
              </h3>

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', color: 'var(--text-secondary, #796D69)', marginBottom: '8px' }}>
                <MapPin size={12} style={{ flexShrink: 0 }} />
                <span>{item.location}</span>
              </div>

              <p style={{ fontSize: '0.76rem', color: 'var(--champagne-taupe, #A3826C)', fontWeight: 600, marginBottom: '8px' }}>
                📍 {item.distance}
              </p>

              {(Array.isArray(item.amenities) ? item.amenities : []).length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '10px' }}>
                  {item.amenities.map((am, i) => (
                    <span
                      key={i}
                      style={{
                        background: 'var(--secondary-bg, #F2EAE4)',
                        padding: '2px 7px',
                        borderRadius: '5px',
                        fontSize: '0.7rem',
                        color: 'var(--text-primary, #30272A)',
                      }}
                    >
                      {am}
                    </span>
                  ))}
                </div>
              ) : null}

              {item.inventoryNote && (
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #796D69)', fontStyle: 'italic', background: 'var(--warm-ivory, #F7F1EB)', padding: '6px 8px', borderRadius: '6px' }}>
                  ℹ️ {item.inventoryNote}
                </div>
              )}
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle, #F0E8E2)', paddingTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDetailHotel(item);
                }}
                style={{
                  background: 'var(--warm-ivory, #F7F1EB)',
                  color: 'var(--royal-plum, #54152D)',
                  border: '1px solid var(--champagne-taupe, #A3826C)',
                  borderRadius: '8px',
                  padding: '5px 10px',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                View Details
              </button>
              {item.officialLink ? (
                <a
                  href={item.officialLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    color: 'var(--royal-plum, #54152D)',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <Globe size={13} />
                  <span>Shrine Portal</span>
                </a>
              ) : null}
              {onBookAccommodation && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onBookAccommodation(item);
                  }}
                  style={{
                    background: 'var(--royal-plum, #54152D)',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '5px 12px',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Plan in Yatra
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Hotel Details Modal */}
      {detailHotel && (
        <div
          data-testid="hotel-details-modal"
          onClick={() => setDetailHotel(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(26, 10, 16, 0.6)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFCF9',
              borderRadius: '16px',
              maxWidth: '580px',
              width: '100%',
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: '1.25rem',
              border: '1px solid #DFCFC1',
              boxShadow: '0 14px 40px rgba(0,0,0,0.28)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
              <div>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#54152D', background: '#F7F1EB', border: '1px solid #A3826C', padding: '2px 8px', borderRadius: '6px' }}>
                  {detailHotel.type}
                </span>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#54152D', margin: '6px 0 2px' }}>
                  {detailHotel.name}
                </h2>
                <div style={{ fontSize: '0.82rem', color: '#6E5A50' }}>
                  {detailHotel.address || detailHotel.location}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close hotel details"
                onClick={() => setDetailHotel(null)}
                style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '999px', width: '32px', height: '32px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#54152D' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ background: '#F7F1EB', borderRadius: '10px', padding: '10px 12px', fontSize: '0.82rem', display: 'grid', gap: '6px' }}>
              <div><strong>Tariff:</strong> {detailHotel.tariff}</div>
              <div><strong>Distance:</strong> {detailHotel.distance}</div>
              {detailHotel.rating ? <div><strong>Guest Rating:</strong> ★ {detailHotel.rating} / 5</div> : null}
              {detailHotel.phone ? <div><strong>Phone:</strong> {detailHotel.phone}</div> : null}
              {detailHotel.email ? <div><strong>Email:</strong> {detailHotel.email}</div> : null}
              <div><strong>Live Availability:</strong> Not Checked (Confirm via official property portal or counter)</div>
            </div>

            {Array.isArray(detailHotel.tariffs) && detailHotel.tariffs.length > 0 ? (
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#54152D', marginBottom: '6px' }}>Room Categories & Rates</div>
                <div style={{ display: 'grid', gap: '6px' }}>
                  {detailHotel.tariffs.map((trf, i) => (
                    <div key={i} style={{ background: '#FFFFFF', border: '1px solid #E5D8CE', borderRadius: '8px', padding: '8px 10px', fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span><strong>{trf.room_category}</strong>{trf.occupancy_pax ? ` (${trf.occupancy_pax} pax)` : ''}</span>
                      <span style={{ fontWeight: 800, color: '#54152D' }}>₹{trf.tariff_min_inr} – ₹{trf.tariff_max_inr}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {Array.isArray(detailHotel.amenities) && detailHotel.amenities.length > 0 ? (
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#54152D', marginBottom: '6px' }}>Amenities & Facilities</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {detailHotel.amenities.map((am, i) => (
                    <span key={i} style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '6px', padding: '3px 8px', fontSize: '0.74rem', fontWeight: 600, color: '#54152D' }}>{am}</span>
                  ))}
                </div>
              </div>
            ) : null}

            {detailHotel.inventoryNote ? (
              <div style={{ fontSize: '0.76rem', color: '#6E5A50', fontStyle: 'italic' }}>
                {detailHotel.inventoryNote}
              </div>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '8px', borderTop: '1px solid #EAE0D6' }}>
              <button
                type="button"
                onClick={() => setDetailHotel(null)}
                style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '8px', padding: '7px 14px', fontSize: '0.82rem', fontWeight: 700, color: '#54152D', cursor: 'pointer' }}
              >
                Close
              </button>
              {onBookAccommodation ? (
                <button
                  type="button"
                  onClick={() => {
                    const chosen = detailHotel;
                    setDetailHotel(null);
                    onBookAccommodation(chosen);
                  }}
                  style={{ background: '#54152D', border: 'none', borderRadius: '8px', padding: '7px 16px', fontSize: '0.82rem', fontWeight: 700, color: '#F7F1EB', cursor: 'pointer' }}
                >
                  Plan in Yatra
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

