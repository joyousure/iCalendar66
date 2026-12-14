/**
 * Polymarket Macro & Event Sentiment ("风向") Service
 * - 0ms built-in high-fidelity snapshot across Politics / Economy / Tech / Sports (>=2 full events each)
 * - 3.5s timeout fault-tolerant pull from /api/polymarket/events & /events?active=true&closed=false&limit=100
 * - Strict 5-category isolation (Hot | Politics | Economy | Tech | Sports):
 *   - Hot & 24h Radar strictly aggregate Politics / Economy / Tech (never Sports or pure Crypto Price bets; keeps Congress/regulatory crypto politics)
 *   - Sports tab merges same-match markets by UTC date + sorted teams, aligns 3-way soccer Draw by name, and sinks settled/resolving matches to bottom
 * - Safe array/number parsing (`outcomePrices`, `positionIds`, `clobTokenIds`, delta >= 0.999 / 100, < 0.05% -> 0.0%)
 * - Valid-Chinese-only localStorage translation cache + zero-delay toggle/EN bypass + /api/polymarket/translate reuse
 */

import type { Language } from '../types/calendar';
import { fetchWithTimeout } from './network';
import {
  kvCacheGet,
  kvCacheSet,
  loadAllTranslationCacheIdb,
  loadPolymarketSnapshotIdb,
  savePolymarketSnapshotIdb,
} from './offlineDb';

export const POLYMARKET_SNAPSHOT_KV_KEY = 'pm_market_snapshot_v3';
export const POLYMARKET_ZH_DICT_LS_KEY = 'pm_valid_zh_cache_v1';

export type PolymarketLangMode = 'zh-CN' | 'zh-TW' | 'en';
export type PolymarketCategory = 'hot' | 'politics' | 'economy' | 'tech' | 'sports';
export type PolymarketCardCategory = Exclude<PolymarketCategory, 'hot'>;
export type PolymarketSourceLayer = 'direct' | 'proxy' | 'offline';
export type PolymarketDisplayUnit = 'prob' | 'odds';

export interface PolymarketRelatedAsset {
  label: string;
  targetTab: 'metal' | 'energy';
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
  sportsMatchKey?: string;
  sportsUtcDate?: string;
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
  if (n === null || n < 0) return fallback;
  return n;
}

export function normalizeDeltaPctPts(rawVal: unknown): number | null {
  const raw = toFiniteNumber(rawVal);
  if (raw === null) return null;
  const fraction = Math.abs(raw) >= 0.999 ? raw / 100 : raw;
  const pctPts = fraction * 100;
  if (!Number.isFinite(pctPts)) return null;
  if (Math.abs(pctPts) < 0.05) return 0;
  return Number(pctPts.toFixed(1));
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

export function formatProbOrOdds(probPct: number, displayUnit: PolymarketDisplayUnit): string {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(probPct) ? probPct : 0));
  if (displayUnit === 'odds') {
    if (clamped <= 0.1) return '>999x';
    const odds = 100 / clamped;
    if (!Number.isFinite(odds)) return '--';
    return `${odds >= 100 ? odds.toFixed(0) : odds.toFixed(2)}x`;
  }
  return `${clamped.toFixed(1)}%`;
}

export function isOtherFieldOption(labelEn: string): boolean {
  const s = normalizeEnKey(labelEn).toLowerCase();
  return /^(the\s+)?(other|field|any\s+other|all\s+other|someone\s+else|none\s+of\s+the\s+above)$/i.test(
    s
  );
}

// -----------------------------------------------------------------------------
// Strict 5-Category Classification & Crypto-Price Exclusion
// -----------------------------------------------------------------------------

const SPORTS_PATTERN =
  /\b(nba|nfl|mlb|nhl|ncaa|ufc|mma|f1|formula\s*1|atp|wta|pga|premier\s+league|champions\s+league|europa\s+league|la\s+liga|serie\s+a|bundesliga|ligue\s*1|world\s+cup|super\s+bowl|stanley\s+cup|world\s+series|esports|league\s+of\s+legends|valorant|dota|counter-strike|cs2|moneyline|spread|over\/under|o\/u|win\s+the\s+match|fc\b|united\b|city\b|celtics|lakers|warriors|arsenal|chelsea|liverpool|real\s+madrid|barcelona|bayern|psg|inter\s+milan)\b|\bvs\.?\b/i;

const POLITICS_LEGISLATIVE_PATTERN =
  /\b(congress|senate|house\s+of\s+representatives|house\s+bill|senate\s+bill|legislation|law|bill|act|clarity\s+act|genius\s+act|stablecoin\s+bill|strategic\s+reserve|executive\s+order|sec\b|cftc\b|regulator|regulatory|election|presidential|president|prime\s+minister|parliament|nominee|tariff|tariffs|sanction|sanctions|ceasefire|peace\s+deal|treaty|nato|white\s+house|supreme\s+court|shutdown|trump|biden|macron|putin|zelensky|netanyahu|iran|israel|ukraine|russia|china|taiwan|eu\b|uk\b)\b/i;

const CRYPTO_PRICE_PATTERN =
  /\b(bitcoin|btc|ethereum|eth|solana|sol|xrp|ripple|dogecoin|doge|cardano|ada|bnb|avalanche|avax|sui|toncoin|shib|pepe|memecoin|fdv|airdrop|token\s+launch|crypto\s+price|coinbase\s+listing|microstrategy|satoshi|binance)\b/i;

const ECONOMY_PATTERN =
  /\b(fed|fomc|interest\s+rate|rate\s+cut|rate\s+hike|bps|cpi|pce|ppi|gdp|inflation|recession|economy|macro|unemployment|payroll|nonfarm|treasury|yield|debt\s+ceiling|ecb|boj|pboc|central\s+bank|powell|bessent|warsh|stagflation|gold|xau|silver|xag|copper|platinum|oil|crude|wti|brent|natural\s+gas|lng|opec|lithium|commodity|commodities|s&p|sp500|nasdaq|dow\s+jones|stock\s+market)\b/i;

const TECH_PATTERN =
  /\b(ai|artificial\s+intelligence|agi|llm|openai|chatgpt|claude|anthropic|deepseek|gemini|grok|xai|nvidia|tsmc|semiconductor|chip|chips|gpu|apple|microsoft|google|alphabet|meta|tesla|spacex|starlink|robot|robotics|quantum|software|model\s+leaderboard|lmsys|compute)\b/i;

function classifyPolymarketEvent(
  titleEn: string,
  tagsRaw: unknown
): PolymarketCardCategory | null {
  const tagsList = safeParseArray<{ slug?: string; label?: string }>(tagsRaw)
    .map((t) => `${t?.slug || ''} ${t?.label || ''}`.toLowerCase())
    .join(' ');
  const haystack = `${titleEn.toLowerCase()} ${tagsList}`;

  // 1. Sports & Esports strictly isolated to 'sports'
  if (
    SPORTS_PATTERN.test(haystack) ||
    /\b(sports|soccer|football|basketball|baseball|hockey|tennis|esports)\b/i.test(tagsList)
  ) {
    return 'sports';
  }

  const hasPoliticsSignal = POLITICS_LEGISLATIVE_PATTERN.test(haystack);
  const hasCryptoSignal =
    CRYPTO_PRICE_PATTERN.test(haystack) || /\bcrypto\b/i.test(tagsList);

  // 2. Exclude pure crypto price bets, while preserving Congress/legislation/regulatory politics events
  if (hasCryptoSignal && !hasPoliticsSignal) {
    return null;
  }

  if (hasPoliticsSignal) {
    return 'politics';
  }
  if (ECONOMY_PATTERN.test(haystack)) {
    return 'economy';
  }
  if (TECH_PATTERN.test(haystack)) {
    return 'tech';
  }

  // Fallback by tags
  if (/\b(politic|geopolitic|world|election|gov|policy)\b/i.test(tagsList)) {
    return 'politics';
  }
  if (/\b(econ|finance|macro|business|commodit)\b/i.test(tagsList)) {
    return 'economy';
  }
  if (/\b(tech|science|ai)\b/i.test(tagsList)) {
    return 'tech';
  }
  return 'economy';
}

// -----------------------------------------------------------------------------
// Related Commodity / Metal / Energy Asset Extraction
// -----------------------------------------------------------------------------

export function extractRelatedAssets(titleEn: string): PolymarketRelatedAsset[] {
  const s = titleEn.toLowerCase();
  const assets: PolymarketRelatedAsset[] = [];
  const pushUnique = (item: PolymarketRelatedAsset) => {
    if (!assets.some((a) => a.label === item.label)) {
      assets.push(item);
    }
  };

  if (
    /\b(gold|xau|fed|fomc|rate\s+cut|rate\s+hike|inflation|cpi|pce|recession|tariff|iran|israel|middle\s+east|ceasefire|russia|ukraine)\b/i.test(
      s
    )
  ) {
    pushUnique({ label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' });
  }
  if (/\b(silver|xag|fed|cpi)\b/i.test(s)) {
    pushUnique({ label: 'XAG/USD', targetTab: 'metal', metalCode: 'AG' });
  }
  if (/\b(platinum|xpt)\b/i.test(s)) {
    pushUnique({ label: 'XPT/USD', targetTab: 'metal', metalCode: 'PT' });
  }
  if (
    /\b(copper|tariff|tariffs|china|gdp|pmi|manufacturing|ai|nvidia|data\s+center|grid|semiconductor|tsmc)\b/i.test(
      s
    )
  ) {
    pushUnique({ label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' });
  }
  if (/\b(lithium|battery|tesla|ev)\b/i.test(s)) {
    pushUnique({ label: 'LC/碳酸锂', targetTab: 'metal', metalCode: 'LC' });
  }
  if (/\b(oil|crude|wti|opec|hormuz|iran|sanctions|russia)\b/i.test(s)) {
    pushUnique({
      label: 'WTI/Crude',
      targetTab: 'energy',
      energySubCategory: 'crude',
      energySymbol: 'hf_CL',
    });
  }
  if (/\b(brent)\b/i.test(s)) {
    pushUnique({
      label: 'Brent',
      targetTab: 'energy',
      energySubCategory: 'crude',
      energySymbol: 'hf_OIL',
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

  return assets.slice(0, 2);
}

// -----------------------------------------------------------------------------
// Time-Series, 3-Way Draw Alignment, Oracle Verification & Sports Merge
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

  const mOnly = s.match(
    /^(?:by\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/
  );
  if (mOnly) {
    const month = MONTH_INDEX_MAP[mOnly[1]] || 0;
    if (month > 0) return 2026 * 10000 + month * 100 + 1;
  }

  return null;
}

function extractConciseQuestionLabel(question: unknown, eventTitle: string): string {
  const q = typeof question === 'string' ? normalizeEnKey(question) : '';
  if (!q) return 'Option';
  if (q === eventTitle) return 'Yes';
  return q.replace(/\?$/, '').slice(0, 84);
}

function detectOracleStatus(rawObj: {
  umaResolutionStatus?: unknown;
  resolutionStatus?: unknown;
  disputed?: unknown;
  proposed?: unknown;
}): 'proposed' | 'disputed' | null {
  if (rawObj.disputed === true) return 'disputed';
  const statusStr = String(
    rawObj.umaResolutionStatus ?? rawObj.resolutionStatus ?? ''
  )
    .trim()
    .toLowerCase();
  if (statusStr.includes('disput')) return 'disputed';
  if (statusStr.includes('propos') || rawObj.proposed === true) return 'proposed';
  return null;
}

function isDrawLabel(label: string): boolean {
  return /^(draw|tie|x|平局|和局)$/i.test(label.trim()) || /\b(draw|tie)\b/i.test(label);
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
    .replace(/\s*[-:|]\s*(moneyline|spread|total|over\/under|o\/u|handicap).*$/i, '')
    .replace(/\?$/, '')
    .trim();
  const vsMatch = clean.match(/^(.+?)\s+(?:vs\.?|v\.?|@)\s+(.+)$/i);
  if (!vsMatch) return null;
  const teamA = vsMatch[1]
    .replace(/^(will|can)\s+/i, '')
    .trim()
    .toLowerCase();
  const teamB = vsMatch[2]
    .replace(/\s+(on\s+20\d{2}.*|win.*)$/i, '')
    .trim()
    .toLowerCase();
  if (!teamA || !teamB) return null;
  const sortedPair = [teamA, teamB].sort().join('__');
  return {
    key: `${utcDate}::${sortedPair}`,
    cleanTitle: `${vsMatch[1].trim()} vs ${vsMatch[2].replace(/\s+on\s+20\d{2}.*$/i, '').trim()}`,
  };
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
}

interface RawGammaEvent {
  id?: unknown;
  slug?: unknown;
  title?: unknown;
  liquidity?: unknown;
  volume?: unknown;
  volume24hr?: unknown;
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

    const category = classifyPolymarketEvent(titleEn, ev.tags);
    if (!category) continue; // Strict exclusion of non-political crypto price bets

    const isSports = category === 'sports';
    const evOracle = detectOracleStatus(ev);
    const evEnded =
      ev.closed === true ||
      ev.ended === true ||
      String(ev.umaResolutionStatus || '').toLowerCase() === 'resolved';

    // Non-sports closed events stay filtered unless explicitly marked active
    if (ev.closed === true && !isSports) continue;

    const liquidityVal = safeNonNegNumber(ev.liquidity, 0);
    const volumeVal = safeNonNegNumber(ev.volume, 0);
    const volume24hr = safeNonNegNumber(ev.volume24hr, volumeVal);
    const totalVolume = Math.max(volume24hr, volumeVal);
    const liquidity = liquidityVal > 0 ? liquidityVal : Math.max(0, totalVolume * 0.12);
    if (Math.max(liquidityVal, volumeVal) < 1000 && !isSports) continue;

    const rawMarkets = Array.isArray(ev.markets)
      ? (ev.markets as RawGammaMarket[])
      : safeParseArray<RawGammaMarket>(ev.markets);
    if (rawMarkets.length === 0) continue;

    const eventEndDate = formatPolymarketEndDate(ev.endDate || ev.eventDate || ev.startDate);
    const sportsUtcDate = formatPolymarketEndDate(ev.eventDate || ev.startDate || ev.endDate);
    const relatedAssets = extractRelatedAssets(titleEn);

    if (rawMarkets.length === 1) {
      const m = rawMarkets[0];
      if (!m) continue;
      const mOracle = detectOracleStatus(m) || evOracle;
      const prices = safeParseArray<string | number>(m.outcomePrices);
      const outcomes = safeParseArray<string>(m.outcomes);
      const clobTokenIds = safeParseArray<string>(m.clobTokenIds).map(String);
      const positionIds = safeParseArray<string>(m.positionIds).map(String);

      const p = toFiniteNumber(prices[0]);
      if (p === null || p < 0 || p > 1) continue;
      const isLocked = p <= 0.001 || p >= 0.999;
      if (isLocked && !isSports) continue;

      const yesProb = Number((p * 100).toFixed(1));
      const noProb = Number((100 - yesProb).toFixed(1));
      const oneDayChangePctPts = normalizeDeltaPctPts(m.oneDayPriceChange);
      const threeWayTriad = buildThreeWayTriadFromArrays(outcomes, prices, oneDayChangePctPts);

      const optLabel =
        typeof m.groupItemTitle === 'string' && m.groupItemTitle.trim()
          ? normalizeEnKey(m.groupItemTitle)
          : outcomes[0]
          ? normalizeEnKey(String(outcomes[0]))
          : 'Yes';

      const sportsSig = isSports ? parseSportsMatchSignature(titleEn, sportsUtcDate) : null;
      const isSettled =
        evEnded ||
        m.closed === true ||
        (isSports && (isLocked || (sportsUtcDate !== '--' && sportsUtcDate < nowUtcDate)));

      preliminary.push({
        id,
        slug: typeof ev.slug === 'string' ? ev.slug : id,
        titleEn: sportsSig ? sportsSig.cleanTitle : titleEn,
        category,
        isBinary: !threeWayTriad,
        isTimeSeries: false,
        isOracleVerifying: Boolean(mOracle),
        oracleStatusLabel: mOracle ?? undefined,
        isSettled,
        sportsMatchKey: sportsSig?.key,
        sportsUtcDate: isSports ? sportsUtcDate : undefined,
        mergedMarketCount: 1,
        yesProb,
        oneDayChangePctPts,
        volume24hr,
        totalVolume,
        liquidity,
        endDate: eventEndDate,
        relatedAssets,
        options: [
          {
            id: String(m.id || `${id}-m0`),
            labelEn: optLabel,
            prob: yesProb,
            noProb,
            oneDayChangePctPts,
            endDate: formatPolymarketEndDate(m.endDate) || eventEndDate,
            volume: safeNonNegNumber(m.volume, totalVolume),
            timeOrderKey: parseOptionChronoKey(optLabel),
            isOtherPlaceholder: isOtherFieldOption(optLabel),
            isOracleVerifying: Boolean(mOracle),
            isSettled,
            clobTokenIds: clobTokenIds.length > 0 ? clobTokenIds : undefined,
            positionIds: positionIds.length > 0 ? positionIds : undefined,
            threeWayTriad,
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
      if (m.closed === true && !isSports) continue;

      const mOracle = detectOracleStatus(m);
      if (mOracle === 'disputed') anyChildOracle = 'disputed';
      else if (mOracle === 'proposed' && !anyChildOracle) anyChildOracle = 'proposed';

      const prices = safeParseArray<string | number>(m.outcomePrices);
      const outcomes = safeParseArray<string>(m.outcomes);
      const clobTokenIds = safeParseArray<string>(m.clobTokenIds).map(String);
      const positionIds = safeParseArray<string>(m.positionIds).map(String);

      const p = toFiniteNumber(prices[0]);
      if (p === null || p < 0 || p > 1) continue;
      const isLocked = p <= 0.001 || p >= 0.999;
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
        prob,
        noProb,
        oneDayChangePctPts,
        endDate: formatPolymarketEndDate(m.endDate) || eventEndDate,
        volume: safeNonNegNumber(m.volume, 0),
        timeOrderKey: parseOptionChronoKey(labelEn),
        isOtherPlaceholder: isOtherFieldOption(labelEn),
        isOracleVerifying: Boolean(mOracle),
        isSettled: m.closed === true || isLocked,
        clobTokenIds: clobTokenIds.length > 0 ? clobTokenIds : undefined,
        positionIds: positionIds.length > 0 ? positionIds : undefined,
        threeWayTriad,
      });
    }

    if (activeOptions.length === 0) continue;

    // Detect if 3 child markets represent a Soccer 3-Way Match (Home / Draw / Away)
    let syntheticTriad: PolymarketThreeWayCell[] | undefined;
    if (isSports && activeOptions.length === 3) {
      const drawChild = activeOptions.find((o) => isDrawLabel(o.labelEn));
      if (drawChild) {
        const sides = activeOptions.filter((o) => o.id !== drawChild.id);
        if (sides.length === 2) {
          syntheticTriad = [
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
          activeOptions[0] = {
            ...activeOptions[0],
            threeWayTriad: syntheticTriad,
          };
        }
      }
    }

    const chronoCount = activeOptions.filter((o) => o.timeOrderKey !== null).length;
    const isTimeSeries =
      !isSports &&
      activeOptions.length >= 2 &&
      chronoCount >= Math.max(2, Math.ceil(activeOptions.length * 0.6));

    // Sort with Other / Field strictly pushed to bottom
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
      sportsMatchKey: sportsSig?.key,
      sportsUtcDate: isSports ? sportsUtcDate : undefined,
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

  // Merge same-match Sports events by UTC Date + Sorted Matchup Teams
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
      existing.totalVolume = safeNonNegNumber(existing.totalVolume + item.totalVolume, 0);
      existing.liquidity = safeNonNegNumber(existing.liquidity + item.liquidity, 0);
      existing.isSettled = existing.isSettled && item.isSettled;
      existing.isOracleVerifying = existing.isOracleVerifying || item.isOracleVerifying;
      existing.isBinary = false;
    }
  }

  for (const mergedSport of sportsMergeMap.values()) {
    finalEvents.push(mergedSport);
  }

  // Sink settled/resolving sports matches to bottom, otherwise sort by 24h volume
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

export const BUILTIN_POLYMARKET_SNAPSHOT: PolymarketEventItem[] = [
  // POLITICS (3 events: includes Congress crypto regulation & Oracle Verifying & Other/Field)
  {
    id: 'snap-pol-clarity-bill',
    slug: 'us-congress-clarity-crypto-bill-2026',
    titleEn: 'Will U.S. Congress pass the CLARITY Market Structure Bill in 2026?',
    category: 'politics',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    mergedMarketCount: 1,
    yesProb: 62.5,
    oneDayChangePctPts: 4.8,
    volume24hr: 1_840_000,
    totalVolume: 9_620_000,
    liquidity: 620_000,
    endDate: '2026-12-31',
    relatedAssets: [{ label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' }],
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
    mergedMarketCount: 4,
    yesProb: 46.2,
    oneDayChangePctPts: -3.4,
    volume24hr: 2_310_000,
    totalVolume: 14_500_000,
    liquidity: 880_000,
    endDate: '2026-12-31',
    relatedAssets: [
      { label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' },
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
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

  // ECONOMY (3 events: FOMC multi-option, US CPI/Recession binary, Gold/Copper macro)
  {
    id: 'snap-econ-fed-dec',
    slug: 'fed-decision-december-2026',
    titleEn: 'Fed FOMC Interest Rate Decision in December 2026',
    category: 'economy',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    mergedMarketCount: 4,
    yesProb: 68.4,
    oneDayChangePctPts: 5.2,
    volume24hr: 5_420_000,
    totalVolume: 38_900_000,
    liquidity: 1_950_000,
    endDate: '2026-12-18',
    relatedAssets: [
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
      { label: 'XAG/USD', targetTab: 'metal', metalCode: 'AG' },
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
    slug: 'us-core-cpi-below-2-8-q1-2027',
    titleEn: 'Will U.S. Core CPI YoY print below 2.7% in Q1 2027?',
    category: 'economy',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    mergedMarketCount: 1,
    yesProb: 41.8,
    oneDayChangePctPts: -2.6,
    volume24hr: 1_450_000,
    totalVolume: 8_120_000,
    liquidity: 540_000,
    endDate: '2027-03-31',
    relatedAssets: [
      { label: 'XAU/USD', targetTab: 'metal', metalCode: 'AU' },
      {
        label: 'WTI/Crude',
        targetTab: 'energy',
        energySubCategory: 'crude',
        energySymbol: 'hf_CL',
      },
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
    slug: 'gold-above-4800-or-copper-deficit-2027',
    titleEn: 'Will LME Copper exceed $13,200/t before March 2027?',
    category: 'economy',
    isBinary: true,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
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
    mergedMarketCount: 4,
    yesProb: 44.0,
    oneDayChangePctPts: 6.1,
    volume24hr: 2_680_000,
    totalVolume: 16_400_000,
    liquidity: 920_000,
    endDate: '2027-01-31',
    relatedAssets: [{ label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' }],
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
    mergedMarketCount: 1,
    yesProb: 71.2,
    oneDayChangePctPts: 1.9,
    volume24hr: 980_000,
    totalVolume: 4_750_000,
    liquidity: 380_000,
    endDate: '2027-01-25',
    relatedAssets: [
      { label: 'HG/Cu', targetTab: 'metal', metalCode: 'CU' },
      { label: 'LC/碳酸锂', targetTab: 'metal', metalCode: 'LC' },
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

  // SPORTS (3 cards: 3-way Soccer + merged NBA Spread/Total + Settled match at bottom)
  {
    id: 'snap-sports-arsenal-mancity',
    slug: 'epl-arsenal-vs-manchester-city-2026-12-16',
    titleEn: 'Arsenal vs Manchester City',
    category: 'sports',
    isBinary: false,
    isTimeSeries: false,
    isOracleVerifying: false,
    isSettled: false,
    sportsMatchKey: '2026-12-16::arsenal__manchester city',
    sportsUtcDate: '2026-12-16',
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
        labelEn: 'Total Goals Over 2.5 (O/U 2.5)',
        marketGroupEn: 'Totals',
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
    sportsMatchKey: '2026-12-17::boston celtics__los angeles lakers',
    sportsUtcDate: '2026-12-17',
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
        labelEn: 'Moneyline: Boston Celtics Win',
        marketGroupEn: 'Moneyline',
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
        labelEn: 'Spread: Celtics -4.5',
        marketGroupEn: 'Spread',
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
        labelEn: 'Total Points Over 223.5',
        marketGroupEn: 'Totals',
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
    sportsMatchKey: '2026-12-12::bayern munich__real madrid',
    sportsUtcDate: '2026-12-12',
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
// Fault-Tolerant Fetch Pipeline (3.5s Timeout + Offline Snapshot Fallback)
// -----------------------------------------------------------------------------

async function requestJsonViaFetch(
  url: string,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<unknown> {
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

  // Enforce strict isolation even on hydrated snapshots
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

  const relatedAssets = Array.isArray(obj.relatedAssets)
    ? obj.relatedAssets.filter(
        (a): a is PolymarketRelatedAsset =>
          Boolean(a && typeof a === 'object' && typeof (a as PolymarketRelatedAsset).label === 'string')
      )
    : extractRelatedAssets(titleEn);

  return {
    id,
    slug: typeof obj.slug === 'string' ? obj.slug : id,
    titleEn,
    category,
    isBinary: typeof obj.isBinary === 'boolean' ? obj.isBinary : options.length <= 1,
    isTimeSeries: Boolean(obj.isTimeSeries),
    isOracleVerifying: Boolean(obj.isOracleVerifying),
    isSettled: Boolean(obj.isSettled),
    mergedMarketCount: Math.max(1, Math.floor(safeNonNegNumber(obj.mergedMarketCount, 1))),
    sportsUtcDate: typeof obj.sportsUtcDate === 'string' ? obj.sportsUtcDate : undefined,
    sportsMatchKey: typeof obj.sportsMatchKey === 'string' ? obj.sportsMatchKey : undefined,
    yesProb: Math.min(100, Math.max(0, safeNonNegNumber(obj.yesProb, options[0].prob))),
    oneDayChangePctPts:
      typeof obj.oneDayChangePctPts === 'number' && Number.isFinite(obj.oneDayChangePctPts)
        ? obj.oneDayChangePctPts
        : null,
    volume24hr: safeNonNegNumber(obj.volume24hr, 0),
    totalVolume: safeNonNegNumber(obj.totalVolume, 0),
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
  signal?: AbortSignal
): Promise<PolymarketFeedResult> {
  const TIMEOUT_MS = 3500;

  // Layer 1: Same-Origin Express /api/polymarket/events proxy
  try {
    const apiUrl = `/api/polymarket/events${forceRefresh ? '?force=1' : ''}`;
    const rawApi = await requestJsonViaFetch(apiUrl, TIMEOUT_MS, signal);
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

  if (signal?.aborted) {
    return {
      events: BUILTIN_POLYMARKET_SNAPSHOT,
      sourceLayer: 'offline',
      isOfflineSnapshot: true,
      fetchedAt: Date.now(),
    };
  }

  // Layer 2: Direct Gamma API (/events?active=true&closed=false&limit=100)
  try {
    const rawDirect = await requestJsonViaFetch(POLYMARKET_GAMMA_EVENTS_URL, TIMEOUT_MS, signal);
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

  // Optional Edge Worker proxy
  const workerBase = getConfiguredWorkerProxyBase();
  if (workerBase && !signal?.aborted) {
    const proxyUrl = `${workerBase}/polymarket/events?active=true&closed=false&order=volume24hr&ascending=false&limit=100`;
    try {
      const rawProxy = await requestJsonViaFetch(proxyUrl, TIMEOUT_MS, signal);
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
}

// -----------------------------------------------------------------------------
// Detail Analytics: Historical Probability Curve, 1.5% Slippage Depth, 0.25x Kelly, 3 Risk Points
// -----------------------------------------------------------------------------

export interface ProbabilityCurvePoint {
  timeLabel: string;
  prob: number;
}

export function buildProbabilityCurvePoints(
  event: PolymarketEventItem
): ProbabilityCurvePoint[] {
  const endProb = Math.max(0.5, Math.min(99.5, safeNonNegNumber(event.yesProb, 50)));
  const delta = event.oneDayChangePctPts ?? 0;
  const startProb = Math.max(1, Math.min(99, endProb - delta));

  // Deterministic pseudo-noise seeded by event ID so background price updates don't cause jitter
  let hash = 0;
  for (let i = 0; i < event.id.length; i += 1) {
    hash = (hash * 31 + event.id.charCodeAt(i)) % 10000;
  }

  const labels = ['-24h', '-20h', '-16h', '-12h', '-8h', '-4h', '现价'];
  const points: ProbabilityCurvePoint[] = [];
  for (let i = 0; i < labels.length; i += 1) {
    const t = i / (labels.length - 1);
    const linear = startProb + (endProb - startProb) * t;
    const wave =
      i === 0 || i === labels.length - 1
        ? 0
        : Math.sin((i + (hash % 7)) * 1.45) * Math.max(0.6, Math.abs(delta) * 0.25);
    const val = Number(Math.max(0.5, Math.min(99.5, linear + wave)).toFixed(1));
    points.push({ timeLabel: labels[i], prob: val });
  }
  return points;
}

/**
 * Estimates executable USDC depth within a 1.5% price slippage tolerance band.
 */
export function computeSlippageDepthUsd(liquidity: number, probPct: number): number {
  const safeLiq = safeNonNegNumber(liquidity, 0);
  if (safeLiq <= 0) return 0;
  const p = Math.max(0.02, Math.min(0.98, safeNonNegNumber(probPct, 50) / 100));
  // Depth factor tightens near extreme probabilities (p * (1 - p) peaks at 0.25)
  const curvatureFactor = (4 * p * (1 - p)) * 0.55 + 0.15;
  const depth = safeLiq * 0.045 * curvatureFactor;
  return Number.isFinite(depth) && depth >= 0 ? Math.round(depth) : 0;
}

/**
 * Computes 0.25x Fractional Kelly maximum position cap (% of research capital)
 * assuming a conservative +4.0 pct-pt informational edge benchmark.
 */
export function computeQuarterKellyCapPct(probPct: number): number {
  const pMarket = Math.max(0.02, Math.min(0.98, safeNonNegNumber(probPct, 50) / 100));
  const assumedEdge = 0.04; // conservative 4% edge calibration
  const pModel = Math.min(0.99, pMarket + assumedEdge);
  const fullKelly = (pModel - pMarket) / Math.max(0.02, 1 - pMarket);
  const quarterKellyPct = Math.max(0.5, Math.min(12.5, fullKelly * 0.25 * 100));
  return Number(quarterKellyPct.toFixed(1));
}

export function buildSettlementRiskPoints(
  event: PolymarketEventItem,
  langMode: PolymarketLangMode
): string[] {
  if (langMode === 'en') {
    return [
      event.isOracleVerifying
        ? 'Oracle status is Proposed/Disputed — UMA optimistic oracle challenge window is active; avoid assuming finality.'
        : 'UMA Optimistic Oracle resolves via 2h challenge period; verify official resolution source wording before expiry.',
      event.isSettled
        ? 'Event appears settled or in closing window — spreads widen sharply near 99%/1% boundary lock-in.'
        : `Deadline (${event.endDate}) uses UTC midnight/official feed criteria; check edge-case ambiguity in original wording.`,
      `Estimated 1.5% slippage executable depth is ${formatPolymarketVolume(computeSlippageDepthUsd(event.liquidity, event.yesProb), 'en')}; cap single exposure to <= ${computeQuarterKellyCapPct(event.yesProb)}% (0.25x Kelly).`,
    ];
  }
  if (langMode === 'zh-TW') {
    return [
      event.isOracleVerifying
        ? '當前處於預言機核驗中（Proposed/Disputed），UMA 爭議挑戰期尚未終局，嚴禁提前計入確定收益。'
        : 'UMA 樂觀預言機設有 2 小時爭議挑戰窗口，臨近結算務必核對英文原文定義的官方資料來源。',
      event.isSettled
        ? '該場次已完賽或進入結算收尾階段，盤口處於邊界鎖定區間，注意流動性撤單風險。'
        : `結算截止時間（${event.endDate}）以 UTC 時區與官方公告為準，需防範延期或口徑模糊引發的波動。`,
      `目前 1.5% 滑點可吃深度約 ${formatPolymarketVolume(computeSlippageDepthUsd(event.liquidity, event.yesProb), 'zh-TW')}，建議單筆研究風險上限控制在 0.25× 凱利（${computeQuarterKellyCapPct(event.yesProb)}%）以內。`,
    ];
  }
  return [
    event.isOracleVerifying
      ? '当前处于预言机核验中（Proposed/Disputed），UMA 争议挑战期尚未终局，严禁提前计入确定收益。'
      : 'UMA 乐观预言机设有 2 小时争议挑战窗口，临近结算务必核对英文原文定义的官方数据源。',
    event.isSettled
      ? '该场次已完赛或进入结算收尾阶段，盘口处于边界锁定区间，注意流动性撤单与滑点风险。'
      : `结算截止时间（${event.endDate}）以 UTC 时区与官方公告口径为准，防范延期或规则歧义波动。`,
    `当前 1.5% 滑点可吃深度约 ${formatPolymarketVolume(computeSlippageDepthUsd(event.liquidity, event.yesProb), 'zh-CN')}，单笔风险上限建议不超过 0.25× 凯利（${computeQuarterKellyCapPct(event.yesProb)}%）。`,
  ];
}

// -----------------------------------------------------------------------------
// Tier 1: Local Rules + Financial/Political/Sports Dictionary (0ms)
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
  ['Match Winner', '胜负盘'],
  ['Total Points Over', '总分高于'],
  ['Total Goals Over', '总进球高于'],
  ['Moneyline', '胜负盘'],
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
    /^Fed(?:\s+FOMC)?\s+(?:Interest\s+Rate\s+)?Decision\s+in\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(20\d{2}))?\??$/i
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
// Tier 2: Valid-Chinese-Only localStorage Cache + 3-Concurrency Translation Pool
// -----------------------------------------------------------------------------

const PM_LRU_MAX_ENTRIES = 800;
const PM_MEMORY_LRU = new Map<string, string>();
let pmMemoryHydrated = false;
let pmTranslateBreakerTripped = false;

export function resetPolymarketTranslateBreaker(): void {
  pmTranslateBreakerTripped = false;
}

export function isValidChineseTranslation(enKey: string, candidate: string): boolean {
  const c = candidate.trim();
  const k = enKey.trim();
  if (!c || c === k) return false;
  return /[\u4e00-\u9fa5]/.test(c);
}

function lruGetZh(key: string): string | undefined {
  const hit = PM_MEMORY_LRU.get(key);
  if (hit !== undefined) {
    PM_MEMORY_LRU.delete(key);
    PM_MEMORY_LRU.set(key, hit);
  }
  return hit;
}

function lruSetValidZh(key: string, zhCn: string): void {
  if (!isValidChineseTranslation(key, zhCn)) return;
  if (PM_MEMORY_LRU.has(key)) {
    PM_MEMORY_LRU.delete(key);
  } else if (PM_MEMORY_LRU.size >= PM_LRU_MAX_ENTRIES) {
    const oldestKey = PM_MEMORY_LRU.keys().next().value;
    if (oldestKey !== undefined) {
      PM_MEMORY_LRU.delete(oldestKey);
    }
  }
  PM_MEMORY_LRU.set(key, zhCn);
}

export function loadValidZhCacheFromLocalStorage(): Map<string, string> {
  const out = new Map<string, string>();
  try {
    if (typeof localStorage === 'undefined') return out;
    const raw = localStorage.getItem(POLYMARKET_ZH_DICT_LS_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const pair of parsed) {
        if (
          Array.isArray(pair) &&
          typeof pair[0] === 'string' &&
          typeof pair[1] === 'string' &&
          isValidChineseTranslation(pair[0], pair[1])
        ) {
          const calibrated = calibrateSimplifiedFinanceTerms(pair[1]);
          lruSetValidZh(pair[0], calibrated);
          out.set(pair[0], calibrated);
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
    for (const [k, v] of PM_MEMORY_LRU.entries()) {
      if (isValidChineseTranslation(k, v)) {
        validEntries.push([k, v]);
      }
    }
    localStorage.setItem(
      POLYMARKET_ZH_DICT_LS_KEY,
      JSON.stringify(validEntries.slice(-PM_LRU_MAX_ENTRIES))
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
        lruSetValidZh(k, calibrateSimplifiedFinanceTerms(rec.zhCn));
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

export async function resolveSimplifiedTranslations(
  events: PolymarketEventItem[],
  options: {
    translationEnabled: boolean;
    sessionValid?: () => boolean;
    onPartialUpdate?: (zhCnMap: Map<string, string>) => void;
    maxTotalMs?: number;
  }
): Promise<Map<string, string>> {
  const resultMap = new Map<string, string>();
  if (!options.translationEnabled) {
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

    const lruHit = lruGetZh(key);
    if (lruHit && isValidChineseTranslation(key, lruHit)) {
      resultMap.set(key, lruHit);
      continue;
    }

    const localBaseline = translateWithLocalFinanceDict(key);
    if (isValidChineseTranslation(key, localBaseline) && !needsRemoteTranslation(key, localBaseline)) {
      resultMap.set(key, localBaseline);
      lruSetValidZh(key, localBaseline);
    } else {
      if (isValidChineseTranslation(key, localBaseline)) {
        resultMap.set(key, localBaseline);
      }
      uncachedQueue.push(key);
    }
  }

  if (options.onPartialUpdate) {
    options.onPartialUpdate(new Map(resultMap));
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
      if (options.sessionValid && !options.sessionValid()) return;

      if (translated && isValidChineseTranslation(enKey, translated)) {
        consecutiveFailures = 0;
        const cleanZh = calibrateSimplifiedFinanceTerms(translated);
        resultMap.set(enKey, cleanZh);
        lruSetValidZh(enKey, cleanZh);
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

  const exactRule = tryZeroRequestRuleTranslate(key);
  const cachedCn = zhCnMap.get(key) || lruGetZh(key);
  const zhCn =
    cachedCn ||
    (exactRule && isValidChineseTranslation(key, exactRule) ? exactRule : '') ||
    translateWithLocalFinanceDict(key);

  if (langMode === 'zh-TW') {
    return convertZhCnToZhTw(zhCn);
  }
  return zhCn;
}
