'use client';
import { currentMeterType } from '@/lib/meter-registry';

import { useEffect, useState } from 'react';
import {
  ACTIVITY_BY_ID,
  ACTIVITY_CATEGORIES,
  ACTIVITY_CATEGORY_LABELS,
  ACTIVITY_TYPES,
  type ActivityCategory,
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
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [sigModalOpen, setSigModalOpen] = useState(false);

  useEffect(() => {
    if (!p.open) {
      setConfirmDiscardOpen(false);
      setSigModalOpen(false);
    }
  }, [p.open]);

  if (!p.open) return null;

  const selArea = f.stationAreas.find((a) => a.id === f.areaCodeId);
  const subSites = selArea?.sub_sites ?? [];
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
        onSubmit={f.handleSubmit}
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
            Date: <b>{p.date}</b> (Manila) · Auto-linked to Roster Shift &amp; Area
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
              <button type="submit" className="btn btn-primary" disabled={f.submitting || f.uploadingPhoto}>
                {f.submitting
                  ? 'Saving Activity…'
                  : p.editingActivity
                    ? 'Save Changes'
                    : p.linkedPmTask
                      ? 'Log Activity & Complete PM'
                      : p.linkedJobOrder
                        ? (f.keepJobOrderOpen ? 'Log Attempt (Keep JO Open)' : 'Log Activity & Submit JO')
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

        <div className="grid-auto-md u-align-items-start">
          <FormField
            label="Activity Type *"
            hint={
              p.linkedPmTask ? (
                <span className="u-color-var-accent-font-weight-600">
                  Auto-matched from PM: &ldquo;{p.linkedPmTask.title}&rdquo;
                </span>
              ) : undefined
            }
          >
            <select
              className="input"
              value={f.activityType}
              onChange={(e) => f.setActivityType(e.target.value)}
              required
            >
              {ACTIVITY_CATEGORIES.map((cat: ActivityCategory) => (
                <optgroup key={cat} label={ACTIVITY_CATEGORY_LABELS[cat]}>
                  {ACTIVITY_TYPES.filter((a) => a.category === cat && (currentMeterType(a.id) === a.id || f.activityType === a.id)).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </FormField>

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
            <div className="row-wrap" style={{ gap: 4, marginTop: -2, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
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

        <div className="grid-auto-sm u-align-items-start">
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

        <ActivityCategoryFields
          activityType={f.activityType}
          fields={f.details}
          setFields={f.setDetails}
          meterCalc={f.meterCalc}
          sigCanvasRef={f.sigCanvasRef}
          sigDrawingRef={f.sigDrawingRef}
          setHasSignature={f.setHasSignature}
          activityDate={p.date}
          editingId={p.editingActivity?.id} gensetId={f.effectiveGensetId}
          meterLocation={f.locationCatalog.find(x => x.name === f.siteOrWell)?.id}
          leadOpName={f.leadOpName}
          performedBySummary={f.performedBySummary}
          siteOrWell={f.siteOrWell}
          pressureMinimum={p.editingActivity?.activity_type === 'pressure_monitoring' &&
            p.editingActivity.site_or_well === f.siteOrWell && typeof p.editingActivity.details.minimumPsi === 'number'
            ? p.editingActivity.details.minimumPsi : f.locationCatalog.find(x => x.name === f.siteOrWell)?.pressure_min_psi}
          savedSiteNames={f.locationCatalog.map((l) => l.name)}
        />

        {f.activityType !== 'well_pull_out' && f.activityType !== 'tank_cleaning' && (
          <>
            <div className="form-grid-sm">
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
              <FormField label={f.activityType === 'backwash' ? 'Completion Time *' : 'Completion Time'}>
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
                className="input"
                rows={2}
                value={f.notes}
                onChange={(e) => f.setNotes(e.target.value)}
                placeholder="Work performed, pressure/reading summary, follow-ups needed…"
                style={{ minHeight: 58 }}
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

        <div
          className="row-between-wrap"
          style={{
            padding: '7px 10px',
            borderRadius: 6,
            background: 'var(--surface-muted)',
            border: '1px solid var(--border-light)',
            gap: 8,
          }}
        >
          <div className="row-wrap u-align-items-center-gap-8px">
            <span className="u-font-size-12px-font-weight-700">Prepared Signature (Profile):</span>
            {f.preparedSig ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={f.preparedSig}
                alt="Prepared signature"
                style={{
                  height: 26,
                  maxWidth: 130,
                  objectFit: 'contain',
                  background: '#ffffff',
                  borderRadius: 4,
                  border: '1px solid var(--border-light)',
                  padding: '1px 4px',
                }}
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
              <span>Keep {p.linkedJobOrder.jo_number} open as In Progress (work ongoing / unresolved)</span>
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
            className="alert alert-warn row-between text-xs font-bold"
            style={{ cursor: p.sampleOnly ? 'default' : 'pointer' }}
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
