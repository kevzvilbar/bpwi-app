import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PressureMonitor from '@/components/pressure/PressureMonitor';

const push = vi.fn();
vi.mock('next/navigation', () => ({useRouter: () => ({push, refresh:vi.fn()})}));
const save = vi.fn();
vi.mock('@/lib/pressure-api', () => ({savePressurePoint: (...args: unknown[]) => save(...args)}));

it('shows daily lows, all individual readings, missing days and a 5 PSI default', async () => {
  const row = {point:'p', name:'Block 12', date:'2026-12-21', minimum:5, area:'PR2' as const, time:null};
  render(<PressureMonitor sites={[{id:'p',name:'Block 12', area_code:'PR2', pressure_min_psi:5, pressure_far_end:false}]}
    today={row.date} readings={[{...row,id:'1',psi:0},{...row,id:'2',psi:8}]}
    orgId="org" canManage canLog personal={false}/>);
  expect(screen.getByRole('tab',{name:'Pressure Monitor'})).toHaveAttribute('aria-selected','true');
  expect(screen.getByRole('link',{name:'Log pressure'})).toHaveAttribute('href','/activities?log=pressure');
  fireEvent.click(screen.getByRole('tab',{name:'Duty Feed'}));
  expect(push).toHaveBeenCalledWith('/activities');
  expect(screen.getByText('PR2 · Min 5')).toBeVisible();
  expect(screen.getByRole('button',{name:/12-20 no reading/})).toHaveTextContent('–');
  fireEvent.click(screen.getByRole('button',{name:/12-21 0 PSI below/}));
  expect(screen.getByRole('img')).toBeVisible();
  expect(screen.getByText('8 PSI')).toBeVisible();
  expect(screen.getByText('0 PSI')).toBeVisible();
  fireEvent.click(screen.getByText('Manage monitoring points'));
  expect(screen.getByRole('spinbutton')).toHaveValue(5);
  fireEvent.change(screen.getByLabelText('Point name'),{target:{value:'BAR far end'}});
  fireEvent.click(screen.getByText('Save point'));
  expect(await screen.findByRole('status')).toHaveTextContent('saved');
  expect(save).toHaveBeenCalledWith('org','','BAR far end','BAR',5,false);
});
