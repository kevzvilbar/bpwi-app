-- 067: Restore per-operator read scope on job_orders.
--
-- Migration 013 limited operator reads to job orders that are unassigned, assigned to the caller's operator
-- record, or created by the caller (admin/scheduler/manager read everything). Migration 034 re-created the
-- "job_orders read" policy for sample-log visibility WITHOUT that clause, and 042 (viewer exclusion) built on 034's
-- version, so every operator in the organization could read every job order, including customer account numbers
-- and customer names, not only the ones dispatched to them. The UI (command palette, field logger) still filters by
-- assignment, which hid the gap; RLS is the authority, so enforce it there.
--
-- Final read rule:
--   * organization_id = current_org()                         (unchanged)
--   * role in admin / scheduler / manager / operator          (viewer stays excluded, from 042)
--   * admin / scheduler / manager read all; operators read only unassigned, own-assigned or self-created rows (013)
--   * sample rows stay visible only to their creator and admins while unexpired (034)
-- Idempotent: safe to re-run.

drop policy if exists "job_orders read" on job_orders;
create policy "job_orders read" on job_orders
  for select using (
    organization_id = current_org()
    and current_role_name() in ('admin', 'scheduler', 'manager', 'operator')
    and (
      current_role_name() in ('admin', 'scheduler', 'manager')
      or created_by = auth.uid()
      or cardinality(assigned_operator_ids) = 0
      or (current_operator_id() is not null and current_operator_id() = any(assigned_operator_ids))
    )
    and (
      not is_sample
      or (sample_expires_at > now() and (created_by = auth.uid() or current_role_name() = 'admin'))
    )
  );
