'use client';

import { useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import {
  filterLocationSuggestions,
  insertPmLocationWithFallback,
  isMissingPmLocationsTableError,
  normalizeLocationKey,
  resolveSavedLocation,
  type PmLocationOption,
  type PmLocationRow,
} from '@/lib/pm-locations';
import {
  SERVICE_AREA_CODE_OPTIONS,
  SITE_TYPE_OPTIONS,
  defaultSiteTypeForActivity,
  formatSiteTypeBadge,
  resolveSiteMetadata,
  type ServiceAreaCode,
  type SiteType,
} from '@/lib/site-topology';

export interface PmLocationComboboxProps {
  id?: string;
  value: string;
  catalog: PmLocationOption[];
  activityType?: string;
  scopeLabel?: string | null;
  canManage: boolean;
  orgId: string;
  legacyAllowed?: string[];
  maxSortOrder?: number;
  quickSites?: string[];
  onChange: (nextValue: string) => void;
  onLocationAdded?: (row: PmLocationRow) => void;
}

/**
 * Mobile- and desktop-friendly single-select searchable dropdown backed by Saved PM Locations.
 * Admins/schedulers/authorized managers can also save a new location inline into `pm_locations`.
 */
export default function PmLocationCombobox({
  id = 'activity-site-combobox',
  value,
  catalog,
  activityType,
  scopeLabel,
  canManage,
  orgId,
  legacyAllowed = [],
  maxSortOrder = -1,
  quickSites = [],
  onChange,
  onLocationAdded,
}: PmLocationComboboxProps) {
  const [open, setOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [inlineMetaOverride, setInlineMetaOverride] = useState<{
    forKey: string;
    siteType: SiteType;
    areaCode: ServiceAreaCode | '';
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = value.trim().replace(/\s+/g, ' ');
  const trimmedKey = normalizeLocationKey(trimmed);
  const suggestedMeta = useMemo(() => resolveSiteMetadata({ name: trimmed }), [trimmed]);
  const effectiveSiteType: SiteType =
    inlineMetaOverride && inlineMetaOverride.forKey === trimmedKey
      ? inlineMetaOverride.siteType
      : suggestedMeta.siteType !== 'other'
        ? suggestedMeta.siteType
        : defaultSiteTypeForActivity(activityType ?? '');
  const effectiveAreaCode: ServiceAreaCode | '' =
    inlineMetaOverride && inlineMetaOverride.forKey === trimmedKey
      ? inlineMetaOverride.areaCode
      : suggestedMeta.areaCode ?? '';
  const exactMatch = useMemo(() => resolveSavedLocation(catalog, value), [catalog, value]);
  const isLegacyAllowed = useMemo(() => {
    if (!trimmed) return false;
    const k = normalizeLocationKey(trimmed);
    return legacyAllowed.some((leg) => normalizeLocationKey(leg) === k);
  }, [trimmed, legacyAllowed]);

  const filterQuery = isFiltering ? value : exactMatch || isLegacyAllowed ? '' : value;
  const suggestions = useMemo(
    () => filterLocationSuggestions(catalog, filterQuery, [], 100),
    [catalog, filterQuery],
  );

  const canOfferInlineAdd = canManage && trimmed.length > 0 && !exactMatch;
  const listboxId = `${id}-listbox`;

  function pickOption(canonicalName: string) {
    onChange(canonicalName);
    setAddError('');
    setIsFiltering(false);
    setHighlightIdx(0);
    setOpen(false);
  }

  async function handleAddNewLocation() {
    if (!canOfferInlineAdd || adding) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setAddError('Connect to the internet to add a new Saved PM Location.');
      return;
    }

    setAdding(true);
    setAddError('');
    const tankType =
      effectiveSiteType === 'sedimentation'
        ? 'sedimentation'
        : suggestedMeta.tankType !== 'none'
          ? suggestedMeta.tankType
          : 'none';
    const networkGroup =
      effectiveAreaCode === 'LEG'
        ? 'leganes'
        : effectiveAreaCode
          ? 'bar_pr2_prr_dhp'
          : suggestedMeta.networkGroup;

    try {
      const { data, error } = await insertPmLocationWithFallback(supabaseBrowser(), {
        organization_id: orgId,
        name: trimmed,
        sort_order: (maxSortOrder ?? -1) + 1,
        area_code: effectiveAreaCode || null,
        site_type: effectiveSiteType,
        tank_type: tankType,
        network_group: networkGroup,
        is_active: true,
      });

      if (error) {
        if (isMissingPmLocationsTableError(error)) {
          setAddError('PM locations table is not yet installed. Run migration 027_pm_locations.sql first.');
        } else if (error.code === '23505') {
          const existing = resolveSavedLocation(catalog, trimmed);
          if (existing) {
            pickOption(existing.name);
          } else {
            setAddError(`"${trimmed}" is already in Saved PM Locations.`);
          }
        } else {
          setAddError(error.message);
        }
        return;
      }

      if (data) {
        const added = data as PmLocationRow;
        onLocationAdded?.(added);
        pickOption(added.name);
      }
    } catch (err: unknown) {
      setAddError(getErrorMessage(err, 'Could not save new PM location.'));
    } finally {
      setAdding(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setHighlightIdx((i) => (suggestions.length > 0 ? (i + 1) % suggestions.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setHighlightIdx((i) => (suggestions.length > 0 ? (i - 1 + suggestions.length) % suggestions.length : 0));
      return;
    }
    if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (e.key === 'Enter') {
      if (!open && !exactMatch) return;
      e.preventDefault();
      if (exactMatch && !isFiltering) {
        setOpen(false);
        return;
      }
      if (exactMatch) {
        pickOption(exactMatch.name);
        return;
      }
      const picked = suggestions[Math.min(highlightIdx, Math.max(suggestions.length - 1, 0))];
      if (picked) {
        pickOption(picked.name);
      }
    }
  }

  const showClear = value.length > 0;

  return (
    <div
      ref={containerRef}
      style={{ display: 'grid', gap: 4 }}
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <div className="row-between-wrap" style={{ gap: 6 }}>
        <label className="field-label" htmlFor={id}>
          Well / Pump / Site *
        </label>
        {scopeLabel && (
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--teal)' }}>
            {scopeLabel}
          </span>
        )}
      </div>

      <div style={{ position: 'relative' }}>
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-required="true"
          className="input"
          style={{ paddingRight: showClear ? 58 : 34 }}
          placeholder={
            catalog.length > 0
              ? 'Type letter or select Saved PM Location…'
              : scopeLabel
                ? `No matching sites (${scopeLabel})`
                : 'No saved locations available'
          }
          value={value}
          onFocus={() => {
            setIsFiltering(false);
            setHighlightIdx(0);
            setOpen(true);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setAddError('');
            setIsFiltering(true);
            setHighlightIdx(0);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />

        <div
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            right: 4,
            display: 'flex',
            alignItems: 'center',
            gap: 2,
          }}
        >
          {showClear && (
            <button
              type="button"
              aria-label="Clear location"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange('');
                setAddError('');
                setIsFiltering(true);
                setHighlightIdx(0);
                setOpen(true);
                inputRef.current?.focus();
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: '4px 6px',
                cursor: 'pointer',
                color: 'var(--text-muted)',
                fontSize: 15,
                lineHeight: 1,
                fontWeight: 700,
              }}
            >
              ×
            </button>
          )}
          <button
            type="button"
            aria-label="Toggle saved locations"
            aria-expanded={open}
            onMouseDown={(e) => {
              e.preventDefault();
              if (open) {
                setOpen(false);
              } else {
                setIsFiltering(false);
                setHighlightIdx(0);
                setOpen(true);
                inputRef.current?.focus();
              }
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: '4px 6px',
              cursor: 'pointer',
              color: 'var(--text-muted)',
              fontSize: 12,
              lineHeight: 1,
            }}
          >
            ▾
          </button>
        </div>

        {open && (
          <div
            id={listboxId}
            role="listbox"
            style={{
              position: 'absolute',
              top: 'calc(100% + 4px)',
              left: 0,
              right: 0,
              zIndex: 40,
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              boxShadow: 'var(--shadow-md)',
              maxHeight: 220,
              overflowY: 'auto',
              padding: 4,
              display: 'grid',
              gap: 2,
            }}
          >
            {suggestions.map((opt, idx) => {
              const isCurrent = normalizeLocationKey(opt.name) === normalizeLocationKey(value);
              const active = idx === highlightIdx;
              return (
                <button
                  key={opt.name}
                  type="button"
                  role="option"
                  aria-selected={isCurrent || active}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickOption(opt.name);
                  }}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    width: '100%',
                    textAlign: 'left',
                    padding: '7px 9px',
                    borderRadius: 6,
                    border: 'none',
                    cursor: 'pointer',
                    background: isCurrent || active ? 'var(--surface-hover)' : 'transparent',
                    color: 'var(--text)',
                    fontSize: 13,
                    fontWeight: isCurrent ? 700 : 600,
                  }}
                >
                  <span>{opt.name}</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', flexShrink: 0 }}>
                    {isCurrent ? '✓ ' : ''}
                    {formatSiteTypeBadge(opt)}
                  </span>
                </button>
              );
            })}

            {!canManage && trimmed.length > 0 && suggestions.length === 0 && !exactMatch && (
              <div style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-muted)' }}>
                No saved location matches &quot;{trimmed}&quot;. Pick an existing Saved PM Location or ask an Admin / Scheduler to add it.
              </div>
            )}

            {suggestions.length === 0 && !trimmed && (
              <div style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-muted)' }}>
                {canManage
                  ? `No matching saved sites${scopeLabel ? ` (${scopeLabel})` : ''}. Type a site name above to add it with its type and area.`
                  : `No matching saved sites${scopeLabel ? ` (${scopeLabel})` : ''}. Ask an Admin / Scheduler to add matching locations.`}
              </div>
            )}

            {canOfferInlineAdd && (
              <div
                style={{
                  display: 'grid',
                  gap: 6,
                  marginTop: suggestions.length > 0 ? 4 : 0,
                  padding: '6px 8px',
                  borderRadius: 6,
                  background: 'var(--surface-muted)',
                  border: '1px dashed var(--teal)',
                }}
              >
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    aria-label="New Site Type"
                    className="input"
                    style={{ fontSize: 12, padding: '4px 6px', flex: '1 1 130px', minWidth: 0 }}
                    value={effectiveSiteType}
                    onChange={(e) =>
                      setInlineMetaOverride({
                        forKey: trimmedKey,
                        siteType: e.target.value as SiteType,
                        areaCode: effectiveAreaCode,
                      })
                    }
                  >
                    {SITE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        Type: {opt.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="New Site Area"
                    className="input"
                    style={{ fontSize: 12, padding: '4px 6px', flex: '1 1 130px', minWidth: 0 }}
                    value={effectiveAreaCode}
                    onChange={(e) =>
                      setInlineMetaOverride({
                        forKey: trimmedKey,
                        siteType: effectiveSiteType,
                        areaCode: e.target.value as ServiceAreaCode | '',
                      })
                    }
                  >
                    <option value="">Area: None (Plant / General)</option>
                    {SERVICE_AREA_CODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={adding}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    void handleAddNewLocation();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    gap: 6,
                    width: '100%',
                    textAlign: 'left',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--teal)',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: adding ? 'wait' : 'pointer',
                  }}
                >
                  {adding ? 'Adding…' : `+ Add "${trimmed}" to Saved PM Locations`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {addError && (
        <div style={{ fontSize: 11.5, color: 'var(--danger)', fontWeight: 600 }}>
          {addError}
        </div>
      )}

      {!addError && !open && canOfferInlineAdd && (
        <button
          type="button"
          className="btn btn-sm"
          disabled={adding}
          onClick={() => void handleAddNewLocation()}
          style={{
            justifySelf: 'start',
            borderColor: 'var(--teal)',
            color: 'var(--teal)',
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          {adding ? 'Adding…' : `+ Add "${trimmed}" to Saved PM Locations`}
        </button>
      )}

      {!addError && !open && trimmed.length > 0 && !exactMatch && !isLegacyAllowed && !canManage && (
        <div style={{ fontSize: 11.5, color: 'var(--danger)', fontWeight: 600 }}>
          &quot;{trimmed}&quot; is not in Saved PM Locations. Pick a saved location from the dropdown.
        </div>
      )}

      {!addError && trimmed.length > 0 && !exactMatch && isLegacyAllowed && (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          Legacy location from existing record — keep as-is or pick a Saved PM Location.
        </div>
      )}

      {quickSites.length > 0 && (
        <div className="row-wrap" style={{ gap: 4, marginTop: 2 }}>
          {quickSites.map((s) => {
            const active = normalizeLocationKey(value) === normalizeLocationKey(s);
            return (
              <button
                key={s}
                type="button"
                className="chip-btn badge"
                aria-pressed={active}
                onClick={() => pickOption(s)}
                style={{
                  cursor: 'pointer',
                  border: active ? '1.5px solid var(--primary)' : '1px solid var(--border)',
                  background: active ? 'var(--primary)' : 'var(--surface-muted)',
                  color: active ? 'var(--primary-fg)' : 'var(--text-secondary)',
                }}
              >
                {s}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
