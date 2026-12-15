/**
 * Polymarket Macro & Event Sentiment ("风向") Service
 * - 0ms built-in high-fidelity snapshot across Politics / Economy / Tech / Sports (>=2 full events each)
 * - 3.5s AbortController hard-timeout pull from /api/polymarket/events & Gamma /events?active=true&closed=false&limit=100
 * - Strict 5-category isolation (Hot | Politics | Economy | Tech | Sports):
 *   - Prioritizes event category & tags; excludes sports/esports & crypto price bets (keeps Congress/regulatory crypto politics)
 *   - Expands single markets with >= 3 outcomes into multi-option lists; filters closed / <0.5% outcomes; sums active volumes
 *   - Sports tab clusters same-match markets by UTC date + normalized teams, aligns 3-way soccer Draw by name, sinks settled matches
 * - 1500-entry FIFO localStorage translation cache keyed by `${lang}::${rawText}` + financial/sports dictionary + race guards
 * - US/CME market session status (America/New_York), /prices-history (24H/7D/30D) with deterministic fallback,
 *   15% liquidity 1.5% slippage depth, +5% edge 0.25x Kelly cap (Max 5%), spread confidence & risk points cache
 */

import type { Language } from '../types/calendar';
import { fetchWithTimeout, isNativeCapacitor, nativeHttpGetJson } from './network';
import {
  kvCacheGet,
  kvCacheSet,
  loadAllTranslationCacheIdb,
  loadPolymarketSnapshotIdb,
  savePolymarketSnapshotIdb,
} from './offlineDb';

export const POLYMARKET_SNAPSHOT_KV_KEY = 'pm_market_snapshot_v4';
export const POLYMARKET_TRANSLATION_FIFO_LS_KEY = 'pm_translation_fifo_v2';
export const POLYMARKET_ZH_DICT_LS_KEY = 'pm_valid_zh_cache_v1'; // Legacy key for smooth migration
export const POLYMARKET_UI_PREFS_LS_KEY = 'pm_ui_prefs_v2';

export type PolymarketLangMode = 'zh-CN' | 'zh-TW' | 'en';
export type PolymarketCategory = 'hot' | 'politics' | 'economy' | 'tech' | 'sports';
export type PolymarketCardCategory = Exclude<PolymarketCategory, 'hot'>;
export type PolymarketSourceLayer = 'direct' | 'proxy' | 'offline';
export type PolymarketDisplayUnit = 'prob' | 'odds';
export type PolymarketCurveTimeframe = '24H' | '7D' | '30D';

export interface PolymarketRelatedAsset {
  label: string;
  targetTab: 'metal' | 'energy' | 'index' | 'forex';
  metalCode?: 'AU' | 'AG' | 'PT' | 'CU' | 'AL' | 'ZN' | 'SN' | 'NI' | 'LC' | 'SI';
  energySubCategory?: 'crude' | 'gas' | 'coal_power' | 'new_energy';
  energySymbol?: string;
}

export interface PolymarketThreeWayCell {
  role: 'home' | 'draw' | 'away';
  labelEn: string;
  prob: number;
  oneDayChangePctPts: number | null;
}

export interface PolymarketMarketOption {
  id: string;
  labelEn: string;
  marketGroupEn?: string;
  prob: number; // 0..100 (YES implied probability)
  noProb: number; // 0..100 (NO implied probability)
  oneDayChangePctPts: number | null;
  endDate: string;
  volume: number;
  timeOrderKey: number | null;
  isOtherPlaceholder: boolean;
  isOracleVerifying: boolean;
  isSettled: boolean;
  clobTokenIds?: string[];
  positionIds?: string[];
  threeWayTriad?: PolymarketThreeWayCell[];
}

export interface PolymarketEventItem {
  id: string;
  slug: string;
  titleEn: string;
  category: PolymarketCardCategory;
  isBinary: boolean;
  isTimeSeries: boolean;
  isOracleVerifying: boolean;
  oracleStatusLabel?: 'proposed' | 'disputed';
  isSettled: boolean;
  listedAtMs?: number;
  sportsMatchKey?: string;
  sportsUtcDate?: string;
  sportsStartIso?: string;
  sportsLeague?: string;
  mergedMarketCount: number;
  yesProb: number; // 0..100
  oneDayChangePctPts: number | null;
  volume24hr: number;
  totalVolume: number;
  liquidity: number;
  endDate: string;
  relatedAssets: PolymarketRelatedAsset[];
  options: PolymarketMarketOption[];
}

export interface PolymarketFeedResult {
  events: PolymarketEventItem[];
  sourceLayer: PolymarketSourceLayer;
  isOfflineSnapshot: boolean;
  fetchedAt: number;
}

export interface UsMarketSessionInfo {
  code: 'weekend_closed' | 'cme_overnight' | 'cme_maintenance' | 'regular_open' | 'extended_open';
  labelZhCn: string;
  labelZhTw: string;
  labelEn: string;
  hasGapRisk: boolean;
}

export interface SpreadConfidenceInfo {
  spreadCents: number;
  tier: 'high' | 'medium' | 'wide';
  labelZhCn: string;
  labelZhTw: string;
  labelEn: string;
}

export function resolvePolymarketLangMode(lang: Language): PolymarketLangMode {
  if (lang === 'zh-CN') return 'zh-CN';
  if (lang === 'zh-TW') return 'zh-TW';
  return 'en';
}

export const POLYMARKET_GAMMA_EVENTS_URL =
  'https://gamma-api.polymarket.com/events?active=true&closed=false&order=volume24hr&ascending=false&limit=100';

const EDGE_PROXY_STORAGE_KEY = 'polymarket_edge_proxy_url_v1';

function getConfiguredWorkerProxyBase(): string | null {
  try {
    const envObj = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const fromEnv =
      envObj?.VITE_POLYMARKET_PROXY_URL || envObj?.VITE_EDGE_PROXY_URL || '';
    const fromLs =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(EDGE_PROXY_STORAGE_KEY) || ''
        : '';
    const candidate = (fromLs || fromEnv).trim().replace(/\/+$/, '');
    if (!candidate) return null;
    const u = new URL(candidate);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return candidate;
  } catch {
    return null;
  }
}

export function normalizeEnKey(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function safeParseArray<T = unknown>(val: unknown): T[] {
  if (Array.isArray(val)) return val as T[];
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return [];
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toFiniteNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(String(val).replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : null;
}

export function safeNonNegNumber(val: unknown, fallback = 0): number {
  const n = toFiniteNumber(val);
  if (n === null || !Number.isFinite(n) || n < 0) return fallback;
  return n;
}

export function normalizeDeltaPctPts(rawVal: unknown): number | null {
  const raw = toFiniteNumber(rawVal);
  if (raw === null) return null;
  const fraction = Math.abs(raw) >= 0.999 ? raw / 100 : raw;
  const pctPts = fraction * 100;
  if (!Number.isFinite(pctPts)) return null;
  if (Math.abs(pctPts) < 0.05) return 0;
  const rounded = Number(pctPts.toFixed(1));
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatPolymarketEndDate(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '--';
  const s = raw.trim();
  const isoPrefix = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) return isoPrefix[1];
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '--';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatPolymarketVolume(amountUsd: number, _lang?: PolymarketLangMode): string {
  if (typeof amountUsd !== 'number' || !Number.isFinite(amountUsd)) return '$0';
  const safe = safeNonNegNumber(amountUsd, 0);
  if (safe <= 0) return '$0';
  if (safe >= 1_000_000_000) {
    return `$${(safe / 1_000_000_000).toFixed(2)}B`;
  }
  if (safe >= 1_000_000) {
    return `$${(safe / 1_000_000).toFixed(1)}M`;
  }
  if (safe >= 1_000) {
    return `$${Math.round(safe / 1_000)}K`;
  }
  return `$${Math.round(safe)}`;
}

/**
 * Formats implied probability (%) or decimal odds (1 / p, rounded to 2 decimal places).
 */
export function formatProbOrOdds(probPct: number, displayUnit: PolymarketDisplayUnit): string {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(probPct) ? probPct : 0));
  if (displayUnit === 'odds') {
    if (clamped < 0.1) return '>999.00';
    const odds = 1 / (clamped / 100);
    if (!Number.isFinite(odds)) return '--';
    return `${odds.toFixed(2)}x`;
  }
  return `${clamped.toFixed(1)}%`;
}

export function isOtherFieldOption(labelEn: string): boolean {
  const s = normalizeEnKey(labelEn).toLowerCase();
  return /^(the\s+)?(other|field|any\s+other|all\s+other|other\s+candidates?|someone\s+else|none\s+of\s+the\s+above)$/i.test(
    s
  );
}

// -----------------------------------------------------------------------------
// US / CME Market Session Detector (America/New_York)
// -----------------------------------------------------------------------------

const ET_WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getUsMarketSessionStatus(now = new Date()): UsMarketSessionInfo {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const wkStr = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '12') % 24;
    const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const day = ET_WEEKDAY_MAP[wkStr] ?? 1;
    const mins = hh * 60 + mm;

    // Friday 17:00 ET -> Sunday 18:00 ET: Weekend Closed & Opening Gap Deduction
    if (
      (day === 5 && mins >= 17 * 60) ||
      day === 6 ||
      (day === 0 && mins < 18 * 60)
    ) {
      return {
        code: 'weekend_closed',
        labelZhCn: '美股/CME 休市 · 周末跳空推演',
        labelZhTw: '美股/CME 休市 · 週末跳空推演',
        labelEn: 'US/CME Closed · Weekend Gap Watch',
        hasGapRisk: true,
      };
    }

    // Sunday 18:00 ET -> Monday 09:30 ET: CME Futures Open, US Cash Equities Pending
    if ((day === 0 && mins >= 18 * 60) || (day === 1 && mins < 9 * 60 + 30)) {
      return {
        code: 'cme_overnight',
        labelZhCn: 'CME 夜盘已开 · 美股现货待开盘',
        labelZhTw: 'CME 夜盤已開 · 美股現貨待開盤',
        labelEn: 'CME Globex Open · US Cash Pending',
        hasGapRisk: true,
      };
    }

    // Mon-Thu 17:00 - 18:00 ET: CME Daily Maintenance Break
    if (day >= 1 && day <= 4 && mins >= 17 * 60 && mins < 18 * 60) {
      return {
        code: 'cme_maintenance',
        labelZhCn: 'CME 每日例行维护',
        labelZhTw: 'CME 每日例行維護',
        labelEn: 'CME Daily Maintenance (17:00-18:00 ET)',
        hasGapRisk: false,
      };
    }

    // Mon-Fri 09:30 - 16:00 ET: Regular US Cash Equities + CME
    if (day >= 1 && day <= 5 && mins >= 9 * 60 + 30 && mins < 16 * 60) {
      return {
        code: 'regular_open',
        labelZhCn: '美股/CME 盘中交易时段',
        labelZhTw: '美股/CME 盤中交易時段',
        labelEn: 'US Cash & CME Regular Session',
        hasGapRisk: false,
      };
    }

    return {
      code: 'extended_open',
      labelZhCn: 'CME 夜盘交易中 · 美股盘前/盘后',
      labelZhTw: 'CME 夜盤交易中 · 美股盤前/盤後',
      labelEn: 'CME Futures & US Extended Hours',
      hasGapRisk: false,
    };
  } catch {
    return {
      code: 'regular_open',
      labelZhCn: '美股/CME 交易参考',
      labelZhTw: '美股/CME 交易參考',
      labelEn: 'US/CME Market Reference',
      hasGapRisk: false,
    };
  }
}

// -----------------------------------------------------------------------------
// Strict 5-Category Classification & Crypto-Price Exclusion (Tags-First)
// -----------------------------------------------------------------------------

const SPORTS_ESPORTS_PATTERN =
  /\b(nba|nfl|mlb|nhl|ncaa|ufc|mma|f1|formula\s*1|atp|wta|pga|premier\s+league|champions\s+league|europa\s+league|la\s+liga|serie\s+a|bundesliga|ligue\s*1|world\s+cup|super\s+bowl|stanley\s+cup|world\s+series|esports|league\s+of\s+legends|lol\b|valorant|dota\s*2?|counter-strike|cs2|cs:go|bo3|bo5|handicap|moneyline|spread|over\/under|o\/u|win\s+the\s+match|fc\b|united\b|city\b|celtics|lakers|warriors|arsenal|chelsea|liverpool|real\s+madrid|barcelona|bayern|psg|inter\s+milan|iem\b|blast\b|lpl\b|lck\b)\b|\bvs\.?\b/i;

const POLITICS_LEGISLATIVE_PATTERN =
  /\b(congress|senate|house\s+of\s+representatives|house\s+bill|senate\s+bill|legislation|law|bill|act|clarity\s+act|genius\s+act|stablecoin\s+bill|market\s+structure\s+bill|strategic\s+reserve|executive\s+order|sec\b|cftc\b|regulator|regulatory|election|presidential|president|prime\s+minister|parliament|nominee|tariff|tariffs|sanction|sanctions|ceasefire|peace\s+deal|treaty|nato|white\s+house|supreme\s+court|shutdown|trump|biden|macron|putin|zelensky|netanyahu|iran|israel|ukraine|russia|china|taiwan|eu\b|uk\b)\b/i;

const CRYPTO_PRICE_PATTERN =
  /\b(bitcoin|btc|ethereum|eth|solana|sol|xrp|ripple|dogecoin|doge|cardano|ada|bnb|avalanche|avax|sui|toncoin|shib|pepe|memecoin|fdv|airdrop|token\s+launch|crypto\s+price|crypto|coinbase\s+listing|microstrategy|satoshi|binance)\b/i;

const ECONOMY_PATTERN =
  /\b(fed|fomc|federal\s+reserve|interest\s+rate|rate\s+cut|rate\s+hike|bps|cpi|pce|ppi|gdp|inflation|recession|economy|macro|unemployment|payroll|nonfarm|treasury|yield|debt\s+ceiling|ecb|boj|pboc|central\s+bank|powell|bessent|warsh|stagflation|gold|xau|silver|xag|copper|platinum|oil|crude|wti|brent|natural\s+gas|lng|opec|lithium|commodity|commodities|s&p|sp500|nasdaq|ndx|dow\s+jones|stock\s+market)\b/i;

const TECH_PATTERN =
  /\b(ai|artificial\s+intelligence|agi|llm|openai|chatgpt|claude|anthropic|deepseek|gemini|grok|xai|nvidia|tsmc|semiconductor|chip|chips|gpu|apple|microsoft|google|alphabet|meta|tesla|spacex|starlink|robot|robotics|quantum|software|model\s+leaderboard|lmsys|arena|compute)\b/i;

function classifyPolymarketEvent(
  titleEn: string,
  tagsRaw: unknown,
  categoryRaw?: unknown
): PolymarketCardCategory | null {
  const tagsArr = safeParseArray<{ slug?: string; label?: string }>(tagsRaw);
  const tagsList = tagsArr
    .map((t) => `${t?.slug || ''} ${t?.label || ''}`.toLowerCase())
    .join(' ');
  const catStr = typeof categoryRaw === 'string' ? categoryRaw.toLowerCase().trim() : '';
  const metaHaystack = `${catStr} ${tagsList}`.trim();
  const titleLower = titleEn.toLowerCase();
  const haystack = `${titleLower} ${metaHaystack}`;

  // 1. Prioritize tags/category for Sports & Esports strict isolation
  if (
    /\b(sports|soccer|football|basketball|baseball|hockey|tennis|golf|mma|boxing|esports|counter-strike|cs2|dota|league-of-legends|nba|nfl|mlb|nhl|epl|ucl)\b/i.test(
      metaHaystack
    ) ||
    SPORTS_ESPORTS_PATTERN.test(haystack)
  ) {
    return 'sports';
  }

  const hasPoliticsLegislative = POLITICS_LEGISLATIVE_PATTERN.test(haystack);
  const hasCryptoTagOrTitle =
    /\b(crypto|bitcoin|ethereum|solana|defi|nft|web3|memecoins?)\b/i.test(metaHaystack) ||
    CRYPTO_PRICE_PATTERN.test(haystack);

  // 2. Drop pure crypto price/token bets; retain Congressional legislation / regulatory politics
  if (hasCryptoTagOrTitle && !hasPoliticsLegislative) {
    return null;
  }

  // 3. Tag/category priority for Politics / Economy / Tech
  if (/\b(politic|geopolitic|election|government|policy|world)\b/i.test(metaHaystack)) {
    return 'politics';
  }
  if (/\b(tech|science|ai|artificial-intelligence|software|hardware)\b/i.test(metaHaystack)) {
    // Unless strictly tariff/macro economics
    if (ECONOMY_PATTERN.test(titleLower) && !TECH_PATTERN.test(titleLower)) {
      return 'economy';
    }
    return 'tech';
  }
  if (/\b(econ|finance|macro|business|fed|markets|commodit)\b/i.test(metaHaystack)) {
    return 'economy';
  }

  if (hasPoliticsLegislative) return 'politics';
  if (ECONOMY_PATTERN.test(haystack)) return 'economy';
  if (TECH_PATTERN.test(haystack)) return 'tech';

  return 'economy';
}

// -----------------------------------------------------------------------------
// Linked Macro / Opening-Gap Asset Extraction (Hidden on Sports)
// -----------------------------------------------------------------------------

export function extractRelatedAssets(
  titleEn: string,
  category: PolymarketCardCategory
): PolymarketRelatedAsset[] {
  if (category === 'sports') return [];
  const s = titleEn.toLowerCase();
  const assets: PolymarketRelatedAsset[] = [];
  const pushUnique = (item: PolymarketRelatedAsset) => {
    if (!assets.some((a) => a.label === item.label)) {
      assets.push(item);
    }
  };

  if (
    /\b(gold|xau|fed|fomc|rate\s+cut|rate\s+hike|inflation|cpi|pce|recession|tariff|tariffs|iran|israel|middle\s+east|ceasefire|russia|ukraine)\b/i.test(
      s
    )
  ) {
    pushUnique({ label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' });
  }
  if (
    /\b(fed|fomc|cpi|pce|tariff|tariffs|ai|nvidia|tsmc|semiconductor|openai|google|anthropic|nasdaq|recession|rate\s+cut)\b/i.test(
      s
    )
  ) {
    pushUnique({ label: 'NDX100', targetTab: 'index' });
  }
  if (
    /\b(tariff|tariffs|china|pboc|fed|fomc|rate\s+cut|treasury|usd|dxy|cpi|recession)\b/i.test(
      s
    )
  ) {
    pushUnique({ label: 'USD/CNH', targetTab: 'forex' });
  }
  if (/\b(silver|xag)\b/i.test(s)) {
    pushUnique({ label: 'XAG/USD', targetTab: 'metal', metalCode: 'AG' });
  }
  if (
    /\b(copper|manufacturing|pmi|grid|electrification|data\s+center)\b/i.test(s)
  ) {
    pushUnique({ label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' });
  }
  if (/\b(oil|crude|wti|opec|hormuz|iran|sanctions|russia)\b/i.test(s)) {
    pushUnique({
      label: 'WTI/Crude',
      targetTab: 'energy',
      energySubCategory: 'crude',
      energySymbol: 'hf_CL',
    });
  }
  if (/\b(natural\s+gas|lng)\b/i.test(s)) {
    pushUnique({
      label: 'NG/LNG',
      targetTab: 'energy',
      energySubCategory: 'gas',
      energySymbol: 'hf_NG',
    });
  }

  return assets.slice(0, 3);
}

// -----------------------------------------------------------------------------
// Time-Series, Single-Market Multi-Outcome Expansion, 3-Way Draw & Sports Merge
// -----------------------------------------------------------------------------

const MONTH_INDEX_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function parseOptionChronoKey(label: string): number | null {
  const s = label.trim().toLowerCase();
  if (!s) return null;

  const iso = s.match(/^(20\d{2})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/);
  if (iso) {
    return Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3] || 1);
  }
  const q1 = s.match(/\bq([1-4])\s*(20\d{2})\b/);
  if (q1) return Number(q1[2]) * 10000 + Number(q1[1]) * 300;
  const q2 = s.match(/\b(20\d{2})\s*q([1-4])\b/);
  if (q2) return Number(q2[1]) * 10000 + Number(q2[2]) * 300;

  const mdy = s.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d{2}))?\b/
  );
  if (mdy) {
    const month = MONTH_INDEX_MAP[mdy[1]] || 0;
    const day = Number(mdy[2]) || 1;
    const year = mdy[3] ? Number(mdy[3]) : 2026;
    if (month > 0) return year * 10000 + month * 100 + day;
  }

  const my = s.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})\b/
  );
  if (my) {
    const month = MONTH_INDEX_MAP[my[1]] || 0;
    const year = Number(my[2]) || 2026;
    if (month > 0) return year * 10000 + month * 100 + 1;
  }

  return null;
}

function extractConciseQuestionLabel(question: unknown, eventTitle: string): string {
  const q = typeof question === 'string' ? normalizeEnKey(question) : '';
  if (!q) return 'Option';
  if (q === eventTitle) return 'Yes';
  return q.replace(/\?$/, '').slice(0, 96);
}

function detectOracleStatus(rawObj: {
  umaResolutionStatus?: unknown;
  resolutionStatus?: unknown;
  disputed?: unknown;
  proposed?: unknown;
}): 'proposed' | 'disputed' | null {
  if (rawObj.disputed === true) return 'disputed';
  const statusStr = String(rawObj.umaResolutionStatus ?? rawObj.resolutionStatus ?? '')
    .trim()
    .toLowerCase();
  if (statusStr.includes('disput')) return 'disputed';
  if (statusStr.includes('propos') || rawObj.proposed === true) return 'proposed';
  return null;
}

function isDrawLabel(label: string): boolean {
  return /^(draw|tie|x|平局|和局)$/i.test(label.trim()) || /\b(draw|tie)\b/i.test(label);
}

function detectSportsLeague(titleEn: string, tagsRaw: unknown): string | undefined {
  const tagsStr = safeParseArray<{ label?: string; slug?: string }>(tagsRaw)
    .map((t) => `${t?.label || ''} ${t?.slug || ''}`)
    .join(' ');
  const combined = `${titleEn} ${tagsStr}`.toLowerCase();
  if (/\b(premier\s*league|epl)\b/.test(combined)) return 'EPL 英超';
  if (/\b(champions\s*league|ucl)\b/.test(combined)) return 'UCL 欧冠';
  if (/\b(la\s*liga)\b/.test(combined)) return 'La Liga 西甲';
  if (/\b(serie\s*a)\b/.test(combined)) return 'Serie A 意甲';
  if (/\b(bundesliga)\b/.test(combined)) return 'Bundesliga 德甲';
  if (/\b(nba)\b/.test(combined)) return 'NBA';
  if (/\b(nfl)\b/.test(combined)) return 'NFL';
  if (/\b(nhl)\b/.test(combined)) return 'NHL';
  if (/\b(mlb)\b/.test(combined)) return 'MLB';
  if (/\b(ufc|mma)\b/.test(combined)) return 'UFC / MMA';
  if (/\b(cs2|counter-strike)\b/.test(combined)) return 'CS2 Esports';
  if (/\b(dota\s*2?)\b/.test(combined)) return 'Dota 2';
  if (/\b(league\s*of\s*legends|lol|lpl|lck)\b/.test(combined)) return 'LoL Esports';
  if (/\b(valorant)\b/.test(combined)) return 'Valorant';
  if (/\b(atp|wta)\b/.test(combined)) return 'ATP / WTA';
  return 'Sports';
}

function buildThreeWayTriadFromArrays(
  outcomes: unknown[],
  prices: unknown[],
  marketDelta: number | null
): PolymarketThreeWayCell[] | undefined {
  if (outcomes.length !== 3 || prices.length < 3) return undefined;
  const cells = outcomes.map((o, idx) => {
    const labelEn = normalizeEnKey(String(o || `Outcome ${idx + 1}`));
    const p = toFiniteNumber(prices[idx]);
    const prob = p !== null ? Number((Math.max(0, Math.min(1, p)) * 100).toFixed(1)) : 0;
    return { labelEn, prob, idx };
  });
  const drawCell = cells.find((c) => isDrawLabel(c.labelEn));
  if (!drawCell) return undefined;
  const sideCells = cells.filter((c) => c.idx !== drawCell.idx);
  if (sideCells.length !== 2) return undefined;
  return [
    {
      role: 'home',
      labelEn: sideCells[0].labelEn,
      prob: sideCells[0].prob,
      oneDayChangePctPts: marketDelta,
    },
    {
      role: 'draw',
      labelEn: drawCell.labelEn,
      prob: drawCell.prob,
      oneDayChangePctPts: null,
    },
    {
      role: 'away',
      labelEn: sideCells[1].labelEn,
      prob: sideCells[1].prob,
      oneDayChangePctPts:
        marketDelta !== null ? Number((-marketDelta).toFixed(1)) : null,
    },
  ];
}

function parseSportsMatchSignature(
  titleEn: string,
  utcDate: string
): { key: string; cleanTitle: string } | null {
  const clean = normalizeEnKey(titleEn)
    .replace(/^(epl|ucl|nba|nfl|nhl|mlb|cs2|dota\s*2|lol|valorant|atp|wta)\s*[:|-]\s*/i, '')
    .replace(/\s*[-:|]\s*(moneyline|spread|total|totals|over\/under|o\/u|handicap|bo3|bo5|map\s*\d+).*$/i, '')
    .replace(/\?$/, '')
    .trim();
  const vsMatch = clean.match(/^(.+?)\s+(?:vs\.?|v\.?|@)\s+(.+)$/i);
  if (!vsMatch) return null;
  const normTeam = (raw: string) =>
    raw
      .replace(/^(will|can)\s+/i, '')
      .replace(/\s+\((?:bo3|bo5|[+-]?\d+(?:\.\d+)?)\)$/i, '')
      .replace(/\s+(on\s+20\d{2}.*|win.*)$/i, '')
      .replace(/\b(fc|cf|sc)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  const teamA = normTeam(vsMatch[1]);
  const teamB = normTeam(vsMatch[2]);
  if (!teamA || !teamB) return null;
  const sortedPair = [teamA, teamB].sort().join('__');
  return {
    key: `${utcDate}::${sortedPair}`,
    cleanTitle: `${vsMatch[1].trim()} vs ${vsMatch[2].replace(/\s+on\s+20\d{2}.*$/i, '').trim()}`,
  };
}

function parseTimestampMs(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const t = Date.parse(raw);
  return Number.isFinite(t) ? t : undefined;
}

interface RawGammaMarket {
  id?: unknown;
  question?: unknown;
  groupItemTitle?: unknown;
  outcomes?: unknown;
  outcomePrices?: unknown;
  positionIds?: unknown;
  clobTokenIds?: unknown;
  oneDayPriceChange?: unknown;
  umaResolutionStatus?: unknown;
  resolutionStatus?: unknown;
  disputed?: unknown;
  proposed?: unknown;
  closed?: unknown;
  endDate?: unknown;
  volume?: unknown;
  volumeNum?: unknown;
}

interface RawGammaEvent {
  id?: unknown;
  slug?: unknown;
  title?: unknown;
  category?: unknown;
  liquidity?: unknown;
  volume?: unknown;
  volume24hr?: unknown;
  createdAt?: unknown;
  startDate?: unknown;
  eventDate?: unknown;
  endDate?: unknown;
  closed?: unknown;
  ended?: unknown;
  umaResolutionStatus?: unknown;
  resolutionStatus?: unknown;
  disputed?: unknown;
  tags?: unknown;
  markets?: unknown;
}

export function parsePolymarketEventsPayload(rawPayload: unknown): PolymarketEventItem[] {
  const rawList = safeParseArray<RawGammaEvent>(rawPayload);
  const preliminary: PolymarketEventItem[] = [];
  const nowUtcDate = new Date().toISOString().slice(0, 10);

  for (const ev of rawList) {
    if (!ev || typeof ev !== 'object') continue;
    const id = String(ev.id || ev.slug || '').trim();
    const titleEn = typeof ev.title === 'string' ? normalizeEnKey(ev.title) : '';
    if (!id || !titleEn) continue;

    const category = classifyPolymarketEvent(titleEn, ev.tags, ev.category);
    if (!category) continue; // Strictly excludes non-political crypto price bets

    const isSports = category === 'sports';
    const evOracle = detectOracleStatus(ev);
    const evEnded =
      ev.closed === true ||
      ev.ended === true ||
      String(ev.umaResolutionStatus || '').toLowerCase() === 'resolved';

    if (ev.closed === true && !isSports) continue;

    const liquidityVal = safeNonNegNumber(ev.liquidity, 0);
    const evVolumeVal = safeNonNegNumber(ev.volume, 0);
    const volume24hr = safeNonNegNumber(ev.volume24hr, evVolumeVal);
    if (Math.max(liquidityVal, evVolumeVal) < 1000 && !isSports) continue;

    const rawMarkets = Array.isArray(ev.markets)
      ? (ev.markets as RawGammaMarket[])
      : safeParseArray<RawGammaMarket>(ev.markets);
    if (rawMarkets.length === 0) continue;

    const eventEndDate = formatPolymarketEndDate(ev.endDate || ev.eventDate || ev.startDate);
    const sportsUtcDate = formatPolymarketEndDate(ev.eventDate || ev.startDate || ev.endDate);
    const sportsStartIso =
      typeof (ev.eventDate || ev.startDate || ev.endDate) === 'string'
        ? String(ev.eventDate || ev.startDate || ev.endDate)
        : undefined;
    const sportsLeague = isSports ? detectSportsLeague(titleEn, ev.tags) : undefined;
    const listedAtMs =
      parseTimestampMs(ev.startDate) ??
      parseTimestampMs(ev.createdAt);
    const relatedAssets = extractRelatedAssets(titleEn, category);

    // Single Market Event: auto-expand if >= 3 outcomes
    if (rawMarkets.length === 1) {
      const m = rawMarkets[0];
      if (!m || (m.closed === true && !isSports)) continue;

      const mOracle = detectOracleStatus(m) || evOracle;
      const prices = safeParseArray<string | number>(m.outcomePrices);
      const outcomes = safeParseArray<string>(m.outcomes);
      const clobTokenIds = safeParseArray<string>(m.clobTokenIds).map(String);
      const positionIds = safeParseArray<string>(m.positionIds).map(String);
      const tokenPool = clobTokenIds.length > 0 ? clobTokenIds : positionIds;
      const oneDayChangePctPts = normalizeDeltaPctPts(m.oneDayPriceChange);
      const mVol = safeNonNegNumber(m.volume ?? m.volumeNum, evVolumeVal);
      const mEnd = formatPolymarketEndDate(m.endDate) || eventEndDate;
      const sportsSig = isSports ? parseSportsMatchSignature(titleEn, sportsUtcDate) : null;

      // Case A: Single market with >= 3 outcomes
      if (outcomes.length >= 3 && prices.length >= 3) {
        const threeWayTriad = buildThreeWayTriadFromArrays(outcomes, prices, oneDayChangePctPts);
        if (isSports && threeWayTriad) {
          const p0 = toFiniteNumber(prices[0]) ?? 0;
          const isLocked = p0 <= 0.005 || p0 >= 0.995;
          const isSettled =
            evEnded ||
            m.closed === true ||
            isLocked ||
            (sportsUtcDate !== '--' && sportsUtcDate < nowUtcDate);

          const optLabel =
            typeof m.groupItemTitle === 'string' && m.groupItemTitle.trim()
              ? normalizeEnKey(m.groupItemTitle)
              : extractConciseQuestionLabel(m.question, titleEn);

          preliminary.push({
            id,
            slug: typeof ev.slug === 'string' ? ev.slug : id,
            titleEn: sportsSig ? sportsSig.cleanTitle : titleEn,
            category,
            isBinary: false,
            isTimeSeries: false,
            isOracleVerifying: Boolean(mOracle),
            oracleStatusLabel: mOracle ?? undefined,
            isSettled,
            listedAtMs,
            sportsMatchKey: sportsSig?.key,
            sportsUtcDate,
            sportsStartIso,
            sportsLeague,
            mergedMarketCount: 1,
            yesProb: threeWayTriad[0].prob,
            oneDayChangePctPts,
            volume24hr,
            totalVolume: mVol,
            liquidity: liquidityVal > 0 ? liquidityVal : Math.max(0, mVol * 0.12),
            endDate: eventEndDate,
            relatedAssets: [],
            options: [
              {
                id: String(m.id || `${id}-m0`),
                labelEn: optLabel === 'Yes' ? 'Match Winner (1X2)' : optLabel,
                prob: threeWayTriad[0].prob,
                noProb: Number((100 - threeWayTriad[0].prob).toFixed(1)),
                oneDayChangePctPts,
                endDate: mEnd,
                volume: mVol,
                timeOrderKey: null,
                isOtherPlaceholder: false,
                isOracleVerifying: Boolean(mOracle),
                isSettled,
                clobTokenIds: tokenPool.length > 0 ? tokenPool : undefined,
                positionIds: positionIds.length > 0 ? positionIds : undefined,
                threeWayTriad,
              },
            ],
          });
          continue;
        }

        // Expand >= 3 outcomes into multi-option list, filtering < 0.5% outcomes
        const expandedOpts: PolymarketMarketOption[] = [];
        const perOutcomeVol = outcomes.length > 0 ? mVol / outcomes.length : mVol;
        for (let i = 0; i < outcomes.length; i += 1) {
          const p = toFiniteNumber(prices[i]);
          if (p === null || p < 0 || p > 1) continue;
          if (p < 0.005) continue; // Filter < 0.5% invalid sub-items
          const labelEn = normalizeEnKey(String(outcomes[i] || `Option ${i + 1}`));
          const prob = Number((p * 100).toFixed(1));
          const tok = tokenPool[i] ? [tokenPool[i]] : undefined;
          expandedOpts.push({
            id: `${String(m.id || id)}-o${i}`,
            labelEn,
            prob,
            noProb: Number((100 - prob).toFixed(1)),
            oneDayChangePctPts: i === 0 ? oneDayChangePctPts : null,
            endDate: mEnd,
            volume: Math.round(perOutcomeVol),
            timeOrderKey: parseOptionChronoKey(labelEn),
            isOtherPlaceholder: isOtherFieldOption(labelEn),
            isOracleVerifying: Boolean(mOracle),
            isSettled: m.closed === true,
            clobTokenIds: tok,
            positionIds: positionIds[i] ? [positionIds[i]] : undefined,
          });
        }

        if (expandedOpts.length === 0) continue;
        expandedOpts.sort((a, b) => {
          if (a.isOtherPlaceholder !== b.isOtherPlaceholder) {
            return a.isOtherPlaceholder ? 1 : -1;
          }
          return b.prob - a.prob;
        });

        const sumVol = expandedOpts.reduce((acc, o) => acc + safeNonNegNumber(o.volume, 0), 0);
        const totalVol = sumVol > 0 ? sumVol : mVol;
        preliminary.push({
          id,
          slug: typeof ev.slug === 'string' ? ev.slug : id,
          titleEn: sportsSig ? sportsSig.cleanTitle : titleEn,
          category,
          isBinary: false,
          isTimeSeries: false,
          isOracleVerifying: Boolean(mOracle),
          oracleStatusLabel: mOracle ?? undefined,
          isSettled: evEnded || m.closed === true,
          listedAtMs,
          sportsMatchKey: sportsSig?.key,
          sportsUtcDate: isSports ? sportsUtcDate : undefined,
          sportsStartIso: isSports ? sportsStartIso : undefined,
          sportsLeague,
          mergedMarketCount: expandedOpts.length,
          yesProb: expandedOpts[0].prob,
          oneDayChangePctPts,
          volume24hr,
          totalVolume: totalVol,
          liquidity: liquidityVal > 0 ? liquidityVal : Math.max(0, totalVol * 0.12),
          endDate: eventEndDate,
          relatedAssets,
          options: expandedOpts,
        });
        continue;
      }

      // Case B: Standard single binary market (2 outcomes)
      const p = toFiniteNumber(prices[0]);
      if (p === null || p < 0 || p > 1) continue;
      if (p < 0.005 && !isSports) continue; // Filter < 0.5% invalid sub-items
      const isLocked = p <= 0.005 || p >= 0.995;
      if (isLocked && !isSports) continue;

      const yesProb = Number((p * 100).toFixed(1));
      const noProb = Number((100 - yesProb).toFixed(1));

      const optLabel =
        typeof m.groupItemTitle === 'string' && m.groupItemTitle.trim()
          ? normalizeEnKey(m.groupItemTitle)
          : isSports && outcomes[0] && outcomes[1]
          ? `${normalizeEnKey(String(outcomes[0]))} vs ${normalizeEnKey(String(outcomes[1]))}`
          : outcomes[0]
          ? normalizeEnKey(String(outcomes[0]))
          : 'Yes';

      const isSettled =
        evEnded ||
        m.closed === true ||
        (isSports && (isLocked || (sportsUtcDate !== '--' && sportsUtcDate < nowUtcDate)));

      preliminary.push({
        id,
        slug: typeof ev.slug === 'string' ? ev.slug : id,
        titleEn: sportsSig ? sportsSig.cleanTitle : titleEn,
        category,
        isBinary: !isSports,
        isTimeSeries: false,
        isOracleVerifying: Boolean(mOracle),
        oracleStatusLabel: mOracle ?? undefined,
        isSettled,
        listedAtMs,
        sportsMatchKey: sportsSig?.key,
        sportsUtcDate: isSports ? sportsUtcDate : undefined,
        sportsStartIso: isSports ? sportsStartIso : undefined,
        sportsLeague,
        mergedMarketCount: 1,
        yesProb,
        oneDayChangePctPts,
        volume24hr,
        totalVolume: mVol,
        liquidity: liquidityVal > 0 ? liquidityVal : Math.max(0, mVol * 0.12),
        endDate: eventEndDate,
        relatedAssets,
        options: [
          {
            id: String(m.id || `${id}-m0`),
            labelEn: optLabel,
            marketGroupEn: isSports && outcomes[1] ? `${String(outcomes[0])}||${String(outcomes[1])}` : undefined,
            prob: yesProb,
            noProb,
            oneDayChangePctPts,
            endDate: mEnd,
            volume: mVol,
            timeOrderKey: parseOptionChronoKey(optLabel),
            isOtherPlaceholder: isOtherFieldOption(optLabel),
            isOracleVerifying: Boolean(mOracle),
            isSettled,
            clobTokenIds: tokenPool.length > 0 ? tokenPool : undefined,
            positionIds: positionIds.length > 0 ? positionIds : undefined,
          },
        ],
      });
      continue;
    }

    // Multi-market event
    const activeOptions: PolymarketMarketOption[] = [];
    let anyChildOracle: 'proposed' | 'disputed' | null = evOracle;

    for (let idx = 0; idx < rawMarkets.length; idx += 1) {
      const m = rawMarkets[idx];
      if (!m) continue;
      if (m.closed === true) continue; // Strictly filter closed sub-markets

      const mOracle = detectOracleStatus(m);
      if (mOracle === 'disputed') anyChildOracle = 'disputed';
      else if (mOracle === 'proposed' && !anyChildOracle) anyChildOracle = 'proposed';

      const prices = safeParseArray<string | number>(m.outcomePrices);
      const outcomes = safeParseArray<string>(m.outcomes);
      const clobTokenIds = safeParseArray<string>(m.clobTokenIds).map(String);
      const positionIds = safeParseArray<string>(m.positionIds).map(String);
      const tokenPool = clobTokenIds.length > 0 ? clobTokenIds : positionIds;

      const p = toFiniteNumber(prices[0]);
      if (p === null || p < 0 || p > 1) continue;
      if (p < 0.005) continue; // Filter win rate < 0.5% invalid sub-items
      const isLocked = p >= 0.995;
      if (isLocked && !isSports) continue;

      const labelEn =
        typeof m.groupItemTitle === 'string' && m.groupItemTitle.trim()
          ? normalizeEnKey(m.groupItemTitle)
          : extractConciseQuestionLabel(m.question, titleEn);

      const prob = Number((p * 100).toFixed(1));
      const noProb = Number((100 - prob).toFixed(1));
      const oneDayChangePctPts = normalizeDeltaPctPts(m.oneDayPriceChange);
      const threeWayTriad = buildThreeWayTriadFromArrays(outcomes, prices, oneDayChangePctPts);

      activeOptions.push({
        id: String(m.id || `${id}-m${idx}`),
        labelEn,
        marketGroupEn:
          isSports && outcomes[0] && outcomes[1] && !isDrawLabel(String(outcomes[0]))
            ? `${String(outcomes[0])}||${String(outcomes[1])}`
            : undefined,
        prob,
        noProb,
        oneDayChangePctPts,
        endDate: formatPolymarketEndDate(m.endDate) || eventEndDate,
        volume: safeNonNegNumber(m.volume ?? m.volumeNum, 0),
        timeOrderKey: parseOptionChronoKey(labelEn),
        isOtherPlaceholder: isOtherFieldOption(labelEn),
        isOracleVerifying: Boolean(mOracle),
        isSettled: m.closed === true || isLocked,
        clobTokenIds: tokenPool.length > 0 ? tokenPool : undefined,
        positionIds: positionIds.length > 0 ? positionIds : undefined,
        threeWayTriad,
      });
    }

    if (activeOptions.length === 0) continue;

    // Detect if 3 child markets represent a Soccer 3-Way Match (Home / Draw / Away)
    if (isSports && activeOptions.length === 3) {
      const drawChild = activeOptions.find((o) => isDrawLabel(o.labelEn));
      if (drawChild) {
        const sides = activeOptions.filter((o) => o.id !== drawChild.id);
        if (sides.length === 2) {
          const syntheticTriad: PolymarketThreeWayCell[] = [
            {
              role: 'home',
              labelEn: sides[0].labelEn,
              prob: sides[0].prob,
              oneDayChangePctPts: sides[0].oneDayChangePctPts,
            },
            {
              role: 'draw',
              labelEn: drawChild.labelEn,
              prob: drawChild.prob,
              oneDayChangePctPts: drawChild.oneDayChangePctPts,
            },
            {
              role: 'away',
              labelEn: sides[1].labelEn,
              prob: sides[1].prob,
              oneDayChangePctPts: sides[1].oneDayChangePctPts,
            },
          ];
          const combinedVol = activeOptions.reduce((s, o) => s + o.volume, 0);
          activeOptions.splice(0, activeOptions.length, {
            ...activeOptions[0],
            labelEn: 'Match Winner (1X2)',
            volume: combinedVol,
            threeWayTriad: syntheticTriad,
          });
        }
      }
    }

    const chronoCount = activeOptions.filter((o) => o.timeOrderKey !== null).length;
    const isTimeSeries =
      !isSports &&
      activeOptions.length >= 2 &&
      chronoCount >= Math.max(2, Math.ceil(activeOptions.length * 0.6));

    // Sort with Other / Field placeholders strictly pushed to bottom
    activeOptions.sort((a, b) => {
      if (a.isOtherPlaceholder !== b.isOtherPlaceholder) {
        return a.isOtherPlaceholder ? 1 : -1;
      }
      if (isTimeSeries) {
        if (a.timeOrderKey !== null && b.timeOrderKey !== null) {
          return a.timeOrderKey - b.timeOrderKey;
        }
        if (a.timeOrderKey !== null) return -1;
        if (b.timeOrderKey !== null) return 1;
      }
      return b.prob - a.prob;
    });

    const sumActiveVolume = activeOptions.reduce(
      (acc, opt) => acc + safeNonNegNumber(opt.volume, 0),
      0
    );
    const totalVolume = sumActiveVolume > 0 ? sumActiveVolume : Math.max(volume24hr, evVolumeVal);
    const liquidity = liquidityVal > 0 ? liquidityVal : Math.max(0, totalVolume * 0.12);

    const isBinary =
      !isSports &&
      activeOptions.length === 1 &&
      activeOptions[0].labelEn.toLowerCase() === 'yes' &&
      !activeOptions[0].threeWayTriad;

    const sportsSig = isSports ? parseSportsMatchSignature(titleEn, sportsUtcDate) : null;
    const isSettled =
      evEnded ||
      (isSports &&
        (activeOptions.every((o) => o.isSettled) ||
          (sportsUtcDate !== '--' && sportsUtcDate < nowUtcDate)));

    preliminary.push({
      id,
      slug: typeof ev.slug === 'string' ? ev.slug : id,
      titleEn: sportsSig ? sportsSig.cleanTitle : titleEn,
      category,
      isBinary,
      isTimeSeries,
      isOracleVerifying: Boolean(anyChildOracle),
      oracleStatusLabel: anyChildOracle ?? undefined,
      isSettled,
      listedAtMs,
      sportsMatchKey: sportsSig?.key,
      sportsUtcDate: isSports ? sportsUtcDate : undefined,
      sportsStartIso: isSports ? sportsStartIso : undefined,
      sportsLeague,
      mergedMarketCount: activeOptions.length,
      yesProb: activeOptions[0].prob,
      oneDayChangePctPts: activeOptions[0].oneDayChangePctPts,
      volume24hr,
      totalVolume,
      liquidity,
      endDate: eventEndDate,
      relatedAssets,
      options: activeOptions,
    });
  }

  // Merge same-match Sports events by UTC Date + Normalized Matchup Teams
  const finalEvents: PolymarketEventItem[] = [];
  const sportsMergeMap = new Map<string, PolymarketEventItem>();

  for (const item of preliminary) {
    if (item.category !== 'sports' || !item.sportsMatchKey) {
      finalEvents.push(item);
      continue;
    }

    const existing = sportsMergeMap.get(item.sportsMatchKey);
    if (!existing) {
      sportsMergeMap.set(item.sportsMatchKey, {
        ...item,
        options: item.options.map((o) => ({ ...o })),
      });
    } else {
      const mergedOpts = [...existing.options, ...item.options];
      const seenOptIds = new Set<string>();
      const dedupOpts: PolymarketMarketOption[] = [];
      for (const opt of mergedOpts) {
        if (!seenOptIds.has(opt.id)) {
          seenOptIds.add(opt.id);
          dedupOpts.push(opt);
        }
      }
      dedupOpts.sort((a, b) => {
        if (a.threeWayTriad && !b.threeWayTriad) return -1;
        if (!a.threeWayTriad && b.threeWayTriad) return 1;
        if (a.isOtherPlaceholder !== b.isOtherPlaceholder) {
          return a.isOtherPlaceholder ? 1 : -1;
        }
        return b.prob - a.prob;
      });
      existing.options = dedupOpts;
      existing.mergedMarketCount += item.mergedMarketCount;
      existing.volume24hr = safeNonNegNumber(existing.volume24hr + item.volume24hr, 0);
      const sumOptsVol = dedupOpts.reduce((acc, o) => acc + safeNonNegNumber(o.volume, 0), 0);
      existing.totalVolume =
        sumOptsVol > 0
          ? sumOptsVol
          : safeNonNegNumber(existing.totalVolume + item.totalVolume, 0);
      existing.liquidity = safeNonNegNumber(existing.liquidity + item.liquidity, 0);
      existing.isSettled = existing.isSettled && item.isSettled;
      existing.isOracleVerifying = existing.isOracleVerifying || item.isOracleVerifying;
      existing.isBinary = false;
    }
  }

  for (const mergedSport of sportsMergeMap.values()) {
    finalEvents.push(mergedSport);
  }

  // Sink settled/closing sports matches to bottom; sort active by 24h volume
  finalEvents.sort((a, b) => {
    if (a.category === 'sports' && b.category === 'sports' && a.isSettled !== b.isSettled) {
      return a.isSettled ? 1 : -1;
    }
    return b.volume24hr - a.volume24hr;
  });

  return finalEvents;
}

// -----------------------------------------------------------------------------
// 0ms Built-In High-Fidelity Snapshot (>=2 Complete Events for Politics, Economy, Tech, Sports)
// -----------------------------------------------------------------------------

const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;

export const BUILTIN_POLYMARKET_SNAPSHOT: PolymarketEventItem[] = [
  // POLITICS (3 events: Congress crypto regulation binary, Tariff multi-option with Other, Oracle Verifying)
  {
    id: 'snap-pol-clarity-bill',
    slug: 'us-congress-clarity-crypto-bill-2026',
    titleEn: 'Will U.S. Congress pass the CLARITY Market Structure Bill in 2026?',
    category: 'politics',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 1,
    yesProb: 62.5,
    oneDayChangePctPts: 4.8,
    volume24hr: 1_840_000,
    totalVolume: 9_620_000,
    liquidity: 620_000,
    endDate: '2026-12-31',
    relatedAssets: [
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
      { label: 'NDX100', targetTab: 'index' },
    ],
    options: [
      {
        id: 'snap-pol-clarity-m0',
        labelEn: 'Yes',
        prob: 62.5,
        noProb: 37.5,
        oneDayChangePctPts: 4.8,
        endDate: '2026-12-31',
        volume: 9_620_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },
  {
    id: 'snap-pol-tariff-ceilings',
    slug: 'us-average-import-tariff-rate-q4-2026',
    titleEn: 'US Effective Average Import Tariff Rate Tier by Year-End',
    category: 'politics',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 4,
    yesProb: 46.2,
    oneDayChangePctPts: -3.4,
    volume24hr: 2_310_000,
    totalVolume: 14_500_000,
    liquidity: 880_000,
    endDate: '2026-12-31',
    relatedAssets: [
      { label: 'USD/CNH', targetTab: 'forex' },
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
      { label: 'NDX100', targetTab: 'index' },
    ],
    options: [
      {
        id: 'snap-pol-tar-1',
        labelEn: '12% to 18% Effective Tariff',
        prob: 46.2,
        noProb: 53.8,
        oneDayChangePctPts: -3.4,
        endDate: '2026-12-31',
        volume: 6_100_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-pol-tar-2',
        labelEn: 'Above 18% Effective Tariff',
        prob: 31.8,
        noProb: 68.2,
        oneDayChangePctPts: 2.9,
        endDate: '2026-12-31',
        volume: 4_850_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-pol-tar-3',
        labelEn: 'Below 12% via Bilateral Exemptions',
        prob: 16.4,
        noProb: 83.6,
        oneDayChangePctPts: 0.6,
        endDate: '2026-12-31',
        volume: 2_450_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-pol-tar-other',
        labelEn: 'Other',
        prob: 5.6,
        noProb: 94.4,
        oneDayChangePctPts: 0,
        endDate: '2026-12-31',
        volume: 1_100_000,
        timeOrderKey: null,
        isOtherPlaceholder: true,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },
  {
    id: 'snap-pol-ceasefire-oracle',
    slug: 'hormuz-maritime-security-sanctions-review',
    titleEn: 'Will G7 & Middle East Maritime Escort Sanctions Mechanism Trigger Waiver?',
    category: 'politics',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: true,
    oracleStatusLabel: 'proposed',
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 1,
    yesProb: 54.0,
    oneDayChangePctPts: 9.2,
    volume24hr: 960_000,
    totalVolume: 5_240_000,
    liquidity: 410_000,
    endDate: '2026-12-20',
    relatedAssets: [
      {
        label: 'WTI/Crude',
        targetTab: 'energy',
        energySubCategory: 'crude',
        energySymbol: 'hf_CL',
      },
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
    ],
    options: [
      {
        id: 'snap-pol-ora-m0',
        labelEn: 'Yes',
        prob: 54.0,
        noProb: 46.0,
        oneDayChangePctPts: 9.2,
        endDate: '2026-12-20',
        volume: 5_240_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: true,
        isSettled: false,
      },
    ],
  },

  // ECONOMY (3 events: FOMC multi-option with Field, US Core CPI binary, LME Copper binary)
  {
    id: 'snap-econ-fed-dec',
    slug: 'fed-decision-december-2026',
    titleEn: 'Federal Reserve FOMC Interest Rate Decision in December 2026',
    category: 'economy',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 4,
    yesProb: 68.4,
    oneDayChangePctPts: 5.2,
    volume24hr: 5_420_000,
    totalVolume: 38_900_000,
    liquidity: 1_950_000,
    endDate: '2026-12-18',
    relatedAssets: [
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
      { label: 'NDX100', targetTab: 'index' },
      { label: 'USD/CNH', targetTab: 'forex' },
    ],
    options: [
      {
        id: 'snap-econ-fed-1',
        labelEn: '25 bps decrease',
        prob: 68.4,
        noProb: 31.6,
        oneDayChangePctPts: 5.2,
        endDate: '2026-12-18',
        volume: 22_100_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-econ-fed-2',
        labelEn: 'No change',
        prob: 24.5,
        noProb: 75.5,
        oneDayChangePctPts: -4.1,
        endDate: '2026-12-18',
        volume: 11_400_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-econ-fed-3',
        labelEn: '50+ bps decrease',
        prob: 5.8,
        noProb: 94.2,
        oneDayChangePctPts: -1.1,
        endDate: '2026-12-18',
        volume: 4_120_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-econ-fed-field',
        labelEn: 'Field',
        prob: 1.3,
        noProb: 98.7,
        oneDayChangePctPts: 0,
        endDate: '2026-12-18',
        volume: 1_280_000,
        timeOrderKey: null,
        isOtherPlaceholder: true,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },
  {
    id: 'snap-econ-us-cpi',
    slug: 'us-core-cpi-below-2-7-q1-2027',
    titleEn: 'Will U.S. Core CPI YoY print below 2.7% in Q1 2027?',
    category: 'economy',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 1,
    yesProb: 41.8,
    oneDayChangePctPts: -2.6,
    volume24hr: 1_450_000,
    totalVolume: 8_120_000,
    liquidity: 540_000,
    endDate: '2027-03-31',
    relatedAssets: [
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
      { label: 'NDX100', targetTab: 'index' },
      { label: 'USD/CNH', targetTab: 'forex' },
    ],
    options: [
      {
        id: 'snap-econ-cpi-m0',
        labelEn: 'Yes',
        prob: 41.8,
        noProb: 58.2,
        oneDayChangePctPts: -2.6,
        endDate: '2027-03-31',
        volume: 8_120_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },
  {
    id: 'snap-econ-gold-copper',
    slug: 'lme-copper-exceed-13200-q1-2027',
    titleEn: 'Will LME Copper exceed $13,200/t before March 2027?',
    category: 'economy',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 1,
    yesProb: 57.3,
    oneDayChangePctPts: 3.9,
    volume24hr: 1_190_000,
    totalVolume: 6_340_000,
    liquidity: 470_000,
    endDate: '2027-03-01',
    relatedAssets: [
      { label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' },
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
    ],
    options: [
      {
        id: 'snap-econ-cu-m0',
        labelEn: 'Yes',
        prob: 57.3,
        noProb: 42.7,
        oneDayChangePctPts: 3.9,
        endDate: '2027-03-01',
        volume: 6_340_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },

  // TECH (2 events: AI Model Leaderboard multi-option + TSMC/Nvidia chip binary)
  {
    id: 'snap-tech-ai-leaderboard',
    slug: 'top-frontier-ai-model-q1-2027',
    titleEn: 'Which Lab Holds #1 Overall Arena AI Model Rank on Jan 31, 2027?',
    category: 'tech',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 4,
    yesProb: 44.0,
    oneDayChangePctPts: 6.1,
    volume24hr: 2_680_000,
    totalVolume: 16_400_000,
    liquidity: 920_000,
    endDate: '2027-01-31',
    relatedAssets: [
      { label: 'NDX100', targetTab: 'index' },
      { label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' },
    ],
    options: [
      {
        id: 'snap-tech-ai-1',
        labelEn: 'Google DeepMind Gemini',
        prob: 44.0,
        noProb: 56.0,
        oneDayChangePctPts: 6.1,
        endDate: '2027-01-31',
        volume: 7_200_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-tech-ai-2',
        labelEn: 'Anthropic Claude',
        prob: 28.5,
        noProb: 71.5,
        oneDayChangePctPts: -2.2,
        endDate: '2027-01-31',
        volume: 4_900_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-tech-ai-3',
        labelEn: 'OpenAI',
        prob: 22.1,
        noProb: 77.9,
        oneDayChangePctPts: -3.5,
        endDate: '2027-01-31',
        volume: 3_400_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-tech-ai-other',
        labelEn: 'Other',
        prob: 5.4,
        noProb: 94.6,
        oneDayChangePctPts: 0,
        endDate: '2027-01-31',
        volume: 900_000,
        timeOrderKey: null,
        isOtherPlaceholder: true,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },
  {
    id: 'snap-tech-tsmc-capex',
    slug: 'nvidia-tsmc-2nm-ai-accelerator-q1-2027',
    titleEn: 'Will TSMC raise 2027 AI packaging & 2nm CapEx guidance above $42B?',
    category: 'tech',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    mergedMarketCount: 1,
    yesProb: 71.2,
    oneDayChangePctPts: 1.9,
    volume24hr: 980_000,
    totalVolume: 4_750_000,
    liquidity: 380_000,
    endDate: '2027-01-25',
    relatedAssets: [
      { label: 'NDX100', targetTab: 'index' },
      { label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' },
    ],
    options: [
      {
        id: 'snap-tech-tsmc-m0',
        labelEn: 'Yes',
        prob: 71.2,
        noProb: 28.8,
        oneDayChangePctPts: 1.9,
        endDate: '2027-01-25',
        volume: 4_750_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },

  // SPORTS (3 cards: 3-way Soccer + O/U merged, NBA Moneyline/Handicap/OverUnder merged, Settled 3-way Soccer at bottom)
  {
    id: 'snap-sports-arsenal-mancity',
    slug: 'epl-arsenal-vs-manchester-city-2026-12-16',
    titleEn: 'Arsenal vs Manchester City',
    category: 'sports',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    sportsMatchKey: '2026-12-16::arsenal__manchester city',
    sportsUtcDate: '2026-12-16',
    sportsStartIso: '2026-12-16T20:00:00Z',
    sportsLeague: 'EPL 英超',
    mergedMarketCount: 2,
    yesProb: 43.5,
    oneDayChangePctPts: 2.1,
    volume24hr: 1_560_000,
    totalVolume: 4_920_000,
    liquidity: 460_000,
    endDate: '2026-12-16',
    relatedAssets: [],
    options: [
      {
        id: 'snap-sports-ars-1x2',
        labelEn: 'Premier League Match Winner (1X2)',
        marketGroupEn: '1X2 Full Time',
        prob: 43.5,
        noProb: 56.5,
        oneDayChangePctPts: 2.1,
        endDate: '2026-12-16',
        volume: 3_400_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
        threeWayTriad: [
          { role: 'home', labelEn: 'Arsenal', prob: 43.5, oneDayChangePctPts: 2.1 },
          { role: 'draw', labelEn: 'Draw', prob: 26.8, oneDayChangePctPts: 0 },
          { role: 'away', labelEn: 'Manchester City', prob: 29.7, oneDayChangePctPts: -2.1 },
        ],
      },
      {
        id: 'snap-sports-ars-ou',
        labelEn: 'Over/Under 2.5 Total Goals',
        marketGroupEn: 'Over 2.5||Under 2.5',
        prob: 58.2,
        noProb: 41.8,
        oneDayChangePctPts: 1.4,
        endDate: '2026-12-16',
        volume: 1_520_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },
  {
    id: 'snap-sports-nba-celtics-lakers',
    slug: 'nba-celtics-vs-lakers-2026-12-17',
    titleEn: 'Boston Celtics vs Los Angeles Lakers',
    category: 'sports',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    sportsMatchKey: '2026-12-17::boston celtics__los angeles lakers',
    sportsUtcDate: '2026-12-17',
    sportsStartIso: '2026-12-17T03:00:00Z',
    sportsLeague: 'NBA',
    mergedMarketCount: 3,
    yesProb: 64.0,
    oneDayChangePctPts: 1.8,
    volume24hr: 1_120_000,
    totalVolume: 3_680_000,
    liquidity: 340_000,
    endDate: '2026-12-17',
    relatedAssets: [],
    options: [
      {
        id: 'snap-sports-nba-ml',
        labelEn: 'Moneyline: Boston Celtics vs Los Angeles Lakers',
        marketGroupEn: 'Boston Celtics||Los Angeles Lakers',
        prob: 64.0,
        noProb: 36.0,
        oneDayChangePctPts: 1.8,
        endDate: '2026-12-17',
        volume: 2_100_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-sports-nba-sp',
        labelEn: 'Handicap: Celtics -4.5 vs Lakers +4.5',
        marketGroupEn: 'Celtics -4.5||Lakers +4.5',
        prob: 51.6,
        noProb: 48.4,
        oneDayChangePctPts: -0.7,
        endDate: '2026-12-17',
        volume: 940_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
      {
        id: 'snap-sports-nba-ou',
        labelEn: 'Over/Under 223.5 Total Points',
        marketGroupEn: 'Over 223.5||Under 223.5',
        prob: 49.2,
        noProb: 50.8,
        oneDayChangePctPts: 0,
        endDate: '2026-12-17',
        volume: 640_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: false,
      },
    ],
  },
  {
    id: 'snap-sports-ucl-settled',
    slug: 'ucl-real-madrid-vs-bayern-munich-settled',
    titleEn: 'Real Madrid vs Bayern Munich',
    category: 'sports',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: true,
    listedAtMs: Date.now() - TEN_DAYS_MS,
    sportsMatchKey: '2026-12-12::bayern munich__real madrid',
    sportsUtcDate: '2026-12-12',
    sportsStartIso: '2026-12-12T20:00:00Z',
    sportsLeague: 'UCL 欧冠',
    mergedMarketCount: 1,
    yesProb: 99.6,
    oneDayChangePctPts: 0,
    volume24hr: 420_000,
    totalVolume: 6_850_000,
    liquidity: 95_000,
    endDate: '2026-12-12',
    relatedAssets: [],
    options: [
      {
        id: 'snap-sports-ucl-1x2',
        labelEn: 'Champions League Match Winner (1X2)',
        marketGroupEn: 'Settled 1X2',
        prob: 99.6,
        noProb: 0.4,
        oneDayChangePctPts: 0,
        endDate: '2026-12-12',
        volume: 6_850_000,
        timeOrderKey: null,
        isOtherPlaceholder: false,
        isOracleVerifying: false,
        isSettled: true,
        threeWayTriad: [
          { role: 'home', labelEn: 'Real Madrid', prob: 99.6, oneDayChangePctPts: 0 },
          { role: 'draw', labelEn: 'Draw', prob: 0.2, oneDayChangePctPts: 0 },
          { role: 'away', labelEn: 'Bayern Munich', prob: 0.2, oneDayChangePctPts: 0 },
        ],
      },
    ],
  },
];

// -----------------------------------------------------------------------------
// Fault-Tolerant Fetch Pipeline (3.5s Hard AbortController Timeout + Snapshot Fallback)
// -----------------------------------------------------------------------------

async function requestJsonViaFetch(
  url: string,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<unknown> {
  if (isNativeCapacitor() && !url.startsWith('/')) {
    const capJson = await nativeHttpGetJson(url, {
      timeoutMs,
      headers: { Accept: 'application/json' },
    });
    if (capJson !== null) return capJson;
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const response = await fetchWithTimeout(
      url,
      {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      },
      timeoutMs
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

interface CachedPolymarketSnapshot {
  events: PolymarketEventItem[];
  sourceLayer: PolymarketSourceLayer;
  updatedAt: number;
}

const VALID_HYDRATED_CATEGORIES = new Set<PolymarketCardCategory>([
  'politics',
  'economy',
  'tech',
  'sports',
]);

function sanitizeHydratedOption(raw: unknown, idx: number): PolymarketMarketOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const labelEn = typeof obj.labelEn === 'string' ? obj.labelEn : '';
  if (!labelEn) return null;
  const prob = Math.min(100, Math.max(0, safeNonNegNumber(obj.prob, 50)));
  const noProb =
    typeof obj.noProb === 'number' && Number.isFinite(obj.noProb)
      ? Math.min(100, Math.max(0, obj.noProb))
      : Math.max(0, Math.min(100, Number((100 - prob).toFixed(1))));
  const threeWayRaw = Array.isArray(obj.threeWayTriad) ? obj.threeWayTriad : null;
  const threeWayTriad =
    threeWayRaw && threeWayRaw.length === 3
      ? (threeWayRaw
          .map((cell) => {
            if (!cell || typeof cell !== 'object') return null;
            const c = cell as Record<string, unknown>;
            const role = c.role === 'home' || c.role === 'draw' || c.role === 'away' ? c.role : null;
            if (!role) return null;
            return {
              role,
              labelEn: typeof c.labelEn === 'string' ? c.labelEn : role,
              prob: Math.min(100, Math.max(0, safeNonNegNumber(c.prob, 0))),
              oneDayChangePctPts:
                typeof c.oneDayChangePctPts === 'number' && Number.isFinite(c.oneDayChangePctPts)
                  ? c.oneDayChangePctPts
                  : null,
            } as PolymarketThreeWayCell;
          })
          .filter(Boolean) as PolymarketThreeWayCell[])
      : undefined;

  return {
    id: typeof obj.id === 'string' && obj.id ? obj.id : `opt-${idx}`,
    labelEn,
    marketGroupEn: typeof obj.marketGroupEn === 'string' ? obj.marketGroupEn : undefined,
    prob,
    noProb,
    oneDayChangePctPts:
      typeof obj.oneDayChangePctPts === 'number' && Number.isFinite(obj.oneDayChangePctPts)
        ? obj.oneDayChangePctPts
        : null,
    endDate: typeof obj.endDate === 'string' && obj.endDate ? obj.endDate : 'TBD',
    volume: safeNonNegNumber(obj.volume, 0),
    timeOrderKey:
      typeof obj.timeOrderKey === 'number' && Number.isFinite(obj.timeOrderKey)
        ? obj.timeOrderKey
        : null,
    isOtherPlaceholder:
      typeof obj.isOtherPlaceholder === 'boolean'
        ? obj.isOtherPlaceholder
        : isOtherFieldOption(labelEn),
    isOracleVerifying: Boolean(obj.isOracleVerifying),
    isSettled: Boolean(obj.isSettled),
    clobTokenIds: Array.isArray(obj.clobTokenIds)
      ? obj.clobTokenIds.filter((x): x is string => typeof x === 'string')
      : undefined,
    positionIds: Array.isArray(obj.positionIds)
      ? obj.positionIds.filter((x): x is string => typeof x === 'string')
      : undefined,
    threeWayTriad:
      threeWayTriad && threeWayTriad.length === 3 ? threeWayTriad : undefined,
  };
}

function sanitizeHydratedEvent(raw: unknown): PolymarketEventItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const titleEn = typeof obj.titleEn === 'string' ? obj.titleEn : '';
  const id = typeof obj.id === 'string' ? obj.id : '';
  const rawCat = obj.category as PolymarketCardCategory;
  if (!titleEn || !id || !VALID_HYDRATED_CATEGORIES.has(rawCat)) return null;

  const reClassified = classifyPolymarketEvent(
    titleEn,
    typeof obj.slug === 'string' && obj.slug ? [{ slug: obj.slug }] : []
  );
  const category = reClassified || (rawCat === 'sports' ? null : rawCat);
  if (!category) return null;

  const options = Array.isArray(obj.options)
    ? obj.options
        .map((opt, idx) => sanitizeHydratedOption(opt, idx))
        .filter((x): x is PolymarketMarketOption => x !== null)
    : [];

  if (options.length === 0) return null;

  const relatedAssets =
    category === 'sports'
      ? []
      : Array.isArray(obj.relatedAssets) && obj.relatedAssets.length > 0
      ? obj.relatedAssets.filter(
          (a): a is PolymarketRelatedAsset =>
            Boolean(a && typeof a === 'object' && typeof (a as PolymarketRelatedAsset).label === 'string')
        )
      : extractRelatedAssets(titleEn, category);

  const sumVol = options.reduce((acc, o) => acc + safeNonNegNumber(o.volume, 0), 0);
  const fallbackVol = safeNonNegNumber(obj.totalVolume, 0);

  return {
    id,
    slug: typeof obj.slug === 'string' ? obj.slug : id,
    titleEn,
    category,
    isBinary: typeof obj.isBinary === 'boolean' ? obj.isBinary : options.length <= 1,
    isTimeSeries: Boolean(obj.isTimeSeries),
    isOracleVerifying: Boolean(obj.isOracleVerifying),
    oracleStatusLabel:
      obj.oracleStatusLabel === 'proposed' || obj.oracleStatusLabel === 'disputed'
        ? obj.oracleStatusLabel
        : undefined,
    isSettled: Boolean(obj.isSettled),
    listedAtMs:
      typeof obj.listedAtMs === 'number' && Number.isFinite(obj.listedAtMs)
        ? obj.listedAtMs
        : undefined,
    mergedMarketCount: Math.max(1, Math.floor(safeNonNegNumber(obj.mergedMarketCount, 1))),
    sportsUtcDate: typeof obj.sportsUtcDate === 'string' ? obj.sportsUtcDate : undefined,
    sportsStartIso: typeof obj.sportsStartIso === 'string' ? obj.sportsStartIso : undefined,
    sportsLeague: typeof obj.sportsLeague === 'string' ? obj.sportsLeague : undefined,
    sportsMatchKey: typeof obj.sportsMatchKey === 'string' ? obj.sportsMatchKey : undefined,
    yesProb: Math.min(100, Math.max(0, safeNonNegNumber(obj.yesProb, options[0].prob))),
    oneDayChangePctPts:
      typeof obj.oneDayChangePctPts === 'number' && Number.isFinite(obj.oneDayChangePctPts)
        ? obj.oneDayChangePctPts
        : null,
    volume24hr: safeNonNegNumber(obj.volume24hr, 0),
    totalVolume: sumVol > 0 ? sumVol : fallbackVol,
    liquidity: safeNonNegNumber(obj.liquidity, 0),
    endDate: typeof obj.endDate === 'string' && obj.endDate ? obj.endDate : 'TBD',
    relatedAssets,
    options,
  };
}

export async function loadPolymarketSnapshotSafe(): Promise<CachedPolymarketSnapshot | null> {
  try {
    const kvSnap = await kvCacheGet<CachedPolymarketSnapshot>(POLYMARKET_SNAPSHOT_KV_KEY);
    if (kvSnap && Array.isArray(kvSnap.events) && kvSnap.events.length > 0) {
      const hydrated = kvSnap.events
        .map((ev) => sanitizeHydratedEvent(ev))
        .filter((ev): ev is PolymarketEventItem => ev !== null);
      if (hydrated.length > 0) {
        return {
          events: mergeWithSnapshotGuarantee(hydrated),
          sourceLayer: kvSnap.sourceLayer || 'offline',
          updatedAt: typeof kvSnap.updatedAt === 'number' ? kvSnap.updatedAt : Date.now(),
        };
      }
    }
  } catch {}

  try {
    const legacy = await loadPolymarketSnapshotIdb<PolymarketEventItem>();
    if (legacy && Array.isArray(legacy.events) && legacy.events.length > 0) {
      const hydrated = legacy.events
        .map((ev) => sanitizeHydratedEvent(ev))
        .filter((ev): ev is PolymarketEventItem => ev !== null);
      if (hydrated.length > 0) {
        return {
          events: mergeWithSnapshotGuarantee(hydrated),
          sourceLayer: legacy.sourceLayer || 'offline',
          updatedAt: typeof legacy.updatedAt === 'number' ? legacy.updatedAt : Date.now(),
        };
      }
    }
  } catch {}

  return null;
}

async function savePolymarketSnapshotSafe(
  events: PolymarketEventItem[],
  sourceLayer: 'direct' | 'proxy'
): Promise<void> {
  const payload: CachedPolymarketSnapshot = {
    events,
    sourceLayer,
    updatedAt: Date.now(),
  };
  try {
    await kvCacheSet(POLYMARKET_SNAPSHOT_KV_KEY, payload);
  } catch {}
  try {
    await savePolymarketSnapshotIdb(events, sourceLayer);
  } catch {}
}

function mergeWithSnapshotGuarantee(liveEvents: PolymarketEventItem[]): PolymarketEventItem[] {
  if (liveEvents.length === 0) return BUILTIN_POLYMARKET_SNAPSHOT;
  const byCategoryCount: Record<PolymarketCardCategory, number> = {
    politics: 0,
    economy: 0,
    tech: 0,
    sports: 0,
  };
  for (const ev of liveEvents) {
    byCategoryCount[ev.category] += 1;
  }
  const merged = [...liveEvents];
  const seenIds = new Set(merged.map((e) => e.id));
  for (const cat of ['politics', 'economy', 'tech', 'sports'] as PolymarketCardCategory[]) {
    if (byCategoryCount[cat] < 2) {
      for (const fallbackEv of BUILTIN_POLYMARKET_SNAPSHOT) {
        if (fallbackEv.category === cat && !seenIds.has(fallbackEv.id)) {
          merged.push(fallbackEv);
          seenIds.add(fallbackEv.id);
        }
      }
    }
  }
  merged.sort((a, b) => {
    if (a.category === 'sports' && b.category === 'sports' && a.isSettled !== b.isSettled) {
      return a.isSettled ? 1 : -1;
    }
    return b.volume24hr - a.volume24hr;
  });
  return merged;
}

export async function fetchPolymarketMacroPulse(
  forceRefresh = false,
  externalSignal?: AbortSignal
): Promise<PolymarketFeedResult> {
  const HARD_TIMEOUT_MS = 3500;
  const budgetController = new AbortController();
  const hardTimer = globalThis.setTimeout(() => budgetController.abort(), HARD_TIMEOUT_MS);
  const onExtAbort = () => budgetController.abort();
  if (externalSignal) {
    if (externalSignal.aborted) budgetController.abort();
    else externalSignal.addEventListener('abort', onExtAbort, { once: true });
  }

  try {
    // Layer 1: Same-Origin Express /api/polymarket/events proxy
    if (!isNativeCapacitor() && !budgetController.signal.aborted) {
      try {
        const apiUrl = `/api/polymarket/events${forceRefresh ? '?force=1' : ''}`;
        const rawApi = await requestJsonViaFetch(apiUrl, HARD_TIMEOUT_MS, budgetController.signal);
        const parsedApi = parsePolymarketEventsPayload(rawApi);
        if (parsedApi.length > 0) {
          const guaranteed = mergeWithSnapshotGuarantee(parsedApi);
          await savePolymarketSnapshotSafe(guaranteed, 'proxy');
          return {
            events: guaranteed,
            sourceLayer: 'proxy',
            isOfflineSnapshot: false,
            fetchedAt: Date.now(),
          };
        }
      } catch {}
    }

    // Layer 2: Direct Gamma API (/events?active=true&closed=false&limit=100)
    if (!budgetController.signal.aborted) {
      try {
        const rawDirect = await requestJsonViaFetch(
          POLYMARKET_GAMMA_EVENTS_URL,
          HARD_TIMEOUT_MS,
          budgetController.signal
        );
        const parsedDirect = parsePolymarketEventsPayload(rawDirect);
        if (parsedDirect.length > 0) {
          const guaranteed = mergeWithSnapshotGuarantee(parsedDirect);
          await savePolymarketSnapshotSafe(guaranteed, 'direct');
          return {
            events: guaranteed,
            sourceLayer: 'direct',
            isOfflineSnapshot: false,
            fetchedAt: Date.now(),
          };
        }
      } catch {}
    }

    // Optional Edge Worker proxy
    const workerBase = getConfiguredWorkerProxyBase();
    if (workerBase && !budgetController.signal.aborted) {
      const proxyUrl = `${workerBase}/polymarket/events?active=true&closed=false&order=volume24hr&ascending=false&limit=100`;
      try {
        const rawProxy = await requestJsonViaFetch(
          proxyUrl,
          HARD_TIMEOUT_MS,
          budgetController.signal
        );
        const parsedProxy = parsePolymarketEventsPayload(rawProxy);
        if (parsedProxy.length > 0) {
          const guaranteed = mergeWithSnapshotGuarantee(parsedProxy);
          await savePolymarketSnapshotSafe(guaranteed, 'proxy');
          return {
            events: guaranteed,
            sourceLayer: 'proxy',
            isOfflineSnapshot: false,
            fetchedAt: Date.now(),
          };
        }
      } catch {}
    }

    // Layer 3: IDB or Built-in Snapshot
    const snapshot = await loadPolymarketSnapshotSafe();
    if (snapshot && snapshot.events.length > 0) {
      return {
        events: mergeWithSnapshotGuarantee(snapshot.events),
        sourceLayer: 'offline',
        isOfflineSnapshot: true,
        fetchedAt: snapshot.updatedAt || Date.now(),
      };
    }

    return {
      events: BUILTIN_POLYMARKET_SNAPSHOT,
      sourceLayer: 'offline',
      isOfflineSnapshot: true,
      fetchedAt: Date.now(),
    };
  } finally {
    globalThis.clearTimeout(hardTimer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExtAbort);
    }
  }
}

// -----------------------------------------------------------------------------
// Detail Analytics: /prices-history (24H/7D/30D) + Fallback Curve, 15% Liquidity Depth,
// +5% Edge 0.25x Kelly Cap (Max 5%), Spread Confidence & Cached Settlement Risk Controls
// -----------------------------------------------------------------------------

export interface ProbabilityCurvePoint {
  timeLabel: string;
  prob: number;
}

const PRICES_HISTORY_CACHE = new Map<string, ProbabilityCurvePoint[]>();

export function buildProbabilityCurvePoints(
  event: PolymarketEventItem,
  timeframe: PolymarketCurveTimeframe = '24H'
): ProbabilityCurvePoint[] {
  const endProb = Math.max(0.5, Math.min(99.5, safeNonNegNumber(event.yesProb, 50)));
  const dailyDelta = event.oneDayChangePctPts ?? 0;
  const horizonMultiplier = timeframe === '24H' ? 1 : timeframe === '7D' ? 2.1 : 3.2;
  const startProb = Math.max(1.5, Math.min(98.5, endProb - dailyDelta * horizonMultiplier));

  let hash = 0;
  for (let i = 0; i < event.id.length; i += 1) {
    hash = (hash * 31 + event.id.charCodeAt(i)) % 10000;
  }

  const labels =
    timeframe === '24H'
      ? ['-24h', '-20h', '-16h', '-12h', '-8h', '-4h', '现价']
      : timeframe === '7D'
      ? ['-7d', '-6d', '-5d', '-4d', '-3d', '-1d', '现价']
      : ['-30d', '-25d', '-20d', '-15d', '-10d', '-5d', '现价'];

  const points: ProbabilityCurvePoint[] = [];
  for (let i = 0; i < labels.length; i += 1) {
    const t = i / (labels.length - 1);
    const smoothT = t * t * (3 - 2 * t);
    const linear = startProb + (endProb - startProb) * smoothT;
    const wave =
      i === 0 || i === labels.length - 1
        ? 0
        : Math.sin((i + (hash % 7)) * 1.4) *
          Math.max(0.5, Math.abs(dailyDelta) * (timeframe === '24H' ? 0.25 : 0.4));
    const val = Number(Math.max(0.5, Math.min(99.5, linear + wave)).toFixed(1));
    points.push({ timeLabel: labels[i], prob: val });
  }
  return points;
}

export async function fetchPolymarketPricesHistory(
  event: PolymarketEventItem,
  timeframe: PolymarketCurveTimeframe,
  signal?: AbortSignal
): Promise<{ points: ProbabilityCurvePoint[]; isLiveCurve: boolean }> {
  const cacheKey = `${event.id}::${timeframe}`;
  const cached = PRICES_HISTORY_CACHE.get(cacheKey);
  if (cached && cached.length >= 2) {
    return { points: cached, isLiveCurve: true };
  }

  const primaryOpt = event.options[0];
  const tokenId = primaryOpt?.clobTokenIds?.[0] || primaryOpt?.positionIds?.[0] || '';
  if (!tokenId) {
    return { points: buildProbabilityCurvePoints(event, timeframe), isLiveCurve: false };
  }

  const interval = timeframe === '24H' ? '1d' : timeframe === '7D' ? '1w' : '1m';
  const fidelity = timeframe === '24H' ? 60 : timeframe === '7D' ? 360 : 720;

  const parseHistoryJson = (raw: unknown): ProbabilityCurvePoint[] | null => {
    if (!raw || typeof raw !== 'object') return null;
    const arr = (raw as { history?: unknown }).history;
    if (!Array.isArray(arr) || arr.length < 2) return null;
    const step = Math.max(1, Math.floor(arr.length / 8));
    const sampled: Array<{ t: number; p: number }> = [];
    for (let i = 0; i < arr.length; i += step) {
      const item = arr[i] as { t?: unknown; p?: unknown };
      const tNum = toFiniteNumber(item?.t);
      const pNum = toFiniteNumber(item?.p);
      if (tNum !== null && pNum !== null && pNum >= 0 && pNum <= 1) {
        sampled.push({ t: tNum, p: pNum });
      }
    }
    const last = arr[arr.length - 1] as { t?: unknown; p?: unknown };
    const lastT = toFiniteNumber(last?.t);
    const lastP = toFiniteNumber(last?.p);
    if (lastT !== null && lastP !== null && (sampled.length === 0 || sampled[sampled.length - 1].t !== lastT)) {
      sampled.push({ t: lastT, p: lastP });
    }
    if (sampled.length < 2) return null;

    return sampled.map((pt, idx) => {
      if (idx === sampled.length - 1) {
        return { timeLabel: '现价', prob: Number((pt.p * 100).toFixed(1)) };
      }
      const d = new Date(pt.t * 1000);
      const timeLabel =
        timeframe === '24H'
          ? `${String(d.getHours()).padStart(2, '0')}:00`
          : `${d.getMonth() + 1}/${d.getDate()}`;
      return { timeLabel, prob: Number((pt.p * 100).toFixed(1)) };
    });
  };

  try {
    if (!isNativeCapacitor()) {
      const proxyRes = await requestJsonViaFetch(
        `/api/polymarket/prices-history?market=${encodeURIComponent(tokenId)}&interval=${interval}&fidelity=${fidelity}`,
        3500,
        signal
      );
      const pts = parseHistoryJson(proxyRes);
      if (pts) {
        PRICES_HISTORY_CACHE.set(cacheKey, pts);
        return { points: pts, isLiveCurve: true };
      }
    }
  } catch {}

  if (!signal?.aborted) {
    try {
      const directUrl = `https://clob.polymarket.com/prices-history?market=${encodeURIComponent(tokenId)}&interval=${interval}&fidelity=${fidelity}`;
      const directRes = await requestJsonViaFetch(directUrl, 3500, signal);
      const pts = parseHistoryJson(directRes);
      if (pts) {
        PRICES_HISTORY_CACHE.set(cacheKey, pts);
        return { points: pts, isLiveCurve: true };
      }
    } catch {}
  }

  return { points: buildProbabilityCurvePoints(event, timeframe), isLiveCurve: false };
}

/**
 * Estimates executable USDC depth within 1.5% slippage tolerance (= 15% of active pool liquidity).
 */
export function computeSlippageDepthUsd(liquidity: number, _probPct?: number): number {
  const safeLiq = safeNonNegNumber(liquidity, 0);
  if (safeLiq <= 0) return 0;
  const depth = safeLiq * 0.15;
  return Number.isFinite(depth) && depth >= 0 ? Math.round(depth) : 0;
}

/**
 * Computes 0.25x Fractional Kelly maximum risk budget cap (Max 5%)
 * assuming a +5.0% subjective informational edge benchmark.
 */
export function computeQuarterKellyCapPct(probPct: number): number {
  const pMarket = Math.max(0.02, Math.min(0.98, safeNonNegNumber(probPct, 50) / 100));
  const assumedEdge = 0.05; // +5% subjective edge
  const pModel = Math.min(0.99, pMarket + assumedEdge);
  const fullKelly = (pModel - pMarket) / Math.max(0.02, 1 - pMarket);
  const quarterKellyPct = Math.max(0.5, Math.min(5.0, fullKelly * 0.25 * 100));
  return Number(quarterKellyPct.toFixed(1));
}

export function computeSpreadConfidence(event: PolymarketEventItem): SpreadConfidenceInfo {
  const liq = safeNonNegNumber(event.liquidity, 0);
  const p = Math.max(0.02, Math.min(0.98, safeNonNegNumber(event.yesProb, 50) / 100));
  const midFactor = Math.max(0.45, 4 * p * (1 - p));
  const rawSpread = liq >= 800_000 ? 0.4 : liq >= 350_000 ? 0.8 : liq >= 120_000 ? 1.5 : 2.8;
  const spreadCents = Number(Math.max(0.2, Math.min(5.5, rawSpread / midFactor)).toFixed(1));

  if (liq >= 450_000 && spreadCents <= 1.2 && !event.isOracleVerifying) {
    return {
      spreadCents,
      tier: 'high',
      labelZhCn: `~${spreadCents}¢ · 高置信度`,
      labelZhTw: `~${spreadCents}¢ · 高置信度`,
      labelEn: `~${spreadCents}¢ · High Confidence`,
    };
  }
  if (liq >= 150_000 && spreadCents <= 2.4) {
    return {
      spreadCents,
      tier: 'medium',
      labelZhCn: `~${spreadCents}¢ · 中等置信度`,
      labelZhTw: `~${spreadCents}¢ · 中等置信度`,
      labelEn: `~${spreadCents}¢ · Medium Confidence`,
    };
  }
  return {
    spreadCents,
    tier: 'wide',
    labelZhCn: `~${spreadCents}¢ · 点差偏宽`,
    labelZhTw: `~${spreadCents}¢ · 點差偏寬`,
    labelEn: `~${spreadCents}¢ · Wide Spread`,
  };
}

const RISK_POINTS_CACHE = new Map<string, string[]>();

export function buildSettlementRiskPoints(
  event: PolymarketEventItem,
  langMode: PolymarketLangMode
): string[] {
  const cacheKey = `${event.id}::${langMode}::${event.isOracleVerifying ? '1' : '0'}::${event.isSettled ? '1' : '0'}`;
  const hit = RISK_POINTS_CACHE.get(cacheKey);
  if (hit) return hit;

  const depthStr = formatPolymarketVolume(computeSlippageDepthUsd(event.liquidity, event.yesProb), langMode);
  const kellyCap = computeQuarterKellyCapPct(event.yesProb);
  let points: string[];

  if (langMode === 'en') {
    points = [
      event.isOracleVerifying
        ? 'Oracle status is Proposed/Disputed — UMA optimistic oracle challenge window is active; trading is frozen.'
        : 'UMA Optimistic Oracle resolves via 2h challenge period; verify official resolution source wording before expiry.',
      event.isSettled
        ? 'Event appears settled or in closing window — spreads widen sharply near boundary lock-in.'
        : `Deadline (${event.endDate}) uses UTC midnight/official feed criteria; check edge-case ambiguity in original wording.`,
      `Estimated 1.5% slippage executable depth (15% liquidity) is ${depthStr}; 0.25x Kelly cap at +5% edge is ${kellyCap}% (Max 5%).`,
    ];
  } else if (langMode === 'zh-TW') {
    points = [
      event.isOracleVerifying
        ? '當前處於預言機核驗中 · 交易凍結（Proposed/Disputed），UMA 爭議挑戰期尚未終局。'
        : 'UMA 樂觀預言機設有 2 小時爭議挑戰窗口，臨近結算務必核對英文原文定義的官方資料來源。',
      event.isSettled
        ? '該場次已完賽或進入結算收尾階段，盤口處於邊界鎖定區間，注意流動性撤單風險。'
        : `結算截止時間（${event.endDate}）以 UTC 時區與官方公告為準，需防範延期或口徑模糊引發的波動。`,
      `1.5% 滑點可吃深度（15% 流動性）約 ${depthStr}；假設 +5% 主觀優勢下 0.25× 凱利風險上限為 ${kellyCap}%（Max 5%）。`,
    ];
  } else {
    points = [
      event.isOracleVerifying
        ? '当前处于预言机核验中 · 交易冻结（Proposed/Disputed），UMA 争议挑战期尚未终局。'
        : 'UMA 乐观预言机设有 2 小时争议挑战窗口，临近结算务必核对英文原文定义的官方数据源。',
      event.isSettled
        ? '该场次已完赛或进入结算收尾阶段，盘口处于边界锁定区间，注意流动性撤单与滑点风险。'
        : `结算截止时间（${event.endDate}）以 UTC 时区与官方公告口径为准，防范延期或规则歧义波动。`,
      `1.5% 滑点最大可吃深度（15% 流动性）约 ${depthStr}；假设 +5% 主观优势下 0.25× 凯利风险预算上限为 ${kellyCap}%（Max 5%）。`,
    ];
  }

  RISK_POINTS_CACHE.set(cacheKey, points);
  return points;
}

// -----------------------------------------------------------------------------
// Tier 1: Local Rules + High-Frequency Financial/Political/Sports Dictionary (0ms)
// -----------------------------------------------------------------------------

const EXACT_OPTION_DICT: Record<string, string> = {
  yes: '是',
  no: '否',
  draw: '平局',
  tie: '平局',
  'no change': '维持不变',
  unchanged: '维持不变',
  hold: '按兵不动',
  increase: '加息',
  decrease: '降息',
  higher: '走高',
  lower: '走低',
  other: '未列名群体',
  field: '未列名群体',
  'the field': '未列名群体',
  'any other': '未列名群体',
  'all other': '未列名群体',
  none: '无 / 不发生',
  'before 2027': '2027年前',
  'before 2028': '2028年前',
};

const ENTITY_PHRASE_PAIRS: Array<[string, string]> = [
  ['CLARITY Market Structure Bill', '《CLARITY市场结构法案》'],
  ['Effective Average Import Tariff Rate', '有效平均进口关税税率'],
  ['Maritime Escort Sanctions Mechanism', '海上护航制裁机制'],
  ['Top Frontier AI Model Rank', '前沿AI模型榜首'],
  ['Interest Rate Decision', '利率决议'],
  ['Democratic Presidential Nominee 2028', '2028民主党总统候选人提名'],
  ['Republican Presidential Nominee 2028', '2028共和党总统候选人提名'],
  ['Democratic Presidential Nominee', '民主党总统候选人提名'],
  ['Republican Presidential Nominee', '共和党总统候选人提名'],
  ['Federal Open Market Committee', '联邦公开市场委员会'],
  ['House of Representatives', '众议院'],
  ['Bilateral Exemptions', '双边关税豁免'],
  ['Effective Tariff', '有效关税'],
  ['decrease interest rates', '降息'],
  ['increase interest rates', '加息'],
  ["People's Bank of China", '中国人民银行'],
  ['artificial intelligence', '人工智能'],
  ['European Central Bank', '欧洲央行'],
  ['federal funds rate', '联邦基金利率'],
  ['government shutdown', '政府停摆'],
  ['presidential election', '总统大选'],
  ['economic recession', '经济衰退'],
  ['Federal Reserve', '美联储'],
  ['Bank of England', '英国央行'],
  ['Manchester City', '曼城'],
  ['Real Madrid', '皇家马德里'],
  ['Bayern Munich', '拜仁慕尼黑'],
  ['Boston Celtics', '波士顿凯尔特人'],
  ['Los Angeles Lakers', '洛杉矶湖人'],
  ['Premier League', '英超'],
  ['Champions League', '欧冠'],
  ['Match Winner (1X2)', '胜平负 (1X2)'],
  ['Match Winner', '独赢盘'],
  ['Total Points Over', '总分高于'],
  ['Total Goals Over', '总进球高于'],
  ['Over/Under', '大小盘'],
  ['Moneyline', '独赢盘'],
  ['Handicap', '让分盘'],
  ['Spread', '让分盘'],
  ['U.S. Congress', '美国国会'],
  ['United States', '美国'],
  ['Middle East', '中东'],
  ['natural gas', '天然气'],
  ['treasury yield', '美债收益率'],
  ['unemployment rate', '失业率'],
  ['nonfarm payrolls', '非农就业'],
  ['Jerome Powell', '鲍威尔'],
  ['Donald Trump', '特朗普'],
  ['Scott Bessent', '贝森特'],
  ['Kevin Warsh', '凯文·沃什'],
  ['Google DeepMind', '谷歌DeepMind'],
  ['Anthropic Claude', 'Anthropic Claude'],
  ['OpenAI', 'OpenAI'],
  ['Arsenal', '阿森纳'],
  ['Liverpool', '利物浦'],
  ['Chelsea', '切尔西'],
  ['Core CPI', '核心CPI'],
  ['core PCE', '核心PCE'],
  ['Fed FOMC', '美联储FOMC'],
  ['rate cut', '降息'],
  ['rate hike', '加息'],
  ['sanctions', '制裁'],
  ['tariffs', '关税'],
  ['tariff', '关税'],
  ['ceasefire', '停火协议'],
  ['inflation', '通胀'],
  ['recession', '经济衰退'],
  ['semiconductor', '半导体'],
  ['copper', '铜'],
  ['gold', '黄金'],
  ['silver', '白银'],
  ['crude oil', '原油'],
  ['TSMC', '台积电'],
  ['Nvidia', '英伟达'],
  ['Congress', '国会'],
  ['bps', '基点'],
];

function escapeEntityRegexKey(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
}

const ACCENT_BOUNDARY_LEFT = '(^|[^A-Za-z0-9\\u00C0-\\u024F])';
const ACCENT_BOUNDARY_RIGHT = '(?=$|[^A-Za-z0-9\\u00C0-\\u024F])';

const FINANCIAL_ENTITY_RULES: Array<{ re: RegExp; zh: string }> = ENTITY_PHRASE_PAIRS.slice()
  .sort((a, b) => b[0].length - a[0].length)
  .map(([key, zh]) => ({
    re: new RegExp(
      `${ACCENT_BOUNDARY_LEFT}(${escapeEntityRegexKey(key)})${ACCENT_BOUNDARY_RIGHT}`,
      'gi'
    ),
    zh,
  }));

const CN_MONTH_NAMES: Record<string, string> = {
  january: '1月',
  jan: '1月',
  february: '2月',
  feb: '2月',
  march: '3月',
  mar: '3月',
  april: '4月',
  apr: '4月',
  may: '5月',
  june: '6月',
  jun: '6月',
  july: '7月',
  jul: '7月',
  august: '8月',
  aug: '8月',
  september: '9月',
  sept: '9月',
  sep: '9月',
  october: '10月',
  oct: '10月',
  november: '11月',
  nov: '11月',
  december: '12月',
  dec: '12月',
};

function formatDateEnToZh(text: string): string | null {
  const s = normalizeEnKey(text);
  const mdy = s.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(20\d{2})?$/i
  );
  if (mdy) {
    const mon = CN_MONTH_NAMES[mdy[1].toLowerCase()];
    if (mon) {
      return mdy[3] ? `${mdy[3]}年${mon}${mdy[2]}日` : `${mon}${mdy[2]}日`;
    }
  }
  const my = s.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})$/i
  );
  if (my) {
    const mon = CN_MONTH_NAMES[my[1].toLowerCase()];
    if (mon) return `${my[2]}年${mon}`;
  }
  const mOnly = s.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i
  );
  if (mOnly) {
    return CN_MONTH_NAMES[mOnly[1].toLowerCase()] || null;
  }
  return null;
}

export function tryZeroRequestRuleTranslate(rawEn: string): string | null {
  const s = normalizeEnKey(rawEn);
  if (!s) return s;

  const lower = s.toLowerCase();
  if (EXACT_OPTION_DICT[lower]) {
    return EXACT_OPTION_DICT[lower];
  }

  const formattedDate = formatDateEnToZh(s);
  if (formattedDate) return formattedDate;

  const bpsMatch = s.match(/^(\d+\+?)\s*bps\s*(decrease|cut|cuts|increase|hike|hikes)$/i);
  if (bpsMatch) {
    const isCut = /decrease|cut/i.test(bpsMatch[2]);
    return `${isCut ? '降息' : '加息'} ${bpsMatch[1]} 基点`;
  }

  const arrowNum = s.match(/^([↓↑<>≤≥+\-])\s*(\$?[\d,]+(?:\.\d+)?[kKmMbB%]?)$/);
  if (arrowNum) {
    const sym = arrowNum[1];
    const dir = sym === '↓' || sym === '<' ? '下探' : sym === '↑' || sym === '>' ? '上破' : sym;
    return `${dir} ${arrowNum[2]}`;
  }

  if (
    /^[\s\d$€£¥.,%+\-–—~/()<>:↓↑kKmMbBtT]+$/.test(s) ||
    /^\d{4}[-/]\d{1,2}(?:[-/]\d{1,2})?$/.test(s) ||
    /^[Qq][1-4]\s*20\d{2}$/.test(s) ||
    /^20\d{2}\s*[Qq][1-4]$/.test(s)
  ) {
    return s;
  }

  return null;
}

function applyMonthReplacements(text: string): string {
  return text.replace(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/gi,
    (m) => CN_MONTH_NAMES[m.toLowerCase()] || m
  );
}

function applyEntityReplacements(text: string): string {
  let out = text;
  for (const { re, zh } of FINANCIAL_ENTITY_RULES) {
    out = out.replace(re, (_, prefix: string) => `${prefix}${zh}`);
  }
  return out;
}

export function translateWithLocalFinanceDict(rawEn: string): string {
  const exact = tryZeroRequestRuleTranslate(rawEn);
  if (exact !== null) return exact;

  let out = normalizeEnKey(rawEn);

  const fedMonth = out.match(
    /^(?:Fed|Federal\s+Reserve)(?:\s+FOMC)?\s+(?:Interest\s+Rate\s+)?Decision\s+in\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(20\d{2}))?\??$/i
  );
  if (fedMonth) {
    const mon = CN_MONTH_NAMES[fedMonth[1].toLowerCase()] || fedMonth[1];
    return fedMonth[2] ? `${fedMonth[2]}年${mon}美联储利率决议` : `美联储 ${mon} 利率决议`;
  }

  out = applyEntityReplacements(out);
  out = applyMonthReplacements(out);
  out = out
    .replace(/\bby\s+(20\d{2})\b/gi, '于$1年前')
    .replace(/\bin\s+(20\d{2})\b/gi, '在$1年')
    .replace(/\bvs\.?\b/gi, '对阵');

  return calibrateSimplifiedFinanceTerms(out);
}

export function calibrateSimplifiedFinanceTerms(zh: string): string {
  return zh
    .replace(/联邦储备委员会|联储局|联邦储备局|美国联邦储备/g, '美联储')
    .replace(/基点数|基准点/g, '基点')
    .replace(/降低利率|下调利率|削减利率|减息/g, '降息')
    .replace(/提高利率|上调利率|调高利率|升息/g, '加息')
    .replace(/经济大萧条|经济萧条|衰退期/g, '经济衰退')
    .replace(/唐纳德[·•\s]?特朗普|唐纳德\s*川普|川普/g, '特朗普')
    .replace(/辉达/g, '英伟达')
    .replace(/殖利率/g, '收益率')
    .replace(/晶圆|晶片/g, '芯片')
    .replace(/通货膨胀/g, '通胀')
    .replace(/\s+([，。？！、：；])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// -----------------------------------------------------------------------------
// Tier 2: 1500-Entry FIFO localStorage Translation Cache (`lang::rawText`)
// -----------------------------------------------------------------------------

const PM_FIFO_MAX_ENTRIES = 1500;
const PM_MEMORY_FIFO = new Map<string, string>(); // key: `${lang}::${rawEn}`
let pmMemoryHydrated = false;
let pmTranslateBreakerTripped = false;

export function resetPolymarketTranslateBreaker(): void {
  pmTranslateBreakerTripped = false;
}

export function makeLangTextKey(lang: 'zh-CN' | 'zh-TW', rawEn: string): string {
  return `${lang}::${normalizeEnKey(rawEn)}`;
}

export function isValidChineseTranslation(enKey: string, candidate: string): boolean {
  const c = candidate.trim();
  const k = enKey.trim();
  if (!c || c === k) return false;
  return /[\u4e00-\u9fa5]/.test(c);
}

function fifoSetTranslation(compositeKey: string, rawEn: string, translatedZh: string): void {
  if (!isValidChineseTranslation(rawEn, translatedZh)) return;
  if (PM_MEMORY_FIFO.has(compositeKey)) {
    // Update in place (pure FIFO keeps insertion order unless evicted)
    PM_MEMORY_FIFO.set(compositeKey, translatedZh);
    return;
  }
  while (PM_MEMORY_FIFO.size >= PM_FIFO_MAX_ENTRIES) {
    const oldestKey = PM_MEMORY_FIFO.keys().next().value;
    if (oldestKey !== undefined) {
      PM_MEMORY_FIFO.delete(oldestKey);
    } else {
      break;
    }
  }
  PM_MEMORY_FIFO.set(compositeKey, translatedZh);
}

export function loadValidZhCacheFromLocalStorage(): Map<string, string> {
  const out = new Map<string, string>();
  try {
    if (typeof localStorage === 'undefined') return out;
    // Load new v2 FIFO cache (`lang::rawText`)
    const rawV2 = localStorage.getItem(POLYMARKET_TRANSLATION_FIFO_LS_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as unknown;
      if (Array.isArray(parsed)) {
        for (const pair of parsed) {
          if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
            const sepIdx = pair[0].indexOf('::');
            const rawEn = sepIdx > 0 ? pair[0].slice(sepIdx + 2) : pair[0];
            if (isValidChineseTranslation(rawEn, pair[1])) {
              PM_MEMORY_FIFO.set(pair[0], pair[1]);
              if (pair[0].startsWith('zh-CN::')) {
                out.set(rawEn, pair[1]);
              }
            }
          }
        }
      }
    }

    // Migrate legacy v1 cache cleanly into zh-CN:: & zh-TW::
    const rawV1 = localStorage.getItem(POLYMARKET_ZH_DICT_LS_KEY);
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as unknown;
      if (Array.isArray(parsed)) {
        for (const pair of parsed) {
          if (
            Array.isArray(pair) &&
            typeof pair[0] === 'string' &&
            typeof pair[1] === 'string' &&
            isValidChineseTranslation(pair[0], pair[1])
          ) {
            const calibrated = calibrateSimplifiedFinanceTerms(pair[1]);
            fifoSetTranslation(makeLangTextKey('zh-CN', pair[0]), pair[0], calibrated);
            fifoSetTranslation(makeLangTextKey('zh-TW', pair[0]), pair[0], convertZhCnToZhTw(calibrated));
            out.set(pair[0], calibrated);
          }
        }
      }
    }
  } catch {}
  return out;
}

export function flushValidZhCacheToLocalStorage(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const validEntries: Array<[string, string]> = [];
    for (const [k, v] of PM_MEMORY_FIFO.entries()) {
      const sepIdx = k.indexOf('::');
      const rawEn = sepIdx > 0 ? k.slice(sepIdx + 2) : k;
      if (isValidChineseTranslation(rawEn, v)) {
        validEntries.push([k, v]);
      }
    }
    localStorage.setItem(
      POLYMARKET_TRANSLATION_FIFO_LS_KEY,
      JSON.stringify(validEntries.slice(-PM_FIFO_MAX_ENTRIES))
    );
  } catch {}
}

async function hydrateMemoryDictOnce(): Promise<void> {
  if (pmMemoryHydrated) return;
  pmMemoryHydrated = true;
  loadValidZhCacheFromLocalStorage();
  try {
    const legacy = await loadAllTranslationCacheIdb();
    for (const [k, rec] of legacy.entries()) {
      if (rec?.zhCn && isValidChineseTranslation(k, rec.zhCn)) {
        const cn = calibrateSimplifiedFinanceTerms(rec.zhCn);
        fifoSetTranslation(makeLangTextKey('zh-CN', k), k, cn);
        fifoSetTranslation(makeLangTextKey('zh-TW', k), k, convertZhCnToZhTw(cn));
      }
    }
  } catch {}
}

function needsRemoteTranslation(enText: string, localDictZh: string): boolean {
  const withoutSafeAcronyms = localDictZh.replace(
    /\b(FOMC|CPI|PCE|PPI|GDP|WTI|ETF|AGI|CEO|AI|NBA|NFL|UFC|CLARITY|OpenAI|Anthropic|Claude|Google|DeepMind)\b/g,
    ''
  );
  return /[A-Za-z\u00C0-\u024F]{3,}/.test(withoutSafeAcronyms) && localDictZh.length >= enText.length * 0.22;
}

async function callSingleTranslateApi(
  textEn: string,
  timeoutMs = 3500
): Promise<string | null> {
  const payload = textEn.trim();
  if (!payload) return null;

  // Reuse project's existing /api/polymarket/translate proxy
  if (!isNativeCapacitor()) {
    try {
      const apiRes = await fetchWithTimeout(
        '/api/polymarket/translate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: payload }),
        },
        timeoutMs
      );
      if (apiRes.ok) {
        const parsed = (await apiRes.json()) as { ok?: boolean; translatedText?: string };
        if (parsed.translatedText && isValidChineseTranslation(payload, parsed.translatedText)) {
          return calibrateSimplifiedFinanceTerms(parsed.translatedText);
        }
      }
    } catch {}
  }

  try {
    const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(payload)}`;
    const gJson = await nativeHttpGetJson<unknown>(gUrl, { timeoutMs });
    if (Array.isArray(gJson) && Array.isArray(gJson[0])) {
      const joined = (gJson[0] as Array<unknown>)
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('');
      if (joined && isValidChineseTranslation(payload, joined)) {
        return calibrateSimplifiedFinanceTerms(joined);
      }
    }
  } catch {}

  const workerBase = getConfiguredWorkerProxyBase();
  if (workerBase) {
    try {
      const res = await fetchWithTimeout(
        `${workerBase}/translate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: payload, sl: 'en', tl: 'zh-CN' }),
        },
        timeoutMs
      );
      if (res.ok) {
        const parsed = (await res.json()) as { translatedText?: string };
        if (parsed.translatedText && isValidChineseTranslation(payload, parsed.translatedText)) {
          return calibrateSimplifiedFinanceTerms(parsed.translatedText);
        }
      }
    } catch {}
  }

  return null;
}

/**
 * Batch adapter wrapping existing translation API with concurrency limit & race-condition guard.
 */
export async function resolveSimplifiedTranslations(
  events: PolymarketEventItem[],
  options: {
    translationEnabled: boolean;
    targetLang?: PolymarketLangMode;
    sessionValid?: () => boolean;
    onPartialUpdate?: (zhCnMap: Map<string, string>) => void;
    maxTotalMs?: number;
  }
): Promise<Map<string, string>> {
  const resultMap = new Map<string, string>();
  if (!options.translationEnabled || options.targetLang === 'en') {
    return resultMap;
  }

  const uniqueKeys = new Set<string>();
  for (const ev of events) {
    if (ev.titleEn) uniqueKeys.add(normalizeEnKey(ev.titleEn));
    for (const opt of ev.options) {
      if (opt.labelEn) uniqueKeys.add(normalizeEnKey(opt.labelEn));
      if (opt.threeWayTriad) {
        for (const c of opt.threeWayTriad) {
          if (c.labelEn) uniqueKeys.add(normalizeEnKey(c.labelEn));
        }
      }
    }
  }

  await hydrateMemoryDictOnce();
  if (options.sessionValid && !options.sessionValid()) return resultMap;

  const uncachedQueue: string[] = [];

  for (const key of uniqueKeys) {
    const ruleHit = tryZeroRequestRuleTranslate(key);
    if (ruleHit !== null && isValidChineseTranslation(key, ruleHit)) {
      resultMap.set(key, ruleHit);
      continue;
    }

    const fifoHit = PM_MEMORY_FIFO.get(makeLangTextKey('zh-CN', key));
    if (fifoHit && isValidChineseTranslation(key, fifoHit)) {
      resultMap.set(key, fifoHit);
      continue;
    }

    const localBaseline = translateWithLocalFinanceDict(key);
    if (isValidChineseTranslation(key, localBaseline) && !needsRemoteTranslation(key, localBaseline)) {
      resultMap.set(key, localBaseline);
      fifoSetTranslation(makeLangTextKey('zh-CN', key), key, localBaseline);
      fifoSetTranslation(makeLangTextKey('zh-TW', key), key, convertZhCnToZhTw(localBaseline));
    } else {
      if (isValidChineseTranslation(key, localBaseline)) {
        resultMap.set(key, localBaseline);
      }
      uncachedQueue.push(key);
    }
  }

  if (options.onPartialUpdate) {
    if (!options.sessionValid || options.sessionValid()) {
      options.onPartialUpdate(new Map(resultMap));
    }
  }

  if (uncachedQueue.length === 0 || pmTranslateBreakerTripped) {
    return resultMap;
  }

  const maxTotalMs = options.maxTotalMs ?? 5500;
  const deadlineMs = Date.now() + maxTotalMs;
  const cappedItems = uncachedQueue.slice(0, 60);
  let nextIdx = 0;
  let consecutiveFailures = 0;
  let dirtyCount = 0;
  let lastUiFlushAt = Date.now();

  const maybeFlushUi = (force = false) => {
    if (!options.onPartialUpdate) return;
    if (options.sessionValid && !options.sessionValid()) return;
    const now = Date.now();
    if (force || now - lastUiFlushAt >= 250) {
      lastUiFlushAt = now;
      options.onPartialUpdate(new Map(resultMap));
    }
  };

  const worker = async () => {
    while (true) {
      if (options.sessionValid && !options.sessionValid()) return;
      if (pmTranslateBreakerTripped || Date.now() >= deadlineMs) return;
      const idx = nextIdx++;
      if (idx >= cappedItems.length) return;

      const enKey = cappedItems[idx];
      const translated = await callSingleTranslateApi(enKey, 3500);
      // Race-condition check: discard if toggle turned off or target language switched while awaiting
      if (options.sessionValid && !options.sessionValid()) return;

      if (translated && isValidChineseTranslation(enKey, translated)) {
        consecutiveFailures = 0;
        const cleanZh = calibrateSimplifiedFinanceTerms(translated);
        resultMap.set(enKey, cleanZh);
        fifoSetTranslation(makeLangTextKey('zh-CN', enKey), enKey, cleanZh);
        fifoSetTranslation(makeLangTextKey('zh-TW', enKey), enKey, convertZhCnToZhTw(cleanZh));
        dirtyCount += 1;
        maybeFlushUi(false);
      } else {
        consecutiveFailures += 1;
        if (consecutiveFailures >= 3) {
          pmTranslateBreakerTripped = true;
          return;
        }
      }
    }
  };

  const concurrency = Math.min(3, cappedItems.length);
  try {
    await Promise.race([
      Promise.all(Array.from({ length: concurrency }, () => worker())),
      new Promise<void>((resolve) => {
        globalThis.setTimeout(resolve, maxTotalMs);
      }),
    ]);
  } finally {
    maybeFlushUi(true);
    if (dirtyCount > 0) {
      flushValidZhCacheToLocalStorage();
    }
  }

  return resultMap;
}

// -----------------------------------------------------------------------------
// Tier 3: Zero-Network 2-Step Simplified -> Traditional Converter (`zh-TW`)
// -----------------------------------------------------------------------------

const S2T_HK_TW_PHRASES: Array<[RegExp, string]> = [
  [/美联储/g, '聯準會'],
  [/联邦公开市场委员会/g, '聯邦公開市場委員會'],
  [/联邦基金利率/g, '聯邦資金利率'],
  [/基准利率/g, '指標利率'],
  [/收益率曲线/g, '殖利率曲線'],
  [/美债收益率/g, '美債殖利率'],
  [/收益率/g, '殖利率'],
  [/芯片/g, '晶片'],
  [/半导体/g, '半導體'],
  [/特朗普/g, '川普'],
  [/加息/g, '升息'],
  [/英伟达/g, '輝達'],
  [/谷歌/g, 'Google'],
  [/人工智能/g, '人工智慧'],
  [/通胀/g, '通膨'],
  [/数据/g, '數據'],
  [/软件/g, '軟體'],
  [/硬件/g, '硬體'],
  [/未列名群体/g, '未列名群體'],
  [/独赢盘/g, '獨贏盤'],
  [/让分盘/g, '讓分盤'],
  [/大小盘/g, '大小盤'],
  [/阿森纳/g, '兵工廠'],
  [/曼城/g, '曼城'],
  [/皇家马德里/g, '皇家馬德里'],
  [/拜仁慕尼黑/g, '拜仁慕尼黑'],
];

const S2T_INTERLEAVED_PAIRS =
  '万萬与與专專业業丛叢东東丝絲两兩严嚴丧喪个個丰豐临臨为為丽麗举舉么麼义義乌烏乐樂习習乡鄉书書买買乱亂争爭于於亏虧云雲亚亞产產亲親亿億仅僅从從仑侖仓倉仪儀们們价價众眾优優伙夥会會伞傘伟偉传傳伤傷伦倫伪偽体體余餘佣傭侠俠侣侶倾傾偿償储儲儿兒兑兌党黨兰蘭关關兴興兹茲养養兽獸内內冈岡册冊写寫军軍农農冲衝决決况況冻凍净淨准準凉涼减減几幾凤鳳凭憑凯凱击擊凿鑿划劃刘劉则則刚剛创創删刪别別制製剂劑剑劍剧劇励勵劲勁劳勞势勢劝勸医醫汇匯匮匱区區协協单單卖賣卢盧卫衛却卻卷捲厂廠厅廳历歷厉厲压壓厌厭厕廁厢廂县縣参參发發变變叙敘号號叹嘆后後吓嚇吨噸听聽启啟吴吳呐吶员員响響哑啞唤喚喷噴吗嗎呜嗚团團园園国國图圖圆圓圣聖场場坏壞坚堅坛壇坝壩垒壘堕墮报報涂塗声聲处處备備复複够夠头頭夸誇夹夾夺奪奋奮奖獎奥奧妇婦娄婁娇嬌孙孫学學宁寧宝寶实實宠寵审審宪憲宫宮宽寬宾賓寝寢对對寻尋导導寿壽将將尔爾尘塵尝嘗尴尷尽盡层層届屆属屬岁歲岂豈岗崗岛島岭嶺峡峽巩鞏币幣帅帥师師帐帳带帶帮幫干幹并並广廣庄莊庆慶库庫应應庙廟庞龐废廢开開异異弃棄张張弥彌弯彎弹彈强強归歸当當录錄彻徹征徵径徑忆憶忧憂态態怀懷总總恋戀恳懇恶惡恼惱悬懸惊驚惧懼惨慘惩懲惫憊愿願愤憤懒懶戏戲战戰户戶扑撲执執扩擴扫掃扬揚扰擾抛拋抢搶护護拟擬拥擁拦攔拧擰拨撥择擇挤擠挥揮损損捡撿换換采採携攜摄攝摆擺摇搖摊攤撑撐敌敵数數斗鬥断斷无無旧舊时時显顯晋晉晒曬晓曉暂暫术術朴樸机機杀殺杂雜权權条條来來杨楊杰傑极極构構枪槍枫楓标標栈棧栋棟栏欄树樹样樣档檔桥橋梦夢检檢楼樓横橫樱櫻欢歡欧歐残殘毕畢气氣氢氫汉漢汤湯沟溝没沒沧滄泪淚泽澤洁潔浅淺测測济濟浑渾浓濃涌湧涛濤涨漲温溫湾灣滥濫滨濱潜潛灭滅灯燈灵靈灾災灿燦炉爐点點烂爛烦煩烧燒热熱爱愛牺犧状狀犹猶独獨狭狹狮獅狱獄猪豬献獻玛瑪环環现現电電画畫疗療疯瘋监監盖蓋盘盤着著睁睜矿礦码碼礼禮祸禍离離称稱税稅稳穩穷窮竞競笔筆筹籌签簽简簡篮籃类類纠糾红紅约約级級纪紀纯純纲綱纳納纵縱纷紛纸紙纹紋纺紡纽紐线線练練组組绅紳细細织織终終绊絆经經结結绕繞绘繪给給络絡绝絕统統继繼绩績绪緒续續维維绵綿综綜绿綠缓緩编編缘緣缝縫缩縮缴繳网網罗羅罚罰罢罷职職联聯聪聰胜勝脑腦脚腳脱脫脸臉腊臘舰艦艳豔艺藝节節苍蒼苏蘇范範荣榮药藥获獲营營萧蕭萨薩蒋蔣蓝藍虚虛虑慮虫蟲虽雖补補装裝裤褲见見观觀规規视視觉覺览覽触觸计計订訂认認讨討让讓训訓议議讯訊记記讲講许許论論设設访訪证證评評识識诉訴词詞译譯试試诗詩诚誠话話诞誕询詢该該详詳语語误誤说說请請诸諸诺諾读讀课課谁誰调調谈談谋謀谢謝谨謹谱譜贝貝贞貞负負贡貢财財责責贤賢败敗货貨质質贩販贪貪贫貧购購贯貫贴貼贵貴贷貸贸貿费費贺賀贼賊资資赋賦赌賭赏賞赐賜赔賠赖賴赚賺赛賽赞贊赠贈赢贏赶趕趋趨跃躍车車轨軌轩軒转轉轮輪软軟轻輕载載较較辅輔辆輛辈輩辉輝辑輯输輸辞辭辩辯边邊达達迁遷过過迈邁运運还還这這进進违違连連迟遲适適选選逊遜递遞游遊遗遺遥遙邮郵邻鄰郁鬱郑鄭释釋里裡针針钉釘钓釣钟鐘钢鋼钦欽钱錢钻鑽铁鐵铃鈴铅鉛铜銅铝鋁铭銘银銀铸鑄铺鋪链鏈销銷锁鎖锅鍋锋鋒错錯锦錦锡錫键鍵镇鎮镜鏡长長门門闪閃闭閉问問闲閒间間闷悶闹鬧闻聞阁閣阅閱阔闊队隊阳陽阴陰阵陣阶階际際陆陸陈陳险險随隨隐隱难難静靜韵韻页頁顶頂项項顺順须須顽頑顾顧顿頓预預领領颇頗颈頸频頻颗顆题題颜顏额額风風飘飄飞飛饭飯饮飲饰飾饱飽饼餅馆館马馬驱驅驳駁驻駐驾駕验驗骑騎骗騙骚騷骤驟鱼魚鲁魯鲜鮮鸟鳥鸡雞鸣鳴鸭鴨鸿鴻鹅鵝鹰鷹麦麥黄黃齐齊齿齒龄齡龙龍龟龜据據债債储儲涨漲跌跌';

let s2tCharMapCache: Map<string, string> | null = null;
function getS2TCharMap(): Map<string, string> {
  if (s2tCharMapCache) return s2tCharMapCache;
  const map = new Map<string, string>();
  const chars = Array.from(S2T_INTERLEAVED_PAIRS);
  for (let i = 0; i + 1 < chars.length; i += 2) {
    map.set(chars[i], chars[i + 1]);
  }
  s2tCharMapCache = map;
  return map;
}

export function convertZhCnToZhTw(zhCn: string): string {
  if (!zhCn) return zhCn;
  let step1 = zhCn;
  for (const [re, tw] of S2T_HK_TW_PHRASES) {
    step1 = step1.replace(re, tw);
  }
  const map = getS2TCharMap();
  const out: string[] = [];
  for (const ch of step1) {
    out.push(map.get(ch) || ch);
  }
  return out.join('');
}

export function localizePolymarketText(
  rawEn: string,
  langMode: PolymarketLangMode,
  zhCnMap: Map<string, string>,
  translationEnabled = true
): string {
  const key = normalizeEnKey(rawEn);
  if (!translationEnabled || langMode === 'en') return key;

  if (langMode === 'zh-TW') {
    const cachedTw = PM_MEMORY_FIFO.get(makeLangTextKey('zh-TW', key));
    if (cachedTw && isValidChineseTranslation(key, cachedTw)) return cachedTw;
  }

  const exactRule = tryZeroRequestRuleTranslate(key);
  const cachedCn = zhCnMap.get(key) || PM_MEMORY_FIFO.get(makeLangTextKey('zh-CN', key));
  const zhCn =
    cachedCn ||
    (exactRule && isValidChineseTranslation(key, exactRule) ? exactRule : '') ||
    translateWithLocalFinanceDict(key);

  if (langMode === 'zh-TW') {
    return convertZhCnToZhTw(zhCn);
  }
  return zhCn;
}
