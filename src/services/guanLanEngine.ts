/**
 * GuanLan Macro-Livelihood Engine (观澜宏观民生耦合引擎)
 *
 * Strictly pure-TypeScript, zero static heavy imports:
 * - Dynamic system-clock temporal engine (0ms instant open, zero hardcoded years)
 * - Authoritative 4-economy (CHN, USA, XC, JPN) 8-indicator World Bank baselines + 6Y sparklines
 * - On-demand dynamic imports reusing financeService, forexDeskService, offlineDb, polymarketService & network
 * - 15-minute throttled global pricing anchors & 24-hour throttled 2x4 concurrent World Bank v2 fetcher
 * - `guanlan_v4_` IndexedDB persistence (up to 50 archives) with lock-safe in-memory fallback + JSON export/import
 * - Macro-to-livelihood coupling (Impossible Triangle, 5 structural pulls -100..+100, climate gauges,
 *   household mapping, 4 crowd slices, 3-layer antifragile defense, long-cycle hope anchors)
 * - Adaptive Gemini inference (12s timeout, mutex anti-double-click lock, gemini-3-flash-preview -> gemini-2.5-flash,
 *   responseMimeType: 'application/json', markdown fence stripping)
 */

import type {
  BondYieldComparisonSeries,
  LiveBenchmarkRates,
  LiveForexSnapshot,
  LiveMarketQuote,
  MacroIndicator,
} from '../utils/financeService';
import type { UnifiedForexDeskPayload } from '../utils/forexDeskService';
import type { PolymarketEventItem, PolymarketFeedResult } from '../utils/polymarketService';

// ============================================================================
// 1. Constants & Core Types
// ============================================================================

export type GuanLanEconomyCode = 'CHN' | 'USA' | 'XC' | 'JPN';

export type WorldBankIndicatorCode =
  | 'NE.CON.PRVT.ZS'   // 居民消费支出 / GDP (%)
  | 'NE.GDI.TOTL.ZS'   // 资本形成总额 / GDP (%)
  | 'BN.CAB.XOKA.GD.ZS'// 经常项目余额 / GDP (%)
  | 'SP.POP.65UP.TO.ZS'// 65岁及以上人口占比 (%)
  | 'SL.UEM.TOTL.ZS'   // 总失业率 (%)
  | 'GB.XPD.RSDV.GD.ZS'// 研发支出 / GDP (%)
  | 'FP.CPI.TOTL.ZG'   // CPI 年度通胀 (%)
  | 'NY.GDP.PCAP.KD.ZG'; // 人均实际 GDP 增速 (%)

export interface GuanLanTimeClock {
  nowIso: string;
  timestampMs: number;
  currentYear: number;
  currentMonth: number;
  currentQuarter: number;
  nowLabel: string;        // 立足此刻(YYYY.MM)
  twoQuartersLabel: string;// 未来两季(...)
  tenYearsLabel: string;   // 十年长河(YYYY—YYYY+10)
  worldBankDateRange: string; // 2018:YYYY
}

export interface WorldBankPoint {
  year: number;
  value: number;
}

export interface WorldBankMetricSeries {
  code: WorldBankIndicatorCode;
  nameZh: string;
  unit: string;
  latestYear: number;
  latestValue: number;
  prevValue: number | null;
  delta: number | null;
  history6Y: WorldBankPoint[];
  isLive: boolean;
}

export type EconomyMetricsMap = Record<WorldBankIndicatorCode, WorldBankMetricSeries>;

export interface GuanLanEconomyProfile {
  code: GuanLanEconomyCode;
  nameZh: string;
  currency: string;
  metrics: EconomyMetricsMap;
}

export type GuanLanStructuralDataset = Record<GuanLanEconomyCode, GuanLanEconomyProfile>;

export interface GlobalPricingAnchors {
  cn10y: number;
  us10y: number;
  cnUsSpreadBps: number;
  dxy: number;
  usdcnh: number;
  usdcny: number;
  usdjpy: number;
  londonGoldUsd: number;
  lmeCopperUsd: number;
  lpr1Y: number;
  lpr5Y: number;
  cnCpiYoY: number | null;
  cnPmiMfg: number | null;
  polymarketTensionScore: number;
  isLive: boolean;
  liveSources: string[];
  fetchedAtMs: number;
  updatedLabel: string;
}

export interface ImpossibleTriangleDiagnostic {
  economy: 'CHN' | 'USA';
  economyNameZh: string;
  weights: {
    supplyChainSecurity: number;      // 供应链安全 (0..100, sum=100)
    livelihoodCostOfLiving: number;   // 民生生活成本 (0..100)
    fiscalDebtAndProductivity: number;// 财政偿债与生产率 (0..100)
  };
  dominantEdge: string;
  sacrificedEdge: string;
  tensionScore: number; // 0..100
  postureSummary: string;
}

export interface FiveStructuralPulls {
  consumptionVsManufacturing: number; // -100..+100 (负=制造/投资主导, 正=内需消费主导)
  rateVsDebtTension: number;          // -100..+100 (负=低息通缩压力, 正=高息偿债挤压)
  innovationVsDemographics: number;   // -100..+100 (负=老龄化拖累占优, 正=研发生产率对冲占优)
  currencyVsFxTransmission: number;   // -100..+100 (负=本币承压/外溢流出, 正=汇率韧性/息差收敛)
  virtualVsPhysicalConstraint: number;// -100..+100 (负=虚拟金融杠杆偏高, 正=黄金/铜硬资源约束占优)
}

export interface MacroClimateGauges {
  economicTemperature: number; // 0..100 经济温度
  liquidityHumidity: number;   // 0..100 流动性湿度
  politicalAnxiety: number;    // 0..100 政治焦灼度
  regimeLabel: string;
}

export interface HouseholdLivelihoodMapping {
  employmentBargainingPower: string; // 就业议价权
  depositMortgageSpread: string;     // 存款与房贷利息差
  dailyPurchasingPower: string;      // 日常购买力
}

export interface GuanLanMacroPulseItem {
  id: string;
  title: string;
  signalValue: string;
  severity: 'elevated' | 'balanced' | 'caution';
  macroTransmission: string;
  householdMapping: HouseholdLivelihoodMapping;
}

export type CrowdArchetypeId =
  | 'export_manufacturer'
  | 'cyclical_bearer'
  | 'silver_saver'
  | 'ai_youth_seeker';

export interface CrowdLivelihoodSlice {
  id: CrowdArchetypeId;
  title: string;
  pressureIndex: number;   // 0..100 越低越从容，越高越承压
  opportunityIndex: number;// 0..100
  coreConflict: string;
  tangibleImpact: string;
  actionCue: string;
}

export interface AntifragilePlaybook {
  cashflow: {
    title: string;
    stance: string;
    rule: string;
  };
  balanceSheet: {
    title: string;
    stance: string;
    rule: string;
  };
  cognitiveDiscipline: {
    title: string;
    stance: string;
    rule: string;
  };
}

export interface LongCycleHopeAnchor {
  id: string;
  horizonTag: string;
  title: string;
  metricBacking: string;
  rationale: string;
}

export interface GuanLanCouplingReport {
  clock: GuanLanTimeClock;
  triangles: {
    CHN: ImpossibleTriangleDiagnostic;
    USA: ImpossibleTriangleDiagnostic;
  };
  fivePulls: FiveStructuralPulls;
  climate: MacroClimateGauges;
  macroPulses: GuanLanMacroPulseItem[];
  crowdSlices: CrowdLivelihoodSlice[];
  antifragilePlaybook: AntifragilePlaybook;
  hopeAnchors: LongCycleHopeAnchor[];
}

export interface GuanLanAiInsightReport {
  headline: string;
  horizonSynthesis: {
    nowStance: string;
    twoQuarterOutlook: string;
    tenYearVector: string;
  };
  triangleVerdict: string;
  livelihoodAdvice: string[];
  riskWatchlist: string[];
  confidenceScore: number;
}

export interface GuanLanAiInferenceResult {
  ok: boolean;
  mode: 'remote_gemini' | 'proxy_gemini' | 'deterministic_fallback';
  modelUsed: string;
  latencyMs: number;
  report: GuanLanAiInsightReport;
  rawText?: string;
  errorReason?: string;
}

export interface GuanLanArchiveRecord {
  id: string;
  sealedAtMs: number;
  sealedAtIso: string;
  clockNowLabel: string;
  note: string;
  anchors: GlobalPricingAnchors;
  structuralSnapshot: GuanLanStructuralDataset;
  coupling: GuanLanCouplingReport;
  aiInsight?: GuanLanAiInsightReport;
}

export interface GuanLanArchiveDriftSummary {
  elapsedDays: number;
  elapsedHours: number;
  cn10yBpsDrift: number;
  us10yBpsDrift: number;
  dxyPctDrift: number;
  usdcnhPipsDrift: number;
  goldPctDrift: number;
  copperPctDrift: number;
  compositeDriftScore: number; // 0..100 实盘偏离度综合指数
  driftLevel: 'calm' | 'moderate' | 'divergent';
}

export interface GuanLanArchiveWithDrift {
  record: GuanLanArchiveRecord;
  drift: GuanLanArchiveDriftSummary;
}

export interface GuanLanBackupPayload {
  schema: 'guanlan_v4_backup';
  version: 4;
  exportedAtIso: string;
  archiveCount: number;
  archives: GuanLanArchiveRecord[];
  cachedAnchors: GlobalPricingAnchors | null;
  cachedWorldBankAtMs: number | null;
}

export interface GuanLanEngineSnapshot {
  clock: GuanLanTimeClock;
  anchors: GlobalPricingAnchors;
  structural: GuanLanStructuralDataset;
  coupling: GuanLanCouplingReport;
  worldBankFetchedAtMs: number | null;
  worldBankIsLive: boolean;
}

// ============================================================================
// 2. Constants, Storage Prefix & In-Memory Lock-Safe Cache
// ============================================================================

const STORAGE_PREFIX = 'guanlan_v4_';
const KV_ANCHORS_KEY = `${STORAGE_PREFIX}anchors_cache_v1`;
const KV_WORLDBANK_KEY = `${STORAGE_PREFIX}worldbank_cache_v1`;
const KV_ARCHIVES_KEY = `${STORAGE_PREFIX}archives_v1`;

const ANCHOR_THROTTLE_MS = 15 * 60 * 1000;      // 15 minutes
const WORLDBANK_THROTTLE_MS = 24 * 60 * 60 * 1000; // 24 hours
const WORLDBANK_TIMEOUT_MS = 5000;               // 5 seconds
const GEMINI_TIMEOUT_MS = 12000;                 // 12 seconds
const MAX_ARCHIVE_COUNT = 50;

const memoryKvFallback = new Map<string, unknown>();

const WB_INDICATOR_META: Record<
  WorldBankIndicatorCode,
  { nameZh: string; unit: string }
> = {
  'NE.CON.PRVT.ZS': { nameZh: '居民消费支出/GDP', unit: '%' },
  'NE.GDI.TOTL.ZS': { nameZh: '资本形成总额/GDP', unit: '%' },
  'BN.CAB.XOKA.GD.ZS': { nameZh: '经常项目余额/GDP', unit: '%' },
  'SP.POP.65UP.TO.ZS': { nameZh: '65岁+老龄化占比', unit: '%' },
  'SL.UEM.TOTL.ZS': { nameZh: '总失业率', unit: '%' },
  'GB.XPD.RSDV.GD.ZS': { nameZh: '研发支出/GDP', unit: '%' },
  'FP.CPI.TOTL.ZG': { nameZh: 'CPI 年度通胀率', unit: '%' },
  'NY.GDP.PCAP.KD.ZG': { nameZh: '人均GDP实际增速', unit: '%' },
};

const WB_ALL_INDICATORS: WorldBankIndicatorCode[] = [
  'NE.CON.PRVT.ZS',
  'NE.GDI.TOTL.ZS',
  'BN.CAB.XOKA.GD.ZS',
  'SP.POP.65UP.TO.ZS',
  'SL.UEM.TOTL.ZS',
  'GB.XPD.RSDV.GD.ZS',
  'FP.CPI.TOTL.ZG',
  'NY.GDP.PCAP.KD.ZG',
];

const WB_BATCH_1: WorldBankIndicatorCode[] = WB_ALL_INDICATORS.slice(0, 4);
const WB_BATCH_2: WorldBankIndicatorCode[] = WB_ALL_INDICATORS.slice(4, 8);

// ============================================================================
// 3. Dynamic System-Clock Builder (Zero Hardcoded Current Year)
// ============================================================================

export function buildGuanLanTimeClock(now: Date = new Date()): GuanLanTimeClock {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const quarter = Math.floor((month - 1) / 3) + 1;

  const q1Year = quarter === 4 ? year + 1 : year;
  const q1Num = quarter === 4 ? 1 : quarter + 1;
  const q2Year = q1Num === 4 ? q1Year + 1 : q1Year;
  const q2Num = q1Num === 4 ? 1 : q1Num + 1;

  const mmStr = String(month).padStart(2, '0');
  return {
    nowIso: now.toISOString(),
    timestampMs: now.getTime(),
    currentYear: year,
    currentMonth: month,
    currentQuarter: quarter,
    nowLabel: `立足此刻(${year}.${mmStr})`,
    twoQuartersLabel: `未来两季(${q1Year}Q${q1Num}—${q2Year}Q${q2Num})`,
    tenYearsLabel: `十年长河(${year}—${year + 10})`,
    worldBankDateRange: `2018:${year}`,
  };
}

// ============================================================================
// 4. Built-In Authoritative 4-Economy Structural & Livelihood Baselines (0ms)
// ============================================================================

type RawBaselineSeriesMap = Record<WorldBankIndicatorCode, Array<[number, number]>>;

const BASELINE_ECONOMY_META: Record<
  GuanLanEconomyCode,
  { nameZh: string; currency: string; data: RawBaselineSeriesMap }
> = {
  CHN: {
    nameZh: '中国',
    currency: 'CNY',
    data: {
      'NE.CON.PRVT.ZS': [
        [2019, 39.1], [2020, 38.1], [2021, 38.5], [2022, 37.7], [2023, 39.1], [2024, 39.6],
      ],
      'NE.GDI.TOTL.ZS': [
        [2019, 43.2], [2020, 42.9], [2021, 43.1], [2022, 43.4], [2023, 42.1], [2024, 41.2],
      ],
      'BN.CAB.XOKA.GD.ZS': [
        [2019, 0.72], [2020, 1.69], [2021, 1.98], [2022, 2.48], [2023, 1.42], [2024, 2.25],
      ],
      'SP.POP.65UP.TO.ZS': [
        [2019, 12.0], [2020, 12.6], [2021, 13.1], [2022, 13.7], [2023, 14.3], [2024, 14.9],
      ],
      'SL.UEM.TOTL.ZS': [
        [2019, 4.56], [2020, 5.0], [2021, 4.55], [2022, 4.98], [2023, 4.67], [2024, 4.6],
      ],
      'GB.XPD.RSDV.GD.ZS': [
        [2019, 2.24], [2020, 2.41], [2021, 2.43], [2022, 2.56], [2023, 2.65], [2024, 2.72],
      ],
      'FP.CPI.TOTL.ZG': [
        [2019, 2.9], [2020, 2.42], [2021, 0.98], [2022, 1.97], [2023, 0.23], [2024, 0.22],
      ],
      'NY.GDP.PCAP.KD.ZG': [
        [2019, 5.58], [2020, 2.0], [2021, 8.35], [2022, 2.96], [2023, 5.36], [2024, 5.1],
      ],
    },
  },
  USA: {
    nameZh: '美国',
    currency: 'USD',
    data: {
      'NE.CON.PRVT.ZS': [
        [2019, 67.3], [2020, 66.8], [2021, 68.2], [2022, 68.1], [2023, 67.9], [2024, 68.1],
      ],
      'NE.GDI.TOTL.ZS': [
        [2019, 21.3], [2020, 21.1], [2021, 21.2], [2022, 22.0], [2023, 21.6], [2024, 21.8],
      ],
      'BN.CAB.XOKA.GD.ZS': [
        [2019, -2.07], [2020, -2.84], [2021, -3.62], [2022, -3.91], [2023, -3.31], [2024, -3.88],
      ],
      'SP.POP.65UP.TO.ZS': [
        [2019, 15.8], [2020, 16.2], [2021, 16.7], [2022, 17.1], [2023, 17.6], [2024, 18.0],
      ],
      'SL.UEM.TOTL.ZS': [
        [2019, 3.67], [2020, 8.05], [2021, 5.35], [2022, 3.65], [2023, 3.63], [2024, 4.02],
      ],
      'GB.XPD.RSDV.GD.ZS': [
        [2019, 3.17], [2020, 3.47], [2021, 3.49], [2022, 3.59], [2023, 3.62], [2024, 3.66],
      ],
      'FP.CPI.TOTL.ZG': [
        [2019, 1.81], [2020, 1.23], [2021, 4.7], [2022, 8.0], [2023, 4.12], [2024, 2.95],
      ],
      'NY.GDP.PCAP.KD.ZG': [
        [2019, 2.0], [2020, -3.15], [2021, 5.63], [2022, 1.56], [2023, 2.38], [2024, 2.25],
      ],
    },
  },
  XC: {
    nameZh: '欧元区',
    currency: 'EUR',
    data: {
      'NE.CON.PRVT.ZS': [
        [2019, 53.5], [2020, 52.1], [2021, 51.6], [2022, 52.4], [2023, 52.7], [2024, 52.5],
      ],
      'NE.GDI.TOTL.ZS': [
        [2019, 22.3], [2020, 21.8], [2021, 22.4], [2022, 23.1], [2023, 22.2], [2024, 21.5],
      ],
      'BN.CAB.XOKA.GD.ZS': [
        [2019, 2.35], [2020, 1.82], [2021, 2.75], [2022, -0.35], [2023, 1.92], [2024, 2.65],
      ],
      'SP.POP.65UP.TO.ZS': [
        [2019, 20.8], [2020, 21.1], [2021, 21.3], [2022, 21.6], [2023, 21.9], [2024, 22.2],
      ],
      'SL.UEM.TOTL.ZS': [
        [2019, 7.62], [2020, 7.98], [2021, 7.77], [2022, 6.76], [2023, 6.55], [2024, 6.42],
      ],
      'GB.XPD.RSDV.GD.ZS': [
        [2019, 2.23], [2020, 2.34], [2021, 2.29], [2022, 2.24], [2023, 2.26], [2024, 2.28],
      ],
      'FP.CPI.TOTL.ZG': [
        [2019, 1.2], [2020, 0.25], [2021, 2.58], [2022, 8.38], [2023, 5.42], [2024, 2.38],
      ],
      'NY.GDP.PCAP.KD.ZG': [
        [2019, 1.35], [2020, -6.34], [2021, 5.88], [2022, 3.09], [2023, 0.14], [2024, 0.68],
      ],
    },
  },
  JPN: {
    nameZh: '日本',
    currency: 'JPY',
    data: {
      'NE.CON.PRVT.ZS': [
        [2019, 54.4], [2020, 53.7], [2021, 53.4], [2022, 54.8], [2023, 54.1], [2024, 53.9],
      ],
      'NE.GDI.TOTL.ZS': [
        [2019, 25.8], [2020, 25.4], [2021, 25.7], [2022, 26.5], [2023, 26.2], [2024, 26.0],
      ],
      'BN.CAB.XOKA.GD.ZS': [
        [2019, 3.44], [2020, 2.96], [2021, 3.92], [2022, 2.02], [2023, 3.63], [2024, 4.45],
      ],
      'SP.POP.65UP.TO.ZS': [
        [2019, 29.1], [2020, 29.4], [2021, 29.6], [2022, 29.8], [2023, 30.0], [2024, 30.2],
      ],
      'SL.UEM.TOTL.ZS': [
        [2019, 2.35], [2020, 2.8], [2021, 2.83], [2022, 2.6], [2023, 2.57], [2024, 2.52],
      ],
      'GB.XPD.RSDV.GD.ZS': [
        [2019, 3.22], [2020, 3.27], [2021, 3.28], [2022, 3.41], [2023, 3.44], [2024, 3.46],
      ],
      'FP.CPI.TOTL.ZG': [
        [2019, 0.47], [2020, -0.02], [2021, -0.23], [2022, 2.5], [2023, 3.27], [2024, 2.74],
      ],
      'NY.GDP.PCAP.KD.ZG': [
        [2019, -0.24], [2020, -3.86], [2021, 3.04], [2022, 1.44], [2023, 2.21], [2024, 0.65],
      ],
    },
  },
};

export function createBaselineStructuralDataset(): GuanLanStructuralDataset {
  const result = {} as GuanLanStructuralDataset;
  const economies: GuanLanEconomyCode[] = ['CHN', 'USA', 'XC', 'JPN'];
  for (const eco of economies) {
    const meta = BASELINE_ECONOMY_META[eco];
    const metrics = {} as EconomyMetricsMap;
    for (const code of WB_ALL_INDICATORS) {
      const tuples = meta.data[code];
      const history6Y: WorldBankPoint[] = tuples.slice(-6).map(([year, value]) => ({
        year,
        value: Number(value.toFixed(2)),
      }));
      const latest = history6Y[history6Y.length - 1];
      const prev = history6Y.length >= 2 ? history6Y[history6Y.length - 2] : null;
      metrics[code] = {
        code,
        nameZh: WB_INDICATOR_META[code].nameZh,
        unit: WB_INDICATOR_META[code].unit,
        latestYear: latest.year,
        latestValue: latest.value,
        prevValue: prev ? prev.value : null,
        delta: prev ? Number((latest.value - prev.value).toFixed(2)) : null,
        history6Y,
        isLive: false,
      };
    }
    result[eco] = {
      code: eco,
      nameZh: meta.nameZh,
      currency: meta.currency,
      metrics,
    };
  }
  return result;
}

export function buildBaselineGlobalPricingAnchors(nowMs: number = Date.now()): GlobalPricingAnchors {
  const cn10y = 1.79;
  const us10y = 4.12;
  return {
    cn10y,
    us10y,
    cnUsSpreadBps: Math.round((cn10y - us10y) * 100),
    dxy: 102.45,
    usdcnh: 6.702,
    usdcny: 6.697,
    usdjpy: 156.4,
    londonGoldUsd: 3786.62,
    lmeCopperUsd: 12404.47,
    lpr1Y: 3.0,
    lpr5Y: 3.5,
    cnCpiYoY: 0.4,
    cnPmiMfg: 50.1,
    polymarketTensionScore: 54,
    isLive: false,
    liveSources: ['Built-in Baseline'],
    fetchedAtMs: nowMs,
    updatedLabel: new Date(nowMs).toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

// ============================================================================
// 5. Persistence Helpers (offlineDb.ts `guanlan_v4_` + In-Memory Fallback)
// ============================================================================

async function guanlanKvGet<T>(key: string): Promise<T | null> {
  try {
    const { kvCacheGet } = await import('../utils/offlineDb');
    const idbVal = await kvCacheGet<T>(key);
    if (idbVal !== null && idbVal !== undefined) {
      memoryKvFallback.set(key, idbVal);
      return idbVal;
    }
  } catch {
    // IndexedDB locked or unavailable — fall through to memory / localStorage
  }

  if (memoryKvFallback.has(key)) {
    return memoryKvFallback.get(key) as T;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as T;
        memoryKvFallback.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // Ignore localStorage failures
  }
  return null;
}

async function guanlanKvSet<T>(key: string, value: T): Promise<boolean> {
  memoryKvFallback.set(key, value);
  let persisted = false;

  try {
    const { kvCacheSet } = await import('../utils/offlineDb');
    persisted = await kvCacheSet<T>(key, value);
  } catch {
    persisted = false;
  }

  if (!persisted) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(value));
        persisted = true;
      }
    } catch {
      // Memory fallback remains populated
    }
  }

  return persisted;
}

async function guanlanKvDelete(key: string): Promise<boolean> {
  memoryKvFallback.delete(key);
  let deleted = false;
  try {
    const { kvCacheDelete } = await import('../utils/offlineDb');
    deleted = await kvCacheDelete(key);
  } catch {
    deleted = false;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
  return deleted;
}

// ============================================================================
// 6. Dynamic Service Reuse: Global Pricing Anchors (15-Min Throttle)
// ============================================================================

function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function roundTo(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Official ICE US Dollar Index geometric weighted basket:
 * DXY = 50.14348112 * EURUSD^-0.576 * USDJPY^0.136 * GBPUSD^-0.119 * USDCAD^0.091 * USDSEK^0.042 * USDCHF^0.036
 */
function computeIceDxyFromRates(rates: Record<string, number> | undefined): number | null {
  if (!rates) return null;
  const eurPerUsd = Number(rates.EUR);
  const usdJpy = Number(rates.JPY);
  const gbpPerUsd = Number(rates.GBP);
  const usdCad = Number(rates.CAD);
  const usdSek = Number(rates.SEK) || 10.65;
  const usdChf = Number(rates.CHF);

  if (
    !(eurPerUsd > 0.4 && eurPerUsd < 2.0) ||
    !(usdJpy > 60 && usdJpy < 260) ||
    !(gbpPerUsd > 0.4 && gbpPerUsd < 2.0) ||
    !(usdCad > 0.7 && usdCad < 2.5) ||
    !(usdChf > 0.5 && usdChf < 1.8)
  ) {
    return null;
  }

  const eurusd = 1 / eurPerUsd;
  const gbpusd = 1 / gbpPerUsd;
  const dxy =
    50.14348112 *
    eurusd ** -0.576 *
    usdJpy ** 0.136 *
    gbpusd ** -0.119 *
    usdCad ** 0.091 *
    usdSek ** 0.042 *
    usdChf ** 0.036;

  return Number.isFinite(dxy) && dxy > 60 && dxy < 160 ? roundTo(dxy, 2) : null;
}

async function fetchDirectYahooDxy(): Promise<number | null> {
  try {
    const { isNativeCapacitor, nativeHttpGetJson } = await import('../utils/network');
    const urls = isNativeCapacitor()
      ? ['https://query1.finance.yahoo.com/v8/finance/chart/DX-Y.NYB?interval=5m&range=1d']
      : [
          '/api/yahoo/chart/DX-Y.NYB',
          'https://query1.finance.yahoo.com/v8/finance/chart/DX-Y.NYB?interval=5m&range=1d',
        ];
    for (const url of urls) {
      const json = await nativeHttpGetJson<{
        chart?: { result?: Array<{ meta?: { regularMarketPrice?: unknown } }> };
      }>(url, { timeoutMs: 4200 });
      const raw = Number(json?.chart?.result?.[0]?.meta?.regularMarketPrice);
      if (Number.isFinite(raw) && raw > 70 && raw < 150) {
        return roundTo(raw, 2);
      }
    }
  } catch {
    // Graceful fallback to ICE basket
  }
  return null;
}

function parseSinaProxyMetalText(rawText: string): {
  usdcnh?: number;
  gold?: number;
  copper?: number;
} {
  const out: { usdcnh?: number; gold?: number; copper?: number } = {};
  if (!rawText) return out;
  const lineRe = /var\s+hq_str_([a-zA-Z0-9_]+)\s*=\s*"([^"]*)"/gi;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(rawText)) !== null) {
    const sym = m[1];
    const parts = m[2].split(',');
    if (sym === 'fx_susdcnh') {
      const val = [parts[8], parts[1], parts[3]].map(Number).find((n) => Number.isFinite(n) && n > 4 && n < 12);
      if (val) out.usdcnh = val;
    } else if (sym === 'hf_GC') {
      const val = Number(parts[0]);
      if (Number.isFinite(val) && val > 1000 && val < 10000) out.gold = val;
    } else if (sym === 'hf_CAD') {
      const val = Number(parts[0]);
      if (Number.isFinite(val) && val > 3000 && val < 30000) out.copper = val;
    }
  }
  return out;
}

function computePolymarketTensionScore(events: PolymarketEventItem[]): number {
  const relevant = events.filter(
    (e) => e.category === 'politics' || e.category === 'economy'
  );
  if (relevant.length === 0) return 54;
  let sumHeat = 0;
  for (const ev of relevant.slice(0, 14)) {
    const deltaAbs = Math.abs(ev.oneDayChangePctPts ?? 0);
    const uncertainty = 100 - Math.abs(ev.yesProb - 50) * 2; // highest near 50/50
    sumHeat += clampNum(uncertainty * 0.45 + Math.min(45, deltaAbs * 6), 15, 95);
  }
  return Math.round(clampNum(sumHeat / Math.min(14, relevant.length), 20, 92));
}

let inFlightAnchorsPromise: Promise<GlobalPricingAnchors> | null = null;

export async function fetchGlobalPricingAnchors(
  forceRefresh: boolean = false
): Promise<GlobalPricingAnchors> {
  const nowMs = Date.now();
  const cached = await guanlanKvGet<GlobalPricingAnchors>(KV_ANCHORS_KEY);
  if (!forceRefresh && cached && nowMs - cached.fetchedAtMs < ANCHOR_THROTTLE_MS) {
    return cached;
  }

  if (inFlightAnchorsPromise && !forceRefresh) {
    return inFlightAnchorsPromise;
  }

  inFlightAnchorsPromise = (async () => {
    const base = cached ?? buildBaselineGlobalPricingAnchors(nowMs);
    const liveSources: string[] = [];

    try {
      const [financeMod, forexDeskMod, polyMod, netMod] = await Promise.all([
        import('../utils/financeService'),
        import('../utils/forexDeskService'),
        import('../utils/polymarketService'),
        import('../utils/network'),
      ]);

      const cachedForex = financeMod.loadCachedForexRates();
      const cachedQuotes = financeMod.loadCachedMarketQuotes();
      const cachedMacro = financeMod.loadCachedMacroIndicators();

      const [
        bondSeriesRes,
        quotesRes,
        forexRes,
        deskRes,
        ratesRes,
        macroRes,
        polyRes,
        dxyYahooRes,
        metalProxyRes,
      ] = await Promise.allSettled([
        financeMod.fetchBondYieldComparisonSeries('6M', forceRefresh),
        financeMod.fetchAllLiveMarketQuotes(forceRefresh),
        financeMod.fetchLiveForexRates(forceRefresh),
        forexDeskMod.fetchFourSourceForexDesk(forceRefresh, cachedForex.rates),
        financeMod.fetchLiveBenchmarkRates(forceRefresh),
        financeMod.fetchLiveMacroIndicators(forceRefresh),
        polyMod.fetchPolymarketMacroPulse(false),
        fetchDirectYahooDxy(),
        !netMod.isNativeCapacitor()
          ? netMod
              .fetchWithTimeout('/api/metal/live', { cache: 'no-store' }, 5500)
              .then((r) => (r.ok ? (r.json() as Promise<{ sinaText?: string }>) : null))
          : Promise.resolve(null),
      ]);

      const bondSeries: BondYieldComparisonSeries | null =
        bondSeriesRes.status === 'fulfilled' ? bondSeriesRes.value : null;
      const quotes: LiveMarketQuote[] =
        quotesRes.status === 'fulfilled' ? quotesRes.value : cachedQuotes;
      const forexSnap: LiveForexSnapshot =
        forexRes.status === 'fulfilled' ? forexRes.value : cachedForex;
      const deskSnap: UnifiedForexDeskPayload | null =
        deskRes.status === 'fulfilled' ? deskRes.value : await forexDeskMod.loadOfflineForexDeskSnapshot();
      const benchRates: LiveBenchmarkRates | null =
        ratesRes.status === 'fulfilled' ? ratesRes.value : null;
      const macroList: MacroIndicator[] =
        macroRes.status === 'fulfilled' ? macroRes.value : cachedMacro;
      const polyFeed: PolymarketFeedResult | null =
        polyRes.status === 'fulfilled' ? polyRes.value : null;
      const dxyYahoo = dxyYahooRes.status === 'fulfilled' ? dxyYahooRes.value : null;
      const metalProxySina =
        metalProxyRes.status === 'fulfilled' && metalProxyRes.value?.sinaText
          ? parseSinaProxyMetalText(metalProxyRes.value.sinaText)
          : {};

      const cn10yInd = macroList.find((m) => m.id === 'cn10y');
      const us10yInd = macroList.find((m) => m.id === 'us10y');
      const cpiInd = macroList.find((m) => m.id === 'cpi');
      const pmiInd = macroList.find((m) => m.id === 'pmi');

      const cn10yVal =
        bondSeries && bondSeries.cnLatest > 0
          ? bondSeries.cnLatest
          : cn10yInd && Number(cn10yInd.numericValue) > 0
          ? Number(cn10yInd.numericValue)
          : base.cn10y;

      const us10yVal =
        bondSeries && bondSeries.usLatest > 0
          ? bondSeries.usLatest
          : us10yInd && Number(us10yInd.numericValue) > 0
          ? Number(us10yInd.numericValue)
          : base.us10y;

      if (bondSeries?.isLive || cn10yInd?.isLive) liveSources.push('中债/美债10Y');

      const mergedRates = {
        ...forexSnap.rates,
        ...(deskSnap?.usdRates || {}),
      };

      const candidateCny =
        deskSnap?.deskMeta?.usdcny ??
        forexSnap.deskMeta?.usdcny ??
        mergedRates.CNY ??
        base.usdcny;
      const candidateCnh =
        metalProxySina.usdcnh ??
        deskSnap?.deskMeta?.usdcnh ??
        forexSnap.deskMeta?.usdcnh ??
        base.usdcnh;

      const usdcnyVal =
        Number.isFinite(candidateCny) && candidateCny > 4 && candidateCny < 12
          ? roundTo(candidateCny, 4)
          : base.usdcny;
      const usdcnhVal =
        forexDeskMod.isValidBilateralUsdCnyPair(usdcnyVal, candidateCnh) ||
        (Number.isFinite(candidateCnh) && candidateCnh > 4 && candidateCnh < 12)
          ? roundTo(candidateCnh, 4)
          : base.usdcnh;

      const usdjpyRaw = Number(mergedRates.JPY);
      const usdjpyVal =
        Number.isFinite(usdjpyRaw) && usdjpyRaw > 60 && usdjpyRaw < 260
          ? roundTo(usdjpyRaw, 2)
          : base.usdjpy;

      const dxyVal = dxyYahoo ?? computeIceDxyFromRates(mergedRates) ?? base.dxy;

      if (forexSnap.isLive || deskSnap?.isLive || dxyYahoo !== null) {
        liveSources.push('四路外汇/DXY');
      }

      const goldQuote = quotes.find((q) => q.id === 'gold');
      const copperQuote = quotes.find((q) => q.id === 'copper');

      const londonGoldUsd =
        metalProxySina.gold ??
        (goldQuote && goldQuote.price > 1000 ? roundTo(goldQuote.price, 2) : base.londonGoldUsd);
      const lmeCopperUsd =
        metalProxySina.copper ??
        (copperQuote && copperQuote.price > 3000 ? roundTo(copperQuote.price, 2) : base.lmeCopperUsd);

      if (goldQuote?.isLive || copperQuote?.isLive || Boolean(metalProxySina.gold)) {
        liveSources.push('伦敦金/LME铜');
      }

      const polyEvents =
        polyFeed && polyFeed.events.length > 0
          ? polyFeed.events
          : polyMod.BUILTIN_POLYMARKET_SNAPSHOT;
      const polymarketTensionScore = computePolymarketTensionScore(polyEvents);
      if (polyFeed && !polyFeed.isOfflineSnapshot) {
        liveSources.push('宏观风向雷达');
      }

      const parsedCpi = cpiInd ? Number(cpiInd.numericValue) : base.cnCpiYoY;
      const parsedPmi = pmiInd ? Number(pmiInd.numericValue) : base.cnPmiMfg;

      const result: GlobalPricingAnchors = {
        cn10y: roundTo(cn10yVal, 2),
        us10y: roundTo(us10yVal, 2),
        cnUsSpreadBps: Math.round((cn10yVal - us10yVal) * 100),
        dxy: roundTo(dxyVal, 2),
        usdcnh: usdcnhVal,
        usdcny: usdcnyVal,
        usdjpy: usdjpyVal,
        londonGoldUsd,
        lmeCopperUsd,
        lpr1Y: benchRates?.lpr1Y ?? base.lpr1Y,
        lpr5Y: benchRates?.lpr5Y ?? base.lpr5Y,
        cnCpiYoY: parsedCpi !== null && Number.isFinite(parsedCpi) ? roundTo(parsedCpi, 2) : base.cnCpiYoY,
        cnPmiMfg: parsedPmi !== null && Number.isFinite(parsedPmi) ? roundTo(parsedPmi, 2) : base.cnPmiMfg,
        polymarketTensionScore,
        isLive: liveSources.length > 0,
        liveSources: liveSources.length > 0 ? liveSources : ['Offline Cache'],
        fetchedAtMs: nowMs,
        updatedLabel: new Date(nowMs).toLocaleTimeString([], {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      };

      await guanlanKvSet(KV_ANCHORS_KEY, result);
      return result;
    } catch {
      return base;
    } finally {
      inFlightAnchorsPromise = null;
    }
  })();

  return inFlightAnchorsPromise;
}

// ============================================================================
// 7. World Bank Official Batch API v2 (2x4 Concurrent, 24h Cache, 5s Timeout)
// ============================================================================

interface CachedWorldBankEnvelope {
  fetchedAtMs: number;
  dataset: GuanLanStructuralDataset;
}

interface RawWorldBankRow {
  countryiso3code?: string;
  country?: { id?: string; value?: string };
  date?: string;
  value?: number | null;
}

function mapWorldBankCountryCode(row: RawWorldBankRow): GuanLanEconomyCode | null {
  const iso3 = (row.countryiso3code || '').trim().toUpperCase();
  const id2 = (row.country?.id || '').trim().toUpperCase();
  if (iso3 === 'CHN' || id2 === 'CN') return 'CHN';
  if (iso3 === 'USA' || id2 === 'US') return 'USA';
  if (iso3 === 'EMU' || iso3 === 'XC' || id2 === 'XC') return 'XC';
  if (iso3 === 'JPN' || id2 === 'JP') return 'JPN';
  return null;
}

async function fetchSingleWorldBankIndicatorBatch(
  indicatorCode: WorldBankIndicatorCode,
  dateRange: string
): Promise<Record<GuanLanEconomyCode, WorldBankPoint[]>> {
  const empty: Record<GuanLanEconomyCode, WorldBankPoint[]> = {
    CHN: [],
    USA: [],
    XC: [],
    JPN: [],
  };

  const url = `https://api.worldbank.org/v2/country/CHN;USA;XC;JPN/indicator/${indicatorCode}?format=json&date=${encodeURIComponent(dateRange)}&per_page=80`;
  const { nativeHttpGetJson } = await import('../utils/network');
  const payload = await nativeHttpGetJson<unknown>(url, {
    timeoutMs: WORLDBANK_TIMEOUT_MS,
    headers: { Accept: 'application/json' },
  });

  if (!Array.isArray(payload) || payload.length < 2 || !Array.isArray(payload[1])) {
    return empty;
  }

  const rows = payload[1] as RawWorldBankRow[];
  for (const row of rows) {
    if (row.value === null || row.value === undefined) continue;
    const numericVal = Number(row.value);
    const yr = Number.parseInt(String(row.date || ''), 10);
    if (!Number.isFinite(numericVal) || !Number.isFinite(yr)) continue;

    const eco = mapWorldBankCountryCode(row);
    if (!eco) continue;

    empty[eco].push({
      year: yr,
      value: roundTo(numericVal, 2),
    });
  }

  for (const eco of ['CHN', 'USA', 'XC', 'JPN'] as GuanLanEconomyCode[]) {
    empty[eco].sort((a, b) => a.year - b.year);
  }

  return empty;
}

let inFlightWorldBankPromise: Promise<{
  dataset: GuanLanStructuralDataset;
  fetchedAtMs: number;
  isLive: boolean;
}> | null = null;

export async function fetchWorldBankStructuralBatch(
  forceRefresh: boolean = false,
  clock: GuanLanTimeClock = buildGuanLanTimeClock()
): Promise<{
  dataset: GuanLanStructuralDataset;
  fetchedAtMs: number;
  isLive: boolean;
}> {
  const nowMs = Date.now();
  const cached = await guanlanKvGet<CachedWorldBankEnvelope>(KV_WORLDBANK_KEY);
  if (
    !forceRefresh &&
    cached &&
    cached.dataset &&
    nowMs - cached.fetchedAtMs < WORLDBANK_THROTTLE_MS
  ) {
    return {
      dataset: cached.dataset,
      fetchedAtMs: cached.fetchedAtMs,
      isLive: true,
    };
  }

  if (inFlightWorldBankPromise && !forceRefresh) {
    return inFlightWorldBankPromise;
  }

  inFlightWorldBankPromise = (async () => {
    const merged: GuanLanStructuralDataset = cached?.dataset
      ? structuredCloneSafe(cached.dataset)
      : createBaselineStructuralDataset();

    let liveHitCount = 0;

    const applyBatchResults = (
      batchCodes: WorldBankIndicatorCode[],
      settled: PromiseSettledResult<Record<GuanLanEconomyCode, WorldBankPoint[]>>[]
    ) => {
      for (let i = 0; i < batchCodes.length; i += 1) {
        const indCode = batchCodes[i];
        const res = settled[i];
        if (res.status !== 'fulfilled') continue;

        const perCountry = res.value;
        for (const eco of ['CHN', 'USA', 'XC', 'JPN'] as GuanLanEconomyCode[]) {
          const validPts = perCountry[eco];
          if (!validPts || validPts.length === 0) continue;

          liveHitCount += 1;
          const recent6 = validPts.slice(-6);
          const latest = recent6[recent6.length - 1];
          const prev = recent6.length >= 2 ? recent6[recent6.length - 2] : null;

          merged[eco].metrics[indCode] = {
            code: indCode,
            nameZh: WB_INDICATOR_META[indCode].nameZh,
            unit: WB_INDICATOR_META[indCode].unit,
            latestYear: latest.year,
            latestValue: latest.value,
            prevValue: prev ? prev.value : null,
            delta: prev ? roundTo(latest.value - prev.value, 2) : null,
            history6Y: recent6,
            isLive: true,
          };
        }
      }
    };

    try {
      // Batch 1 (4 concurrent requests) -> Batch 2 (4 concurrent requests)
      const batch1Results = await Promise.allSettled(
        WB_BATCH_1.map((code) => fetchSingleWorldBankIndicatorBatch(code, clock.worldBankDateRange))
      );
      applyBatchResults(WB_BATCH_1, batch1Results);

      const batch2Results = await Promise.allSettled(
        WB_BATCH_2.map((code) => fetchSingleWorldBankIndicatorBatch(code, clock.worldBankDateRange))
      );
      applyBatchResults(WB_BATCH_2, batch2Results);

      if (liveHitCount > 0) {
        const envelope: CachedWorldBankEnvelope = {
          fetchedAtMs: nowMs,
          dataset: merged,
        };
        await guanlanKvSet(KV_WORLDBANK_KEY, envelope);
        return { dataset: merged, fetchedAtMs: nowMs, isLive: true };
      }

      return {
        dataset: merged,
        fetchedAtMs: cached?.fetchedAtMs ?? nowMs,
        isLive: Boolean(cached),
      };
    } catch {
      return {
        dataset: merged,
        fetchedAtMs: cached?.fetchedAtMs ?? nowMs,
        isLive: false,
      };
    } finally {
      inFlightWorldBankPromise = null;
    }
  })();

  return inFlightWorldBankPromise;
}

function structuredCloneSafe<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

// ============================================================================
// 8. Macro-Livelihood Organic Coupling Engine
// ============================================================================

export function computeMacroCouplingAnalysis(
  structural: GuanLanStructuralDataset,
  anchors: GlobalPricingAnchors,
  clock: GuanLanTimeClock = buildGuanLanTimeClock()
): GuanLanCouplingReport {
  const chn = structural.CHN.metrics;
  const usa = structural.USA.metrics;

  // --- A. Five Structural Pulls (-100..+100) ---
  // 1) Consumption vs Manufacturing Pull Gap
  const chnCons = chn['NE.CON.PRVT.ZS'].latestValue;
  const chnCapex = chn['NE.GDI.TOTL.ZS'].latestValue;
  const usaCons = usa['NE.CON.PRVT.ZS'].latestValue;
  const consDiffGap = usaCons - chnCons; // ~28.5 pts
  const consumptionVsManufacturing = Math.round(
    clampNum((chnCons - chnCapex) * 2.8 - (consDiffGap - 22) * 1.4, -100, 100)
  );

  // 2) Rate vs Debt Tension
  const spreadAbsPct = Math.abs(anchors.cnUsSpreadBps) / 100;
  const realUsRate = anchors.us10y - usa['FP.CPI.TOTL.ZG'].latestValue;
  const rateVsDebtTension = Math.round(
    clampNum(realUsRate * 26 + spreadAbsPct * 14 - 18, -100, 100)
  );

  // 3) Innovation vs Demographics Hedge Force
  const chnRnD = chn['GB.XPD.RSDV.GD.ZS'].latestValue;
  const usaRnD = usa['GB.XPD.RSDV.GD.ZS'].latestValue;
  const avgRnD = (chnRnD + usaRnD) / 2;
  const avgAging = (chn['SP.POP.65UP.TO.ZS'].latestValue + usa['SP.POP.65UP.TO.ZS'].latestValue) / 2;
  const avgPcapGrowth = (chn['NY.GDP.PCAP.KD.ZG'].latestValue + usa['NY.GDP.PCAP.KD.ZG'].latestValue) / 2;
  const innovationVsDemographics = Math.round(
    clampNum((avgRnD - 2.3) * 32 + avgPcapGrowth * 8 - (avgAging - 14) * 5.2, -100, 100)
  );

  // 4) Currency vs FX Transmission Pressure
  const cnhSpreadPips = Math.round((anchors.usdcnh - anchors.usdcny) * 10000);
  const fxStressRaw =
    (anchors.dxy - 100) * 4.2 +
    (anchors.usdcnh - 6.8) * 35 +
    cnhSpreadPips * 0.25 +
    (anchors.usdjpy - 145) * 0.8;
  const currencyVsFxTransmission = Math.round(clampNum(-fxStressRaw, -100, 100));

  // 5) Virtual vs Physical Hard Constraint (Gold + Copper pricing vs sovereign yield)
  const goldSignal = (anchors.londonGoldUsd - 2600) / 25;
  const copperSignal = (anchors.lmeCopperUsd - 9200) / 80;
  const virtualVsPhysicalConstraint = Math.round(
    clampNum(goldSignal * 0.72 + copperSignal * 0.68 - realUsRate * 6, -100, 100)
  );

  const fivePulls: FiveStructuralPulls = {
    consumptionVsManufacturing,
    rateVsDebtTension,
    innovationVsDemographics,
    currencyVsFxTransmission,
    virtualVsPhysicalConstraint,
  };

  // --- B. Era Impossible Triangle (CHN & USA) ---
  const buildChnTriangle = (): ImpossibleTriangleDiagnostic => {
    const rawSupply = 36 + Math.max(0, chn['BN.CAB.XOKA.GD.ZS'].latestValue) * 2.5 + chnRnD * 4;
    const rawLivelihood = 26 + Math.max(0, 45 - chnCons) * 1.1 + Math.max(0, 5.5 - chn['SL.UEM.TOTL.ZS'].latestValue) * 3;
    const rawFiscal = 24 + Math.max(0, 2.5 - anchors.cn10y) * 8 + (chnCapex - 35) * 0.7;
    const sum = rawSupply + rawLivelihood + rawFiscal;

    const supplyChainSecurity = Math.round((rawSupply / sum) * 100);
    const livelihoodCostOfLiving = Math.round((rawLivelihood / sum) * 100);
    const fiscalDebtAndProductivity = Math.max(10, 100 - supplyChainSecurity - livelihoodCostOfLiving);

    const tensionScore = Math.round(
      clampNum(
        42 + Math.max(0, 42 - chnCons) * 2.1 + Math.abs(anchors.cnUsSpreadBps) / 14,
        25,
        92
      )
    );

    return {
      economy: 'CHN',
      economyNameZh: '中国结构三角',
      weights: {
        supplyChainSecurity,
        livelihoodCostOfLiving,
        fiscalDebtAndProductivity,
      },
      dominantEdge: '供应链安全与新质制造业纵深',
      sacrificedEdge: '居民边际消费倾向与广谱通胀弹性',
      tensionScore,
      postureSummary: `居民消费占GDP ${chnCons.toFixed(1)}% vs 资本形成 ${chnCapex.toFixed(1)}%，中债10Y ${anchors.cn10y.toFixed(2)}% 托底实体融资，以低物价换取产业链全要素护城河，家庭端需对冲“就业议价温和、资产收益压降”的体感温差。`,
    };
  };

  const buildUsaTriangle = (): ImpossibleTriangleDiagnostic => {
    const rawSupply = 28 + Math.abs(usa['BN.CAB.XOKA.GD.ZS'].latestValue) * 2.8 + usaRnD * 2.5;
    const rawLivelihood = 30 + usa['FP.CPI.TOTL.ZG'].latestValue * 4.5 + usa['SL.UEM.TOTL.ZS'].latestValue * 2;
    const rawFiscal = 32 + anchors.us10y * 4.2 + Math.max(0, anchors.dxy - 98) * 1.2;
    const sum = rawSupply + rawLivelihood + rawFiscal;

    const supplyChainSecurity = Math.round((rawSupply / sum) * 100);
    const fiscalDebtAndProductivity = Math.round((rawFiscal / sum) * 100);
    const livelihoodCostOfLiving = Math.max(10, 100 - supplyChainSecurity - fiscalDebtAndProductivity);

    const tensionScore = Math.round(
      clampNum(45 + anchors.us10y * 5.2 + usa['FP.CPI.TOTL.ZG'].latestValue * 4.5, 28, 95)
    );

    return {
      economy: 'USA',
      economyNameZh: '美国结构三角',
      weights: {
        supplyChainSecurity,
        livelihoodCostOfLiving,
        fiscalDebtAndProductivity,
      },
      dominantEdge: '财政付息约束下的AI算力生产率与美元金融霸权',
      sacrificedEdge: '中低收入家庭服务业生活成本与再工业化成本',
      tensionScore,
      postureSummary: `居民消费占GDP ${usaCons.toFixed(1)}%、美债10Y维持 ${anchors.us10y.toFixed(2)}%、经常账户逆差 ${usa['BN.CAB.XOKA.GD.ZS'].latestValue.toFixed(1)}%，高利率锚住美元指数(${anchors.dxy.toFixed(1)})但持续挤压联邦利息与家庭按揭成本。`,
    };
  };

  // --- C. Macro Climate Gauges ---
  const pmiBase = anchors.cnPmiMfg ?? 50.1;
  const cpiCn = anchors.cnCpiYoY ?? chn['FP.CPI.TOTL.ZG'].latestValue;
  const economicTemperature = Math.round(
    clampNum(
      46 +
        (pmiBase - 50) * 6.5 +
        (chn['NY.GDP.PCAP.KD.ZG'].latestValue + usa['NY.GDP.PCAP.KD.ZG'].latestValue) * 2.8 +
        (anchors.lmeCopperUsd - 10000) / 380,
      15,
      92
    )
  );

  const liquidityHumidity = Math.round(
    clampNum(
      58 - (anchors.us10y - 3.5) * 11 + (3.2 - anchors.cn10y) * 9 - (anchors.dxy - 100) * 1.4,
      12,
      90
    )
  );

  const politicalAnxiety = Math.round(
    clampNum(
      anchors.polymarketTensionScore * 0.55 +
        Math.max(0, (anchors.londonGoldUsd - 2800) / 42) +
        Math.abs(anchors.cnUsSpreadBps) / 18,
      18,
      95
    )
  );

  const regimeLabel =
    economicTemperature >= 55 && liquidityHumidity >= 50
      ? '温润修复·结构分化期'
      : economicTemperature < 48 && politicalAnxiety >= 60
      ? '寒潮避险·硬资产定价期'
      : '低波拉锯·存量精细博弈期';

  const climate: MacroClimateGauges = {
    economicTemperature,
    liquidityHumidity,
    politicalAnxiety,
    regimeLabel,
  };

  // --- D. Cold Grounded Macro Pulses + Individual & Household Mapping ---
  const cnUnemp = chn['SL.UEM.TOTL.ZS'].latestValue;
  const cnAging = chn['SP.POP.65UP.TO.ZS'].latestValue;

  const macroPulses: GuanLanMacroPulseItem[] = [
    {
      id: 'pulse_rates_spread',
      title: `中美10Y国债倒挂 ${Math.abs(anchors.cnUsSpreadBps)} bps`,
      signalValue: `中 ${anchors.cn10y.toFixed(2)}% / 美 ${anchors.us10y.toFixed(2)}%`,
      severity: Math.abs(anchors.cnUsSpreadBps) > 200 ? 'caution' : 'balanced',
      macroTransmission: `离岸USD/CNH ${anchors.usdcnh.toFixed(4)} 与 DXY ${anchors.dxy.toFixed(2)} 联动约束国内无风险利率曲线，LPR 5Y 锚定 ${anchors.lpr5Y.toFixed(2)}% 引导长端降息让利。`,
      householdMapping: {
        employmentBargainingPower: '外向型制造与跨境供应链岗位仍具溢价，内需服务岗位薪资涨幅偏收敛。',
        depositMortgageSpread: `5年期LPR(${anchors.lpr5Y.toFixed(2)}%)与定期存款(约1.5%)剪刀差维持高位，提前还低风险溢价贷款仍跑赢稳健理财。`,
        dailyPurchasingPower: '国内基础消费品价格温和，进口能源与海外留学/差旅支出受汇率波动直接影响。',
      },
    },
    {
      id: 'pulse_hard_assets',
      title: '黄金与工业金属剪刀差信号',
      signalValue: `金 $${anchors.londonGoldUsd.toFixed(0)}/oz · 铜 $${anchors.lmeCopperUsd.toFixed(0)}/t`,
      severity: anchors.londonGoldUsd > 3200 ? 'elevated' : 'balanced',
      macroTransmission: '金价定价主权信用与地缘焦虑溢价，铜价定价AI数据中心电网扩建、新能源与全球制造业补库需求。',
      householdMapping: {
        employmentBargainingPower: '电力设备、特高压、算力基础设施与矿产资源链人才需求保持高景气。',
        depositMortgageSpread: '低息环境下纯现金存款实际购买力面临隐性时间折旧，实物及高现金流资产成防御锚。',
        dailyPurchasingPower: '饰金与上游原材料成本传导存在滞后，耐用机电与家电性价比依旧坚挺。',
      },
    },
    {
      id: 'pulse_demographics_tech',
      title: '研发突围与老龄化时间竞赛',
      signalValue: `研发 ${chnRnD.toFixed(2)}% / 65岁+ ${cnAging.toFixed(1)}% · 失业 ${cnUnemp.toFixed(1)}%`,
      severity: cnAging >= 14.5 ? 'elevated' : 'balanced',
      macroTransmission: `人均GDP增速 ${chn['NY.GDP.PCAP.KD.ZG'].latestValue.toFixed(1)}% 与研发密度 ${chnRnD.toFixed(2)}% 对冲人口抚养比抬升，全社会资本回报错落于少子老龄化长坡。`,
      householdMapping: {
        employmentBargainingPower: '具备AI工具协同、复杂系统交付与银发康养服务能力的从业者议价权显著分化。',
        depositMortgageSpread: '家庭资产配置从“单押房产加杠杆”转向“稳健生息现金流 + 医疗养老储备金”。',
        dailyPurchasingPower: `国内CPI(${cpiCn.toFixed(1)}%)低位减轻日常刚性菜篮子负担，但教育医疗与品质服务支出占比上升。`,
      },
    },
  ];

  // --- E. Four Typical Crowd Archetype Slices (众生相切片) ---
  const exportPressure = Math.round(
    clampNum(44 + (anchors.dxy - 101) * 2.5 + politicalAnxiety * 0.25, 20, 88)
  );
  const exportOpp = Math.round(
    clampNum(58 + (anchors.usdcnh - 6.7) * 18 + chn['BN.CAB.XOKA.GD.ZS'].latestValue * 4, 25, 90)
  );

  const cyclicalPressure = Math.round(
    clampNum(56 + (50.5 - pmiBase) * 7 + (2.0 - cpiCn) * 8, 28, 92)
  );
  const cyclicalOpp = Math.round(clampNum(100 - cyclicalPressure * 0.62, 18, 75));

  const silverPressure = Math.round(
    clampNum(48 + Math.max(0, 2.5 - anchors.cn10y) * 22 + cpiCn * 5, 22, 86)
  );
  const silverOpp = Math.round(clampNum(62 - Math.max(0, 2.2 - anchors.cn10y) * 12, 25, 80));

  const youthPressure = Math.round(
    clampNum(42 + cnUnemp * 5.8 + (100 - economicTemperature) * 0.28, 25, 90)
  );
  const youthOpp = Math.round(clampNum(46 + chnRnD * 11 + usaRnD * 3, 30, 92));

  const crowdSlices: CrowdLivelihoodSlice[] = [
    {
      id: 'export_manufacturer',
      title: '制造出海者',
      pressureIndex: exportPressure,
      opportunityIndex: exportOpp,
      coreConflict: `关税摩擦与离岸汇率波动(${anchors.usdcnh.toFixed(3)})并存，海外本地化建厂资本开支上升`,
      tangibleImpact: '东南亚/拉美/中东工业中间品订单稳健，但账期拉长与汇兑损益吞噬毛利的风险加大。',
      actionCue: '善用远期锁汇锁定6个月订单利润，将单一低价代工升级为“国内研发+海外贴近装配”。',
    },
    {
      id: 'cyclical_bearer',
      title: '传统周期承压者',
      pressureIndex: cyclicalPressure,
      opportunityIndex: cyclicalOpp,
      coreConflict: `低CPI(${cpiCn.toFixed(1)}%)与产能内卷挤压传统基建、地产及中游同质化环节`,
      tangibleImpact: '应收账款回款周期拉长，家庭刚性房贷与企业固定租金的现金流匹配容错率降低。',
      actionCue: '果断收缩非核心垫资项目与高息短债，保留至少12个月家庭及经营刚性备付现金。',
    },
    {
      id: 'silver_saver',
      title: '银发低息储蓄者',
      pressureIndex: silverPressure,
      opportunityIndex: silverOpp,
      coreConflict: `中债10Y(${anchors.cn10y.toFixed(2)}%)低位运行，传统大额存单与银行保本收益持续下台阶`,
      tangibleImpact: '本金安全无虞但年化被动利息缩水，高息高风险非标固收与伪养老产品陷阱增多。',
      actionCue: '严守“只买看得懂的低波国债/央企高分红/合规大行阶梯存款”，绝不因利息下降而盲目加风险。',
    },
    {
      id: 'ai_youth_seeker',
      title: 'AI时代青年求职者',
      pressureIndex: youthPressure,
      opportunityIndex: youthOpp,
      coreConflict: `总失业率(${cnUnemp.toFixed(1)}%)结构性分化，标准初级白领岗位被自动化压缩，复合实战岗位紧缺`,
      tangibleImpact: '纯背诵与流程化技能议价快速贬值，跨行业“业务场景 + AI工作流”交付能力形成强马太效应。',
      actionCue: `锚定${clock.twoQuartersLabel}产业智能化窗口，用可验证的开源/实战作品集替代空洞简历。`,
    },
  ];

  // --- F. Three-Layer Antifragile Playbook (反脆弱三层防身术) ---
  const antifragilePlaybook: AntifragilePlaybook = {
    cashflow: {
      title: '第一层 · 现金流底线',
      stance: liquidityHumidity >= 55 ? '宽货币低收益环境：重现金留存与副业容错' : '紧流动性高波动期：现金为王，快回款慢扩张',
      rule: '保持 6–12 个月家庭刚性支出高流动性储备（活期/货币基金/短久期国债），剔除无正向回流的“虚荣订阅与低效社交消耗”。',
    },
    balanceSheet: {
      title: '第二层 · 负债表排雷',
      stance: `中美利差 ${anchors.cnUsSpreadBps}bps · 5Y LPR ${anchors.lpr5Y.toFixed(2)}%`,
      rule: '优先清偿利率高于理财收益 1.5% 以上的消费贷/高息按揭；杜绝“借短投长”错配，家庭资产中实物黄金/高股息防守仓维持哑铃平衡。',
    },
    cognitiveDiscipline: {
      title: '第三层 · 认知纪律',
      stance: `焦灼度 ${politicalAnxiety}/100：剥离情绪噪音，只信客观数据序列`,
      rule: '拒绝追逐暴涨暴跌的单一叙事，每逢重大资产或职业决策前强制对比“立足此刻—未来两季—十年长河”三尺度检验。',
    },
  };

  // --- G. Long-Cycle Hope Anchors (长周期希望之锚) ---
  const hopeAnchors: LongCycleHopeAnchor[] = [
    {
      id: 'hope_rnd_compounding',
      horizonTag: clock.tenYearsLabel,
      title: '全要素研发密度持续越过临界点',
      metricBacking: `中国研发/GDP ${chnRnD.toFixed(2)}% · 美国研发/GDP ${usaRnD.toFixed(2)}%`,
      rationale: '全球主要经济体并未停止技术底座跃迁，AI、能源电网、生物制造与精密装备正在重塑下一轮十年全要素生产率。',
    },
    {
      id: 'hope_livelihood_resilience',
      horizonTag: clock.twoQuartersLabel,
      title: '实体物资丰裕与基础生活成本锚定',
      metricBacking: `中国经常项目顺差 ${chn['BN.CAB.XOKA.GD.ZS'].latestValue.toFixed(1)}% · CPI ${cpiCn.toFixed(1)}%`,
      rationale: '庞大供应链确保工业品与基础生活物资供给充裕，家庭以可控成本获取教育、工具与健康升级服务成为现实可能。',
    },
    {
      id: 'hope_copper_electrification',
      horizonTag: clock.nowLabel,
      title: '全球电气化与算力基础设施物理底座',
      metricBacking: `LME 伦铜 $${anchors.lmeCopperUsd.toFixed(0)}/t · 经济温度 ${economicTemperature}`,
      rationale: '真实的电网改造、储能部署与工业机器人渗透正在持续创造高附加值工程师与一线技工岗位，是穿越周期的确定性长坡。',
    },
  ];

  return {
    clock,
    triangles: {
      CHN: buildChnTriangle(),
      USA: buildUsaTriangle(),
    },
    fivePulls,
    climate,
    macroPulses,
    crowdSlices,
    antifragilePlaybook,
    hopeAnchors,
  };
}

// ============================================================================
// 9. Cross-Temporal Archive Read/Write & Real-Market Drift Calculator (Max 50)
// ============================================================================

export function calculateArchiveDriftSummary(
  archive: GuanLanArchiveRecord,
  currentAnchors: GlobalPricingAnchors,
  nowMs: number = Date.now()
): GuanLanArchiveDriftSummary {
  const diffMs = Math.max(0, nowMs - archive.sealedAtMs);
  const elapsedHours = roundTo(diffMs / (1000 * 60 * 60), 1);
  const elapsedDays = roundTo(diffMs / (1000 * 60 * 60 * 24), 1);

  const cn10yBpsDrift = Math.round((currentAnchors.cn10y - archive.anchors.cn10y) * 100);
  const us10yBpsDrift = Math.round((currentAnchors.us10y - archive.anchors.us10y) * 100);
  const dxyPctDrift =
    archive.anchors.dxy > 0
      ? roundTo(((currentAnchors.dxy - archive.anchors.dxy) / archive.anchors.dxy) * 100, 2)
      : 0;
  const usdcnhPipsDrift = Math.round((currentAnchors.usdcnh - archive.anchors.usdcnh) * 10000);
  const goldPctDrift =
    archive.anchors.londonGoldUsd > 0
      ? roundTo(
          ((currentAnchors.londonGoldUsd - archive.anchors.londonGoldUsd) /
            archive.anchors.londonGoldUsd) *
            100,
          2
        )
      : 0;
  const copperPctDrift =
    archive.anchors.lmeCopperUsd > 0
      ? roundTo(
          ((currentAnchors.lmeCopperUsd - archive.anchors.lmeCopperUsd) /
            archive.anchors.lmeCopperUsd) *
            100,
          2
        )
      : 0;

  const compositeDriftScore = Math.round(
    clampNum(
      Math.abs(cn10yBpsDrift) * 0.25 +
        Math.abs(us10yBpsDrift) * 0.22 +
        Math.abs(dxyPctDrift) * 4.5 +
        Math.abs(usdcnhPipsDrift) * 0.015 +
        Math.abs(goldPctDrift) * 2.2 +
        Math.abs(copperPctDrift) * 1.8,
      0,
      100
    )
  );

  const driftLevel: 'calm' | 'moderate' | 'divergent' =
    compositeDriftScore >= 45 ? 'divergent' : compositeDriftScore >= 18 ? 'moderate' : 'calm';

  return {
    elapsedDays,
    elapsedHours,
    cn10yBpsDrift,
    us10yBpsDrift,
    dxyPctDrift,
    usdcnhPipsDrift,
    goldPctDrift,
    copperPctDrift,
    compositeDriftScore,
    driftLevel,
  };
}

export async function sealGuanLanArchive(
  snapshot: GuanLanEngineSnapshot,
  note: string = '',
  aiInsight?: GuanLanAiInsightReport
): Promise<GuanLanArchiveRecord[]> {
  const existing = (await guanlanKvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES_KEY)) || [];
  const sealedAtMs = Date.now();
  const record: GuanLanArchiveRecord = {
    id: `gl_${sealedAtMs}_${Math.random().toString(36).slice(2, 7)}`,
    sealedAtMs,
    sealedAtIso: new Date(sealedAtMs).toISOString(),
    clockNowLabel: snapshot.clock.nowLabel,
    note: note.trim() || `${snapshot.clock.nowLabel} 宏观与民生时空切片`,
    anchors: structuredCloneSafe(snapshot.anchors),
    structuralSnapshot: structuredCloneSafe(snapshot.structural),
    coupling: structuredCloneSafe(snapshot.coupling),
    ...(aiInsight ? { aiInsight: structuredCloneSafe(aiInsight) } : {}),
  };

  const nextList = [record, ...existing.filter((item) => item && item.id !== record.id)].slice(
    0,
    MAX_ARCHIVE_COUNT
  );
  await guanlanKvSet(KV_ARCHIVES_KEY, nextList);
  return nextList;
}

export async function listGuanLanArchives(
  currentAnchors?: GlobalPricingAnchors
): Promise<GuanLanArchiveWithDrift[]> {
  const rawList = (await guanlanKvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES_KEY)) || [];
  const refAnchors =
    currentAnchors ??
    (await guanlanKvGet<GlobalPricingAnchors>(KV_ANCHORS_KEY)) ??
    buildBaselineGlobalPricingAnchors();
  const nowMs = Date.now();

  return rawList
    .filter((item): item is GuanLanArchiveRecord => Boolean(item && item.id && item.anchors))
    .slice(0, MAX_ARCHIVE_COUNT)
    .map((record) => ({
      record,
      drift: calculateArchiveDriftSummary(record, refAnchors, nowMs),
    }));
}

export async function readGuanLanArchiveById(
  archiveId: string,
  currentAnchors?: GlobalPricingAnchors
): Promise<GuanLanArchiveWithDrift | null> {
  const all = await listGuanLanArchives(currentAnchors);
  return all.find((entry) => entry.record.id === archiveId) || null;
}

export async function deleteGuanLanArchive(archiveId: string): Promise<boolean> {
  const existing = (await guanlanKvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES_KEY)) || [];
  const filtered = existing.filter((item) => item.id !== archiveId);
  if (filtered.length === existing.length) return false;
  return guanlanKvSet(KV_ARCHIVES_KEY, filtered);
}

export async function clearAllGuanLanArchives(): Promise<boolean> {
  return guanlanKvDelete(KV_ARCHIVES_KEY);
}

export async function exportGuanLanArchiveBackupJson(): Promise<string> {
  const [archives, cachedAnchors, cachedWb] = await Promise.all([
    guanlanKvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES_KEY),
    guanlanKvGet<GlobalPricingAnchors>(KV_ANCHORS_KEY),
    guanlanKvGet<CachedWorldBankEnvelope>(KV_WORLDBANK_KEY),
  ]);

  const safeArchives = Array.isArray(archives) ? archives.slice(0, MAX_ARCHIVE_COUNT) : [];
  const payload: GuanLanBackupPayload = {
    schema: 'guanlan_v4_backup',
    version: 4,
    exportedAtIso: new Date().toISOString(),
    archiveCount: safeArchives.length,
    archives: safeArchives,
    cachedAnchors: cachedAnchors ?? null,
    cachedWorldBankAtMs: cachedWb?.fetchedAtMs ?? null,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importGuanLanArchiveBackupJson(rawText: string): Promise<{
  ok: boolean;
  importedCount: number;
  error?: string;
}> {
  try {
    const parsed = JSON.parse(rawText) as Partial<GuanLanBackupPayload>;
    if (!parsed || parsed.schema !== 'guanlan_v4_backup' || !Array.isArray(parsed.archives)) {
      return { ok: false, importedCount: 0, error: '无效的观澜时空档案备份格式' };
    }
    const existing = (await guanlanKvGet<GuanLanArchiveRecord[]>(KV_ARCHIVES_KEY)) || [];
    const byId = new Map<string, GuanLanArchiveRecord>();
    for (const item of [...parsed.archives, ...existing]) {
      if (item && typeof item.id === 'string' && typeof item.sealedAtMs === 'number' && item.anchors) {
        byId.set(item.id, item);
      }
    }
    const merged = Array.from(byId.values())
      .sort((a, b) => b.sealedAtMs - a.sealedAtMs)
      .slice(0, MAX_ARCHIVE_COUNT);
    await guanlanKvSet(KV_ARCHIVES_KEY, merged);
    return { ok: true, importedCount: merged.length };
  } catch (err) {
    return {
      ok: false,
      importedCount: 0,
      error: err instanceof Error ? err.message : '档案解析失败',
    };
  }
}

// ============================================================================
// 10. Adaptive Gemini Inference Engine (12s Timeout, Mutex Lock, Fallback Chain)
// ============================================================================

export interface GuanLanGeminiOptions {
  apiKey?: string;
  proxyEndpoint?: string;
  userFocusPrompt?: string;
  requireRemote?: boolean;
}

const GEMINI_MODEL_CHAIN = ['gemini-3-flash-preview', 'gemini-2.5-flash'] as const;

let activeGeminiInferenceLock: Promise<GuanLanAiInferenceResult> | null = null;

export function isGuanLanInferenceLocked(): boolean {
  return activeGeminiInferenceLock !== null;
}

export function stripJsonCodeFences(rawText: string): string {
  if (!rawText) return '';
  let trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/^```(?:json|JSON)?\s*\n?([\s\S]*?)\n?```$/);
  if (fencedMatch) {
    trimmed = fencedMatch[1].trim();
  } else {
    trimmed = trimmed
      .replace(/^```(?:json|JSON)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

function buildDeterministicMacroInsight(
  snapshot: GuanLanEngineSnapshot,
  userFocusPrompt?: string
): GuanLanAiInsightReport {
  const { clock, anchors, coupling } = snapshot;
  const focusNote = userFocusPrompt?.trim() ? `（围绕「${userFocusPrompt.trim().slice(0, 28)}」）` : '';

  return {
    headline: `${clock.nowLabel}：${coupling.climate.regimeLabel}下的中美利率与硬资产再定价${focusNote}`,
    horizonSynthesis: {
      nowStance: `中债10Y ${anchors.cn10y.toFixed(2)}% 与美债10Y ${anchors.us10y.toFixed(2)}% 维持 ${Math.abs(anchors.cnUsSpreadBps)} bps 倒挂，USD/CNH ${anchors.usdcnh.toFixed(4)} 与黄金 $${anchors.londonGoldUsd.toFixed(0)}/oz 显示防御与制造红利并行。`,
      twoQuarterOutlook: `${clock.twoQuartersLabel} 重点跟踪美联储降息节奏、国内CPI修复弹性及LME铜($${anchors.lmeCopperUsd.toFixed(0)}/t)反映的全球电网/AI算力实物资本开支强度。`,
      tenYearVector: `${clock.tenYearsLabel} 决定家庭财富分水岭的不再是简单加杠杆，而是研发生产率(${snapshot.structural.CHN.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}%)与抗老龄化(${snapshot.structural.CHN.metrics['SP.POP.65UP.TO.ZS'].latestValue.toFixed(1)}%)背景下的个人现金流护城河。`,
    },
    triangleVerdict: `中国优先守护「${coupling.triangles.CHN.dominantEdge}」；美国受制于「${coupling.triangles.USA.dominantEdge}」，五维拉力中消费—制造差(${coupling.fivePulls.consumptionVsManufacturing})与虚拟—物理约束(${coupling.fivePulls.virtualVsPhysicalConstraint})最值得家庭警惕。`,
    livelihoodAdvice: [
      coupling.antifragilePlaybook.cashflow.rule,
      coupling.antifragilePlaybook.balanceSheet.rule,
      coupling.antifragilePlaybook.cognitiveDiscipline.rule,
    ],
    riskWatchlist: [
      `利率—债务张力指数 ${coupling.fivePulls.rateVsDebtTension}，警惕长端波动对高久期资产的估值回撤`,
      `政治焦灼度 ${coupling.climate.politicalAnxiety}/100，外向型经营需提前锁定汇兑与供应链备用节点`,
      `银发储蓄承压与青年技能替代加速，拒绝无护城河同质化负债扩张`,
    ],
    confidenceScore: anchors.isLive ? 84 : 72,
  };
}

function normalizeParsedAiReport(
  candidate: unknown,
  fallback: GuanLanAiInsightReport
): GuanLanAiInsightReport {
  if (!candidate || typeof candidate !== 'object') return fallback;
  const obj = candidate as Record<string, unknown>;
  const hs = (obj.horizonSynthesis as Record<string, unknown> | undefined) || {};
  return {
    headline:
      typeof obj.headline === 'string' && obj.headline.trim()
        ? obj.headline.trim()
        : fallback.headline,
    horizonSynthesis: {
      nowStance:
        typeof hs.nowStance === 'string' && hs.nowStance.trim()
          ? hs.nowStance.trim()
          : fallback.horizonSynthesis.nowStance,
      twoQuarterOutlook:
        typeof hs.twoQuarterOutlook === 'string' && hs.twoQuarterOutlook.trim()
          ? hs.twoQuarterOutlook.trim()
          : fallback.horizonSynthesis.twoQuarterOutlook,
      tenYearVector:
        typeof hs.tenYearVector === 'string' && hs.tenYearVector.trim()
          ? hs.tenYearVector.trim()
          : fallback.horizonSynthesis.tenYearVector,
    },
    triangleVerdict:
      typeof obj.triangleVerdict === 'string' && obj.triangleVerdict.trim()
        ? obj.triangleVerdict.trim()
        : fallback.triangleVerdict,
    livelihoodAdvice: Array.isArray(obj.livelihoodAdvice)
      ? obj.livelihoodAdvice.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 5)
      : fallback.livelihoodAdvice,
    riskWatchlist: Array.isArray(obj.riskWatchlist)
      ? obj.riskWatchlist.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 5)
      : fallback.riskWatchlist,
    confidenceScore:
      typeof obj.confidenceScore === 'number' && Number.isFinite(obj.confidenceScore)
        ? Math.round(clampNum(obj.confidenceScore, 1, 100))
        : fallback.confidenceScore,
  };
}

function resolveRuntimeGeminiKey(explicitKey?: string): string {
  if (explicitKey && explicitKey.trim()) return explicitKey.trim();
  try {
    const envObj = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    if (envObj?.VITE_GEMINI_API_KEY?.trim()) return envObj.VITE_GEMINI_API_KEY.trim();
  } catch {
    // Ignore
  }
  try {
    const win = globalThis as unknown as { __GEMINI_API_KEY__?: string };
    if (typeof win.__GEMINI_API_KEY__ === 'string' && win.__GEMINI_API_KEY__.trim()) {
      return win.__GEMINI_API_KEY__.trim();
    }
  } catch {
    // Ignore
  }
  return '';
}

function buildGeminiPromptPayload(
  snapshot: GuanLanEngineSnapshot,
  userFocusPrompt?: string
): string {
  const { clock, anchors, structural, coupling } = snapshot;
  const compactContext = {
    clock: {
      now: clock.nowLabel,
      twoQuarters: clock.twoQuartersLabel,
      tenYears: clock.tenYearsLabel,
    },
    anchors: {
      cn10y: anchors.cn10y,
      us10y: anchors.us10y,
      cnUsSpreadBps: anchors.cnUsSpreadBps,
      dxy: anchors.dxy,
      usdcnh: anchors.usdcnh,
      usdjpy: anchors.usdjpy,
      londonGoldUsd: anchors.londonGoldUsd,
      lmeCopperUsd: anchors.lmeCopperUsd,
    },
    chinaStructural: {
      consumptionGdp: structural.CHN.metrics['NE.CON.PRVT.ZS'].latestValue,
      capexGdp: structural.CHN.metrics['NE.GDI.TOTL.ZS'].latestValue,
      aging65Plus: structural.CHN.metrics['SP.POP.65UP.TO.ZS'].latestValue,
      unemployment: structural.CHN.metrics['SL.UEM.TOTL.ZS'].latestValue,
      rndGdp: structural.CHN.metrics['GB.XPD.RSDV.GD.ZS'].latestValue,
      cpi: structural.CHN.metrics['FP.CPI.TOTL.ZG'].latestValue,
    },
    usaStructural: {
      consumptionGdp: structural.USA.metrics['NE.CON.PRVT.ZS'].latestValue,
      currentAccountGdp: structural.USA.metrics['BN.CAB.XOKA.GD.ZS'].latestValue,
      rndGdp: structural.USA.metrics['GB.XPD.RSDV.GD.ZS'].latestValue,
      cpi: structural.USA.metrics['FP.CPI.TOTL.ZG'].latestValue,
    },
    fivePulls: coupling.fivePulls,
    climate: coupling.climate,
    userFocus: userFocusPrompt?.trim() || '中美周期张力与普通家庭财务防守建议',
  };

  return [
    '你是“观澜”宏观与民生耦合分析引擎。请严格依据以下实时采集指标输出 JSON（严禁输出 Markdown 代码块以外多余说明，字段必须完整）：',
    '输出 Schema:',
    '{ "headline": string, "horizonSynthesis": { "nowStance": string, "twoQuarterOutlook": string, "tenYearVector": string }, "triangleVerdict": string, "livelihoodAdvice": string[3], "riskWatchlist": string[3], "confidenceScore": number }',
    `实时耦合数据: ${JSON.stringify(compactContext)}`,
  ].join('\n');
}

export async function runGuanLanGeminiInference(
  snapshot: GuanLanEngineSnapshot,
  options: GuanLanGeminiOptions = {}
): Promise<GuanLanAiInferenceResult> {
  // Mutex anti-double-click lock: share in-flight inference if user double-taps
  if (activeGeminiInferenceLock) {
    return activeGeminiInferenceLock;
  }

  const startMs = Date.now();

  activeGeminiInferenceLock = (async (): Promise<GuanLanAiInferenceResult> => {
    const fallbackReport = buildDeterministicMacroInsight(snapshot, options.userFocusPrompt);
    const promptText = buildGeminiPromptPayload(snapshot, options.userFocusPrompt);
    const apiKey = resolveRuntimeGeminiKey(options.apiKey);
    const deadlineAt = startMs + GEMINI_TIMEOUT_MS;

    const getRemainingTimeoutMs = () => Math.max(800, deadlineAt - Date.now());

    // 1. Optional backend proxy endpoint if supplied by host view
    if (options.proxyEndpoint) {
      try {
        const { fetchWithTimeout } = await import('../utils/network');
        const proxyRes = await fetchWithTimeout(
          options.proxyEndpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: promptText,
              modelChain: GEMINI_MODEL_CHAIN,
              responseMimeType: 'application/json',
            }),
          },
          getRemainingTimeoutMs()
        );
        if (proxyRes.ok) {
          const json = (await proxyRes.json()) as { text?: string; model?: string; data?: unknown };
          const rawText = typeof json.text === 'string' ? json.text : JSON.stringify(json.data || json);
          const cleaned = stripJsonCodeFences(rawText);
          const parsed = JSON.parse(cleaned);
          return {
            ok: true,
            mode: 'proxy_gemini',
            modelUsed: json.model || GEMINI_MODEL_CHAIN[0],
            latencyMs: Date.now() - startMs,
            report: normalizeParsedAiReport(parsed, fallbackReport),
            rawText,
          };
        }
      } catch {
        // Fall through to model fallback chain or deterministic fallback
      }
    }

    // 2. Direct Gemini REST fallback chain: gemini-3-flash-preview -> gemini-2.5-flash
    let lastErrReason = apiKey ? 'Gemini upstream unavailable' : 'No runtime Gemini API key or proxyEndpoint supplied';
    if (apiKey) {
      const { fetchWithTimeout } = await import('../utils/network');
      for (const modelName of GEMINI_MODEL_CHAIN) {
        if (Date.now() >= deadlineAt) {
          lastErrReason = `Gemini inference exceeded ${GEMINI_TIMEOUT_MS}ms timeout budget`;
          break;
        }
        try {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            modelName
          )}:generateContent?key=${encodeURIComponent(apiKey)}`;

          const res = await fetchWithTimeout(
            endpoint,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: promptText }] }],
                generationConfig: {
                  responseMimeType: 'application/json',
                  temperature: 0.35,
                },
              }),
            },
            getRemainingTimeoutMs()
          );

          if (!res.ok) {
            lastErrReason = `${modelName} HTTP ${res.status}`;
            continue;
          }

          const payload = (await res.json()) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          if (!rawText.trim()) {
            lastErrReason = `${modelName} empty candidate text`;
            continue;
          }

          const cleaned = stripJsonCodeFences(rawText);
          const parsedJson = JSON.parse(cleaned);
          return {
            ok: true,
            mode: 'remote_gemini',
            modelUsed: modelName,
            latencyMs: Date.now() - startMs,
            report: normalizeParsedAiReport(parsedJson, fallbackReport),
            rawText,
          };
        } catch (err) {
          lastErrReason = err instanceof Error ? err.message : `${modelName} request failed`;
        }
      }
    }

    if (options.requireRemote) {
      return {
        ok: false,
        mode: 'deterministic_fallback',
        modelUsed: 'local-macro-synthesizer',
        latencyMs: Date.now() - startMs,
        report: fallbackReport,
        errorReason: lastErrReason,
      };
    }

    return {
      ok: true,
      mode: 'deterministic_fallback',
      modelUsed: 'local-macro-synthesizer',
      latencyMs: Date.now() - startMs,
      report: fallbackReport,
      errorReason: lastErrReason,
    };
  })().finally(() => {
    activeGeminiInferenceLock = null;
  });

  return activeGeminiInferenceLock;
}

// ============================================================================
// 11. Synchronous 0ms First-Paint Snapshot & Full Async Orchestrator
// ============================================================================

export function buildGuanLanInitialSnapshot(now: Date = new Date()): GuanLanEngineSnapshot {
  const clock = buildGuanLanTimeClock(now);
  const anchors = buildBaselineGlobalPricingAnchors(clock.timestampMs);
  const structural = createBaselineStructuralDataset();
  const coupling = computeMacroCouplingAnalysis(structural, anchors, clock);
  return {
    clock,
    anchors,
    structural,
    coupling,
    worldBankFetchedAtMs: null,
    worldBankIsLive: false,
  };
}

export async function refreshGuanLanFullSnapshot(
  forceRefresh: boolean = false
): Promise<GuanLanEngineSnapshot> {
  const clock = buildGuanLanTimeClock(new Date());
  const [anchors, worldBankRes] = await Promise.all([
    fetchGlobalPricingAnchors(forceRefresh),
    fetchWorldBankStructuralBatch(forceRefresh, clock),
  ]);
  const coupling = computeMacroCouplingAnalysis(worldBankRes.dataset, anchors, clock);
  return {
    clock,
    anchors,
    structural: worldBankRes.dataset,
    coupling,
    worldBankFetchedAtMs: worldBankRes.fetchedAtMs,
    worldBankIsLive: worldBankRes.isLive,
  };
}
