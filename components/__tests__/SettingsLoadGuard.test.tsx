import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SetupSignupDomainsCard } from '@/components/setup/SetupSignupDomainsCard';
import { saveOrgAllowedSignupDomains } from '@/lib/browser/setup-api';

vi.mock('@/lib/browser/setup-api', () => ({ saveOrgAllowedSignupDomains: vi.fn() }));

describe('settings forms after a failed load', () => {
  it('does not allow saving a blank domain allowlist over the real one', () => {
    render(<SetupSignupDomainsCard orgId="org-1" loadFailed />);
    const button = screen.getByRole('button', { name: 'Save domains' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(saveOrgAllowedSignupDomains).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('saving is off');
  });
});
