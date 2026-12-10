import { auth } from './firebase';

// Store short-lived session bearer token strictly in JS memory (never localStorage/sessionStorage).
// Browser persistence across reloads is handled securely by the server-issued HttpOnly cookie.
let inMemoryAtlasToken: string | null = null;

export function getStoredAtlasToken(): string | null {
  return inMemoryAtlasToken && inMemoryAtlasToken.trim() ? inMemoryAtlasToken.trim() : null;
}

export function setStoredAtlasToken(token: string): void {
  const cleaned = token.trim();
  inMemoryAtlasToken = cleaned || null;
}

export function clearStoredAtlasToken(): void {
  inMemoryAtlasToken = null;
}

export async function getActiveAuthToken(): Promise<string | null> {
  const localToken = getStoredAtlasToken();
  if (localToken) return localToken;

  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      return await currentUser.getIdToken();
    } catch {
      return null;
    }
  }
  return null;
}

export async function authorizedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const token = await getActiveAuthToken();
  const headers = new Headers(init.headers);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'ATLAS-SPA');
  }
  return fetch(input, {
    ...init,
    credentials: init.credentials ?? 'same-origin',
    headers,
  });
}

export async function safeParseJson<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  T extends Record<string, any> = Record<string, any>
>(res: Response): Promise<T> {
  try {
    const text = await res.text();
    if (!text || !text.trim()) {
      return {} as T;
    }
    return JSON.parse(text) as T;
  } catch {
    return {
      success: false,
      error: 'NON_JSON_RESPONSE',
      reason: `Server returned non-JSON response (HTTP ${res.status})`,
    } as unknown as T;
  }
}

/**
 * Safely closes a WebSocket without triggering Chromium's
 * "WebSocket is closed before the connection is established." console error.
 */
export function closeWebSocketSafely(
  ws: WebSocket | null | undefined,
  onOpenBeforeClose?: (socket: WebSocket) => void
): void {
  if (!ws) return;
  if (ws.readyState === WebSocket.CONNECTING) {
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = () => {};
    ws.onopen = () => {
      try {
        onOpenBeforeClose?.(ws);
      } catch {
        // Ignore cleanup send errors
      }
      ws.close();
    };
    return;
  }
  if (ws.readyState === WebSocket.OPEN) {
    try {
      onOpenBeforeClose?.(ws);
    } catch {
      // Ignore cleanup send errors
    }
    ws.close();
  }
}

