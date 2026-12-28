'use client';

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { addIsoDays as addDays, fmtTimeManila, formatShortDayDate, manilaNowMinutes } from '@/lib/date';
import ActivitySections from './activities/ActivitySections';
import { isValidCoordinate } from '@/lib/route-footprints';
import { OngoingWork, WorkDetail, useRestoration } from './activities/OngoingWork';
import { ACTIVITY_BY_ID, canDeleteActivity, canEditActivity, type DailyActivityRow, type JobOrderRow } from '@/lib/activity-types';
import { updateJobOrderStatusRow } from '@/lib/browser/field-ops-api';
import { resolveActivityReviewer } from '@/lib/activity-report-parameters';
import { buildDailyAccomplishmentChecks } from '@/lib/accomplishment-compliance';
import ActivityFeedCard from '@/components/ActivityFeedCard';
import { ActivityDetailFooter, ActivityDetailPanel } from '@/components/activities/ActivityDetailPanel';
import FollowUpTaskModal, { buildOpenFollowUpMap, type FollowUpModalSource } from '@/components/activities/FollowUpTaskModal';
import ReopenJobOrderModal from '@/components/activities/ReopenJobOrderModal';
import DetailReviewQueueBar from '@/components/activities/DetailReviewQueueBar';
import DailyAccomplishmentChecks from '@/components/activities/DailyAccomplishmentChecks';
import DutyMatrixSection from '@/components/activities/DutyMatrixSection';
import MonitorAlertBar from '@/components/activities/MonitorAlertBar';
import MonitorSummaryBand from '@/components/activities/MonitorSummaryBand';
import ActivityFeedList from '@/components/activities/ActivityFeedList';
import { MATRIX_PREVIEW_COUNT, useActivitiesMonitorState } from '@/components/activities/useActivitiesMonitorState';
import type { ActivitiesMonitorProps } from '@/components/activities/monitor-types';
import { AlertBanner, DatePickerButton, PageHeader, SlideOver } from '@/components/ui';
import ConfirmDialog from '@/components/ConfirmDialog';
import { buildJobOrderAttemptsMap, summarizeOpenStillDownJobOrders } from '@/lib/job-order-attempts';
import { enqueueOfflineActivity } from '@/lib/offline-queue';

const ActivityLoggerModal = dynamic(() => import('@/components/ActivityLoggerModal'), { ssr: false });
const PrintableActivityReport = dynamic(() => import('@/components/PrintableActivityReport'), { ssr: false });
const ActivitiesRoutesTab = dynamic(() => import('@/components/ActivitiesRoutesTab'), { ssr: false });
const JobOrdersTab = dynamic(() => import('@/components/JobOrdersTab'), { ssr: false });
const ShiftHandoversTab = dynamic(() => import('@/components/ShiftHandoversTab'), { ssr: false });

export default function ActivitiesMonitor(p: ActivitiesMonitorProps) {
  const s = useActivitiesMonitorState(p);
  const router = useRouter();
  const [followUpSource, setFollowUpSource] = useState<FollowUpModalSource | null>(null);
  const [editingJo, setEditingJo] = useState<JobOrderRow | null>(null);
  const [reopeningJo, setReopeningJo] = useState<JobOrderRow | null>(null);
  const restoration = useRestoration();
  const restore = p.canLogActivity && p.date === p.today ? (facility: import('@/lib/facility-outage').FacilityStatus) => {
    restoration.start(facility);
    s.setEditingActivity(null);
    s.openNewLogger();
  } : undefined;
  const canCreateFollowUp = p.canDispatchJobOrders;
  const openFollowUpByActId = useMemo(() => buildOpenFollowUpMap(s.jobOrders), [s.jobOrders]);
  const selectedFollowUps = useMemo(
    () => (s.selectedActivity ? s.jobOrders.filter((jo) => jo.source_activity_id === s.selectedActivity!.id) : []),
    [s.jobOrders, s.selectedActivity],
  );
  const attemptsByJoId = useMemo(() => buildJobOrderAttemptsMap(s.activities), [s.activities]);
  const stillDownJobOrders = useMemo(() => summarizeOpenStillDownJobOrders(s.jobOrders, s.activities), [s.jobOrders, s.activities]);
  const handleFulfillJo = (jo: JobOrderRow) => { s.setSelectedActivityId(null); s.setLinkedJoForLog(jo); s.setLoggerLeadOpId(jo.assigned_operator_ids?.[0] ?? p.operatorId); s.setLoggerOpen(true); };
  const handleFollowUpStatus = async (jo: JobOrderRow, nextStatus: 'cancelled' | 'completed' | 'in_progress', verb: string) => {
    const patch = nextStatus === 'completed' ? { status: nextStatus, completed_at: jo.completed_at ?? new Date().toISOString(), verified_signature_data: s.mySignature ?? null } : { status: nextStatus, completed_at: null, verified_signature_data: null };
    const { data: updated, error } = await updateJobOrderStatusRow(jo.id, patch);
    if (error || !updated) { s.handleExternalBannerMsg(`${verb} error: ${error ?? 'Update failed'}`); return; }
    if (updated.source_activity_id) router.refresh();
    s.setJobOrders((prev) => prev.map((x) => (x.id === updated.id ? updated : x))); s.handleExternalBannerMsg(`✓ ${verb} ${updated.jo_number}.`);
  };
  const nonWorkingAreaIds = useMemo(
    () =>
      new Set(
        p.areas
          .filter((a) => a.category === 'leave' || a.category === 'rest' || a.category === 'holiday')
          .map((a) => a.id),
      ),
    [p.areas],
  );
  const dailyChecks = useMemo(
    () =>
      p.canVerifyActivity
        ? buildDailyAccomplishmentChecks({
            date: p.date,
            nowManilaDate: p.today,
            nowManilaMinutes: p.nowManilaMinutes ?? manilaNowMinutes(),
            operators: p.operators,
            userLinks: p.userLinks ?? [],
            shifts: p.shifts,
            assignments: p.complianceAssignments?.length ? p.complianceAssignments : s.dateAssignments,
            activities: p.adjacentComplianceActivities?.length
              ? [...s.activities, ...p.adjacentComplianceActivities]
              : s.activities,
            reports: p.dailyReports ?? [],
            nonWorkingAreaIds,
          })
        : null,
    [
      p.canVerifyActivity, p.date, p.today, p.nowManilaMinutes, p.operators, p.userLinks,
      p.shifts, p.complianceAssignments, p.adjacentComplianceActivities, p.dailyReports,
      s.dateAssignments, s.activities, nonWorkingAreaIds,
    ],
  );

  const renderFeedCard = (act: DailyActivityRow) => (
    <ActivityFeedCard
      key={act.id}
      act={act}
      area={act.area_code_id ? s.areaBy.get(act.area_code_id) : undefined}
      leadName={act.lead_operator_id ? s.opBy.get(act.lead_operator_id)?.full_name : undefined}
      crewNames={(act.crew_operator_ids ?? []).map((id) => s.opBy.get(id)?.full_name).filter(Boolean) as string[]}
      reviewer={resolveActivityReviewer(act, s.profileById)}
      canVerifyActivity={p.canVerifyActivity}
      currentUserId={p.userId} isAdmin={p.isAdmin} currentOperatorId={p.operatorId}
      canEdit={canEditActivity(act, p.userId, p.isAdmin, p.operatorId)}
      canDelete={canDeleteActivity(act, p.userId, p.isAdmin)}
      isFlagging={s.flaggingId === act.id}
      flagReason={s.flagReason}
      onFlagReasonChange={s.setFlagReason}
      onToggleFlag={() => { s.setFlaggingId(s.flaggingId === act.id ? null : act.id); s.setFlagReason(''); }}
      onVerify={() => void s.updateActivityVerification(act, 'verified')}
      onConfirmFlag={() => void s.updateActivityVerification(act, 'flagged', s.flagReason)}
      onTogglePhotoHold={() => void s.togglePhotoHold(act)}
      onPrint={(mode) => s.setPrintState({ mode, activity: act })}
      onEdit={() => s.openEditLogger(act)}
      onDelete={() => s.setPendingDeleteAct(act)}
    />
  );

  return (
    <div className="stack-md activities-monitor-shell x-2e3d76">
      <div className="stack-xs mobile-toolbar-compact activities-monitor-header">
        <PageHeader
          className="mb-0"
          title={p.canVerifyActivity ? 'Operations Monitor' : 'My Activities'}
          subtitle={
            p.canVerifyActivity
              ? 'Live duty feed, routes, job orders & shift handovers'
              : 'Your field logs, routes, job orders & shift handovers'
          }
          actions={
            <div className="activities-header-controls">
              <div className="row-xs x-8898ac">
                <button type="button" className="btn btn-sm" onClick={() => s.navigateDate(addDays(p.date, -1))} aria-label="Previous day">‹</button>
                <DatePickerButton value={p.date} today={p.today} onChange={s.navigateDate} ariaLabel="Monitoring date" />
                <button type="button" className="btn btn-sm" onClick={() => s.navigateDate(addDays(p.date, 1))} aria-label="Next day">›</button>
                {p.date !== p.today && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => s.navigateDate(p.today)}>Today</button>
                )}
              </div>
              {(p.canLogActivity || p.canLogSampleActivity) && (
                <button type="button" className="btn btn-primary btn-sm font-bold activities-log-btn" onClick={() => s.openNewLogger()}>
                  {p.canLogActivity ? (
                    <>+ Log<span className="desktop-only"> Activity</span></>
                  ) : (
                    <>+ Log<span className="desktop-only"> Sample</span></>
                  )}
                </button>
              )}
            </div>
          }
        />
      </div>

      <MonitorAlertBar
        isAdmin={p.isAdmin}
        showSetupHealth={p.isAdmin && s.tab === 'monitor'}
        schemaWarning={p.schemaWarning}
        loadWarning={p.loadWarning}
        showPaviaDue={!s.paviaTodayDone && !s.paviaReminderDismissed && (p.canLogActivity || p.canVerifyActivity)}
        canLogPavia={s.canLogPaviaReadings}
        paviaLogHref="/pavia-plant?log=1"
        today={p.today}
        onDismissPavia={() => s.setPaviaReminderDismissed(true)}
        facilityStatuses={p.facilityStatuses ?? []} onRestore={restore}
        myFlagged={s.myFlagged}
        firstFlaggedReviewer={s.firstFlaggedReviewer}
        onFixFlagged={s.openEditLogger}
        revisedToReview={s.revisedToReview}
        currentDate={p.date}
        onShowFlagged={() => { s.setFilterStatus('flagged'); if (s.myFlagged[0] && s.myFlagged[0].activity_date !== p.date) s.navigateDate(s.myFlagged[0].activity_date); }}
        onShowRevised={() => { s.setFilterStatus('revised'); if (s.revisedToReview[0] && s.revisedToReview[0].activity_date !== p.date) s.navigateDate(s.revisedToReview[0].activity_date); }}
        stillDownJobOrders={stillDownJobOrders} onOpenJobOrders={() => s.handleTabChange('job-orders')}
      />
      {s.banner && <AlertBanner tone={s.banner.tone} onDismiss={() => s.setBanner(null)}>{s.banner.text}</AlertBanner>}

      <MonitorSummaryBand
        canVerifyActivity={p.canVerifyActivity}
        date={p.date}
        onDutyCount={s.onDutyCount}
        idleOnDutyCount={s.idleOnDutyCount}
        dateActivitiesCount={s.dateActivities.length}
        verifiedCount={s.verifiedCount}
        flaggedCount={s.flaggedCount}
        openJoCount={s.openJoCount}
        openHighJos={s.openHighJos}
        paviaTodayDone={s.paviaTodayDone}
        paviaStatusUnknown={s.paviaStatusUnknown}
        trends={p.trends}
      />

      <ActivitySections
        personal={!p.canVerifyActivity}
        value={s.tab}
        onChange={s.handleTabChange}
        counts={{
          monitor: s.dateActivities.length,
          routes: s.dateActivities.filter(a => isValidCoordinate(a.gps_lat, a.gps_lng)).length,
          'job-orders': s.openJoCount,
          handovers: s.handovers.filter(h => !h.is_sample && h.handover_date === p.date).length,
        }}
      />

      {s.tab === 'monitor' && p.date === p.today && <OngoingWork unassigned={p.unassignedWork}
        onOpen={a => a.activity_date === p.date ? s.openActivityDetail(a.id) : router.push(`/activities?d=${a.activity_date}&detail=${a.id}`)}
        orders={s.jobOrders.filter(o => !o.is_sample)} onOrders={() => s.handleTabChange('job-orders')} />}
      {s.tab === 'monitor' && (
        <div className="stack-sm">
          {p.canVerifyActivity && (
            <DutyMatrixSection
              date={p.date}
              dutyMatrix={s.dutyMatrix}
              visibleDutyRows={s.visibleDutyRows}
              idleOnDutyCount={s.idleOnDutyCount}
              matrixPreviewCount={MATRIX_PREVIEW_COUNT}
              matrixExpanded={s.matrixExpanded}
              filterOpId={s.filterOpId}
              isAdmin={p.isAdmin}
              canLogActivity={p.canLogActivity}
              currentOperatorId={p.operatorId}
              onToggleFilterOp={s.setFilterOpId}
              onOpenNewLogger={s.openNewLogger}
              onToggleExpanded={() => s.setMatrixExpanded((prev) => !prev)}
            />
          )}

          {p.canVerifyActivity && dailyChecks && (
            <DailyAccomplishmentChecks
              date={p.date}
              items={dailyChecks.items}
              summary={dailyChecks.summary}
              filterOpId={s.filterOpId}
              onToggleFilterOp={s.setFilterOpId}
            />
          )}

          <ActivityFeedList
            date={p.date}
            role={p.role}
            userId={p.userId}
            operatorId={p.operatorId}
            isAdmin={p.isAdmin}
            canLogActivity={p.canLogActivity}
            canLogSampleActivity={p.canLogSampleActivity}
            canVerifyActivity={p.canVerifyActivity}
            stationAreas={s.stationAreas}
            operators={p.operators}
            areaBy={s.areaBy}
            opBy={s.opBy}
            filterStatus={s.filterStatus}
            onChangeFilterStatus={s.setFilterStatus}
            filterAreaId={s.filterAreaId}
            onChangeFilterArea={s.setFilterAreaId}
            filterType={s.filterType}
            onChangeFilterType={s.setFilterType}
            filterOpId={s.filterOpId}
            onChangeFilterOp={s.setFilterOpId}
            flaggedCount={s.flaggedCount}
            revisedCount={s.revisedCount}
            hasActiveFilters={s.hasActiveFilters}
            onResetFilters={s.resetFilters}
            activityView={s.activityView}
            onChangeActivityView={s.setActivityView}
            filteredActivities={s.filteredActivities}
            verifiableFiltered={s.verifiableFiltered}
            selectedVerifiableRows={s.selectedVerifiableRows}
            selectedIdSet={s.selectedIdSet}
            selectedActivityId={s.selectedActivityId}
            openFollowUpByActId={openFollowUpByActId}
            focusedRowIdx={s.focusedRowIdx}
            bulkVerifying={s.bulkVerifying}
            onSetSelectedIds={s.setSelectedIds}
            onReviewSelected={p.canVerifyActivity && s.selectedVerifiableRows.length > 0 ? s.openSelectedReviewQueue : undefined}
            onBulkVerifySelected={() => void s.bulkVerifySelected()}
            onVerifyActivity={(act) => void s.updateActivityVerification(act, 'verified')}
            onSelectActivity={s.openActivityDetail}
            onFixFlagged={s.openEditLogger}
            getRowTouchHandlers={s.getRowTouchHandlers}
            renderFeedCard={renderFeedCard}
          />
        </div>
      )}

      {s.tab === 'routes' && (
        <ActivitiesRoutesTab
          date={p.date}
          canVerifyActivity={p.canVerifyActivity}
          isAdmin={p.isAdmin}
          orgId={p.orgId}
          canManageRouteBases={p.canManagePmLocations ?? p.isAdmin}
          routeBases={s.routeBases}
          routeBasesTableReady={p.routeBasesTableReady ?? true}
          onRouteBasesChange={s.setRouteBases}
          operatorId={p.operatorId}
          operators={p.operators}
          areas={p.areas}
          activities={s.activities}
        />
      )}

      {s.tab === 'job-orders' && (
        <JobOrdersTab
          orgId={p.orgId} userId={p.userId} canDispatchJobOrders={p.canDispatchJobOrders} canLogActivity={p.canLogActivity} canLogSample={p.canLogSampleActivity} role={p.role} userSignatureData={s.mySignature}
          joFilter={s.joFilter} onChangeJoFilter={s.setJoFilter} joCounts={s.joCounts} filteredJobOrders={s.filteredJobOrders} operators={p.operators} stationAreas={s.stationAreas} opBy={s.opBy} areaBy={s.areaBy}
          onJobOrderCreated={(jo) => s.setJobOrders((prev) => [jo, ...prev])}
          onJobOrderUpdated={(jo) => s.setJobOrders((prev) => prev.map((x) => (x.id === jo.id ? jo : x)))}
          onFulfillJobOrder={(jo) => { s.setLinkedJoForLog(jo); s.setLoggerLeadOpId(jo.assigned_operator_ids?.[0] ?? p.operatorId); s.setLoggerOpen(true); }}
          onEditJobOrder={setEditingJo} onReopenJobOrder={canCreateFollowUp ? setReopeningJo : undefined} attemptsByJoId={attemptsByJoId}
          onPrintJobOrder={(jo) => s.setPrintState({ mode: 'activity', jobOrder: jo })} onBannerMsg={s.handleExternalBannerMsg}
        />
      )}

      {s.tab === 'handovers' && (
        <ShiftHandoversTab
          orgId={p.orgId} userId={p.userId} operatorId={p.operatorId} date={p.date} canLogHandover={s.canLogHandover} canLogRealHandover={p.canLogActivity} canLogSample={p.canLogSampleActivity}
          dateActivities={s.dateActivities} idleOnDutyCount={s.idleOnDutyCount} openHighJos={s.openHighJos} overduePms={s.overduePms}
          handovers={s.handovers} operators={p.operators} stationAreas={s.stationAreas} opBy={s.opBy} areaBy={s.areaBy} stillDownJobOrders={stillDownJobOrders}
          onHandoverCreated={(ho) => s.setHandovers((prev) => [ho, ...prev])} onBannerMsg={s.handleExternalBannerMsg}
        />
      )}

      {(p.canLogActivity || p.canLogSampleActivity) && s.loggerOpen && (
        <ActivityLoggerModal
          initialActivityType={p.openPressure ? 'pressure_monitoring' : undefined} {...restoration.fields}
          onTimeCorrected={(date) => { if (date === p.date) router.refresh(); else s.navigateDate(date); }}
          open={s.loggerOpen} role={p.role} sampleOnly={!p.canLogActivity} canLogSample={Boolean(p.canLogSampleActivity)}
          onClose={() => { restoration.reset(); s.setLoggerOpen(false); s.setLinkedJoForLog(null); s.setEditingActivity(null); }}
          onQueuedOffline={async (
            payload: Record<string, unknown>,
            opts?: { editingId?: string | null; expectedUpdatedAt?: string | null },
          ) => {
            await enqueueOfflineActivity(payload, p.userId, opts);
          }}
          onSaved={(act, opts) => {
            if (!opts?.offline && (act.activity_type === 'facility_outage' || act.details?.workOngoing || s.editingActivity?.details?.workOngoing)) router.refresh();
            if (!opts?.offline) {
              s.setActivities((prev) => (prev.some((x) => x.id === act.id) ? prev.map((x) => (x.id === act.id ? act : x)) : [act, ...prev]));
              s.handleExternalBannerMsg(opts?.linkedWarning ?? (s.editingActivity ? 'Activity updated.' : 'Activity logged.'));
            } else if (opts?.linkedWarning) {
              s.handleExternalBannerMsg(opts.linkedWarning);
            }
            if (s.linkedJoForLog && !act.is_sample && !opts?.offline) {
              const targetJoId = s.linkedJoForLog.id;
              s.setJobOrders((prev) => prev.map((j) => (j.id === targetJoId ? (opts?.keptJobOrderOpen ? { ...j, status: 'in_progress', completed_at: null } : { ...j, status: 'submitted', completed_at: act.completed_at ?? new Date().toISOString(), ...(opts?.tatJustification ? { tat_justification: opts.tatJustification } : {}) }) : j)));
            }
          }}
          orgId={p.orgId} userId={p.userId} operatorId={p.operatorId} userSignatureData={s.mySignature} date={p.date} operators={p.operators} areas={p.areas}
          shifts={p.shifts} assignments={s.dateAssignments} initialLeadOperatorId={s.loggerLeadOpId} linkedJobOrder={s.linkedJoForLog} editingActivity={s.editingActivity}
          editingReviewerName={s.editingActivity ? resolveActivityReviewer(s.editingActivity, s.profileById)?.name ?? null : null}
          pmLocations={s.pmLocations}
          gensets={p.gensets}
          canManagePmLocations={p.canManagePmLocations ?? p.isAdmin}
          onPmLocationAdded={(row) => s.setPmLocations((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]))}
        />
      )}

      {s.printState && (
        <PrintableActivityReport mode={s.printState.mode} orgName={p.orgName} activity={s.printState.activity} jobOrder={s.printState.jobOrder} operators={p.operators} profiles={p.profiles} areas={p.areas} shifts={p.shifts} onClose={() => s.setPrintState(null)} />
      )}

      <SlideOver
        open={Boolean(s.selectedActivity) && !s.loggerOpen && !s.pendingDeleteAct && !s.printState}
        onClose={s.closeActivityDetail}
        title={s.selectedActivity ? (ACTIVITY_BY_ID[s.selectedActivity.activity_type]?.label ?? s.selectedActivity.activity_type) : ''}
        titleId="activity-detail-slideover-title"
        subtitle={
          s.selectedActivity
            ? `${formatShortDayDate(s.selectedActivity.activity_date)} · ${fmtTimeManila(s.selectedActivity.completed_at ?? s.selectedActivity.created_at)}`
            : undefined
        }
        size="md"
        footer={
          s.selectedActivity ? (
            <ActivityDetailFooter
              act={s.selectedActivity}
              canVerifyActivity={p.canVerifyActivity}
              currentUserId={p.userId} isAdmin={p.isAdmin} currentOperatorId={p.operatorId}
              canEdit={canEditActivity(s.selectedActivity, p.userId, p.isAdmin, p.operatorId)}
              canDelete={canDeleteActivity(s.selectedActivity, p.userId, p.isAdmin)}
              isFlagging={s.flaggingId === s.selectedActivity.id}
              onVerify={() => {
                const targetId = s.selectedActivity!.id;
                void s.updateActivityVerification(s.selectedActivity!, 'verified').then((ok) => {
                  if (ok) s.detailQueue.advanceAfterAction(targetId);
                });
              }}
              onToggleFlag={() => {
                s.setFlaggingId(s.flaggingId === s.selectedActivity!.id ? null : s.selectedActivity!.id);
                s.setFlagReason('');
              }}
              onTogglePhotoHold={() => void s.togglePhotoHold(s.selectedActivity!)}
              onPrint={(mode) => s.setPrintState({ mode, activity: s.selectedActivity! })}
              onEdit={() => s.openEditLogger(s.selectedActivity!)}
              onDelete={() => s.setPendingDeleteAct(s.selectedActivity!)}
              canCreateFollowUp={canCreateFollowUp}
              onCreateFollowUp={() => s.selectedActivity && setFollowUpSource({ act: s.selectedActivity, fromFlag: false })}
            />
          ) : undefined
        }
      >
        {s.selectedActivity && (
          <div
            ref={s.detailQueue.wrapRef}
            className="detail-swipe-wrap"
            {...s.detailQueue.swipeHandlers}
          >
            <DetailReviewQueueBar
              queueMode={s.detailQueue.queueMode}
              currentPosition={s.detailQueue.currentPosition}
              queueLength={s.detailQueue.queueLength}
              canPrev={s.detailQueue.canPrev}
              canNext={s.detailQueue.canNext}
              onPrev={s.detailQueue.stepPrev}
              onNext={s.detailQueue.stepNext}
              canVerify={s.detailCanVerify}
              canFlag={s.detailCanFlag}
              isFlagging={s.flaggingId === s.selectedActivity.id}
              swipeState={s.detailQueue.swipeState}
            />
            <WorkDetail unassigned={p.unassignedWork} act={s.selectedActivity} orders={selectedFollowUps} facilities={p.facilityStatuses} restore={restore} />
            <ActivityDetailPanel
              act={s.selectedActivity}
              area={s.selectedActivity.area_code_id ? s.areaBy.get(s.selectedActivity.area_code_id) : undefined}
              leadName={s.selectedActivity.lead_operator_id ? s.opBy.get(s.selectedActivity.lead_operator_id)?.full_name : undefined}
              crewNames={(s.selectedActivity.crew_operator_ids ?? []).map((id) => s.opBy.get(id)?.full_name).filter(Boolean) as string[]}
              reviewer={resolveActivityReviewer(s.selectedActivity, s.profileById)}
              isFlagging={s.flaggingId === s.selectedActivity.id}
              flagReason={s.flagReason}
              onFlagReasonChange={s.setFlagReason}
              onCancelFlag={() => { s.setFlaggingId(null); s.setFlagReason(''); }}
              onConfirmFlag={() => {
                const targetId = s.selectedActivity!.id;
                void s.updateActivityVerification(s.selectedActivity!, 'flagged', s.flagReason).then((ok) => {
                  if (ok) s.detailQueue.advanceAfterAction(targetId);
                });
              }}
              onConfirmFlagAndFollowUp={canCreateFollowUp ? () => {
                const target = s.selectedActivity!;
                const reason = s.flagReason;
                void s.updateActivityVerification(target, 'flagged', reason).then((ok) => {
                  if (ok) setFollowUpSource({ act: { ...target, status: 'flagged', review_note: reason || target.review_note }, initialReason: reason, fromFlag: true });
                });
              } : undefined}
              isAdmin={p.isAdmin} onTimeCorrected={(date) => { if (date === p.date) router.refresh(); else s.navigateDate(date); }}
              followUps={selectedFollowUps} opBy={s.opBy} attemptsByJoId={attemptsByJoId} canLogActivity={p.canLogActivity}
              canManageFollowUp={canCreateFollowUp} onFulfillJobOrder={handleFulfillJo}
              onEditFollowUp={setEditingJo} onCancelFollowUp={(jo) => handleFollowUpStatus(jo, 'cancelled', 'Cancelled')} onReopenFollowUp={canCreateFollowUp ? setReopeningJo : undefined}
              onVerifyFollowUp={p.canVerifyActivity ? (jo) => handleFollowUpStatus(jo, 'completed', 'Verified & closed') : undefined} onReturnFollowUp={p.canVerifyActivity ? (jo) => handleFollowUpStatus(jo, 'in_progress', 'Returned') : undefined}
            />
          </div>
        )}
      </SlideOver>

      {s.verifyUndoToast && (
        <div role="status" aria-live="polite" className="row-md undo-toast undo-toast-surface">
          <span>{s.verifyUndoToast.label}</span>
          <button type="button" className="btn btn-sm font-bold" onClick={() => void s.undoLastVerify()}>
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss undo notification"
            onClick={() => s.setVerifyUndoToast(null)}
            className="x-564b49"
          >
            ✕
          </button>
        </div>
      )}

      <ConfirmDialog
        open={s.pendingDeleteAct !== null} title="Delete activity log?"
        description={`Permanently delete the ${s.pendingDeleteAct?.status ?? ""} log for ${s.pendingDeleteAct?.site_or_well || "this site"} on ${s.pendingDeleteAct?.activity_date}? This cannot be undone.`}
        confirmLabel={s.deletingAct ? 'Deleting…' : 'Delete log'} tone="danger" busy={s.deletingAct}
        onCancel={() => s.setPendingDeleteAct(null)}
        onConfirm={() => { if (s.pendingDeleteAct) void s.handleDeleteActivity(s.pendingDeleteAct); }}
      />

      <FollowUpTaskModal
        open={followUpSource !== null || editingJo !== null} source={followUpSource} editingJobOrder={editingJo}
        orgId={p.orgId} userId={p.userId} userSignatureData={s.mySignature} operators={p.operators} areas={s.stationAreas}
        onClose={() => { setFollowUpSource(null); setEditingJo(null); }} onError={s.handleExternalBannerMsg}
        onCreated={(jo) => { router.refresh(); s.setJobOrders((prev) => [jo, ...prev]); s.handleExternalBannerMsg(`✓ Pending follow-up task created (${jo.jo_number}).`); }}
        onUpdated={(jo) => { s.setJobOrders((prev) => prev.map((x) => (x.id === jo.id ? jo : x))); s.handleExternalBannerMsg(`✓ Updated ${jo.jo_number}.`); }}
      />
      <ReopenJobOrderModal
        jobOrder={reopeningJo} attemptCount={reopeningJo ? (attemptsByJoId.get(reopeningJo.id)?.length ?? 0) : 0}
        reopenedByName={s.profileById.get(p.userId)?.full_name ?? null}
        onClose={() => setReopeningJo(null)} onError={s.handleExternalBannerMsg}
        onReopened={(jo) => { s.setJobOrders((prev) => prev.map((x) => (x.id === jo.id ? jo : x))); s.handleExternalBannerMsg(`✓ Reopened ${jo.jo_number} (${jo.status === 'in_progress' ? 'In Progress' : 'Pending'}).`); }}
      />
    </div>
  );
}
