/**
 * Shared network fetch helpers with strict AbortController timeouts
 * plus transparent CapacitorHttp native transport in APK environments
 * so custom-header upstreams (Sina Referer, 12306 cookies, news outlets)
 * bypass WebView CORS cleanly while pure-web uses standard fetch.
 */

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.Capacitor?.isNativePlatform?.()) return true;
    const proto = window.location?.protocol || '';
    if (proto === 'capacitor:' || proto === 'file:') return true;
    const plat = window.Capacitor?.getPlatform?.();
    return Boolean(plat && plat !== 'web');
  } catch {
    return false;
  }
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = 7000
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new Error(`Request timeout (${timeoutMs}ms): ${url}`);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function fetchJsonWithTimeout<T = unknown>(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = 7000
): Promise<T | null> {
  try {
    const res = await fetchWithTimeout(url, init, timeoutMs);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export interface NativeHttpTextOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  responseType?: 'text' | 'json';
}

export async function nativeHttpGetText(
  url: string,
  options: NativeHttpTextOptions = {}
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? 7500;
  const headers = options.headers ?? {};
  const canUseCapHttp =
    isNativeCapacitor() &&
    typeof window !== 'undefined' &&
    typeof window.Capacitor?.Plugins?.CapacitorHttp?.request === 'function' &&
    !url.startsWith('/');

  if (canUseCapHttp) {
    try {
      const res = await window.Capacitor!.Plugins!.CapacitorHttp!.request!({
        url,
        method: 'GET',
        headers,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: options.responseType ?? 'text',
      });
      if (res && res.status >= 200 && res.status < 300) {
        if (typeof res.data === 'string') return res.data;
        if (res.data !== null && res.data !== undefined) {
          return JSON.stringify(res.data);
        }
      }
    } catch {
      // Fall through to standard browser fetch attempt
    }
  }

  try {
    const cleanHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
      const lower = k.toLowerCase();
      // Browser fetch forbids setting Referer / Origin / Cookie / User-Agent headers manually
      if (
        lower === 'referer' ||
        lower === 'origin' ||
        lower === 'cookie' ||
        lower === 'user-agent' ||
        lower === 'host'
      ) {
        continue;
      }
      cleanHeaders[k] = v;
    }
    const res = await fetchWithTimeout(
      url,
      {
        cache: 'no-store',
        ...(Object.keys(cleanHeaders).length > 0 ? { headers: cleanHeaders } : {}),
        ...(headers.Referer || headers.referer ? { referrerPolicy: 'no-referrer' as ReferrerPolicy } : {}),
      },
      timeoutMs
    );
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  }
}

export async function nativeHttpGetJson<T = unknown>(
  url: string,
  options: Omit<NativeHttpTextOptions, 'responseType'> = {}
): Promise<T | null> {
  const timeoutMs = options.timeoutMs ?? 7500;
  const headers = options.headers ?? {};
  const canUseCapHttp =
    isNativeCapacitor() &&
    typeof window !== 'undefined' &&
    typeof window.Capacitor?.Plugins?.CapacitorHttp?.request === 'function' &&
    !url.startsWith('/');

  if (canUseCapHttp) {
    try {
      const res = await window.Capacitor!.Plugins!.CapacitorHttp!.request!({
        url,
        method: 'GET',
        headers,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        responseType: 'json',
      });
      if (res && res.status >= 200 && res.status < 300 && res.data !== null && res.data !== undefined) {
        if (typeof res.data === 'string') {
          return JSON.parse(res.data) as T;
        }
        return res.data as T;
      }
    } catch {
      // Fall through
    }
  }

  const text = await nativeHttpGetText(url, { ...options, responseType: 'text' });
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
