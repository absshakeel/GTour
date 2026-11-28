'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input } from '@gtour/ui';
import { apiClient, getApiErrorMessage } from '@gtour/utils';
import { AuthPanel } from '@/components/AuthPanel';

/**
 * Requests a reset link.
 *
 * The API answers the same way for known and unknown addresses, so this page
 * cannot and must not say whether an account exists — it only ever confirms that
 * a link was sent "if the address has an account".
 */
export default function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiClient.post('/auth/forgot-password', { email: email.trim() });
      setSent(true);
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPanel
      eyebrow="Account recovery"
      title="Reset your password"
      description="Enter the email on your account and we will send a link that works for one hour."
      footer={
        <>
          Remembered it?{' '}
          <Link
            href="/login"
            className="font-semibold text-sea-600 underline decoration-sea-300 underline-offset-4"
          >
            Back to sign in
          </Link>
        </>
      }
    >
      {sent ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-sea-200 bg-sea-50 px-4 py-3.5">
            <p className="text-sm font-semibold text-sea-800">Check your inbox</p>
            <p className="mt-1 text-sm leading-relaxed text-sea-700">
              If <span className="font-semibold">{email.trim()}</span> has a GTour account, a reset
              link is on its way. It expires in one hour and can only be used once.
            </p>
          </div>
          <Button variant="outline" className="w-full" onClick={() => setSent(false)}>
            Use a different email
          </Button>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit} noValidate>
          {error ? (
            <div role="alert" className="rounded-2xl border border-terracotta-200 bg-terracotta-50 px-4 py-3 text-sm text-terracotta-700">
              {error}
            </div>
          ) : null}

          <Field label="Email address" htmlFor="forgot-email">
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="bg-white"
              required
            />
          </Field>

          <Button type="submit" size="lg" className="w-full" disabled={busy || !email.trim()}>
            {busy ? 'Sending...' : 'Send reset link'}
          </Button>
        </form>
      )}
    </AuthPanel>
  );
}
