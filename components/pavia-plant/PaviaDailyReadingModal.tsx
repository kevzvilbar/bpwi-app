'use client';

import { useSharedPlant } from './useSharedPlant'; import PaviaUnusualReadings from './PaviaUnusualReadings';
import { useEffect, useMemo, useRef, useState } from 'react';
import { currentManilaHHMM } from '@/lib/activity-logger-details';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';
import { getErrorMessage, isNetworkErrorMessage } from '@/lib/error-utils';
import { compressImageFile } from '@/lib/image-compress';
import {
  deleteOfflinePhotoBlobs,
  enqueueOfflineMutation,
  saveOfflinePhotoBlob,
} from '@/lib/offline-queue';
import { newClientId, extractOfflineBlobId, OFFLINE_BLOB_PREFIX } from '@/lib/offline-sync-core';
import { savePaviaDailyReading, uploadPaviaMeterPhoto } from '@/lib/browser/pavia-plant-api';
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
import { AlertBanner, FormField, Modal } from '@/components/ui';
import type { PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';
import PaviaMeterInputsSection, {
  EMPTY_METER_STRINGS,
  METER_CONFIGS,
  type MeterStringState,
} from '@/components/pavia-plant/PaviaMeterInputsSection';
import PaviaReadingExtrasSection, {
  MAX_METER_PHOTOS,
  type MeterPhotoEntry,
} from '@/components/pavia-plant/PaviaReadingExtrasSection';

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
  const [localValues, setValues] = useState<MeterStringState>(EMPTY_METER_STRINGS);
  const [localCustom, setCustomValues] = useState<Record<string, string>>({});
  const shared=useSharedPlant(open,orgId,readingDate);
  const values={...localValues,...shared.values};
  const customValues:Record<string,string>={...localCustom,...shared.values};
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
          const res = await uploadPaviaMeterPhoto(orgId, file);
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
      id: existingForDate?.id && !existingForDate.id.startsWith('offline-') ? existingForDate.id : newClientId(),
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
      custom_meter_readings: parsedCustom,
      meter_reset_flags: resetFlags,
      meter_photo_urls: photos.map((ph) => ph.url),
      meter_photo_storage_paths: photos.map((ph) => ph.storagePath).filter((p): p is string => Boolean(p)),
      product_tank_levels: tankLevels,
      active_pumps: activePumps,
      clarifier_desludging: clarifierDesludge,
      logged_by: existingForDate?.logged_by ?? (userId || null),
      logged_by_operator_id: loggedOpId || null,
      notes: notes.trim() || null,
    };
    const buildOfflineSavedRow = (): PaviaDailyReadingRow => ({
      id: fullPayload.id,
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
      const legacyPayload = {
        id: fullPayload.id,
        organization_id: orgId,
        reading_date: readingDate,
        reading_time: readingTime || null,
        power_meter_kwh: parsedNums.power_meter_kwh!,
        intake_raw_m3: parsedNums.intake_raw_m3!,
        pre_mmf_m3: parsedNums.pre_mmf_m3!,
        post_bf_product_m3: parsedNums.post_bf_product_m3 ?? null,
        distribution_m3: parsedNums.distribution_m3!,
        free_water_m3: parsedNums.free_water_m3!,
        meter_reset_flags: resetFlags,
        logged_by: existingForDate?.logged_by ?? (userId || null),
        logged_by_operator_id: loggedOpId || null,
        notes: notes.trim() || null,
      };
      const { data, error } = await savePaviaDailyReading({
        fullPayload,
        legacyPayload,
      });

      if (error || !data) {
        const msg = error ?? 'Failed to save Pavia Plant daily meter reading.';
        if (isNetworkErrorMessage(msg)) {
          await queueOffline();
          return;
        }
        setErr(msg);
        return;
      }
      onSaved(data, { offline: false });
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
          <button type="submit" className="btn btn-primary" disabled={busy || uploadingPhoto || shared.loading}>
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

        {shared.message && <AlertBanner tone="info">{shared.message}</AlertBanner>}
        <PaviaMeterInputsSection locked={shared.values}
          plantConfig={plantConfig}
          priorReading={priorReading}
          values={values}
          setValues={setValues}
          activeCustomMeters={activeCustomMeters}
          customValues={customValues}
          setCustomValues={setCustomValues}
          resetFlags={resetFlags}
          setResetFlags={setResetFlags}
          openResetKey={openResetKey}
          setOpenResetKey={setOpenResetKey}
          openRemarksByMeter={openRemarksByMeter}
        />

        <PaviaUnusualReadings key={readingDate} date={readingDate} notes={notes} setNotes={setNotes} sources={{ plantConfig, readings: existingReadings, values, customValues, resetFlags, locked: shared.values }} />
        <PaviaReadingExtrasSection
          readingDate={readingDate}
          snapshotOpen={snapshotOpen}
          onToggleSnapshot={() => setSnapshotOpen((v) => !v)}
          tank1={tank1}
          setTank1={setTank1}
          tank2={tank2}
          setTank2={setTank2}
          tank3={tank3}
          setTank3={setTank3}
          tank4={tank4}
          setTank4={setTank4}
          preMmfPump={preMmfPump}
          setPreMmfPump={setPreMmfPump}
          distPump={distPump}
          setDistPump={setDistPump}
          dayDesludging={dayDesludging}
          photos={photos}
          uploadingPhoto={uploadingPhoto}
          onPhotoUpload={(e) => void handlePhotoUpload(e)}
          onRemovePhoto={removePhoto}
        />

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
