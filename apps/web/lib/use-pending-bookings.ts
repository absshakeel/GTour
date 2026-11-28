'use client';

import { useEffect, useState } from 'react';
import { SESSION_EVENT, readToken } from '@gtour/utils';
import { fetchProviderBookings } from '@/lib/owner-api';
import { BOOKING_CHANGED_EVENT } from '@/lib/provider-booking';

/**
 * Count of bookings still waiting on the provider's decision, for the sidebar.
 *
 * `/bookings/provider` already scopes to whatever the caller owns — hotels,
 * photography services or vehicles — so one hook serves all three workspaces.
 *
 * It waits for a token before calling, because a cross-app handoff stores the
 * session asynchronously: firing on mount would send an unauthenticated request
 * and leave the badge stuck at zero. Failures are swallowed — a badge is a
 * convenience, never a reason to block or alarm a page.
 */
export function usePendingBookingCount(): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;

    const sync = () => {
      if (!readToken()) {
        if (active) setCount(0);
        return;
      }
      fetchProviderBookings('pending')
        .then((bookings) => {
          if (active) setCount(bookings.length);
        })
        .catch(() => {
          /* Sidebar badge only; the dashboard surfaces real errors itself. */
        });
    };

    sync();
    window.addEventListener(SESSION_EVENT, sync);
    window.addEventListener(BOOKING_CHANGED_EVENT, sync);
    return () => {
      active = false;
      window.removeEventListener(SESSION_EVENT, sync);
      window.removeEventListener(BOOKING_CHANGED_EVENT, sync);
    };
  }, []);

  return count;
}
