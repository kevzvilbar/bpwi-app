import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  PumpMonitoringFields,
  WaterSamplingFields,
} from '@/components/activity-fields/PlantTelemetryFields';
import WaterQualityTrendChart from '@/components/WaterQualityTrendChart';
import SiteDetailView from '@/components/SiteDetailView';
import {
  INITIAL_ACTIVITY_DETAIL_FIELDS,
  type ActivityDetailFieldsState,
} from '@/lib/activity-logger-details';
import type { DailyActivityRow } from '@/lib/activity-types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

function PumpHarness({ siteOrWell }: { siteOrWell?: string }) {
  const [fields, setFields] = useState<ActivityDetailFieldsState>({
    ...INITIAL_ACTIVITY_DETAIL_FIELDS,
  });
  return <PumpMonitoringFields fields={fields} setFields={setFields} siteOrWell={siteOrWell} />;
}

function SamplingHarness({ siteOrWell }: { siteOrWell?: string }) {
  const [fields, setFields] = useState<ActivityDetailFieldsState>({
    ...INITIAL_ACTIVITY_DETAIL_FIELDS,
  });
  return <WaterSamplingFields fields={fields} setFields={setFields} siteOrWell={siteOrWell} />;
}

describe('Water Quality Monitoring — Forms & Trend Charts', () => {
  it('shows Raw & Product Turbidity/TDS inputs for Pavia Plant and non-blocking PNSDW warnings', async () => {
    const user = userEvent.setup();
    render(<PumpHarness siteOrWell="Pavia Plant" />);

    const rawTurb = screen.getByLabelText('Raw Turbidity (NTU)');
    const prodTurb = screen.getByLabelText('Product Turbidity (NTU)');
    const rawTds = screen.getByLabelText('Raw TDS (ppm)');
    const prodTds = screen.getByLabelText('Product TDS (ppm)');

    await user.type(rawTurb, '35');
    await user.type(rawTds, '420');
    // Raw water alone never triggers drinking-water compliance warnings
    expect(screen.queryByRole('status')).toBeNull();

    // Product > 1.0 NTU (<= 5.0) triggers Pavia target warning
    await user.type(prodTurb, '1.8');
    expect(screen.getByRole('status').textContent).toMatch(/filtration target/i);

    // Product > 5.0 NTU & Product TDS > 600 ppm trigger PNSDW warnings
    await user.clear(prodTurb);
    await user.type(prodTurb, '6.2');
    await user.type(prodTds, '650');
    const statusText = screen.getByRole('status').textContent ?? '';
    expect(statusText).toMatch(/PNSDW 2017 limit of 5.0 NTU/i);
    expect(statusText).toMatch(/PNSDW 2017 limit of 600 ppm/i);

    // Strict DPD reagent lock remains enforced
    const clInput = screen.getByLabelText('Chlorine Res. (mg/L / ppm)') as HTMLInputElement;
    expect(clInput.disabled).toBe(true);
  });

  it('shows single Turbidity and TDS inputs on non-Pavia pumphouses in WaterSamplingFields', async () => {
    const user = userEvent.setup();
    render(<SamplingHarness siteOrWell="Cabugao Deep Well 1" />);

    expect(screen.queryByLabelText('Raw Turbidity (NTU)')).toBeNull();
    const turb = screen.getByLabelText('Turbidity (NTU)');
    const tds = screen.getByLabelText('TDS (ppm)');

    await user.type(turb, '5.5');
    await user.type(tds, '610');
    const statusText = screen.getByRole('status').textContent ?? '';
    expect(statusText).toMatch(/5.0 NTU/);
    expect(statusText).toMatch(/600 ppm/);
  });

  it('renders dual-series WaterQualityTrendChart with PNSDW & Target reference lines, Product Focus toggle, and point selection', async () => {
    const user = userEvent.setup();
    render(
      <WaterQualityTrendChart
        title="Daily Turbidity Trend (NTU)"
        unit="NTU"
        mode="dual"
        pnsdwLimit={5.0}
        targetLimit={1.0}
        targetLabel="Target 1.0 NTU"
        allowProductFocusToggle
        points={[
          { date: '2026-06-10', rawValue: 40, value: 0.6, sourceLabels: ['Pump Monitoring'], sampleCount: 1 },
          { date: '2026-06-11', rawValue: 65, value: 1.4, sourceLabels: ['Water Sampling'], sampleCount: 2 },
        ]}
      />,
    );

    expect(screen.getByText('Above Target')).toBeTruthy();
    expect(screen.getAllByText(/PNSDW 5.0 NTU/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Target 1.0 NTU/).length).toBeGreaterThan(0);
    expect(screen.getByText(/removal/)).toBeTruthy();

    // Toggle Product Focus mode
    await user.click(screen.getByRole('button', { name: 'Product Focus' }));
    expect(screen.queryByText('Raw Intake')).toBeNull();

    // Select first data point via accessible button
    const firstPoint = screen.getByRole('button', { name: /10 Jun/i });
    await user.click(firstPoint);
    expect(screen.getByText('Pump Monitoring')).toBeTruthy();
  });

  it('renders SiteDetailView Water Quality Trends section with inline PNSDW exceedance banner', () => {
    const sampleAct: DailyActivityRow = {
      id: 'act-wq-1',
      organization_id: 'org-1',
      activity_date: '2026-06-14',
      logged_by: 'u1',
      lead_operator_id: 'op-1',
      crew_operator_ids: [],
      shift_type_id: null,
      area_code_id: null,
      site_or_well: 'Cabugao Deep Well 1',
      block_lot: null,
      activity_type: 'pump_monitoring',
      pm_task_id: null,
      status: 'submitted',
      started_at: '2026-06-14T01:00:00Z',
      completed_at: '2026-06-14T01:30:00Z',
      gps_lat: null,
      gps_lng: null,
      notes: 'Elevated silt after storm',
      details: { turbidityNtu: 6.4, tdsPpm: 675 },
      photo_urls: [],
      photo_storage_paths: [],
      photos_expires_at: null,
      photos_purged_at: null,
      verified_by: null,
      verified_at: null,
      review_note: null,
      created_at: '2026-06-14T01:30:00Z',
      updated_at: '2026-06-14T01:30:00Z',
    };

    render(
      <SiteDetailView
        siteName="Cabugao Deep Well 1"
        today="2026-06-15"
        allSites={['Cabugao Deep Well 1', 'Pavia Plant']}
        activities={[sampleAct]}
        operators={[{ id: 'op-1', full_name: 'Juan Dela Cruz' }]}
        areas={[]}
        siteInventory={null}
        itemById={{}}
        movements={[]}
        pmTasks={[]}
      />,
    );

    expect(screen.getByText('Water Quality Trends (Turbidity & TDS)')).toBeTruthy();
    expect(screen.getByText(/6.40 NTU exceeds PNSDW limit/i)).toBeTruthy();
    expect(screen.getByText(/675 ppm exceeds PNSDW limit/i)).toBeTruthy();
    expect(screen.getAllByText('Exceeds PNSDW').length).toBe(2);
  });
});
