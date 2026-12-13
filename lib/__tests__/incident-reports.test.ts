import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  INCIDENT_FORM_CODE,
  INCIDENT_SECTIONS,
  buildDefaultIncidentDraft,
  canDeleteIncidentReport,
  canEditIncidentReport,
  canFileIncidentReport,
  canViewAllIncidents,
  composeLocationWithSite,
  filterIncidentReports,
  formatIncidentPrintDate,
  formatIncidentPrintTime,
  getIncidentReviewCapability,
  isMissingIncidentReportsTableError,
  incidentRuleCount,
  normalizeRuledText,
  validateIncidentForSubmit,
  type IncidentReportDraftInput,
  type IncidentReportRow,
} from '../incident-reports.ts';

function makeReport(overrides: Partial<IncidentReportRow> = {}): IncidentReportRow {
  return {
    id: 'inc-1',
    organization_id: 'org-1',
    status: 'draft',
    reported_by: 'user-op-1',
    reporter_operator_id: 'op-1',
    assigned_superior_id: 'user-head-1',
    involved_operator_ids: ['op-1'],
    involved_employees: 'Juan Dela Cruz',
    position: 'Plant Operator',
    division_dept: 'Plant Operations',
    immediate_superior: 'Engr. Head',
    site_or_well: 'Pavia Plant',
    location: 'Pavia Plant, ILOILO',
    incident_date: '2026-12-11',
    incident_time: '08:30',
    incident_details: 'Booster pump 2 tripped during peak morning distribution.',
    incident_causes: 'Voltage dip detected on main feeder panel.',
    immediate_action_plan: 'Switched to standby booster pump and verified discharge pressure.',
    follow_up_recommendation: 'Inspect breaker contacts during next preventive maintenance.',
    prepared_by_name: 'Juan Dela Cruz',
    prepared_signature_data: null,
    submitted_at: null,
    noted_by: null,
    noted_at: null,
    noted_by_name: null,
    noted_signature_data: null,
    return_note: null,
    photo_urls: [],
    photo_storage_paths: [],
    created_at: '2026-12-11T00:30:00Z',
    updated_at: '2026-12-11T00:30:00Z',
    ...overrides,
  };
}

function makeDraft(overrides: Partial<IncidentReportDraftInput> = {}): IncidentReportDraftInput {
  return {
    assigned_superior_id: 'user-head-1',
    involved_operator_ids: ['op-1'],
    involved_employees: 'Juan Dela Cruz',
    position: 'Plant Operator',
    division_dept: 'Plant Operations',
    immediate_superior: 'Engr. Maria Santos',
    site_or_well: 'Pavia Plant',
    location: 'Pavia Plant, ILOILO',
    incident_date: '2026-12-11',
    incident_time: '08:30',
    incident_details: 'Details',
    incident_causes: 'Causes',
    immediate_action_plan: 'Action',
    follow_up_recommendation: '',
    prepared_by_name: 'Juan Dela Cruz',
    photo_urls: [],
    photo_storage_paths: [],
    ...overrides,
  };
}

describe('Incident Reports (BPHRD-F-0043) domain helpers', () => {
  it('preserves verbatim BPHRD-F-0043 form code and 4 narrative section prompts', () => {
    assert.equal(INCIDENT_FORM_CODE, 'BPHRD-F-0043');
    assert.equal(INCIDENT_SECTIONS.length, 4);
    assert.deepEqual(
      INCIDENT_SECTIONS.map((s) => s.label),
      [
        'INCIDENT DETAILS:',
        'INCIDENT CAUSES:',
        'IMMEDIATE ACTION PLAN:',
        'FOLLOW UP RECOMMENDATION:',
      ],
    );
    assert.equal(INCIDENT_SECTIONS[0].minLines, 5);
    assert.equal(INCIDENT_SECTIONS[1].minLines, 4);
    assert.equal(INCIDENT_SECTIONS[2].minLines, 4);
    assert.equal(INCIDENT_SECTIONS[3].minLines, 3);
  });

  it('enforces role-based filing, editing, deletion, and noting permissions', () => {
    assert.equal(canFileIncidentReport('operator'), true);
    assert.equal(canFileIncidentReport('manager'), true);
    assert.equal(canFileIncidentReport('admin'), true);
    assert.equal(canFileIncidentReport('scheduler'), true);
    assert.equal(canFileIncidentReport('viewer'), false);

    assert.equal(canViewAllIncidents('admin'), true);
    assert.equal(canViewAllIncidents('manager'), true);
    assert.equal(canViewAllIncidents('operator'), false);
    assert.equal(canViewAllIncidents('scheduler'), false);

    const ownDraft = makeReport({ status: 'draft', reported_by: 'user-op-1' });
    const ownSubmitted = makeReport({ status: 'submitted', reported_by: 'user-op-1' });
    const ownReturned = makeReport({ status: 'returned', reported_by: 'user-op-1' });
    const noted = makeReport({ status: 'noted', reported_by: 'user-op-1' });
    const headOwnSubmitted = makeReport({ status: 'submitted', reported_by: 'user-head-1' });

    // Edit rules
    assert.equal(canEditIncidentReport(ownDraft, { userId: 'user-op-1', role: 'operator' }), true);
    assert.equal(canEditIncidentReport(ownDraft, { userId: 'user-op-2', role: 'operator' }), false);
    assert.equal(canEditIncidentReport(ownReturned, { userId: 'user-op-1', role: 'operator' }), true);
    assert.equal(canEditIncidentReport(ownSubmitted, { userId: 'user-op-1', role: 'operator' }), false);
    // Noted reports can be re-edited by the reporter, department heads and admins (back to Pending Note)
    assert.equal(canEditIncidentReport(noted, { userId: 'user-admin', role: 'admin' }), true);
    assert.equal(canEditIncidentReport(noted, { userId: 'user-head-9', role: 'manager' }), true);
    assert.equal(canEditIncidentReport({ ...noted, reported_by: 'user-op-1' }, { userId: 'user-op-1', role: 'operator' }), true);
    assert.equal(canEditIncidentReport({ ...noted, reported_by: 'user-op-1' }, { userId: 'user-op-2', role: 'operator' }), false);

    // Delete rules
    assert.equal(canDeleteIncidentReport(ownDraft, { userId: 'user-op-1', role: 'operator' }), true);
    assert.equal(canDeleteIncidentReport(ownSubmitted, { userId: 'user-op-1', role: 'operator' }), false);
    assert.equal(canDeleteIncidentReport(ownSubmitted, { userId: 'user-admin', role: 'admin' }), true);

    // Note rules (managers cannot self-note; admins can)
    assert.equal(getIncidentReviewCapability(ownSubmitted, { userId: 'user-head-1', role: 'manager' }).canNote, true);
    const selfCap = getIncidentReviewCapability(headOwnSubmitted, { userId: 'user-head-1', role: 'manager' });
    assert.equal(selfCap.canNote, false);
    assert.equal(selfCap.selfNoteBlocked, true);
    assert.equal(getIncidentReviewCapability(headOwnSubmitted, { userId: 'user-admin', role: 'admin' }).canNote, true);
    assert.equal(getIncidentReviewCapability(ownSubmitted, { userId: 'user-op-1', role: 'operator' }).canNote, false);
    assert.equal(getIncidentReviewCapability(ownDraft, { userId: 'user-head-1', role: 'manager' }).canNote, false);

    // Flag rules: a head/admin can flag a NOTED report back to its creator, never their own (admins excepted)
    const notedRpt = makeReport({ status: 'noted', reported_by: 'user-op-1' });
    const headNoted = makeReport({ status: 'noted', reported_by: 'user-head-1' });
    assert.equal(getIncidentReviewCapability(notedRpt, { userId: 'user-head-1', role: 'manager' }).canFlag, true);
    assert.equal(getIncidentReviewCapability(notedRpt, { userId: 'user-admin', role: 'admin' }).canFlag, true);
    assert.equal(getIncidentReviewCapability(headNoted, { userId: 'user-head-1', role: 'manager' }).canFlag, false);
    assert.equal(getIncidentReviewCapability(headNoted, { userId: 'user-admin', role: 'admin' }).canFlag, true);
    assert.equal(getIncidentReviewCapability(notedRpt, { userId: 'user-op-1', role: 'operator' }).canFlag, false);
    assert.equal(getIncidentReviewCapability(ownSubmitted, { userId: 'user-head-1', role: 'manager' }).canFlag, false);
    assert.equal(getIncidentReviewCapability(notedRpt, { userId: 'user-head-1', role: 'manager' }).canNote, false);
  });

  it('builds a prefilled default draft from user and operator roster context', () => {
    const draft = buildDefaultIncidentDraft({
      userName: 'Juan Dela Cruz',
      operatorId: 'op-1',
      operators: [
        {
          id: 'op-1',
          full_name: 'Juan Dela Cruz',
          position: 'Plant Operator',
          default_station: 'Plant Operations',
          department_head_id: 'head-1',
        },
      ],
      heads: [{ id: 'head-1', full_name: 'Engr. Maria Santos', role: 'manager' }],
      today: '2026-12-11',
      nowTime: '09:15',
    });

    assert.equal(draft.involved_employees, 'Juan Dela Cruz');
    assert.deepEqual(draft.involved_operator_ids, ['op-1']);
    assert.equal(draft.position, 'Plant Operator');
    assert.equal(draft.division_dept, 'Plant Operations');
    assert.equal(draft.immediate_superior, 'Engr. Maria Santos');
    assert.equal(draft.assigned_superior_id, 'head-1');
    assert.equal(draft.location, 'ILOILO');
    assert.equal(draft.incident_date, '2026-12-11');
    assert.equal(draft.incident_time, '09:15');
    assert.equal(draft.prepared_by_name, 'Juan Dela Cruz');
  });

  it('composes ILOILO location strings cleanly when picking or clearing a site', () => {
    assert.equal(composeLocationWithSite('Pavia Plant'), 'Pavia Plant, ILOILO');
    assert.equal(composeLocationWithSite('BAR Well 1, Iloilo'), 'BAR Well 1, Iloilo');
    assert.equal(composeLocationWithSite(''), 'ILOILO');
    assert.equal(composeLocationWithSite('', 'Custom Office'), 'Custom Office');
  });

  it('validates required fields before submission', () => {
    const valid = validateIncidentForSubmit(makeDraft());
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.errors, {});

    const invalid = validateIncidentForSubmit(
      makeDraft({
        involved_employees: '   ',
        incident_date: '',
        incident_details: '',
        incident_causes: '   ',
        immediate_action_plan: '',
      }),
    );
    assert.equal(invalid.valid, false);
    assert.equal(Object.keys(invalid.errors).length, 5);
  });

  it('formats print dates and 24-hour times cleanly for BPHRD-F-0043', () => {
    assert.equal(formatIncidentPrintDate('2026-12-11'), 'December 11, 2026');
    assert.equal(formatIncidentPrintDate(''), '');
    assert.equal(formatIncidentPrintTime('08:30'), '8:30 AM');
    assert.equal(formatIncidentPrintTime('14:05'), '2:05 PM');
    assert.equal(formatIncidentPrintTime('00:15'), '12:15 AM');
    assert.equal(formatIncidentPrintTime('12:00'), '12:00 PM');
    assert.equal(formatIncidentPrintTime('2:45 PM'), '2:45 PM');
  });

  it('cleans narrative text but keeps line breaks and leaves wrapping to the browser', () => {
    assert.equal(normalizeRuledText(null), '');
    assert.equal(normalizeRuledText('   \r\n  '), '');
    assert.equal(
      normalizeRuledText('  First   line \u00A0here.\r\n\r\n  Second\tparagraph  '),
      'First line here.\n\nSecond paragraph',
    );
    const long = 'word '.repeat(80).trim();
    assert.equal(normalizeRuledText(long), long, 'a long paragraph is not split into short lines');
  });

  it('draws at least the minimum rule lines and enough to cover long text', () => {
    assert.equal(incidentRuleCount('', 5), 5);
    assert.equal(incidentRuleCount('short', 4), 4);
    const paragraphs = Array.from({ length: 12 }, () => 'x'.repeat(120)).join('\n');
    assert.ok(incidentRuleCount(paragraphs, 5) >= 12 * 3, 'covers every wrapped line');
    assert.equal(incidentRuleCount('y'.repeat(100000), 3), 400, 'capped');
  });

  it('filters reports by scope, status, and search query', () => {
    const list = [
      makeReport({ id: 'a', status: 'submitted', reported_by: 'u1', involved_employees: 'Pedro', location: 'Pavia Plant, ILOILO' }),
      makeReport({ id: 'b', status: 'draft', reported_by: 'u2', involved_employees: 'Ana', location: 'BAR Well 1, ILOILO' }),
      makeReport({ id: 'c', status: 'noted', reported_by: 'u1', involved_employees: 'Pedro', incident_details: 'Chlorine leak' }),
    ];

    assert.deepEqual(
      filterIncidentReports(list, { scope: 'mine', userId: 'u2', status: 'all', query: '' }).map((r) => r.id),
      ['b'],
    );
    assert.deepEqual(
      filterIncidentReports(list, { scope: 'inbox', userId: 'head', status: 'pending', query: '' }).map((r) => r.id),
      ['a'],
    );
    assert.deepEqual(
      filterIncidentReports(list, { scope: 'inbox', userId: 'head', status: 'all', query: 'chlorine' }).map((r) => r.id),
      ['c'],
    );
  });

  it('detects missing incident_reports table errors gracefully', () => {
    assert.equal(isMissingIncidentReportsTableError({ code: '42P01', message: 'relation "incident_reports" does not exist' }), true);
    assert.equal(isMissingIncidentReportsTableError({ code: 'PGRST205', message: 'Could not find the table incident_reports' }), true);
    assert.equal(isMissingIncidentReportsTableError({ code: '42501', message: 'permission denied' }), false);
  });
});

describe('incident report print page setup', () => {
  const css = readFileSync(new URL('../../app/styles/incident-reports.css', import.meta.url), 'utf8');

  it('uses minimal page margins and leaves the paper size to the print dialog', () => {
    const rule = /@media print\s*\{\s*(?:\/\*[\s\S]*?\*\/\s*)?@page\s*\{([^}]*)\}/.exec(css);
    assert.ok(rule, 'the print stylesheet declares an @page rule');
    const body = rule[1];
    assert.match(body, /size:\s*portrait\s*;/, 'orientation only, so A4/Letter/Legal all work');
    const margins = /margin:\s*(\d+(?:\.\d+)?)mm\s+(\d+(?:\.\d+)?)mm/.exec(body);
    assert.ok(margins, 'margin is given as "<top/bottom>mm <sides>mm"');
    assert.ok(Number(margins[1]) <= 8 && Number(margins[2]) <= 10, 'margins stay minimal');
  });

  it('keeps signature blocks and section headings from splitting across pages', () => {
    assert.match(css, /\.bphrd-signatures,\s*\.bphrd-sign-block\s*\{\s*break-inside:\s*avoid;/);
    assert.match(css, /\.bphrd-section-heading,\s*\.bphrd-form-code\s*\{\s*break-after:\s*avoid;/);
  });
});

