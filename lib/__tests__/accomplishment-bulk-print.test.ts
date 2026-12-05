import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AccomplishmentReportRow } from '../accomplishment-form.ts';
import {
  buildBulkAccomplishmentFilename,
  getBulkPrintPresetRange,
  sortCheckedAccomplishmentReports,
} from '../accomplishment-bulk-print.ts';

function makeReport(overrides: Partial<AccomplishmentReportRow>): AccomplishmentReportRow {
  return {
    id: 'rep-1',
    organization_id: 'org-1',
    report_date: '2026-12-05',
    shift_type_id: null,
    operator_id: 'op-1',
    submitted_by: 'u-1',
    assigned_head_id: 'h-1',
    prepared_by_name: 'Juan Dela Cruz',
    prepared_by_title: 'Plant Operator',
    checked_by_name: 'Kevin Vilbar',
    checked_by_title: 'Operations Head',
    status: 'checked',
    entries: [],
    summary_notes: null,
    head_remarks: null,
    submitted_at: '2026-12-05T08:00:00Z',
    checked_by: 'h-1',
    checked_at: '2026-12-05T09:00:00Z',
    is_sample: false,
    sample_expires_at: null,
    created_at: '2026-12-05T08:00:00Z',
    updated_at: '2026-12-05T09:00:00Z',
    ...overrides,
  };
}

describe('getBulkPrintPresetRange', () => {
  it('computes today, half-month, and full-month ranges including Feb leap/non-leap months', () => {
    assert.deepEqual(getBulkPrintPresetRange('2026-12-06', 'today'), {
      from: '2026-12-06',
      to: '2026-12-06',
    });
    assert.deepEqual(getBulkPrintPresetRange('2026-12-06', 'first_half'), {
      from: '2026-12-01',
      to: '2026-12-15',
    });
    assert.deepEqual(getBulkPrintPresetRange('2026-12-06', 'second_half'), {
      from: '2026-12-16',
      to: '2026-12-31',
    });
    assert.deepEqual(getBulkPrintPresetRange('2024-02-10', 'full_month'), {
      from: '2024-02-01',
      to: '2024-02-29',
    });
    assert.deepEqual(getBulkPrintPresetRange('2026-02-10', 'second_half'), {
      from: '2026-02-16',
      to: '2026-02-28',
    });
  });
});

describe('sortCheckedAccomplishmentReports', () => {
  it('excludes non-checked and sample reports and sorts by date or employee name', () => {
    const rows = [
      makeReport({ id: 'r-draft', status: 'draft', report_date: '2026-12-01', prepared_by_name: 'Ana' }),
      makeReport({ id: 'r-sub', status: 'submitted', report_date: '2026-12-01', prepared_by_name: 'Ana' }),
      makeReport({ id: 'r-ret', status: 'returned', report_date: '2026-12-01', prepared_by_name: 'Ana' }),
      makeReport({ id: 'r-sample', status: 'checked', is_sample: true, report_date: '2026-12-01', prepared_by_name: 'Ana' }),
      makeReport({ id: 'r-2', report_date: '2026-12-05', prepared_by_name: 'Carlos Reyes' }),
      makeReport({ id: 'r-1', report_date: '2026-12-05', prepared_by_name: 'Ana Santos' }),
      makeReport({ id: 'r-3', report_date: '2026-12-02', prepared_by_name: 'Carlos Reyes' }),
    ];

    const byDate = sortCheckedAccomplishmentReports(rows, 'date_asc');
    assert.deepEqual(
      byDate.map((r) => r.id),
      ['r-3', 'r-1', 'r-2'],
    );

    const byEmployee = sortCheckedAccomplishmentReports(rows, 'employee_asc');
    assert.deepEqual(
      byEmployee.map((r) => r.id),
      ['r-1', 'r-3', 'r-2'],
    );
  });
});

describe('buildBulkAccomplishmentFilename', () => {
  it('generates clean batch PDF filenames', () => {
    assert.equal(
      buildBulkAccomplishmentFilename({
        fromDate: '2026-12-01',
        toDate: '2026-12-15',
        count: 12,
      }),
      'BPEMS-F-002_Checked_Batch_2026-12-01_to_2026-12-15_12_reports',
    );
    assert.equal(
      buildBulkAccomplishmentFilename({
        fromDate: '2026-12-05',
        toDate: '2026-12-05',
        count: 1,
        employeeName: 'Exo John Rogador',
      }),
      'BPEMS-F-002_Checked_Exo_John_Rogador_2026-12-05_1_report',
    );
  });
});
