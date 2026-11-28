'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input } from '@gtour/ui';
import { apiClient, getApiErrorMessage } from '@gtour/utils';
import { AuthPanel } from '@/components/AuthPanel';

/**
 * Sets a new password from the emailed reset link.
 *
 * The token stays in the URL rather than in state so a reload of a failed attempt
 * still has it; validation happens on the server and its message is shown as-is,
 * because it is the only thing that knows the concrete rule that failed.
 */
export default function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Use at least 8 characters for your new password.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await apiClient.post('/auth/reset-password', {
        token,
        password,
        confirm_password: confirm,
      });
      setDone(true);
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthPanel
        eyebrow="Account recovery"
        title="This link is incomplete"
        description="A reset link needs its token. Open the newest email we sent, or request a new link."
      >
        <Link
          href="/forgot-password"
          className="flex min-h-[3rem] w-full items-center justify-center rounded-pill bg-sea-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-sea-700"
        >
          Request a new reset link
        </Link>
      </AuthPanel>
    );
  }

  if (done) {
    return (
      <AuthPanel
        eyebrow="Password updated"
        title="You can sign in now"
        description="For safety, every other reset link for this account has been cancelled."
      >
        <Button size="lg" className="w-full" onClick={() => router.push('/login')}>
          Continue to sign in
        </Button>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel
      eyebrow="Account recovery"
      title="Choose a new password"
      description="Pick something you have not used before. Eight characters or more."
      footer={
        <>
          Changed your mind?{' '}
          <Link
            href="/login"
            className="font-semibold text-sea-600 underline decoration-sea-300 underline-offset-4"
          >
            Back to sign in
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div role="alert" className="rounded-2xl border border-terracotta-200 bg-terracotta-50 px-4 py-3 text-sm text-terracotta-700">
            {error}
          </div>
        ) : null}

        <Field label="New password" htmlFor="reset-password" hint="At least 8 characters.">
          <div className="relative">
            <Input
              id="reset-password"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="bg-white pr-16"
              required
            />
            <button
              type="button"
              onClick={() => setShow((value) => !value)}
              aria-pressed={show}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-pill px-2.5 py-1 text-xs font-semibold text-ink-500 transition-all hover:bg-sand-100 hover:text-sea-700"
            >
              {show ? 'Hide' : 'Show'}
            </button>
          </div>
        </Field>

        <Field label="Confirm new password" htmlFor="reset-confirm">
          <Input
            id="reset-confirm"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            className="bg-white"
            required
          />
        </Field>

        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={busy || !password || !confirm}
        >
          {busy ? 'Updating...' : 'Update password'}
        </Button>
      </form>
    </AuthPanel>
  );
}
