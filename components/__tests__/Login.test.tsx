import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import Login from '@/app/login/page';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => ({ isConfigured: true }) }));
vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({ auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }) } }),
}));

afterEach(() => vi.unstubAllEnvs());

it('masks the password again after the user visits password recovery', async () => {
  vi.stubEnv('NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP', 'false');
  const user = userEvent.setup();
  render(<Login />);
  const password = screen.getByLabelText('Password');
  expect(password).toHaveAttribute('type', 'password');
  await user.click(screen.getByRole('button', { name: 'Show password' }));
  expect(password).toHaveAttribute('type', 'text');
  await user.click(screen.getByRole('button', { name: 'Forgot password?' }));
  expect(screen.getByRole('button', { name: 'Send reset link' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Back to Sign in/ }));
  expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  expect(screen.queryByRole('tab', { name: 'Sign up' })).toBeNull();
});

it('keeps the sign-up confirmation independently masked and linked to the password rule', async () => {
  vi.stubEnv('NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP', 'true');
  const user = userEvent.setup();
  render(<Login />);
  await user.click(screen.getByRole('tab', { name: 'Sign up' }));
  await user.click(screen.getByRole('button', { name: 'Show password' }));
  expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
  const confirm = screen.getByLabelText('Confirm password');
  expect(confirm).toHaveAttribute('type', 'password');
  expect(confirm).toHaveAccessibleDescription('Minimum 12 characters.');
  await user.click(screen.getByRole('button', { name: 'Show confirmation' }));
  expect(confirm).toHaveAttribute('type', 'text');
});
