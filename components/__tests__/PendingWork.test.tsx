import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import PendingWork from '@/components/PendingWork';

const profile = {
  isAdmin: false, canApprove: false, canVerifyActivity: true,
  pendingRequestsCount: 2, pendingUsersCount: 0, pendingReportsCount: 0,
  pendingIncidentsCount: 0, pendingPaviaRemarksCount: 0,
};

it('keeps the roster clear when only personal drafts or requests exist', () => {
  render(<PendingWork profile={profile} />);
  expect(screen.queryByRole('navigation')).toBeNull();
});

it('keeps all pending work links free of decorative icons', () => {
  render(<PendingWork profile={{
    ...profile, isAdmin: true, canApprove: true, pendingUsersCount: 1,
    pendingReportsCount: 3, pendingIncidentsCount: 4, pendingPaviaRemarksCount: 5,
  }} />);
  const nav = screen.getByRole('navigation', { name: 'Pending work' });
  expect(nav.querySelector('svg')).toBeNull();
  expect(screen.getAllByRole('link')).toHaveLength(5);
  expect(screen.getByRole('link', { name: 'Open meter remarks 5' })).toHaveAttribute('href', '/pavia-plant');
});

it('links a head directly to submitted reports without exposing setup or personal drafts', () => {
  render(<PendingWork profile={{ ...profile, pendingReportsCount: 4, pendingUsersCount: 1 }} />);
  expect(screen.getByRole('link')).toHaveAttribute('href', '/reports?tab=inbox');
  expect(screen.getByRole('link')).toHaveAccessibleName('Submitted reports 4');
});

it('shows only nonempty queues and takes administrators directly to users', () => {
  render(<PendingWork profile={{ ...profile, isAdmin: true, canApprove: true, pendingUsersCount: 1 }} />);
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Change requests 2' })).toHaveAttribute('href', '/requests');
  expect(screen.getByRole('link', { name: 'Inactive accounts 1' })).toHaveAttribute('href', '/operators?tab=users');
});
