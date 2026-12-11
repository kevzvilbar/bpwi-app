'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  buildQuickActionCommands,
  buildSearchCommandItems,
  filterAndRankCommands,
  type CommandItem,
} from '@/lib/command-search';
import { Badge } from '@/components/ui';

export interface SearchIndexPayload {
  operators: Array<{ id: string; full_name: string; position: string | null; default_station: string | null }>;
  sites: Array<{ name: string; stationCode?: string | null }>;
  jobOrders: Array<{
    id: string;
    jo_number: string;
    title: string;
    site_or_well: string | null;
    status: string;
    priority: string;
  }>;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  role: string;
  isAdmin: boolean;
  canEdit?: boolean;
  canApprove: boolean;
  canGenerate: boolean;
  canVerifyActivity: boolean;
  /** Optional preloaded index (used in tests or SSR hydration to avoid network calls). */
  initialIndex?: SearchIndexPayload;
}

function CommandPaletteInner({
  onClose,
  role,
  isAdmin,
  canEdit,
  canApprove,
  canGenerate,
  canVerifyActivity,
  initialIndex,
  cachedIndex,
  onCacheIndex,
}: Omit<CommandPaletteProps, 'open'> & {
  cachedIndex: SearchIndexPayload | null;
  onCacheIndex: (payload: SearchIndexPayload) => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [fetchDone, setFetchDone] = useState(Boolean(initialIndex || cachedIndex));

  useEffect(() => {
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (initialIndex || cachedIndex) return;
    let active = true;
    fetch('/api/search')
      .then((res) => (res.ok ? (res.json() as Promise<SearchIndexPayload>) : null))
      .then((json) => {
        if (active && json) onCacheIndex(json);
      })
      .catch(() => {
        /* keep quick actions searchable if offline */
      })
      .finally(() => {
        if (active) setFetchDone(true);
      });
    return () => {
      active = false;
    };
  }, [initialIndex, cachedIndex, onCacheIndex]);

  const effectiveIndex = initialIndex ?? cachedIndex;
  const loading = !effectiveIndex && !fetchDone;

  const allItems = useMemo(() => {
    const actions = buildQuickActionCommands({
      role,
      isAdmin,
      canEdit,
      canApprove,
      canGenerate,
      canVerifyActivity,
    });
    const dynamic = effectiveIndex ? buildSearchCommandItems(effectiveIndex) : [];
    return [...dynamic, ...actions];
  }, [role, isAdmin, canEdit, canApprove, canGenerate, canVerifyActivity, effectiveIndex]);

  const groups = useMemo(
    () => filterAndRankCommands(allItems, query, query.trim() ? 8 : 5),
    [allItems, query],
  );

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const clampedIdx = flatItems.length === 0 ? -1 : Math.min(activeIdx, flatItems.length - 1);

  function selectItem(item: CommandItem) {
    onClose();
    router.push(item.href);
  }

  return (
    <div
      className="cmdk-overlay no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Global command search"
      onClick={onClose}
    >
      <div className="cmdk-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-drag-handle" aria-hidden="true" />
        <div className="cmdk-input-row">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{ color: 'var(--text-secondary)', flexShrink: 0 }}
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            className="cmdk-input"
            aria-label="Search sites, operators, job orders, and actions"
            placeholder="Search wells, people, jobs"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (flatItems.length > 0) setActiveIdx((idx) => (idx + 1) % flatItems.length);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (flatItems.length > 0) setActiveIdx((idx) => (idx - 1 + flatItems.length) % flatItems.length);
              } else if (e.key === 'Enter' && clampedIdx >= 0 && flatItems[clampedIdx]) {
                e.preventDefault();
                selectItem(flatItems[clampedIdx]);
              }
            }}
          />
          <button type="button" className="btn btn-xs" onClick={onClose} aria-label="Close search">
            <span className="desktop-only">Esc</span>
            <span className="cmdk-close-touch" aria-hidden="true">✕</span>
          </button>
        </div>

        <div className="cmdk-list" role="listbox" aria-label="Search results">
          {loading && (
            <div className="text-secondary-xs" style={{ padding: '4px 10px' }}>
              Indexing operators, sites &amp; job orders…
            </div>
          )}

          {groups.length === 0 ? (
            <div className="text-secondary-sm" style={{ padding: '18px 12px', textAlign: 'center' }}>
              No matching sites, operators, job orders, or views.
            </div>
          ) : (
            (() => {
              let runningIdx = 0;
              return groups.map((group) => (
                <div key={group.category} style={{ display: 'grid', gap: 2 }}>
                  <div className="cmdk-group-label">{group.label}</div>
                  {group.items.map((item) => {
                    const idx = runningIdx++;
                    const isActive = idx === clampedIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className={`cmdk-item${isActive ? ' is-active' : ''}`}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => selectItem(item)}
                      >
                        <span style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 600 }} className="truncate">
                            {item.title}
                          </div>
                          {item.subtitle && (
                            <div className="text-secondary-xs truncate">{item.subtitle}</div>
                          )}
                        </span>
                        {item.badge && (
                          <Badge size="sm" tone={item.badge === 'High' ? 'danger' : 'neutral'}>
                            {item.badge}
                          </Badge>
                        )}
                      </button>
                    );
                  })}
                </div>
              ));
            })()
          )}
        </div>

        <div className="cmdk-footer">
          <span>
            <span className="cmdk-kbd">↑</span> <span className="cmdk-kbd">↓</span> navigate ·{' '}
            <span className="cmdk-kbd">Enter</span> open · <span className="cmdk-kbd">Esc</span> close
          </span>
          <span>BPWI Quick Jump</span>
        </div>
      </div>
    </div>
  );
}

export default function CommandPalette(props: CommandPaletteProps) {
  const [cachedIndex, setCachedIndex] = useState<SearchIndexPayload | null>(null);
  if (!props.open) return null;
  return (
    <CommandPaletteInner
      onClose={props.onClose}
      role={props.role}
      isAdmin={props.isAdmin}
      canEdit={props.canEdit}
      canApprove={props.canApprove}
      canGenerate={props.canGenerate}
      canVerifyActivity={props.canVerifyActivity}
      initialIndex={props.initialIndex}
      cachedIndex={cachedIndex}
      onCacheIndex={setCachedIndex}
    />
  );
}
