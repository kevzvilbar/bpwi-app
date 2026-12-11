'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import type { Json } from '@/lib/supabase/database.types';
import { currentManilaHHMM } from '@/lib/activity-logger-details';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';
import { getErrorMessage, isNetworkErrorMessage } from '@/lib/error-utils';
import { compressImageFile, uploadActivityPhoto } from '@/lib/image-compress';
import {
  deleteOfflinePhotoBlobs,
  enqueueOfflineMutation,
  saveOfflinePhotoBlob,
} from '@/lib/offline-queue';
import { extractOfflineBlobId, OFFLINE_BLOB_PREFIX } from '@/lib/offline-sync-core';
import {
  PAVIA_DAILY_READING_COLUMNS,
  PAVIA_DAILY_READING_COLUMNS_LEGACY,
} from '@/lib/query-columns';
import {
  computeMeterDelta,
  getActiveCustomMeters,
  resolvePaviaMeterLabel,
  summarizePaviaDesludgingForDate,
  type PaviaActivePumps,
  type PaviaClarifierDesludging,
  type PaviaDailyReadingRow,
  type PaviaMeterKey,
  type PaviaMeterResetFlags,
  type PaviaPlantActivityRow,
  type PaviaPlantConfigRow,
  type PaviaProductTankLevels,
  type PumpDutyMode,
} from '@/lib/pavia-plant-ops';
import { AlertBanner, Badge, FormField, Modal } from '@/components/ui';
import type { PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';
import PaviaMeterRemarkResetHint from '@/components/pavia-plant/PaviaMeterRemarkResetHint';

interface PaviaDailyReadingModalProps {
  open: boolean;
  orgId: string;
  userId: string;
  operatorId: string | null;
  operators?: ReadonlyArray<{ id: string; full_name: string }>;
  today: string;
  initialDate: string;
  existingReadings: readonly PaviaDailyReadingRow[];
  activities?: readonly PaviaPlantActivityRow[];
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  openRemarksByMeter?: ReadonlyMap<string, PaviaMeterRemarkRow>;
  onClose: () => void;
  onSaved: (row: PaviaDailyReadingRow, opts?: { offline?: boolean }) => void;
}

interface MeterFieldConfig {
  key: PaviaMeterKey;
  serialKey?: keyof PaviaPlantConfigRow;
  label: string;
  unit: string;
  optional?: boolean;
  helper: string;
}

const METER_CONFIGS: readonly MeterFieldConfig[] = [
  { key: 'power_meter_kwh', serialKey: 'power_meter_serial', label: 'Power Meter Reading *', unit: 'kWh', helper: 'Cumulative electric meter reading' },
  { key: 'intake_raw_m3', serialKey: 'intake_meter_serial', label: 'Intake Raw Water Meter *', unit: 'm³', helper: 'Ultrasonic #1 before flocculants / clarifiers' },
  { key: 'pre_mmf_m3', serialKey: 'pre_mmf_meter_serial', label: 'After Settling / Pre-MMF Water Meter *', unit: 'm³', helper: 'Ultrasonic #2 after Settling Tank 1–2, before MMF' },
  { key: 'post_bf_product_m3', serialKey: 'post_bf_meter_serial', label: 'Post-BF Product Water Meter (optional)', unit: 'm³', optional: true, helper: 'FE meter after BF1–12 entering Product Tanks 1–4' },
  { key: 'belcy_commercial_m3', serialKey: 'belcy_meter_serial', label: 'Belcy Bldg. Meter (1" Commercial) (optional)', unit: 'm³', optional: true, helper: '1" commercial tap after Product Tanks 1–4, before Mother / Distribution meter' },
  { key: 'distribution_m3', serialKey: 'distribution_meter_serial', label: 'Distribution Water Meter *', unit: 'm³', helper: 'Mother / FE meter out to distribution network' },
  { key: 'free_water_m3', serialKey: 'free_water_meter_serial', label: 'Free Community Water Meter *', unit: 'm³', helper: 'Outside plant community tap meter' },
];

type MeterStringState = Record<PaviaMeterKey, string>;

const EMPTY_METER_STRINGS: MeterStringState = {
  power_meter_kwh: '',
  intake_raw_m3: '',
  pre_mmf_m3: '',
  post_bf_product_m3: '',
  belcy_commercial_m3: '',
  distribution_m3: '',
  free_water_m3: '',
};

interface MeterPhotoEntry {
  url: string;
  storagePath: string | null;
  preview: string;
}

const MAX_METER_PHOTOS = 4;

export default function PaviaDailyReadingModal({
  open,
  orgId,
  userId,
  operatorId,
  operators = [],
  today,
  initialDate,
  existingReadings,
  activities = [],
  plantConfig,
  openRemarksByMeter,
  onClose,
  onSaved,
}: PaviaDailyReadingModalProps) {
  const [readingDate, setReadingDate] = useState(initialDate || today);
  const [readingTime, setReadingTime] = useState('08:00');
  const [loggedOpId, setLoggedOpId] = useState(operatorId ?? '');
  const [values, setValues] = useState<MeterStringState>(EMPTY_METER_STRINGS);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [resetFlags, setResetFlags] = useState<PaviaMeterResetFlags>({});
  const [openResetKey, setOpenResetKey] = useState<string | null>(null);
  const activeCustomMeters = useMemo(() => getActiveCustomMeters(plantConfig), [plantConfig]);

  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [tank1, setTank1] = useState('');
  const [tank2, setTank2] = useState('');
  const [tank3, setTank3] = useState('');
  const [tank4, setTank4] = useState('');
  const [preMmfPump, setPreMmfPump] = useState<PumpDutyMode>(null);
  const [distPump, setDistPump] = useState<PumpDutyMode>(null);

  const [photos, setPhotos] = useState<MeterPhotoEntry[]>([]);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const objectUrlsRef = useRef<Set<string>>(new Set());

  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const existingForDate = useMemo(
    () => existingReadings.find((r) => r.reading_date === readingDate) ?? null,
    [existingReadings, readingDate],
  );

  const priorReading = useMemo(
    () =>
      existingReadings
        .filter((r) => r.reading_date < readingDate)
        .sort((a, b) => b.reading_date.localeCompare(a.reading_date))[0] ?? null,
    [existingReadings, readingDate],
  );

  const dayDesludging = useMemo(
    () => summarizePaviaDesludgingForDate(readingDate, activities, existingForDate),
    [readingDate, activities, existingForDate],
  );

  useEffect(() => {
    if (!open) return;
    setReadingDate(initialDate || today);
  }, [open, initialDate, today]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const u of urls) {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(u);
        }
      }
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setErr('');
    setOpenResetKey(null);
    if (existingForDate) {
      setReadingTime(existingForDate.reading_time ? existingForDate.reading_time.slice(0, 5) : currentManilaHHMM());
      setLoggedOpId(existingForDate.logged_by_operator_id ?? operatorId ?? '');
      setValues({
        power_meter_kwh: String(existingForDate.power_meter_kwh),
        intake_raw_m3: String(existingForDate.intake_raw_m3),
        pre_mmf_m3: String(existingForDate.pre_mmf_m3),
        post_bf_product_m3:
          existingForDate.post_bf_product_m3 !== null && existingForDate.post_bf_product_m3 !== undefined
            ? String(existingForDate.post_bf_product_m3)
            : '',
        belcy_commercial_m3:
          existingForDate.belcy_commercial_m3 !== null && existingForDate.belcy_commercial_m3 !== undefined
            ? String(existingForDate.belcy_commercial_m3)
            : '',
        distribution_m3: String(existingForDate.distribution_m3),
        free_water_m3: String(existingForDate.free_water_m3),
      });
      const existingCustom = existingForDate.custom_meter_readings ?? {};
      const nextCustomStrings: Record<string, string> = {};
      for (const [ck, cv] of Object.entries(existingCustom)) {
        if (cv !== null && cv !== undefined) nextCustomStrings[ck] = String(cv);
      }
      setCustomValues(nextCustomStrings);
      setResetFlags(existingForDate.meter_reset_flags ?? {});
      const tl = existingForDate.product_tank_levels ?? {};
      setTank1(tl.tank1Pct != null ? String(tl.tank1Pct) : '');
      setTank2(tl.tank2Pct != null ? String(tl.tank2Pct) : '');
      setTank3(tl.tank3Pct != null ? String(tl.tank3Pct) : '');
      setTank4(tl.tank4Pct != null ? String(tl.tank4Pct) : '');
      setPreMmfPump(existingForDate.active_pumps?.preMmfBooster ?? null);
      setDistPump(existingForDate.active_pumps?.distBooster ?? null);
      setSnapshotOpen(
        Boolean(
          tl.tank1Pct != null ||
            tl.tank2Pct != null ||
            tl.tank3Pct != null ||
            tl.tank4Pct != null ||
            existingForDate.active_pumps?.preMmfBooster ||
            existingForDate.active_pumps?.distBooster,
        ),
      );
      setPhotos(
        (existingForDate.meter_photo_urls ?? []).map((u, idx) => {
          const sp = existingForDate.meter_photo_storage_paths?.[idx] ?? null;
          const resolved = resolveActivityPhotoUrl(u, sp);
          return { url: resolved, storagePath: sp, preview: resolved };
        }),
      );
      setNotes(existingForDate.notes ?? '');
    } else {
      setReadingTime(currentManilaHHMM());
      setLoggedOpId(operatorId ?? '');
      setValues(EMPTY_METER_STRINGS);
      setCustomValues({});
      setResetFlags({});
      setTank1('');
      setTank2('');
      setTank3('');
      setTank4('');
      setPreMmfPump(null);
      setDistPump(null);
      setSnapshotOpen(false);
      setPhotos([]);
      setNotes('');
    }
  }, [open, readingDate, existingForDate, operatorId]);

  if (!open) return null;

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).slice(0, MAX_METER_PHOTOS - photos.length);
    if (files.length === 0) return;
    setUploadingPhoto(true);
    setErr('');
    const sb = supabaseBrowser();
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    for (const file of files) {
      try {
        if (isOffline) {
          const compressed = await compressImageFile(file, 1024, 0.72);
          const blobId = await saveOfflinePhotoBlob(compressed.blob, userId || null);
          const preview =
            typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
              ? URL.createObjectURL(compressed.blob)
              : compressed.dataUrl;
          if (preview.startsWith('blob:')) objectUrlsRef.current.add(preview);
          setPhotos((prev) => [
            ...prev,
            { url: blobId ? `${OFFLINE_BLOB_PREFIX}${blobId}` : compressed.dataUrl, storagePath: null, preview },
          ]);
        } else {
          const res = await uploadActivityPhoto(sb, orgId, file, { filePrefix: 'pavia-meter-' });
          if (res.storagePath) {
            setPhotos((prev) => [...prev, { url: res.url, storagePath: res.storagePath, preview: res.url }]);
          } else {
            const blob = res.blob;
            const blobId = blob ? await saveOfflinePhotoBlob(blob, userId || null) : null;
            setPhotos((prev) => [
              ...prev,
              { url: blobId ? `${OFFLINE_BLOB_PREFIX}${blobId}` : res.url, storagePath: null, preview: res.url },
            ]);
          }
        }
      } catch (ex: unknown) {
        setErr(getErrorMessage(ex, 'Failed to process meter photo.'));
      }
    }
    setUploadingPhoto(false);
    e.target.value = '';
  }

  function removePhoto(idx: number) {
    const target = photos[idx];
    const blobId = target ? extractOfflineBlobId(target.url) : null;
    if (blobId) void deleteOfflinePhotoBlobs([blobId]);
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
  }

  const optPct = (raw: string): number | null => {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 10) / 10 : null;
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');

    if (!/^\d{4}-\d{2}-\d{2}$/.test(readingDate)) {
      setErr('Select a valid reading date.');
      return;
    }

    const parsedNums: Partial<Record<PaviaMeterKey, number | null>> = {};
    for (const cfg of METER_CONFIGS) {
      const displayTitle = resolvePaviaMeterLabel(plantConfig, cfg.key);
      const raw = values[cfg.key].trim();
      if (!raw) {
        if (cfg.optional) {
          parsedNums[cfg.key] = null;
          continue;
        }
        setErr(`Enter ${displayTitle}.`);
        return;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        setErr(`${displayTitle} must be 0 or greater.`);
        return;
      }
      if (priorReading && !resetFlags[cfg.key]?.replaced) {
        const prevVal = priorReading[cfg.key];
        const deltaCheck = computeMeterDelta(prevVal, n, resetFlags[cfg.key]);
        if (deltaCheck.isNegativeAnomaly) {
          setErr(
            `${displayTitle} (${n}) is lower than ${priorReading.reading_date} (${prevVal}). Fix typo or expand "Meter replaced?".`,
          );
          return;
        }
      }
      parsedNums[cfg.key] = Math.round(n * 1000) / 1000;
    }

    const parsedCustom: Record<string, number> = {};
    for (const cm of activeCustomMeters) {
      const raw = (customValues[cm.key] ?? '').trim();
      if (!raw) {
        if (cm.isRequired) {
          setErr(`Enter ${cm.name}.`);
          return;
        }
        continue;
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        setErr(`${cm.name} must be 0 or greater.`);
        return;
      }
      const prevVal = priorReading?.custom_meter_readings?.[cm.key] ?? null;
      if (priorReading && prevVal !== null && prevVal !== undefined && !resetFlags[cm.key]?.replaced) {
        const deltaCheck = computeMeterDelta(prevVal, n, resetFlags[cm.key]);
        if (deltaCheck.isNegativeAnomaly) {
          setErr(
            `${cm.name} (${n}) is lower than ${priorReading.reading_date} (${prevVal}). Fix typo or expand "Meter replaced?".`,
          );
          return;
        }
      }
      parsedCustom[cm.key] = Math.round(n * 1000) / 1000;
    }

    const tankLevels: PaviaProductTankLevels = {
      tank1Pct: optPct(tank1),
      tank2Pct: optPct(tank2),
      tank3Pct: optPct(tank3),
      tank4Pct: optPct(tank4),
    };
    const activePumps: PaviaActivePumps = {
      preMmfBooster: preMmfPump,
      distBooster: distPump,
    };
    // Desludging is logged exclusively via the `desludging` field activity; preserve any historical snapshot on edit.
    const clarifierDesludge: PaviaClarifierDesludging = existingForDate?.clarifier_desludging ?? {};

    const fullPayload = {
      organization_id: orgId,
      reading_date: readingDate,
      reading_time: readingTime || null,
      power_meter_kwh: parsedNums.power_meter_kwh!,
      intake_raw_m3: parsedNums.intake_raw_m3!,
      pre_mmf_m3: parsedNums.pre_mmf_m3!,
      post_bf_product_m3: parsedNums.post_bf_product_m3 ?? null,
      belcy_commercial_m3: parsedNums.belcy_commercial_m3 ?? null,
      distribution_m3: parsedNums.distribution_m3!,
      free_water_m3: parsedNums.free_water_m3!,
      custom_meter_readings: parsedCustom as unknown as Json,
      meter_reset_flags: resetFlags as unknown as Json,
      meter_photo_urls: photos.map((ph) => ph.url),
      meter_photo_storage_paths: photos.map((ph) => ph.storagePath).filter((p): p is string => Boolean(p)),
      product_tank_levels: tankLevels as unknown as Json,
      active_pumps: activePumps as unknown as Json,
      clarifier_desludging: clarifierDesludge as unknown as Json,
      logged_by: existingForDate?.logged_by ?? (userId || null),
      logged_by_operator_id: loggedOpId || null,
      notes: notes.trim() || null,
    };

    const buildOfflineSavedRow = (): PaviaDailyReadingRow => ({
      id: existingForDate?.id ?? `offline-pavia-${readingDate}`,
      organization_id: orgId,
      reading_date: readingDate,
      reading_time: readingTime || null,
      power_meter_kwh: fullPayload.power_meter_kwh,
      intake_raw_m3: fullPayload.intake_raw_m3,
      pre_mmf_m3: fullPayload.pre_mmf_m3,
      post_bf_product_m3: fullPayload.post_bf_product_m3,
      belcy_commercial_m3: fullPayload.belcy_commercial_m3,
      distribution_m3: fullPayload.distribution_m3,
      free_water_m3: fullPayload.free_water_m3,
      custom_meter_readings: parsedCustom,
      meter_reset_flags: resetFlags,
      meter_photo_urls: fullPayload.meter_photo_urls,
      meter_photo_storage_paths: fullPayload.meter_photo_storage_paths,
      product_tank_levels: tankLevels,
      active_pumps: activePumps,
      clarifier_desludging: clarifierDesludge,
      logged_by: fullPayload.logged_by,
      logged_by_operator_id: fullPayload.logged_by_operator_id,
      verified_by: null,
      verified_at: null,
      notes: fullPayload.notes,
    });

    const queueOffline = async () => {
      await enqueueOfflineMutation({
        kind: 'pavia_daily_reading',
        targetId: readingDate,
        ownerUserId: userId,
        payload: fullPayload as Record<string, unknown>,
      });
      onSaved(buildOfflineSavedRow(), { offline: true });
      onClose();
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setBusy(true);
      try {
        await queueOffline();
      } catch (ex: unknown) {
        setErr(getErrorMessage(ex, 'Failed to queue Pavia Plant daily reading offline.'));
      } finally {
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    try {
      const sb = supabaseBrowser();
      let { data, error } = await sb
        .from('pavia_plant_daily_readings')
        .upsert(fullPayload, { onConflict: 'organization_id,reading_date' })
        .select(PAVIA_DAILY_READING_COLUMNS)
        .single();

      // Graceful fallback when migration 047 or 057 columns haven't been applied yet
      if (error && /42703|PGRST204|belcy_commercial_m3|custom_meter_readings|meter_photo|product_tank|active_pumps|clarifier_desludging/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
        const legacyPayload = {
          organization_id: orgId,
          reading_date: readingDate,
          reading_time: readingTime || null,
          power_meter_kwh: parsedNums.power_meter_kwh!,
          intake_raw_m3: parsedNums.intake_raw_m3!,
          pre_mmf_m3: parsedNums.pre_mmf_m3!,
          post_bf_product_m3: parsedNums.post_bf_product_m3 ?? null,
          distribution_m3: parsedNums.distribution_m3!,
          free_water_m3: parsedNums.free_water_m3!,
          meter_reset_flags: resetFlags as unknown as Json,
          logged_by: existingForDate?.logged_by ?? (userId || null),
          logged_by_operator_id: loggedOpId || null,
          notes: notes.trim() || null,
        };
        const retryRes = await sb
          .from('pavia_plant_daily_readings')
          .upsert(legacyPayload, { onConflict: 'organization_id,reading_date' })
          .select(PAVIA_DAILY_READING_COLUMNS_LEGACY)
          .single();
        data = retryRes.data as typeof data;
        error = retryRes.error;
      }

      if (error) {
        if (isNetworkErrorMessage(error.message)) {
          await queueOffline();
          return;
        }
        setErr(error.message);
        return;
      }
      onSaved(data as PaviaDailyReadingRow, { offline: false });
      onClose();
    } catch (ex: unknown) {
      const msg = getErrorMessage(ex, 'Failed to save Pavia Plant daily meter reading.');
      if (isNetworkErrorMessage(msg)) {
        try {
          await queueOffline();
          return;
        } catch (qErr: unknown) {
          setErr(getErrorMessage(qErr, msg));
          return;
        }
      }
      setErr(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={existingForDate ? `Edit Pavia Plant Meters (${readingDate})` : 'Log Pavia Plant Daily Meters'}
      titleId="pavia-daily-reading-title"
      subtitle="Daily readings for power, intake, pre-MMF, optional post-BF, distribution & free water. Works offline via IndexedDB sync."
      size="md"
      busy={busy || uploadingPhoto}
      asForm
      onSubmit={handleSubmit}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || uploadingPhoto}>
            {busy ? 'Saving…' : existingForDate ? 'Save Meter Update' : 'Save Daily Reading'}
          </button>
        </>
      }
    >
      <div className="stack-sm">
        {err && <AlertBanner tone="danger">{err}</AlertBanner>}

        <div className="form-grid-sm">
          <FormField label="Reading Date *">
            <input
              type="date"
              className="input"
              aria-label="Reading Date"
              value={readingDate}
              max={today}
              onChange={(e) => e.target.value && setReadingDate(e.target.value)}
            />
          </FormField>
          <FormField label="Reading Time (Manila)">
            <input
              type="time"
              className="input"
              aria-label="Reading Time"
              value={readingTime}
              onChange={(e) => setReadingTime(e.target.value)}
            />
          </FormField>
          {operators.length > 0 && (
            <FormField label="Logged By Operator">
              <select
                className="input"
                aria-label="Logged By Operator"
                value={loggedOpId}
                onChange={(e) => setLoggedOpId(e.target.value)}
              >
                <option value="">— Unspecified —</option>
                {operators.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.full_name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
        </div>

        {priorReading ? (
          <div className="text-secondary-xs">
            Previous baseline reading: <strong>{priorReading.reading_date}</strong>. Daily deltas compute automatically below.
          </div>
        ) : (
          <AlertBanner tone="info">
            No earlier baseline reading found before {readingDate}. Saving this reading establishes the starting baseline; tomorrow&apos;s reading will compute daily volumes &amp; kWh.
          </AlertBanner>
        )}

        <div className="stack-xs">
          {METER_CONFIGS.map((cfg) => {
            const customLabel = resolvePaviaMeterLabel(plantConfig, cfg.key);
            const displayLabel = cfg.optional ? `${customLabel} (optional)` : `${customLabel} *`;
            const prevVal = priorReading ? priorReading[cfg.key] : null;
            const rawVal = values[cfg.key].trim();
            const numVal = rawVal !== '' && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;
            const spec = resetFlags[cfg.key];
            const deltaRes = prevVal !== null && numVal !== null ? computeMeterDelta(prevVal, numVal, spec) : null;
            const showReset = openResetKey === cfg.key || Boolean(spec?.replaced) || Boolean(deltaRes?.isNegativeAnomaly);
            const serial = cfg.serialKey && plantConfig?.[cfg.serialKey] ? String(plantConfig[cfg.serialKey]) : null;

            return (
              <div key={cfg.key} className="field-subpanel stack-xs">
                <div className="row-between-wrap">
                  <div>
                    <strong style={{ fontSize: 12.5 }}>{displayLabel}</strong>
                    <div className="text-secondary-xs">
                      {cfg.helper}
                      {serial ? ` · S/N: ${serial}` : ''}
                    </div>
                  </div>
                  <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                    {prevVal !== null && prevVal !== undefined && (
                      <Badge tone="neutral" size="sm">
                        Prev: {prevVal} {cfg.unit}
                      </Badge>
                    )}
                    {deltaRes?.delta !== null && deltaRes?.delta !== undefined && (
                      <Badge tone="ok" size="sm">
                        +{deltaRes.delta} {cfg.unit}
                      </Badge>
                    )}
                    {deltaRes?.isNegativeAnomaly && (
                      <Badge tone="danger" size="sm">
                        Lower than prev!
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="row-wrap" style={{ gap: 8, alignItems: 'center' }}>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    className="input"
                    aria-label={customLabel}
                    placeholder={prevVal != null ? `>= ${prevVal}` : `Enter ${cfg.unit}`}
                    value={values[cfg.key]}
                    onChange={(e) => setValues((prev) => ({ ...prev, [cfg.key]: e.target.value }))}
                    style={{ flex: '1 1 180px' }}
                  />
                  {priorReading && (
                    <button
                      type="button"
                      className="btn-link text-xs"
                      onClick={() => setOpenResetKey((k) => (k === cfg.key ? null : cfg.key))}
                    >
                      {spec?.replaced ? 'Reset active' : 'Meter replaced?'}
                    </button>
                  )}
                </div>

                <PaviaMeterRemarkResetHint remark={openRemarksByMeter?.get(cfg.key)} replaced={Boolean(spec?.replaced)} />
                {showReset && priorReading && (
                  <div className="stack-xs" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
                    <label className="row-xs text-xs font-bold" style={{ gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(spec?.replaced)}
                        onChange={(e) => setResetFlags((prev) => ({ ...prev, [cfg.key]: { ...(prev[cfg.key] ?? {}), replaced: e.target.checked } }))}
                      />
                      <span>Meter was replaced / rolled over since {priorReading.reading_date}</span>
                    </label>
                    {spec?.replaced && (
                      <div className="form-grid-sm">
                        <FormField label="Old meter final reading">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="input"
                            placeholder={prevVal != null ? String(prevVal) : '0'}
                            value={spec.prevFinalReading ?? ''}
                            onChange={(e) =>
                              setResetFlags((prev) => ({
                                ...prev,
                                [cfg.key]: {
                                  ...(prev[cfg.key] ?? {}),
                                  replaced: true,
                                  prevFinalReading: e.target.value === '' ? null : Number(e.target.value),
                                },
                              }))
                            }
                          />
                        </FormField>
                        <FormField label="New meter start reading">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="input"
                            placeholder="0"
                            value={spec.newStartReading ?? ''}
                            onChange={(e) =>
                              setResetFlags((prev) => ({
                                ...prev,
                                [cfg.key]: {
                                  ...(prev[cfg.key] ?? {}),
                                  replaced: true,
                                  newStartReading: e.target.value === '' ? null : Number(e.target.value),
                                },
                              }))
                            }
                          />
                        </FormField>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {activeCustomMeters.map((cm) => {
            const prevVal = priorReading?.custom_meter_readings?.[cm.key] ?? null;
            const rawVal = (customValues[cm.key] ?? '').trim();
            const numVal = rawVal !== '' && Number.isFinite(Number(rawVal)) ? Number(rawVal) : null;
            const spec = resetFlags[cm.key];
            const deltaRes = prevVal !== null && prevVal !== undefined && numVal !== null ? computeMeterDelta(prevVal, numVal, spec) : null;
            const showReset = openResetKey === cm.key || Boolean(spec?.replaced) || Boolean(deltaRes?.isNegativeAnomaly);
            const helperParts = [
              cm.pipeSize ? cm.pipeSize : null,
              cm.countAsDelivered && cm.unit === 'm³' ? 'Counted in Total Delivered' : null,
              cm.serial ? `S/N: ${cm.serial}` : null,
            ].filter(Boolean);

            return (
              <div key={cm.key} className="field-subpanel stack-xs">
                <div className="row-between-wrap">
                  <div>
                    <strong style={{ fontSize: 12.5 }}>
                      {cm.name} {cm.isRequired ? '*' : '(optional)'}
                    </strong>
                    {helperParts.length > 0 && (
                      <div className="text-secondary-xs">{helperParts.join(' · ')}</div>
                    )}
                  </div>
                  <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
                    {prevVal !== null && prevVal !== undefined && (
                      <Badge tone="neutral" size="sm">
                        Prev: {prevVal} {cm.unit}
                      </Badge>
                    )}
                    {deltaRes?.delta !== null && deltaRes?.delta !== undefined && (
                      <Badge tone="ok" size="sm">
                        +{deltaRes.delta} {cm.unit}
                      </Badge>
                    )}
                    {deltaRes?.isNegativeAnomaly && (
                      <Badge tone="danger" size="sm">
                        Lower than prev!
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="row-wrap" style={{ gap: 8, alignItems: 'center' }}>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    className="input"
                    aria-label={cm.name}
                    placeholder={prevVal != null ? `>= ${prevVal}` : `Enter ${cm.unit}`}
                    value={customValues[cm.key] ?? ''}
                    onChange={(e) => setCustomValues((prev) => ({ ...prev, [cm.key]: e.target.value }))}
                    style={{ flex: '1 1 180px' }}
                  />
                  {priorReading && (
                    <button
                      type="button"
                      className="btn-link text-xs"
                      onClick={() => setOpenResetKey((k) => (k === cm.key ? null : cm.key))}
                    >
                      {spec?.replaced ? 'Reset active' : 'Meter replaced?'}
                    </button>
                  )}
                </div>

                <PaviaMeterRemarkResetHint remark={openRemarksByMeter?.get(cm.key)} replaced={Boolean(spec?.replaced)} />
                {showReset && priorReading && (
                  <div className="stack-xs" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
                    <label className="row-xs text-xs font-bold" style={{ gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={Boolean(spec?.replaced)}
                        onChange={(e) => setResetFlags((prev) => ({ ...prev, [cm.key]: { ...(prev[cm.key] ?? {}), replaced: e.target.checked } }))}
                      />
                      <span>Meter was replaced / rolled over since {priorReading.reading_date}</span>
                    </label>
                    {spec?.replaced && (
                      <div className="form-grid-sm">
                        <FormField label="Old meter final reading">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="input"
                            placeholder={prevVal != null ? String(prevVal) : '0'}
                            value={spec.prevFinalReading ?? ''}
                            onChange={(e) =>
                              setResetFlags((prev) => ({
                                ...prev,
                                [cm.key]: {
                                  ...(prev[cm.key] ?? {}),
                                  replaced: true,
                                  prevFinalReading: e.target.value === '' ? null : Number(e.target.value),
                                },
                              }))
                            }
                          />
                        </FormField>
                        <FormField label="New meter start reading">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="input"
                            placeholder="0"
                            value={spec.newStartReading ?? ''}
                            onChange={(e) =>
                              setResetFlags((prev) => ({
                                ...prev,
                                [cm.key]: {
                                  ...(prev[cm.key] ?? {}),
                                  replaced: true,
                                  newStartReading: e.target.value === '' ? null : Number(e.target.value),
                                },
                              }))
                            }
                          />
                        </FormField>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Collapsible Plant Snapshot: Tanks 1-4, Boosters Main/Spare, Clarifier Desludging */}
        <div className="field-subpanel stack-xs">
          <div className="row-between">
            <strong style={{ fontSize: 12.5 }}>Optional Plant Snapshot (Tanks 1–4, Boosters &amp; Clarifiers)</strong>
            <button type="button" className="btn-link text-xs" onClick={() => setSnapshotOpen((v) => !v)}>
              {snapshotOpen ? 'Hide' : 'Expand'}
            </button>
          </div>
          {snapshotOpen && (
            <div className="stack-xs" style={{ paddingTop: 4 }}>
              <div className="form-grid-sm">
                <FormField label="Product Tank 1 (%)">
                  <input type="number" min="0" max="100" step="any" className="input" value={tank1} onChange={(e) => setTank1(e.target.value)} placeholder="0–100" />
                </FormField>
                <FormField label="Product Tank 2 (%)">
                  <input type="number" min="0" max="100" step="any" className="input" value={tank2} onChange={(e) => setTank2(e.target.value)} placeholder="0–100" />
                </FormField>
                <FormField label="Product Tank 3 (%)">
                  <input type="number" min="0" max="100" step="any" className="input" value={tank3} onChange={(e) => setTank3(e.target.value)} placeholder="0–100" />
                </FormField>
                <FormField label="Product Tank 4 (%)">
                  <input type="number" min="0" max="100" step="any" className="input" value={tank4} onChange={(e) => setTank4(e.target.value)} placeholder="0–100" />
                </FormField>
              </div>
              <div className="form-grid-sm">
                <FormField label="Pre-MMF Booster Running">
                  <select className="input" value={preMmfPump ?? ''} onChange={(e) => setPreMmfPump((e.target.value || null) as PumpDutyMode)}>
                    <option value="">Not recorded</option>
                    <option value="main">Main Booster</option>
                    <option value="spare">Spare Booster</option>
                    <option value="both">Both Running</option>
                  </select>
                </FormField>
                <FormField label="Distribution Booster Running">
                  <select className="input" value={distPump ?? ''} onChange={(e) => setDistPump((e.target.value || null) as PumpDutyMode)}>
                    <option value="">Not recorded</option>
                    <option value="main">Main Booster</option>
                    <option value="spare">Spare Booster</option>
                    <option value="both">Both Running</option>
                  </select>
                </FormField>
              </div>
              <div
                className="text-secondary-xs"
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span>
                  <strong>Desludging ({readingDate}):</strong>{' '}
                  Floc 1–3: {dayDesludging.floc1Runs}× / {dayDesludging.floc2Runs}× / {dayDesludging.floc3Runs}× ·{' '}
                  Clarifier 1–2: {dayDesludging.clarifier1Runs}× / {dayDesludging.clarifier2Runs}×
                </span>
                <Badge
                  tone={dayDesludging.source === 'activities' ? 'ok' : dayDesludging.source === 'legacy' ? 'info' : 'neutral'}
                  size="sm"
                >
                  {dayDesludging.source === 'activities'
                    ? 'Synced from Desludging logs'
                    : dayDesludging.source === 'legacy'
                      ? 'Historical snapshot'
                      : 'Log via + Desludging'}
                </Badge>
              </div>
            </div>
          )}
        </div>

        {/* Optional Meter Proof Photos */}
        <div className="field-subpanel stack-xs">
          <div className="row-between-wrap">
            <strong style={{ fontSize: 12.5 }}>Meter Photo Proof (optional · up to {MAX_METER_PHOTOS})</strong>
            <label className="btn btn-sm" style={{ cursor: photos.length >= MAX_METER_PHOTOS ? 'not-allowed' : 'pointer' }}>
              {uploadingPhoto ? 'Uploading…' : '+ Attach Photo'}
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                disabled={uploadingPhoto || photos.length >= MAX_METER_PHOTOS}
                onChange={(e) => void handlePhotoUpload(e)}
              />
            </label>
          </div>
          {photos.length > 0 && (
            <div className="row-wrap" style={{ gap: 8 }}>
              {photos.map((ph, idx) => (
                <div key={`${ph.url}-${idx}`} style={{ position: 'relative', width: 64, height: 64 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={ph.preview}
                    alt={`Meter proof ${idx + 1}`}
                    style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)' }}
                  />
                  <button
                    type="button"
                    aria-label={`Remove meter photo ${idx + 1}`}
                    onClick={() => removePhoto(idx)}
                    style={{
                      position: 'absolute',
                      top: -6,
                      right: -6,
                      width: 20,
                      height: 20,
                      borderRadius: '50%',
                      border: '1px solid var(--border)',
                      background: 'var(--surface)',
                      cursor: 'pointer',
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <FormField label="Remarks / Plant Notes (optional)">
          <textarea
            className="input"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Power outage hours, clarifier desludging, turbidity spike, etc."
          />
        </FormField>
      </div>
    </Modal>
  );
}
