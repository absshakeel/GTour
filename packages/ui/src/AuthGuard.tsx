'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  consumeHandoffToken,
  clearSession,
  readToken,
  readUser,
  saveSession,
  SESSION_EVENT,
} from '@gtour/utils';
import { apiClient } from '@gtour/utils';
import type { AuthUserDto } from '@gtour/utils';

export default function AuthGuard({
  children,
  requireAdmin = false,
  roles,
}: {
  children: React.ReactNode;
  requireAdmin?: boolean;
  /**
   * Optional allow-list of roles. A signed-in user whose role is not listed is
   * redirected to `/dashboard`. This mirrors the server's `authorize` middleware
   * — the API still enforces authorization on every request.
   */
  roles?: string[];
}) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AuthUserDto | null>(null);

  const roleKey = roles ? roles.join(',') : '';

  useEffect(() => {
    const check = () => {
      const token = readToken();
      const current = readUser();
      if (!token || !current) {
        router.replace('/login');
        return;
      }
      if (requireAdmin && current.role !== 'admin') {
        router.replace('/dashboard');
        return;
      }
      const allowed = roleKey ? roleKey.split(',') : null;
      if (allowed && !allowed.includes(current.role)) {
        router.replace('/dashboard');
        return;
      }
      setUser(current);
      setReady(true);
    };

    /**
     * A token handed over from the public site arrives via the URL fragment
     * because the two apps are on different origins and cannot share
     * localStorage. `/auth/profile` is also the authoritative source for the
     * role, which is what `requireAdmin` checks below.
     *
     * The session is stored in one atomic write: `saveToken` fires a
     * session-change event, and persisting a token without its user would make
     * the guard below bounce a legitimate admin straight back to the login page.
     */
    const adopt = async () => {
      const handoffToken = consumeHandoffToken();
      if (!handoffToken) return;

      try {
        const { data } = await apiClient.get<{
          data: { user: AuthUserDto & { _id?: string } };
        }>('/auth/profile', { headers: { Authorization: `Bearer ${handoffToken}` } });

        const me = data.data.user;
        saveSession(
          {
            id: me.id ?? me._id ?? '',
            email: me.email,
            name: me.name,
            role: me.role,
            account_status: me.account_status ?? 'active',
          },
          handoffToken,
        );
      } catch {
        clearSession();
      }
    };

    void (async () => {
      /**
       * Adoption is memoised on `window` rather than in a module variable
       * because React StrictMode invokes this effect twice in development. The
       * second invocation sees the fragment already stripped, so without the
       * shared promise it would run `check()` with an empty session and bounce a
       * legitimate admin back to the login page before the first fetch resolves.
       */
      const shared = (window as unknown as Record<string, Promise<void>>);
      shared.__gtourHandoff ??= adopt();
      await shared.__gtourHandoff;
      check();
    })();

    window.addEventListener(SESSION_EVENT, check);
    window.addEventListener('storage', check);
    return () => {
      window.removeEventListener(SESSION_EVENT, check);
      window.removeEventListener('storage', check);
    };
  }, [requireAdmin, roleKey, router]);

  if (!ready || !user) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-ink-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-sand-300 border-t-sea-500" />
          Checking access…
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
