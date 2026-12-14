export class ApiFetchError extends Error {
  status: number;
  reason?: string;
  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

export function isUsableToken(
  token: string | null | undefined
): token is string {
  if (!token) return false;
  const trimmed = token.trim();
  return Boolean(trimmed && trimmed !== 'null' && trimmed !== 'undefined');
}

/**
 * Resolves a fresh non-empty Privy access token, waiting up to 2 short
 * retries (250ms apart) if Privy is still finalizing a login session.
 */
export async function resolveFreshToken(
  getAccessToken: () => Promise<string | null>
): Promise<string | null> {
  const first = await getAccessToken().catch(() => null);
  if (isUsableToken(first)) return first.trim();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await new Promise((r) => setTimeout(r, 250));
    const retry = await getAccessToken().catch(() => null);
    if (isUsableToken(retry)) return retry.trim();
  }

  return null;
}

function buildRequestHeaders(token: string, options: RequestInit): Headers {
  const headers = new Headers(options.headers || {});
  const isFormData =
    typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (!headers.has('Content-Type') && options.body && !isFormData) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Authorization', `Bearer ${token}`);
  return headers;
}

export async function apiFetch<T>(
  path: string,
  getAccessToken: () => Promise<string | null>,
  options: RequestInit = {}
): Promise<T> {
  const token = await resolveFreshToken(getAccessToken);
  if (!token) {
    throw new ApiFetchError('Privy access token unavailable', 401);
  }

  let res = await fetch(path, {
    ...options,
    headers: buildRequestHeaders(token, options),
  });

  // On 401, call getAccessToken() once to refresh and retry the request
  if (res.status === 401) {
    const refreshed = await getAccessToken().catch(() => null);
    if (isUsableToken(refreshed)) {
      res = await fetch(path, {
        ...options,
        headers: buildRequestHeaders(refreshed.trim(), options),
      });
    }
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    reason?: string;
  };
  if (!res.ok) {
    const baseMessage = data.error || `Request failed (${res.status})`;
    const fullMessage =
      process.env.NODE_ENV !== 'production' && data.reason
        ? `${baseMessage}: ${data.reason}`
        : baseMessage;
    throw new ApiFetchError(fullMessage, res.status, data.reason);
  }
  return data as T;
}
