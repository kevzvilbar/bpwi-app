import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChangeRequestItem } from './profile.ts';
import {
  clearDraftItemsForCells,
  persistDirectShiftChanges,
  persistDirectStandbyChanges,
  replaceProposedDraftItems,
  type ProposedChangeInput,
  type Row,
  type Standby,
} from './roster-helpers.ts';

export type RosterApiClientFactory = () => SupabaseClient;

export async function createDraftChangeRequest(
  getClient: RosterApiClientFactory,
  opts: { orgId: string; userId: string; month: string },
): Promise<{ id: string | null; error: string | null }> {
  const { data, error } = await getClient()
    .from('change_requests')
    .insert({
      organization_id: opts.orgId,
      requester_id: opts.userId,
      status: 'draft',
      title: `Schedule Proposal for ${opts.month}`,
    })
    .select('id')
    .single();
  if (error || !data) {
    return { id: null, error: error?.message ?? 'Could not create draft request' };
  }
  return { id: (data as { id: string }).id, error: null };
}

export async function clearRosterDraftItemsForCells(
  getClient: RosterApiClientFactory,
  requestId: string,
  items: ChangeRequestItem[],
  cells: { opId: string; date: string }[],
): Promise<ChangeRequestItem[]> {
  return clearDraftItemsForCells(getClient(), requestId, items, cells);
}

export async function replaceRosterProposedDraftItems(
  getClient: RosterApiClientFactory,
  requestId: string,
  orgId: string,
  items: ProposedChangeInput[],
): Promise<ChangeRequestItem[]> {
  return replaceProposedDraftItems(getClient(), requestId, orgId, items);
}

export async function submitChangeRequestRpc(
  getClient: RosterApiClientFactory,
  requestId: string,
  note: string | null,
): Promise<{ error: string | null }> {
  const { error } = await getClient().rpc('submit_change_request', {
    p_request_id: requestId,
    p_note: note,
  });
  return { error: error ? error.message : null };
}

export async function discardChangeRequest(
  getClient: RosterApiClientFactory,
  requestId: string,
): Promise<{ error: string | null }> {
  const { error } = await getClient().from('change_requests').delete().eq('id', requestId);
  return { error: error ? error.message : null };
}

export async function persistDirectRosterShiftChanges(
  getClient: RosterApiClientFactory,
  orgId: string,
  upserts: Row[],
  deletes: { opId: string; date: string }[],
): Promise<string> {
  return persistDirectShiftChanges(getClient(), orgId, upserts, deletes);
}

export async function persistDirectRosterStandbyChanges(
  getClient: RosterApiClientFactory,
  orgId: string,
  upserts: Standby[],
  deletes: { opId: string; date: string }[],
): Promise<string> {
  return persistDirectStandbyChanges(getClient(), orgId, upserts, deletes);
}
