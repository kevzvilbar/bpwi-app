/**
 * Signature image validation, canvas margin trimming, and uploaded image background cleanup.
 *
 * Keeps PNG/WebP data URLs within the 200 KB database constraint so report snapshots
 * render offline cleanly in printouts without signed storage URLs expiring.
 */

export const MAX_SIGNATURE_DATA_URL_LENGTH = 200_000;
const SIGNATURE_DATA_URL_RE = /^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isValidSignatureDataUrl(value: string | null | undefined): value is string {
  if (typeof value !== 'string') return false;
  return value.length <= MAX_SIGNATURE_DATA_URL_LENGTH && SIGNATURE_DATA_URL_RE.test(value);
}

export function isMissingSignatureSchemaError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = err.message ?? '';
  return (
    code === '42703' ||
    code === '42883' ||
    code === '42P01' ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    /signature_data|signature_updated_at|prepared_signature_data|verified_signature_data|checked_signature_data|save_my_signature|user_signatures/i.test(
      msg,
    )
  );
}

/**
 * Strips `prepared_signature_data` and/or `verified_signature_data` from an activity/JO payload
 * when the database hasn't received migration 058 yet.
 */
export function stripSignatureColumns<T extends Record<string, unknown>>(
  payload: T,
): Omit<T, 'prepared_signature_data' | 'verified_signature_data' | 'checked_signature_data'> {
  const rest = { ...payload };
  delete rest.prepared_signature_data;
  delete rest.verified_signature_data;
  delete rest.checked_signature_data;
  return rest as Omit<T, 'prepared_signature_data' | 'verified_signature_data' | 'checked_signature_data'>;
}

/** Trims transparent padding from an HTML canvas and returns a PNG data URL, or `null` if blank. */
export function trimAndExportCanvasSignature(
  canvas: HTMLCanvasElement,
  padding = 6,
): string | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { width, height } = canvas;
  if (width === 0 || height === 0) return null;
  const imgData = ctx.getImageData(0, 0, width, height);
  const { data } = imgData;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  const sx = Math.max(0, minX - padding);
  const sy = Math.max(0, minY - padding);
  const sw = Math.min(width - sx, maxX - minX + 1 + padding * 2);
  const sh = Math.min(height - sy, maxY - minY + 1 + padding * 2);

  const maxOutW = 320;
  const maxOutH = 110;
  const outScale = Math.min(1, maxOutW / Math.max(1, sw), maxOutH / Math.max(1, sh));
  const outW = Math.max(1, Math.round(sw * outScale));
  const outH = Math.max(1, Math.round(sh * outScale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, outW, outH);

  let dataUrl = out.toDataURL('image/png');
  if (dataUrl.length > 40_000) {
    const webp = out.toDataURL('image/webp', 0.85);
    if (webp.length < dataUrl.length) dataUrl = webp;
  }
  if (dataUrl.length > MAX_SIGNATURE_DATA_URL_LENGTH) {
    dataUrl = out.toDataURL('image/webp', 0.8);
  }
  return isValidSignatureDataUrl(dataUrl) ? dataUrl : null;
}

/**
 * Loads an uploaded signature image file (PNG/JPG/WebP), scales it down to max 320x110,
 * optionally removes near-white paper backgrounds so scans look crisp, and exports PNG/WebP <= 200 KB.
 */
export async function processUploadedSignatureImage(
  file: File,
  opts?: { removeWhiteBackground?: boolean },
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, or WebP signature image.');
  }

  const removeWhite = opts?.removeWhiteBackground ?? true;
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = bitmapUrl;
    });

    const maxW = 320;
    const maxH = 110;
    const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth || maxW), maxH / Math.max(1, img.naturalHeight || maxH));
    const w = Math.max(1, Math.round((img.naturalWidth || maxW) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || maxH) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    if (removeWhite) {
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a === 0) continue;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const minC = Math.min(r, g, b);
        if (minC > 235) {
          d[i + 3] = 0;
        } else if (minC > 200) {
          const factor = (235 - minC) / 35;
          d[i + 3] = Math.round(a * Math.max(0, Math.min(1, factor)));
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const trimmed = trimAndExportCanvasSignature(canvas, 4);
    if (trimmed) return trimmed;

    let fallback = canvas.toDataURL('image/png');
    if (fallback.length > MAX_SIGNATURE_DATA_URL_LENGTH) {
      fallback = canvas.toDataURL('image/webp', 0.88);
    }
    if (!isValidSignatureDataUrl(fallback)) {
      throw new Error('Processed signature exceeds 200 KB. Please crop tighter and try again.');
    }
    return fallback;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
