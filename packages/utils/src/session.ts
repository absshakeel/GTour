/**
 * Minimal client-side session storage for the JWT issued by auth endpoints.
 * Only non-sensitive identity fields are cached for display.
 */
import type { AuthUserDto } from './types';

export const TOKEN_STORAGE_KEY = 'gtour.token';
export const USER_STORAGE_KEY = 'gtour.user';
export const SESSION_EVENT = 'gtour:session-change';

function notifySessionChange(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(SESSION_EVENT));
}

export function saveToken(token: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  notifySessionChange();
}

export function readToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function saveUser(user: AuthUserDto): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  notifySessionChange();
}

export function readUser(): AuthUserDto | null {
  if (typeof window === 'undefined') return null;

  const raw = window.localStorage.getItem(USER_STORAGE_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as AuthUserDto;
    return parsed && typeof parsed.id === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

/** Persist both halves of a successful authentication response. */
export function saveSession(user: AuthUserDto, token: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  notifySessionChange();
}

/**
 * Hands the current session to another origin and navigates there.
 *
 * The admin console is served from a different origin, which therefore cannot
 * read this origin's localStorage. The token travels in the URL *fragment*
 * (never the query string, so it is not sent to servers or written to access
 * logs) and the receiving app consumes and erases it before rendering.
 */
export function handOffSession(href: string): void {
  if (typeof window === 'undefined') return;
  const token = readToken();
  window.location.assign(token ? `${href}#gtour_token=${encodeURIComponent(token)}` : href);
}

/**
 * Reads and immediately removes a token delivered by {@link handOffSession}.
 * Returns `null` when the current URL carries no handoff fragment.
 */
export function consumeHandoffToken(): string | null {
  if (typeof window === 'undefined') return null;

  const match = /(?:^#|&)gtour_token=([^&]+)/.exec(window.location.hash);
  if (!match) return null;

  // Strip the fragment so the token never survives a reload, a bookmark, or a
  // copy-pasted link.
  window.history.replaceState(null, '', window.location.pathname + window.location.search);

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function clearSession(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  window.localStorage.removeItem(USER_STORAGE_KEY);
  notifySessionChange();
}

/** @deprecated Use clearSession */
export function clearToken(): void {
  clearSession();
}
