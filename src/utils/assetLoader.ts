import { kvCacheGet, kvCacheSet } from './offlineDb';

const ASSET_CACHE_PREFIX = 'asset_json_v2:';
const MAX_MEMORY_ENTRIES = 64;

const memoryCache = new Map<string, unknown>();
const inFlightRequests = new Map<string, Promise<unknown>>();

const K12_ASSET_URLS = import.meta.glob<string>('../data/k12/**/*.json', {
  query: '?url',
  import: 'default',
  eager: true,
});

const LIFE_GUIDE_ASSET_URLS = import.meta.glob<string>('../data/lifeGuide*.json', {
  query: '?url',
  import: 'default',
  eager: true,
});

const CONSOLIDATED_ASSET_URL_MAP = new Map<string, string>();

for (const [rawKey, url] of Object.entries(K12_ASSET_URLS)) {
  const rel = rawKey.replace(/\\/g, '/').replace(/^\.\.\/data\/k12\//, '');
  CONSOLIDATED_ASSET_URL_MAP.set(`k12-data/${rel}`, url);
  CONSOLIDATED_ASSET_URL_MAP.set(`src/data/k12/${rel}`, url);
}

for (const [rawKey, url] of Object.entries(LIFE_GUIDE_ASSET_URLS)) {
  const rel = rawKey.replace(/\\/g, '/').replace(/^\.\.\/data\//, '');
  CONSOLIDATED_ASSET_URL_MAP.set(`data/${rel}`, url);
  CONSOLIDATED_ASSET_URL_MAP.set(`src/data/${rel}`, url);
  CONSOLIDATED_ASSET_URL_MAP.set(rel, url);
}

export interface LoadAssetOptions {
  /** Whether to persist and read from IndexedDB kv_cache (default: true). */
  useIndexedDb?: boolean;
  /** Whether to retain parsed JSON in bounded in-memory LRU cache (default: true). */
  useMemoryCache?: boolean;
  /** Bypass caches and force reload from bundled asset/server. */
  forceReload?: boolean;
}

/**
 * Resolves consolidated `src/data` asset URLs (via Vite static `?url` imports)
 * or falls back to base-relative paths (`./data/macro.json`, `./data/opinions.json`).
 */
export function resolveRelativeAssetUrl(assetPath: string): string {
  const clean = assetPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '');
  const mappedUrl = CONSOLIDATED_ASSET_URL_MAP.get(clean);
  if (mappedUrl) {
    return mappedUrl;
  }

  const base =
    typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
      ? import.meta.env.BASE_URL
      : './';

  if (base === './' || base === '') {
    return `./${clean}`;
  }
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${clean}`;
}

function setBoundedMemoryCache(key: string, value: unknown): void {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      memoryCache.delete(oldestKey);
    }
  }
  memoryCache.set(key, value);
}

async function readJsonAssetText(url: string): Promise<string> {
  const res = await fetch(url, { cache: 'default' });
  if (!res.ok) {
    throw new Error(`Failed to fetch asset (${res.status}): ${url}`);
  }
  return res.text();
}

/**
 * Concurrency-safe JSON asset loader with in-flight Promise deduplication + IndexedDB caching.
 * Multiple concurrent callers requesting the same path share one single fetch/parse Promise.
 */
export function loadJsonAsset<T>(
  assetPath: string,
  options: LoadAssetOptions = {}
): Promise<T> {
  const {
    useIndexedDb = true,
    useMemoryCache = true,
    forceReload = false,
  } = options;

  const cleanKey = assetPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '');
  const url = resolveRelativeAssetUrl(cleanKey);

  if (!forceReload && useMemoryCache && memoryCache.has(cleanKey)) {
    return Promise.resolve(memoryCache.get(cleanKey) as T);
  }

  const existingFlight = inFlightRequests.get(cleanKey);
  if (existingFlight) {
    return existingFlight as Promise<T>;
  }

  const flight = (async () => {
    if (!forceReload && useIndexedDb) {
      try {
        const idbCached = await kvCacheGet<T>(`${ASSET_CACHE_PREFIX}${cleanKey}`);
        if (idbCached !== null && idbCached !== undefined) {
          if (useMemoryCache) {
            setBoundedMemoryCache(cleanKey, idbCached);
          }
          return idbCached;
        }
      } catch {
        // IndexedDB unavailable or private mode -> proceed to asset fetch
      }
    }

    const rawText = await readJsonAssetText(url);
    const parsed = JSON.parse(rawText) as T;

    if (useMemoryCache) {
      setBoundedMemoryCache(cleanKey, parsed);
    }
    if (useIndexedDb) {
      void kvCacheSet(`${ASSET_CACHE_PREFIX}${cleanKey}`, parsed);
    }

    return parsed;
  })();

  inFlightRequests.set(cleanKey, flight as Promise<unknown>);

  return flight.finally(() => {
    if (inFlightRequests.get(cleanKey) === flight) {
      inFlightRequests.delete(cleanKey);
    }
  });
}

export function normalizeK12AssetPath(relPath: string): string {
  const clean = relPath
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/^(?:src\/data\/k12|k12-data)\//, '');
  return `k12-data/${clean}`;
}

export function loadK12JsonAsset<T>(
  relPath: string,
  options: LoadAssetOptions = {}
): Promise<T> {
  return loadJsonAsset<T>(normalizeK12AssetPath(relPath), options);
}

export function clearAssetMemoryCache(assetPath?: string): void {
  if (!assetPath) {
    memoryCache.clear();
    return;
  }
  const cleanKey = assetPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^\.\//, '');
  memoryCache.delete(cleanKey);
}
