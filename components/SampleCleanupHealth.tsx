'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { fetchSampleCleanupHealth } from '@/lib/activity-ops-api';
import { describeSampleCleanupHealth } from '@/lib/sample-logs';
import { AlertBanner } from '@/components/ui/AlertBanner';

/**
 * Admin-only. Warns when 24h sample logs are not being deleted (pg_cron or the cron secret is missing),
 * so expired samples can never pile up silently. Renders nothing while healthy or on any lookup error.
 */
export default function SampleCleanupHealth() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const data = await fetchSampleCleanupHealth(supabaseBrowser);
      if (!active || !data) return;
      setMessage(describeSampleCleanupHealth(data));
    })();
    return () => {
      active = false;
    };
  }, []);

  if (!message) return null;
  return (
    <AlertBanner tone="warn" onDismiss={() => setMessage(null)}>
      <b>Sample cleanup needs attention.</b> {message}
    </AlertBanner>
  );
}
