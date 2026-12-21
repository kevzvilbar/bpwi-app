import {useState} from 'react';
import {fireEvent,render,screen} from '@testing-library/react';
import {beforeEach,it,expect,vi} from 'vitest';
import SharedMeterFields from '../activity-fields/SharedMeterFields';
import {INITIAL_ACTIVITY_DETAIL_FIELDS} from '@/lib/activity-logger-details';
import {registry,history,sharedPlant} from '@/lib/meter-registry-api';
import {sharedReading} from '@/lib/meter-registry';
import PaviaDailyReadingModal from '../pavia-plant/PaviaDailyReadingModal';

vi.mock('@/lib/meter-registry-api',()=>({registry:vi.fn(),history:vi.fn(),sharedPlant:vi.fn()}));
const date='2026-12-21';
const point={name:'Network A',site:'Wakeboard Plant',meter_id:'point:a',location_id:'wake',
  unit:'m³',purpose:'Interconnection',serial_no:null,multiplier:1,target_time:null,is_active:true};
const row={meter_id:'point:a',reading_date:date,register_value:1500,multiplier:1,serial_no:null,
  operator_name:'Pat',status:'submitted',activity_id:'other',observed_at:null,plant_id:null,reset_note:null};
beforeEach(()=>{
  vi.mocked(registry).mockResolvedValue([point,{...point,meter_id:'point:b',name:'Distribution'}]);
  vi.mocked(history).mockResolvedValue([row]);
});

function Form({pump=false,repair=false}) {
  const [fields,set]=useState(INITIAL_ACTIVITY_DETAIL_FIELDS);
  return <>
    <SharedMeterFields pump={pump} repair={repair} site={point.site} date={date}
      fields={fields} patch={change=>set(f=>({...f,...change}))}/>
    <output>{JSON.stringify(sharedReading(fields))}</output>
  </>;
}

it('locks a shared pump value, while another meter at the same plant remains independent',async()=>{
  render(<Form pump/>);
  await screen.findByText('Network A');
  const select=screen.getByLabelText(/Metering point/);
  fireEvent.change(select,{target:{value:'point:a'}});
  expect(await screen.findByText(/Already recorded/)).toBeInTheDocument();
  expect(screen.queryByLabelText('Current register')).toBeNull();
  vi.mocked(history).mockResolvedValue([{...row,reading_date:'2026-12-20'}]);
  fireEvent.change(select,{target:{value:'point:b'}});
  fireEvent.change(await screen.findByLabelText('Current register'),{target:{value:'1545'}});
  expect(screen.getByText(/45 m³/)).toBeInTheDocument();
  expect(screen.getByText(/"registerValue":1545/)).toBeInTheDocument();
});

it('only allows an explicit spot reading after a daily entry',async()=>{
  render(<Form/>);
  await screen.findByText('Network A');
  fireEvent.change(screen.getByLabelText(/Metering point/),{target:{value:'point:a'}});
  await screen.findByText(/Already recorded/);
  fireEvent.click(screen.getByText('Additional measurement'));
  fireEvent.click(screen.getByLabelText(/Spot reading only/));
  fireEvent.change(screen.getByLabelText('Spot register'),{target:{value:'1530'}});
  expect(screen.getByText(/"readingKind":"spot"/)).toBeInTheDocument();
});

it('pre-fills and protects an existing Pavia field without blocking missing readings',async()=>{
  vi.mocked(sharedPlant).mockResolvedValue([{meter_id:'pavia:distribution_m3',register_value:45,status:'submitted'}]);
  render(<PaviaDailyReadingModal open orgId="org" userId="user" operatorId={null} today={date}
    initialDate={date} existingReadings={[]} onClose={vi.fn()} onSaved={vi.fn()}/>);
  expect(await screen.findByDisplayValue('45')).toHaveAttribute('readonly');
  expect(screen.getByLabelText(/Intake Raw/i)).not.toHaveAttribute('readonly');
});
