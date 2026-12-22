import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveMutationGuard } from '../e2e-guard.ts';

const base = {
  E2E_ALLOW_MUTATIONS: 'true',
  E2E_STAGING_PROJECT_REF: 'abcdstaging',
  NEXT_PUBLIC_SUPABASE_URL: 'https://abcdstaging.supabase.co',
};

describe('resolveMutationGuard', () => {
  it('allows mutations only when the URL host matches the declared staging ref', () => {
    assert.equal(resolveMutationGuard(base).allowed, true);
  });

  it('refuses when E2E_ALLOW_MUTATIONS is not exactly true', () => {
    assert.equal(resolveMutationGuard({ ...base, E2E_ALLOW_MUTATIONS: 'yes' }).allowed, false);
    assert.equal(resolveMutationGuard({ ...base, E2E_ALLOW_MUTATIONS: undefined }).allowed, false);
  });

  it('refuses when no staging ref is declared', () => {
    const g = resolveMutationGuard({ ...base, E2E_STAGING_PROJECT_REF: '  ' });
    assert.equal(g.allowed, false);
    assert.match(g.reason, /E2E_STAGING_PROJECT_REF/);
  });

  it('refuses a production project even with mutations enabled', () => {
    const g = resolveMutationGuard({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'https://prodprojectref.supabase.co' });
    assert.equal(g.allowed, false);
    assert.match(g.reason, /non-staging/);
  });

  it('does not match a ref that is only a prefix of another project name', () => {
    const g = resolveMutationGuard({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'https://abcdstaging-prod.supabase.co' });
    assert.equal(g.allowed, false);
  });

  it('rejects a staging label under another domain', () => {
    assert.equal(resolveMutationGuard({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'https://abcdstaging.example.org' }).allowed, false);
  });

  it('does not match when the ref appears only in a different position of the host', () => {
    const g = resolveMutationGuard({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'https://evil.example/abcdstaging.supabase.co' });
    assert.equal(g.allowed, false);
  });

  it('refuses a missing or invalid URL', () => {
    assert.equal(resolveMutationGuard({ ...base, NEXT_PUBLIC_SUPABASE_URL: undefined }).allowed, false);
    assert.equal(resolveMutationGuard({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'not a url' }).allowed, false);
  });

  it('supports a local Supabase stack by exact host', () => {
    const g = resolveMutationGuard({
      E2E_ALLOW_MUTATIONS: 'true',
      E2E_STAGING_PROJECT_REF: '127.0.0.1',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    });
    assert.equal(g.allowed, true);
  });

  it('is case-insensitive for the ref and host', () => {
    assert.equal(resolveMutationGuard({ ...base, E2E_STAGING_PROJECT_REF: 'ABCDSTAGING' }).allowed, true);
  });
});
