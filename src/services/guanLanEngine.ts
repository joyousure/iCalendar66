/**
 * GuanLan Engine (观澜宏观民生耦合引擎 v9)
 * Dynamic clock, calibrated snapshot, IndexedDB `guanlan_v9_*` persistence, concurrency <= 4,
 * 15m live anchors + 6h US Treasury & World Bank v2 (2019:now), China 5-dim 20-item matrix,
 * finite-guarded scissors, & Gemini (VITE_GEMINI_MODEL -> gemini-4-hydrogen -> gemini-4-neon).
 */
import type { BondYieldComparisonSeries, LiveBenchmarkRates, LiveForexSnapshot, LiveMarketQuote, MacroIndicator } from '../utils/financeService';
import type { UnifiedForexDeskPayload } from '../utils/forexDeskService';
import type { PolymarketEventItem, PolymarketFeedResult } from '../utils/polymarketService';

export type GuanLanEconomyCode = 'CHN' | 'USA' | 'XC' | 'JPN';
export type WorldBankIndicatorCode = 'NE.CON.PRVT.ZS' | 'NE.GDI.TOTL.ZS' | 'BN.CAB.XOKA.GD.ZS' | 'SP.POP.65UP.TO.ZS' | 'SL.UEM.TOTL.ZS' | 'GB.XPD.RSDV.GD.ZS' | 'FP.CPI.TOTL.ZG' | 'NY.GDP.PCAP.KD.ZG';
export type CrowdArchetypeId = 'export_manufacturer' | 'cyclical_bearer' | 'silver_saver' | 'ai_youth_seeker';
export interface GuanLanTimeClock { nowIso: string; timestampMs: number; currentYear: number; currentMonth: number; currentQuarter: number; nowLabel: string; twoQuartersLabel: string; tenYearsLabel: string; worldBankDateRange: string; }
export interface WorldBankPoint { year: number; value: number; }
export interface WorldBankMetricSeries { code: WorldBankIndicatorCode; nameZh: string; unit: string; latestYear: number; latestValue: number; prevValue: number | null; delta: number | null; history6Y: WorldBankPoint[]; isLive: boolean; }
export type EconomyMetricsMap = Record<WorldBankIndicatorCode, WorldBankMetricSeries>;
export interface GuanLanEconomyProfile { code: GuanLanEconomyCode; nameZh: string; currency: string; metrics: EconomyMetricsMap; }
export type GuanLanStructuralDataset = Record<GuanLanEconomyCode, GuanLanEconomyProfile>;
export interface GlobalPricingAnchors { cn10y: number; us10y: number; cnUsSpreadBps: number; dxy: number; usdcnh: number; usdcny: number; usdjpy: number; londonGoldUsd: number; lmeCopperUsd: number; lpr1Y: number; lpr5Y: number; cnCpiYoY: number; cnPpiYoY: number; cnPmiMfg: number; cnTsfYoY: number; cnM1YoY: number; cnRetailYoY: number; cnIndProdYoY: number; cnUnempPct: number; usTreasuryAvgRate: number; usTreasuryDate: string; polymarketTensionScore: number; isLive: boolean; liveSources: string[]; fetchedAtMs: number; updatedLabel: string; }
export interface ChinaFiveDimItem { key: string; label: string; value: number; unit: string; live: boolean; }
export interface ChinaFiveDimGroup { id: string; title: string; items: ChinaFiveDimItem[]; }
export interface MacroScissorsMetrics { supplyDemandScissors: number; profitSqueezeScissors: number; creditActivationScissors: number; realRateDiffBps: number; copperGoldRatio: number; }
export interface ImpossibleTriangleDiagnostic { economy: 'CHN' | 'USA'; economyNameZh: string; weights: { supplyChainSecurity: number; livelihoodCostOfLiving: number; fiscalDebtAndProductivity: number; }; dominantEdge: string; sacrificedEdge: string; tensionScore: number; postureSummary: string; }
export interface FiveStructuralPulls { consumptionVsManufacturing: number; rateVsDebtTension: number; innovationVsDemographics: number; currencyVsFxTransmission: number; virtualVsPhysicalConstraint: number; }
export interface MacroClimateGauges { economicTemperature: number; liquidityHumidity: number; politicalAnxiety: number; regimeLabel: string; }
export interface HouseholdLivelihoodMapping { employmentBargainingPower: string; depositMortgageSpread: string; dailyPurchasingPower: string; }
export interface GuanLanMacroPulseItem { id: string; title: string; signalValue: string; severity: 'elevated' | 'balanced' | 'caution'; macroTransmission: string; householdMapping: HouseholdLivelihoodMapping; }
export interface CrowdLivelihoodSlice { id: CrowdArchetypeId; title: string; pressureIndex: number; opportunityIndex: number; coreConflict: string; tangibleImpact: string; actionCue: string; }
export interface AntifragilePlaybook { cashflow: { title: string; stance: string; rule: string; }; balanceSheet: { title: string; stance: string; rule: string; }; cognitiveDiscipline: { title: string; stance: string; rule: string; }; }
export interface LongCycleHopeAnchor { id: string; horizonTag: string; title: string; metricBacking: string; rationale: string; }
export interface GuanLanCouplingReport { clock: GuanLanTimeClock; triangles: { CHN: ImpossibleTriangleDiagnostic; USA: ImpossibleTriangleDiagnostic; }; fivePulls: FiveStructuralPulls; climate: MacroClimateGauges; fiveDimMatrix: ChinaFiveDimGroup[]; scissors: MacroScissorsMetrics; macroPulses: GuanLanMacroPulseItem[]; crowdSlices: CrowdLivelihoodSlice[]; antifragilePlaybook: AntifragilePlaybook; hopeAnchors: LongCycleHopeAnchor[]; }
export interface GuanLanAiInsightReport { coreVerdict: string; chinaOutlook: string; g2WorldOutlook: string; actionableGuard: string; triggerRedLine: string; headline: string; horizonSynthesis: { nowStance: string; twoQuarterOutlook: string; tenYearVector: string; }; triangleVerdict: string; livelihoodAdvice: string[]; riskWatchlist: string[]; confidenceScore: number; }
export interface GuanLanAiInferenceResult { ok: boolean; mode: 'remote_gemini' | 'proxy_gemini' | 'deterministic_fallback'; modelUsed: string; latencyMs: number; report: GuanLanAiInsightReport; rawText?: string; errorReason?: string; }
export interface GuanLanArchiveRecord { id: string; sealedAtMs: number; sealedAtIso: string; clockNowLabel: string; note: string; anchors: GlobalPricingAnchors; structuralSnapshot: GuanLanStructuralDataset; coupling: GuanLanCouplingReport; aiInsight?: GuanLanAiInsightReport; }
export interface GuanLanArchiveDriftSummary { elapsedDays: number; elapsedHours: number; cn10yBpsDrift: number; us10yBpsDrift: number; dxyPctDrift: number; usdcnhPipsDrift: number; goldPctDrift: number; copperPctDrift: number; compositeDriftScore: number; driftLevel: 'calm' | 'moderate' | 'divergent'; }
export interface GuanLanArchiveWithDrift { record: GuanLanArchiveRecord; drift: GuanLanArchiveDriftSummary; }
export interface GuanLanEngineSnapshot { clock: GuanLanTimeClock; anchors: GlobalPricingAnchors; structural: GuanLanStructuralDataset; coupling: GuanLanCouplingReport; worldBankFetchedAtMs: number | null; worldBankIsLive: boolean; }
interface OfficialEnvelope { fetchedAtMs: number; dataset: GuanLanStructuralDataset; treasuryRate?: number; treasuryDate?: string; isLive: boolean; }

const KV_ANCHORS = 'guanlan_v9_anchors', KV_OFFICIAL = 'guanlan_v9_official', KV_ARCHIVES = 'guanlan_v9_archives';
const ANCHOR_TTL = 900_000, OFFICIAL_TTL = 21_600_000, MAX_ARCHIVES = 50;
const memKv = new Map<string, unknown>(), slotQueue: Array<() => void> = [];
let activeSlots = 0, inflightAnchors: Promise<GlobalPricingAnchors> | null = null, inflightOfficial: Promise<OfficialEnvelope> | null = null, aiLock: Promise<GuanLanAiInferenceResult> | null = null;

const fin = (v: unknown, fb = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : fb));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, fin(v, lo)));
const roundTo = (v: number, d: number): number => Math.round(fin(v, 0) * 10 ** d) / 10 ** d;
const cloneSafe = <T,>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
const withNetSlot = async <T,>(fn: () => Promise<T>): Promise<T> => { if (activeSlots >= 4) await new Promise<void>((r) => slotQueue.push(r)); activeSlots += 1; try { return await fn(); } finally { activeSlots -= 1; slotQueue.shift()?.(); } };
const runPool = <T,>(tasks: Array<() => Promise<T>>) => Promise.allSettled(tasks.map((t) => withNetSlot(t)));

async function kvGet<T>(key: string): Promise<T | null> {
  try { const { kvCacheGet } = await import('../utils/offlineDb'); const v = await kvCacheGet<T>(key); if (v !== null && v !== undefined) { memKv.set(key, v); return v; } } catch { /* memory fallback */ }
  return memKv.has(key) ? (memKv.get(key) as T) : null;
}
async function kvSet<T>(key: string, val: T): Promise<boolean> {
  memKv.set(key, val); try { const { kvCacheSet } = await import('../utils/offlineDb'); return await kvCacheSet<T>(key, val); } catch { return false; }
}
async function kvDel(key: string): Promise<boolean> {
  memKv.delete(key); try { const { kvCacheDelete } = await import('../utils/offlineDb'); return await kvCacheDelete(key); } catch { return false; }
}

const WB_META: Record<WorldBankIndicatorCode, [string, string]> = { 'NE.CON.PRVT.ZS': ['居民消费支出/GDP', '%'], 'NE.GDI.TOTL.ZS': ['资本形成总额/GDP', '%'], 'BN.CAB.XOKA.GD.ZS': ['经常项目余额/GDP', '%'], 'SP.POP.65UP.TO.ZS': ['65岁+老龄化占比', '%'], 'SL.UEM.TOTL.ZS': ['总失业率', '%'], 'GB.XPD.RSDV.GD.ZS': ['研发支出/GDP', '%'], 'FP.CPI.TOTL.ZG': ['CPI年度通胀率', '%'], 'NY.GDP.PCAP.KD.ZG': ['人均GDP实际增速', '%'] };
const WB_CODES = Object.keys(WB_META) as WorldBankIndicatorCode[];
const WB_BASE: Record<GuanLanEconomyCode, [string, string, number[][]]> = {
  CHN: ['中国', 'CNY', [[39.1, 38.1, 38.5, 37.7, 39.1, 39.8], [43.2, 42.9, 43.1, 43.4, 42.1, 40.9], [0.72, 1.69, 1.98, 2.48, 1.42, 2.35], [12.0, 12.6, 13.1, 13.7, 14.3, 15.1], [4.56, 5.0, 4.55, 4.98, 4.67, 4.6], [2.24, 2.41, 2.43, 2.56, 2.65, 2.75], [2.9, 2.42, 0.98, 1.97, 0.23, 0.3], [5.58, 2.0, 8.35, 2.96, 5.36, 5.0]]],
  USA: ['美国', 'USD', [[67.3, 66.8, 68.2, 68.1, 67.9, 68.2], [21.3, 21.1, 21.2, 22.0, 21.6, 21.9], [-2.07, -2.84, -3.62, -3.91, -3.31, -3.85], [15.8, 16.2, 16.7, 17.1, 17.6, 18.1], [3.67, 8.05, 5.35, 3.65, 3.63, 4.1], [3.17, 3.47, 3.49, 3.59, 3.62, 3.68], [1.81, 1.23, 4.7, 8.0, 4.12, 2.9], [2.0, -3.15, 5.63, 1.56, 2.38, 2.3]]],
  XC: ['欧元区', 'EUR', [[53.5, 52.1, 51.6, 52.4, 52.7, 52.5], [22.3, 21.8, 22.4, 23.1, 22.2, 21.5], [2.35, 1.82, 2.75, -0.35, 1.92, 2.65], [20.8, 21.1, 21.3, 21.6, 21.9, 22.3], [7.62, 7.98, 7.77, 6.76, 6.55, 6.4], [2.23, 2.34, 2.29, 2.24, 2.26, 2.29], [1.2, 0.25, 2.58, 8.38, 5.42, 2.35], [1.35, -6.34, 5.88, 3.09, 0.14, 0.72]]],
  JPN: ['日本', 'JPY', [[54.4, 53.7, 53.4, 54.8, 54.1, 53.9], [25.8, 25.4, 25.7, 26.5, 26.2, 26.0], [3.44, 2.96, 3.92, 2.02, 3.63, 4.45], [29.1, 29.4, 29.6, 29.8, 30.0, 30.3], [2.35, 2.8, 2.83, 2.6, 2.57, 2.5], [3.22, 3.27, 3.28, 3.41, 3.44, 3.47], [0.47, -0.02, -0.23, 2.5, 3.27, 2.7], [-0.24, -3.86, 3.04, 1.44, 2.21, 0.7]]],
};

export function buildGuanLanTimeClock(now: Date = new Date()): GuanLanTimeClock {
  const y = now.getFullYear(), m = now.getMonth() + 1, q = Math.floor((m - 1) / 3) + 1;
  const q1Y = q === 4 ? y + 1 : y, q1N = q === 4 ? 1 : q + 1, q2Y = q1N === 4 ? q1Y + 1 : q1Y, q2N = q1N === 4 ? 1 : q1N + 1;
  return { nowIso: now.toISOString(), timestampMs: now.getTime(), currentYear: y, currentMonth: m, currentQuarter: q, nowLabel: `立足此刻(${y}.${String(m).padStart(2, '0')})`, twoQuartersLabel: `未来两季(${q1Y}Q${q1N}—${q2Y}Q${q2N})`, tenYearsLabel: `十年长河(${y}—${y + 10})`, worldBankDateRange: `2019:${y}` };
}

export function createBaselineStructuralDataset(baseYear: number = new Date().getFullYear() - 1): GuanLanStructuralDataset {
  const out = {} as GuanLanStructuralDataset;
  for (const eco of ['CHN', 'USA', 'XC', 'JPN'] as GuanLanEconomyCode[]) {
    const [nameZh, currency, rows] = WB_BASE[eco], metrics = {} as EconomyMetricsMap;
    WB_CODES.forEach((c, idx) => {
      const pts = rows[idx].map((v, i) => ({ year: baseYear - rows[idx].length + 1 + i, value: roundTo(v, 2) })), last = pts[pts.length - 1], prev = pts[pts.length - 2];
      metrics[c] = { code: c, nameZh: WB_META[c][0], unit: WB_META[c][1], latestYear: last.year, latestValue: last.value, prevValue: prev.value, delta: roundTo(last.value - prev.value, 2), history6Y: pts, isLive: false };
    });
    out[eco] = { code: eco, nameZh, currency, metrics };
  }
  return out;
}

export function buildBaselineGlobalPricingAnchors(nowMs: number = Date.now()): GlobalPricingAnchors {
  const cn10y = 1.79, us10y = 4.12;
  return { cn10y, us10y, cnUsSpreadBps: Math.round((cn10y - us10y) * 100), dxy: 102.45, usdcnh: 6.702, usdcny: 6.697, usdjpy: 156.4, londonGoldUsd: 3786.62, lmeCopperUsd: 12404.47, lpr1Y: 3.0, lpr5Y: 3.5, cnCpiYoY: 0.4, cnPpiYoY: -1.8, cnPmiMfg: 50.1, cnTsfYoY: 8.1, cnM1YoY: -1.2, cnRetailYoY: 3.5, cnIndProdYoY: 5.4, cnUnempPct: 5.1, usTreasuryAvgRate: 3.32, usTreasuryDate: new Date(nowMs).toISOString().slice(0, 10), polymarketTensionScore: 54, isLive: false, liveSources: ['权威基准快照'], fetchedAtMs: nowMs, updatedLabel: new Date(nowMs).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' }) };
}

function computeDxyFromRates(r?: Record<string, number>): number | null {
  if (!r) return null;
  const e = fin(r.EUR), j = fin(r.JPY), g = fin(r.GBP), c = fin(r.CAD), s = fin(r.SEK, 10.65), f = fin(r.CHF);
  if (e <= 0.4 || j <= 60 || g <= 0.4 || c <= 0.7 || f <= 0.5) return null;
  const dxy = 50.14348112 * (1 / e) ** -0.576 * j ** 0.136 * (1 / g) ** -0.119 * c ** 0.091 * s ** 0.042 * f ** 0.036;
  return Number.isFinite(dxy) && dxy > 60 && dxy < 160 ? roundTo(dxy, 2) : null;
}

export async function fetchGlobalPricingAnchors(forceRefresh = false): Promise<GlobalPricingAnchors> {
  const nowMs = Date.now(), cached = await kvGet<GlobalPricingAnchors>(KV_ANCHORS);
  if (!forceRefresh && cached && nowMs - cached.fetchedAtMs < ANCHOR_TTL) return cached;
  if (inflightAnchors && !forceRefresh) return inflightAnchors;
  inflightAnchors = (async () => {
    const base = cached ?? buildBaselineGlobalPricingAnchors(nowMs), src: string[] = [];
    try {
      const [finMod, fxMod, polyMod] = await Promise.all([import('../utils/financeService'), import('../utils/forexDeskService'), import('../utils/polymarketService')]);
      const cFx = finMod.loadCachedForexRates(), cQuotes = finMod.loadCachedMarketQuotes(), cMacro = finMod.loadCachedMacroIndicators();
      const res = await runPool<unknown>([() => finMod.fetchBondYieldComparisonSeries('6M', forceRefresh), () => finMod.fetchAllLiveMarketQuotes(forceRefresh), () => finMod.fetchLiveForexRates(forceRefresh), () => fxMod.fetchFourSourceForexDesk(forceRefresh, cFx.rates), () => finMod.fetchLiveBenchmarkRates(forceRefresh), () => finMod.fetchLiveMacroIndicators(forceRefresh), () => polyMod.fetchPolymarketMacroPulse(false)]);
      const pick = <T,>(i: number): T | null => (res[i].status === 'fulfilled' ? (res[i].value as T) : null);
      const bond = pick<BondYieldComparisonSeries>(0), quotes = pick<LiveMarketQuote[]>(1) ?? cQuotes, fx = pick<LiveForexSnapshot>(2) ?? cFx, desk = pick<UnifiedForexDeskPayload>(3) ?? (await fxMod.loadOfflineForexDeskSnapshot()), bench = pick<LiveBenchmarkRates>(4), macros = pick<MacroIndicator[]>(5) ?? cMacro, poly = pick<PolymarketFeedResult>(6);
      const mVal = (id: string, fb: number) => { const n = fin(macros.find((m) => m.id === id)?.numericValue, NaN); return Number.isFinite(n) ? n : fb; };
      const cn10y = roundTo(bond?.cnLatest && bond.cnLatest > 0 ? bond.cnLatest : mVal('cn10y', base.cn10y), 2), us10y = roundTo(bond?.usLatest && bond.usLatest > 0 ? bond.usLatest : mVal('us10y', base.us10y), 2);
      if (bond?.isLive) src.push('中债/美债10Y');
      const rates = { ...fx.rates, ...(desk?.usdRates || {}) }, usdcny = roundTo(clamp(fin(desk?.deskMeta?.usdcny ?? fx.deskMeta?.usdcny ?? rates.CNY, base.usdcny), 4, 12), 4), usdcnh = roundTo(clamp(fin(desk?.deskMeta?.usdcnh ?? fx.deskMeta?.usdcnh, base.usdcnh), 4, 12), 4), usdjpy = roundTo(clamp(fin(rates.JPY, base.usdjpy), 60, 260), 2), dxy = computeDxyFromRates(rates) ?? base.dxy;
      if (fx.isLive || desk?.isLive) src.push('四路外汇/DXY');
      const gQ = quotes.find((q) => q.id === 'gold'), cQ = quotes.find((q) => q.id === 'copper'), londonGoldUsd = roundTo(gQ && gQ.price > 1000 ? gQ.price : base.londonGoldUsd, 2), lmeCopperUsd = roundTo(cQ && cQ.price > 3000 ? cQ.price : base.lmeCopperUsd, 2);
      if (gQ?.isLive || cQ?.isLive) src.push('伦敦金/LME铜');
      const polEco = (poly?.events?.length ? poly.events : polyMod.BUILTIN_POLYMARKET_SNAPSHOT).filter((e: PolymarketEventItem) => e.category === 'politics' || e.category === 'economy');
      const polymarketTensionScore = polEco.length ? Math.round(clamp(polEco.slice(0, 12).reduce((a, e) => a + clamp((100 - Math.abs(e.yesProb - 50) * 2) * 0.45 + Math.min(45, Math.abs(e.oneDayChangePctPts ?? 0) * 6), 15, 95), 0) / Math.min(12, polEco.length), 20, 92)) : base.polymarketTensionScore;
      if (poly && !poly.isOfflineSnapshot) src.push('Polymarket风向');
      const next: GlobalPricingAnchors = { ...base, cn10y, us10y, cnUsSpreadBps: Math.round((cn10y - us10y) * 100), dxy, usdcnh, usdcny, usdjpy, londonGoldUsd, lmeCopperUsd, lpr1Y: bench?.lpr1Y ?? base.lpr1Y, lpr5Y: bench?.lpr5Y ?? base.lpr5Y, cnCpiYoY: roundTo(mVal('cpi', base.cnCpiYoY), 2), cnPpiYoY: roundTo(mVal('ppi', base.cnPpiYoY), 2), cnPmiMfg: roundTo(mVal('pmi', base.cnPmiMfg), 2), cnTsfYoY: roundTo(mVal('tsf', base.cnTsfYoY), 2), cnRetailYoY: roundTo(mVal('rscg', base.cnRetailYoY), 2), cnUnempPct: roundTo(mVal('unemployment', base.cnUnempPct), 2), polymarketTensionScore, isLive: src.length > 0, liveSources: src.length ? src : ['离线基准快照'], fetchedAtMs: nowMs, updatedLabel: new Date(nowMs).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }) };
      await kvSet(KV_ANCHORS, next); return next;
    } catch { return base; } finally { inflightAnchors = null; }
  })();
  return inflightAnchors;
}

export async function fetchOfficialMacroBatch(forceRefresh = false, clock: GuanLanTimeClock = buildGuanLanTimeClock()): Promise<OfficialEnvelope> {
  const nowMs = Date.now(), cached = await kvGet<OfficialEnvelope>(KV_OFFICIAL);
  if (!forceRefresh && cached?.dataset && nowMs - cached.fetchedAtMs < OFFICIAL_TTL) return cached;
  if (inflightOfficial && !forceRefresh) return inflightOfficial;
  inflightOfficial = (async () => {
    const merged = cached?.dataset ? cloneSafe(cached.dataset) : createBaselineStructuralDataset(clock.currentYear - 1);
    let treasuryRate = cached?.treasuryRate, treasuryDate = cached?.treasuryDate, hits = 0;
    try {
      const { nativeHttpGetJson } = await import('../utils/network');
      await runPool([
        async () => {
          const j = await nativeHttpGetJson<{ data?: Array<{ security_desc?: string; avg_interest_rate_amt?: string; record_date?: string }> }>('https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=16', { timeoutMs: 4500 });
          const row = j?.data?.find((r) => /Treasury Notes|Total Interest-Bearing/i.test(r.security_desc || '')) || j?.data?.[0], val = fin(row?.avg_interest_rate_amt, NaN);
          if (Number.isFinite(val) && val > 0) { treasuryRate = roundTo(val, 2); treasuryDate = row?.record_date || clock.nowIso.slice(0, 10); hits += 1; }
        },
        ...WB_CODES.map((code) => async () => {
          const j = await nativeHttpGetJson<unknown>(`https://api.worldbank.org/v2/country/CHN;USA;XC;JPN/indicator/${code}?format=json&date=${encodeURIComponent(clock.worldBankDateRange)}&per_page=80`, { timeoutMs: 5000 });
          if (!Array.isArray(j) || !Array.isArray(j[1])) return;
          const byEco: Record<GuanLanEconomyCode, WorldBankPoint[]> = { CHN: [], USA: [], XC: [], JPN: [] };
          for (const r of j[1] as Array<{ countryiso3code?: string; country?: { id?: string }; date?: string; value?: unknown }>) {
            const v = fin(r.value, NaN), yr = Number.parseInt(String(r.date || ''), 10);
            if (!Number.isFinite(v) || !Number.isFinite(yr)) continue;
            const iso = (r.countryiso3code || '').toUpperCase(), id2 = (r.country?.id || '').toUpperCase();
            const eco: GuanLanEconomyCode | null = iso === 'CHN' || id2 === 'CN' ? 'CHN' : iso === 'USA' || id2 === 'US' ? 'USA' : iso === 'EMU' || iso === 'XC' || id2 === 'XC' ? 'XC' : iso === 'JPN' || id2 === 'JP' ? 'JPN' : null;
            if (eco) byEco[eco].push({ year: yr, value: roundTo(v, 2) });
          }
          for (const eco of ['CHN', 'USA', 'XC', 'JPN'] as GuanLanEconomyCode[]) {
            if (!byEco[eco].length) continue;
            hits += 1;
            const pts = byEco[eco].sort((a, b) => a.year - b.year).slice(-6), last = pts[pts.length - 1], prev = pts.length >= 2 ? pts[pts.length - 2] : null;
            merged[eco].metrics[code] = { code, nameZh: WB_META[code][0], unit: WB_META[code][1], latestYear: last.year, latestValue: last.value, prevValue: prev?.value ?? null, delta: prev ? roundTo(last.value - prev.value, 2) : null, history6Y: pts, isLive: true };
          }
        }),
      ]);
      const env: OfficialEnvelope = { fetchedAtMs: nowMs, dataset: merged, treasuryRate, treasuryDate, isLive: hits > 0 || Boolean(cached?.isLive) };
      if (hits > 0) await kvSet(KV_OFFICIAL, env);
      return env;
    } catch { return { fetchedAtMs: cached?.fetchedAtMs ?? nowMs, dataset: merged, treasuryRate, treasuryDate, isLive: Boolean(cached?.isLive) }; }
    finally { inflightOfficial = null; }
  })();
  return inflightOfficial;
}

export function computeMacroCouplingAnalysis(structural: GuanLanStructuralDataset, a: GlobalPricingAnchors, clock: GuanLanTimeClock = buildGuanLanTimeClock()): GuanLanCouplingReport {
  const chn = structural.CHN.metrics, usa = structural.USA.metrics, chnCons = chn['NE.CON.PRVT.ZS'].latestValue, chnCapex = chn['NE.GDI.TOTL.ZS'].latestValue, usaCons = usa['NE.CON.PRVT.ZS'].latestValue;
  const chnRnD = chn['GB.XPD.RSDV.GD.ZS'].latestValue, usaRnD = usa['GB.XPD.RSDV.GD.ZS'].latestValue, cnUnemp = fin(a.cnUnempPct, chn['SL.UEM.TOTL.ZS'].latestValue), cnAging = chn['SP.POP.65UP.TO.ZS'].latestValue;
  const realUs = a.us10y - usa['FP.CPI.TOTL.ZG'].latestValue, realCn = a.cn10y - a.cnCpiYoY;
  const scissors: MacroScissorsMetrics = { supplyDemandScissors: roundTo(fin(a.cnIndProdYoY) - fin(a.cnRetailYoY), 2), profitSqueezeScissors: roundTo(fin(a.cnPpiYoY) - fin(a.cnCpiYoY), 2), creditActivationScissors: roundTo(fin(a.cnM1YoY) - fin(a.cnTsfYoY), 2), realRateDiffBps: Math.round((fin(realCn) - fin(realUs)) * 100), copperGoldRatio: roundTo(fin(a.lmeCopperUsd) / Math.max(1, fin(a.londonGoldUsd, 1)), 2) };
  const dimSpec: Array<[string, string, Array<[string, string, number, string, boolean]>]> = [
    ['credit', '① 货币信用', [['cn10y', '10Y国债', a.cn10y, '%', a.isLive], ['m1', 'M1同比', a.cnM1YoY, '%', false], ['tsf', '社融增速', a.cnTsfYoY, '%', a.isLive], ['hh_loan', '住户中长贷', 1.9, '万亿', false]]],
    ['fiscal', '② 财政开工', [['pub_rev', '公共预算收入', 0.6, '%', false], ['sp_bond', '专项债进度', 91.5, '%', false], ['power', '全社会用电', 6.8, '%', false]]],
    ['supply_price', '③ 供需物价', [['ind_prod', '工增同比', a.cnIndProdYoY, '%', false], ['retail', '社零同比', a.cnRetailYoY, '%', a.isLive], ['ppi', 'PPI同比', a.cnPpiYoY, '%', a.isLive], ['cpi', 'CPI同比', a.cnCpiYoY, '%', a.isLive]]],
    ['momentum', '④ 动能民企', [['mfg_fai', '制造投资', 8.8, '%', false], ['priv_fai', '民间投资', -0.2, '%', false], ['re_fai', '地产投资', -9.8, '%', false], ['pmi', '官方/财新PMI', a.cnPmiMfg, '', a.isLive]]],
    ['wealth', '⑤ 财富民生', [['home70', '70城二手房', -6.4, '%', false], ['unemp', '调查失业率', cnUnemp, '%', a.isLive], ['income', '居民收入增速', 5.1, '%', false], ['hightech', '高技术出口占比', 29.4, '%', false], ['struct3', '消费/研发/老龄化', roundTo(chnCons, 1), `%·${chnRnD.toFixed(1)}%·${cnAging.toFixed(1)}%`, chn['NE.CON.PRVT.ZS'].isLive]]],
  ];
  const fiveDimMatrix: ChinaFiveDimGroup[] = dimSpec.map(([id, title, rows]) => ({ id, title, items: rows.map(([key, label, value, unit, live]) => ({ key, label, value, unit, live })) }));
  const fivePulls: FiveStructuralPulls = { consumptionVsManufacturing: Math.round(clamp((chnCons - chnCapex) * 2.8 - (usaCons - chnCons - 22) * 1.4, -100, 100)), rateVsDebtTension: Math.round(clamp(realUs * 26 + (Math.abs(a.cnUsSpreadBps) / 100) * 14 - 18, -100, 100)), innovationVsDemographics: Math.round(clamp(((chnRnD + usaRnD) / 2 - 2.3) * 32 + ((chn['NY.GDP.PCAP.KD.ZG'].latestValue + usa['NY.GDP.PCAP.KD.ZG'].latestValue) / 2) * 8 - ((cnAging + usa['SP.POP.65UP.TO.ZS'].latestValue) / 2 - 14) * 5.2, -100, 100)), currencyVsFxTransmission: Math.round(clamp(-((a.dxy - 100) * 4.2 + (a.usdcnh - 6.8) * 35 + (a.usdcnh - a.usdcny) * 2500 + (a.usdjpy - 145) * 0.8), -100, 100)), virtualVsPhysicalConstraint: Math.round(clamp((a.londonGoldUsd - 2600) / 35 + (a.lmeCopperUsd - 9200) / 118 - realUs * 6, -100, 100)) };
  const econT = Math.round(clamp(46 + (a.cnPmiMfg - 50) * 6.5 + (chn['NY.GDP.PCAP.KD.ZG'].latestValue + usa['NY.GDP.PCAP.KD.ZG'].latestValue) * 2.8 + (a.lmeCopperUsd - 10000) / 380, 15, 92));
  const liqH = Math.round(clamp(58 - (a.us10y - 3.5) * 11 + (3.2 - a.cn10y) * 9 - (a.dxy - 100) * 1.4, 12, 90));
  const polA = Math.round(clamp(a.polymarketTensionScore * 0.55 + Math.max(0, (a.londonGoldUsd - 2800) / 42) + Math.abs(a.cnUsSpreadBps) / 18, 18, 95));
  const regimeLabel = econT >= 55 && liqH >= 50 ? '温润修复·结构分化期' : econT < 48 && polA >= 60 ? '寒潮避险·硬资产定价期' : '低波拉锯·存量精细博弈期';
  const chnS = 36 + Math.max(0, chn['BN.CAB.XOKA.GD.ZS'].latestValue) * 2.5 + chnRnD * 4, chnL = 26 + Math.max(0, 45 - chnCons) * 1.1 + Math.max(0, 5.5 - cnUnemp) * 3, chnF = 24 + Math.max(0, 2.5 - a.cn10y) * 8 + (chnCapex - 35) * 0.7;
  const usaS = 28 + Math.abs(usa['BN.CAB.XOKA.GD.ZS'].latestValue) * 2.8 + usaRnD * 2.5, usaL = 30 + usa['FP.CPI.TOTL.ZG'].latestValue * 4.5 + usa['SL.UEM.TOTL.ZS'].latestValue * 2, usaF = 32 + a.us10y * 4.2 + Math.max(0, a.dxy - 98) * 1.2;
  const chnSum = chnS + chnL + chnF, usaSum = usaS + usaL + usaF, cSec = Math.round((chnS / chnSum) * 100), cLiv = Math.round((chnL / chnSum) * 100), uSec = Math.round((usaS / usaSum) * 100), uFis = Math.round((usaF / usaSum) * 100);
  return {
    clock, fivePulls, fiveDimMatrix, scissors, climate: { economicTemperature: econT, liquidityHumidity: liqH, politicalAnxiety: polA, regimeLabel },
    triangles: {
      CHN: { economy: 'CHN', economyNameZh: '中国结构三角', weights: { supplyChainSecurity: cSec, livelihoodCostOfLiving: cLiv, fiscalDebtAndProductivity: Math.max(10, 100 - cSec - cLiv) }, dominantEdge: '供应链安全与新质制造业纵深', sacrificedEdge: '居民边际消费倾向与广谱通胀弹性', tensionScore: Math.round(clamp(42 + Math.max(0, 42 - chnCons) * 2.1 + Math.abs(a.cnUsSpreadBps) / 14, 25, 92)), postureSummary: `工增-社零剪刀差 ${scissors.supplyDemandScissors > 0 ? '+' : ''}${scissors.supplyDemandScissors}pct，M1-社融 ${scissors.creditActivationScissors}pct；中债10Y ${a.cn10y.toFixed(2)}% 护航制造底座。` },
      USA: { economy: 'USA', economyNameZh: '美国结构三角', weights: { supplyChainSecurity: uSec, livelihoodCostOfLiving: Math.max(10, 100 - uSec - uFis), fiscalDebtAndProductivity: uFis }, dominantEdge: '财政付息约束下的AI算力生产率与美元锚', sacrificedEdge: '中低收入家庭服务业成本与再工业化成本', tensionScore: Math.round(clamp(45 + a.us10y * 5.2 + usa['FP.CPI.TOTL.ZG'].latestValue * 4.5, 28, 95)), postureSummary: `联邦平均债息 ${a.usTreasuryAvgRate.toFixed(2)}%（${a.usTreasuryDate}），美债10Y ${a.us10y.toFixed(2)}% 与 DXY ${a.dxy.toFixed(1)} 检验偿债与通胀粘性。` },
    },
    macroPulses: [
      { id: 'pulse_rates_spread', title: `中美实际利差 ${scissors.realRateDiffBps} bps`, signalValue: `中 ${a.cn10y.toFixed(2)}% / 美 ${a.us10y.toFixed(2)}%`, severity: Math.abs(a.cnUsSpreadBps) > 200 ? 'caution' : 'balanced', macroTransmission: `离岸CNH ${a.usdcnh.toFixed(4)}、美财政平均债息 ${a.usTreasuryAvgRate.toFixed(2)}% 与M1-社融(${scissors.creditActivationScissors}pct)决定流动性外溢边界。`, householdMapping: { employmentBargainingPower: '外向高技术链条议价稳健，传统服务岗位薪资收敛。', depositMortgageSpread: `5Y LPR(${a.lpr5Y.toFixed(2)}%)仍显著高于定存，提前清偿高息按揭占优。`, dailyPurchasingPower: '基础物价平稳，进口与海外学费支出敏感于汇率。' } },
      { id: 'pulse_hard_assets', title: `铜金比 ${scissors.copperGoldRatio} · 供需差 ${scissors.supplyDemandScissors}pct`, signalValue: `金 $${a.londonGoldUsd.toFixed(0)} · 铜 $${a.lmeCopperUsd.toFixed(0)}`, severity: a.londonGoldUsd > 3200 ? 'elevated' : 'balanced', macroTransmission: `PPI-CPI(${scissors.profitSqueezeScissors}pct)衡量中下游利润挤压；金价定价主权信用溢价，铜价锚定AI电网实物开支。`, householdMapping: { employmentBargainingPower: '电力设备、特高压与算力底座人才需求高景气。', depositMortgageSpread: '低息环境下纯现金储蓄隐性购买力折旧，需哑铃配置实物/红利资产。', dailyPurchasingPower: '耐用家电性价比坚挺，上游资源品传导滞后。' } },
      { id: 'pulse_demographics_tech', title: '研发突围与老龄化赛跑', signalValue: `研发 ${chnRnD.toFixed(2)}% · 65岁+ ${cnAging.toFixed(1)}% · 失业 ${cnUnemp.toFixed(1)}%`, severity: cnAging >= 14.5 ? 'elevated' : 'balanced', macroTransmission: `人均GDP增速 ${chn['NY.GDP.PCAP.KD.ZG'].latestValue.toFixed(1)}% 对冲抚养比抬升，高技术出口占比29.4%支撑升级。`, householdMapping: { employmentBargainingPower: '具备AI工作流与复杂系统交付能力者议价显著拉开。', depositMortgageSpread: '家庭资产重心由单一地产转向“生息现金流 + 康养储备”。', dailyPurchasingPower: `国内CPI(${a.cnCpiYoY.toFixed(1)}%)减轻日常菜篮子压力。` } },
    ],
    crowdSlices: [
      { id: 'export_manufacturer', title: '制造出海者', pressureIndex: Math.round(clamp(44 + (a.dxy - 101) * 2.5 + polA * 0.25, 20, 88)), opportunityIndex: Math.round(clamp(58 + (a.usdcnh - 6.7) * 18 + chn['BN.CAB.XOKA.GD.ZS'].latestValue * 4, 25, 90)), coreConflict: `关税与CNH(${a.usdcnh.toFixed(3)})波动并存`, tangibleImpact: '新兴市场工业品订单稳健但账期拉长。', actionCue: '远期锁汇对冲6个月订单毛利，推进海外本地装配。' },
      { id: 'cyclical_bearer', title: '传统周期承压者', pressureIndex: Math.round(clamp(56 + (50.5 - a.cnPmiMfg) * 7 + (2 - a.cnCpiYoY) * 8, 28, 92)), opportunityIndex: Math.round(clamp(100 - (56 + (50.5 - a.cnPmiMfg) * 7) * 0.62, 18, 75)), coreConflict: `PPI-CPI(${scissors.profitSqueezeScissors}pct)挤压中游`, tangibleImpact: '应收账款回款变慢，高固定成本容错率下降。', actionCue: '收缩垫资项目，保留12个月刚性备付现金。' },
      { id: 'silver_saver', title: '银发低息储蓄者', pressureIndex: Math.round(clamp(48 + Math.max(0, 2.5 - a.cn10y) * 22 + a.cnCpiYoY * 5, 22, 86)), opportunityIndex: Math.round(clamp(62 - Math.max(0, 2.2 - a.cn10y) * 12, 25, 80)), coreConflict: `中债10Y(${a.cn10y.toFixed(2)}%)压低固收票息`, tangibleImpact: '本金安全但利息缩水，高息非标陷阱增多。', actionCue: '坚守国债、大行阶梯存款与低波高分红，不盲目下沉信用。' },
      { id: 'ai_youth_seeker', title: 'AI时代青年求职者', pressureIndex: Math.round(clamp(42 + cnUnemp * 5.8 + (100 - econT) * 0.28, 25, 90)), opportunityIndex: Math.round(clamp(46 + chnRnD * 11 + usaRnD * 3, 30, 92)), coreConflict: `调查失业率(${cnUnemp.toFixed(1)}%)与技能重构`, tangibleImpact: '初级流程岗位替代加快，实战复合交付溢价飙升。', actionCue: `锚定${clock.twoQuartersLabel}AI应用窗口，以可验证作品集破局。` },
    ],
    antifragilePlaybook: {
      cashflow: { title: '第一层 · 现金流底线', stance: liqH >= 55 ? '宽货币低收益：重留存与副业容错' : '紧流动性高波：快回款慢扩张', rule: '维持6–12个月家庭刚性备付金（活期/货基/短债），严控无效固定支出。' },
      balanceSheet: { title: '第二层 · 负债表排雷', stance: `中美利差 ${a.cnUsSpreadBps}bps · 5Y LPR ${a.lpr5Y.toFixed(2)}%`, rule: '优先压降高息短债与低效杠杆，维持“现金流红利+实物黄金”哑铃结构。' },
      cognitiveDiscipline: { title: '第三层 · 认知纪律', stance: `焦灼度 ${polA}/100 · 剔除单边情绪噪音`, rule: '重大决策前强制对比“立足此刻—未来两季—十年长河”三尺度剪刀差信号。' },
    },
    hopeAnchors: [
      { id: 'hope_rnd', horizonTag: clock.tenYearsLabel, title: '研发密度越过临界点', metricBacking: `中 ${chnRnD.toFixed(2)}% · 美 ${usaRnD.toFixed(2)}%`, rationale: 'AI算力、特高压电网与生物制造持续重塑全要素生产率。' },
      { id: 'hope_supply', horizonTag: clock.twoQuartersLabel, title: '供应链丰裕锚定民生底盘', metricBacking: `顺差 ${chn['BN.CAB.XOKA.GD.ZS'].latestValue.toFixed(1)}% · CPI ${a.cnCpiYoY.toFixed(1)}%`, rationale: '基础物资供给充裕降低家庭刚性生活成本负担。' },
      { id: 'hope_copper', horizonTag: clock.nowLabel, title: '全球电气化与算力基建底座', metricBacking: `LME铜 $${a.lmeCopperUsd.toFixed(0)}/t`, rationale: '能源转型与工业自动化持续创造高附加值工程师岗位。' },
    ],
  };
}

export function calculateArchiveDriftSummary(arch: GuanLanArchiveRecord, cur: GlobalPricingAnchors, nowMs = Date.now()): GuanLanArchiveDriftSummary {
  const diff = Math.max(0, nowMs - arch.sealedAtMs), cn10yBpsDrift = Math.round((cur.cn10y - arch.anchors.cn10y) * 100), us10yBpsDrift = Math.round((cur.us10y - arch.anchors.us10y) * 100);
  const dxyPctDrift = arch.anchors.dxy > 0 ? roundTo(((cur.dxy - arch.anchors.dxy) / arch.anchors.dxy) * 100, 2) : 0, usdcnhPipsDrift = Math.round((cur.usdcnh - arch.anchors.usdcnh) * 10000);
  const goldPctDrift = arch.anchors.londonGoldUsd > 0 ? roundTo(((cur.londonGoldUsd - arch.anchors.londonGoldUsd) / arch.anchors.londonGoldUsd) * 100, 2) : 0, copperPctDrift = arch.anchors.lmeCopperUsd > 0 ? roundTo(((cur.lmeCopperUsd - arch.anchors.lmeCopperUsd) / arch.anchors.lmeCopperUsd) * 100, 2) : 0;
  const score = Math.round(clamp(Math.abs(cn10yBpsDrift) * 0.25 + Math.abs(us10yBpsDrift) * 0.22 + Math.abs(dxyPctDrift) * 4.5 + Math.abs(usdcnhPipsDrift) * 0.015 + Math.abs(goldPctDrift) * 2.2 + Math.abs(copperPctDrift) * 1.8, 0, 100));
  return { elapsedDays: roundTo(diff / 86400000, 1), elapsedHours: roundTo(diff / 3600000, 1), cn10yBpsDrift, us10yBpsDrift, dxyPctDrift, usdcnhPipsDrift, goldPctDrift, copperPctDrift, compositeDriftScore: score, driftLevel: score >= 45 ? 'divergent' : score >= 18 ? 'moderate' : 'calm' };
}
export async function sealGuanLanArchive(s: GuanLanEngineSnapshot, note = '', ai?: GuanLanAiInsightReport): Promise<GuanLanArchiveRecord[]> {
  const prev = (await kvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES)) || [], ts = Date.now();
  const rec: GuanLanArchiveRecord = { id: `gl_${ts}_${Math.random().toString(36).slice(2, 6)}`, sealedAtMs: ts, sealedAtIso: new Date(ts).toISOString(), clockNowLabel: s.clock.nowLabel, note: note.trim() || `${s.clock.nowLabel} 时空切片`, anchors: cloneSafe(s.anchors), structuralSnapshot: cloneSafe(s.structural), coupling: cloneSafe(s.coupling), ...(ai ? { aiInsight: cloneSafe(ai) } : {}) };
  const next = [rec, ...prev.filter((x) => x?.id !== rec.id)].slice(0, MAX_ARCHIVES); await kvSet(KV_ARCHIVES, next); return next;
}
export async function listGuanLanArchives(cur?: GlobalPricingAnchors): Promise<GuanLanArchiveWithDrift[]> {
  const list = (await kvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES)) || [], ref = cur ?? (await kvGet<GlobalPricingAnchors>(KV_ANCHORS)) ?? buildBaselineGlobalPricingAnchors(), now = Date.now();
  return list.filter((x) => x?.id && x.anchors).slice(0, MAX_ARCHIVES).map((record) => ({ record, drift: calculateArchiveDriftSummary(record, ref, now) }));
}
export const readGuanLanArchiveById = async (id: string, cur?: GlobalPricingAnchors) => (await listGuanLanArchives(cur)).find((x) => x.record.id === id) || null;
export async function deleteGuanLanArchive(id: string): Promise<boolean> { const p = (await kvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES)) || [], f = p.filter((x) => x.id !== id); return f.length < p.length ? kvSet(KV_ARCHIVES, f) : false; }
export const clearAllGuanLanArchives = (): Promise<boolean> => kvDel(KV_ARCHIVES);
export async function exportGuanLanArchiveBackupJson(): Promise<string> {
  const [archives, cachedAnchors, cachedOfficial] = await Promise.all([kvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES), kvGet<GlobalPricingAnchors>(KV_ANCHORS), kvGet<OfficialEnvelope>(KV_OFFICIAL)]);
  return JSON.stringify({ schema: 'guanlan_v9_backup', version: 9, exportedAtIso: new Date().toISOString(), archives: (archives || []).slice(0, MAX_ARCHIVES), cachedAnchors, cachedOfficialAtMs: cachedOfficial?.fetchedAtMs ?? null }, null, 2);
}
export async function importGuanLanArchiveBackupJson(rawText: string): Promise<{ ok: boolean; importedCount: number; error?: string }> {
  try {
    const p = JSON.parse(rawText) as { schema?: string; archives?: GuanLanArchiveRecord[] };
    if (!p || (p.schema !== 'guanlan_v9_backup' && p.schema !== 'guanlan_v4_backup') || !Array.isArray(p.archives)) return { ok: false, importedCount: 0, error: '无效的观澜时空档案备份格式' };
    const existing = (await kvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES)) || [], map = new Map<string, GuanLanArchiveRecord>();
    for (const r of [...p.archives, ...existing]) if (r?.id && typeof r.sealedAtMs === 'number' && r.anchors) map.set(r.id, r);
    const merged = Array.from(map.values()).sort((a, b) => b.sealedAtMs - a.sealedAtMs).slice(0, MAX_ARCHIVES);
    await kvSet(KV_ARCHIVES, merged); return { ok: true, importedCount: merged.length };
  } catch (e) { return { ok: false, importedCount: 0, error: e instanceof Error ? e.message : '解析失败' }; }
}

export const isGuanLanInferenceLocked = (): boolean => aiLock !== null;
export function stripJsonCodeFences(raw: string): string {
  const t = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim(), s = t.indexOf('{'), e = t.lastIndexOf('}');
  return s !== -1 && e > s ? t.slice(s, e + 1) : t;
}
function buildLocalInsight(snap: GuanLanEngineSnapshot, focus?: string): GuanLanAiInsightReport {
  const { clock, anchors: a, coupling } = snap, sc = coupling.scissors, fNote = focus?.trim() ? `（聚焦「${focus.trim().slice(0, 24)}」）` : '';
  const coreVerdict = `${clock.nowLabel} 处于${coupling.climate.regimeLabel}：供强需弱(${sc.supplyDemandScissors > 0 ? '+' : ''}${sc.supplyDemandScissors}pct)与美债高息(${a.us10y.toFixed(2)}%)共振，配置坚持“现金流短债+黄金铜哑铃”${fNote}。`;
  const chinaOutlook = `中国M1-社融剪刀差 ${sc.creditActivationScissors}pct、PPI-CPI ${sc.profitSqueezeScissors}pct；中债10Y(${a.cn10y.toFixed(2)}%)压低无风险利率，外需制造顺差托底但内需温和修复。`;
  const g2WorldOutlook = `G2实际利率差 ${sc.realRateDiffBps}bps、美国财政平均债息 ${a.usTreasuryAvgRate.toFixed(2)}%，DXY(${a.dxy.toFixed(1)})高位检验非美汇率与铜金比(${sc.copperGoldRatio})。`;
  const actionableGuard = `保留6–12个月高流动性现金，提前清偿高息按揭，制造出海单笔订单以远期CNH(${a.usdcnh.toFixed(3)})锁汇。`;
  const triggerRedLine = `触发红线：若CNH持续跌破7.35、中债10Y有效跌破1.50%且PPI连续低于-3%，立即收缩信用久期与垫资敞口。`;
  return { coreVerdict, chinaOutlook, g2WorldOutlook, actionableGuard, triggerRedLine, headline: coreVerdict, horizonSynthesis: { nowStance: `${chinaOutlook} ${g2WorldOutlook}`, twoQuarterOutlook: `${clock.twoQuartersLabel} 跟踪M1-社融剪刀差收敛与美债平均付息压力传导。`, tenYearVector: `${clock.tenYearsLabel} 研发强度(${snap.structural.CHN.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}%)与老龄化(${snap.structural.CHN.metrics['SP.POP.65UP.TO.ZS'].latestValue.toFixed(1)}%)决定复利边界。` }, triangleVerdict: `中国优先「${coupling.triangles.CHN.dominantEdge}」；美国受制「${coupling.triangles.USA.dominantEdge}」。`, livelihoodAdvice: [actionableGuard, coupling.antifragilePlaybook.balanceSheet.rule, coupling.antifragilePlaybook.cognitiveDiscipline.rule], riskWatchlist: [triggerRedLine, `政治焦灼度 ${coupling.climate.politicalAnxiety}/100，防关税与地缘突发性跳空`, `PPI-CPI(${sc.profitSqueezeScissors}pct)警示中下游同质化产能利润挤压`], confidenceScore: a.isLive ? 86 : 74 };
}
export async function runGuanLanGeminiInference(snap: GuanLanEngineSnapshot, opts: { apiKey?: string; proxyEndpoint?: string; userFocusPrompt?: string } = {}): Promise<GuanLanAiInferenceResult> {
  if (aiLock) return aiLock;
  const t0 = Date.now(), fb = buildLocalInsight(snap, opts.userFocusPrompt);
  aiLock = (async (): Promise<GuanLanAiInferenceResult> => {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {}, models = Array.from(new Set([env.VITE_GEMINI_MODEL?.trim(), 'gemini-4-hydrogen', 'gemini-4-neon'].filter((x): x is string => Boolean(x))));
    const key = (opts.apiKey || env.VITE_GEMINI_API_KEY || (globalThis as { __GEMINI_API_KEY__?: string }).__GEMINI_API_KEY__ || '').trim();
    const prompt = `你是“观澜”宏观预判引擎。仅返回JSON，键名必须包含 coreVerdict,chinaOutlook,g2WorldOutlook,actionableGuard,triggerRedLine,confidenceScore：${JSON.stringify({ clock: snap.clock.nowLabel, anchors: snap.anchors, scissors: snap.coupling.scissors, climate: snap.coupling.climate, focus: opts.userFocusPrompt || 'G2周期与中国民生防守' })}`;
    const parseToReport = (raw: string): GuanLanAiInsightReport => {
      const p = JSON.parse(stripJsonCodeFences(raw)) as Record<string, unknown>, str = (k: keyof GuanLanAiInsightReport, d: string) => (typeof p[k] === 'string' && String(p[k]).trim() ? String(p[k]).trim() : d);
      const coreVerdict = str('coreVerdict', fb.coreVerdict), chinaOutlook = str('chinaOutlook', fb.chinaOutlook), g2WorldOutlook = str('g2WorldOutlook', fb.g2WorldOutlook), actionableGuard = str('actionableGuard', fb.actionableGuard), triggerRedLine = str('triggerRedLine', fb.triggerRedLine);
      return { ...fb, coreVerdict, chinaOutlook, g2WorldOutlook, actionableGuard, triggerRedLine, headline: coreVerdict, horizonSynthesis: { nowStance: `${chinaOutlook} ${g2WorldOutlook}`, twoQuarterOutlook: fb.horizonSynthesis.twoQuarterOutlook, tenYearVector: fb.horizonSynthesis.tenYearVector }, livelihoodAdvice: [actionableGuard, ...fb.livelihoodAdvice.slice(1)], riskWatchlist: [triggerRedLine, ...fb.riskWatchlist.slice(1)], confidenceScore: typeof p.confidenceScore === 'number' && Number.isFinite(p.confidenceScore) ? Math.round(clamp(p.confidenceScore, 1, 100)) : fb.confidenceScore };
    };
    if (key || opts.proxyEndpoint) {
      try {
        const { fetchWithTimeout } = await import('../utils/network');
        for (const m of models) {
          const url = opts.proxyEndpoint || `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(key)}`;
          const body = opts.proxyEndpoint ? { prompt, model: m, responseMimeType: 'application/json' } : { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.25 } };
          const r = await fetchWithTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 10000);
          if (!r.ok) continue;
          const j = (await r.json()) as { text?: string; candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }, raw = j.text || j.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (raw.trim()) return { ok: true, mode: opts.proxyEndpoint ? 'proxy_gemini' : 'remote_gemini', modelUsed: m, latencyMs: Date.now() - t0, report: parseToReport(raw), rawText: raw };
        }
      } catch { /* fallback seamlessly */ }
    }
    return { ok: true, mode: 'deterministic_fallback', modelUsed: 'local-scissors-synthesizer', latencyMs: Date.now() - t0, report: fb };
  })().finally(() => { aiLock = null; });
  return aiLock;
}

export function buildGuanLanInitialSnapshot(now: Date = new Date()): GuanLanEngineSnapshot {
  const clock = buildGuanLanTimeClock(now), anchors = buildBaselineGlobalPricingAnchors(clock.timestampMs), structural = createBaselineStructuralDataset(clock.currentYear - 1);
  return { clock, anchors, structural, coupling: computeMacroCouplingAnalysis(structural, anchors, clock), worldBankFetchedAtMs: null, worldBankIsLive: false };
}
export async function refreshGuanLanFullSnapshot(forceRefresh = false): Promise<GuanLanEngineSnapshot> {
  const clock = buildGuanLanTimeClock(new Date());
  const [anchors, official] = await Promise.all([fetchGlobalPricingAnchors(forceRefresh), fetchOfficialMacroBatch(forceRefresh, clock)]);
  const mergedAnchors: GlobalPricingAnchors = official.treasuryRate ? { ...anchors, usTreasuryAvgRate: official.treasuryRate, usTreasuryDate: official.treasuryDate || anchors.usTreasuryDate, isLive: true, liveSources: anchors.liveSources.includes('US Treasury') ? anchors.liveSources : [...anchors.liveSources, 'US Treasury'] } : anchors;
  return { clock, anchors: mergedAnchors, structural: official.dataset, coupling: computeMacroCouplingAnalysis(official.dataset, mergedAnchors, clock), worldBankFetchedAtMs: official.fetchedAtMs, worldBankIsLive: official.isLive };
}
