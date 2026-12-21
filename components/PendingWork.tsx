import Link from 'next/link';
import type { getProfile } from '@/lib/profile';

type ReviewSummary = Pick<Awaited<ReturnType<typeof getProfile>>,
  'isAdmin' | 'canApprove' | 'canVerifyActivity' | 'pendingRequestsCount' | 'pendingUsersCount' |
  'pendingReportsCount' | 'pendingIncidentsCount' | 'pendingPaviaRemarksCount'
>;

export default function PendingWork({ profile }: { profile: ReviewSummary }) {
  // A manager without approval rights sees a count that includes personal drafts.
  // Those drafts belong in the roster editor and are absent from the approval inbox.
  const links = [
    { href: '/requests', label: 'Change requests', count: profile.canApprove ? profile.pendingRequestsCount : 0 },
    { href: '/reports?tab=inbox', label: 'Submitted reports', count: profile.canVerifyActivity ? profile.pendingReportsCount : 0 },
    { href: '/incidents', label: 'Submitted incidents', count: profile.pendingIncidentsCount },
    { href: '/pavia-plant', label: 'Open meter remarks', count: profile.pendingPaviaRemarksCount },
    { href: '/operators?tab=users', label: 'Inactive accounts', count: profile.isAdmin ? profile.pendingUsersCount : 0 },
  ].filter(item => item.count > 0);

  if (!links.length) return null;
  return (
    <nav className="no-print roster-review-links" aria-label="Pending work">
      <strong>Pending work</strong>
      <div className="roster-queues">
        {links.map(({ href, label, count }) => (
          <Link key={href} href={href} className="roster-queue">
            <span>{label}</span> <b>{count}</b>
          </Link>
        ))}
      </div>
    </nav>
  );
}
