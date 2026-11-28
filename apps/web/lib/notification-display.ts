import type { NotificationDto, NotificationType } from '@gtour/utils';

/**
 * Presentation helpers shared by the header bell and the notification centre.
 *
 * Both surfaces show the same rows, so the label, tint, icon and relative-time
 * wording live here rather than drifting apart in two components.
 */

export interface NotificationTypeMeta {
  /** Short noun for the kind of update, shown as a pill. */
  label: string;
  /** Tailwind classes for that pill. */
  tone: string;
  /** Emoji glyph used in the full-page list. */
  icon: string;
  /** Long-form name used in the type filter dropdown. */
  filterLabel: string;
}

const META: Record<NotificationType, NotificationTypeMeta> = {
  welcome: {
    label: 'Account',
    tone: 'bg-sea-50 text-sea-700',
    icon: '👋',
    filterLabel: 'Account welcome',
  },
  email_verification: {
    label: 'Account',
    tone: 'bg-sea-50 text-sea-700',
    icon: '✉️',
    filterLabel: 'Email verification',
  },
  password_reset: {
    label: 'Security',
    tone: 'bg-amber-50 text-amber-700',
    icon: '🔐',
    filterLabel: 'Password reset',
  },
  booking_created: {
    label: 'Request',
    tone: 'bg-sky-50 text-sky-700',
    icon: '📥',
    filterLabel: 'New booking request',
  },
  booking_confirmed: {
    label: 'Confirmed',
    tone: 'bg-emerald-50 text-emerald-700',
    icon: '✅',
    filterLabel: 'Booking confirmed',
  },
  booking_cancelled: {
    label: 'Cancelled',
    tone: 'bg-rose-50 text-rose-700',
    icon: '🚫',
    filterLabel: 'Booking cancelled',
  },
  booking_completed: {
    label: 'Completed',
    tone: 'bg-emerald-50 text-emerald-700',
    icon: '🏁',
    filterLabel: 'Booking completed',
  },
  booking_no_show: {
    label: 'No-show',
    tone: 'bg-rose-50 text-rose-700',
    icon: '⚠️',
    filterLabel: 'No-show',
  },
  payment_received: {
    label: 'Payment',
    tone: 'bg-emerald-50 text-emerald-700',
    icon: '💳',
    filterLabel: 'Payment received',
  },
  payment_failed: {
    label: 'Payment',
    tone: 'bg-rose-50 text-rose-700',
    icon: '❗',
    filterLabel: 'Payment failed',
  },
  refund_update: {
    label: 'Refund',
    tone: 'bg-sky-50 text-sky-700',
    icon: '↩️',
    filterLabel: 'Refund update',
  },
};

const FALLBACK: NotificationTypeMeta = {
  label: 'Update',
  tone: 'bg-sand-100 text-ink-600',
  icon: '🔔',
  filterLabel: 'Update',
};

export function notificationMeta(type: NotificationType): NotificationTypeMeta {
  return META[type] ?? FALLBACK;
}

/** Every type, flattened for the type filter dropdown. */
export function notificationTypeOptions(): { value: string; label: string }[] {
  return (Object.keys(META) as NotificationType[]).map((value) => ({
    value,
    label: META[value].filterLabel,
  }));
}

/** `now`, `3m`, `5h`, `2d` — enough precision for a notification list. */
export function notificationRelativeTime(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  const days = Math.floor(seconds / 86_400);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Day heading for a group of notifications, collapsing yesterday and this week. */
export function notificationDayLabel(iso: string, now = new Date()): string {
  const created = new Date(iso);
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const daysApart = Math.round((startOfDay(now) - startOfDay(created)) / 86_400_000);

  if (daysApart <= 0) return 'Today';
  if (daysApart === 1) return 'Yesterday';
  if (daysApart < 7) return 'Earlier this week';
  return created.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

/** Splits a page of notifications into day sections, newest group first. */
export function groupByDay(
  items: NotificationDto[],
  now = new Date(),
): { label: string; items: NotificationDto[] }[] {
  const groups: { label: string; items: NotificationDto[] }[] = [];

  for (const item of items) {
    const label = notificationDayLabel(item.created_at, now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }

  return groups;
}
