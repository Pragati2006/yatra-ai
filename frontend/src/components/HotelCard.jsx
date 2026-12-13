import React, { useState } from 'react';
import { Building2, MapPin, Phone, Globe, Check, X } from 'lucide-react';

export default function HotelCard({ hotel, isSelected, onSelect }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const name = hotel.name || 'Katra Accommodation';
  const category = hotel.category || 'Standard';
  const price = hotel.price_per_night || hotel.price || 1200;
  const hasRoomsCount = hotel.rooms_available != null;
  const rooms = hotel.rooms_available;
  const location = hotel.address || hotel.landmark || hotel.location || 'Katra Town Centre';
  const phone = hotel.phone;
  const officialWebsite = hotel.official_website;
  const amenities = Array.isArray(hotel.amenities)
    ? hotel.amenities
    : (typeof hotel.amenities === 'string' ? hotel.amenities.split(',') : ['Verified Property', 'Pilgrim Friendly', 'Direct Contact']);

  return (
    <div
      className="card card-hover"
      onClick={() => setDetailsOpen(true)}
      style={{
        border: isSelected ? '2px solid var(--royal-plum, #54152D)' : '1px solid var(--border-default, #E9DED6)',
        background: isSelected ? 'var(--soft-plum-surface, #F0E3E7)' : 'var(--surface-white, #FFFCF9)',
        borderRadius: '14px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '1.15rem',
        gap: '10px',
        cursor: 'pointer',
      }}
    >
      <div>
        {/* Category Pill & Availability Status */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span className="pill" style={{ background: 'var(--secondary-bg, #F2EAE4)', color: 'var(--royal-plum, #54152D)', border: '1px solid var(--border-default, #E9DED6)', fontSize: '0.72rem', display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 8px', borderRadius: '6px', fontWeight: 700 }}>
            <Building2 size={12} />
            <span>{category}</span>
          </span>
          {hasRoomsCount ? (
            <span style={{ fontSize: '0.74rem', color: rooms <= 3 ? '#C75A60' : '#3E876C', fontWeight: 700 }}>
              {rooms} {rooms === 1 ? 'room' : 'rooms'} left
            </span>
          ) : (
            <span style={{ fontSize: '0.70rem', color: 'var(--text-muted, #A39994)', fontWeight: 500, fontStyle: 'italic' }}>
              Live Availability: Not Checked (Unverified)
            </span>
          )}
        </div>

        {/* Hotel Name */}
        <div style={{ fontFamily: 'var(--font-sans)', fontWeight: 800, fontSize: '1.05rem', color: 'var(--royal-plum, #54152D)', lineHeight: 1.25 }}>
          {name}
        </div>

        {/* Location */}
        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #796D69)', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '4px' }}>
          <MapPin size={12} style={{ flexShrink: 0 }} />
          <span>{location}</span>
        </div>

        {/* Contact Links */}
        {(phone || officialWebsite) && (
          <div style={{ display: 'flex', gap: '8px', fontSize: '0.72rem', marginTop: '6px', flexWrap: 'wrap' }}>
            {phone && (
              <span style={{ color: 'var(--royal-plum, #54152D)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Phone size={11} />
                <span>{phone}</span>
              </span>
            )}
            {officialWebsite && (
              <a
                href={officialWebsite}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                style={{ color: 'var(--royal-plum, #54152D)', textDecoration: 'none', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <Globe size={11} />
                <span>Official Link</span>
              </a>
            )}
          </div>
        )}

        {/* Amenities */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '8px' }}>
          {amenities.slice(0, 3).map((am, i) => (
            <span
              key={i}
              style={{
                background: 'var(--secondary-bg, #F2EAE4)',
                border: '1px solid var(--border-subtle, #F0E8E2)',
                borderRadius: '6px',
                padding: '2px 8px',
                fontSize: '0.72rem',
                color: 'var(--text-primary, #30272A)',
              }}
            >
              {am.trim()}
            </span>
          ))}
        </div>
      </div>

      {/* Pricing & Selection */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        borderTop: '1px solid var(--border-subtle)',
        paddingTop: '10px',
        marginTop: '6px',
      }}>
        <div>
          <span style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--burgundy)' }}>
            ₹{price.toLocaleString('en-IN')}
          </span>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {' '}/ night
          </span>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDetailsOpen(true);
            }}
            style={{
              background: '#F7F1EB',
              border: '1px solid #A3826C',
              color: '#54152D',
              borderRadius: '8px',
              padding: '0.45rem 0.75rem',
              fontSize: '0.76rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Details
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSelect?.();
            }}
            className={`btn ${isSelected ? 'btn-gold' : 'btn-outline'}`}
            style={{ padding: '0.45rem 1.15rem', fontSize: '0.8rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            {isSelected ? (
              <>
                <Check size={12} />
                <span>Selected Stay</span>
              </>
            ) : (
              'Select Stay'
            )}
          </button>
        </div>
      </div>

      {detailsOpen && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setDetailsOpen(false);
          }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(26,10,16,0.58)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: '#FFFCF9', borderRadius: '16px', maxWidth: '540px', width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: '1.25rem', border: '1px solid #DFCFC1', display: 'grid', gap: '10px', cursor: 'default' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#54152D' }}>{category}</div>
                <h3 style={{ margin: '2px 0', fontSize: '1.15rem', fontWeight: 800, color: '#54152D' }}>{name}</h3>
                <div style={{ fontSize: '0.8rem', color: '#6E5A50' }}>{location}</div>
              </div>
              <button
                type="button"
                aria-label="Close hotel details"
                onClick={() => setDetailsOpen(false)}
                style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '999px', width: '30px', height: '30px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ background: '#F7F1EB', borderRadius: '10px', padding: '10px', fontSize: '0.8rem', display: 'grid', gap: '5px' }}>
              <div><strong>Representative Rate:</strong> ₹{price.toLocaleString('en-IN')} / night</div>
              {hotel.distance_to_banganga_km != null && <div><strong>Distance to Banganga:</strong> {hotel.distance_to_banganga_km} km</div>}
              {phone && <div><strong>Contact Phone:</strong> {phone}</div>}
              {hotel.email && <div><strong>Contact Email:</strong> {hotel.email}</div>}
              <div><strong>Availability Status:</strong> {hasRoomsCount ? `${rooms} room(s) left` : 'Not Checked (Confirm directly with property)'}</div>
              {hotel.tariff_disclaimer && <div><strong>Policy:</strong> {hotel.tariff_disclaimer}</div>}
            </div>
            {Array.isArray(hotel.tariffs) && hotel.tariffs.length > 0 && (
              <div style={{ display: 'grid', gap: '6px' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#54152D' }}>Room Categories</div>
                {hotel.tariffs.map((trf, i) => (
                  <div key={i} style={{ background: '#FFFFFF', border: '1px solid #E5D8CE', borderRadius: '8px', padding: '7px 10px', fontSize: '0.76rem', display: 'flex', justifyContent: 'space-between' }}>
                    <span>{trf.room_category}</span>
                    <strong>₹{trf.tariff_min_inr} – ₹{trf.tariff_max_inr}</strong>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px', borderTop: '1px solid #EAE0D6' }}>
              <button type="button" onClick={() => setDetailsOpen(false)} style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '8px', padding: '6px 14px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>Close</button>
              <button
                type="button"
                onClick={() => {
                  setDetailsOpen(false);
                  onSelect?.();
                }}
                className="btn btn-primary"
                style={{ padding: '6px 14px', fontSize: '0.8rem' }}
              >
                {isSelected ? 'Selected Stay' : 'Select Stay'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
