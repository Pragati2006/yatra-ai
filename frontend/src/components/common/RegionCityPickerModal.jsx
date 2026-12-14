import React, { useState, useEffect, useMemo } from 'react';
import { Search, X, ChevronDown, ChevronRight, MapPin, Check } from 'lucide-react';
import {
  filterRegionCityGroups,
  getInitialExpandedRegions,
  toggleExpandedRegion,
  normalizeTransportCity,
} from '../../utils/transportCatalog';

/**
 * Shared searchable region-based location selector modal for Web Transport & Booking.
 * Groups cities strictly from the passed canonical regionGroups without inventing entries.
 */
export default function RegionCityPickerModal({
  isOpen = false,
  title = 'Select City',
  selectedValue = '',
  regionGroups = [],
  allowCustomEntry = false,
  searchPlaceholder = 'Search city, region, or station/airport code...',
  onSelect,
  onClose,
  modalTestId = 'region-city-picker-modal',
  searchTestId = 'region-city-search-input',
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedRegions, setExpandedRegions] = useState(() =>
    getInitialExpandedRegions(regionGroups, selectedValue)
  );

  useEffect(() => {
    if (!isOpen) return;
    setSearchQuery('');
    setExpandedRegions(getInitialExpandedRegions(regionGroups, selectedValue));
  }, [isOpen, selectedValue, regionGroups]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filtered = useMemo(
    () => filterRegionCityGroups(regionGroups, searchQuery),
    [regionGroups, searchQuery]
  );

  if (!isOpen) return null;

  const trimmedQuery = searchQuery.trim();
  const normalizedSelected = normalizeTransportCity(selectedValue);
  const hasExactMatch = filtered.groups.some((grp) =>
    grp.cities.some(
      (c) => c.value.toLowerCase() === trimmedQuery.toLowerCase()
    )
  );

  const handleToggleRegion = (regionName) => {
    setExpandedRegions((prev) => toggleExpandedRegion(prev, regionName));
  };

  const handleChooseCity = (cityVal) => {
    onSelect?.(cityVal);
    onClose?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid={modalTestId}
      onClick={() => onClose?.()}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(26, 10, 16, 0.55)',
        zIndex: 9998,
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
          maxWidth: '480px',
          width: '100%',
          maxHeight: '82vh',
          overflow: 'hidden',
          padding: '1.1rem',
          border: '1.5px solid #A3826C',
          boxShadow: '0 16px 40px rgba(84, 21, 45, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <MapPin size={18} color="#54152D" style={{ flexShrink: 0 }} />
            <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#54152D' }}>
              {title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close city picker"
            onClick={() => onClose?.()}
            style={{
              background: '#F7F1EB',
              border: '1px solid #A3826C',
              borderRadius: '999px',
              width: '30px',
              height: '30px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#54152D',
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: '#F7F1EB',
            border: '1px solid #DFCFC1',
            borderRadius: '10px',
            padding: '7px 10px',
          }}
        >
          <Search size={15} color="#796D69" style={{ flexShrink: 0 }} />
          <input
            type="text"
            autoFocus
            data-testid={searchTestId}
            placeholder={searchPlaceholder}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && allowCustomEntry && trimmedQuery) {
                e.preventDefault();
                handleChooseCity(trimmedQuery);
              }
            }}
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              width: '100%',
              fontSize: '0.86rem',
              color: '#30272A',
            }}
          />
          {searchQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              style={{
                background: 'none',
                border: 'none',
                color: '#796D69',
                cursor: 'pointer',
                padding: '0 2px',
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              <X size={14} />
            </button>
          ) : null}
        </div>

        {allowCustomEntry && trimmedQuery && !hasExactMatch ? (
          <button
            type="button"
            data-testid="region-picker-custom-city-btn"
            onClick={() => handleChooseCity(trimmedQuery)}
            style={{
              textAlign: 'left',
              background: '#F7F1EB',
              border: '1px dashed #A3826C',
              borderRadius: '8px',
              padding: '8px 10px',
              fontSize: '0.82rem',
              fontWeight: 700,
              color: '#54152D',
              cursor: 'pointer',
            }}
          >
            Use &ldquo;{trimmedQuery}&rdquo;
          </button>
        ) : null}

        <div
          style={{
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            paddingRight: '2px',
          }}
        >
          {filtered.groups.length === 0 ? (
            <div
              data-testid="region-picker-empty-state"
              style={{
                textAlign: 'center',
                padding: '1.25rem 0.75rem',
                color: '#796D69',
                fontSize: '0.84rem',
                background: '#F7F1EB',
                borderRadius: '10px',
                border: '1px solid #E9DED6',
              }}
            >
              {allowCustomEntry
                ? `No curated place matched "${trimmedQuery}". Tap "Use ${trimmedQuery}" above to enter a custom departure location.`
                : `No supported place matched "${trimmedQuery}".`}
            </div>
          ) : (
            filtered.groups.map((grp) => {
              const isExpanded = filtered.isSearchActive || Boolean(expandedRegions[grp.region]);
              const containsSelected = grp.cities.some(
                (c) => c.value === selectedValue || (normalizedSelected && c.value === normalizedSelected)
              );

              return (
                <div
                  key={grp.region}
                  data-testid={`region-group-${grp.region.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  style={{
                    border: `1px solid ${containsSelected ? '#A3826C' : '#E9DED6'}`,
                    borderRadius: '12px',
                    background: '#FFFFFF',
                    overflow: 'hidden',
                  }}
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => handleToggleRegion(grp.region)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '9px 12px',
                      background: isExpanded ? '#F7F1EB' : '#FFFCF9',
                      border: 'none',
                      borderBottom: isExpanded ? '1px solid #E9DED6' : 'none',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#54152D' }}>
                        {grp.label}
                      </span>
                      <span
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          color: '#54152D',
                          background: '#EADFD5',
                          borderRadius: '999px',
                          padding: '1px 7px',
                        }}
                      >
                        {grp.cities.length} {grp.cities.length === 1 ? 'place' : 'places'}
                      </span>
                    </div>
                    {isExpanded ? (
                      <ChevronDown size={16} color="#54152D" style={{ flexShrink: 0 }} />
                    ) : (
                      <ChevronRight size={16} color="#A3826C" style={{ flexShrink: 0 }} />
                    )}
                  </button>

                  {isExpanded ? (
                    <div style={{ display: 'grid', gap: '6px', padding: '8px' }}>
                      {grp.cities.map((c) => {
                        const isSelected =
                          selectedValue === c.value ||
                          (Boolean(normalizedSelected) && normalizedSelected === c.value);
                        return (
                          <button
                            key={c.value}
                            type="button"
                            data-testid={`region-city-option-${c.value.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                            onClick={() => handleChooseCity(c.value)}
                            style={{
                              textAlign: 'left',
                              background: isSelected ? '#54152D' : '#FFFCF9',
                              border: `1px solid ${isSelected ? '#54152D' : '#E9DED6'}`,
                              borderRadius: '10px',
                              padding: '8px 11px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: '0.87rem',
                                  fontWeight: 700,
                                  color: isSelected ? '#F7F1EB' : '#54152D',
                                }}
                              >
                                {c.label}
                              </div>
                              {c.subtitle ? (
                                <div
                                  style={{
                                    fontSize: '0.72rem',
                                    color: isSelected ? '#E7D8C9' : '#796D69',
                                  }}
                                >
                                  {c.subtitle}
                                </div>
                              ) : null}
                            </div>
                            {isSelected ? (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '0.7rem',
                                  fontWeight: 800,
                                  color: '#F7F1EB',
                                  flexShrink: 0,
                                }}
                              >
                                <Check size={13} /> Selected
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
