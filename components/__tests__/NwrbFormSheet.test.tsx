import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import NwrbFormSheet from '@/components/nwrb/NwrbFormSheet';
import {
  buildNwrbTwelveMonthRows,
  resolveNwrbPeriod,
  type NwrbMeterReplacementRow,
  type NwrbPermitteeProfile,
  type NwrbSourceRow,
} from '@/lib/nwrb-extraction';

const SAMPLE_PERMITTEE: NwrbPermitteeProfile = {
  organization_id: 'org-1',
  permittee_name: 'BALIBAGO WATERWORKS SYSTEM INC. (PWRI)',
  mailing_address: 'McArthur Highway, Balibago, Angeles City',
  contact_person: 'Engr. Hernan Talavera',
  email: 'pavia@balibagowater.com',
  tel_nos: '(033) 329-0000',
  mobile_nos: '0917-000-0000',
  fax_nos: '',
  default_prepared_by_name: 'ANDREA FAITH P. GALON',
  default_prepared_by_title: 'Pollution Control Officer',
  default_submitted_by_name: 'ENGR. HERNAN TALAVERA',
  default_submitted_by_title: 'Plant Manager',
};

const SAMPLE_SOURCE: NwrbSourceRow = {
  id: 'src-1',
  organization_id: 'org-1',
  location_id: 'loc-1',
  source_name: 'Well 4 BAR',
  source_kind: 'groundwater',
  permit_type: 'water_permit',
  permit_no: '24681',
  purpose: 'Domestic / Municipal',
  granted_lps: 12.5,
  date_issued: '2018-04-12',
  source_location: 'Brgy. Balabag, Pavia, Iloilo',
  nwrb_tag_no: 'GW-4',
  latitude: '10.7751 N',
  longitude: '122.5412 E',
  permittee_override: null,
  meter_brand: 'Sensus',
  meter_serial_no: 'SN-1001',
  meter_size: '100mm',
  is_meter_tested: true,
  test_result: 'Passed',
  date_tested: '2025-01-15',
  testing_lab: 'NWRB Accredited Lab',
  pavia_meter_column: null,
  is_active: true,
  sort_order: 1,
};

const SAMPLE_SIG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

describe('NwrbFormSheet', () => {
  it('renders verbatim NWRB-MED-21-Ro / MED FORM 2014 layout, 12-month table, and replacement block without digital signature images by default', () => {
    const period = resolveNwrbPeriod(2026, 'CUSTOM', '2026-01-01', '2026-11-30');
    const monthRows = buildNwrbTwelveMonthRows({
      sourceId: SAMPLE_SOURCE.id,
      year: 2026,
      includedMonths: period.includedMonths,
      readings: [
        {
          organization_id: 'org-1',
          source_id: SAMPLE_SOURCE.id,
          reading_year: 2026,
          reading_month: 5,
          reading_date: '2026-05-31',
          initial_m3: null,
          final_m3: null,
          consumption_m3: 2995,
          data_source: 'manual',
        },
        {
          organization_id: 'org-1',
          source_id: SAMPLE_SOURCE.id,
          reading_year: 2026,
          reading_month: 7,
          reading_date: '2026-07-31',
          initial_m3: 10000,
          final_m3: 11880,
          consumption_m3: 1880,
          data_source: 'activity_log',
        },
      ],
    });

    const latestReplacement: NwrbMeterReplacementRow = {
      id: 'rep-1',
      organization_id: 'org-1',
      source_id: SAMPLE_SOURCE.id,
      date_replaced: '2026-06-15',
      old_serial_no: 'SN-1001',
      old_final_reading_m3: 9800,
      new_serial_no: 'SN-2002',
      new_initial_reading_m3: 10,
      reported_to_nwrb_at: '2026-06-18',
    };

    const { container } = render(
      <NwrbFormSheet
        permittee={SAMPLE_PERMITTEE}
        source={SAMPLE_SOURCE}
        period={period}
        monthRows={monthRows}
        preparedByName="ANDREA FAITH P. GALON"
        preparedByTitle="Pollution Control Officer"
        submittedByName="ENGR. HERNAN TALAVERA"
        submittedByTitle="Plant Manager"
        preparedSignatureData={SAMPLE_SIG}
        submittedSignatureData={SAMPLE_SIG}
        includeDigitalSignatures={false}
        latestReplacement={latestReplacement}
      />,
    );

    expect(screen.getByText('NWRB-MED-21-Ro')).toBeInTheDocument();
    expect(screen.getAllByText('NATIONAL WATER RESOURCES BOARD')).toHaveLength(2);
    expect(screen.getByText('SUMMARY RECORD OF QUARTERLY GROUNDWATER /')).toBeInTheDocument();
    expect(screen.getByText('SURFACEWATER WITHDRAWAL')).toBeInTheDocument();
    expect(screen.getByText('Jan-01')).toBeInTheDocument();
    expect(screen.getByText('Nov-30')).toBeInTheDocument();
    expect(screen.getByText('24681')).toBeInTheDocument();
    expect(screen.getByText('2,995.00')).toBeInTheDocument();
    expect(screen.getByText('1,880.00')).toBeInTheDocument();
    expect(screen.getByText('ANDREA FAITH P. GALON')).toBeInTheDocument();
    expect(screen.getByText('ENGR. HERNAN TALAVERA')).toBeInTheDocument();
    expect(screen.getByText('MED FORM 2014')).toBeInTheDocument();

    for (const monthName of [
      'JANUARY',
      'FEBRUARY',
      'MARCH',
      'APRIL',
      'MAY',
      'JUNE',
      'JULY',
      'AUGUST',
      'SEPTEMBER',
      'OCTOBER',
      'NOVEMBER',
      'DECEMBER',
    ]) {
      expect(screen.getByText(monthName)).toBeInTheDocument();
    }

    // OLD/NEW replacement sub-table
    expect(screen.getByText('OLD')).toBeInTheDocument();
    expect(screen.getByText('NEW')).toBeInTheDocument();
    expect(screen.getByText('SN-2002')).toBeInTheDocument();
    expect(screen.getByText('9,800.00')).toBeInTheDocument();

    // Wet-ink default: no signature <img> elements rendered
    expect(container.querySelectorAll('img')).toHaveLength(0);
  });

  it('renders prepared and submitted digital signatures only when includeDigitalSignatures is true', () => {
    const period = resolveNwrbPeriod(2026, 'Q1');
    const monthRows = buildNwrbTwelveMonthRows({
      sourceId: SAMPLE_SOURCE.id,
      year: 2026,
      includedMonths: period.includedMonths,
      readings: [],
    });

    const { container } = render(
      <NwrbFormSheet
        permittee={SAMPLE_PERMITTEE}
        source={SAMPLE_SOURCE}
        period={period}
        monthRows={monthRows}
        preparedByName="ANDREA FAITH P. GALON"
        preparedByTitle="PCO"
        submittedByName="ENGR. HERNAN TALAVERA"
        submittedByTitle="Plant Manager"
        preparedSignatureData={SAMPLE_SIG}
        submittedSignatureData={SAMPLE_SIG}
        includeDigitalSignatures={true}
      />,
    );

    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(2);
    expect(imgs[0]).toHaveAttribute('src', SAMPLE_SIG);
    expect(imgs[1]).toHaveAttribute('src', SAMPLE_SIG);
  });
});
