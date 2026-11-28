'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ButtonLink, Field, Input } from '@gtour/ui';
import { apiClient, getApiErrorMessage } from '@gtour/utils';
import { AuthPanel } from '@/components/AuthPanel';

type State = 'verifying' | 'verified' | 'invalid';

/**
 * Landing page for the emailed verification link.
 *
 * The token is consumed automatically when it arrives in the URL, because an
 * email link that requires a second click to do anything is a link people close.
 * If it is missing or rejected the page falls back to a form so the visitor can
 * paste it or ask for a fresh one.
 */
export default function VerifyEmailClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const emailParam = searchParams.get('email') ?? '';

  const [state, setState] = useState<State>(token ? 'verifying' : 'invalid');
  const [message, setMessage] = useState<string | null>(null);
  const [email, setEmail] = useState(emailParam);
  const [manualToken, setManualToken] = useState('');
  const [resent, setResent] = useState(false);
  const [busy, setBusy] = useState(false);

  // React strict mode mounts effects twice in development; without this the
  // single-use token would be consumed and then reported as already used.
  const attempted = useRef(false);

  const verify = useCallback(
    async (value: string) => {
      setBusy(true);
      setMessage(null);
      try {
        const { data } = await apiClient.post<{ data: { email: string } }>(
          '/auth/verify-email',
          { token: value },
        );
        setEmail(data.data.email);
        setState('verified');
      } catch (error) {
        setState('invalid');
        setMessage(getApiErrorMessage(error));
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!token || attempted.current) return;
    attempted.current = true;
    void verify(token);
  }, [token, verify]);

  async function resend() {
    setBusy(true);
    setMessage(null);
    try {
      await apiClient.post('/auth/resend-verification', { email: email.trim() });
      setResent(true);
    } catch (error) {
      setMessage(getApiErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (state === 'verifying') {
    return (
      <AuthPanel
        eyebrow="Almost there"
        title="Verifying your email"
        description="Hang on while we confirm the link."
      >
        <div className="flex items-center justify-center gap-3 py-6 text-sm font-medium text-ink-600">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-sea-200 border-t-sea-600" />
          Confirming your link...
        </div>
      </AuthPanel>
    );
  }

  if (state === 'verified') {
    return (
      <AuthPanel
        eyebrow="Account active"
        title="Your email is verified"
        description={`${email || 'Your account'} is ready. Sign in to start planning.`}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5">
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">
              ✓
            </span>
            <p className="text-sm leading-relaxed text-emerald-800">
              Welcome to GTour. Your bookings, payments and notifications all appear under your
              account from now on.
            </p>
          </div>
          <Button size="lg" className="w-full" onClick={() => router.push('/login')}>
            Continue to sign in
          </Button>
        </div>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel
      eyebrow="One more step"
      title="Verify your email"
      description="Open the link from your email, or paste it here and we will finish the job."
      footer={
        <>
          Not sure?{' '}
          <Link
            href="/login"
            className="font-semibold text-sea-600 underline decoration-sea-300 underline-offset-4"
          >
            Back to sign in
          </Link>
        </>
      }
    >
      <div className="space-y-5">
        {message ? (
          <div role="alert" className="rounded-2xl border border-terracotta-200 bg-terracotta-50 px-4 py-3 text-sm text-terracotta-700">
            {message}
          </div>
        ) : null}

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void verify(manualToken.trim());
          }}
        >
          <Field
            label="Verification link or code"
            htmlFor="verify-token"
            hint="Paste the whole link, or just the code from the address bar."
          >
            <Input
              id="verify-token"
              value={manualToken}
              onChange={(event) => setManualToken(event.target.value)}
              placeholder="https://.../verify-email?token=..."
              className="bg-white"
            />
          </Field>
          <Button type="submit" size="lg" className="w-full" disabled={busy || !manualToken.trim()}>
            {busy ? 'Verifying...' : 'Verify email'}
          </Button>
        </form>

        <div className="space-y-3 rounded-2xl bg-sand-50 p-4">
          <p className="text-sm font-semibold text-ink-800">Did not get the email?</p>
          <Field label="Email address" htmlFor="verify-email">
            <Input
              id="verify-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className="bg-white"
            />
          </Field>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            onClick={() => void resend()}
            disabled={busy || !email.trim()}
          >
            {busy ? 'Sending...' : 'Send a new link'}
          </Button>
          {resent ? (
            <p className="text-xs font-medium text-sea-700">
              Sent. Check your inbox and spam folder.
            </p>
          ) : null}
        </div>

        <ButtonLink href="/register" variant="ghost" className="w-full">
          Create a different account
        </ButtonLink>
      </div>
    </AuthPanel>
  );
}
