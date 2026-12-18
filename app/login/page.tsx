'use client';

import { Suspense, useEffect, useState } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { getErrorMessage } from '@/lib/error-utils';
import { isPublicSignupEnabled } from '@/lib/signup-policy';
import { AlertBanner, SegmentedTabs } from '@/components/ui';

function PasswordField({ label, value, onChange, current, loading, onForgot }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  current?: boolean;
  loading: boolean;
  onForgot?: () => void;
}) {
  const [shown, setShown] = useState(false);
  const id = label === 'Confirm password' ? 'confirm-password' : 'password';
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="login-field">
      <div className="login-label-row">
        <label htmlFor={id}>{label}</label>
        {onForgot && <button type="button" className="btn-link" disabled={loading} onClick={onForgot}>Forgot password?</button>}
      </div>
      <div className="login-password">
        <input
          id={id}
          className="input"
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={e => onChange(e.target.value)}
          autoComplete={current ? 'current-password' : 'new-password'}
          minLength={current ? 6 : 12}
          aria-describedby={!current ? 'password-rule' : undefined}
          required
          disabled={loading}
        />
        <button type="button" className="login-reveal" aria-label={(shown ? 'Hide ' : 'Show ') + (id === 'confirm-password' ? 'confirmation' : label.toLowerCase())}
          aria-controls={id} onClick={() => setShown(!shown)}>
          <Icon size={19} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function LoginForm() {
  const params = useSearchParams();
  const urlError = params.get('error');
  const { isConfigured } = getSupabaseEnv();
  const publicSignupEnabled = isPublicSignupEnabled(process.env.NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP);

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'reset'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    localStorage.removeItem('bpwi-last-sync');
    navigator.serviceWorker?.controller?.postMessage('CLEAR_CACHE');
    if ('caches' in window) {
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => {});
    }
    if (!isConfigured) return;
    const sb = supabaseBrowser();
    const {
      data: { subscription },
    } = sb.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setMode('reset');
        setErr('');
        setInfo('Enter a new password for your account.');
      }
    });
    return () => subscription.unsubscribe();
  }, [isConfigured]);

  const configWarning =
    !isConfigured || urlError === 'missing_config'
      ? 'Sign-in service is currently unavailable. Please contact your administrator.'
      : urlError === 'auth_error'
        ? 'Unable to verify your session. Please sign in again.'
        : '';

  function switchMode(next: 'signin' | 'signup' | 'forgot' | 'reset') {
    setMode(next === 'signup' && !publicSignupEnabled ? 'signin' : next);
    setErr('');
    setInfo('');
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    setInfo('');

    if ((mode === 'signup' || mode === 'reset') && password.length < 12) {
      setErr('Password must be at least 12 characters.');
      return;
    }

    if ((mode === 'signup' || mode === 'reset') && password !== confirmPassword) {
      setErr('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const sb = supabaseBrowser();
      if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) {
          setErr(error.message);
          setLoading(false);
          return;
        }
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intentional full page reload to refresh auth cookies & RSC state
        window.location.href = '/';
      } else if (mode === 'forgot') {
        const { error } = await sb.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/login`,
        });
        if (error) {
          setErr(error.message);
          setLoading(false);
          return;
        }
        setInfo('Password reset link sent! Check your email inbox.');
        setLoading(false);
      } else if (mode === 'reset') {
        const { error } = await sb.auth.updateUser({ password });
        if (error) {
          setErr(error.message);
          setLoading(false);
          return;
        }
        setInfo('Password updated! Redirecting…');
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intentional full page reload to refresh auth cookies & RSC state
        window.location.href = '/';
      } else {
        if (!publicSignupEnabled) {
          setErr('Public self sign-up is disabled. Ask an administrator for an account invitation.');
          setLoading(false);
          return;
        }
        const { data, error } = await sb.auth.signUp({
          email,
          password,
          options: {
            data: fullName.trim() ? { full_name: fullName.trim() } : undefined,
          },
        });
        if (error) {
          setErr(error.message);
          setLoading(false);
          return;
        }
        if (data.session) {
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intentional full page reload to refresh auth cookies & RSC state
          window.location.href = '/';
          return;
        }
        setInfo('Account created! Check your email if confirmation is required — an administrator will match your name on the employee list and approve your access.');
        setMode('signin');
        setPassword('');
        setConfirmPassword('');
        setLoading(false);
      }
    } catch (e: unknown) {
      const fallback =
        mode === 'signin'
          ? 'Sign in failed'
          : mode === 'forgot'
            ? 'Could not send reset email'
            : mode === 'reset'
              ? 'Could not update password'
              : 'Sign up failed';
      setErr(getErrorMessage(e, fallback));
      setLoading(false);
    }
  }

  return (
    <div className="login-shell">
      <div className="login-panel">
        <header className="login-brand">
          <div className="login-company">
            <Image src="/bpwi-logo.svg" alt="" width={64} height={48} unoptimized />
            BP Waterworks, Inc.
          </div>
          <h1>Plant Operations Schedule</h1>
        </header>
        <div className="login-card">
          <h2>{mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Reset password' : 'New password'}</h2>
          <p className="login-intro">
            {mode === 'signin'
              ? 'Sign in to manage schedules, field activity logs, maintenance, and job orders.'
              : mode === 'signup'
                ? 'Use your work email to request access.'
                : mode === 'forgot'
                  ? 'Enter your email address to receive a password reset link.'
                  : 'Choose a new password for your account.'}
          </p>

          {(mode === 'signin' || mode === 'signup') ? (
            publicSignupEnabled ? (
              <SegmentedTabs
                ariaLabel="Authentication mode"
                fullWidth
                value={mode}
                onChange={switchMode}
                items={[
                  { id: 'signin', label: 'Sign in' },
                  { id: 'signup', label: 'Sign up' },
                ]}
                className="login-mode-tabs"
              />
            ) : null
          ) : (
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="login-back btn-link"
            >
              ← Back to Sign in
            </button>
          )}

          {configWarning && (
            <div className="u-margin-bottom-14px">
              <AlertBanner tone="danger">
                <div>{configWarning}</div>
                {(!isConfigured || urlError === 'missing_config') && (
                  <details className="login-setup">
                    <summary>Administrator setup details</summary>
                    <div className="u-margin-top-4px">
                      Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> (or{' '}
                      <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>) in Vercel / <code>.env.local</code>, then redeploy.
                    </div>
                  </details>
                )}
              </AlertBanner>
            </div>
          )}

          {info && (
            <div className="u-margin-bottom-14px">
              <AlertBanner tone="ok">{info}</AlertBanner>
            </div>
          )}

          <form onSubmit={submit} className="login-form">
            {mode === 'signup' && (
              <label className="login-field">
                Full name
                <input
                  className="input"
                  type="text"
                  placeholder="Juan Dela Cruz"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  autoComplete="name"
                  required
                  disabled={loading}
                />
                <span className="login-help">
                  Enter your full name as listed on the employee roster so an admin can validate and approve your account.
                </span>
              </label>
            )}
            {mode !== 'reset' && (
              <label className="login-field">
                Email
                <input
                  className="input"
                  type="email"
                  placeholder="operator@bpwaterworks.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                  disabled={loading}
                />
              </label>
            )}
            {mode !== 'forgot' && (
              <PasswordField key={mode} label={mode === 'reset' ? 'New password' : 'Password'}
                value={password} onChange={setPassword} current={mode === 'signin'} loading={loading}
                onForgot={mode === 'signin' ? () => switchMode('forgot') : undefined} />
            )}
            {(mode === 'signup' || mode === 'reset') && (
              <>
                <span id="password-rule" className="login-help">Minimum 12 characters.</span>
                <PasswordField label="Confirm password" value={confirmPassword} onChange={setConfirmPassword} loading={loading} />
              </>
            )}
            <button
              className="btn btn-primary login-submit"
              type="submit"
              disabled={loading || !isConfigured}
            >
              {loading
                ? mode === 'signin'
                  ? 'Signing in…'
                  : mode === 'forgot'
                    ? 'Sending link…'
                    : mode === 'reset'
                      ? 'Updating password…'
                      : 'Creating account…'
                : mode === 'signin'
                  ? 'Sign in'
                  : mode === 'forgot'
                    ? 'Send reset link'
                    : mode === 'reset'
                      ? 'Update password'
                      : 'Create account'}
              {!loading && <ArrowRight size={18} aria-hidden="true" />}
            </button>
            {err && (
              <p role="alert" className="login-error">
                {err}
              </p>
            )}
          </form>
          <footer className="login-notice">
            {!publicSignupEnabled && mode === 'signin' && (
              <p><LockKeyhole size={16} aria-hidden="true" />Invite-only access: contact a BP Waterworks administrator for an account.</p>
            )}
            <details>
              <summary>
                Data privacy &amp; photo retention notice
              </summary>
              <p>Internal BP Waterworks, Inc. operations platform. Access and logs are governed by company data privacy policy.
                Account details, shift/activity logs, and the GPS location of field activity logs are processed for utility dispatch and audit under the Data Privacy Act (RA 10173). Field photos expire after 30 days (180 days for meter tests and leak repairs, up to 365 days when held).
              </p>
            </details>
          </footer>
        </div>
      </div>
    </div>
  );
}

export default function Login() {
  return (
    <Suspense fallback={<div className="login-shell">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}
