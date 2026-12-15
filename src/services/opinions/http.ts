import { fetchWithTimeout, isNativeCapacitor, nativeHttpGetText } from '../../utils/network';
import type { NativeFetchOptions } from './types';

export const DEFAULT_NATIVE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
export const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
export const DESKTOP_NATIVE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Checks whether the host URL is safe to fetch (HTTPS/HTTP public network, no private/local SSRF targets).
 */
export function isSafeRemoteHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const ALLOWED_OPINION_HOST_SUFFIXES: Record<string, readonly string[]> = {
  qiushi: ['qstheory.cn'],
  zjxc: ['zjol.com.cn'],
  liaowang: ['news.cn', 'xinhuanet.com'],
  yicai: ['yicai.com'],
  lifeweek: ['lifeweek.com.cn'],
  zaobao: ['zaobao.com', 'zaobao.com.sg'],
};

/**
 * Validates that a remote article URL matches strict public HTTP(S) rules AND belongs
 * to one of the allowlisted authoritative media domains.
 */
export function isAllowlistedOpinionUrl(
  rawUrl: string,
  sourceId?: string
): boolean {
  if (!isSafeRemoteHttpUrl(rawUrl)) return false;
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    const suffixes =
      sourceId && ALLOWED_OPINION_HOST_SUFFIXES[sourceId]
        ? ALLOWED_OPINION_HOST_SUFFIXES[sourceId]
        : Object.values(ALLOWED_OPINION_HOST_SUFFIXES).flat();
    return suffixes.some((sfx) => host === sfx || host.endsWith(`.${sfx}`));
  } catch {
    return false;
  }
}

export function normalizeSourceUrlKey(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(/^m\./, '')
      .replace(/zaobao\.com\.sg$/, 'zaobao.com');
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${host}${path}`;
  } catch {
    return rawUrl.trim().split('#')[0].split('?')[0].replace(/^https?:\/\//i, '').toLowerCase();
  }
}

export function normalizeTitleKey(rawTitle?: string): string {
  if (!rawTitle) return '';
  return rawTitle
    .replace(/^(?:早报社论|社论|【?瞭望评】?|一财社论|编者按|浙江宣传|卷首语|专栏|新华网评)[:：\s]*/i, '')
    .replace(/[\s\-—:：·,，.。!！?？“”"‘’'《》()（）[\]【】、/]+/g, '')
    .trim()
    .toLowerCase();
}

export function appendCacheBust(url: string, ts: number): string {
  if (!url) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${ts}`;
}

export function upgradeToHttpsIfKnownDomain(url: string): string {
  if (!url.startsWith('http://')) return url;
  if (
    /^http:\/\/([^/]+\.)?(qstheory\.cn|zjol\.com\.cn|lifeweek\.com\.cn|news\.cn|xinhuanet\.com|yicai\.com|zaobao\.com(\.sg)?)/i.test(
      url
    ) &&
    !/^http:\/\/qc\.wa\.news\.cn/i.test(url)
  ) {
    return `https://${url.slice(7)}`;
  }
  return url;
}

function decodeBytesAutoCharset(bytes: Uint8Array, contentTypeHeader = ''): string {
  const sampleLen = Math.min(bytes.length, 2400);
  let headAscii = '';
  for (let i = 0; i < sampleLen; i += 1) {
    const b = bytes[i];
    headAscii += b >= 32 && b < 127 ? String.fromCharCode(b) : ' ';
  }
  const charsetMatch = `${contentTypeHeader} ${headAscii}`.match(
    /charset=["']?\s*([a-z0-9_-]+)/i
  );
  const declared = charsetMatch?.[1]?.toLowerCase() || '';
  const wantsGb = declared === 'gbk' || declared === 'gb2312' || declared === 'gb18030';

  const decodeWith = (enc: string): string => {
    try {
      return new TextDecoder(enc, { fatal: false }).decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  };

  if (wantsGb) {
    return decodeWith('gb18030');
  }

  const utf8Text = decodeWith('utf-8');
  const replacementCount = (utf8Text.slice(0, 4000).match(/\uFFFD/g) || []).length;
  if (replacementCount >= 4) {
    const gbText = decodeWith('gb18030');
    const gbReplacements = (gbText.slice(0, 4000).match(/\uFFFD/g) || []).length;
    if (gbReplacements < replacementCount) {
      return gbText;
    }
  }
  return utf8Text;
}

/**
 * Executes a GET request via `fetchWithTimeout` with auto-charset decoding.
 * Sends full Referer/Origin/User-Agent headers in Node.js server runtime.
 */
export async function nativeFetchText(
  rawUrl: string,
  options: NativeFetchOptions = {}
): Promise<string> {
  const targetUrl = upgradeToHttpsIfKnownDomain(rawUrl.trim());
  if (!isSafeRemoteHttpUrl(targetUrl)) {
    throw new Error(`Unsafe or invalid URL blocked: ${rawUrl}`);
  }

  const timeoutMs = options.timeoutMs ?? 12000;
  const accept =
    options.accept ||
    'text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8';
  const isServerRuntime = typeof window === 'undefined';
  const isCapNative = !isServerRuntime && isNativeCapacitor();

  if (isCapNative) {
    const capText = await nativeHttpGetText(targetUrl, {
      timeoutMs,
      headers: {
        Accept: accept,
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'User-Agent': options.userAgent || DESKTOP_NATIVE_UA,
        ...(options.referer ? { Referer: options.referer } : {}),
        ...(options.origin ? { Origin: options.origin } : {}),
      },
    });
    if (capText !== null && capText.length > 0) {
      return capText;
    }
  }

  const headers: Record<string, string> = {
    Accept: accept,
    ...(isServerRuntime
      ? {
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          'User-Agent': options.userAgent || DESKTOP_NATIVE_UA,
          ...(options.referer ? { Referer: options.referer } : {}),
          ...(options.origin ? { Origin: options.origin } : {}),
        }
      : {}),
  };

  const response = await fetchWithTimeout(
    targetUrl,
    {
      cache: 'no-store',
      headers,
    },
    timeoutMs
  );
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${targetUrl}`);
  }
  const buf = await response.arrayBuffer();
  return decodeBytesAutoCharset(
    new Uint8Array(buf),
    response.headers.get('content-type') || ''
  );
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const i = index++;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}
