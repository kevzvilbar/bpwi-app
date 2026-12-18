import { ChevronRight, ClipboardList, FileCheck2, Gauge, TriangleAlert, UserRound } from 'lucide-react';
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
    { icon: ClipboardList, href: '/requests', label: 'Change requests', count: profile.canApprove ? profile.pendingRequestsCount : 0 },
    { icon: FileCheck2, href: '/reports?tab=inbox', label: 'Submitted reports', count: profile.canVerifyActivity ? profile.pendingReportsCount : 0 },
    { icon: TriangleAlert, href: '/incidents', label: 'Submitted incidents', count: profile.pendingIncidentsCount },
    { icon: Gauge, href: '/pavia-plant', label: 'Open meter remarks', count: profile.pendingPaviaRemarksCount },
    { icon: UserRound, href: '/operators?tab=users', label: 'Inactive accounts', count: profile.isAdmin ? profile.pendingUsersCount : 0 },
  ].filter(item => item.count > 0);

  if (!links.length) return null;
  return (
    <nav className="no-print roster-review-links" aria-label="Pending work">
      <strong>Pending work</strong>
      <div className="roster-queues">
        {links.map(({ icon: Icon, href, label, count }) => (
          <Link key={href} href={href} className="roster-queue">
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span> <b>{count}</b>
            <ChevronRight className="roster-queue-chevron" size={16} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </nav>
  );
}
