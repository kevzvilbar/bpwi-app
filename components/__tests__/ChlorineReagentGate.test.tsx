import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PumpMonitoringFields, WaterSamplingFields } from '@/components/activity-fields/PlantTelemetryFields';
import ChlorineRefillFields from '@/components/ChlorineRefillFields';
import TankCleaningFields from '@/components/TankCleaningFields';
import PaviaCostRatesModal from '@/components/pavia-plant/PaviaCostRatesModal';
import PaviaPlantDashboard from '@/components/pavia-plant/PaviaPlantDashboard';
import {
  INITIAL_ACTIVITY_DETAIL_FIELDS,
  INITIAL_TANK_CLEANING_DETAILS,
  type ActivityDetailFieldsState,
} from '@/lib/activity-logger-details';
import { buildPaviaPlantSummary } from '@/lib/pavia-plant-ops';

function WaterSamplingHarness() {
  const [fields, setFields] = useState<ActivityDetailFieldsState>(INITIAL_ACTIVITY_DETAIL_FIELDS);
  return <WaterSamplingFields fields={fields} setFields={setFields} />;
}

function PumpMonitoringHarness() {
  const [fields, setFields] = useState<ActivityDetailFieldsState>(INITIAL_ACTIVITY_DETAIL_FIELDS);
  return <PumpMonitoringFields fields={fields} setFields={setFields} siteOrWell="Pavia Plant" />;
}

function ChlorineRefillHarness() {
  const [fields, setFields] = useState<ActivityDetailFieldsState>(INITIAL_ACTIVITY_DETAIL_FIELDS);
  return <ChlorineRefillFields fields={fields} setFields={setFields} />;
}

function TankCleaningHarness() {
  const [val, setVal] = useState(INITIAL_TANK_CLEANING_DETAILS);
  return <TankCleaningFields value={val} onChange={setVal} activityDate="2026-12-03" />;
}

describe('Strict Chlorine DPD Reagent gate across water quality forms', () => {
  it('locks Free Cl2 input in WaterSamplingFields until >= 1 DPD reagent is entered, and clears it if reset to 0', async () => {
    const user = userEvent.setup();
    render(<WaterSamplingHarness />);

    const reagentInput = screen.getByLabelText('Cl₂ DPD Reagents Used (pcs)');
    const clInput = screen.getByLabelText('Free Cl₂ (mg/L / ppm)');

    expect(clInput).toBeDisabled();
    expect(screen.getByText(/Enter DPD reagent sachets used/i)).toBeInTheDocument();

    await user.type(reagentInput, '2');
    expect(clInput).toBeEnabled();
    expect(screen.getByText(/will deduct 2 pc\(s\) from Chlorine DPD Reagent inventory/i)).toBeInTheDocument();

    await user.type(clInput, '0.65');
    expect(clInput).toHaveValue(0.65);

    await user.clear(reagentInput);
    await user.type(reagentInput, '0');
    expect(clInput).toBeDisabled();
    expect(clInput).toHaveValue(null);
  });

  it('locks Chlorine Res. input in PumpMonitoringFields until >= 1 DPD reagent is entered', async () => {
    const user = userEvent.setup();
    render(<PumpMonitoringHarness />);

    const reagentInput = screen.getByLabelText('Cl₂ DPD Reagents Used (pcs)');
    const clInput = screen.getByLabelText('Chlorine Res. (mg/L / ppm)');

    expect(clInput).toBeDisabled();
    await user.type(reagentInput, '1');
    expect(clInput).toBeEnabled();
    await user.type(clInput, '0.50');
    expect(clInput).toHaveValue(0.5);

    await user.clear(reagentInput);
    expect(clInput).toBeDisabled();
    expect(clInput).toHaveValue(null);
  });

  it('locks Residual chlorine input in ChlorineRefillFields until >= 1 DPD reagent is entered', async () => {
    const user = userEvent.setup();
    render(<ChlorineRefillHarness />);

    const reagentInput = screen.getByLabelText('Cl₂ DPD Reagents Used (pcs)');
    const clInput = screen.getByLabelText('Residual chlorine (mg/L / ppm), if tested');

    expect(clInput).toBeDisabled();
    await user.type(reagentInput, '1');
    expect(clInput).toBeEnabled();
    await user.type(clInput, '0.80');
    expect(clInput).toHaveValue(0.8);

    await user.clear(reagentInput);
    expect(clInput).toBeDisabled();
    expect(clInput).toHaveValue(null);
  });

  it('locks Pre and Post Free Cl2 in TankCleaningFields while keeping Disinfection Target editable', async () => {
    const user = userEvent.setup();
    render(<TankCleaningHarness />);

    const reagentInput = screen.getByLabelText('Cl₂ DPD Reagents Used (pcs)');
    const preInput = screen.getByLabelText('Free Cl₂ Pre (mg/L)');
    const targetInput = screen.getByLabelText('Free Cl₂ Disinfection Target (ppm)');
    const postInput = screen.getByLabelText('Free Cl₂ Post (mg/L)');

    expect(preInput).toBeDisabled();
    expect(postInput).toBeDisabled();
    expect(targetInput).toBeEnabled();

    await user.clear(targetInput);
    await user.type(targetInput, '75');
    expect(targetInput).toHaveValue('75');

    await user.type(reagentInput, '2');
    expect(preInput).toBeEnabled();
    expect(postInput).toBeEnabled();

    await user.type(preInput, '0.3');
    await user.type(postInput, '0.7');
    expect(preInput).toHaveValue(0.3);
    expect(postInput).toHaveValue(0.7);

    await user.clear(reagentInput);
    expect(preInput).toBeDisabled();
    expect(postInput).toBeDisabled();
    expect(preInput).toHaveValue(null);
    expect(postInput).toHaveValue(null);
    expect(targetInput).toHaveValue('75');
  });
});

describe('Pavia Plant DPD Reagent cost visibility and confidentiality', () => {
  it('shows live Cl2 DPD Reagent unit cost in PaviaCostRatesModal', () => {
    render(
      <PaviaCostRatesModal
        open={true}
        orgId="org-1"
        today="2026-12-03"
        rates={[]}
        unitCostsByCode={new Map([['CHLORINE_REAGENT', 25]])}
        onClose={vi.fn()}
        onRatesUpdated={vi.fn()}
      />,
    );

    expect(screen.getByText(/Cl₂ DPD Reagent:\s*₱25\.00\/pc/i)).toBeInTheDocument();
  });

  it('displays DPD reagent usage and reagent cost to Heads/Admin while hiding all ₱ values from operators', () => {
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-01',
      today: '2026-12-01',
      readings: [],
      priorReading: null,
      activities: [
        {
          id: 'ws-dpd',
          activity_date: '2026-12-01',
          activity_type: 'water_sampling',
          site_or_well: 'Pavia Plant',
          details: { chlorineReagentSachets: 4, chlorineResidual: 0.65, turbidityNtu: 0.35 },
          is_sample: false,
        },
      ],
      consumableUnitCostsByCode: new Map([['CHLORINE_REAGENT', 25]]),
    });

    const { rerender } = render(
      <PaviaPlantDashboard
        summary={summary}
        today="2026-12-01"
        canLogReadings={true}
        canManageCosts={true}
        onLogMissingDate={vi.fn()}
      />,
    );

    expect(screen.getByText(/DPD:\s*4 pcs/i)).toBeInTheDocument();
    expect(screen.getByText(/DPD\s*₱100\.00/i)).toBeInTheDocument();

    rerender(
      <PaviaPlantDashboard
        summary={summary}
        today="2026-12-01"
        canLogReadings={true}
        canManageCosts={false}
        onLogMissingDate={vi.fn()}
      />,
    );

    expect(screen.getByText(/DPD:\s*4 pcs/i)).toBeInTheDocument();
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument();
  });
});

function ReadingsHarness({ site }: { site: string }) {
  const [fields, setFields] = useState<ActivityDetailFieldsState>(INITIAL_ACTIVITY_DETAIL_FIELDS);
  return <PumpMonitoringFields fields={fields} setFields={setFields} siteOrWell={site} />;
}

describe('Pump house readings', () => {
  it('shows MMF 1-4 in/out gauges and a bag filter in gauge at Pavia Plant, with no well pressure', async () => {
    const user = userEvent.setup();
    render(<ReadingsHarness site="Pavia Plant" />);
    for (const n of [1, 2, 3, 4]) {
      expect(screen.getByLabelText(`MMF ${n} in pressure (PSI)`)).toBeInTheDocument();
      expect(screen.getByLabelText(`MMF ${n} out pressure (PSI)`)).toBeInTheDocument();
    }
    expect(screen.getByLabelText('Bag Filter In (PSI)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Well Pressure (PSI)')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('MMF 1 in pressure (PSI)'), '32');
    await user.type(screen.getByLabelText('MMF 1 out pressure (PSI)'), '15');
    expect(screen.getByLabelText('MMF 1 pressure drop')).toHaveTextContent('−17');
  });

  it('shows the well pressure and one IMF in/out pair at PRR Well 1, and only the well pressure at other wells', () => {
    const { unmount } = render(<ReadingsHarness site="PRR Well 1" />);
    expect(screen.getByLabelText('Well Pressure (PSI)')).toBeInTheDocument();
    expect(screen.getByLabelText('IMF in pressure (PSI)')).toBeInTheDocument();
    unmount();
    render(<ReadingsHarness site="BAR Well 1" />);
    expect(screen.getByLabelText('Well Pressure (PSI)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Bag Filter In (PSI)')).not.toBeInTheDocument();
  });

  it('calculates flow from the time to fill 100 L and the meter volume from the multiplier', async () => {
    const user = userEvent.setup();
    render(<ReadingsHarness site="BAR Well 1" />);
    await user.type(screen.getByLabelText('Time to fill 100 L (sec)'), '12.5');
    expect(screen.getByLabelText('Flow (LPS), calculated')).toHaveTextContent('8');
    await user.type(screen.getByLabelText('Meter Reading (m³)'), '123.4');
    await user.type(screen.getByLabelText('Meter Multiplier (×)'), '10');
    expect(screen.getByText(/Cumulative meter volume:/)).toHaveTextContent('123.4 × 10 = 1234 m³');
  });
});
