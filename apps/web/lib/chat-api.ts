/**
 * Client for the streaming chat endpoint.
 *
 * The AI SDK is deliberately not used on the frontend: its React bindings do
 * not support the React version this app runs, and the stream is a simple
 * text/event-stream that `fetch` can read directly. Keeping the parser here
 * means the widget has no dependency on the provider or its wire format.
 */
import { API_BASE_URL } from '@gtour/utils';
import type { BookingDraftDto } from '@gtour/validation';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamCallbacks {
  onToken: (text: string) => void;
  onStatus?: (tool: string) => void;
  onDraft?: (draft: BookingDraftDto) => void;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
}

/**
 * Reads one SSE frame. Frames are separated by a blank line and may carry
 * multiple `data:` lines, which are joined with newlines per the SSE spec.
 */
function parseFrame(raw: string): { event: string; data: string } | null {
  let event = 'message';
  const data: string[] = [];

  for (const line of raw.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
  }

  if (data.length === 0) return null;
  return { event, data: data.join('\n') };
}

/**
 * Streams one answer. Resolves when the server closes the stream; an `error`
 * event is reported through `onError` rather than thrown, because the stream
 * has already produced a response status by then.
 */
export async function streamChat(
  turns: ChatTurn[],
  callbacks: StreamCallbacks,
  options: { destinationId?: string; signal?: AbortSignal } = {},
): Promise<void> {
  const token =
    typeof window === 'undefined' ? null : window.localStorage.getItem('gtour.token');

  const response = await fetch(`${API_BASE_URL}/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      messages: turns,
      ...(options.destinationId ? { destination_id: options.destinationId } : {}),
    }),
    signal: options.signal,
  });

  if (!response.ok) {
    // Validation, auth, and rate-limit failures answer as JSON, not as a stream.
    const payload = (await response.json().catch(() => null)) as
      | { error?: { message?: string } }
      | null;
    callbacks.onError?.(
      payload?.error?.message ?? 'The assistant is unavailable right now. Please try again.',
    );
    return;
  }

  if (!response.body) {
    callbacks.onError?.('The assistant sent an empty response. Please try again.');
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });

    // Frames are only complete once the blank-line separator has arrived, so
    // the tail of the buffer always stays pending until then.
    let separator = buffer.indexOf('\n\n');
    while (separator !== -1) {
      const frame = parseFrame(buffer.slice(0, separator));
      buffer = buffer.slice(separator + 2);
      separator = buffer.indexOf('\n\n');
      if (frame) dispatchFrame(frame, callbacks);
    }
  }
}

function dispatchFrame({ event, data }: { event: string; data: string }, callbacks: StreamCallbacks) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return;
  }

  switch (event) {
    case 'token':
      callbacks.onToken((parsed as { text: string }).text);
      break;
    case 'status':
      callbacks.onStatus?.((parsed as { tool: string }).tool);
      break;
    case 'draft':
      callbacks.onDraft?.(parsed as BookingDraftDto);
      break;
    case 'notice':
      callbacks.onNotice?.((parsed as { message: string }).message);
      break;
    case 'error':
      callbacks.onError?.((parsed as { message: string }).message);
      break;
    default:
      break;
  }
}
