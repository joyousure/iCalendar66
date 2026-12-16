import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Info,
  Languages,
  Lock,
  Search,
  ShieldAlert,
  TrendingUp,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import type { Language } from '../types/calendar';
import { getMarketTrendTheme } from '../utils/financeService';
import { useBodyScrollLock, usePortalThemeSync } from '../utils/portalLayer';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import {
  type PolymarketCategory,
  type PolymarketCurveTimeframe,
  type PolymarketDisplayUnit,
  type PolymarketEventItem,
  type PolymarketLangMode,
  type PolymarketMarketOption,
  type PolymarketRelatedAsset,
  type PolymarketSourceLayer,
  type ProbabilityCurvePoint,
  BUILTIN_POLYMARKET_SNAPSHOT,
  POLYMARKET_UI_PREFS_LS_KEY,
  buildProbabilityCurvePoints,
  buildSettlementRiskPoints,
  computeQuarterKellyCapPct,
  computeSlippageDepthUsd,
  computeSpreadConfidence,
  convertZhCnToZhTw,
  fetchPolymarketMacroPulse,
  fetchPolymarketPricesHistory,
  formatPolymarketVolume,
  formatProbOrOdds,
  getUsMarketSessionStatus,
  loadPolymarketSnapshotSafe,
  loadValidZhCacheFromLocalStorage,
  localizePolymarketText,
  normalizeEnKey,
  resetPolymarketTranslateBreaker,
  resolvePolymarketLangMode,
  resolveSimplifiedTranslations,
} from '../utils/polymarketService';

interface PolymarketPulsePanelProps {
  language: Language;
  refreshTrigger: number;
  onSyncMetaChange?: (isSyncing: boolean, updatedAt?: string) => void;
  onOverlayVisibilityChange?: (isOpen: boolean) => void;
  onNavigateToAsset?: (asset: PolymarketRelatedAsset) => void;
  onToast?: (msg: string) => void;
}

interface PersistedUiPrefs {
  localLangMode?: PolymarketLangMode;
  translationEnabled?: boolean;
  displayUnit?: PolymarketDisplayUnit;
  offlineLocked?: boolean;
}

interface UiDictionary {
  cats: Array<{ id: PolymarketCategory; label: string }>;
  catLabels: Record<Exclude<PolymarketCategory, 'hot'>, string>;
  searchPlaceholder: string;
  clearSearchLabel: string;
  offlineButtonOn: string;
  offlineButtonOff: string;
  offlineBannerTitle: string;
  offlineBannerResume: string;
  offlineBadge: string;
  liveBadge: string;
  proxyBadge: string;
  translatingHint: string;
  translateOn: string;
  translateOff: string;
  probUnitLabel: string;
  oddsUnitLabel: string;
  radarTitle: string;
  radarSubtitle: string;
  radarEmpty: string;
  oracleVerifying: string;
  settledTag: string;
  otherUnlistedLabel: string;
  yesShort: string;
  noShort: string;
  yesLabel: string;
  noLabel: string;
  drawLabel: string;
  vol24hLabel: string;
  totalVolLabel: string;
  liqLabel: string;
  endLabel: string;
  mergedMarketsLabel: (n: number) => string;
  moreOptionsCue: (total: number) => string;
  emptyTitle: string;
  emptyDesc: string;
  disclaimer: string;
  drawerCloseLabel: string;
  drawerOutcomesTitle: (n: number) => string;
  drawerDisclaimer: string;
  syncedToast: string;
  syncedOfflineToast: string;
  offlineLockedToast: string;
  enOriginalLabel: string;
  translatedLabel: string;
  curveTitle: string;
  curveLiveTag: string;
  curveModelTag: string;
  spreadConfidenceLabel: string;
  slippageDepthLabel: string;
  slippageDepthNote: string;
  kellyCapLabel: string;
  kellyCapNote: string;
  riskPointsTitle: string;
  openingGapHint: string;
}

const UI_TEXT: Record<PolymarketLangMode, UiDictionary> = {
  'zh-CN': {
    cats: [
      { id: 'hot', label: '热门' },
      { id: 'politics', label: '政治' },
      { id: 'economy', label: '经济' },
      { id: 'tech', label: '科技' },
      { id: 'sports', label: '体育' },
    ],
    catLabels: {
      politics: '政治',
      economy: '经济',
      tech: '科技',
      sports: '体育',
    },
    searchPlaceholder: '双语搜索议题 / 球队 / 资产',
    clearSearchLabel: '清空',
    offlineButtonOn: '快照已锁',
    offlineButtonOff: '离线快照',
    offlineBannerTitle: '已开启离线快照 · 后台自动刷新已锁定',
    offlineBannerResume: '恢复同步',
    offlineBadge: '离线快照',
    liveBadge: '实时盘口',
    proxyBadge: '代理实时',
    translatingHint: '译文同步中',
    translateOn: '译 开',
    translateOff: '译 关',
    probUnitLabel: '概率 %',
    oddsUnitLabel: '赔率 Odds',
    radarTitle: '24h 概率异动雷达',
    radarSubtitle: '政经科技 · 挂牌≥24h · 24h量≥$100K',
    radarEmpty: '当前符合阈值（≥24h挂牌且量≥$100K）的政经科技盘口波动平稳',
    oracleVerifying: '预言机核验中 · 交易冻结',
    settledTag: '已完赛/结算中',
    otherUnlistedLabel: '未列名群体',
    yesShort: 'YES',
    noShort: 'NO',
    yesLabel: '是 (YES)',
    noLabel: '否 (NO)',
    drawLabel: '平局',
    vol24hLabel: '24h量',
    totalVolLabel: '总成交',
    liqLabel: '流动性',
    endLabel: '截止',
    mergedMarketsLabel: (n) => `同场 ${n} 盘口`,
    moreOptionsCue: (total) => `查看全部 ${total} 项盘口`,
    emptyTitle: '暂无匹配事件',
    emptyDesc: '当前分类下无匹配结果，可清空搜索词或切换分类查看。',
    disclaimer:
      '只读预测市场研究参考 · 概率与赔率源自 Polymarket 公开隐含定价，不构成任何交易建议。',
    drawerCloseLabel: '关闭',
    drawerOutcomesTitle: (n) => `盘口拆解与极性明细（${n} 项）`,
    drawerDisclaimer:
      '纯只读事件概率研究终端，无钱包或下单交互。点击关联资产标签可联动跳空分析标的。',
    syncedToast: '风向实时盘口已同步',
    syncedOfflineToast: '接口超时，已启用内置快照兜底',
    offlineLockedToast: '离线快照锁定中，请先点击“恢复同步”',
    enOriginalLabel: '原文',
    translatedLabel: '译文',
    curveTitle: '隐含概率走势',
    curveLiveTag: 'CLOB 实盘',
    curveModelTag: '锚点推演',
    spreadConfidenceLabel: '买卖点差置信度',
    slippageDepthLabel: '1.5% 滑点深度 (15% 流动性)',
    slippageDepthNote: '按活跃池 15% 承载深度估算',
    kellyCapLabel: '0.25× 凯利上限 (+5%优势)',
    kellyCapNote: '单一事件严格封顶 Max 5%',
    riskPointsTitle: '3 条结算风控要点',
    openingGapHint: '关联资产 · 点击切换交易台',
  },
  'zh-TW': {
    cats: [
      { id: 'hot', label: '熱門' },
      { id: 'politics', label: '政治' },
      { id: 'economy', label: '經濟' },
      { id: 'tech', label: '科技' },
      { id: 'sports', label: '體育' },
    ],
    catLabels: {
      politics: '政治',
      economy: '經濟',
      tech: '科技',
      sports: '體育',
    },
    searchPlaceholder: '雙語搜尋議題 / 球隊 / 資產',
    clearSearchLabel: '清除',
    offlineButtonOn: '快照已鎖',
    offlineButtonOff: '離線快照',
    offlineBannerTitle: '已開啟離線快照 · 後台自動刷新已鎖定',
    offlineBannerResume: '恢復同步',
    offlineBadge: '離線快照',
    liveBadge: '即時盤口',
    proxyBadge: '代理即時',
    translatingHint: '翻譯同步中',
    translateOn: '譯 開',
    translateOff: '譯 關',
    probUnitLabel: '機率 %',
    oddsUnitLabel: '賠率 Odds',
    radarTitle: '24h 機率異動雷達',
    radarSubtitle: '政經科技 · 掛牌≥24h · 24h量≥$100K',
    radarEmpty: '當前符合門檻（≥24h掛牌且量≥$100K）的政經科技盤口波動平穩',
    oracleVerifying: '預言機核驗中 · 交易凍結',
    settledTag: '已完賽/結算中',
    otherUnlistedLabel: '未列名群體',
    yesShort: 'YES',
    noShort: 'NO',
    yesLabel: '是 (YES)',
    noLabel: '否 (NO)',
    drawLabel: '平局',
    vol24hLabel: '24h量',
    totalVolLabel: '總成交',
    liqLabel: '流動性',
    endLabel: '截止',
    mergedMarketsLabel: (n) => `同場 ${n} 盤口`,
    moreOptionsCue: (total) => `查看全部 ${total} 項盤口`,
    emptyTitle: '暫無符合事件',
    emptyDesc: '當前分類下無符合結果，可清除搜尋詞或切換分類查看。',
    disclaimer:
      '唯讀預測市場研究參考 · 機率與賠率源自 Polymarket 公開隱含定價，不構成任何交易建議。',
    drawerCloseLabel: '關閉',
    drawerOutcomesTitle: (n) => `盤口拆解與極性明細（${n} 項）`,
    drawerDisclaimer:
      '純唯讀事件機率研究終端，無錢包或下單互動。點擊關聯資產標籤可聯動跳空分析標的。',
    syncedToast: '風向即時盤口已同步',
    syncedOfflineToast: '介面逾時，已啟用內建快照兜底',
    offlineLockedToast: '離線快照鎖定中，請先點擊「恢復同步」',
    enOriginalLabel: '原文',
    translatedLabel: '譯文',
    curveTitle: '隱含機率走勢',
    curveLiveTag: 'CLOB 實盤',
    curveModelTag: '錨點推演',
    spreadConfidenceLabel: '買賣點差置信度',
    slippageDepthLabel: '1.5% 滑點深度 (15% 流動性)',
    slippageDepthNote: '依活躍池 15% 承載深度估算',
    kellyCapLabel: '0.25× 凱利上限 (+5%優勢)',
    kellyCapNote: '單一事件嚴格封頂 Max 5%',
    riskPointsTitle: '3 條結算風控要點',
    openingGapHint: '關聯資產 · 點擊切換交易台',
  },
  en: {
    cats: [
      { id: 'hot', label: 'Hot' },
      { id: 'politics', label: 'Politics' },
      { id: 'economy', label: 'Economy' },
      { id: 'tech', label: 'Tech' },
      { id: 'sports', label: 'Sports' },
    ],
    catLabels: {
      politics: 'Politics',
      economy: 'Economy',
      tech: 'Tech',
      sports: 'Sports',
    },
    searchPlaceholder: 'Search events, teams, or assets',
    clearSearchLabel: 'Clear',
    offlineButtonOn: 'Snapshot Locked',
    offlineButtonOff: 'Offline Snapshot',
    offlineBannerTitle: 'Offline Snapshot Active · Background Sync Locked',
    offlineBannerResume: 'Resume Sync',
    offlineBadge: 'Snapshot',
    liveBadge: 'Live',
    proxyBadge: 'Proxy Live',
    translatingHint: 'Translating',
    translateOn: 'Trans ON',
    translateOff: 'Trans OFF',
    probUnitLabel: 'Prob %',
    oddsUnitLabel: 'Odds',
    radarTitle: '24h Probability Radar',
    radarSubtitle: 'Politics/Econ/Tech · ≥24h · ≥$100K',
    radarEmpty: 'No ≥24h / ≥$100K Politics, Economy, or Tech swings >0.05%',
    oracleVerifying: 'Oracle Verifying · Frozen',
    settledTag: 'Settled / Closing',
    otherUnlistedLabel: 'Unlisted / Field',
    yesShort: 'YES',
    noShort: 'NO',
    yesLabel: 'Yes (YES)',
    noLabel: 'No (NO)',
    drawLabel: 'Draw',
    vol24hLabel: '24h Vol',
    totalVolLabel: 'Total',
    liqLabel: 'Liq',
    endLabel: 'Ends',
    mergedMarketsLabel: (n) => `${n} Merged`,
    moreOptionsCue: (total) => `View all ${total} outcomes`,
    emptyTitle: 'No matching events',
    emptyDesc: 'No matches inside this category. Try clearing search or switching tabs.',
    disclaimer:
      'Read-only prediction market research monitor powered by Polymarket implied pricing.',
    drawerCloseLabel: 'Close',
    drawerOutcomesTitle: (n) => `Outcomes & Polarity (${n})`,
    drawerDisclaimer:
      'Strictly read-only research terminal. Click an asset tag to jump directly to its market desk.',
    syncedToast: 'Polymarket odds synced',
    syncedOfflineToast: 'Timeout — using built-in snapshot fallback',
    offlineLockedToast: 'Offline snapshot is locked — click Resume Sync first',
    enOriginalLabel: 'Original',
    translatedLabel: 'Translated',
    curveTitle: 'Implied Probability Curve',
    curveLiveTag: 'CLOB Live',
    curveModelTag: 'Anchored',
    spreadConfidenceLabel: 'Bid-Ask Spread Confidence',
    slippageDepthLabel: '1.5% Slippage Depth (15% Liq)',
    slippageDepthNote: 'Estimated from 15% of active pool liquidity',
    kellyCapLabel: '0.25× Kelly Cap (+5% Edge)',
    kellyCapNote: 'Hard capped at Max 5% per event',
    riskPointsTitle: '3 Settlement Risk Controls',
    openingGapHint: 'Linked Assets · Click to Open Desk',
  },
};

function loadUiPrefsSafe(defaultLangMode: PolymarketLangMode): {
  localLangMode: PolymarketLangMode;
  translationEnabled: boolean;
  displayUnit: PolymarketDisplayUnit;
  offlineLocked: boolean;
} {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(POLYMARKET_UI_PREFS_LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedUiPrefs;
        const lang =
          parsed.localLangMode === 'zh-CN' ||
          parsed.localLangMode === 'zh-TW' ||
          parsed.localLangMode === 'en'
            ? parsed.localLangMode
            : defaultLangMode;
        return {
          localLangMode: lang,
          translationEnabled:
            typeof parsed.translationEnabled === 'boolean'
              ? parsed.translationEnabled
              : lang !== 'en',
          displayUnit: parsed.displayUnit === 'odds' ? 'odds' : 'prob',
          offlineLocked: Boolean(parsed.offlineLocked),
        };
      }
    }
  } catch {}
  return {
    localLangMode: defaultLangMode,
    translationEnabled: defaultLangMode !== 'en',
    displayUnit: 'prob',
    offlineLocked: false,
  };
}

function saveUiPrefsSafe(prefs: PersistedUiPrefs): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(POLYMARKET_UI_PREFS_LS_KEY, JSON.stringify(prefs));
    }
  } catch {}
}

function useIsDesktopMd(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

function safeFinite(val: unknown, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function clampPercent(val: unknown, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, safeFinite(val, 0)));
}

function formatTimeHHMMSS(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function formatSportsLocalTime(startIso?: string, utcDate?: string): string {
  if (startIso) {
    const d = new Date(startIso);
    if (!Number.isNaN(d.getTime())) {
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${m}-${day} ${hh}:${mm}`;
    }
  }
  return utcDate && utcDate !== '--' ? utcDate : '--';
}

function formatDeltaBadge(deltaPctPts: number | null): {
  text: string | null;
  isNeutralZero: boolean;
} {
  if (deltaPctPts === null || !Number.isFinite(deltaPctPts)) {
    return { text: null, isNeutralZero: true };
  }
  if (Math.abs(deltaPctPts) < 0.05) {
    return { text: '0.0%', isNeutralZero: true };
  }
  return {
    text: `${deltaPctPts > 0 ? '+' : ''}${deltaPctPts.toFixed(1)}%`,
    isNeutralZero: false,
  };
}

function isListedAtLeast24h(ev: PolymarketEventItem, nowMs: number): boolean {
  if (!ev.listedAtMs || !Number.isFinite(ev.listedAtMs)) return true;
  return nowMs - ev.listedAtMs >= 86_400_000;
}

function extractBinarySportsSides(
  ev: PolymarketEventItem,
  opt: PolymarketMarketOption
): [string, string] {
  if (opt.marketGroupEn && opt.marketGroupEn.includes('||')) {
    const parts = opt.marketGroupEn.split('||').map((s) => s.trim());
    if (parts[0] && parts[1]) return [parts[0], parts[1]];
  }
  const vsMatch = ev.titleEn.match(/^(.+?)\s+(?:vs\.?|v\.?|@)\s+(.+)$/i);
  if (vsMatch) {
    return [vsMatch[1].trim(), vsMatch[2].trim()];
  }
  return [opt.labelEn || 'Side A', 'Opponent'];
}

export const PolymarketPulsePanel: React.FC<PolymarketPulsePanelProps> = ({
  language,
  refreshTrigger,
  onSyncMetaChange,
  onOverlayVisibilityChange,
  onNavigateToAsset,
  onToast,
}) => {
  const isDesktopMd = useIsDesktopMd();
  const parentLangMode = useMemo(() => resolvePolymarketLangMode(language), [language]);

  const initialPrefs = useMemo(() => loadUiPrefsSafe(parentLangMode), [parentLangMode]);
  const [localLangMode, setLocalLangMode] = useState<PolymarketLangMode>(initialPrefs.localLangMode);
  const [translationEnabled, setTranslationEnabled] = useState<boolean>(initialPrefs.translationEnabled);
  const [displayUnit, setDisplayUnit] = useState<PolymarketDisplayUnit>(initialPrefs.displayUnit);
  const [offlineLocked, setOfflineLocked] = useState<boolean>(initialPrefs.offlineLocked);
  const [activeCategory, setActiveCategory] = useState<PolymarketCategory>('hot');

  // Persist toolbar prefs whenever user adjusts them
  useEffect(() => {
    saveUiPrefsSafe({
      localLangMode,
      translationEnabled,
      displayUnit,
      offlineLocked,
    });
  }, [localLangMode, translationEnabled, displayUnit, offlineLocked]);

  // Live refs for race-condition-free async guards
  const translationEnabledRef = useRef(translationEnabled);
  translationEnabledRef.current = translationEnabled;
  const localLangModeRef = useRef(localLangMode);
  localLangModeRef.current = localLangMode;
  const offlineLockedRef = useRef(offlineLocked);
  offlineLockedRef.current = offlineLocked;

  const copy = UI_TEXT[localLangMode];

  // US / CME market session clock (refreshes every 60s)
  const [marketSessionTick, setMarketSessionTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setMarketSessionTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const usSession = useMemo(
    () => getUsMarketSessionStatus(new Date(marketSessionTick)),
    [marketSessionTick]
  );
  const usSessionLabel =
    localLangMode === 'zh-TW'
      ? usSession.labelZhTw
      : localLangMode === 'en'
      ? usSession.labelEn
      : usSession.labelZhCn;

  // 0ms immediate built-in snapshot + synchronous localStorage valid Chinese cache hydration
  const [events, setEvents] = useState<PolymarketEventItem[]>(BUILTIN_POLYMARKET_SNAPSHOT);
  const [sourceLayer, setSourceLayer] = useState<PolymarketSourceLayer>('offline');
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(true);
  const [isTranslating, setIsTranslating] = useState(false);

  const [rawSearchInput, setRawSearchInput] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const isComposingRef = useRef(false);

  const [zhCnMap, setZhCnMap] = useState<Map<string, string>>(() =>
    loadValidZhCacheFromLocalStorage()
  );
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [detailTextMode, setDetailTextMode] = useState<'auto' | 'original' | 'translated'>('auto');
  const [curveTimeframe, setCurveTimeframe] = useState<PolymarketCurveTimeframe>('24H');
  const [curveState, setCurveState] = useState<{
    points: ProbabilityCurvePoint[];
    isLiveCurve: boolean;
    loading: boolean;
  }>({ points: [], isLiveCurve: false, loading: false });
  const [curveHoverIdx, setCurveHoverIdx] = useState<number | null>(null);

  const feedSeqRef = useRef(0);
  const sessionRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  const lastManualSyncAtRef = useRef(0);
  const lastSyncAtRef = useRef<number>(Date.now());
  const isMountedRef = useRef(true);
  const curveSvgRef = useRef<SVGSVGElement | null>(null);

  // Debounce search input cleanly with Chinese IME guard
  useEffect(() => {
    if (isComposingRef.current) return;
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(rawSearchInput);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [rawSearchInput]);

  // Reset detail local state when selected event changes
  useEffect(() => {
    setDetailTextMode('auto');
    setCurveHoverIdx(null);
  }, [selectedEventId]);

  const showMobileSheet = !isDesktopMd && Boolean(selectedEventId);

  // Portal theme sync & background body scroll lock for <768px bottom drawer
  const portalTheme = usePortalThemeSync(showMobileSheet);
  useBodyScrollLock(showMobileSheet);

  useEffect(() => {
    onOverlayVisibilityChange?.(showMobileSheet);
  }, [showMobileSheet, onOverlayVisibilityChange]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      feedSeqRef.current += 1;
      sessionRef.current += 1;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      activeAbortRef.current?.abort();
      onOverlayVisibilityChange?.(false);
    };
  }, [onOverlayVisibilityChange]);

  useSystemBackLayer(
    showMobileSheet,
    () => setSelectedEventId(null),
    BACK_PRIORITY.MODAL,
    'polymarket-wind-detail'
  );

  // Price-only background refresh (never overwrites zhCnMap!)
  const syncFeed = useCallback(
    async (manual: boolean) => {
      if (offlineLockedRef.current) {
        if (manual) {
          onToast?.(UI_TEXT[localLangModeRef.current].offlineLockedToast);
        }
        return;
      }

      if (manual) {
        const now = Date.now();
        if (now - lastManualSyncAtRef.current < 1200) return;
        lastManualSyncAtRef.current = now;
        resetPolymarketTranslateBreaker();
      }

      const seq = ++feedSeqRef.current;
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      onSyncMetaChange?.(true);
      try {
        if (!manual) {
          const cachedSnap = await loadPolymarketSnapshotSafe();
          if (!isMountedRef.current || seq !== feedSeqRef.current || offlineLockedRef.current) {
            return;
          }
          if (cachedSnap && cachedSnap.events.length > 0) {
            setEvents(cachedSnap.events);
            setIsOfflineSnapshot(true);
            onSyncMetaChange?.(true, formatTimeHHMMSS(cachedSnap.updatedAt));
          }
        }

        const res = await fetchPolymarketMacroPulse(manual, controller.signal);
        if (!isMountedRef.current || seq !== feedSeqRef.current || offlineLockedRef.current) {
          return;
        }

        lastSyncAtRef.current = Date.now();
        setEvents(res.events);
        setSourceLayer(res.sourceLayer);
        setIsOfflineSnapshot(res.isOfflineSnapshot);
        onSyncMetaChange?.(false, formatTimeHHMMSS(res.fetchedAt));

        if (manual) {
          const currentCopy = UI_TEXT[localLangModeRef.current];
          onToast?.(
            res.isOfflineSnapshot ? currentCopy.syncedOfflineToast : currentCopy.syncedToast
          );
        }
      } catch {
        if (!isMountedRef.current || seq !== feedSeqRef.current) return;
        onSyncMetaChange?.(false);
      } finally {
        if (isMountedRef.current && seq === feedSeqRef.current) {
          onSyncMetaChange?.(false);
        }
      }
    },
    [onSyncMetaChange, onToast]
  );

  // Recursive setTimeout background polling (pauses cleanly when offlineLocked is ON)
  useEffect(() => {
    if (offlineLocked) {
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      activeAbortRef.current?.abort();
      setIsOfflineSnapshot(true);
      setSourceLayer('offline');
      onSyncMetaChange?.(false);
      return;
    }

    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled || offlineLockedRef.current) return;
      pollTimerRef.current = window.setTimeout(async () => {
        if (cancelled || offlineLockedRef.current) return;
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          await syncFeed(false);
        }
        scheduleNext();
      }, 60_000);
    };

    void syncFeed(false).then(() => {
      scheduleNext();
    });

    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [offlineLocked, syncFeed, onSyncMetaChange]);

  // Foreground resume listener (>15s since last sync triggers silent refresh unless locked)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (offlineLockedRef.current) return;
      if (Date.now() - lastSyncAtRef.current > 15_000) {
        void syncFeed(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [syncFeed]);

  // Trigger manual sync from header refresh icon
  useEffect(() => {
    if (refreshTrigger !== lastRefreshTriggerRef.current) {
      lastRefreshTriggerRef.current = refreshTrigger;
      if (refreshTrigger > 0) {
        void syncFeed(true);
      }
    }
  }, [refreshTrigger, syncFeed]);

  // Zero-latency translation pipeline with race-condition session guard
  useEffect(() => {
    const mySession = ++sessionRef.current;

    // 0ms bypass when switch is OFF or language is EN
    if (!translationEnabled || localLangMode === 'en') {
      setIsTranslating(false);
      return;
    }

    let cancelled = false;
    const targets = events.filter((ev) => {
      if (activeCategory === 'sports') return ev.category === 'sports';
      if (activeCategory === 'hot') return ev.category !== 'sports';
      return ev.category === activeCategory;
    });

    const isSessionActive = () =>
      !cancelled &&
      isMountedRef.current &&
      sessionRef.current === mySession &&
      translationEnabledRef.current &&
      localLangModeRef.current !== 'en';

    setIsTranslating(true);
    void resolveSimplifiedTranslations(targets, {
      translationEnabled: true,
      targetLang: localLangMode,
      sessionValid: isSessionActive,
      maxTotalMs: 5500,
      onPartialUpdate: (partialMap) => {
        if (!isSessionActive()) return;
        setZhCnMap((prev) => {
          const next = new Map(prev);
          let changed = false;
          for (const [k, v] of partialMap.entries()) {
            if (next.get(k) !== v) {
              next.set(k, v);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
    }).finally(() => {
      if (isSessionActive()) {
        setIsTranslating(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [events, activeCategory, translationEnabled, localLangMode]);

  const handleToggleTranslation = useCallback(() => {
    sessionRef.current += 1;
    setIsTranslating(false);
    setTranslationEnabled((prev) => {
      const next = !prev;
      if (next && localLangModeRef.current === 'en') {
        setLocalLangMode('zh-CN');
      }
      return next;
    });
  }, []);

  const handleSelectLangMode = useCallback((mode: PolymarketLangMode) => {
    sessionRef.current += 1;
    setIsTranslating(false);
    setLocalLangMode(mode);
    if (mode === 'en') {
      setTranslationEnabled(false);
    } else {
      setTranslationEnabled(true);
    }
  }, []);

  const handleToggleOfflineLock = useCallback(() => {
    setOfflineLocked((prev) => {
      const next = !prev;
      if (next) {
        activeAbortRef.current?.abort();
        if (pollTimerRef.current !== null) {
          window.clearTimeout(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setIsOfflineSnapshot(true);
        setSourceLayer('offline');
        onSyncMetaChange?.(false);
      }
      return next;
    });
  }, [onSyncMetaChange]);

  const handleResumeFromBanner = useCallback(() => {
    setOfflineLocked(false);
    offlineLockedRef.current = false;
    void syncFeed(true);
  }, [syncFeed]);

  const getLocalized = useCallback(
    (rawEn: string, forceOriginal?: boolean) => {
      if (forceOriginal || !translationEnabled || localLangMode === 'en') {
        return normalizeEnKey(rawEn);
      }
      return localizePolymarketText(rawEn, localLangMode, zhCnMap, true);
    },
    [translationEnabled, localLangMode, zhCnMap]
  );

  // Strict 5-category isolation (maintained even when searching!)
  const filteredEvents = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();

    const matchesCategory = (ev: PolymarketEventItem) => {
      if (activeCategory === 'sports') return ev.category === 'sports';
      if (activeCategory === 'hot') return ev.category !== 'sports';
      return ev.category === activeCategory;
    };

    const matchesQuery = (ev: PolymarketEventItem) => {
      if (!q) return true;
      const enTitle = ev.titleEn.toLowerCase();
      const cnTitle = (zhCnMap.get(normalizeEnKey(ev.titleEn)) || '').toLowerCase();
      const twTitle = cnTitle ? convertZhCnToZhTw(cnTitle).toLowerCase() : '';
      const localizedTitle = getLocalized(ev.titleEn).toLowerCase();
      if (
        enTitle.includes(q) ||
        cnTitle.includes(q) ||
        twTitle.includes(q) ||
        localizedTitle.includes(q)
      ) {
        return true;
      }
      if (ev.sportsLeague && ev.sportsLeague.toLowerCase().includes(q)) return true;
      if (ev.relatedAssets.some((a) => a.label.toLowerCase().includes(q))) return true;
      return ev.options.some((opt) => {
        const optEn = opt.labelEn.toLowerCase();
        const optLoc = getLocalized(opt.labelEn).toLowerCase();
        if (optEn.includes(q) || optLoc.includes(q)) return true;
        if (opt.threeWayTriad) {
          return opt.threeWayTriad.some(
            (c) =>
              c.labelEn.toLowerCase().includes(q) ||
              getLocalized(c.labelEn).toLowerCase().includes(q)
          );
        }
        return false;
      });
    };

    const list = events.filter((ev) => matchesCategory(ev) && matchesQuery(ev));

    if (activeCategory === 'sports') {
      return [...list].sort((a, b) => {
        if (a.isSettled !== b.isSettled) return a.isSettled ? 1 : -1;
        return b.volume24hr - a.volume24hr;
      });
    }

    return [...list].sort((a, b) => b.volume24hr - a.volume24hr);
  }, [events, activeCategory, debouncedSearchQuery, zhCnMap, getLocalized]);

  // 24h Probability Anomaly Radar: non-sports only, NOT oracle-frozen, listed >= 24h, volume24hr >= $100K
  const radarAnomalies = useMemo(() => {
    const nowMs = Date.now();
    return events
      .filter((ev) => {
        if (ev.category === 'sports') return false;
        if (ev.isOracleVerifying || ev.isSettled) return false;
        if (ev.volume24hr < 100_000) return false;
        if (!isListedAtLeast24h(ev, nowMs)) return false;
        if (ev.oneDayChangePctPts === null || !Number.isFinite(ev.oneDayChangePctPts)) return false;
        return Math.abs(ev.oneDayChangePctPts) >= 0.05;
      })
      .sort((a, b) => Math.abs(b.oneDayChangePctPts || 0) - Math.abs(a.oneDayChangePctPts || 0))
      .slice(0, 6);
  }, [events]);

  // Desktop split auto-selects first visible card when switching categories cleanly
  useEffect(() => {
    if (!isDesktopMd) return;
    if (selectedEventId && filteredEvents.some((e) => e.id === selectedEventId)) {
      return;
    }
    if (filteredEvents.length > 0) {
      setSelectedEventId(filteredEvents[0].id);
    } else if (events.length > 0 && !selectedEventId) {
      setSelectedEventId(events[0].id);
    }
  }, [isDesktopMd, filteredEvents, events, selectedEventId]);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) || null,
    [events, selectedEventId]
  );

  // Load 24H / 7D / 30D probability curve when selectedEvent or timeframe changes
  useEffect(() => {
    if (!selectedEvent) {
      setCurveState({ points: [], isLiveCurve: false, loading: false });
      return;
    }

    const fallbackPts = buildProbabilityCurvePoints(selectedEvent, curveTimeframe);
    setCurveState({ points: fallbackPts, isLiveCurve: false, loading: !offlineLocked });

    if (offlineLocked) {
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    void fetchPolymarketPricesHistory(selectedEvent, curveTimeframe, controller.signal)
      .then((res) => {
        if (cancelled) return;
        setCurveState({
          points: res.points.length >= 2 ? res.points : fallbackPts,
          isLiveCurve: res.isLiveCurve,
          loading: false,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setCurveState({ points: fallbackPts, isLiveCurve: false, loading: false });
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedEvent, curveTimeframe, offlineLocked]);

  const effectiveDetailOriginal = useMemo(() => {
    if (detailTextMode === 'original') return true;
    if (detailTextMode === 'translated') return false;
    return !translationEnabled || localLangMode === 'en';
  }, [detailTextMode, translationEnabled, localLangMode]);

  const effectiveDetailLang: PolymarketLangMode = useMemo(() => {
    if (effectiveDetailOriginal) return 'en';
    return localLangMode === 'en' ? 'zh-CN' : localLangMode;
  }, [effectiveDetailOriginal, localLangMode]);

  const getDetailText = useCallback(
    (rawEn: string) => {
      if (effectiveDetailOriginal) return normalizeEnKey(rawEn);
      return localizePolymarketText(rawEn, effectiveDetailLang, zhCnMap, true);
    },
    [effectiveDetailOriginal, effectiveDetailLang, zhCnMap]
  );

  const renderEventCard = (ev: PolymarketEventItem) => {
    const isSelected = selectedEventId === ev.id;
    const isSports = ev.category === 'sports';
    const titleText = getLocalized(ev.titleEn);
    const vol24hText = formatPolymarketVolume(ev.volume24hr, localLangMode);
    const totalVolText = formatPolymarketVolume(ev.totalVolume, localLangMode);
    const deltaInfo = formatDeltaBadge(ev.oneDayChangePctPts);
    const deltaTheme = getMarketTrendTheme(language, (ev.oneDayChangePctPts ?? 0) >= 0);

    const primaryOpt = ev.options[0];
    const hasThreeWay = Boolean(
      isSports && primaryOpt?.threeWayTriad && primaryOpt.threeWayTriad.length === 3
    );

    const previewOptions = [...ev.options]
      .sort((a, b) => {
        if (a.isOtherPlaceholder !== b.isOtherPlaceholder) {
          return a.isOtherPlaceholder ? 1 : -1;
        }
        return 0;
      })
      .slice(0, 3);

    return (
      <div
        key={ev.id}
        role="button"
        tabIndex={0}
        onClick={() => setSelectedEventId(ev.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSelectedEventId(ev.id);
          }
        }}
        className={`ios-list-cv w-full text-start rounded-2xl p-3 sm:p-3.5 border transition-all cursor-pointer select-none flex flex-col justify-between gap-2.5 shadow-2xs ${
          ev.isSettled ? 'opacity-75' : ''
        } ${
          isSelected
            ? 'bg-white dark:bg-[#242426] border-blue-500/75 dark:border-blue-400/75 ring-1 ring-blue-500/20'
            : 'bg-white dark:bg-[#1C1C1E] border-black/[0.06] dark:border-white/[0.08] hover:border-blue-400/50 dark:hover:border-blue-400/40'
        }`}
      >
        {/* Top Metadata Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            {isSports ? (
              <>
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 truncate max-w-[140px]">
                  {ev.sportsLeague || copy.catLabels.sports}
                </span>
                <span className="text-[10.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 inline-flex items-center gap-1">
                  <Clock className="w-2.5 h-2.5 shrink-0" />
                  {formatSportsLocalTime(ev.sportsStartIso, ev.sportsUtcDate)}
                </span>
                {ev.mergedMarketCount > 1 && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-neutral-300">
                    {copy.mergedMarketsLabel(ev.mergedMarketCount)}
                  </span>
                )}
                {ev.isSettled && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-neutral-200/80 dark:bg-neutral-700/80 text-neutral-600 dark:text-neutral-300">
                    {copy.settledTag}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300">
                {copy.catLabels[ev.category]}
              </span>
            )}

            {ev.isOracleVerifying && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <ShieldAlert className="w-3 h-3 shrink-0" />
                {copy.oracleVerifying}
              </span>
            )}
          </div>

          {deltaInfo.text !== null && (
            <span
              className={`shrink-0 text-[11px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-md ${
                deltaInfo.isNeutralZero
                  ? 'bg-neutral-500/10 text-neutral-500 dark:text-neutral-400'
                  : deltaTheme.badgeClass
              }`}
            >
              {deltaInfo.text}
            </span>
          )}
        </div>

        {/* Event Title */}
        <h3 className="font-bold text-[13.5px] sm:text-[14px] text-neutral-900 dark:text-neutral-50 leading-snug line-clamp-2">
          {titleText}
        </h3>

        {/* Outcome Body */}
        {isSports ? (
          hasThreeWay && primaryOpt?.threeWayTriad ? (
            /* 3-Way Soccer: Home / Draw / Away + 3-Segment Proportional Bar */
            <div className="space-y-1.5">
              <div className="h-2 w-full rounded-full overflow-hidden flex bg-black/[0.06] dark:bg-white/[0.08]">
                {primaryOpt.threeWayTriad.map((cell) => {
                  const pct = clampPercent(cell.prob, 2, 96);
                  const segColor =
                    cell.role === 'home'
                      ? 'bg-emerald-500'
                      : cell.role === 'draw'
                      ? 'bg-neutral-400 dark:bg-neutral-500'
                      : 'bg-sky-500';
                  return (
                    <div
                      key={cell.role}
                      style={{ width: `${pct}%` }}
                      className={`${segColor} h-full transition-all`}
                    />
                  );
                })}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {primaryOpt.threeWayTriad.map((cell) => {
                  const roleLabel =
                    cell.role === 'draw' ? copy.drawLabel : getLocalized(cell.labelEn);
                  const dotColor =
                    cell.role === 'home'
                      ? 'bg-emerald-500'
                      : cell.role === 'draw'
                      ? 'bg-neutral-400'
                      : 'bg-sky-500';
                  return (
                    <div
                      key={cell.role}
                      className="rounded-xl px-2 py-1.5 bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.04] dark:border-white/[0.06] text-center min-w-0"
                    >
                      <div className="flex items-center justify-center gap-1 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                        <span className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 truncate">
                          {roleLabel}
                        </span>
                      </div>
                      <div className="text-[12.5px] font-black font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5">
                        {formatProbOrOdds(cell.prob, displayUnit)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : primaryOpt ? (
            /* Binary Sports: Dual-Color Confrontation Bar */
            (() => {
              const [leftSideRaw, rightSideRaw] = extractBinarySportsSides(ev, primaryOpt);
              const leftLabel = getLocalized(leftSideRaw);
              const rightLabel = getLocalized(rightSideRaw);
              const leftProb = clampPercent(primaryOpt.prob, 0, 100);
              const rightProb = clampPercent(primaryOpt.noProb, 0, 100);
              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                    <span className="text-emerald-700 dark:text-emerald-400 truncate max-w-[46%]">
                      {leftLabel} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatProbOrOdds(leftProb, displayUnit)}
                      </span>
                    </span>
                    <span className="text-sky-700 dark:text-sky-400 truncate max-w-[46%] text-end">
                      <span className="font-mono tabular-nums">
                        {formatProbOrOdds(rightProb, displayUnit)}
                      </span>{' '}
                      · {rightLabel}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-sky-500/80 dark:bg-sky-500/70">
                    <div
                      style={{ width: `${Math.max(4, Math.min(96, leftProb))}%` }}
                      className="h-full bg-emerald-500 transition-all"
                    />
                  </div>
                  {ev.options.length > 1 && (
                    <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 flex items-center justify-between pt-0.5">
                      <span className="truncate">{copy.moreOptionsCue(ev.options.length)}</span>
                      <ChevronRight className="w-3 h-3 shrink-0" />
                    </div>
                  )}
                </div>
              );
            })()
          ) : null
        ) : ev.isBinary && primaryOpt ? (
          /* Single Binary Non-Sports: Symmetric YES / NO blocks (no extra polarity tag) */
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl px-2.5 py-2 bg-emerald-500/[0.08] dark:bg-emerald-500/[0.14] border border-emerald-500/20 flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                {copy.yesLabel}
              </span>
              <span className="text-[13px] font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                {formatProbOrOdds(primaryOpt.prob, displayUnit)}
              </span>
            </div>
            <div className="rounded-xl px-2.5 py-2 bg-rose-500/[0.08] dark:bg-rose-500/[0.14] border border-rose-500/20 flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                {copy.noLabel}
              </span>
              <span className="text-[13px] font-black font-mono tabular-nums text-rose-700 dark:text-rose-300">
                {formatProbOrOdds(primaryOpt.noProb, displayUnit)}
              </span>
            </div>
          </div>
        ) : (
          /* Multi-Option Event: Original Question Polarity + YES/NO + Unlisted Field Pinned Bottom */
          <div className="space-y-1.5">
            {previewOptions.map((opt) => {
              const optTitle = opt.isOtherPlaceholder
                ? copy.otherUnlistedLabel
                : getLocalized(opt.labelEn);
              const optYes = formatProbOrOdds(opt.prob, displayUnit);
              const optNo = formatProbOrOdds(opt.noProb, displayUnit);
              return (
                <div
                  key={opt.id}
                  className={`rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 ${
                    opt.isOtherPlaceholder
                      ? 'border border-dashed border-neutral-300 dark:border-neutral-600 bg-neutral-50/70 dark:bg-[#232325]'
                      : 'bg-[#F2F2F7]/85 dark:bg-[#2C2C2E]/85 border border-black/[0.04] dark:border-white/[0.06]'
                  }`}
                >
                  <span
                    className={`text-[11.5px] font-semibold truncate flex-1 min-w-0 ${
                      opt.isOtherPlaceholder
                        ? 'text-neutral-500 dark:text-neutral-400'
                        : 'text-neutral-800 dark:text-neutral-100'
                    }`}
                  >
                    {optTitle}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[11px]">
                    <span className="font-bold text-emerald-700 dark:text-emerald-300">
                      {copy.yesShort} {optYes}
                    </span>
                    <span className="text-neutral-300 dark:text-neutral-600">/</span>
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      {copy.noShort} {optNo}
                    </span>
                  </div>
                </div>
              );
            })}
            {ev.options.length > 3 && (
              <div className="text-[10.5px] font-semibold text-blue-600 dark:text-blue-400 flex items-center justify-end gap-0.5 pt-0.5">
                <span>{copy.moreOptionsCue(ev.options.length)}</span>
                <ChevronRight className="w-3 h-3 shrink-0" />
              </div>
            )}
          </div>
        )}

        {/* Linked Opening-Gap Assets (Strictly Hidden on Sports) */}
        {!isSports && ev.relatedAssets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {ev.relatedAssets.map((asset) => (
              <button
                key={asset.label}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigateToAsset?.(asset);
                }}
                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10.5px] font-mono font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/25 transition-colors cursor-pointer"
              >
                <span>{asset.label}</span>
                <ArrowUpRight className="w-2.5 h-2.5 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Bottom Volume & Deadline Metadata */}
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-black/[0.05] dark:border-white/[0.06] text-[10.5px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
          <div className="flex items-center gap-2.5 min-w-0 truncate">
            <span>
              {copy.vol24hLabel} {vol24hText}
            </span>
            <span>
              {copy.totalVolLabel} {totalVolText}
            </span>
          </div>
          <span className="shrink-0">
            {copy.endLabel} {ev.endDate}
          </span>
        </div>
      </div>
    );
  };

  const renderDetailContent = (ev: PolymarketEventItem, isMobileDrawer: boolean) => {
    const isSports = ev.category === 'sports';
    const titleText = getDetailText(ev.titleEn);
    const deltaInfo = formatDeltaBadge(ev.oneDayChangePctPts);
    const deltaTheme = getMarketTrendTheme(language, (ev.oneDayChangePctPts ?? 0) >= 0);

    const curvePts =
      curveState.points.length >= 2
        ? curveState.points
        : buildProbabilityCurvePoints(ev, curveTimeframe);
    const vals = curvePts.map((p) => p.prob);
    const rawMin = vals.length > 0 ? Math.min(...vals) : 0;
    const rawMax = vals.length > 0 ? Math.max(...vals) : 100;
    const span = Math.max(4, rawMax - rawMin);
    const plotMin = Math.max(0, rawMin - span * 0.18);
    const plotMax = Math.min(100, rawMax + span * 0.18);
    const plotSpan = Math.max(1, plotMax - plotMin);

    const W = 380;
    const H = 104;
    const PX = 10;
    const PY = 14;
    const mapX = (idx: number) =>
      curvePts.length <= 1 ? PX : PX + (idx / (curvePts.length - 1)) * (W - PX * 2);
    const mapY = (prob: number) => PY + ((plotMax - prob) / plotSpan) * (H - PY * 2);

    const polyPoints = curvePts
      .map((pt, i) => `${mapX(i).toFixed(1)},${mapY(pt.prob).toFixed(1)}`)
      .join(' ');
    const areaPath =
      curvePts.length >= 2
        ? `M ${mapX(0).toFixed(1)} ${(H - PY).toFixed(1)} ${curvePts
            .map((pt, i) => `L ${mapX(i).toFixed(1)} ${mapY(pt.prob).toFixed(1)}`)
            .join(' ')} L ${mapX(curvePts.length - 1).toFixed(1)} ${(H - PY).toFixed(1)} Z`
        : '';

    const hoverPt =
      curveHoverIdx !== null && curvePts[curveHoverIdx] ? curvePts[curveHoverIdx] : null;
    const activePt = hoverPt || curvePts[curvePts.length - 1] || null;

    const updateHoverFromClientX = (clientX: number) => {
      if (!curveSvgRef.current || curvePts.length < 2) return;
      const rect = curveSvgRef.current.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.max(0, Math.min(curvePts.length - 1, Math.round(ratio * (curvePts.length - 1))));
      setCurveHoverIdx(idx);
    };

    const spreadInfo = computeSpreadConfidence(ev);
    const spreadText =
      effectiveDetailLang === 'zh-TW'
        ? spreadInfo.labelZhTw
        : effectiveDetailLang === 'en'
        ? spreadInfo.labelEn
        : spreadInfo.labelZhCn;
    const slippageDepthStr = formatPolymarketVolume(
      computeSlippageDepthUsd(ev.liquidity, ev.yesProb),
      effectiveDetailLang
    );
    const kellyCapPct = computeQuarterKellyCapPct(ev.yesProb);
    const riskPoints = buildSettlementRiskPoints(ev, effectiveDetailLang);

    const sortedOptions = [...ev.options].sort((a, b) => {
      if (a.isOtherPlaceholder !== b.isOtherPlaceholder) {
        return a.isOtherPlaceholder ? 1 : -1;
      }
      return 0;
    });

    return (
      <div className="flex flex-col h-full min-h-0">
        {/* Detail Header */}
        <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300">
                {isSports ? ev.sportsLeague || copy.catLabels.sports : copy.catLabels[ev.category]}
              </span>
              {ev.isOracleVerifying && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  <ShieldAlert className="w-3 h-3 shrink-0" />
                  {copy.oracleVerifying}
                </span>
              )}
              {isSports && ev.isSettled && (
                <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300">
                  {copy.settledTag}
                </span>
              )}
            </div>
            <h2 className="text-[15px] sm:text-base font-black text-neutral-900 dark:text-white leading-snug">
              {titleText}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Local Original / Translated Contrast Toggle */}
            <div className="flex items-center rounded-lg bg-[#E5E5EA]/80 dark:bg-[#2C2C2E] p-0.5 border border-black/[0.06] dark:border-white/[0.08] text-[10.5px] font-bold">
              <button
                type="button"
                onClick={() => setDetailTextMode('original')}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  effectiveDetailOriginal
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-2xs'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {copy.enOriginalLabel}
              </button>
              <button
                type="button"
                onClick={() => setDetailTextMode('translated')}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  !effectiveDetailOriginal
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-2xs'
                    : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                {copy.translatedLabel}
              </button>
            </div>
            {isMobileDrawer && (
              <CircleCloseButton
                dataBack
                onClick={() => setSelectedEventId(null)}
                ariaLabel={copy.drawerCloseLabel}
              />
            )}
          </div>
        </div>

        {/* Independent Scrollable Body */}
        <div
          style={{ overscrollBehavior: 'contain' }}
          className={`flex-1 min-h-0 overflow-y-auto pt-3 space-y-3.5 pe-0.5 ${
            isMobileDrawer ? 'pb-[max(1.25rem,env(safe-area-inset-bottom))]' : 'pb-4'
          }`}
        >
          {/* Key Summary Metrics Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl p-2.5 bg-[#F2F2F7] dark:bg-[#2C2C2E]/80 border border-black/[0.05] dark:border-white/[0.07]">
              <div className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.vol24hLabel}
              </div>
              <div className="text-[13px] font-black font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5">
                {formatPolymarketVolume(ev.volume24hr, effectiveDetailLang)}
              </div>
            </div>
            <div className="rounded-xl p-2.5 bg-[#F2F2F7] dark:bg-[#2C2C2E]/80 border border-black/[0.05] dark:border-white/[0.07]">
              <div className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.liqLabel}
              </div>
              <div className="text-[13px] font-black font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5">
                {formatPolymarketVolume(ev.liquidity, effectiveDetailLang)}
              </div>
            </div>
            <div className="rounded-xl p-2.5 bg-[#F2F2F7] dark:bg-[#2C2C2E]/80 border border-black/[0.05] dark:border-white/[0.07]">
              <div className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.endLabel}
              </div>
              <div className="text-[12px] font-bold font-mono tabular-nums text-neutral-900 dark:text-white mt-0.5 truncate">
                {ev.endDate}
              </div>
            </div>
          </div>

          {/* 24H / 7D / 30D Implied Probability Curve */}
          <div className="rounded-2xl p-3 bg-[#F9F9FB] dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-[11.5px] font-bold text-neutral-800 dark:text-neutral-100">
                  {copy.curveTitle}
                </span>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-neutral-500 dark:text-neutral-400">
                  {curveState.isLiveCurve ? copy.curveLiveTag : copy.curveModelTag}
                </span>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-[#E5E5EA]/75 dark:bg-[#2C2C2E] p-0.5 text-[10.5px] font-mono font-bold">
                {(['24H', '7D', '30D'] as PolymarketCurveTimeframe[]).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setCurveTimeframe(tf)}
                    className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                      curveTimeframe === tf
                        ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-2xs'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2 text-[11px] font-mono tabular-nums">
              <div className="flex items-center gap-2">
                <span className="text-[16px] font-black text-blue-600 dark:text-blue-400">
                  {activePt ? formatProbOrOdds(activePt.prob, displayUnit) : '--'}
                </span>
                {activePt && (
                  <span className="text-neutral-500 dark:text-neutral-400">
                    {activePt.timeLabel}
                  </span>
                )}
              </div>
              {deltaInfo.text !== null && (
                <span
                  className={`font-bold px-1.5 py-0.5 rounded ${
                    deltaInfo.isNeutralZero
                      ? 'bg-neutral-500/10 text-neutral-500'
                      : deltaTheme.badgeClass
                  }`}
                >
                  24h {deltaInfo.text}
                </span>
              )}
            </div>

            <svg
              ref={curveSvgRef}
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-24 touch-none select-none overflow-visible"
              onMouseMove={(e) => updateHoverFromClientX(e.clientX)}
              onMouseLeave={() => setCurveHoverIdx(null)}
              onTouchStart={(e) => {
                if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
              }}
              onTouchMove={(e) => {
                if (e.touches[0]) updateHoverFromClientX(e.touches[0].clientX);
              }}
              onTouchEnd={() => setCurveHoverIdx(null)}
            >
              <defs>
                <linearGradient id="pmCurveGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              {areaPath && <path d={areaPath} fill="url(#pmCurveGrad)" />}
              {polyPoints && (
                <polyline
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polyPoints}
                />
              )}
              {curveHoverIdx !== null && curvePts[curveHoverIdx] && (
                <>
                  <line
                    x1={mapX(curveHoverIdx)}
                    x2={mapX(curveHoverIdx)}
                    y1={PY}
                    y2={H - PY}
                    stroke="#94A3B8"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <circle
                    cx={mapX(curveHoverIdx)}
                    cy={mapY(curvePts[curveHoverIdx].prob)}
                    r="4"
                    fill="#2563EB"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                </>
              )}
            </svg>
          </div>

          {/* Microstructure & Position Sizing Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="rounded-xl p-2.5 bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-0.5">
              <div className="text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.spreadConfidenceLabel}
              </div>
              <div
                className={`text-[12.5px] font-black font-mono tabular-nums ${
                  spreadInfo.tier === 'high'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : spreadInfo.tier === 'medium'
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {spreadText}
              </div>
            </div>
            <div className="rounded-xl p-2.5 bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-0.5">
              <div className="text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.slippageDepthLabel}
              </div>
              <div className="text-[13px] font-black font-mono tabular-nums text-neutral-900 dark:text-white">
                {slippageDepthStr}
              </div>
              <div className="text-[10px] text-neutral-400 dark:text-neutral-500">
                {copy.slippageDepthNote}
              </div>
            </div>
            <div className="rounded-xl p-2.5 bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-0.5">
              <div className="text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.kellyCapLabel}
              </div>
              <div className="text-[13px] font-black font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {kellyCapPct.toFixed(1)}%
              </div>
              <div className="text-[10px] text-neutral-400 dark:text-neutral-500">
                {copy.kellyCapNote}
              </div>
            </div>
          </div>

          {/* All Outcomes & Polarity Breakdown */}
          <div className="space-y-2">
            <div className="text-[12px] font-bold text-neutral-800 dark:text-neutral-100">
              {copy.drawerOutcomesTitle(sortedOptions.length)}
            </div>
            <div className="space-y-1.5">
              {sortedOptions.map((opt) => {
                if (isSports && opt.threeWayTriad && opt.threeWayTriad.length === 3) {
                  return (
                    <div
                      key={opt.id}
                      className="rounded-xl p-2.5 bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 border border-black/[0.05] dark:border-white/[0.07] space-y-2"
                    >
                      <div className="text-[11.5px] font-bold text-neutral-800 dark:text-neutral-100">
                        {getDetailText(opt.labelEn)}
                      </div>
                      <div className="h-2 w-full rounded-full overflow-hidden flex">
                        {opt.threeWayTriad.map((cell) => (
                          <div
                            key={cell.role}
                            style={{ width: `${clampPercent(cell.prob, 2, 96)}%` }}
                            className={
                              cell.role === 'home'
                                ? 'bg-emerald-500'
                                : cell.role === 'draw'
                                ? 'bg-neutral-400'
                                : 'bg-sky-500'
                            }
                          />
                        ))}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {opt.threeWayTriad.map((cell) => (
                          <div
                            key={cell.role}
                            className="rounded-lg bg-white dark:bg-[#1C1C1E] px-2 py-1 text-center"
                          >
                            <div className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
                              {cell.role === 'draw' ? copy.drawLabel : getDetailText(cell.labelEn)}
                            </div>
                            <div className="text-[12px] font-black font-mono tabular-nums text-neutral-900 dark:text-white">
                              {formatProbOrOdds(cell.prob, displayUnit)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }

                if (isSports && !ev.isBinary) {
                  const [leftRaw, rightRaw] = extractBinarySportsSides(ev, opt);
                  const leftProb = clampPercent(opt.prob, 0, 100);
                  const rightProb = clampPercent(opt.noProb, 0, 100);
                  return (
                    <div
                      key={opt.id}
                      className="rounded-xl p-2.5 bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 border border-black/[0.05] dark:border-white/[0.07] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                        <span className="text-emerald-700 dark:text-emerald-300 truncate">
                          {getDetailText(leftRaw)} · {formatProbOrOdds(leftProb, displayUnit)}
                        </span>
                        <span className="text-sky-700 dark:text-sky-300 truncate">
                          {formatProbOrOdds(rightProb, displayUnit)} · {getDetailText(rightRaw)}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full overflow-hidden flex bg-sky-500/80">
                        <div
                          style={{ width: `${Math.max(4, Math.min(96, leftProb))}%` }}
                          className="h-full bg-emerald-500"
                        />
                      </div>
                    </div>
                  );
                }

                const optTitle = opt.isOtherPlaceholder
                  ? copy.otherUnlistedLabel
                  : getDetailText(opt.labelEn);
                const optDelta = formatDeltaBadge(opt.oneDayChangePctPts);
                const optDeltaTheme = getMarketTrendTheme(
                  language,
                  (opt.oneDayChangePctPts ?? 0) >= 0
                );

                return (
                  <div
                    key={opt.id}
                    className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 ${
                      opt.isOtherPlaceholder
                        ? 'border border-dashed border-neutral-300 dark:border-neutral-600 bg-neutral-50/70 dark:bg-[#232325]'
                        : 'bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 border border-black/[0.04] dark:border-white/[0.07]'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[12px] font-bold text-neutral-900 dark:text-neutral-100 leading-snug">
                        {optTitle}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
                        <span>
                          {copy.totalVolLabel}{' '}
                          {formatPolymarketVolume(opt.volume, effectiveDetailLang)}
                        </span>
                        {optDelta.text !== null && (
                          <span
                            className={
                              optDelta.isNeutralZero ? 'text-neutral-500' : optDeltaTheme.textClass
                            }
                          >
                            {optDelta.text}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[11.5px]">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-bold">
                        {copy.yesShort} {formatProbOrOdds(opt.prob, displayUnit)}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 font-bold">
                        {copy.noShort} {formatProbOrOdds(opt.noProb, displayUnit)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Linked Opening-Gap Assets */}
          {!isSports && ev.relatedAssets.length > 0 && (
            <div className="rounded-xl p-2.5 bg-amber-500/[0.07] dark:bg-amber-500/[0.1] border border-amber-500/20 space-y-1.5">
              <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                {copy.openingGapHint}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ev.relatedAssets.map((asset) => (
                  <button
                    key={asset.label}
                    type="button"
                    onClick={() => {
                      setSelectedEventId(null);
                      onNavigateToAsset?.(asset);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold bg-white dark:bg-[#1C1C1E] text-amber-800 dark:text-amber-200 border border-amber-500/30 hover:border-amber-500 transition-colors cursor-pointer shadow-2xs"
                  >
                    <span>{asset.label}</span>
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3 Settlement Risk Controls */}
          <div className="rounded-2xl p-3 bg-[#F2F2F7]/85 dark:bg-[#242426] border border-black/[0.05] dark:border-white/[0.07] space-y-2">
            <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-neutral-800 dark:text-neutral-100">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>{copy.riskPointsTitle}</span>
            </div>
            <ol className="space-y-1.5 text-[11.5px] text-neutral-600 dark:text-neutral-300 leading-relaxed list-decimal ps-4">
              {riskPoints.map((pt, i) => (
                <li key={i}>{pt}</li>
              ))}
            </ol>
          </div>

          {/* Read-only Disclaimer */}
          <div className="flex items-start gap-1.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 leading-relaxed px-0.5">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{copy.drawerDisclaimer}</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden gap-2">
      {/* Offline Snapshot Locked Banner */}
      {offlineLocked && (
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-amber-500/12 dark:bg-amber-500/18 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-[11.5px] font-semibold">
          <div className="flex items-center gap-1.5 min-w-0">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{copy.offlineBannerTitle}</span>
          </div>
          <button
            type="button"
            onClick={handleResumeFromBanner}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
          >
            <Unlock className="w-3 h-3 shrink-0" />
            <span>{copy.offlineBannerResume}</span>
          </button>
        </div>
      )}

      {/* 5-Category Bar: Hot | Politics | Economy | Tech | Sports */}
      <div className="shrink-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] flex-1 min-w-0">
          {copy.cats.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`flex-1 min-w-max whitespace-nowrap shrink-0 px-3 py-1 rounded-full text-[12px] sm:text-[12.5px] transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white text-neutral-950 dark:bg-[#3A3A3C] dark:text-white shadow-[0_1px_4px_rgba(0,0,0,0.08)] font-bold'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 font-semibold'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Desktop US/CME Market Status & Source Status */}
        <div className="hidden md:flex items-center gap-2 shrink-0 text-[11px] font-semibold">
          <span
            className={`px-2 py-1 rounded-lg border ${
              usSession.hasGapRisk
                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                : 'bg-black/[0.04] dark:bg-white/[0.06] text-neutral-600 dark:text-neutral-300 border-black/[0.05] dark:border-white/[0.08]'
            }`}
          >
            {usSessionLabel}
          </span>
          <span
            className={`px-2 py-1 rounded-lg border ${
              isOfflineSnapshot || offlineLocked
                ? 'bg-neutral-500/10 text-neutral-600 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08]'
                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
            }`}
          >
            {isOfflineSnapshot || offlineLocked
              ? copy.offlineBadge
              : sourceLayer === 'proxy'
              ? copy.proxyBadge
              : copy.liveBadge}
          </span>
        </div>
      </div>

      {/* Mobile 2-Row Compact Toolbar (Row 1: Search + Offline Snapshot Toggle; Row 2: h-8 Prob/Odds + Trans + 简/繁/EN) */}
      <div className="shrink-0 space-y-1.5">
        {/* Row 1 */}
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={rawSearchInput}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                const val = (e.target as HTMLInputElement).value;
                setRawSearchInput(val);
                setDebouncedSearchQuery(val);
              }}
              onChange={(e) => setRawSearchInput(e.target.value)}
              placeholder={copy.searchPlaceholder}
              className="w-full h-8 ps-8 pe-12 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.08] dark:border-white/[0.1] text-base sm:text-[12.5px] text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-blue-500/70"
            />
            {rawSearchInput && (
              <button
                type="button"
                onClick={() => {
                  setRawSearchInput('');
                  setDebouncedSearchQuery('');
                }}
                aria-label={copy.clearSearchLabel}
                className="absolute end-1.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-100 inline-flex items-center gap-0.5 cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>{copy.clearSearchLabel}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleToggleOfflineLock}
            className={`h-8 shrink-0 px-2.5 rounded-xl border text-[11.5px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
              offlineLocked
                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                : 'bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200 border-black/[0.08] dark:border-white/[0.1] hover:border-blue-400/50'
            }`}
          >
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>{offlineLocked ? copy.offlineButtonOn : copy.offlineButtonOff}</span>
          </button>
        </div>

        {/* Row 2 (32px height): Left Prob%/Odds + Right Independent Translate Switch + 简/繁/EN */}
        <div className="h-8 flex items-center justify-between gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {/* Left: Probability % vs Decimal Odds */}
          <div className="h-8 inline-flex items-center rounded-xl bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] p-0.5 border border-black/[0.06] dark:border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={() => setDisplayUnit('prob')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                displayUnit === 'prob'
                  ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-2xs'
                  : 'text-neutral-600 dark:text-neutral-400'
              }`}
            >
              {copy.probUnitLabel}
            </button>
            <button
              type="button"
              onClick={() => setDisplayUnit('odds')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors cursor-pointer ${
                displayUnit === 'odds'
                  ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-2xs'
                  : 'text-neutral-600 dark:text-neutral-400'
              }`}
            >
              {copy.oddsUnitLabel}
            </button>
          </div>

          {/* Right: Translation Master Switch + 简 / 繁 / EN */}
          <div className="h-8 flex items-center gap-1.5 shrink-0">
            {isTranslating && translationEnabled && localLangMode !== 'en' && (
              <span className="hidden sm:inline text-[10.5px] font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
                {copy.translatingHint}
              </span>
            )}
            <button
              type="button"
              onClick={handleToggleTranslation}
              className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                translationEnabled && localLangMode !== 'en'
                  ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/30'
                  : 'bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-400 border-black/[0.08] dark:border-white/[0.1]'
              }`}
            >
              <Languages className="w-3.5 h-3.5 shrink-0" />
              <span>
                {translationEnabled && localLangMode !== 'en'
                  ? copy.translateOn
                  : copy.translateOff}
              </span>
            </button>

            <div className="h-8 inline-flex items-center rounded-xl bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] p-0.5 border border-black/[0.06] dark:border-white/[0.08]">
              {(
                [
                  { id: 'zh-CN', label: '简' },
                  { id: 'zh-TW', label: '繁' },
                  { id: 'en', label: 'EN' },
                ] as Array<{ id: PolymarketLangMode; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectLangMode(item.id)}
                  className={`h-7 px-2 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    localLangMode === item.id
                      ? 'bg-white dark:bg-[#3A3A3C] text-neutral-900 dark:text-white shadow-2xs'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Mobile US/CME Market Session Indicator */}
        <div className="flex md:hidden items-center justify-between gap-2 text-[10.5px] font-semibold px-0.5">
          <span
            className={
              usSession.hasGapRisk
                ? 'text-amber-700 dark:text-amber-300 truncate'
                : 'text-neutral-500 dark:text-neutral-400 truncate'
            }
          >
            {usSessionLabel}
          </span>
          <span className="shrink-0 text-neutral-500 dark:text-neutral-400">
            {isOfflineSnapshot || offlineLocked
              ? copy.offlineBadge
              : sourceLayer === 'proxy'
              ? copy.proxyBadge
              : copy.liveBadge}
          </span>
        </div>
      </div>

      {/* Main Responsive Split Container: <768px Single Flow | >=768px 58% Left List + 42% Right Detail */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-3 overflow-hidden">
        {/* Left List Zone (58% width on >=768px) */}
        <div className="flex-1 md:flex-none md:w-[58%] min-h-0 overflow-y-auto space-y-2.5 pe-0.5 pb-[calc(env(safe-area-inset-bottom)+72px)] md:pb-2">
          {/* 24h Probability Anomaly Radar (Politics / Economy / Tech only, >=24h listed, >=$100K, not oracle-frozen) */}
          {activeCategory !== 'sports' && !debouncedSearchQuery.trim() && (
            <div className="rounded-2xl p-2.5 bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] space-y-2 shadow-2xs">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-[12px] font-black text-neutral-900 dark:text-white truncate">
                    {copy.radarTitle}
                  </span>
                </div>
                <span className="text-[10px] font-medium text-neutral-400 dark:text-neutral-500 truncate">
                  {copy.radarSubtitle}
                </span>
              </div>

              {radarAnomalies.length === 0 ? (
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 px-1 py-1">
                  {copy.radarEmpty}
                </div>
              ) : (
                <div className="flex items-stretch gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-0.5">
                  {radarAnomalies.map((ev) => {
                    const deltaInfo = formatDeltaBadge(ev.oneDayChangePctPts);
                    const deltaTheme = getMarketTrendTheme(
                      language,
                      (ev.oneDayChangePctPts ?? 0) >= 0
                    );
                    const isActive = selectedEventId === ev.id;
                    return (
                      <button
                        key={`radar-${ev.id}`}
                        type="button"
                        onClick={() => setSelectedEventId(ev.id)}
                        className={`shrink-0 w-[188px] text-start rounded-xl p-2 border transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                          isActive
                            ? 'bg-blue-500/[0.08] border-blue-500/60 dark:border-blue-400/60'
                            : 'bg-[#F2F2F7]/80 dark:bg-[#2C2C2E]/85 border-black/[0.04] dark:border-white/[0.06] hover:border-blue-400/50'
                        }`}
                      >
                        <div className="text-[11px] font-bold text-neutral-900 dark:text-neutral-100 line-clamp-2 leading-snug">
                          {getLocalized(ev.titleEn)}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 font-mono tabular-nums text-[11px]">
                          <span className="font-black text-neutral-900 dark:text-white">
                            {formatProbOrOdds(ev.yesProb, displayUnit)}
                          </span>
                          {deltaInfo.text && (
                            <span
                              className={`font-bold px-1 py-0.5 rounded ${
                                deltaInfo.isNeutralZero
                                  ? 'text-neutral-500'
                                  : deltaTheme.badgeClass
                              }`}
                            >
                              {deltaInfo.text}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Event Cards Grid (2 Columns on >=768px / Single Column on Mobile) */}
          {filteredEvents.length === 0 ? (
            <div className="rounded-2xl p-6 bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-center space-y-1.5">
              <div className="text-[13.5px] font-bold text-neutral-800 dark:text-neutral-100">
                {copy.emptyTitle}
              </div>
              <div className="text-[11.5px] text-neutral-500 dark:text-neutral-400">
                {copy.emptyDesc}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredEvents.map((ev) => renderEventCard(ev))}
            </div>
          )}

          {/* Read-only Footer Note */}
          <div className="text-[10.5px] text-neutral-400 dark:text-neutral-500 text-center px-2 pt-1">
            {copy.disclaimer}
          </div>
        </div>

        {/* Right Persistent Detail Panel (42% width on >=768px) */}
        <div className="hidden md:flex md:w-[42%] min-h-0 flex-col rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-3.5 shadow-2xs overflow-hidden">
          {selectedEvent ? (
            renderDetailContent(selectedEvent, false)
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-neutral-400 dark:text-neutral-500">
              {copy.emptyTitle}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Bottom Sheet Detail Drawer (<768px, Portal z-50 covering floating buttons) */}
      {showMobileSheet &&
        selectedEvent &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 flex flex-col justify-end ${
              portalTheme.isDark ? 'dark' : ''
            } ${portalTheme.isAmoled ? 'amoled-mode' : ''}`}
          >
            <div
              className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
              onClick={() => setSelectedEventId(null)}
            />
            <div className="relative z-10 w-full max-h-[88dvh] rounded-t-3xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-black border-t border-black/[0.08] dark:border-white/[0.12] px-4 pt-3 shadow-2xl flex flex-col overflow-hidden">
              <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-600 mx-auto mb-2.5 shrink-0" />
              {renderDetailContent(selectedEvent, true)}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default PolymarketPulsePanel;
