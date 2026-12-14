'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobOrderRow } from '@/lib/activity-types';
import { buildOpenJoByMeterMap } from '@/lib/pavia-meter-jo';
import type { PaviaMeterFlag } from '@/lib/pavia-plant-ops';
import {
  getOpenRemarksByMeter,
  PAVIA_METER_REMARK_STATUS_LABELS,
  type PaviaMeterRemarkRow,
  type PaviaMeterRemarkStatus,
} from '@/lib/pavia-meter-remarks';
import {
  confirmPaviaMeterRemark,
  fetchOpenPlantMeterJobOrders,
  fetchPaviaMeterRemarks,
  resolvePaviaMeterRemark,
} from '@/lib/pavia-meter-remarks-api';
import type { PaviaRemarkModalTarget } from '@/components/pavia-plant/PaviaMeterRemarkModal';

interface UsePaviaMeterRemarksArgs {
  orgId: string;
  userId: string;
  canConfirmRemarks: boolean;
  getClient: () => SupabaseClient;
  onBanner: (msg: string) => void;
}

/**
 * Manages Pavia Plant persistent meter remarks (`pavia_meter_remarks`) state, modal target,
 * and Head/Admin confirm & resolve actions using typed `lib/pavia-meter-remarks-api` helpers.
 */
export function usePaviaMeterRemarks({
  orgId,
  userId,
  canConfirmRemarks,
  getClient,
  onBanner,
}: UsePaviaMeterRemarksArgs) {
  const [remarks, setRemarks] = useState<PaviaMeterRemarkRow[]>([]);
  const [openMeterJos, setOpenMeterJos] = useState<JobOrderRow[]>([]);
  const [modalTarget, setModalTarget] = useState<PaviaRemarkModalTarget | null>(null);
  const [joTarget, setJoTarget] = useState<PaviaMeterRemarkRow | null>(null);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const openRemarksByMeter = useMemo(() => getOpenRemarksByMeter(remarks), [remarks]);
  const openJoByMeter = useMemo(() => buildOpenJoByMeterMap(openMeterJos), [openMeterJos]);

  const reloadOpenMeterJos = useCallback(async () => {
    setOpenMeterJos(await fetchOpenPlantMeterJobOrders(getClient()));
  }, [getClient]);

  useEffect(() => {
    void reloadOpenMeterJos();
  }, [reloadOpenMeterJos]);

  const reloadRemarks = useCallback(async () => {
    const res = await fetchPaviaMeterRemarks(getClient());
    if (!res.error) setRemarks(res.data);
    void reloadOpenMeterJos();
  }, [getClient, reloadOpenMeterJos]);

  const openConfirmFlag = useCallback(
    (flag: PaviaMeterFlag, date: string) => {
      if (!canConfirmRemarks) return;
      setErrorMsg('');
      setModalTarget({
        mode: 'confirm_flag',
        flag,
        date,
        existingOpen: openRemarksByMeter.get(flag.meter) ?? null,
      });
    },
    [canConfirmRemarks, openRemarksByMeter],
  );

  const openInspectRemark = useCallback(
    (remark: PaviaMeterRemarkRow) => {
      if (!canConfirmRemarks) return;
      setErrorMsg('');
      setModalTarget({ mode: 'inspect', remark });
    },
    [canConfirmRemarks],
  );

  const closeModal = useCallback(() => {
    if (saving) return;
    setModalTarget(null);
    setErrorMsg('');
  }, [saving]);

  const openCreateJo = useCallback((remark: PaviaMeterRemarkRow) => {
    if (!canConfirmRemarks) return;
    setModalTarget(null);
    setJoTarget(remark);
  }, [canConfirmRemarks]);

  const closeCreateJo = useCallback(() => setJoTarget(null), []);

  const handleJoCreated = useCallback((jo: JobOrderRow) => {
    setOpenMeterJos((prev) => [jo, ...prev.filter((x) => x.id !== jo.id)]);
    onBanner(`✓ Created ${jo.jo_number} for Pavia Plant meter repair.`);
  }, [onBanner]);

  const handleSave = useCallback(
    async (input: {
      meterKey: string;
      remarkDate: string;
      status: PaviaMeterRemarkStatus;
      note: string;
      existingOpenId?: string | null;
    }) => {
      if (!canConfirmRemarks) return;
      setSaving(true);
      setErrorMsg('');
      try {
        const res = await confirmPaviaMeterRemark(getClient(), {
          organizationId: orgId,
          meterKey: input.meterKey,
          remarkDate: input.remarkDate,
          status: input.status,
          note: input.note,
          confirmedBy: userId,
          existingOpenId: input.existingOpenId,
        });
        if (res.error || !res.data) {
          setErrorMsg(res.error || 'Failed to save meter remark.');
          return;
        }
        const saved = res.data;
        setRemarks((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
        setModalTarget(null);
        void reloadRemarks(); // the database may have ended a back-dated remark
        onBanner(
          `✓ Confirmed meter remark: ${PAVIA_METER_REMARK_STATUS_LABELS[saved.status]} (${saved.remark_date}).`,
        );
      } finally {
        setSaving(false);
      }
    },
    [canConfirmRemarks, getClient, orgId, userId, onBanner, reloadRemarks],
  );

  const handleResolve = useCallback(
    async (id: string, resolutionNote: string) => {
      if (!canConfirmRemarks) return;
      setSaving(true);
      setErrorMsg('');
      try {
        const res = await resolvePaviaMeterRemark(getClient(), { id, resolutionNote });
        if (res.error || !res.data) {
          setErrorMsg(res.error || 'Failed to resolve meter remark.');
          return;
        }
        const updated = res.data;
        setRemarks((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        setModalTarget(null);
        onBanner('✓ Resolved meter remark.');
      } finally {
        setSaving(false);
      }
    },
    [canConfirmRemarks, getClient, onBanner],
  );

  return {
    remarks,
    setRemarks,
    openRemarksByMeter,
    openJoByMeter,
    modalTarget,
    joTarget,
    saving,
    errorMsg,
    reloadRemarks,
    openConfirmFlag,
    openInspectRemark,
    openCreateJo,
    closeCreateJo,
    handleJoCreated,
    closeModal,
    handleSave,
    handleResolve,
  };
}
