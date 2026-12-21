import { useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import WellReadingFields from '../activity-fields/WellReadingFields';
import { INITIAL_ACTIVITY_DETAIL_FIELDS } from '@/lib/activity-logger-details';
import { cachedMeter, meterFor, dailyFor } from '@/lib/field-registers-api';

vi.mock('@/lib/field-registers-api', () => ({
  cachedMeter: vi.fn(), meterFor: vi.fn(), dailyFor: vi.fn(),
}));

const meter = { source_id:'s', location_id:'loc', multiplier:10, target_time:'07:00' };
const row = { activity_id:'other', reading_date:'2026-12-20', register_value:12450, multiplier:10,
  serial_no:'A', observed_at:null, operator_name:'Pat', status:'verified', reset_note:null,
  correction_reason:null, history:[] };

function Form() {
  const [fields,setFields] = useState(INITIAL_ACTIVITY_DETAIL_FIELDS);
  return <WellReadingFields fields={fields} patch={changes => setFields({...fields,...changes})}
    date="2026-12-21" locationId="loc" />;
}

beforeEach(() => {
  vi.mocked(meterFor).mockResolvedValue(meter);
  vi.mocked(dailyFor).mockResolvedValue([row]);
});

it('computes interval volume and requests an explanation for a lower register', async () => {
  render(<Form/>);
  const input = await screen.findByLabelText('Current register');
  fireEvent.change(input,{target:{value:'12485'}});
  expect(screen.getByLabelText(/Interval volume/)).toHaveValue('350');
  fireEvent.change(input,{target:{value:'1'}});
  expect(screen.getByLabelText(/Explain meter/)).toBeRequired();
  expect(screen.getByLabelText(/Interval volume/)).toHaveValue('—');
});

it('shows a colleague’s submitted reading without a second input', async () => {
  vi.mocked(dailyFor).mockResolvedValue([{...row,reading_date:'2026-12-21',status:'submitted'}]);
  render(<Form/>);
  expect(await screen.findByText(/Pat.*submitted/)).toBeInTheDocument();
  expect(screen.queryByLabelText('Current register')).toBeNull();
});

it('withholds production until a baseline exists', async () => {
  vi.mocked(dailyFor).mockResolvedValue([]);
  render(<Form/>);
  expect(await screen.findByText(/First reading establishes/)).toBeInTheDocument();
});

it('shows the cached setting and warns about sync when offline', async () => {
  vi.mocked(meterFor).mockRejectedValue(new Error('Network unavailable'));
  vi.mocked(cachedMeter).mockReturnValue(meter);
  render(<Form/>);
  expect(await screen.findByText(/Duplicates will be checked/)).toBeInTheDocument();
  expect(screen.getByLabelText(/Multiplier/)).toHaveValue('10');
});
