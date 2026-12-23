import type { Shift } from './roster-types.ts';

function parseHexRgb(hex: string | null | undefined): [number, number, number] | null {
  if (!hex) return null;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance(rgb: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hn = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hn < 60) [r, g, b] = [c, x, 0];
  else if (hn < 120) [r, g, b] = [x, c, 0];
  else if (hn < 180) [r, g, b] = [0, c, x];
  else if (hn < 240) [r, g, b] = [0, x, c];
  else if (hn < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Resolves high-contrast left-bar accent colors for light and dark roster themes.
 * Avoids pale pastel background colors vanishing against white or dark-mode surfaces.
 */
export function resolveShiftAccentColors(
  shift: Pick<Shift, 'background_color' | 'text_color'> | null | undefined,
): { light: string; dark: string } {
  const fallback = { light: '#0f6e8c', dark: '#38bdf8' };
  if (!shift) return fallback;

  const bgRgb = parseHexRgb(shift.background_color);
  const fgRgb = parseHexRgb(shift.text_color);

  let light = fallback.light;
  if (bgRgb) {
    const bgLum = relativeLuminance(bgRgb);
    const [bgH, bgS] = rgbToHsl(...bgRgb);
    if (bgLum >= 0.12 && bgLum <= 0.65 && bgS >= 0.25) {
      light = shift.background_color;
    } else if (fgRgb) {
      const fgLum = relativeLuminance(fgRgb);
      const [fgH, fgS] = rgbToHsl(...fgRgb);
      if (fgLum < 0.55 && fgS >= 0.25) {
        light = shift.text_color;
      } else if (bgS >= 0.2) {
        light = hslToHex(bgH, Math.max(bgS, 0.55), 0.4);
      } else if (fgS >= 0.2) {
        light = hslToHex(fgH, Math.max(fgS, 0.55), 0.4);
      }
    } else if (bgS >= 0.2) {
      light = hslToHex(bgH, Math.max(bgS, 0.55), 0.4);
    }
  } else if (fgRgb) {
    const fgLum = relativeLuminance(fgRgb);
    const [, fgS] = rgbToHsl(...fgRgb);
    if (fgLum < 0.55 && fgS >= 0.25) {
      light = shift.text_color;
    }
  }

  let dark = fallback.dark;
  const hueSource =
    bgRgb && rgbToHsl(...bgRgb)[1] >= 0.2
      ? bgRgb
      : fgRgb && rgbToHsl(...fgRgb)[1] >= 0.2
        ? fgRgb
        : null;
  if (hueSource) {
    const [h, s] = rgbToHsl(...hueSource);
    dark = hslToHex(h, Math.max(s, 0.58), 0.62);
  }

  return { light, dark };
}

/**
 * Ensures foreground text achieves >= 4.5:1 WCAG AA contrast against a hex background color.
 * Falls back to dark ink (#0f172a) or white (#ffffff) when the supplied text color is too faint.
 */
export function resolveContrastTextColor(
  bgHex: string | null | undefined,
  preferredFgHex: string | null | undefined,
): string {
  const bgRgb = bgHex ? parseHexRgb(bgHex) : null;
  if (!bgRgb) return preferredFgHex || 'var(--text)';
  const bgLum = relativeLuminance(bgRgb);
  const contrastRatio = (l1: number, l2: number) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  const fgRgb = preferredFgHex ? parseHexRgb(preferredFgHex) : null;
  if (fgRgb && contrastRatio(bgLum, relativeLuminance(fgRgb)) >= 4.5) {
    return preferredFgHex!;
  }
  const darkLum = relativeLuminance([15, 23, 42]);
  const whiteLum = 1;
  return contrastRatio(bgLum, darkLum) >= contrastRatio(bgLum, whiteLum) ? '#0f172a' : '#ffffff';
}
