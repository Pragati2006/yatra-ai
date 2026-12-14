import React, { useState, useMemo, useEffect } from 'react';
import {
  Train,
  Bus,
  Plane,
  ArrowLeft,
  ArrowRightLeft,
  Clock,
  MapPin,
  AlertTriangle,
  ChevronDown,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  TRANSPORT_SCREEN_CATEGORIES,
  SUPPORTED_ORIGIN_CITIES,
  SUPPORTED_DESTINATION_CITIES,
  groupCitiesByRegion,
  normalizeTransportCity,
  searchTransportCatalog,
  buildTransportUnavailableGuidance,
  toBookingOptionFromTransport,
  buildJourneyDetailsViewModel,
} from '../utils/transportCatalog';
import RegionCityPickerModal from './common/RegionCityPickerModal';

const getDataTierBadge = (tier) => {
  switch (tier) {
    case 'Live Availability':
      return { bg: '#D4EDDA', color: '#155724', border: '#C3E6CB' };
    case 'Indicative Estimate':
      return { bg: '#FFF3CD', color: '#856404', border: '#FFEEBA' };
    case 'Demonstration Data':
      return { bg: '#F8D7DA', color: '#721C24', border: '#F5C6CB' };
    default:
      return { bg: '#E2E3E5', color: '#383D41', border: '#D6D8DB' };
  }
};

/**
 * TransportView for Yatra AI Web (Phase 8.8.146 parity with Android TransportScreen).
 * Route-filtered From/To selector + 4 categories (All, Flights, Trains, Buses),
 * canonical Jammu/IXJ vs Katra/SVDK distinction, connecting-itinerary handling, and details modal.
 */
export default function TransportView({
  onReturnToAssistant,
  onBookTransport,
  initialOrigin = null,
  initialDestination = null,
  initialTravelDate = null,
  handoffKey = null,
  hasProviderError = false,
}) {
  const { isRTL, t } = useLanguage();
  const [originCity, setOriginCity] = useState(() => normalizeTransportCity(initialOrigin) || (initialOrigin ? String(initialOrigin).trim() : 'Delhi'));
  const [destinationCity, setDestinationCity] = useState(() => normalizeTransportCity(initialDestination) || (initialDestination ? String(initialDestination).trim() : 'Katra'));
  const [travelDate, setTravelDate] = useState(initialTravelDate || null);
  const [selectedCat, setSelectedCat] = useState('All');
  const [switchedFromOrigin, setSwitchedFromOrigin] = useState(null);
  const [cityPickerField, setCityPickerField] = useState(null); // 'origin' | 'destination' | null
  const [detailTransport, setDetailTransport] = useState(null);

  useEffect(() => {
    if (!initialOrigin && !initialDestination && !initialTravelDate) return;
    if (initialOrigin) {
      const normalizedOrigin = normalizeTransportCity(initialOrigin) || String(initialOrigin).trim();
      if (normalizedOrigin) setOriginCity(normalizedOrigin);
    }
    if (initialDestination) {
      const normalizedDest = normalizeTransportCity(initialDestination) || String(initialDestination).trim();
      if (normalizedDest) setDestinationCity(normalizedDest);
    }
    if (initialTravelDate !== undefined) {
      setTravelDate(initialTravelDate || null);
    }
    setSwitchedFromOrigin(null);
  }, [handoffKey, initialOrigin, initialDestination, initialTravelDate]);

  const routeResult = useMemo(
    () =>
      searchTransportCatalog({
        origin: originCity,
        destination: destinationCity,
        category: selectedCat,
        travelDate,
      }),
    [originCity, destinationCity, selectedCat, travelDate]
  );

  const unavailableGuidance = useMemo(() => {
    if (routeResult.items.length > 0) return null;
    return buildTransportUnavailableGuidance({
      origin: originCity,
      destination: destinationCity,
      category: selectedCat,
      travelDate,
      hasProviderError: Boolean(hasProviderError),
      canVerifyAvailability: true,
      emptyGuidance: routeResult.emptyGuidance,
    });
  }, [routeResult, originCity, destinationCity, selectedCat, travelDate, hasProviderError]);

  const detailsModel = useMemo(
    () => (detailTransport ? buildJourneyDetailsViewModel(detailTransport) : null),
    [detailTransport]
  );

  const pickerRegionGroups = useMemo(
    () =>
      groupCitiesByRegion(
        cityPickerField === 'origin'
          ? SUPPORTED_ORIGIN_CITIES
          : SUPPORTED_DESTINATION_CITIES
      ),
    [cityPickerField]
  );

  const showKatraAirportNotice =
    Boolean(routeResult.flightAirportInfo?.transferRequired) &&
    routeResult.counts.Flights > 0 &&
    (selectedCat === 'All' || selectedCat === 'Flights');

  const getIcon = (mode) => {
    switch (String(mode || '').toLowerCase()) {
      case 'train':
        return <Train size={16} color="var(--royal-plum, #54152D)" />;
      case 'bus':
        return <Bus size={16} color="var(--royal-plum, #54152D)" />;
      case 'flight':
        return <Plane size={16} color="var(--royal-plum, #54152D)" />;
      default:
        return <Train size={16} color="var(--royal-plum, #54152D)" />;
    }
  };

  const handleSwapRoute = () => {
    const prevOrigin = originCity;
    setOriginCity(destinationCity);
    setDestinationCity(prevOrigin);
    setSwitchedFromOrigin(null);
  };

  const handleSwitchToNearbyOrigin = (altCity) => {
    if (!altCity || altCity === originCity) return;
    setSwitchedFromOrigin((prev) => prev || originCity);
    setOriginCity(altCity);
  };

  const handleReturnToOriginalOrigin = () => {
    if (!switchedFromOrigin) return;
    setOriginCity(switchedFromOrigin);
    setSwitchedFromOrigin(null);
  };

  const handleSelectItemInBooking = (item) => {
    if (!item || !onBookTransport) return;
    const bookingOption = toBookingOptionFromTransport(item);
    setDetailTransport(null);
    onBookTransport(bookingOption);
  };

  const formatCardRoute = (item) => {
    if (item.route) return item.route;
    return `${item.originCity || item.origin || originCity} → ${item.destinationCity || item.destination || destinationCity}`;
  };

  const formatCardDeparture = (item) => {
    if (item.mode === 'Flight') {
      return `${item.departure_time || item.departure || 'Check Airline Portal'}${item.stops ? ` · ${item.stops}` : ''}`;
    }
    if (item.mode === 'Train') {
      return item.departure || (item.depTime ? `${item.originCode || ''} ${item.depTime}`.trim() : 'Check NTES (139)');
    }
    return item.operatingHours || item.departureWindow || item.depTime || 'Check operator stand';
  };

  const formatCardFare = (item) =>
    item.fareRange || item.price || (item.pricePerPerson > 0 ? `Est. ₹${item.pricePerPerson}` : 'Check Official Portal');

  return (
    <div
      data-testid="transport-view"
      style={{
        maxWidth: '1000px',
        margin: '0 auto',
        width: '100%',
        padding: '1.25rem 1rem 3rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.15rem',
      }}
    >
      {/* Top Return Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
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
          }}
        >
          <ArrowLeft size={14} style={{ transform: isRTL ? 'rotate(180deg)' : 'none' }} />
          <span>{t('common.backToAssistant', 'Return to Yatra AI Companion')}</span>
        </button>

        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--champagne-taupe, #A3826C)' }}>
          {routeResult.origin || originCity} → {routeResult.destination || destinationCity} · {routeResult.counts.All} curated match{routeResult.counts.All === 1 ? '' : 'es'}
        </span>
      </div>

      {/* Screen Title */}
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
          <Train size={24} color="var(--royal-plum, #54152D)" />
          <span>{t('transport.title', 'Pilgrimage Transport & Schedules')}</span>
        </h1>
        <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary, #796D69)', margin: 0 }}>
          {t('transport.subtitle', 'Route-filtered Flights (IXJ/SXR), Indian Railways corridors (SVDK/JAT), and Intercity Buses.')}
        </p>
      </div>

      {/* ROW 1 — JOURNEY ROUTE (From / To) */}
      <div
        data-testid="transport-route-card"
        style={{
          background: 'var(--surface-white, #FFFCF9)',
          border: '1px solid var(--border-default, #E9DED6)',
          borderRadius: '14px',
          padding: '1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.06em', color: 'var(--champagne-taupe, #A3826C)' }}>
          JOURNEY ROUTE
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
            gap: '10px',
            alignItems: 'center',
          }}
        >
          <button
            type="button"
            data-testid="transport-from-btn"
            onClick={() => {
              setCityPickerField('origin');
            }}
            style={{
              textAlign: 'left',
              background: '#F7F1EB',
              border: '1px solid #DFCFC1',
              borderRadius: '10px',
              padding: '9px 12px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#A3826C', textTransform: 'uppercase' }}>FROM</div>
              <div style={{ fontSize: '0.94rem', fontWeight: 800, color: '#54152D', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {originCity}
              </div>
            </div>
            <ChevronDown size={16} color="#54152D" style={{ flexShrink: 0 }} />
          </button>

          <button
            type="button"
            aria-label="Swap origin and destination"
            data-testid="transport-swap-btn"
            onClick={handleSwapRoute}
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '999px',
              background: '#FFFCF9',
              border: '1px solid #A3826C',
              color: '#54152D',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <ArrowRightLeft size={15} />
          </button>

          <button
            type="button"
            data-testid="transport-to-btn"
            onClick={() => {
              setCityPickerField('destination');
            }}
            style={{
              textAlign: 'left',
              background: '#F7F1EB',
              border: '1px solid #DFCFC1',
              borderRadius: '10px',
              padding: '9px 12px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#A3826C', textTransform: 'uppercase' }}>TO</div>
              <div style={{ fontSize: '0.94rem', fontWeight: 800, color: '#54152D', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {destinationCity}
              </div>
            </div>
            <ChevronDown size={16} color="#54152D" style={{ flexShrink: 0 }} />
          </button>
        </div>
      </div>

      {/* ROW 2 — TRANSPORT CATEGORY (All / Flights / Trains / Buses) */}
      <div
        role="tablist"
        aria-label="Transport categories"
        style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '2px', flexWrap: 'wrap' }}
      >
        {TRANSPORT_SCREEN_CATEGORIES.map((cat) => {
          const isActive = selectedCat === cat.id;
          const count = routeResult.counts[cat.id] ?? 0;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`transport-cat-${cat.id.toLowerCase()}`}
              onClick={() => setSelectedCat(cat.id)}
              style={{
                background: isActive ? 'var(--royal-plum, #54152D)' : 'var(--surface-white, #FFFCF9)',
                border: `1px solid ${isActive ? 'var(--royal-plum, #54152D)' : 'var(--border-default, #E9DED6)'}`,
                color: isActive ? '#F7F1EB' : 'var(--royal-plum, #54152D)',
                padding: '6px 14px',
                borderRadius: '999px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span>{cat.label}</span>
              <span
                style={{
                  background: isActive ? 'rgba(247,241,235,0.2)' : '#F2EAE4',
                  color: isActive ? '#F7F1EB' : '#54152D',
                  borderRadius: '999px',
                  padding: '1px 7px',
                  fontSize: '0.72rem',
                  fontWeight: 800,
                }}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Katra Nearest Airport (IXJ) Road-Transfer Disclosure Banner */}
      {showKatraAirportNotice && (
        <div
          data-testid="katra-airport-disclosure"
          style={{
            background: '#FFF7ED',
            border: '1px solid #FED7AA',
            borderRadius: '12px',
            padding: '10px 14px',
            fontSize: '0.82rem',
            color: '#9A3412',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '8px',
          }}
        >
          <AlertTriangle size={16} color="#C2410C" style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{routeResult.flightAirportInfo.transferNote}</span>
        </div>
      )}

      {/* Switched Origin Context Banner */}
      {switchedFromOrigin && (
        <div
          data-testid="transport-switched-origin-banner"
          style={{
            background: '#FAF5EE',
            border: '1px solid #C8B4A3',
            borderRadius: '12px',
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
          }}
        >
          <span style={{ fontSize: '0.82rem', color: '#54152D', fontWeight: 700 }}>
            Showing departures from {originCity} instead of {switchedFromOrigin}
            {travelDate ? ` · ${travelDate}` : ''}.
          </span>
          <button
            type="button"
            data-testid="transport-return-origin-btn"
            onClick={handleReturnToOriginalOrigin}
            style={{
              background: '#FFFFFF',
              border: '1px solid #A3826C',
              borderRadius: '8px',
              padding: '5px 11px',
              fontSize: '0.78rem',
              fontWeight: 700,
              color: '#54152D',
              cursor: 'pointer',
            }}
          >
            Return to {switchedFromOrigin}
          </button>
        </div>
      )}

      {/* Optional Travel Date Filter Pill from Handoff */}
      {travelDate && (
        <div
          data-testid="transport-date-filter-banner"
          style={{
            background: '#FFFCF9',
            border: '1px solid #E9DED6',
            borderRadius: '10px',
            padding: '6px 12px',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '0.78rem',
            color: '#54152D',
            fontWeight: 700,
            alignSelf: 'flex-start',
          }}
        >
          <span>Filtering schedules for travel date: {travelDate}</span>
          <button
            type="button"
            data-testid="transport-clear-date-filter-btn"
            onClick={() => setTravelDate(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#A3826C',
              fontWeight: 800,
              cursor: 'pointer',
              padding: '0 4px',
            }}
          >
            Clear
          </button>
        </div>
      )}

      {/* Empty Route Guidance + Polite Apology + Nearby Supported Alternatives */}
      {routeResult.items.length === 0 ? (
        <div
          data-testid="transport-empty-guidance"
          style={{
            background: '#FFFCF9',
            border: '1px solid #DFCFC1',
            borderRadius: '14px',
            padding: '1.35rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div data-testid="transport-empty-apology" style={{ fontSize: '0.98rem', fontWeight: 800, color: '#54152D' }}>
            {unavailableGuidance?.apologyTitle || `No curated ${selectedCat === 'All' ? 'transport' : selectedCat.toLowerCase()} options on ${originCity} → ${destinationCity}`}
          </div>
          <p style={{ margin: 0, fontSize: '0.84rem', color: '#6E5A50', lineHeight: 1.5 }}>
            {unavailableGuidance?.apologySubtitle || routeResult.emptyGuidance}
          </p>
          {unavailableGuidance?.detailNote ? (
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#796D69', lineHeight: 1.45 }}>
              {unavailableGuidance.detailNote}
            </p>
          ) : null}

          {!unavailableGuidance?.isProviderError && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {selectedCat !== 'All' && routeResult.counts.All > 0 ? (
                <button
                  type="button"
                  data-testid="transport-show-all-btn"
                  onClick={() => setSelectedCat('All')}
                  style={{
                    background: '#54152D',
                    color: '#F7F1EB',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '7px 14px',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Show All ({routeResult.counts.All})
                </button>
              ) : null}
              {destinationCity === 'Katra' ? (
                <button
                  type="button"
                  data-testid="transport-check-jammu-btn"
                  onClick={() => setDestinationCity('Jammu')}
                  style={{
                    background: '#F7F1EB',
                    color: '#54152D',
                    border: '1px solid #A3826C',
                    borderRadius: '8px',
                    padding: '7px 14px',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Check Jammu (JAT / IXJ)
                </button>
              ) : null}
            </div>
          )}

          {!unavailableGuidance?.isProviderError && unavailableGuidance?.alternatives?.length > 0 ? (
            <div
              data-testid="transport-nearby-alternatives"
              style={{
                marginTop: '6px',
                paddingTop: '12px',
                borderTop: '1px solid #EAE0D6',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#54152D' }}>
                {unavailableGuidance.followUpPrompt}
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
                  gap: '10px',
                }}
              >
                {unavailableGuidance.alternatives.map((alt) => (
                  <div
                    key={alt.city}
                    data-testid={`transport-nearby-alt-${alt.city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                    style={{
                      background: '#FAF5EE',
                      border: '1px solid #DFCFC1',
                      borderRadius: '10px',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#54152D' }}>
                          {alt.label || alt.city}
                        </span>
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#A3826C' }}>
                          {alt.distanceLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#796D69', marginTop: '2px' }}>
                        {alt.region}{alt.subtitle ? ` · ${alt.subtitle}` : ''}
                      </div>
                      <div
                        style={{
                          marginTop: '4px',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          color: alt.availabilityStatus === 'available' ? '#155724' : '#856404',
                        }}
                      >
                        {alt.availabilityLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-testid={`transport-switch-origin-${alt.city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                      onClick={() => handleSwitchToNearbyOrigin(alt.city)}
                      style={{
                        background: alt.availabilityStatus === 'available' ? '#54152D' : '#F7F1EB',
                        color: alt.availabilityStatus === 'available' ? '#F7F1EB' : '#54152D',
                        border: '1px solid #54152D',
                        borderRadius: '8px',
                        padding: '6px 10px',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Search from {alt.city}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
            gap: '14px',
          }}
        >
          {routeResult.items.map((item) => {
            const badgeStyle = getDataTierBadge(item.dataTier || 'Indicative Estimate');
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                data-testid={`transport-view-card-${item.id}`}
                onClick={() => setDetailTransport(item)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetailTransport(item);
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
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginBottom: '6px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        background: 'var(--secondary-bg, #F2EAE4)',
                        color: 'var(--royal-plum, #54152D)',
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: '6px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      {getIcon(item.mode)}
                      <span>{item.mode}</span>
                    </span>
                    <span
                      style={{
                        background: badgeStyle.bg,
                        color: badgeStyle.color,
                        border: `1px solid ${badgeStyle.border}`,
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '999px',
                      }}
                    >
                      {item.dataTier || 'Indicative Estimate'}
                    </span>
                  </div>

                  <h3 style={{ fontSize: '0.96rem', fontWeight: 700, color: 'var(--royal-plum, #54152D)', margin: '0 0 4px' }}>
                    {item.name || item.title}
                  </h3>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.78rem', color: 'var(--text-secondary, #796D69)', marginBottom: '6px' }}>
                    <MapPin size={12} style={{ flexShrink: 0 }} />
                    <span>{formatCardRoute(item)}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: 'var(--champagne-taupe, #A3826C)', fontWeight: 600, marginBottom: '6px' }}>
                    <Clock size={12} style={{ flexShrink: 0 }} />
                    <span>{formatCardDeparture(item)} · Duration: {item.duration || 'Check schedule'}</span>
                  </div>

                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--royal-plum, #54152D)', marginBottom: '6px' }}>
                    {formatCardFare(item)}
                  </div>

                  {item.requiresRoadTransfer && item.nearestAirportDisclosure && (
                    <div style={{ fontSize: '0.72rem', color: '#9A3412', background: '#FFF7ED', border: '1px solid #FED7AA', borderRadius: '8px', padding: '5px 8px', marginBottom: '6px' }}>
                      {item.nearestAirportDisclosure}
                    </div>
                  )}

                  {item.connectingDetails && (
                    <div style={{ fontSize: '0.72rem', color: '#92400E', background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: '8px', padding: '5px 8px', marginBottom: '6px' }}>
                      {item.connectingDetails}
                    </div>
                  )}
                </div>

                <div style={{ borderTop: '1px solid var(--border-subtle, #F0E8E2)', paddingTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetailTransport(item);
                    }}
                    style={{
                      background: 'var(--warm-ivory, #F7F1EB)',
                      color: 'var(--royal-plum, #54152D)',
                      border: '1px solid var(--champagne-taupe, #A3826C)',
                      borderRadius: '8px',
                      padding: '5px 10px',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    View Details
                  </button>
                  {onBookTransport && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectItemInBooking(item);
                      }}
                      style={{
                        background: 'var(--royal-plum, #54152D)',
                        color: '#F7F1EB',
                        border: 'none',
                        borderRadius: '8px',
                        padding: '5px 12px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Select in Yatra
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Region-Grouped City Selection Modal (From / To with custom search support) */}
      <RegionCityPickerModal
        isOpen={Boolean(cityPickerField)}
        title={`Select ${cityPickerField === 'origin' ? 'Departure Origin' : 'Destination'}`}
        selectedValue={cityPickerField === 'origin' ? originCity : destinationCity}
        regionGroups={pickerRegionGroups}
        allowCustomEntry={true}
        searchPlaceholder="Search city, region, or station/airport code..."
        modalTestId="transport-city-picker-modal"
        searchTestId="transport-city-search-input"
        onSelect={(chosenCity) => {
          if (cityPickerField === 'origin') {
            setOriginCity(chosenCity);
            setSwitchedFromOrigin(null);
          } else {
            setDestinationCity(chosenCity);
          }
        }}
        onClose={() => setCityPickerField(null)}
      />

      {/* Transport Details Modal (powered by buildJourneyDetailsViewModel) */}
      {detailsModel && (
        <div
          data-testid="transport-details-modal"
          onClick={() => setDetailTransport(null)}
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
                  {detailsModel.badge}
                </span>
                <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#54152D', margin: '6px 0 2px' }}>
                  {detailsModel.title}
                </h2>
                <div style={{ fontSize: '0.82rem', color: '#6E5A50' }}>
                  {detailsModel.subtitle}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close transport details"
                onClick={() => setDetailTransport(null)}
                style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '999px', width: '32px', height: '32px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#54152D' }}
              >
                <X size={16} />
              </button>
            </div>

            {detailsModel.roadTransferWarning && (
              <div style={{ background: '#FFF7ED', border: '1px solid #FED7AA', borderRadius: '10px', padding: '8px 10px', fontSize: '0.78rem', color: '#9A3412', fontWeight: 600 }}>
                {detailsModel.roadTransferWarning}
              </div>
            )}

            {detailsModel.connectingDetails && (
              <div style={{ background: '#FEF3C7', border: '1px solid #FDE68A', borderRadius: '10px', padding: '8px 10px', fontSize: '0.78rem', color: '#92400E', fontWeight: 600 }}>
                {detailsModel.connectingDetails}
              </div>
            )}

            <div style={{ background: '#F7F1EB', borderRadius: '10px', padding: '10px 12px', fontSize: '0.82rem', display: 'grid', gap: '6px' }}>
              {detailsModel.rows.map((row) => (
                <div key={row.label}>
                  <strong>{row.label}:</strong> {row.value}
                </div>
              ))}
            </div>

            {detailsModel.classDetails.length > 0 && (
              <div style={{ display: 'grid', gap: '6px' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#54152D' }}>Travel Classes</div>
                {detailsModel.classDetails.map((cls) => (
                  <div key={cls.code} style={{ background: '#FFFFFF', border: '1px solid #EAE0D6', borderRadius: '8px', padding: '6px 10px', fontSize: '0.76rem' }}>
                    <strong>{cls.label}:</strong> {cls.fareNote}
                  </div>
                ))}
              </div>
            )}

            {detailsModel.halts.length > 0 && (
              <div style={{ display: 'grid', gap: '4px' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#54152D' }}>Major Halts ({detailsModel.halts.length})</div>
                <div style={{ display: 'grid', gap: '4px', maxHeight: '150px', overflowY: 'auto' }}>
                  {detailsModel.halts.map((h, i) => (
                    <div key={`${h.name}-${i}`} style={{ fontSize: '0.76rem', color: '#30272A', background: '#FAF5EE', padding: '4px 8px', borderRadius: '6px', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span>{h.name}</span>
                      <span style={{ color: '#796D69' }}>{h.timing}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailsModel.disclaimer && (
              <div style={{ fontSize: '0.74rem', color: '#796D69', fontStyle: 'italic' }}>
                {detailsModel.disclaimer}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', paddingTop: '8px', borderTop: '1px solid #EAE0D6' }}>
              <button
                type="button"
                onClick={() => setDetailTransport(null)}
                style={{ background: '#F7F1EB', border: '1px solid #A3826C', borderRadius: '8px', padding: '7px 14px', fontSize: '0.82rem', fontWeight: 700, color: '#54152D', cursor: 'pointer' }}
              >
                Close
              </button>
              {onBookTransport ? (
                <button
                  type="button"
                  onClick={() => handleSelectItemInBooking(detailTransport)}
                  style={{ background: '#54152D', border: 'none', borderRadius: '8px', padding: '7px 16px', fontSize: '0.82rem', fontWeight: 700, color: '#F7F1EB', cursor: 'pointer' }}
                >
                  Select in Yatra
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
