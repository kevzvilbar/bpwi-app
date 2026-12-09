import { useEffect, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import BackwashFields from '@/components/activity-fields/BackwashFields';
import { INITIAL_ACTIVITY_DETAIL_FIELDS, type ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { getActivityPlugin } from '@/lib/activities/registry';

// Updated from an effect (not during render) so tests can read the form state the component produced.
const seen: { fields: ActivityDetailFieldsState } = { fields: INITIAL_ACTIVITY_DETAIL_FIELDS };

function Harness({ site, initial = '' }: { site: string; initial?: string }) {
  const [fields, setFields] = useState<ActivityDetailFieldsState>({ ...INITIAL_ACTIVITY_DETAIL_FIELDS, filterUnit: initial });
  useEffect(() => {
    seen.fields = fields;
  }, [fields]);
  return <BackwashFields fields={fields} setFields={setFields} siteOrWell={site} />;
}

describe('BackwashFields: which unit was backwashed', () => {
  it('offers MMF 1-4 at Pavia Plant and stores the ticked MMFs in plant order', async () => {
    const user = userEvent.setup();
    render(<Harness site="Pavia Plant" />);
    const group = screen.getByRole('group', { name: 'MMFs backwashed' });
    expect(group).toBeInTheDocument();
    for (const unit of ['MMF 1', 'MMF 2', 'MMF 3', 'MMF 4']) {
      expect(screen.getByRole('button', { name: unit })).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /Zeomedia/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'MMF 3' }));
    await user.click(screen.getByRole('button', { name: 'MMF 1' }));
    expect(seen.fields.filterUnit).toBe('MMF 1, MMF 3');
    expect(screen.getByRole('button', { name: '✓ MMF 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '✓ MMF 3' })).toBeInTheDocument();

    // ticking again removes it
    await user.click(screen.getByRole('button', { name: '✓ MMF 3' }));
    expect(seen.fields.filterUnit).toBe('MMF 1');
  });

  it('offers the four Zeomedia filters at Wakeboard Plant', async () => {
    const user = userEvent.setup();
    render(<Harness site="Wakeboard Plant" />);
    expect(screen.getByRole('group', { name: 'Zeomedia filters backwashed' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^MMF/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Zeomedia Filter 2' }));
    await user.click(screen.getByRole('button', { name: 'Zeomedia Filter 4' }));
    expect(seen.fields.filterUnit).toBe('Zeomedia Filter 2, Zeomedia Filter 4');
  });

  it('shows a previously saved selection (including a legacy spelling) as ticked', () => {
    render(<Harness site="Pavia Plant" initial="MMF-2" />);
    expect(screen.getByRole('button', { name: '✓ MMF 2' })).toBeInTheDocument();
  });

  it('has no unit picker at a well', () => {
    render(<Harness site="BAR Well 1" />);
    expect(screen.queryByRole('group', { name: /backwashed/ })).toBeNull();
  });
});

describe('backwash activity validation requires a unit at the plants', () => {
  const plugin = getActivityPlugin('backwash');
  const ctx = (siteOrWell: string, filterUnit: string) =>
    ({
      siteOrWell,
      startedHHMM: '08:00',
      completedHHMM: '08:20',
      details: {
        ...INITIAL_ACTIVITY_DETAIL_FIELDS,
        filterUnit,
        backwashPressureInPsi: '30',
        backwashPressureOutPsi: '20',
        productTurbidityStartNtu: '1',
        productTurbidityEndNtu: '0.4',
        backwashVolumeMode: 'metered',
        backwashMeterBefore: '100',
        backwashMeterAfter: '120',
      },
    }) as unknown as Parameters<NonNullable<NonNullable<typeof plugin>['validate']>>[0];

  it('blocks a Pavia backwash with no MMF chosen, and passes once one is', () => {
    expect(plugin?.validate?.(ctx('Pavia Plant', ''))).toBe('Select which MMF(s) were backwashed.');
    expect(plugin?.validate?.(ctx('Pavia Plant', 'MMF 2'))).toBeNull();
  });

  it('blocks a Wakeboard backwash with no Zeomedia filter chosen', () => {
    expect(plugin?.validate?.(ctx('Wakeboard Plant', ''))).toBe('Select which Zeomedia filter(s) were backwashed.');
    expect(plugin?.validate?.(ctx('Wakeboard Plant', 'Zeomedia Filter 1'))).toBeNull();
  });

  it('does not ask for a unit at other sites', () => {
    expect(plugin?.validate?.(ctx('BAR Well 1', ''))).toBeNull();
  });
});
