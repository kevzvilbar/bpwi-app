import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type {
  NwrbMeterReplacementRow,
  NwrbMonthlyReadingRow,
  NwrbPermitteeProfile,
  NwrbSourceRow,
} from '@/lib/nwrb-extraction';

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({ order: () => Promise.resolve({ data: [], error: null }) }),
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          in: () => Promise.resolve({ data: [], error: null }),
          gte: () => ({ lte: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }),
        }),
      }),
    }),
  }),
}));

import NwrbManager from '@/components/nwrb/NwrbManager';

const PERMITTEE: NwrbPermitteeProfile = {
  organization_id: 'org-1',
  permittee_name: 'BP Waterworks, Inc.',
  mailing_address: 'Pavia, Iloilo',
  contact_person: 'Engr. Cruz',
  email: 'ops@bpwi.example',
  tel_nos: '',
  mobile_nos: '',
  fax_nos: '',
  default_prepared_by_name: 'Engr. Cruz',
  default_prepared_by_title: 'Operations Head',
  default_submitted_by_name: 'GM Reyes',
  default_submitted_by_title: 'General Manager',
};

const SOURCES: NwrbSourceRow[] = [
  {
    id: 'src-well-4',
    organization_id: 'org-1',
    location_id: null,
    source_name: 'Well 4 BAR',
    source_kind: 'groundwater',
    permit_type: 'water_permit',
    permit_no: 'WP-1234',
    purpose: 'Municipal / Domestic',
    granted_lps: 10,
    date_issued: '2020-01-01',
    source_location: 'Brgy. Balabag, Pavia',
    nwrb_tag_no: 'TAG-W4',
    latitude: '10.77',
    longitude: '122.54',
    permittee_override: null,
    meter_brand: 'Sensus',
    meter_serial_no: 'SN-W4-001',
    meter_size: '4"',
    is_meter_tested: true,
    test_result: 'Passed',
    date_tested: '2025-01-15',
    testing_lab: 'BPWI Lab',
    pavia_meter_column: null,
    is_active: true,
    sort_order: 1,
  },
  {
    id: 'src-pavia-plant',
    organization_id: 'org-1',
    location_id: null,
    source_name: 'Pavia Intake',
    source_kind: 'surfacewater',
    permit_type: 'water_permit',
    permit_no: 'WP-5678',
    purpose: 'Municipal / Domestic',
    granted_lps: 25,
    date_issued: '2020-01-01',
    source_location: 'Tigum River Intake',
    nwrb_tag_no: 'TAG-PV',
    latitude: '10.78',
    longitude: '122.55',
    permittee_override: null,
    meter_brand: 'Elster',
    meter_serial_no: 'SN-PV-002',
    meter_size: '6"',
    is_meter_tested: true,
    test_result: 'Passed',
    date_tested: '2025-01-15',
    testing_lab: 'BPWI Lab',
    pavia_meter_column: 'intake_raw_m3',
    is_active: true,
    sort_order: 2,
  },
];

const READINGS: NwrbMonthlyReadingRow[] = [
  {
    id: 'r-1',
    organization_id: 'org-1',
    source_id: 'src-well-4',
    reading_year: 2026,
    reading_month: 10,
    reading_date: '2026-10-31',
    initial_m3: 1000,
    final_m3: 2500,
    consumption_m3: 1500,
    data_source: 'manual',
    activity_id: null,
    photo_url: null,
    notes: null,
    logged_by: 'user-1',
    verified_by: null,
    verified_at: null,
  },
];

const OVERDUE_REPLACEMENT: NwrbMeterReplacementRow[] = [
  {
    id: 'rep-1',
    organization_id: 'org-1',
    source_id: 'src-well-4',
    date_replaced: '2026-12-01',
    old_serial_no: 'SN-OLD',
    old_final_reading_m3: 2500,
    new_serial_no: 'SN-W4-001',
    new_initial_reading_m3: 0,
    reported_to_nwrb_at: null,
    notes: 'Replaced faulty flow meter',
  },
];

function renderManager(over: Partial<React.ComponentProps<typeof NwrbManager>> = {}) {
  return render(
    <NwrbManager
      orgId="org-1"
      userId="user-1"
      userName="Engr. Cruz"
      userJobTitle="Operations Head"
      today="2026-12-10"
      canManage
      canLogReadings
      schemaMissing={false}
      pmLocations={[]}
      initialPermittee={PERMITTEE}
      initialProfiles={[]}
      initialSources={SOURCES}
      initialReadings={READINGS}
      initialReplacements={[]}
      initialSubmissions={[]}
      initialPaviaDailyReadings={[]}
      {...over}
    />,
  );
}

describe('NwrbManager', () => {
  it('renders both groundwater and surfacewater sources and filters by source kind tabs', async () => {
    const user = userEvent.setup();
    renderManager();

    expect(screen.getAllByText('Well 4 BAR').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pavia Intake').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('tab', { name: 'Wells' }));
    expect(screen.getAllByText('Well 4 BAR').length).toBeGreaterThan(0);
    expect(screen.queryByText('Pavia Intake')).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Plant' }));
    expect(screen.getAllByText('Pavia Intake').length).toBeGreaterThan(0);
    expect(screen.queryByText('Well 4 BAR')).toBeNull();
  });

  it('displays an overdue NWRB 5-day meter replacement alert banner when an unreported swap exceeds 5 days', () => {
    renderManager({ initialReplacements: OVERDUE_REPLACEMENT });
    expect(screen.getByText(/NWRB 5-Day Meter Replacement Notice Required/i)).toBeInTheDocument();
    expect(screen.getByText(/OVERDUE/i)).toBeInTheDocument();
  });

  it('shows migration-pending banner when schemaMissing is true and hides management controls for read-only users', () => {
    renderManager({ schemaMissing: true, canManage: false, canLogReadings: false });
    expect(screen.getByText(/Database migration pending/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Permits & Setup/i })).toBeNull();
  });
});
