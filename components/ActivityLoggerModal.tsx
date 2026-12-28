'use client';
import { REPAIR_TYPES } from '@/lib/ongoing-work';
import TimeCorrection, { canCorrectActivityTime } from './activities/TimeCorrection';
import ActivityTypeField from './activities/ActivityTypeField';
import { usePmSelection } from './activity-logger/usePmSelection';
import { currentMeterType } from '@/lib/meter-registry';

import { useEffect, useState } from 'react';
import {
  ACTIVITY_BY_ID,
  type LinkedJobOrder,
  type LinkedPmTask,
} from '@/lib/activity-types';
import { calcDurationMinutes } from '@/lib/activity-logger-details';
import { fmtTimeManila } from '@/lib/date';
import ActivityCategoryFields from '@/components/ActivityCategoryFields';
import ActivityMediaCapture from '@/components/ActivityMediaCapture';
import CrewAttributionSection from '@/components/activity-logger/CrewAttributionSection';
import ConfirmDialog from '@/components/ConfirmDialog';
import PmLocationCombobox from '@/components/PmLocationCombobox';
import SignaturePadModal from '@/components/SignaturePadModal';
import { formatGensetTag } from '@/lib/gensets';
import { STATION_QUICK_ACTIVITIES, getActivityLocationScopeLabel } from '@/lib/site-topology';
import { AlertBanner, ChipButton, FormField, Modal } from '@/components/ui';
import {
  MAX_ACTIVITY_PHOTOS,
  useActivityLoggerForm,
  type ActivityLoggerModalProps,
  type LoggerArea,
  type LoggerAssignment,
  type LoggerOperator,
  type LoggerShift,
} from '@/components/useActivityLoggerForm';
import { RawImage } from '@/components/ui/RawImage';

export type { LinkedJobOrder, LinkedPmTask };
export type { LoggerOperator, LoggerArea, LoggerShift, LoggerAssignment, ActivityLoggerModalProps };

const STRUCTURED_MODAL_ACTIVITY_TYPES = new Set([
  'well_pull_out',
  'tank_cleaning',
  'genset_monitoring',
  'leak_repair',
  'flushing',
  'meter_test',
  'genset_fuel_distribution',
  'genset_fuel_refill',
  'chlorine_refill',
  'stock_transfer',
]);

/** Modal dialog for logging or editing field activities, linked PM completions, and Job Order fulfillments. */
export default function ActivityLoggerModal(p: ActivityLoggerModalProps) {
  const f = useActivityLoggerForm(p);
  const pm = usePmSelection(p, f);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [sigModalOpen, setSigModalOpen] = useState(false);

  useEffect(() => {
    if (!p.open) {
      setConfirmDiscardOpen(false);
      setCorrecting(false);
      setSigModalOpen(false);
    }
  }, [p.open]);

  if (!p.open) return null;

  const edit = p.role === 'admin' ? p.editingActivity : null;
  const correctable = edit && canCorrectActivityTime(edit);
  if (correcting && correctable) {
    return <TimeCorrection act={edit} onDismiss={() => setCorrecting(false)} onCorrected={(date) => {
      setCorrecting(false);
      p.onClose();
      p.onTimeCorrected?.(date);
    }} />;
  }
  const standaloneRepair = REPAIR_TYPES.has(f.activityType) && !p.linkedJobOrder && !p.linkedPmTask &&
    !p.editingActivity?.job_order_id && !p.editingActivity?.pm_task_id && !f.isSample && !p.sampleOnly;
  const ongoing = standaloneRepair && f.details.ongoingRepairType === f.activityType;
  const outage = f.activityType === 'facility_outage';
  const correction = correctable && (
    <button type="button" className={outage ? 'input row-between-wrap' : 'btn btn-sm'}
      disabled={f.isDirty || f.submitting || f.uploadingPhoto} onClick={() => setCorrecting(true)}>
      {outage ? <>{edit.activity_date}<span className="font-bold">Change date</span></> : 'Correct date/time'}
    </button>
  );
  const selArea = f.stationAreas.find((a) => a.id === f.areaCodeId);
  const subSites = selArea?.sub_sites ?? [];
  const logDate = p.editingActivity?.activity_date || (f.activityType === 'facility_outage' && f.details.outageDate) || p.date;
  const modalSize = STRUCTURED_MODAL_ACTIVITY_TYPES.has(f.activityType) ? 'lg' : 'md';

  function handleAttemptClose() {
    if (f.submitting) return;
    if (f.isDirty) {
      setConfirmDiscardOpen(true);
    } else {
      p.onClose();
    }
  }

  return (
    <>
      <Modal
        open={p.open}
        onClose={handleAttemptClose}
        asForm
        onSubmit={e => f.handleSubmit(e, pm.task)}
        size={modalSize}
        busy={f.submitting}
        titleId="activity-logger-title"
        title={
          p.editingActivity
            ? 'Edit Field Activity'
            : p.linkedPmTask
              ? `Log & Complete PM: ${p.linkedPmTask.title}`
              : p.linkedJobOrder
                ? `Fulfill Job Order: ${p.linkedJobOrder.jo_number}`
                : 'Log Daily Field Activity'
        }
        subtitle={
          <>
            Date: <b>{logDate}</b> (Manila) · {logDate === p.date
              ? 'Auto-linked to Roster Shift & Area'
              : 'Check shift and area for the event date'}
            {!outage && correction}
            {correctable && f.isDirty && <span> Save or discard your edits before correcting the date.</span>}
          </>
        }
        footer={
          <div className="stack-sm w-full">
            {f.errMsg && (
              <p role="alert" className="text-danger-sm font-bold u-margin-0">
                {f.errMsg}
              </p>
            )}
            <div className="row-end">
              <button type="button" className="btn" onClick={handleAttemptClose} disabled={f.submitting}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={f.submitting || f.uploadingPhoto || pm.blocked}>
                {f.submitting
                  ? 'Saving Activity…'
                  : p.editingActivity
                    ? 'Save Changes'
                    : p.linkedPmTask
                      ? 'Log Activity & Complete PM'
                      : p.linkedJobOrder
                        ? (f.keepJobOrderOpen ? 'Log visit · Keep open' : 'Log Activity & Submit JO')
                        : 'Submit Activity Log'}
              </button>
            </div>
          </div>
        }
      >
        {p.editingActivity && p.editingActivity.status === 'flagged' && (
          <AlertBanner tone="danger">
            <div className="stack-xs">
              <div>
                <b>
                  {p.editingReviewerName
                    ? `Flagged by ${p.editingReviewerName}`
                    : 'Flagged by Head / Supervisor'}
                  {p.editingActivity.review_note ? ':' : ''}
                </b>
                {p.editingActivity.review_note ? ` ${p.editingActivity.review_note}` : ''}
              </div>
              <span className="text-secondary-xs">
                Update the log below and save changes to resubmit it for verification.
              </span>
            </div>
          </AlertBanner>
        )}

        {p.editingActivity && p.editingActivity.status !== 'flagged' && p.editingActivity.review_note && (
          <AlertBanner tone="warn">
            <b>Prior Supervisor Note:</b> {p.editingActivity.review_note}
          </AlertBanner>
        )}

        {f.draftRestoredAt && (
          <AlertBanner
            tone="info"
            action={
              <button type="button" className="btn btn-sm" onClick={() => void f.startFreshDraft()}>
                Start Fresh
              </button>
            }
          >
            Restored unsaved draft from {fmtTimeManila(f.draftRestoredAt)}.
          </AlertBanner>
        )}

        <div className="field-row field-row-pair">
          <ActivityTypeField
            label="Activity Type *"
            hint={
              p.linkedPmTask ? (
                <span className="u-color-var-accent-font-weight-600">
                  Auto-matched from PM: &ldquo;{p.linkedPmTask.title}&rdquo;
                </span>
              ) : undefined
            }
            required
            value={f.activityType}
            onChange={f.setActivityType}
          />

          <FormField label="Station / Area (from Setup)">
            <select
              className="input"
              value={f.areaCodeId}
              onChange={(e) => {
                f.setAreaTouched(true);
                f.setAreaCodeId(e.target.value);
              }}
            >
              <option value="">— Select Area / Station —</option>
              {f.stationAreas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code}
                  {a.name ? ` · ${a.name}` : ''}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        {(() => {
          const stCode =
            f.stationAreas.find((a) => a.id === f.areaCodeId)?.code?.toUpperCase() ?? 'DEFAULT';
          const quickIds = STATION_QUICK_ACTIVITIES[stCode] ?? STATION_QUICK_ACTIVITIES.DEFAULT;
          return (
            <div className="row-wrap activity-shortcuts">
              <span className="activity-shortcuts-label">
                {stCode === 'DEFAULT' ? 'Quick:' : `${stCode}:`}
              </span>
              {[...new Set(quickIds.map(currentMeterType))].map((actId) => {
                const def = ACTIVITY_BY_ID[actId];
                if (!def) return null;
                const active = f.activityType === actId;
                return (
                  <ChipButton
                    key={actId}
                    size="xs"
                    tone="accent"
                    active={active}
                    onClick={() => f.setActivityType(actId)}
                  >
                    {def.shortLabel}
                  </ChipButton>
                );
              })}
            </div>
          );
        })()}

        <div className="field-row field-row-pair">
          {f.activityType === 'pressure_monitoring' ? (
            <FormField label="Pressure monitoring point *" hint="Points are managed in Pressure Monitor.">
              <select className="input" aria-label="Pressure monitoring point" required value={f.siteOrWell}
                onChange={e => {
                  const point = f.locationCatalog.find(x => x.name === e.target.value);
                  f.setSiteOrWell(e.target.value);
                  f.setDetails(prev => ({ ...prev, pressurePsi: '' }));
                  const area = f.stationAreas.find(a => a.code === point?.area_code);
                  if (area) { f.setAreaCodeId(area.id); f.setAreaTouched(true); }
                }}>
                <option value="">{f.locationCatalog.length ? 'Select one point' : 'No active points available'}</option>
                {f.locationCatalog.filter(x => x.pressure_min_psi != null && x.is_active !== false).map(x =>
                  <option key={x.id} value={x.name}>{x.area_code} / {x.name}</option>)}
              </select>
            </FormField>
          ) : f.isPaviaOnlyActivity ? (
            <FormField
              label="Site / Well / Location *"
              hint={f.activityType === 'plant_meter_repair' ? 'Locked to Pavia Plant (Plant Meter Repair is Pavia Plant only)' : 'Locked to Pavia Plant (PAC & Polymer Dosing is Pavia Plant only)'}
            >
              <input
                className="input input-readonly"
                aria-label="Site / Well / Location"
                value={f.paviaPlantSiteName}
                readOnly
              />
            </FormField>
          ) : (
            <PmLocationCombobox
              value={f.siteOrWell}
              catalog={f.locationCatalog}
              activityType={f.activityType}
              scopeLabel={getActivityLocationScopeLabel(f.activityType)}
              canManage={f.canManagePmLocations}
              orgId={p.orgId}
              legacyAllowed={f.legacyAllowedSites}
              maxSortOrder={f.maxPmLocationSortOrder}
              quickSites={f.accountQuickSites ?? subSites}
              onChange={f.setSiteOrWell}
              onLocationAdded={f.handlePmLocationAdded}
            />
          )}
          <FormField label="Block &amp; Lot / Location Detail">
            <input
              className="input"
              placeholder="e.g. Block 004 Lot 012"
              value={f.blockLot}
              onChange={(e) => f.setBlockLot(e.target.value)}
            />
          </FormField>
        </div>

        {f.isGensetEvent && f.gensetChoices.length > 0 && (
          <FormField
            label="Genset Unit"
            hint={
              f.gensetSiteMatches.length === 1
                ? `Auto-matched from active site assignment (${formatGensetTag(f.gensetSiteMatches[0])})`
                : f.gensetSiteMatches.length > 1
                  ? 'Multiple active gensets share this facility — pick the unit serviced'
                  : 'Optional: pick the specific genset if moved or in standby'
            }
          >
            <select
              className="input"
              aria-label="Genset Unit"
              value={f.effectiveGensetId}
              onChange={(e) => f.setSelectedGensetId(e.target.value)}
            >
              <option value="">— Auto-resolve from site &amp; time —</option>
              {f.gensetChoices.map((g) => (
                <option key={g.id} value={g.id}>
                  {formatGensetTag(g)}
                  {g.current_location ? ` · ${g.current_location}` : ''}
                </option>
              ))}
            </select>
          </FormField>
        )}

        <CrewAttributionSection
          operators={p.operators}
          shifts={p.shifts}
          currentOperatorId={p.operatorId}
          linkedPmTask={p.linkedPmTask}
          isEditing={Boolean(p.editingActivity)}
          leadOpId={f.leadOpId}
          setLeadOpId={f.setLeadOpId}
          shiftTypeId={f.shiftTypeId}
          setShiftTypeId={f.setShiftTypeId}
          crewOpIds={f.crewOpIds}
          setCrewOpIds={f.setCrewOpIds}
          toggleCrew={f.toggleCrew}
          sameShiftOps={f.sameShiftOps}
          otherOps={f.otherOps}
          showAllOps={f.showAllOps}
          setShowAllOps={f.setShowAllOps}
        />

        {pm.field}
        {pm.confirmation}
        <ActivityCategoryFields
          activityType={f.activityType}
          fields={f.details}
          setFields={f.setDetails}
          meterCalc={f.meterCalc}
          sigCanvasRef={f.sigCanvasRef}
          sigDrawingRef={f.sigDrawingRef}
          setHasSignature={f.setHasSignature}
          activityDate={p.date}
          dateCorrection={correction} editingId={p.editingActivity?.id} gensetId={f.effectiveGensetId}
          meterLocation={f.locationCatalog.find(x => x.name === f.siteOrWell)?.id}
          leadOpName={f.leadOpName}
          performedBySummary={f.performedBySummary}
          siteOrWell={f.siteOrWell}
          pressureMinimum={p.editingActivity?.activity_type === 'pressure_monitoring' &&
            p.editingActivity.site_or_well === f.siteOrWell && typeof p.editingActivity.details.minimumPsi === 'number'
            ? p.editingActivity.details.minimumPsi : f.locationCatalog.find(x => x.name === f.siteOrWell)?.pressure_min_psi}
          savedSiteNames={f.locationCatalog.map((l) => l.name)}
        />

        {standaloneRepair && <label className="alert alert-info stack-xs">
          <span className="row-sm font-bold">
            <input type="checkbox" checked={ongoing} onChange={e => {
              const checked = e.target.checked;
              f.setDetails(d => ({ ...d, ongoingRepairType: checked ? f.activityType : undefined }));
            }} />
            Work ongoing · Needs follow-up
          </span>
          {ongoing && <span className="text-secondary-xs">Log this visit now. A supervisor can issue a follow-up from the log.</span>}
        </label>}
        {f.activityType !== 'well_pull_out' && f.activityType !== 'tank_cleaning' && f.activityType !== 'facility_outage' && (
          <>
            <div className="field-row">
              <FormField label={f.activityType === 'backwash' ? 'Start Time *' : 'Start Time (optional)'}>
                <input
                  className="input"
                  type="time"
                  required={f.activityType === 'backwash'}
                  value={f.startedHHMM}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    f.setStartedHHMM(nextStart);
                    if (f.activityType === 'backwash') {
                      const mins = calcDurationMinutes(nextStart, f.completedHHMM);
                      f.setDetails((prev) => ({ ...prev, backwashDurationMin: mins }));
                    }
                  }}
                />
              </FormField>
              <FormField label={f.activityType === 'backwash' ? 'Completion Time *' : ongoing || (p.linkedJobOrder && f.keepJobOrderOpen) ? 'Visit end time (optional)' : 'Completion Time'}>
                <input
                  className="input"
                  type="time"
                  required={f.activityType === 'backwash'}
                  value={f.completedHHMM}
                  onChange={(e) => {
                    const nextEnd = e.target.value;
                    f.setCompletedHHMM(nextEnd);
                    if (f.activityType === 'backwash') {
                      const mins = calcDurationMinutes(f.startedHHMM, nextEnd);
                      f.setDetails((prev) => ({ ...prev, backwashDurationMin: mins }));
                    }
                  }}
                />
              </FormField>
            </div>

            <FormField label="Field Notes / Observations">
              <textarea
                className="input activity-notes"
                rows={2}
                value={f.notes}
                onChange={(e) => f.setNotes(e.target.value)}
                placeholder="Work performed, pressure/reading summary, follow-ups needed…"
              />
            </FormField>
          </>
        )}

        <ActivityMediaCapture
          gpsLat={f.gpsLat}
          gpsLng={f.gpsLng}
          gpsAccuracyM={f.gpsAccuracyM}
          gpsSource={f.gpsSource}
          onGpsChange={f.handleGpsChange}
          uploadingPhoto={f.uploadingPhoto}
          onPhotoUpload={f.handlePhotoUpload}
          savedBytesTotal={f.savedBytesTotal}
          photos={f.photos}
          onRemovePhoto={f.handleRemovePhoto}
          maxPhotos={MAX_ACTIVITY_PHOTOS}
          helperNote={
            f.activityType === 'tank_cleaning'
              ? 'Photo 1 = Start (Pre-Cleaning) · Photo 2 = End (Post-Cleaning). Auto-deleted after 30 days.'
              : undefined
          }
        />

        <div className="row-between-wrap activity-signature">
          <div className="row-wrap u-align-items-center-gap-8px">
            <span className="u-font-size-12px-font-weight-700">Prepared Signature (Profile):</span>
            {f.preparedSig ? (
              <RawImage
                src={f.preparedSig}
                alt="Prepared signature"
                className="activity-signature-preview"
              />
            ) : (
              <span className="text-secondary-xs">Not attached (uses printed name)</span>
            )}
          </div>
          <div className="row-wrap u-gap-6px">
            <button type="button" className="btn btn-xs" onClick={() => setSigModalOpen(true)}>
              {f.preparedSig ? 'Change Signature' : '+ Attach Signature'}
            </button>
            {f.preparedSig && (
              <button
                type="button"
                className="btn btn-xs btn-danger-soft"
                onClick={() => f.handlePreparedSigChange(null)}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {!p.editingActivity && p.linkedJobOrder && (
          <label className="alert alert-info stack-xs text-xs">
            <span className="row-sm font-bold">
              <input
                type="checkbox"
                checked={f.keepJobOrderOpen}
                onChange={(e) => f.setKeepJoOpenOverride(e.target.checked)}
              />
              <span>Work ongoing · Keep {p.linkedJobOrder.jo_number} open</span>
            </span>
            {f.activityType === 'equipment_repair' && f.details.equipmentRepair.statusAfterRepair === 'Still Down / Needs Parts' && (
              <span>Auto-checked because Status After Repair is “Still Down / Needs Parts”. Your repair attempt will be saved while keeping this job order open.</span>
            )}
          </label>
        )}

        {p.linkedJobOrder?.deadline && !f.keepJobOrderOpen && f.openAtMs > new Date(p.linkedJobOrder.deadline).getTime() && (
          <label className="alert alert-warn field-label">
            <span>Job Order {p.linkedJobOrder.jo_number} is past its SLA deadline — TAT Justification (optional)</span>
            <input
              className="input"
              value={f.joTatJustification}
              onChange={(e) => f.setJoTatJustification(e.target.value)}
              placeholder="e.g. Awaited customer access / materials…"
            />
          </label>
        )}

        {!p.editingActivity && (p.sampleOnly || p.canLogSample) && (
          <label
            className="alert alert-warn row-between text-xs font-bold activity-sample-toggle"
          >
            <span className="row-sm">
              <input
                type="checkbox"
                checked={Boolean(p.sampleOnly || f.isSample)}
                disabled={Boolean(p.sampleOnly)}
                onChange={(e) => f.setIsSample(e.target.checked)}
              />
              <span>Log as sample (auto-deletes in 24h){p.sampleOnly ? ' · Required for department heads' : ''}</span>
            </span>
          </label>
        )}
      </Modal>

      <SignaturePadModal
        open={sigModalOpen}
        initialSignature={f.preparedSig}
        title="My Digital Signature"
        subtitle="Saved to your private profile and bound automatically by the server when you submit."
        saveToProfile
        allowSaveToProfileToggle={false}
        onClose={() => setSigModalOpen(false)}
        onSaved={(nextSig) => {
          f.handlePreparedSigChange(nextSig);
          setSigModalOpen(false);
        }}
      />

      <ConfirmDialog
        open={confirmDiscardOpen}
        title="Discard unsaved activity log?"
        description="You have unsaved changes in this activity log. Discarding will lose any edits, notes, or photos captured so far."
        confirmLabel="Discard"
        cancelLabel="Keep Editing"
        tone="danger"
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          void f.discardDraft();
          p.onClose();
        }}
        onCancel={() => setConfirmDiscardOpen(false)}
      />
    </>
  );
}
