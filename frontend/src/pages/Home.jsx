import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Compass, ArrowRight, MessageSquare, Clock, BookOpen, CreditCard, Bell, CloudSun,
  Helicopter, X, MapPin, Play, ChevronLeft, ChevronRight,
} from 'lucide-react';
import TravelSearch from '../components/TravelSearch';
import AIChat from '../components/AIChat';
import { getSightseeing } from '../services/api';
import {
  buildDestinationPhotoList,
  filterWorkingPhotos,
  clampPhotoIndex,
  getStepPhotoIndex,
  formatPhotoCounter,
} from '../utils/destinationGallery';

export default function Home({ onStartBooking, onExplorePlaceQuery, onViewAllDestinations = null }) {
  const [featuredPlaces, setFeaturedPlaces] = useState([]);
  const [selectedPlaceModal, setSelectedPlaceModal] = useState(null);
  const [modalPhotoIdx, setModalPhotoIdx] = useState(0);
  const [modalFailedUrls, setModalFailedUrls] = useState([]);
  const modalSwipeXRef = useRef(null);

  const modalAllPhotos = useMemo(() => buildDestinationPhotoList(selectedPlaceModal), [selectedPlaceModal]);
  const modalValidPhotos = useMemo(
    () => filterWorkingPhotos(modalAllPhotos, modalFailedUrls),
    [modalAllPhotos, modalFailedUrls]
  );
  const modalSafeIdx = clampPhotoIndex(modalPhotoIdx, modalValidPhotos.length);
  const modalActivePhoto = modalValidPhotos[modalSafeIdx] || null;

  useEffect(() => {
    setModalPhotoIdx(0);
    setModalFailedUrls([]);
  }, [selectedPlaceModal?.id, selectedPlaceModal?.name]);

  useEffect(() => {
    // Load top destinations for featured section
    getSightseeing()
      .then((data) => {
        if (data && data.places) {
          // Curate top 6 iconic pilgrimage & scenic spots
          const priorityNames = [
            'Bhairavnath Temple',
            'Ardhkuwari Cave',
            'Charan Paduka',
            'Baba Dhansar',
            'Patnitop',
            'Shiv Khori',
          ];
          const sorted = [...data.places].sort((a, b) => {
            const aIdx = priorityNames.indexOf(a.name);
            const bIdx = priorityNames.indexOf(b.name);
            if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
            if (aIdx !== -1) return -1;
            if (bIdx !== -1) return 1;
            return 0;
          });
          setFeaturedPlaces(sorted.slice(0, 6));
        }
      })
      .catch((err) => console.error('Failed to load featured destinations:', err));
  }, []);

  return (
    <div className="page-container">
      {/* 1. HERO BANNER SECTION */}
      <section
        className="hero-banner"
        style={{
          backgroundImage: `url('/assets/images/places/vaishno devi.jpg')`,
        }}
      >
        <div className="hero-overlay" />
        <div className="hero-content">
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: 'rgba(255, 255, 255, 0.16)',
            border: '1px solid rgba(229, 210, 173, 0.4)',
            color: '#F5ECDA',
            borderRadius: '999px',
            padding: '5px 14px',
            fontSize: '0.8rem',
            fontWeight: 700,
            letterSpacing: '0.06em',
            marginBottom: '1rem',
          }}>
            <Compass size={14} /> JAI MATA DI · SACRED PILGRIMAGE PORTAL
          </div>

          <h1 className="hero-title">
            Shri Mata Vaishno Devi Yatra
          </h1>

          <p className="hero-subtitle">
            Experience a divine journey to the holy shrine of Mata Vaishno Devi Ji nestled in the Trikuta Mountains of Katra, Jammu & Kashmir. Plan your darshan, verified transport, accommodations, and local sightseeing seamlessly.
          </p>

          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
            <button
              onClick={() => onStartBooking()}
              className="btn btn-gold"
              style={{ padding: '0.8rem 2rem', fontSize: '0.95rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              Plan Your Yatra Now <ArrowRight size={16} />
            </button>
            <a
              href="#ai-assistant-section"
              className="btn btn-outline"
              style={{ padding: '0.8rem 1.8rem', fontSize: '0.95rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <MessageSquare size={16} /> Ask AI Companion
            </a>
          </div>
        </div>
      </section>

      {/* Quick Search Widget */}
      <div style={{ marginTop: '-2.5rem', position: 'relative', zIndex: 10, marginBottom: '2.5rem' }}>
        <TravelSearch
          onSearch={(searchParams) => {
            onStartBooking(searchParams);
          }}
        />
      </div>

      {/* 2. AI ASSISTANT SECTION (Prominently placed beneath hero as required) */}
      <section id="ai-assistant-section" style={{ marginBottom: '3.5rem' }}>
        <div style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            color: 'var(--gold-primary)',
            fontSize: '0.78rem',
            fontWeight: 800,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: '4px',
          }}>
            <Compass size={14} /> INTELLIGENT COMPANION
          </div>
          <h2 style={{ fontSize: '2rem', color: 'var(--burgundy-dark)', marginBottom: '6px' }}>
            AI Companion & Yatra Assistant
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', maxWidth: '640px', margin: '0 auto' }}>
            Ask anything about Katra, trek routes, darshan registration, packing advice, weather, or personalized multi-day trip recommendations.
          </p>
        </div>

        <AIChat
          onNavigateToBooking={onStartBooking}
          onExplorePlace={onExplorePlaceQuery}
        />
      </section>

      {/* 3. FEATURED DESTINATIONS */}
      <section id="featured-destinations" data-testid="home-featured-destinations" style={{ marginBottom: '3.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <div style={{
              color: 'var(--gold-primary)',
              fontSize: '0.78rem',
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              marginBottom: '4px',
            }}>
              EXPLORE JAMMU & KASHMIR
            </div>
            <h2 style={{ fontSize: '1.85rem', color: 'var(--burgundy-dark)' }}>
              Featured Destinations
            </h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
              Revered temples, holy caves, and scenic Himalayan retreats across Katra and Jammu
            </p>
          </div>
          <button
            type="button"
            data-testid="view-all-destinations-btn"
            onClick={() => onViewAllDestinations ? onViewAllDestinations() : onStartBooking()}
            className="btn btn-outline"
            style={{ fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            View All 29 Destinations <ArrowRight size={14} />
          </button>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '1.25rem',
        }}>
          {featuredPlaces.map((place, idx) => (
            <div
              key={idx}
              className="card card-hover"
              style={{ display: 'flex', flexDirection: 'column', padding: '12px' }}
            >
              <div style={{ height: '160px', borderRadius: '12px', overflow: 'hidden', position: 'relative', marginBottom: '10px' }}>
                {place.image ? (
                  <img
                    src={'/' + place.image}
                    alt={place.name}
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : null}
                <div style={{
                  position: 'absolute',
                  top: '8px',
                  left: '8px',
                  background: 'rgba(45, 5, 11, 0.85)',
                  color: '#F5ECDA',
                  border: '1px solid var(--gold-border)',
                  borderRadius: '999px',
                  padding: '2px 10px',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                }}>
                  {place.category}
                </div>
              </div>

              <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '1.05rem', color: 'var(--burgundy)' }}>
                {place.name}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--gold-primary)', fontWeight: 600, margin: '2px 0 6px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Clock size={12} /> {place.distance || 'Katra Region'} · {place.timings || 'Open daily'}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.4, flex: 1, marginBottom: '12px' }}>
                {place.description ? place.description.slice(0, 95) + '...' : ''}
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => setSelectedPlaceModal(place)}
                  className="btn btn-outline"
                  style={{ flex: 1, padding: '0.45rem', fontSize: '0.78rem' }}
                >
                  View Details
                </button>
                <button
                  onClick={() => onExplorePlaceQuery ? onExplorePlaceQuery(`Tell me about ${place.name}`) : null}
                  className="btn btn-secondary"
                  style={{ flex: 1, padding: '0.45rem', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                >
                  <MessageSquare size={12} /> Ask AI
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. PILGRIMAGE ESSENTIALS / ADVISORY STRIPS */}
      <section style={{
        background: '#FFFFFF',
        border: '1.5px solid var(--gold-border)',
        borderRadius: '20px',
        padding: '2rem',
        boxShadow: 'var(--shadow-sm)',
        marginBottom: '2rem',
      }}>
        <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '1.25rem', color: 'var(--burgundy)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <BookOpen size={20} /> Pilgrimage Essentials & Yatra Guidelines
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--burgundy)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CreditCard size={15} /> RFID Yatra Card
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Mandatory RFID-based Yatra Access Cards must be acquired at Katra railway station or bus stand counters before commencing the trek.
            </div>
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--burgundy)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Bell size={15} /> Holy Aarti Timings
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Sacred Aarti takes place at Bhawan twice daily: Morning 06:00 AM to 08:00 AM and Evening 07:00 PM to 08:30 PM.
            </div>
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--burgundy)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CloudSun size={15} /> Weather & Packing
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              The Bhawan shrine (~5,200 ft) is noticeably cooler than Katra town. Always carry comfortable trekking footwear and light woollens.
            </div>
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--burgundy)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Helicopter size={15} /> Helicopter & Battery Cars
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              Helicopter operates between Katra and Sanjichhat. Eco-friendly battery cars operate between Ardhkuwari and Bhawan for elderly pilgrims.
            </div>
          </div>
        </div>
      </section>

      {/* Place Detail Modal */}
      {selectedPlaceModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.65)',
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1rem',
        }}>
          <div style={{
            background: '#FFFFFF',
            border: '2px solid var(--gold-primary)',
            borderRadius: '20px',
            maxWidth: '620px',
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '1.75rem',
            boxShadow: 'var(--shadow-lg)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ fontFamily: 'var(--font-serif)', fontSize: '1.4rem', fontWeight: 800, color: 'var(--burgundy)' }}>
                {selectedPlaceModal.name}
              </div>
              <button
                onClick={() => setSelectedPlaceModal(null)}
                style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}
              >
                <X size={20} />
              </button>
            </div>

            {modalActivePhoto && (
              <div
                onTouchStart={(e) => { modalSwipeXRef.current = e.touches?.[0]?.clientX ?? null; }}
                onTouchEnd={(e) => {
                  const endX = e.changedTouches?.[0]?.clientX;
                  if (modalSwipeXRef.current != null && endX != null && modalValidPhotos.length > 1) {
                    const dx = endX - modalSwipeXRef.current;
                    if (Math.abs(dx) >= 40) {
                      setModalPhotoIdx((idx) => getStepPhotoIndex(idx, dx < 0 ? 1 : -1, modalValidPhotos.length));
                    }
                  }
                  modalSwipeXRef.current = null;
                }}
                style={{
                  position: 'relative',
                  width: '100%',
                  height: '240px',
                  background: '#1A0E10',
                  borderRadius: '12px',
                  overflow: 'hidden',
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <img
                  key={modalActivePhoto.url}
                  src={modalActivePhoto.url}
                  alt={selectedPlaceModal.name}
                  onError={() => setModalFailedUrls((prev) => (prev.includes(modalActivePhoto.url) ? prev : [...prev, modalActivePhoto.url]))}
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                />

                {modalValidPhotos.length > 1 && (
                  <>
                    <span
                      data-testid="home-modal-photo-counter"
                      style={{
                        position: 'absolute',
                        top: '10px',
                        left: '10px',
                        background: 'rgba(0,0,0,0.68)',
                        color: '#F4E5BE',
                        borderRadius: '999px',
                        padding: '3px 10px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                      }}
                    >
                      {formatPhotoCounter(modalSafeIdx, modalValidPhotos.length)}
                    </span>
                    <button
                      type="button"
                      aria-label="Previous photo"
                      data-testid="home-modal-prev-photo"
                      onClick={() => setModalPhotoIdx((idx) => getStepPhotoIndex(idx, -1, modalValidPhotos.length))}
                      style={{
                        position: 'absolute',
                        left: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        border: 'none',
                        background: 'rgba(0,0,0,0.62)',
                        color: '#FFF',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      data-testid="home-modal-next-photo"
                      onClick={() => setModalPhotoIdx((idx) => getStepPhotoIndex(idx, 1, modalValidPhotos.length))}
                      style={{
                        position: 'absolute',
                        right: '10px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: '34px',
                        height: '34px',
                        borderRadius: '50%',
                        border: 'none',
                        background: 'rgba(0,0,0,0.62)',
                        color: '#FFF',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <ChevronRight size={18} />
                    </button>
                  </>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
              <span className="pill pill-gold">{selectedPlaceModal.category}</span>
              <span className="pill pill-gold" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <MapPin size={11} /> {selectedPlaceModal.distance}
              </span>
              <span className="pill pill-gold" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <Clock size={11} /> {selectedPlaceModal.timings}
              </span>
            </div>

            <div style={{ fontSize: '0.88rem', color: 'var(--text-dark)', lineHeight: 1.5, marginBottom: '12px' }}>
              {selectedPlaceModal.description}
            </div>

            {selectedPlaceModal.historical_background && (
              <div style={{ background: '#FFF9F0', border: '1px solid #E5D2AD', borderRadius: '10px', padding: '12px', marginBottom: '14px' }}>
                <div style={{ fontFamily: 'var(--font-serif)', fontWeight: 800, fontSize: '0.85rem', color: 'var(--burgundy)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <BookOpen size={14} /> Historical Significance
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dark)', lineHeight: 1.45 }}>
                  {selectedPlaceModal.historical_background}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              {selectedPlaceModal.video_search && (
                <a
                  href={selectedPlaceModal.video_search}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline"
                  style={{ fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                >
                  <Play size={12} /> Watch Video Guide
                </a>
              )}
              <button
                onClick={() => {
                  setSelectedPlaceModal(null);
                  if (onExplorePlaceQuery) onExplorePlaceQuery(`Tell me about ${selectedPlaceModal.name}`);
                }}
                className="btn btn-primary"
                style={{ fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                Ask Companion About This <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
