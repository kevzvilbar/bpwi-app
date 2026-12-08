import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isPublicSignupEnabled } from '../signup-policy.ts';

describe('isPublicSignupEnabled (fail-closed sign-up policy)', () => {
  it('is closed when the variable is missing or empty', () => {
    assert.equal(isPublicSignupEnabled(undefined), false);
    assert.equal(isPublicSignupEnabled(''), false);
    assert.equal(isPublicSignupEnabled('   '), false);
  });

  it('is closed for false and for typos or unexpected values', () => {
    for (const v of ['false', 'FALSE', '0', 'no', 'ture', 'enabled', '1']) {
      assert.equal(isPublicSignupEnabled(v), false, v);
    }
  });

  it('opens only for an explicit true (case/whitespace tolerant)', () => {
    assert.equal(isPublicSignupEnabled('true'), true);
    assert.equal(isPublicSignupEnabled(' TRUE '), true);
  });

  it('the login page uses the helper with a literal process.env access and .env.example ships it closed', () => {
    const login = fs.readFileSync(path.resolve('app/login/page.tsx'), 'utf8');
    assert.match(login, /isPublicSignupEnabled\(process\.env\.NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP\)/);
    const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');
    assert.match(envExample, /^NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP=false$/m);
  });
});
