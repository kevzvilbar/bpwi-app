'use client';

import { useRouter } from 'next/navigation';
import { SegmentedTabs } from '@/components/ui';
import type { ActivitiesTabId } from '@/lib/navigation';

type Props = { personal: boolean } & (
  | { value: 'pressure' }
  | {
      value: ActivitiesTabId;
      onChange: (tab: ActivitiesTabId) => void;
      counts: Record<ActivitiesTabId, number>;
    }
);

export default function ActivitySections(props: Props) {
  const router = useRouter();
  function change(next: ActivitiesTabId | 'pressure') {
    if (next === props.value) return;
    if (props.value !== 'pressure' && next !== 'pressure') return props.onChange(next);

    // Keep the feed's date and operator filter, without reopening a one-time logger.
    const params = new URLSearchParams(window.location.search);
    params.delete('log');
    if (next === 'pressure' || next === 'monitor') params.delete('tab');
    else params.set('tab', next);
    const path = next === 'pressure' ? '/activities/pressure' : '/activities';
    router.push(params.size ? path + '?' + params.toString() : path);
  }

  function label(tab: ActivitiesTabId, title: string) {
    if (props.value === 'pressure') return title;
    return title + ' (' + props.counts[tab] + (tab === 'job-orders' ? ' open)' : ')');
  }

  return (
    <div className="mobile-scroll-tabs">
      <SegmentedTabs
        ariaLabel="Activity monitoring sections"
        value={props.value}
        onChange={change}
        items={[
          { id: 'monitor', label: label('monitor', props.personal ? 'My Logs' : 'Duty Feed') },
          { id: 'pressure', label: 'Pressure Monitor' },
          { id: 'routes', label: label('routes', 'Routes') },
          { id: 'job-orders', label: label('job-orders', 'Job Orders') },
          { id: 'handovers', label: label('handovers', 'Handovers') },
        ]}
      />
    </div>
  );
}
