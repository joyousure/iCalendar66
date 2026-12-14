import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Info,
  Languages,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react';
import type { Language } from '../types/calendar';
import { getMarketTrendTheme } from '../utils/financeService';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { CircleCloseButton } from './IosNavChrome';
import {
  type PolymarketCategory,
  type PolymarketDisplayUnit,
  type PolymarketEventItem,
  type PolymarketLangMode,
  type PolymarketRelatedAsset,
  type PolymarketSourceLayer,
  BUILTIN_POLYMARKET_SNAPSHOT,
  buildProbabilityCurvePoints,
  buildSettlementRiskPoints,
  computeQuarterKellyCapPct,
  computeSlippageDepthUsd,
  convertZhCnToZhTw,
  fetchPolymarketMacroPulse,
  formatPolymarketVolume,
  formatProbOrOdds,
  loadPolymarketSnapshotSafe,
  loadValidZhCacheFromLocalStorage,
  localizePolymarketText,
  normalizeEnKey,
  resetPolymarketTranslateBreaker,
  resolvePolymarketLangMode,
  resolveSimplifiedTranslations,
  translateWithLocalFinanceDict,
} from '../utils/polymarketService';

interface PolymarketPulsePanelProps {
  language: Language;
  refreshTrigger: number;
  onSyncMetaChange?: (isSyncing: boolean, updatedAt?: string) => void;
  onOverlayVisibilityChange?: (isOpen: boolean) => void;
  onNavigateToAsset?: (asset: PolymarketRelatedAsset) => void;
  onToast?: (msg: string) => void;
}

interface UiDictionary {
  cats: Array<{ id: PolymarketCategory; label: string }>;
  catLabels: Record<Exclude<PolymarketCategory, 'hot'>, string>;
  searchPlaceholder: string;
  clearSearchLabel: string;
  offlineBadge: string;
  liveBadge: string;
  proxyBadge: string;
  translatingHint: string;
  translateOn: string;
  translateOff: string;
  radarTitle: string;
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
  enOriginalLabel: string;
  translatedLabel: string;
  curveTitle: string;
  slippageDepthLabel: string;
  slippageDepthNote: string;
  kellyCapLabel: string;
  kellyCapNote: string;
  riskPointsTitle: string;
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
    searchPlaceholder: '双语搜索议题/球队/资产',
    clearSearchLabel: '清空搜索',
    offlineBadge: '内置/离线快照',
    liveBadge: '实时盘口',
    proxyBadge: '代理实时',
    translatingHint: '译文同步中',
    translateOn: '译 开',
    translateOff: '译 关',
    radarTitle: '24h 异动雷达',
    radarEmpty: '当前政经科技盘口波动平稳',
    oracleVerifying: '预言机核验中',
    settledTag: '已完赛/结算中',
    otherUnlistedLabel: '未列名群体',
    yesShort: 'YES',
    noShort: 'NO',
    yesLabel: '是 (Yes)',
    noLabel: '否 (No)',
    drawLabel: '平局',
    vol24hLabel: '24h量',
    totalVolLabel: '总成交',
    liqLabel: '流动性',
    endLabel: '截止',
    mergedMarketsLabel: (n) => `同场合并 ${n} 盘口`,
    moreOptionsCue: (total) => `查看全部 ${total} 项盘口`,
    emptyTitle: '暂无匹配事件',
    emptyDesc: '可切换分类、关闭搜索过滤或点击刷新同步最新盘口。',
    disclaimer:
      '只读预测市场研究参考 · 概率与赔率源自 Polymarket 公开隐含定价，不构成任何交易建议。',
    drawerCloseLabel: '关闭',
    drawerOutcomesTitle: (n) => `盘口拆解与极性明细（${n} 项）`,
    drawerDisclaimer:
      '纯只读事件概率分析面板，无任何下单或钱包交互。点击关联资产标签可跳转对应金融终端。',
    syncedToast: '风向实时盘口已同步',
    syncedOfflineToast: '接口超时，保留最近快照',
    enOriginalLabel: '原文',
    translatedLabel: '译文',
    curveTitle: '24h 盘口隐含概率走势',
    slippageDepthLabel: '1.5% 滑点可吃深度',
    slippageDepthNote: '按流动池曲率估算可承载冲击规模',
    kellyCapLabel: '0.25× 凯利风险上限',
    kellyCapNote: '假设+4%信号偏离下的单笔研究上限',
    riskPointsTitle: '3 条结算风控要点',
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
    searchPlaceholder: '雙語搜尋議題/球隊/資產',
    clearSearchLabel: '清除搜尋',
    offlineBadge: '內建/離線快照',
    liveBadge: '即時盤口',
    proxyBadge: '代理即時',
    translatingHint: '翻譯同步中',
    translateOn: '譯 開',
    translateOff: '譯 關',
    radarTitle: '24h 異動雷達',
    radarEmpty: '當前政經科技盤口波動平穩',
    oracleVerifying: '預言機核驗中',
    settledTag: '已完賽/結算中',
    otherUnlistedLabel: '未列名群體',
    yesShort: 'YES',
    noShort: 'NO',
    yesLabel: '是 (Yes)',
    noLabel: '否 (No)',
    drawLabel: '平局',
    vol24hLabel: '24h量',
    totalVolLabel: '總成交',
    liqLabel: '流動性',
    endLabel: '截止',
    mergedMarketsLabel: (n) => `同場合併 ${n} 盤口`,
    moreOptionsCue: (total) => `查看全部 ${total} 項盤口`,
    emptyTitle: '暫無符合事件',
    emptyDesc: '請嘗試切換分類、清除搜尋關鍵字或點擊重新整理。',
    disclaimer:
      '唯讀預測市場研究參考 · 機率與賠率源自 Polymarket 公開隱含定價，不構成任何交易建議。',
    drawerCloseLabel: '關閉',
    drawerOutcomesTitle: (n) => `盤口拆解與極性明細（${n} 項）`,
    drawerDisclaimer:
      '純唯讀事件機率分析面板，無任何下單或錢包互動。點擊關聯資產標籤可跳轉對應金融終端。',
    syncedToast: '風向即時盤口已同步',
    syncedOfflineToast: '介面逾時，保留最近快照',
    enOriginalLabel: '原文',
    translatedLabel: '譯文',
    curveTitle: '24h 盤口隱含機率走勢',
    slippageDepthLabel: '1.5% 滑點可吃深度',
    slippageDepthNote: '依流動池曲率估算可承載衝擊規模',
    kellyCapLabel: '0.25× 凱利風險上限',
    kellyCapNote: '假設+4%訊號偏離下的單筆研究上限',
    riskPointsTitle: '3 條結算風控要點',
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
    offlineBadge: 'Snapshot',
    liveBadge: 'Live',
    proxyBadge: 'Proxy Live',
    translatingHint: 'Translating',
    translateOn: 'Trans ON',
    translateOff: 'Trans OFF',
    radarTitle: '24h Anomaly Radar',
    radarEmpty: 'No sharp swings across Politics/Economy/Tech',
    oracleVerifying: 'Oracle Verifying',
    settledTag: 'Settled / Closing',
    otherUnlistedLabel: 'Unlisted / Field',
    yesShort: 'YES',
    noShort: 'NO',
    yesLabel: 'Yes',
    noLabel: 'No',
    drawLabel: 'Draw',
    vol24hLabel: '24h Vol',
    totalVolLabel: 'Total',
    liqLabel: 'Liq',
    endLabel: 'Ends',
    mergedMarketsLabel: (n) => `${n} Markets Merged`,
    moreOptionsCue: (total) => `View all ${total} outcomes`,
    emptyTitle: 'No matching events',
    emptyDesc: 'Try switching tabs, clearing search, or refreshing.',
    disclaimer:
      'Read-only prediction market monitor powered by Polymarket implied pricing. Not trading advice.',
    drawerCloseLabel: 'Close',
    drawerOutcomesTitle: (n) => `Outcomes & Polarity (${n})`,
    drawerDisclaimer:
      'Strictly read-only research view. Click an asset tag to jump to the Metal or Energy desk.',
    syncedToast: 'Polymarket odds synced',
    syncedOfflineToast: 'Timeout — kept cached snapshot',
    enOriginalLabel: 'Original',
    translatedLabel: 'Translated',
    curveTitle: '24h Implied Probability Trajectory',
    slippageDepthLabel: '1.5% Slippage Depth',
    slippageDepthNote: 'Estimated executable depth within 1.5% impact',
    kellyCapLabel: '0.25× Kelly Cap',
    kellyCapNote: 'Max single position cap assuming +4% edge',
    riskPointsTitle: '3 Settlement Risk Controls',
  },
};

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

export const PolymarketPulsePanel: React.FC<PolymarketPulsePanelProps> = ({
  language,
  refreshTrigger,
  onSyncMetaChange,
  onOverlayVisibilityChange,
  onNavigateToAsset,
  onToast,
}) => {
  const isDesktopMd = useIsDesktopMd();
  const initialLangMode = useMemo(() => resolvePolymarketLangMode(language), [language]);

  const [localLangMode, setLocalLangMode] = useState<PolymarketLangMode>(initialLangMode);
  const [translationEnabled, setTranslationEnabled] = useState<boolean>(
    initialLangMode !== 'en'
  );
  const [displayUnit, setDisplayUnit] = useState<PolymarketDisplayUnit>('prob');
  const [activeCategory, setActiveCategory] = useState<PolymarketCategory>('hot');

  // Sync default mode when parent app language changes
  useEffect(() => {
    setLocalLangMode(initialLangMode);
    if (initialLangMode === 'en') {
      setTranslationEnabled(false);
    } else {
      setTranslationEnabled(true);
    }
  }, [initialLangMode]);

  const copy = UI_TEXT[localLangMode];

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
  const [curveHoverIdx, setCurveHoverIdx] = useState<number | null>(null);

  const feedSeqRef = useRef(0);
  const sessionRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastRefreshTriggerRef = useRef(refreshTrigger);
  const lastManualSyncAtRef = useRef(0);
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

  // Reset detail local toggle & hover when selected event changes
  useEffect(() => {
    setDetailTextMode('auto');
    setCurveHoverIdx(null);
  }, [selectedEventId]);

  const showMobileSheet = !isDesktopMd && Boolean(selectedEventId);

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
          if (!isMountedRef.current || seq !== feedSeqRef.current) return;
          if (cachedSnap && cachedSnap.events.length > 0) {
            setEvents(cachedSnap.events);
            setIsOfflineSnapshot(true);
            onSyncMetaChange?.(true, formatTimeHHMMSS(cachedSnap.updatedAt));
          }
        }

        const result = await fetchPolymarketMacroPulse(manual, controller.signal);
        if (!isMountedRef.current || seq !== feedSeqRef.current) return;

        if (result.events.length > 0) {
          setEvents(result.events);
          setSourceLayer(result.sourceLayer);
          setIsOfflineSnapshot(result.isOfflineSnapshot);
          onSyncMetaChange?.(false, formatTimeHHMMSS(result.fetchedAt));
          if (manual) {
            onToast?.(result.isOfflineSnapshot ? copy.syncedOfflineToast : copy.syncedToast);
          }
        } else {
          onSyncMetaChange?.(false, formatTimeHHMMSS(result.fetchedAt));
        }
      } catch {
        if (isMountedRef.current && seq === feedSeqRef.current) {
          onSyncMetaChange?.(false);
        }
      }
    },
    [copy.syncedOfflineToast, copy.syncedToast, onSyncMetaChange, onToast]
  );

  // Recursive setTimeout background silent pull (prevents stacked overlapping calls)
  useEffect(() => {
    let active = true;

    const runLoop = async (isFirst: boolean) => {
      if (!active) return;
      await syncFeed(false);
      if (!active) return;
      pollTimerRef.current = window.setTimeout(
        () => {
          void runLoop(false);
        },
        isFirst ? 30_000 : 35_000
      );
    };

    void runLoop(true);

    return () => {
      active = false;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      activeAbortRef.current?.abort();
    };
  }, [syncFeed]);

  // Parent manual refresh button
  useEffect(() => {
    if (refreshTrigger !== lastRefreshTriggerRef.current) {
      lastRefreshTriggerRef.current = refreshTrigger;
      if (refreshTrigger > 0) {
        void syncFeed(true);
      }
    }
  }, [refreshTrigger, syncFeed]);

  // Zero-delay skip when translationEnabled is OFF or localLangMode is EN
  const effectiveTranslationActive = translationEnabled && localLangMode !== 'en';

  useEffect(() => {
    sessionRef.current += 1;
    const mySession = sessionRef.current;

    if (!effectiveTranslationActive || events.length === 0) {
      setIsTranslating(false);
      return;
    }

    const queueEvents =
      activeCategory === 'hot'
        ? events.filter((ev) => ev.category !== 'sports')
        : events.filter((ev) => ev.category === activeCategory);

    const targets = queueEvents.length > 0 ? queueEvents : events;

    let cancelled = false;
    setIsTranslating(true);

    const hardStopTimer = window.setTimeout(() => {
      if (!cancelled && sessionRef.current === mySession) {
        setIsTranslating(false);
      }
    }, 5800);

    void resolveSimplifiedTranslations(targets, {
      translationEnabled: effectiveTranslationActive,
      sessionValid: () => !cancelled && sessionRef.current === mySession,
      maxTotalMs: 5500,
      onPartialUpdate: (partialMap) => {
        if (!cancelled && sessionRef.current === mySession) {
          setZhCnMap((prev) => {
            if (prev.size === 0) return partialMap;
            const merged = new Map(prev);
            for (const [k, v] of partialMap.entries()) {
              merged.set(k, v);
            }
            return merged;
          });
        }
      },
    })
      .then((finalMap) => {
        if (!cancelled && sessionRef.current === mySession) {
          setZhCnMap((prev) => {
            if (prev.size === 0) return finalMap;
            const merged = new Map(prev);
            for (const [k, v] of finalMap.entries()) {
              merged.set(k, v);
            }
            return merged;
          });
          setIsTranslating(false);
        }
      })
      .catch(() => {
        if (!cancelled && sessionRef.current === mySession) {
          setIsTranslating(false);
        }
      })
      .finally(() => {
        window.clearTimeout(hardStopTimer);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(hardStopTimer);
    };
  }, [events, activeCategory, effectiveTranslationActive]);

  const getLocalized = useCallback(
    (rawEn: string, override?: 'auto' | 'original' | 'translated') => {
      if (override === 'original') return normalizeEnKey(rawEn);
      const useTrans = override === 'translated' ? true : effectiveTranslationActive;
      const targetLang: PolymarketLangMode =
        override === 'translated' && localLangMode === 'en' ? 'zh-CN' : localLangMode;
      return localizePolymarketText(rawEn, targetLang, zhCnMap, useTrans);
    },
    [effectiveTranslationActive, localLangMode, zhCnMap]
  );

  // 24h Anomaly Radar: ONLY Politics, Economy, Tech; NEVER Sports or proposed/disputed oracle markets
  const radarAnomalies = useMemo(() => {
    return events
      .filter(
        (ev) =>
          (ev.category === 'politics' || ev.category === 'economy' || ev.category === 'tech') &&
          !ev.isOracleVerifying &&
          ev.oneDayChangePctPts !== null &&
          Math.abs(ev.oneDayChangePctPts) >= 0.05
      )
      .sort(
        (a, b) =>
          Math.abs(b.oneDayChangePctPts ?? 0) - Math.abs(a.oneDayChangePctPts ?? 0)
      )
      .slice(0, 6);
  }, [events]);

  // Strict category isolation + bilingual search
  const filteredEvents = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase().replace(/\s+/g, ' ');
    return events.filter((ev) => {
      if (!q) {
        if (activeCategory === 'hot') {
          if (ev.category === 'sports') return false;
        } else if (ev.category !== activeCategory) {
          return false;
        }
        return true;
      }

      // When searching, still respect sports isolation if user is inside sports tab vs non-sports
      const titleKey = normalizeEnKey(ev.titleEn);
      const titleCn = zhCnMap.get(titleKey) || '';
      const titleTw = titleCn ? convertZhCnToZhTw(titleCn) : '';
      const titleLocalCn = translateWithLocalFinanceDict(titleKey);
      const titleLocalTw = convertZhCnToZhTw(titleLocalCn);

      if (
        titleKey.toLowerCase().includes(q) ||
        titleCn.toLowerCase().includes(q) ||
        titleTw.toLowerCase().includes(q) ||
        titleLocalCn.toLowerCase().includes(q) ||
        titleLocalTw.toLowerCase().includes(q) ||
        (ev.relatedAssets ?? []).some((a) => a.label.toLowerCase().includes(q))
      ) {
        return true;
      }

      for (const opt of ev.options ?? []) {
        const optKey = normalizeEnKey(opt.labelEn);
        const optCn = zhCnMap.get(optKey) || '';
        const optTw = optCn ? convertZhCnToZhTw(optCn) : '';
        const optLocalCn = translateWithLocalFinanceDict(optKey);
        const optLocalTw = convertZhCnToZhTw(optLocalCn);
        if (
          optKey.toLowerCase().includes(q) ||
          optCn.toLowerCase().includes(q) ||
          optTw.toLowerCase().includes(q) ||
          optLocalCn.toLowerCase().includes(q) ||
          optLocalTw.toLowerCase().includes(q)
        ) {
          return true;
        }
      }

      return false;
    });
  }, [events, activeCategory, debouncedSearchQuery, zhCnMap]);

  // Active event for >=768px persistent right panel OR <768px bottom drawer
  const activeDetailEvent = useMemo(() => {
    if (selectedEventId) {
      return (
        events.find((e) => e.id === selectedEventId) ||
        filteredEvents[0] ||
        null
      );
    }
    return isDesktopMd ? filteredEvents[0] || events[0] || null : null;
  }, [selectedEventId, events, filteredEvents, isDesktopMd]);

  const handleSelectLanguageMode = (nextMode: PolymarketLangMode) => {
    setLocalLangMode(nextMode);
    if (nextMode === 'en') {
      setTranslationEnabled(false);
    } else {
      setTranslationEnabled(true);
    }
  };

  const renderDetailContent = (ev: PolymarketEventItem) => {
    const localizedTitle = getLocalized(ev.titleEn, detailTextMode);
    const showSubOriginal =
      normalizeEnKey(localizedTitle) !== normalizeEnKey(ev.titleEn);
    const yesProbSafe = clampPercent(ev.yesProb, 0, 100);
    const noProbSafe = clampPercent(100 - yesProbSafe, 0, 100);

    const curvePoints = buildProbabilityCurvePoints(ev);
    const slippageDepthUsd = computeSlippageDepthUsd(ev.liquidity, yesProbSafe);
    const quarterKellyCapPct = computeQuarterKellyCapPct(yesProbSafe);
    const detailRiskLang: PolymarketLangMode =
      detailTextMode === 'original'
        ? 'en'
        : detailTextMode === 'translated' && localLangMode === 'en'
        ? 'zh-CN'
        : effectiveTranslationActive
        ? localLangMode
        : 'en';
    const riskPoints = buildSettlementRiskPoints(ev, detailRiskLang);

    // SVG Geometry
    const VB_W = 460;
    const VB_H = 136;
    const PAD_L = 38;
    const PAD_R = 16;
    const PAD_T = 14;
    const PAD_B = 22;
    const PLOT_W = VB_W - PAD_L - PAD_R;
    const PLOT_H = VB_H - PAD_T - PAD_B;
    const probs = curvePoints.map((p) => p.prob);
    const rawMin = Math.min(...probs);
    const rawMax = Math.max(...probs);
    const span = Math.max(8, rawMax - rawMin);
    const yMin = Math.max(0, rawMin - span * 0.25);
    const yMax = Math.min(100, rawMax + span * 0.25);
    const ySpan = Math.max(1, yMax - yMin);
    const mapX = (i: number) =>
      curvePoints.length <= 1
        ? PAD_L
        : PAD_L + (i / (curvePoints.length - 1)) * PLOT_W;
    const mapY = (v: number) => PAD_T + ((yMax - v) / ySpan) * PLOT_H;
    const polyPts = curvePoints
      .map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.prob).toFixed(1)}`)
      .join(' ');
    const areaPath =
      curvePoints.length >= 2
        ? `M ${mapX(0).toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} ${curvePoints
            .map((p, i) => `L ${mapX(i).toFixed(1)} ${mapY(p.prob).toFixed(1)}`)
            .join(' ')} L ${mapX(curvePoints.length - 1).toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} Z`
        : '';

    const handleCurvePointer = (clientX: number) => {
      if (!curveSvgRef.current || curvePoints.length < 2) return;
      const rect = curveSvgRef.current.getBoundingClientRect();
      const relX = ((clientX - rect.left) / rect.width) * VB_W;
      let best = 0;
      let dist = Infinity;
      for (let i = 0; i < curvePoints.length; i += 1) {
        const d = Math.abs(mapX(i) - relX);
        if (d < dist) {
          dist = d;
          best = i;
        }
      }
      setCurveHoverIdx(best);
    };

    const hoveredCurvePt =
      curveHoverIdx !== null && curvePoints[curveHoverIdx]
        ? curvePoints[curveHoverIdx]
        : null;

    const isShowingTranslatedInDetail =
      detailTextMode === 'translated' ||
      (detailTextMode === 'auto' && effectiveTranslationActive);

    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Detail Header */}
        <div className="shrink-0 px-3.5 py-2.5 border-b border-black/[0.06] dark:border-white/[0.08] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">
                {copy.catLabels[ev.category]}
              </span>
              {ev.isOracleVerifying && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                  {copy.oracleVerifying}
                </span>
              )}
              {ev.isSettled && (
                <span className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 text-[10px] font-bold">
                  {copy.settledTag}
                </span>
              )}
              <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                · {copy.endLabel} {ev.endDate}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Local 原文 / 译文 Switch */}
              <div className="inline-flex p-0.5 rounded-lg bg-[#E5E5EA]/85 dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setDetailTextMode('original')}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    !isShowingTranslatedInDetail
                      ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white shadow-2xs'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  {copy.enOriginalLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTextMode('translated')}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    isShowingTranslatedInDetail
                      ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white shadow-2xs'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  {copy.translatedLabel}
                </button>
              </div>

              {!isDesktopMd && (
                <CircleCloseButton
                  dataBack
                  ariaLabel={copy.drawerCloseLabel}
                  onClick={() => setSelectedEventId(null)}
                />
              )}
            </div>
          </div>

          <div className="space-y-1">
            <h3 className="text-sm sm:text-base font-extrabold text-neutral-950 dark:text-white leading-snug">
              {localizedTitle}
            </h3>
            {showSubOriginal && (
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug select-text">
                {ev.titleEn}
              </p>
            )}
          </div>

          {(ev.relatedAssets ?? []).length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(ev.relatedAssets ?? []).map((asset) => (
                <button
                  key={asset.label}
                  type="button"
                  onClick={() => onNavigateToAsset?.(asset)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-[10.5px] font-bold cursor-pointer transition-colors active:scale-95"
                >
                  <span>{asset.label}</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Scrollable Detail Body (overscroll-contain) */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 space-y-3">
          {/* Volume & Liquidity Metrics */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-2">
              <div className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.vol24hLabel}
              </div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-neutral-950 dark:text-white mt-0.5">
                {formatPolymarketVolume(ev.volume24hr, localLangMode)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-2">
              <div className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.totalVolLabel}
              </div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-neutral-950 dark:text-white mt-0.5">
                {formatPolymarketVolume(ev.totalVolume, localLangMode)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-2.5 py-2">
              <div className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                {copy.liqLabel}
              </div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-neutral-950 dark:text-white mt-0.5">
                {formatPolymarketVolume(ev.liquidity, localLangMode)}
              </div>
            </div>
          </div>

          {/* Historical Probability Curve */}
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-neutral-800 dark:text-neutral-100">
                {copy.curveTitle}
              </span>
              <span className="font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400">
                {hoveredCurvePt
                  ? `${hoveredCurvePt.timeLabel} · ${formatProbOrOdds(hoveredCurvePt.prob, displayUnit)}`
                  : formatProbOrOdds(yesProbSafe, displayUnit)}
              </span>
            </div>
            <svg
              ref={curveSvgRef}
              viewBox={`0 0 ${VB_W} ${VB_H}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-[120px] touch-none cursor-crosshair"
              onMouseMove={(e) => handleCurvePointer(e.clientX)}
              onMouseLeave={() => setCurveHoverIdx(null)}
              onTouchMove={(e) => {
                if (e.touches[0]) handleCurvePointer(e.touches[0].clientX);
              }}
              onTouchEnd={() => setCurveHoverIdx(null)}
            >
              <defs>
                <linearGradient id={`pmGrad_${ev.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              {[yMax, (yMax + yMin) / 2, yMin].map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={PAD_L}
                    x2={VB_W - PAD_R}
                    y1={mapY(tick)}
                    y2={mapY(tick)}
                    stroke="currentColor"
                    className="text-neutral-300/75 dark:text-neutral-700/70"
                    strokeWidth="1"
                  />
                  <text
                    x={PAD_L - 6}
                    y={mapY(tick) + 3.5}
                    textAnchor="end"
                    className="fill-neutral-500 dark:fill-neutral-400 text-[9.5px] font-mono tabular-nums"
                  >
                    {tick.toFixed(0)}%
                  </text>
                </g>
              ))}
              {areaPath && <path d={areaPath} fill={`url(#pmGrad_${ev.id})`} />}
              <polyline
                fill="none"
                stroke="#2563EB"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polyPts}
              />
              {curvePoints.map((pt, i) => (
                <text
                  key={pt.timeLabel}
                  x={mapX(i)}
                  y={PAD_T + PLOT_H + 14}
                  textAnchor="middle"
                  className="fill-neutral-500 dark:fill-neutral-400 text-[9px] font-mono tabular-nums"
                >
                  {pt.timeLabel}
                </text>
              ))}
              {curveHoverIdx !== null && curvePoints[curveHoverIdx] && (
                <g>
                  <line
                    x1={mapX(curveHoverIdx)}
                    x2={mapX(curveHoverIdx)}
                    y1={PAD_T}
                    y2={PAD_T + PLOT_H}
                    stroke="#2563EB"
                    strokeDasharray="2 3"
                    strokeWidth="1"
                  />
                  <circle
                    cx={mapX(curveHoverIdx)}
                    cy={mapY(curvePoints[curveHoverIdx].prob)}
                    r="4"
                    fill="#2563EB"
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                </g>
              )}
            </svg>
          </div>

          {/* 1.5% Slippage Depth & 0.25x Kelly Risk Cap */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-2.5 space-y-0.5">
              <div className="text-[10.5px] font-bold text-neutral-600 dark:text-neutral-300">
                {copy.slippageDepthLabel}
              </div>
              <div className="text-base font-black font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {formatPolymarketVolume(slippageDepthUsd, localLangMode)}
              </div>
              <div className="text-[10px] text-neutral-500 dark:text-neutral-400 leading-tight">
                {copy.slippageDepthNote}
              </div>
            </div>
            <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-2.5 space-y-0.5">
              <div className="text-[10.5px] font-bold text-neutral-600 dark:text-neutral-300">
                {copy.kellyCapLabel}
              </div>
              <div className="text-base font-black font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {quarterKellyCapPct.toFixed(1)}%
              </div>
              <div className="text-[10px] text-neutral-500 dark:text-neutral-400 leading-tight">
                {copy.kellyCapNote}
              </div>
            </div>
          </div>

          {/* Outcomes Breakdown */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
              {copy.drawerOutcomesTitle(ev.isBinary ? 2 : (ev.options ?? []).length)}
            </div>

            {ev.isBinary ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-emerald-500/10 dark:bg-emerald-500/14 border border-emerald-500/25 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    <span>{copy.yesLabel}</span>
                    <span className="font-mono tabular-nums text-sm font-black">
                      {formatProbOrOdds(yesProbSafe, displayUnit)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-emerald-500/20 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${yesProbSafe}%` }}
                    />
                  </div>
                </div>
                <div className="rounded-2xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/22 p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-rose-700 dark:text-rose-300">
                    <span>{copy.noLabel}</span>
                    <span className="font-mono tabular-nums text-sm font-black">
                      {formatProbOrOdds(noProbSafe, displayUnit)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-rose-500/20 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-rose-500"
                      style={{ width: `${noProbSafe}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {(ev.options ?? []).map((opt) => {
                  if (opt.threeWayTriad) {
                    return (
                      <div
                        key={opt.id}
                        className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-2.5 space-y-2"
                      >
                        <div className="text-xs font-bold text-neutral-800 dark:text-neutral-100">
                          {getLocalized(opt.labelEn, detailTextMode)}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {opt.threeWayTriad.map((cell) => (
                            <div
                              key={cell.role}
                              className="rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-2 text-center space-y-0.5"
                            >
                              <div className="text-[10.5px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                                {cell.role === 'draw'
                                  ? copy.drawLabel
                                  : getLocalized(cell.labelEn, detailTextMode)}
                              </div>
                              <div className="text-xs font-black font-mono tabular-nums text-neutral-950 dark:text-white">
                                {formatProbOrOdds(cell.prob, displayUnit)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }

                  const optLabel = opt.isOtherPlaceholder
                    ? copy.otherUnlistedLabel
                    : getLocalized(opt.labelEn, detailTextMode);
                  const optDelta = formatDeltaBadge(opt.oneDayChangePctPts);
                  const optTrend = getMarketTrendTheme(
                    language,
                    (opt.oneDayChangePctPts ?? 0) >= 0
                  );

                  return (
                    <div
                      key={opt.id}
                      className={`rounded-xl p-2.5 space-y-1.5 ${
                        opt.isOtherPlaceholder
                          ? 'bg-neutral-50/70 dark:bg-white/[0.03] border border-dashed border-neutral-300 dark:border-neutral-600'
                          : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-neutral-900 dark:text-neutral-100 leading-snug break-words">
                            {optLabel}
                          </div>
                          {opt.isOtherPlaceholder && (
                            <span className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                              {opt.labelEn} · {copy.otherUnlistedLabel}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[11px]">
                          {optDelta.text && (
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold ${
                                optDelta.isNeutralZero
                                  ? 'bg-neutral-200/80 dark:bg-white/10 text-neutral-500 dark:text-neutral-400'
                                  : optTrend.badgeClass
                              }`}
                            >
                              {optDelta.text}
                            </span>
                          )}
                          <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                            {copy.yesShort} {formatProbOrOdds(opt.prob, displayUnit)}
                          </span>
                          <span className="text-neutral-400 dark:text-neutral-500">
                            {copy.noShort}{' '}
                            {formatProbOrOdds(
                              opt.noProb ?? clampPercent(100 - opt.prob, 0, 100),
                              displayUnit
                            )}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-neutral-200/90 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-blue-500 dark:bg-blue-400"
                          style={{ width: `${clampPercent(opt.prob, 0, 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3 Settlement Risk Controls */}
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-neutral-900 dark:text-white">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>{copy.riskPointsTitle}</span>
            </div>
            <ol className="space-y-1.5 text-[11px] text-neutral-600 dark:text-neutral-300 leading-relaxed list-decimal ps-4">
              {riskPoints.map((pt, idx) => (
                <li key={idx}>{pt}</li>
              ))}
            </ol>
          </div>

          {/* Pure Read-Only Compliance Footer */}
          <div className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-3 py-2 flex items-start gap-2 text-[10.5px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
            <Info className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0 mt-0.5" />
            <span>{copy.drawerDisclaimer}</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Row 1: Strict 5 Secondary Categories (热门 | 政治 | 经济 | 科技 | 体育) + Controls Toolbar */}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
        {/* 5 Categories Segmented Bar */}
        <div className="grid grid-cols-5 gap-1 p-1 rounded-full bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shrink-0 lg:min-w-[320px]">
          {copy.cats.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setActiveCategory(cat.id);
                  setRawSearchInput('');
                  setDebouncedSearchQuery('');
                  setSelectedEventId(null);
                }}
                className={`px-1.5 py-1.5 rounded-full text-xs transition-all cursor-pointer text-center truncate whitespace-nowrap ${
                  isActive
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white font-bold shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200 font-medium'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Search + %/Odds + Translation Master Switch + 简/繁/EN */}
        <div className="flex flex-wrap items-center gap-1.5 flex-1 lg:justify-end min-w-0">
          {/* IME-Safe Bilingual Search */}
          <div className="relative flex-1 min-w-[140px] max-w-[260px]">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={rawSearchInput}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                const v = e.currentTarget.value;
                setRawSearchInput(v);
                setDebouncedSearchQuery(v);
              }}
              onChange={(e) => setRawSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
              placeholder={copy.searchPlaceholder}
              aria-label={copy.searchPlaceholder}
              className="w-full ps-8 pe-7 py-1.5 rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] text-base sm:text-xs text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[var(--ios-accent-ring)]"
            />
            {rawSearchInput && (
              <button
                type="button"
                onClick={() => {
                  setRawSearchInput('');
                  setDebouncedSearchQuery('');
                }}
                aria-label={copy.clearSearchLabel}
                className="absolute end-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-neutral-200/80 dark:hover:bg-white/15 flex items-center justify-center text-neutral-500 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* % / Odds Toggle */}
          <div className="inline-flex p-0.5 rounded-xl bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shrink-0">
            {(
              [
                { id: 'prob', label: '%' },
                { id: 'odds', label: 'Odds' },
              ] as { id: PolymarketDisplayUnit; label: string }[]
            ).map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => setDisplayUnit(u.id)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  displayUnit === u.id
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {u.label}
              </button>
            ))}
          </div>

          {/* Independent Translation Master Switch (译 开/关) */}
          <button
            type="button"
            onClick={() => setTranslationEnabled((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              effectiveTranslationActive
                ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25'
                : 'bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300 border-black/[0.06] dark:border-white/[0.08]'
            }`}
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{translationEnabled ? copy.translateOn : copy.translateOff}</span>
          </button>

          {/* 简 / 繁 / EN Language Selector */}
          <div className="inline-flex p-0.5 rounded-xl bg-[#E5E5EA]/75 dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shrink-0">
            {(
              [
                { id: 'zh-CN', label: '简' },
                { id: 'zh-TW', label: '繁' },
                { id: 'en', label: 'EN' },
              ] as { id: PolymarketLangMode; label: string }[]
            ).map((langOpt) => (
              <button
                key={langOpt.id}
                type="button"
                onClick={() => handleSelectLanguageMode(langOpt.id)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                  localLangMode === langOpt.id
                    ? 'bg-white dark:bg-[#3A3A3C] text-neutral-950 dark:text-white shadow-2xs'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {langOpt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 24h Anomaly Radar Strip (Strictly Politics/Economy/Tech, excluding Oracle-Verifying & Sports & Crypto Price) */}
      <div className="shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] overflow-hidden">
        <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-600 dark:text-amber-400 shrink-0">
          <Activity className="w-3.5 h-3.5" />
          <span>{copy.radarTitle}</span>
        </div>

        <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {radarAnomalies.length === 0 ? (
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              {copy.radarEmpty}
            </span>
          ) : (
            radarAnomalies.map((item) => {
              const delta = formatDeltaBadge(item.oneDayChangePctPts);
              const trend = getMarketTrendTheme(language, (item.oneDayChangePctPts ?? 0) >= 0);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedEventId(item.id)}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] hover:bg-neutral-200/80 dark:hover:bg-[#3A3A3C] text-[11px] shrink-0 max-w-[230px] cursor-pointer transition-colors"
                >
                  <span
                    className={`font-mono tabular-nums font-extrabold shrink-0 ${
                      delta.isNeutralZero
                        ? 'text-neutral-500 dark:text-neutral-400'
                        : trend.textClass
                    }`}
                  >
                    {delta.text}
                  </span>
                  <span className="font-semibold text-neutral-800 dark:text-neutral-100 truncate">
                    {getLocalized(item.titleEn)}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="hidden sm:flex items-center gap-1.5 text-[10.5px] shrink-0">
          {isTranslating && effectiveTranslationActive && (
            <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold">
              <Sparkles className="w-3 h-3 animate-pulse" />
              <span>{copy.translatingHint}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-neutral-400 font-medium">
            {isOfflineSnapshot ? (
              <WifiOff className="w-3 h-3 text-amber-500" />
            ) : (
              <TrendingUp className="w-3 h-3 text-emerald-500" />
            )}
            <span>
              {isOfflineSnapshot
                ? copy.offlineBadge
                : sourceLayer === 'proxy'
                ? copy.proxyBadge
                : copy.liveBadge}
            </span>
          </span>
        </div>
      </div>

      {/* Main Split Container: <768px 1-Col + z-50 Bottom Sheet | >=768px 58% Left (2-Col Grid) + 42% Right Persistent Detail */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-3 overflow-hidden">
        {/* Left List Pane */}
        <div className="flex-1 md:flex-none md:w-[58%] min-h-0 overflow-y-auto overscroll-contain py-0.5 pb-[calc(env(safe-area-inset-bottom)+80px)] md:pb-4 pe-0.5 space-y-2.5">
          {filteredEvents.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] p-8 text-center space-y-2">
              <div className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                {copy.emptyTitle}
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">{copy.emptyDesc}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredEvents.map((ev) => {
                const localizedTitle = getLocalized(ev.titleEn);
                const delta = formatDeltaBadge(ev.oneDayChangePctPts);
                const trendTheme = getMarketTrendTheme(
                  language,
                  (ev.oneDayChangePctPts ?? 0) >= 0
                );
                const yesProbSafe = clampPercent(ev.yesProb, 0, 100);
                const noProbSafe = clampPercent(100 - yesProbSafe, 0, 100);
                const isSelected = isDesktopMd && activeDetailEvent?.id === ev.id;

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
                    className={`ios-list-cv w-full text-start rounded-2xl bg-white dark:bg-[#1C1C1E] border transition-all cursor-pointer group p-3 space-y-2.5 shadow-2xs flex flex-col justify-between ${
                      isSelected
                        ? 'border-blue-500/75 ring-2 ring-blue-500/30'
                        : 'border-black/[0.06] dark:border-white/[0.08] hover:border-[var(--ios-accent-ring)] hover:bg-neutral-50/50 dark:hover:bg-[#2C2C2E]/60'
                    } ${ev.isSettled ? 'opacity-75' : ''}`}
                  >
                    <div className="space-y-2 w-full">
                      {/* Card Top Meta Row (Unboxed clean typography + optional status tags) */}
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-neutral-500 dark:text-neutral-400">
                          <span className="font-bold text-neutral-700 dark:text-neutral-200">
                            {copy.catLabels[ev.category]}
                          </span>
                          {ev.category === 'sports' && ev.sportsUtcDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{ev.sportsUtcDate} UTC</span>
                            </>
                          )}
                          {ev.category === 'sports' && ev.mergedMarketCount > 1 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                {copy.mergedMarketsLabel(ev.mergedMarketCount)}
                              </span>
                            </>
                          )}
                          {ev.isOracleVerifying && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                              {copy.oracleVerifying}
                            </span>
                          )}
                          {ev.isSettled && (
                            <span className="px-1.5 py-0.5 rounded bg-neutral-200/80 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 text-[10px] font-bold">
                              {copy.settledTag}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
                          {ev.isBinary && delta.text && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10.5px] font-bold ${
                                delta.isNeutralZero
                                  ? 'bg-neutral-200/75 dark:bg-white/10 text-neutral-500 dark:text-neutral-400'
                                  : trendTheme.badgeClass
                              }`}
                            >
                              24h {delta.text}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-0.5 text-neutral-400 dark:text-neutral-500">
                            <Clock className="w-3 h-3" />
                            <span>{ev.endDate}</span>
                          </span>
                        </div>
                      </div>

                      {/* Event Title */}
                      <div className="text-sm font-extrabold text-neutral-900 dark:text-neutral-50 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {localizedTitle}
                      </div>

                      {/* Related Asset Clickable Tags */}
                      {(ev.relatedAssets ?? []).length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(ev.relatedAssets ?? []).map((asset) => (
                            <button
                              key={asset.label}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onNavigateToAsset?.(asset);
                              }}
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-amber-500/12 hover:bg-amber-500/22 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-[10.5px] font-bold cursor-pointer transition-colors"
                            >
                              <span>{asset.label}</span>
                              <ArrowUpRight className="w-2.5 h-2.5" />
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Binary Symmetric Left/Right 是/否 Color Blocks vs Multi-Option / 3-Way Soccer */}
                      {ev.isBinary ? (
                        <div className="grid grid-cols-2 gap-2 pt-0.5">
                          <div className="rounded-xl bg-emerald-500/10 dark:bg-emerald-500/14 border border-emerald-500/25 px-2.5 py-2 space-y-1">
                            <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                              <span className="text-[11px] font-sans font-bold text-emerald-700 dark:text-emerald-300">
                                {copy.yesLabel}
                              </span>
                              <span className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                                {formatProbOrOdds(yesProbSafe, displayUnit)}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-emerald-500/20 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{ width: `${yesProbSafe}%` }}
                              />
                            </div>
                          </div>

                          <div className="rounded-xl bg-rose-500/8 dark:bg-rose-500/12 border border-rose-500/22 px-2.5 py-2 space-y-1">
                            <div className="flex items-baseline justify-between gap-1 font-mono tabular-nums">
                              <span className="text-[11px] font-sans font-bold text-rose-700 dark:text-rose-300">
                                {copy.noLabel}
                              </span>
                              <span className="text-sm font-black text-rose-700 dark:text-rose-300">
                                {formatProbOrOdds(noProbSafe, displayUnit)}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-rose-500/20 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-rose-500"
                                style={{ width: `${noProbSafe}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5 pt-0.5">
                          {(ev.options ?? []).slice(0, 4).map((opt) => {
                            if (opt.threeWayTriad) {
                              return (
                                <div
                                  key={opt.id}
                                  className="grid grid-cols-3 gap-1.5 py-0.5"
                                >
                                  {opt.threeWayTriad.map((cell) => (
                                    <div
                                      key={cell.role}
                                      className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] border border-black/[0.06] dark:border-white/[0.08] px-2 py-1.5 text-center"
                                    >
                                      <div className="text-[10.5px] font-bold text-neutral-600 dark:text-neutral-300 truncate">
                                        {cell.role === 'draw'
                                          ? copy.drawLabel
                                          : getLocalized(cell.labelEn)}
                                      </div>
                                      <div className="text-xs font-black font-mono tabular-nums text-neutral-950 dark:text-white mt-0.5">
                                        {formatProbOrOdds(cell.prob, displayUnit)}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              );
                            }

                            const optLabel = opt.isOtherPlaceholder
                              ? copy.otherUnlistedLabel
                              : getLocalized(opt.labelEn);
                            const optDelta = formatDeltaBadge(opt.oneDayChangePctPts);
                            const optTrend = getMarketTrendTheme(
                              language,
                              (opt.oneDayChangePctPts ?? 0) >= 0
                            );

                            return (
                              <div
                                key={opt.id}
                                className={`space-y-1 rounded-xl px-2 py-1.5 ${
                                  opt.isOtherPlaceholder
                                    ? 'border border-dashed border-neutral-300 dark:border-neutral-600 bg-neutral-50/60 dark:bg-white/[0.03]'
                                    : ''
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2 text-xs">
                                  <span className="flex-1 min-w-0 font-semibold text-neutral-800 dark:text-neutral-100 leading-snug break-words">
                                    {optLabel}
                                  </span>
                                  <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[11px]">
                                    {optDelta.text && (
                                      <span
                                        className={`font-bold ${
                                          optDelta.isNeutralZero
                                            ? 'text-neutral-500 dark:text-neutral-400'
                                            : optTrend.textClass
                                        }`}
                                      >
                                        {optDelta.text}
                                      </span>
                                    )}
                                    <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                                      {copy.yesShort} {formatProbOrOdds(opt.prob, displayUnit)}
                                    </span>
                                    <span className="text-neutral-400 dark:text-neutral-500">
                                      {copy.noShort}{' '}
                                      {formatProbOrOdds(
                                        opt.noProb ?? clampPercent(100 - opt.prob, 0, 100),
                                        displayUnit
                                      )}
                                    </span>
                                  </div>
                                </div>
                                <div className="h-1.5 rounded-full bg-slate-200/85 dark:bg-white/10 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-blue-500 dark:bg-blue-400"
                                    style={{ width: `${clampPercent(opt.prob, 0, 100)}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}

                          {(ev.options ?? []).length > 4 && (
                            <div className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[var(--ios-accent)] pt-0.5">
                              <span>{copy.moreOptionsCue((ev.options ?? []).length)}</span>
                              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Card Footer Metrics */}
                    <div className="w-full pt-1.5 border-t border-black/[0.05] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                      <div className="flex items-center gap-3">
                        <span>
                          {copy.vol24hLabel} {formatPolymarketVolume(ev.volume24hr, localLangMode)}
                        </span>
                        <span>
                          {copy.totalVolLabel} {formatPolymarketVolume(ev.totalVolume, localLangMode)}
                        </span>
                      </div>
                      <span>
                        {copy.liqLabel} {formatPolymarketVolume(ev.liquidity, localLangMode)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Read-Only Disclaimer */}
          <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
            <Info className="w-3.5 h-3.5 text-[var(--ios-accent)] shrink-0 mt-0.5" />
            <span>{copy.disclaimer}</span>
          </div>
        </div>

        {/* >=768px Right 42% Persistent Detail Panel */}
        {isDesktopMd && activeDetailEvent && (
          <div className="w-[42%] min-w-0 min-h-0 flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#1C1C1E] border border-black/[0.06] dark:border-white/[0.08] shadow-2xs">
            {renderDetailContent(activeDetailEvent)}
          </div>
        )}
      </div>

      {/* <768px Bottom Sheet Drawer (z-50 covering floating buttons, overscroll-contain) */}
      {showMobileSheet &&
        activeDetailEvent &&
        (() => {
          const sheetNode = (
            <div
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-md select-none"
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelectedEventId(null);
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={activeDetailEvent.titleEn}
                className="w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden rounded-t-3xl bg-white dark:bg-[#1C1C1E] [.amoled-mode_&]:bg-black border border-black/[0.08] dark:border-white/[0.08] shadow-2xl pb-[max(0.75rem,env(safe-area-inset-bottom))]"
              >
                <div className="w-10 h-1 rounded-full bg-neutral-400/40 mx-auto mt-2.5 shrink-0" />
                {renderDetailContent(activeDetailEvent)}
              </div>
            </div>
          );
          return typeof document !== 'undefined'
            ? createPortal(sheetNode, document.body)
            : sheetNode;
        })()}
    </div>
  );
};

export default PolymarketPulsePanel;
