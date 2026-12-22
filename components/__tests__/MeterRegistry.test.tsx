import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {beforeEach,describe,expect,it,vi} from 'vitest';
import MeterRegistry from '../MeterRegistry';
import {history,registry,savePoint,type Point,type Reading} from '@/lib/meter-registry-api';
import type {PmLocationRow} from '@/lib/pm-locations';

vi.mock('@/lib/meter-registry-api',()=>({registry:vi.fn(),history:vi.fn(),savePoint:vi.fn()}));

const base={location_id:'loc',unit:'m³',serial_no:null,target_time:null,is_active:true};
const plant:Point={...base,meter_id:'plant:1',site:'Pavia Plant',name:'Distribution',purpose:'Plant',multiplier:1,target_time:'08:00:00'};
const network:Point={...base,meter_id:'point:a',site:'Wakeboard Plant',name:'Network A',purpose:'Interconnection',multiplier:10,serial_no:'SN-9',is_active:false};
const reading:Reading={meter_id:'plant:1',register_value:1500,reading_date:'2026-12-21',multiplier:1,serial_no:null,
  operator_name:'Pat',status:'verified',activity_id:null,plant_id:null,observed_at:null,reset_note:null};
const locations=[{id:'wake',name:'Wakeboard Plant',is_active:true}] as unknown as PmLocationRow[];

const renderRegistry=()=>render(<MeterRegistry org="org-1" locations={locations} today="2026-12-22"/>);

beforeEach(()=>{
  vi.resetAllMocks();
  vi.mocked(registry).mockResolvedValue([plant,network]);
  vi.mocked(history).mockResolvedValue([reading]);
  vi.mocked(savePoint).mockResolvedValue(undefined);
});

describe('MeterRegistry',()=>{
  it('groups meters by site and only badges a non-default multiplier',async()=>{
    renderRegistry();
    expect(await screen.findByRole('heading',{name:'Pavia Plant'})).toBeInTheDocument();
    expect(screen.getByRole('heading',{name:'Wakeboard Plant'})).toBeInTheDocument();
    expect(screen.getByText('× 10')).toBeInTheDocument();
    expect(screen.queryByText('× 1')).not.toBeInTheDocument();
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByText('Due 08:00')).toBeInTheDocument();
    expect(screen.getByText('2 meters')).toBeInTheDocument();
  });

  it('filters by search and shows an empty state when nothing matches',async()=>{
    renderRegistry();
    await screen.findByRole('heading',{name:'Pavia Plant'});
    fireEvent.change(screen.getByLabelText('Search meters'),{target:{value:'sn-9'}});
    expect(screen.queryByRole('heading',{name:'Pavia Plant'})).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 meters')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search meters'),{target:{value:'zzz'}});
    expect(screen.getByText('No matching meters')).toBeInTheDocument();
  });

  it('expands recent readings for a meter',async()=>{
    renderRegistry();
    fireEvent.click(await screen.findByRole('button',{name:'Details for Pavia Plant Distribution'}));
    expect(await screen.findByText('Recent daily readings')).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Close Pavia Plant Distribution'})).toHaveAttribute('aria-expanded','true');
  });

  it('offers editing only for standalone network meters and saves the changes',async()=>{
    renderRegistry();
    await screen.findByRole('heading',{name:'Pavia Plant'});
    expect(screen.queryByRole('button',{name:'Edit Pavia Plant Distribution'})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Edit Wakeboard Plant Network A'}));
    expect(screen.getByRole('dialog',{name:'Edit meter settings'})).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Serial number'),{target:{value:'SN-10'}});
    fireEvent.click(screen.getByRole('button',{name:'Save meter'}));
    await waitFor(()=>expect(savePoint).toHaveBeenCalledTimes(1));
    const [org,form,point]=vi.mocked(savePoint).mock.calls[0];
    expect(org).toBe('org-1');
    expect(form.get('serial')).toBe('SN-10');
    expect(point?.meter_id).toBe('point:a');
    await waitFor(()=>expect(registry).toHaveBeenCalledTimes(2));
    await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps the add form open and shows the error beside it when saving fails',async()=>{
    vi.mocked(savePoint).mockRejectedValue(new Error('Shared meters unavailable. Apply migration 099.'));
    renderRegistry();
    fireEvent.click(await screen.findByRole('button',{name:/Add meter/}));
    expect(screen.getByRole('dialog',{name:'Add meter'})).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Saved location'),{target:{value:'wake'}});
    fireEvent.change(screen.getByLabelText('Meter name'),{target:{value:'Network B'}});
    fireEvent.click(screen.getByRole('button',{name:'Save meter'}));
    expect(await screen.findByText('Shared meters unavailable. Apply migration 099.')).toBeInTheDocument();
    expect(screen.getByRole('dialog',{name:'Add meter'})).toBeInTheDocument();
  });
});
