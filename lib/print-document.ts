export type PrintPagePreset = 'a4-portrait' | 'a4-landscape' | 'letter-portrait' | 'legal-portrait';

export interface PrintDocumentOptions {
  title: string;
  preset?: PrintPagePreset;
  sheetMode?: boolean;
}

const DYNAMIC_STYLE_ID = 'bpwi-dynamic-page-style';

/** Sanitizes a document title so browser "Save as PDF" proposes a clean, valid filename. */
export function sanitizePrintFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[/\\:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '');
  if (!cleaned) return 'BPWI_Report';
  return cleaned.slice(0, 120).replace(/[_.-]+$/g, '') || 'BPWI_Report';
}

/** Joins non-empty parts into a sanitized filename suitable for print/PDF export. */
export function buildPrintDocumentTitle(
  parts: Array<string | null | undefined>,
  fallback = 'BPWI_Report',
): string {
  const filtered = parts
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  if (filtered.length === 0) return sanitizePrintFilename(fallback);
  return sanitizePrintFilename(filtered.join('_'));
}

/** Returns the `@page` CSS rule for the requested paper size and orientation preset. */
export function getPageRuleCss(preset: PrintPagePreset): string {
  switch (preset) {
    case 'a4-landscape':
      return '@page { size: landscape; margin: 8mm; }';
    case 'letter-portrait':
      return '@page { size: letter portrait; margin: 10mm; }';
    case 'legal-portrait':
      return '@page { size: legal portrait; margin: 6mm; }';
    case 'a4-portrait':
    default:
      return '@page { size: portrait; margin: 10mm; }';
  }
}

/**
 * Sets a descriptive `document.title` for PDF filename suggestions, applies the page
 * orientation preset, invokes `window.print()`, and cleanly restores state afterward.
 */
export function printDocument(opts: PrintDocumentOptions): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const prevTitle = document.title;
  const nextTitle = sanitizePrintFilename(opts.title);
  const preset = opts.preset ?? 'a4-portrait';

  document.title = nextTitle;

  let styleEl = document.getElementById(DYNAMIC_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = DYNAMIC_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@media print { ${getPageRuleCss(preset)} }`;

  if (opts.sheetMode) {
    document.body.setAttribute('data-print-mode', 'sheet');
  }

  let cleaned = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    document.title = prevTitle;
    if (opts.sheetMode) {
      document.body.removeAttribute('data-print-mode');
    }
    const existing = document.getElementById(DYNAMIC_STYLE_ID);
    existing?.remove();
  };

  window.addEventListener('afterprint', cleanup, { once: true });
  fallbackTimer = setTimeout(cleanup, 1500);

  window.print();
}
