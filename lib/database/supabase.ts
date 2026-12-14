import https from 'node:https';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ensureIpv4Networking } from '@/lib/network/ipv4';

let adminClient: SupabaseClient | null = null;

function readRequestBodyAsBuffer(body: BodyInit | null | undefined): Buffer | undefined {
  if (body == null) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  return undefined;
}

function normalizeHeadersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value;
    });
    return out;
  }
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      out[key] = value;
    }
    return out;
  }
  return { ...headers };
}

function httpsIpv4Fallback(
  url: string,
  init?: RequestInit
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const headers = normalizeHeadersToRecord(init?.headers);
    const bodyBuf = readRequestBodyAsBuffer(init?.body);

    const req = https.request(
      parsed,
      {
        method: init?.method || 'GET',
        headers,
        family: 4,
        timeout: 8000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const status = res.statusCode ?? 500;
          const body = status === 204 || status === 304 ? null : Buffer.concat(chunks);
          const responseHeaders = new Headers();
          for (const [key, val] of Object.entries(res.headers)) {
            if (Array.isArray(val)) {
              for (const item of val) responseHeaders.append(key, item);
            } else if (typeof val === 'string') {
              responseHeaders.set(key, val);
            }
          }
          resolve(
            new Response(body, {
              status,
              statusText: res.statusMessage || '',
              headers: responseHeaders,
            })
          );
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Supabase IPv4 HTTPS request timed out'));
    });
    req.on('error', reject);
    if (bodyBuf) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

async function supabaseFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const nextInit: RequestInit = {
    ...init,
    cache: 'no-store',
  };

  try {
    return await fetch(input, nextInit);
  } catch (err) {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://') && !(init?.body instanceof ReadableStream)) {
      return await httpsIpv4Fallback(urlStr, nextInit);
    }
    throw err;
  }
}

/**
 * Server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Never import this from client components.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseAdmin cannot be called in the browser');
  }
  ensureIpv4Networking();
  if (adminClient) return adminClient;

  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!url || !serviceKey) {
    throw new Error('Missing server database configuration');
  }

  adminClient = createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      fetch: supabaseFetch,
    },
  });
  return adminClient;
}

export function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  columnName: string
): boolean {
  if (!error) return false;
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    (typeof error.message === 'string' && error.message.includes(columnName))
  );
}

export interface AutoBucketUploadOptions {
  bucket: string;
  path: string;
  data: Buffer | Uint8Array;
  contentType: string;
  upsert: boolean;
  cacheControl?: string;
  bucketConfig: {
    public: boolean;
    fileSizeLimit: number;
    allowedMimeTypes: string[];
  };
}

/**
 * Uploads to Supabase Storage and automatically creates the bucket if missing.
 */
export async function uploadToStorageWithAutoBucket(
  supabase: SupabaseClient,
  options: AutoBucketUploadOptions
): Promise<{ error: { message: string } | null }> {
  const {
    bucket,
    path,
    data,
    contentType,
    upsert,
    cacheControl,
    bucketConfig,
  } = options;

  const uploadOnce = () =>
    supabase.storage.from(bucket).upload(path, data, {
      contentType,
      upsert,
      cacheControl,
    });

  const firstAttempt = await uploadOnce();
  if (!firstAttempt.error) {
    return { error: null };
  }

  const errMsg = firstAttempt.error.message || '';
  const isMissingBucket =
    /bucket\s*not\s*found/i.test(errMsg) ||
    (/not\s*found/i.test(errMsg) && /bucket/i.test(errMsg));

  if (isMissingBucket && typeof supabase.storage?.createBucket === 'function') {
    const { error: createError } = await supabase.storage.createBucket(
      bucket,
      bucketConfig
    );
    if (
      !createError ||
      /already\s*exists|duplicate/i.test(createError.message || '')
    ) {
      const retryAttempt = await uploadOnce();
      return { error: retryAttempt.error };
    }
  }

  return { error: firstAttempt.error };
}
