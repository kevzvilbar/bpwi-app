import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GensetsManager from '@/components/GensetsManager';
import type { GensetRow } from '@/lib/gensets';
import type { PmLocationOption } from '@/lib/pm-locations';

const rpcCalls: Array<{ fn: string; params: Record<string, unknown> }> = [];
const gensetTransfersUpdates: unknown[] = [];

const INITIAL_GENSETS: GensetRow[] = [
  {
    id: 'gs-1',
    control_no: 'GS-01',
    brand_model: 'Cummins C110D5',
    kva_rating: '100 kVA',
    fuel_type: 'Diesel',
    status: 'active',
    current_location: 'BAR Well 1',
    notes: null,
  },
  {
    id: 'gs-2',
    control_no: 'GS-02',
    brand_model: 'Perkins 80kVA',
    kva_rating: '80 kVA',
    fuel_type: 'Diesel',
    status: 'active',
    current_location: 'Pavia Plant',
    notes: null,
  },
];

const SAMPLE_LOCATIONS: PmLocationOption[] = [
  { id: 'loc-pav', name: 'Pavia Plant', source: 'pm_locations', site_type: 'plant', is_active: true, max_active_gensets: 2 },
  { id: 'loc-bar1', name: 'BAR Well 1', source: 'pm_locations', area_code: 'BAR', site_type: 'well', is_active: true, max_active_gensets: 1 },
  { id: 'loc-bar1-ph', name: 'BAR Well 1 Pumphouse', parent_id: 'loc-bar1', source: 'pm_locations', area_code: 'BAR', site_type: 'pumphouse', is_active: true, max_active_gensets: 1 },
  { id: 'loc-bar2', name: 'BAR Well 2', source: 'pm_locations', area_code: 'BAR', site_type: 'well', is_active: true, max_active_gensets: 1 },
  { id: 'loc-zone', name: 'BAR Phase 1', source: 'pm_locations', area_code: 'BAR', site_type: 'zone', is_active: true, max_active_gensets: 0 },
  { id: 'loc-inact', name: 'PRR Well 2', source: 'pm_locations', area_code: 'PRR', site_type: 'well', is_active: false, max_active_gensets: 1 },
];

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    rpc: async (fn: string, params: Record<string, unknown>) => {
      rpcCalls.push({ fn, params });
      return {
        data: {
          changed: true,
          transfer_id: 'tr-atomic-1',
          genset: {
            ...INITIAL_GENSETS[0],
            status: params.p_new_status,
            current_location: params.p_to_location,
          },
        },
        error: null,
      };
    },
    from: (table: string) => {
      if (table === 'genset_transfers') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: async () => ({
                  data: [
                    {
                      id: 'tr-1',
                      genset_id: 'gs-1',
                      from_location: 'BAR Well 1',
                      to_location: 'BAR Well 2',
                      from_status: 'active',
                      to_status: 'active',
                      reason: 'Backup swap',
                      moved_by: 'u-1',
                      moved_at: '2026-12-05T10:00:00Z',
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
          update: (payload: unknown) => {
            gensetTransfersUpdates.push(payload);
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      return {
        insert: () => ({ select: () => ({ single: async () => ({ data: null, error: null }) }) }),
        update: () => ({ eq: () => ({ select: () => ({ single: async () => ({ data: INITIAL_GENSETS[0], error: null }) }) }) }),
        delete: () => ({ eq: async () => ({ error: null }) }),
      };
    },
  }),
}));

function Harness() {
  const [gensets, setGensets] = useState<GensetRow[]>(INITIAL_GENSETS);
  return (
    <GensetsManager
      orgId="org-1"
      canEdit={true}
      tableReady={true}
      gensets={gensets}
      setGensets={setGensets}
      savedLocations={SAMPLE_LOCATIONS}
    />
  );
}

describe('GensetsManager', () => {
  beforeEach(() => {
    rpcCalls.length = 0;
    gensetTransfersUpdates.length = 0;
  });

  it('filters out non-hostable zones/inactive wells, clears site on under_repair, and relocates atomically via transfer_genset RPC', async () => {
    const user = userEvent.setup();
    render(<Harness />);

    const siteSelect = screen.getByLabelText('Assigned site') as HTMLSelectElement;
    const optionTexts = Array.from(siteSelect.options).map((o) => o.textContent ?? '');
    expect(optionTexts.some((t) => t.includes('BAR Phase 1'))).toBe(false);
    expect(optionTexts.some((t) => t.includes('PRR Well 2'))).toBe(false);
    expect(optionTexts.some((t) => t.includes('Pavia Plant (1/2 active)'))).toBe(true);

    // Facility-root occupancy disables sibling Pumphouse when parent Well is occupied
    const bar1PumphouseOpt = Array.from(siteSelect.options).find((o) => o.value === 'BAR Well 1 Pumphouse');
    expect(bar1PumphouseOpt?.disabled).toBe(true);

    // Switching register status away from Active disables and clears site select
    await user.selectOptions(screen.getByLabelText('Genset status'), 'under_repair');
    expect(siteSelect.disabled).toBe(true);
    expect(siteSelect.value).toBe('');

    // Open Move / Edit on GS-01 and relocate to BAR Well 2 with backdated effective timestamp & reason
    const gs1Card = screen.getByText('GS-01').closest('.card') as HTMLElement;
    await user.click(within(gs1Card).getByRole('button', { name: 'Move / Edit' }));

    await user.selectOptions(within(gs1Card).getByLabelText('Edit assigned site'), 'BAR Well 2');
    await user.type(within(gs1Card).getByLabelText('Effective date/time'), '2026-12-04T09:30');
    await user.type(within(gs1Card).getByLabelText('Transfer / status reason'), 'Backup swap');
    await user.click(within(gs1Card).getByRole('button', { name: 'Save changes' }));

    expect(rpcCalls).toHaveLength(1);
    expect(rpcCalls[0].fn).toBe('transfer_genset');
    expect(rpcCalls[0].params).toMatchObject({
      p_genset_id: 'gs-1',
      p_to_location: 'BAR Well 2',
      p_new_status: 'active',
      p_reason: 'Backup swap',
    });
    expect(typeof rpcCalls[0].params.p_effective_at).toBe('string');
    expect(gensetTransfersUpdates).toHaveLength(0);

    // History drawer automatically opened after transfer and shows reason
    expect(screen.getByText(/Relocation & Status History/i)).toBeInTheDocument();
    expect(screen.getByText(/\(Backup swap\)/)).toBeInTheDocument();
  });
});
