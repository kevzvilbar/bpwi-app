import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import ActivityTypeField, { ActivityTypeFilter } from '../activities/ActivityTypeField';
import { ACTIVITY_GROUPS, matchesActivityFilter } from '@/lib/activity-choices';
import { ACTIVITY_BY_ID } from '@/lib/activity-types';

it.each(ACTIVITY_GROUPS)('requires an explicit $label action and only emits existing plugin IDs', async group => {
  const user = userEvent.setup();
  const change = vi.fn();
  const ui = (value: string) => <ActivityTypeField label="Log type" value={value} onChange={change}/>;
  const {rerender} = render(ui('pump_monitoring'));
  const picker = screen.getByLabelText('Log type');
  expect(within(picker).getAllByRole('option', {name: group.label})).toHaveLength(1);
  await user.selectOptions(picker, group.key);
  await user.click(screen.getByLabelText('Close'));
  expect(change).not.toHaveBeenCalled();
  expect(picker).toHaveFocus();
  expect(picker).toHaveValue('pump_monitoring');
  for (const action of group.actions) {
    await user.selectOptions(picker, group.key);
    await user.click(within(screen.getByRole('dialog')).getByText(action.label));
    expect(change).toHaveBeenLastCalledWith(action.id);
    expect(ACTIVITY_BY_ID[action.id]).toBeDefined();
    rerender(ui(action.id));
    expect(screen.getByLabelText(group.prompt)).toHaveValue(action.id);
    expect(picker).toHaveValue(group.key);
    rerender(ui('pump_monitoring'));
  }
});

it('can filter a family or a single historical type without mixing fuel transfers and refills', async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  render(<ActivityTypeFilter value="group:fuel" onChange={change}/>);
  const logs = ['genset_fuel_purchase','genset_fuel_distribution','genset_fuel_refill','vehicle_fueling','genset_monitoring'];
  expect(logs.filter(id=>matchesActivityFilter(id,'group:fuel'))).toEqual(logs.slice(0,3));
  await user.selectOptions(screen.getByLabelText('Fuel transaction'),'genset_fuel_refill');
  expect(logs.filter(id=>matchesActivityFilter(id,change.mock.calls[0][0]))).toEqual(['genset_fuel_refill']);
  expect(matchesActivityFilter('meter_check_bulk','meter_repair')).toBe(true);
  expect(matchesActivityFilter('pressure_monitoring','group:complaint')).toBe(false);
});

it('keeps historical meter types editable and sampling distinct from chemical work', () => {
  render(<ActivityTypeField label="Log type" value="meter_check_bulk" onChange={vi.fn()}/>);
  expect(screen.getByLabelText('Log type')).toHaveValue('meter_check_bulk');
  expect(screen.getByText('Water Quality Sampling')).toHaveValue('water_sampling');
  expect(screen.getByText(/Chlorine Refilling/)).toHaveValue('chlorine_refill');
  expect(screen.getByText('Backwashing')).toHaveValue('backwash');
  expect(screen.getByText('Bag Filter Maintenance')).toHaveValue('bag_filter_replacement');
  expect(screen.getByText('Equipment Maintenance')).toHaveValue('equipment_repair');
});
