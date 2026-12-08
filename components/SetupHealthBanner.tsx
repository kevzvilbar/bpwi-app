'use client';

import { useEffect, useState } from 'react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import type { SetupIssue } from '@/lib/setup-health';

/**
 * Admin-only. Shows incomplete migrations and risky server configuration so "setup incomplete" is
 * distinguishable from "feature broken". Renders nothing while healthy or on any lookup error.
 */
export default function SetupHealthBanner() {
  const [issues, setIssues] = useState<SetupIssue[]>([]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/admin/setup-health', { cache: 'no-store' });
        if (!active || !res.ok) return;
        const body = (await res.json()) as { issues?: SetupIssue[] };
        if (active && Array.isArray(body.issues)) setIssues(body.issues);
      } catch {
        /* offline or transient failure: stay silent */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (issues.length === 0) return null;
  const hasError = issues.some((i) => i.severity === 'error');
  return (
    <AlertBanner tone={hasError ? 'danger' : 'warn'} onDismiss={() => setIssues([])}>
      <b>Setup needs attention.</b>
      <ul>
        {issues.map((i) => (
          <li key={`${i.area}:${i.message}`}>{i.message}</li>
        ))}
      </ul>
    </AlertBanner>
  );
}
