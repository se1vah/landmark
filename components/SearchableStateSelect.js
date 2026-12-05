'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { GSTIN_STATE_MAP, getGstinCodeByState } from '@/lib/gstinStateCodes';

/**
 * Searchable State Dropdown Component
 * Features:
 * - Portal rendering to document.body to prevent parent modal/container clipping
 * - Dynamic positioning: opens below or automatically above based on available viewport space
 * - Stays aligned with input width and position
 * - Automatically tracks position on modal/window scroll and resize
 * - Dynamic search by state name or exact/partial 2-digit GSTIN state code
 * - High z-index (99999) to display above modals, overlays, and tables
 */
export default function SearchableStateSelect({
  id,
  name = 'state',
  value = '',
  onChange,
  disabled = false,
  error = false,
  placeholder = 'Search state or GST code...',
  className = 'um-form-input no-icon',
  required = false,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [coords, setCoords] = useState(null);
  const [mounted, setMounted] = useState(false);

  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);

  // Set mounted flag for safe SSR portal usage
  useEffect(() => {
    setMounted(true);
  }, []);

  // Sync internal query with external value when dropdown is closed
  useEffect(() => {
    if (!isOpen) {
      setQuery(value || '');
    }
  }, [value, isOpen]);

  // Dynamically calculate fixed viewport coordinates and open direction (below vs above)
  const updatePosition = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();

    // If trigger element is completely scrolled out of the visible viewport, close dropdown
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setIsOpen(false);
      return;
    }

    const dropdownMaxHeight = 240;
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;

    // Open upwards if space below is insufficient (< 240px) and there is more space above
    const openUpwards = spaceBelow < dropdownMaxHeight && spaceAbove > spaceBelow;

    // Keep dropdown aligned with input width, clamped to viewport horizontally
    const width = rect.width;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));

    setCoords({
      left,
      width,
      openUpwards,
      top: openUpwards ? undefined : rect.bottom + 4,
      bottom: openUpwards ? window.innerHeight - rect.top + 4 : undefined,
      maxHeight: openUpwards
        ? Math.min(dropdownMaxHeight, Math.max(120, spaceAbove - 16))
        : Math.min(dropdownMaxHeight, Math.max(120, spaceBelow - 16)),
    });
  }, []);

  // Recalculate position on scroll (useCapture=true to intercept modal body scrolls) and resize
  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen, updatePosition]);

  // Click outside listener (verifies both container input and portaled dropdown)
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filter states based on state name or 2-digit GSTIN state code
  const filteredStates = useMemo(() => {
    const q = (query || '').trim().toLowerCase();
    if (!q) return GSTIN_STATE_MAP;

    return GSTIN_STATE_MAP.filter((item) => {
      const nameMatch = item.name.toLowerCase().includes(q);
      const codeMatch = item.code.toLowerCase().includes(q);
      return nameMatch || codeMatch;
    });
  }, [query]);

  // Pre-highlight current value when opening dropdown
  useEffect(() => {
    if (isOpen && value) {
      const idx = filteredStates.findIndex(
        (st) => st.name.toLowerCase() === value.trim().toLowerCase()
      );
      if (idx >= 0) {
        setHighlightedIndex(idx);
      }
    }
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scroll highlighted item into view during keyboard navigation
  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && dropdownRef.current) {
      const el = dropdownRef.current.children[highlightedIndex];
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [isOpen, highlightedIndex]);

  const handleSelect = useCallback(
    (stateName) => {
      onChange(stateName);
      setQuery(stateName);
      setIsOpen(false);
      setHighlightedIndex(-1);
    },
    [onChange]
  );

  const handleInputChange = (e) => {
    setQuery(e.target.value);
    updatePosition();
    setIsOpen(true);
    setHighlightedIndex(0);
  };

  const handleInputFocus = () => {
    if (disabled) return;
    updatePosition();
    setIsOpen(true);
    setHighlightedIndex(-1);
  };

  const handleInputBlur = () => {
    setTimeout(() => {
      if (
        (containerRef.current && containerRef.current.contains(document.activeElement)) ||
        (dropdownRef.current && dropdownRef.current.contains(document.activeElement))
      ) {
        return;
      }
      setIsOpen(false);

      const q = (query || '').trim().toLowerCase();
      if (!q) {
        setQuery(value || '');
        return;
      }

      // Check for exact state name, code match, or prefix match
      const matched = GSTIN_STATE_MAP.find(
        (item) =>
          item.name.toLowerCase() === q ||
          item.code === q ||
          item.name.toLowerCase().replace(/\s+/g, '') === q.replace(/\s+/g, '') ||
          item.name.toLowerCase().startsWith(q)
      );

      if (matched) {
        handleSelect(matched.name);
      } else {
        setQuery(value || '');
      }
    }, 180);
  };

  const handleKeyDown = (e) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        updatePosition();
        setIsOpen(true);
        setHighlightedIndex(0);
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < filteredStates.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredStates.length - 1
      );
    } else if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0 && highlightedIndex < filteredStates.length) {
        e.preventDefault();
        handleSelect(filteredStates[highlightedIndex].name);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const currentCode = getGstinCodeByState(value);
  const hasClear = Boolean(value || query);
  const hasBadge = Boolean(currentCode && !isOpen);

  let paddingRight = 38;
  if (hasBadge && hasClear) {
    paddingRight = 106;
  } else if (hasBadge) {
    paddingRight = 74;
  } else if (hasClear) {
    paddingRight = 68;
  }

  const handleClear = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onChange('');
    setQuery('');
    setHighlightedIndex(-1);
    // Do not open or close the dropdown when clearing selection
    if (isOpen) {
      updatePosition();
    }
  };

  const handleToggle = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (isOpen) {
      setIsOpen(false);
    } else {
      updatePosition();
      inputRef.current?.focus();
      setIsOpen(true);
    }
  };

  return (
    <div
      ref={containerRef}
      className="combobox-container"
      style={{ position: 'relative', width: '100%' }}
    >
      <div style={{ position: 'relative', width: '100%', display: 'flex', alignItems: 'center' }}>
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          autoComplete="off"
          disabled={disabled}
          required={required}
          className={`${className} ${error ? 'input-error has-error' : ''}`}
          style={{
            paddingRight: `${paddingRight}px`,
            background: disabled ? '#f8fafc' : '#ffffff',
            cursor: disabled ? 'not-allowed' : 'text',
          }}
          placeholder={placeholder}
          value={query}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          onBlur={handleInputBlur}
          onKeyDown={handleKeyDown}
        />

        {/* GSTIN Code Badge, Clear Button & Chevron Toggle Button */}
        <div
          style={{
            position: 'absolute',
            right: '8px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
        >
          {hasBadge && (
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: '4px',
                background: '#eff6ff',
                color: '#2563eb',
                border: '1px solid #bfdbfe',
                fontFamily: 'monospace, var(--font-sans)',
                letterSpacing: '0.04em',
                pointerEvents: 'none',
              }}
              title={`GSTIN State Code: ${currentCode}`}
            >
              {currentCode}
            </span>
          )}

          {/* Clear Icon (x) */}
          {hasClear && (
            <button
              type="button"
              tabIndex={-1}
              className="state-combobox-action-btn state-combobox-clear-btn"
              title="Clear state"
              aria-label="Clear state"
              disabled={disabled}
              onMouseDown={handleClear}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: disabled ? 'not-allowed' : 'pointer',
                padding: '4px',
                color: '#64748b',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '4px',
                lineHeight: 1,
              }}
            >
              {/* Lucide X Icon */}
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}

          {/* Chevron Toggle Icon (Chevron-Up / Chevron-Down) */}
          <button
            type="button"
            tabIndex={-1}
            className="state-combobox-action-btn state-combobox-toggle-btn"
            title={isOpen ? 'Close state list' : 'Open state list'}
            aria-label={isOpen ? 'Close state list' : 'Open state list'}
            disabled={disabled}
            onMouseDown={handleToggle}
            style={{
              background: 'transparent',
              border: 'none',
              cursor: disabled ? 'not-allowed' : 'pointer',
              padding: '4px',
              color: '#64748b',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '4px',
              lineHeight: 1,
            }}
          >
            {/* Lucide Chevron Up / Down Icon */}
            {isOpen ? (
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="18 15 12 9 6 15" />
              </svg>
            ) : (
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Portal-based Dropdown Options List rendered into document.body */}
      {isOpen && mounted && coords && typeof document !== 'undefined' && createPortal(
        <div
          ref={dropdownRef}
          className="combobox-dropdown-menu searchable-state-dropdown-menu"
          role="listbox"
          style={{
            position: 'fixed',
            top: coords.top !== undefined ? `${coords.top}px` : 'auto',
            bottom: coords.bottom !== undefined ? `${coords.bottom}px` : 'auto',
            left: `${coords.left}px`,
            width: `${coords.width}px`,
            maxHeight: `${coords.maxHeight}px`,
            background: '#ffffff',
            borderRadius: '8px',
            border: '1.5px solid #cbd5e1',
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.18), 0 8px 10px -6px rgba(0, 0, 0, 0.12)',
            zIndex: 99999,
            overflowY: 'auto',
            padding: '4px 0',
          }}
        >
          {filteredStates.length > 0 ? (
            filteredStates.map((st, idx) => {
              const isSelected = value?.trim().toLowerCase() === st.name.toLowerCase();
              const isHighlighted = idx === highlightedIndex;

              return (
                <div
                  key={st.code + '-' + st.name}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(st.name);
                  }}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  style={{
                    padding: '8px 14px',
                    fontSize: '0.86rem',
                    color: isSelected ? '#1d4ed8' : '#1e293b',
                    fontWeight: isSelected ? 600 : 400,
                    background: isHighlighted ? '#f1f5f9' : isSelected ? '#eff6ff' : 'transparent',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {st.name}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, marginLeft: 8 }}>
                    <span
                      style={{
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        padding: '1px 5px',
                        borderRadius: '3px',
                        background: isSelected ? '#dbeafe' : '#f1f5f9',
                        color: isSelected ? '#1e40af' : '#64748b',
                        border: isSelected ? '1px solid #bfdbfe' : '1px solid #e2e8f0',
                        fontFamily: 'monospace, var(--font-sans)',
                      }}
                    >
                      {st.code}
                    </span>
                    {isSelected && (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div style={{ padding: '10px 14px', textAlign: 'center', color: '#64748b', fontSize: '0.84rem' }}>
              No matching state or GST code found
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
