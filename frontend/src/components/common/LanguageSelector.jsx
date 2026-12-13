import React, { useState, useRef, useEffect, useId, useMemo } from 'react';
import { Globe, Check, ChevronDown, ChevronUp } from 'lucide-react';
import {
  buildLanguageSelectorOptions,
  resolveSelectedLanguageOption,
  getNextKeyboardIndex,
} from '../../i18n/languageSelectorModel';

/**
 * Accessible, Yatra AI-themed language selector popover for Web.
 * Preserves Royal Plum (#54152D), Champagne Taupe (#A3826C), Warm Ivory (#F7F1EB),
 * native script labels, Auto vs Manual clarity, and strict state independence.
 */
export default function LanguageSelector({
  id,
  testId,
  value,
  onChange,
  mode = 'ui', // 'ui' | 'chat' | 'voice'
  includeAuto = false,
  label = '',
  helperText = '',
  panelSubtitle = '',
  variant = 'field', // 'field' | 'compact' | 'inline'
  openDirection = 'down', // 'down' | 'up'
  align = 'start', // 'start' | 'end'
  disabled = false,
  ariaLabel = '',
}) {
  const generatedId = useId();
  const controlId = id || generatedId;
  const listboxId = `${controlId}-listbox`;

  const options = useMemo(
    () => buildLanguageSelectorOptions({ mode, includeAuto }),
    [mode, includeAuto]
  );
  const selectedOption = useMemo(
    () => resolveSelectedLanguageOption(options, value),
    [options, value]
  );
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === selectedOption?.value)
  );

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(selectedIndex);

  const containerRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    setHighlightedIndex(selectedIndex);
  }, [selectedIndex, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };

    const handleKeyGlobal = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerOutside);
    document.addEventListener('keydown', handleKeyGlobal);
    return () => {
      document.removeEventListener('mousedown', handlePointerOutside);
      document.removeEventListener('keydown', handleKeyGlobal);
    };
  }, [isOpen]);

  const handleSelectOption = (opt) => {
    if (!opt || disabled) return;
    setIsOpen(false);
    if (typeof onChange === 'function') {
      onChange(opt.value);
    }
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  };

  const handleKeyDown = (event) => {
    if (disabled) return;
    if (!isOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setHighlightedIndex(selectedIndex);
        setIsOpen(true);
      }
      return;
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setHighlightedIndex((prev) => getNextKeyboardIndex(prev, event.key, options.length));
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const chosen = options[highlightedIndex] || selectedOption;
      if (chosen) handleSelectOption(chosen);
      return;
    }

    if (event.key === 'Tab') {
      setIsOpen(false);
    }
  };

  const isCompact = variant === 'compact';
  const isInline = variant === 'inline';

  const triggerStyle = isCompact
    ? {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        background: '#FFFCF9',
        border: '1px solid #DFCFC1',
        borderRadius: '999px',
        padding: '4px 10px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        color: '#54152D',
        fontSize: '0.78rem',
        fontWeight: 700,
      }
    : isInline
      ? {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          background: '#F7F1EB',
          border: '1px solid #DFCFC1',
          borderRadius: '999px',
          padding: '3px 9px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.6 : 1,
          color: '#54152D',
          fontSize: '0.74rem',
          fontWeight: 700,
        }
      : {
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          background: '#FFFCF9',
          border: isOpen ? '1.5px solid #54152D' : '1.5px solid #DFCFC1',
          borderRadius: '12px',
          padding: '10px 12px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.6 : 1,
          color: '#30272A',
          textAlign: 'left',
          boxShadow: isOpen ? '0 0 0 3px rgba(84, 21, 45, 0.08)' : 'none',
        };

  const panelPositionStyle = {
    position: 'absolute',
    zIndex: 1200,
    width: isCompact || isInline ? '270px' : '100%',
    minWidth: '250px',
    maxWidth: 'calc(100vw - 24px)',
    maxHeight: 'min(360px, 70vh)',
    overflowY: 'auto',
    background: '#FFFCF9',
    border: '1.5px solid #A3826C',
    borderRadius: '14px',
    boxShadow: '0 14px 36px rgba(48, 22, 31, 0.18)',
    padding: '8px',
    ...(openDirection === 'up' ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }),
    ...(align === 'end' ? { right: 0 } : { left: 0 }),
  };

  const accessibleName =
    ariaLabel ||
    `${label || 'Language'}: ${selectedOption?.primaryLabel || 'English'} (${selectedOption?.modeBadge || 'Manual'})`;

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        width: isCompact || isInline ? 'auto' : '100%',
      }}
    >
      {label && variant === 'field' ? (
        <label
          htmlFor={controlId}
          style={{
            display: 'block',
            fontSize: '0.78rem',
            fontWeight: 700,
            color: '#54152D',
            marginBottom: '6px',
          }}
        >
          {label}
        </label>
      ) : null}

      <button
        ref={triggerRef}
        id={controlId}
        type="button"
        data-testid={testId}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-label={accessibleName}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        style={triggerStyle}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: isCompact || isInline ? '5px' : '9px', minWidth: 0 }}>
          <Globe size={isCompact || isInline ? 13 : 16} color="#54152D" style={{ flexShrink: 0 }} />
          <span
            dir={selectedOption?.dir || 'ltr'}
            style={{
              fontWeight: 800,
              color: '#54152D',
              fontSize: isInline ? '0.74rem' : isCompact ? '0.78rem' : '0.9rem',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {selectedOption?.primaryLabel || 'English'}
          </span>
          {!isInline && selectedOption?.secondaryLabel ? (
            <span style={{ fontSize: '0.74rem', color: '#796D69', fontWeight: 600 }}>
              {selectedOption.secondaryLabel}
            </span>
          ) : null}
        </span>

        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <span
            style={{
              fontSize: isInline ? '0.62rem' : '0.66rem',
              fontWeight: 800,
              padding: isInline ? '1px 6px' : '2px 7px',
              borderRadius: '999px',
              background: selectedOption?.isAuto ? '#EFE4DA' : '#F7F1EB',
              border: `1px solid ${selectedOption?.isAuto ? '#A3826C' : '#DFCFC1'}`,
              color: '#54152D',
            }}
          >
            {selectedOption?.modeBadge || 'Manual'}
          </span>
          {isOpen ? <ChevronUp size={14} color="#54152D" /> : <ChevronDown size={14} color="#54152D" />}
        </span>
      </button>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          tabIndex={-1}
          aria-label={label || ariaLabel || 'Select language'}
          data-testid={testId ? `${testId}-panel` : undefined}
          onKeyDown={handleKeyDown}
          style={panelPositionStyle}
        >
          <div
            style={{
              padding: '4px 8px 8px',
              borderBottom: '1px solid #EAE0D6',
              marginBottom: '6px',
            }}
          >
            <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#54152D', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {label || ariaLabel || 'Select Language'}
            </div>
            {panelSubtitle ? (
              <div style={{ fontSize: '0.7rem', color: '#796D69', marginTop: '2px' }}>
                {panelSubtitle}
              </div>
            ) : null}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {options.map((opt, idx) => {
              const isSelected = opt.value === selectedOption?.value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-testid={testId ? `${testId}-option-${opt.value}` : undefined}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleSelectOption(opt)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: isSelected
                      ? '1.5px solid #54152D'
                      : isHighlighted
                        ? '1px solid #A3826C'
                        : '1px solid transparent',
                    background: isSelected
                      ? '#F7F1EB'
                      : isHighlighted
                        ? '#F9F5F0'
                        : 'transparent',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span
                        dir={opt.dir}
                        style={{
                          fontSize: '0.88rem',
                          fontWeight: 800,
                          color: '#54152D',
                        }}
                      >
                        {opt.primaryLabel}
                      </span>
                      {opt.secondaryLabel ? (
                        <span style={{ fontSize: '0.74rem', color: '#796D69', fontWeight: 600 }}>
                          — {opt.secondaryLabel}
                        </span>
                      ) : null}
                    </div>
                    {opt.description ? (
                      <div style={{ fontSize: '0.71rem', color: '#6E5A50', marginTop: '2px', lineHeight: 1.35 }}>
                        {opt.description}
                      </div>
                    ) : null}
                  </div>

                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexShrink: 0, paddingTop: '2px' }}>
                    {isSelected ? (
                      <Check size={15} color="#54152D" strokeWidth={2.6} />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {helperText && variant === 'field' ? (
        <p style={{ marginTop: '5px', marginBottom: 0, fontSize: '0.72rem', color: '#796D69' }}>
          {helperText}
        </p>
      ) : null}
    </div>
  );
}

