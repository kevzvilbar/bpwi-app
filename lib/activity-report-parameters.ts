/**
 * Pure helpers to format `daily_activities.details` into form-matched labels/order
 * and to resolve verifier / reviewer attribution from `user_profiles`.
 *
 * Intentionally free of runtime `@/` path-alias imports so `node --test` can load it directly.
 */

import { formatActivityParameterRowsFromRegistry } from './activities/registry.ts';
import {
  cleanTrim,
  humanizeFallbackParameterKey,
  type ActivityParameterRow,
  type FormatActivityParameterOptions,
} from './activities/types.ts';

export type { ActivityParameterRow, FormatActivityParameterOptions };
export { humanizeFallbackParameterKey };

export interface ActivityProfileLookup {
  id: string;
  full_name: string | null;
  job_title?: string | null;
  role?: string | null;
}

export interface ActivityReviewerInfo {
  name: string;
  title: string | null;
  reviewedAt: string | null;
}

export interface ActivityResolvedReview extends ActivityReviewerInfo {
  action: 'verified' | 'flagged';
}

type VerifiableActivityLike = {
  status?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
};

/**
 * Resolves the verifier's name, job title, and verification timestamp ONLY when
 * `activity.status === 'verified'`. Flagged or submitted activities return null so
 * `Checked / Verified By` signature lines never show a flagger's name.
 */
export function resolveActivityVerifier(
  activity: VerifiableActivityLike | null | undefined,
  profilesById: ReadonlyMap<string, ActivityProfileLookup>,
): ActivityReviewerInfo | null {
  if (!activity || activity.status !== 'verified' || !activity.verified_by) return null;
  const prof = profilesById.get(activity.verified_by);
  const name = cleanTrim(prof?.full_name);
  if (!name) return null;
  return {
    name,
    title: cleanTrim(prof?.job_title) || null,
    reviewedAt: activity.verified_at ?? null,
  };
}

/**
 * Resolves reviewer attribution (`verified` or `flagged`) for feed cards and badges.
 */
export function resolveActivityReviewer(
  activity: VerifiableActivityLike | null | undefined,
  profilesById: ReadonlyMap<string, ActivityProfileLookup>,
): ActivityResolvedReview | null {
  if (!activity || (activity.status !== 'verified' && activity.status !== 'flagged') || !activity.verified_by) {
    return null;
  }
  const prof = profilesById.get(activity.verified_by);
  const name = cleanTrim(prof?.full_name);
  if (!name) return null;
  return {
    action: activity.status,
    name,
    title: cleanTrim(prof?.job_title) || null,
    reviewedAt: activity.verified_at ?? null,
  };
}

/**
 * Formats an activity's `details` JSONB object into ordered, human-readable rows
 * matching the exact field descriptions asked in each activity input form.
 */
export function formatActivityParameterRows(
  activityType: string,
  details: Record<string, unknown> | null | undefined,
  opts?: FormatActivityParameterOptions,
): ActivityParameterRow[] {
  return formatActivityParameterRowsFromRegistry(activityType, details, opts);
}
