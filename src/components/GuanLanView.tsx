import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  History,
  LayoutGrid,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';
import {
  type GuanLanAiInferenceResult,
  type GuanLanAiInsightReport,
  type GuanLanEngineSnapshot,
  buildGuanLanInitialSnapshot,
  isGuanLanInferenceLocked,
  refreshGuanLanFullSnapshot,
  runGuanLanGeminiInference,
} from '../services/guanLanEngine';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';

export interface GuanLanViewProps {
  onClose: () => void;
  onToast?: (msg: string) => void;
}

type TimeLensId = 'now' | 'twoQ' | 'tenY';
type HistoryMirrorId = '1973' | '1985' | '2018';

const TIME_LENSES: ReadonlyArray<{ id: TimeLensId; shortLabel: string }> = [
  { id: 'now', shortLabel: '立足此刻' },
  { id: 'twoQ', shortLabel: '未来两季' },
  { id: 'tenY', shortLabel: '十年长河' },
];

const HISTORY_MIRRORS: ReadonlyArray<{
  id: HistoryMirrorId;
  tabLabel: string;
  eraTitle: string;
  mechanism: string;
  currentParallel: string;
}> = [
  {
    id: '1973',
    tabLabel: '1973 滞胀约束',
    eraTitle: '1973–1981 供给冲击与高息约束',
    mechanism: '能源与供应链硬约束叠加财政刚性赤字，压低传统股债同向缓冲，黄金与上游资源重获主权信用对冲定价。',
    currentParallel: '美债高息叠加贵金属与铜金比走阔，配置优先保留“短久期现金流 + 实物/高股息”反脆弱哑铃。',
  },
  {
    id: '1985',
    tabLabel: '1985 汇率重估',
    eraTitle: '1985 广场协议与顺差国再平衡',
    mechanism: '单一制造顺差扩张遭遇外部关税与汇率重估压力后，内需消费与海外本土化产能成为决定长期回报的分水岭。',
    currentParallel: '离岸 CNH 波动与高顺差并存，出海企业需以远期锁汇对冲订单毛利，并推进海外本地化供应链交付。',
  },
  {
    id: '2018',
    tabLabel: '2018 供应链重构',
    eraTitle: '2018 贸易摩擦与技术自主深水区',
    mechanism: '关税摩擦催化全球产线多极迁移，研发投入密度与能源电力底座决定制造链条的不可替代性与议价权。',
    currentParallel: 'AI 算力、特高压电网与高端制造纵深持续抬升，个人民生应向高附加值交付与低杠杆稳健负债表靠拢。',
  },
];

const fmtS = (n: number, d = 2, u = ''): string => `${n > 0 ? '+' : ''}${n.toFixed(d)}${u}`;

function buildFallbackVerdicts(snap: GuanLanEngineSnapshot): GuanLanAiInsightReport {
  const { clock, anchors: a, coupling } = snap;
  const sc = coupling.scissors;
  const coreVerdict = `${clock.nowLabel}处于${coupling.climate.regimeLabel}：工增-社零剪刀差 ${fmtS(sc.supplyDemandScissors, 1, 'pct')} 与美债 ${a.us10y.toFixed(2)}% 高息并存，配置坚守“现金流短债 + 黄金铜”哑铃。`;
  const chinaOutlook = `M1-社融 ${fmtS(sc.creditActivationScissors, 1, 'pct')}、PPI-CPI ${fmtS(sc.profitSqueezeScissors, 1, 'pct')}；中债10Y(${a.cn10y.toFixed(2)}%)压低无风险锚，${coupling.triangles.CHN.postureSummary}`;
  const g2WorldOutlook = `中美实际利差 ${sc.realRateDiffBps}bps、联邦平均债息 ${a.usTreasuryAvgRate.toFixed(2)}%，DXY ${a.dxy.toFixed(1)} 与铜金比 ${sc.copperGoldRatio} 定价全球流动性边界。`;
  const actionableGuard = `维持6–12个月高流动性备付金，优先压降高息短债与无效杠杆；外向订单以远期CNH(${a.usdcnh.toFixed(3)})锁汇，不盲目信用下沉。`;
  const triggerRedLine = `红线预警：若CNH持续跌破7.35、中债10Y有效下穿1.50%且PPI连续低于-3%，立即收缩信用久期与垫资敞口。`;
  return {
    coreVerdict,
    chinaOutlook,
    g2WorldOutlook,
    actionableGuard,
    triggerRedLine,
    headline: coreVerdict,
    horizonSynthesis: {
      nowStance: `${chinaOutlook} ${g2WorldOutlook}`,
      twoQuarterOutlook: `${clock.twoQuartersLabel} 密切跟踪 M1-社融剪刀差收敛及美债付息压力向风险资产的传导。`,
      tenYearVector: `${clock.tenYearsLabel} 研发强度与老龄化斜率共同定义居民财富复利边界，硬科技与现金流红利穿越周期。`,
    },
    triangleVerdict: `${coupling.triangles.CHN.dominantEdge} vs ${coupling.triangles.USA.dominantEdge}`,
    livelihoodAdvice: [
      actionableGuard,
      coupling.antifragilePlaybook.balanceSheet.rule,
      coupling.antifragilePlaybook.cognitiveDiscipline.rule,
    ],
    riskWatchlist: [triggerRedLine],
    confidenceScore: a.isLive ? 86 : 74,
  };
}

export const GuanLanView: React.FC<GuanLanViewProps> = ({ onClose, onToast }) => {
  const [snap, setSnap] = useState<GuanLanEngineSnapshot>(() => buildGuanLanInitialSnapshot());
  const [aiResult, setAiResult] = useState<GuanLanAiInferenceResult | null>(null);
  const [inferring, setInferring] = useState(false);
  const [matrixOpen, setMatrixOpen] = useState(false);
  const [timeLens, setTimeLens] = useState<TimeLensId>('now');
  const [historyMirror, setHistoryMirror] = useState<HistoryMirrorId>('1973');
  const [copied, setCopied] = useState(false);

  useSystemBackLayer(true, onClose, BACK_PRIORITY.SUB_VIEW, 'guanlan-root', '观澜');
  useSystemBackLayer(
    matrixOpen,
    () => setMatrixOpen(false),
    BACK_PRIORITY.MODAL,
    'guanlan-matrix-modal',
    '中国五维20项全貌'
  );

  useEffect(() => {
    let alive = true;
    refreshGuanLanFullSnapshot(false)
      .then((next) => {
        if (alive) setSnap(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const report = useMemo(() => aiResult?.report ?? buildFallbackVerdicts(snap), [aiResult, snap]);
  const a = snap.anchors;
  const sc = snap.coupling.scissors;
  const cl = snap.coupling.climate;
  const chnWb = snap.structural.CHN.metrics;
  const usaWb = snap.structural.USA.metrics;

  const flatVal = useCallback(
    (key: string, fb: number) => {
      for (const g of snap.coupling.fiveDimMatrix) {
        const hit = g.items.find((it) => it.key === key);
        if (hit) return hit.value;
      }
      return fb;
    },
    [snap.coupling.fiveDimMatrix]
  );

  const privInvest = flatVal('priv_fai', -0.2);
  const home70 = flatVal('home70', -6.4);
  const chnCab = chnWb['BN.CAB.XOKA.GD.ZS'].latestValue;
  const usaCab = usaWb['BN.CAB.XOKA.GD.ZS'].latestValue;

  const activeLensBadge =
    timeLens === 'now'
      ? snap.clock.nowLabel
      : timeLens === 'twoQ'
      ? snap.clock.twoQuartersLabel
      : snap.clock.tenYearsLabel;

  const activeLensBody =
    timeLens === 'now'
      ? report.horizonSynthesis.nowStance
      : timeLens === 'twoQ'
      ? report.horizonSynthesis.twoQuarterOutlook
      : report.horizonSynthesis.tenYearVector;

  const activeMirror = useMemo(
    () => HISTORY_MIRRORS.find((m) => m.id === historyMirror) || HISTORY_MIRRORS[0],
    [historyMirror]
  );

  const handleDeepInfer = useCallback(async () => {
    if (inferring || isGuanLanInferenceLocked()) return;
    setInferring(true);
    try {
      const fresh = await refreshGuanLanFullSnapshot(false);
      setSnap(fresh);
      const res = await runGuanLanGeminiInference(fresh);
      setAiResult(res);
      onToast?.(
        res.mode === 'deterministic_fallback'
          ? '已完成本地剪刀差深度推演'
          : `深度推演完成 (${res.modelUsed})`
      );
    } catch {
      onToast?.('推演暂不可用，已切换本地基准');
    } finally {
      setInferring(false);
    }
  }, [inferring, onToast]);

  const handleCopyBrief = useCallback(async () => {
    const text = [
      `【观澜内参 · ${snap.clock.nowLabel}】${cl.regimeLabel}（信心 ${report.confidenceScore}%）`,
      `核心锚：中债10Y ${a.cn10y.toFixed(2)}% | 美债10Y ${a.us10y.toFixed(2)}% | DXY ${a.dxy.toFixed(1)} | CNH ${a.usdcnh.toFixed(4)} | 金 $${a.londonGoldUsd.toFixed(0)} | 铜 $${a.lmeCopperUsd.toFixed(0)}`,
      `剪刀差：工增-社零 ${fmtS(sc.supplyDemandScissors, 1, 'pct')} | PPI-CPI ${fmtS(sc.profitSqueezeScissors, 1, 'pct')} | M1-社融 ${fmtS(sc.creditActivationScissors, 1, 'pct')} | 实际利差 ${sc.realRateDiffBps}bps | 铜金比 ${sc.copperGoldRatio}`,
      `1. 总判：${report.coreVerdict}`,
      `2. 中国：${report.chinaOutlook}`,
      `3. 中美与世界：${report.g2WorldOutlook}`,
      `4. 独扫门雪：${report.actionableGuard}`,
      `5. 红线：${report.triggerRedLine}`,
    ].join('\n');
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      onToast?.('已复制观澜研判简报');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast?.('复制失败，请检查剪贴板权限');
    }
  }, [a, cl.regimeLabel, onToast, report, sc, snap.clock.nowLabel]);

  const cnCard: Array<[string, string, string]> = [
    ['10Y国债', `${a.cn10y.toFixed(2)}%`, 'text-[#1E3A5F]'],
    ['M1-社融', fmtS(sc.creditActivationScissors, 1), 'text-[#991B1B]'],
    ['PPI-CPI', fmtS(sc.profitSqueezeScissors, 1), 'text-[#991B1B]'],
    ['出口顺差', fmtS(chnCab, 1, '%'), 'text-stone-800'],
    ['民间投资', fmtS(privInvest, 1, '%'), 'text-stone-800'],
    ['二手房价', fmtS(home70, 1, '%'), 'text-[#991B1B]'],
  ];
  const usCard: Array<[string, string, string]> = [
    ['10Y美债', `${a.us10y.toFixed(2)}%`, 'text-[#1E3A5F]'],
    ['经常逆差', fmtS(usaCab, 1, '%'), 'text-[#991B1B]'],
    ['平均债息', `${a.usTreasuryAvgRate.toFixed(2)}%`, 'text-[#B45309]'],
    ['实际利差', `${sc.realRateDiffBps}bp`, 'text-stone-800'],
    ['焦灼度', `${cl.politicalAnxiety}`, 'text-[#991B1B]'],
  ];
  const glCard: Array<[string, string, string]> = [
    ['离岸CNH', a.usdcnh.toFixed(3), 'text-[#1E3A5F]'],
    ['伦敦金', `$${a.londonGoldUsd.toFixed(0)}`, 'text-[#B45309]'],
    ['LME伦铜', `$${a.lmeCopperUsd.toFixed(0)}`, 'text-stone-800'],
    ['DXY', a.dxy.toFixed(1), 'text-stone-800'],
    ['铜金比', sc.copperGoldRatio.toFixed(2), 'text-[#B45309]'],
  ];

  const scissorBars = [
    {
      label: '工增-社零',
      v: fmtS(sc.supplyDemandScissors, 1, 'pct'),
      pct: Math.min(100, Math.abs(sc.supplyDemandScissors) * 14),
      tone: sc.supplyDemandScissors > 0 ? 'bg-[#1E3A5F]' : 'bg-[#B45309]',
    },
    {
      label: 'PPI-CPI',
      v: fmtS(sc.profitSqueezeScissors, 1, 'pct'),
      pct: Math.min(100, Math.abs(sc.profitSqueezeScissors) * 16),
      tone: sc.profitSqueezeScissors < 0 ? 'bg-[#991B1B]' : 'bg-[#1E3A5F]',
    },
    {
      label: 'M1-社融',
      v: fmtS(sc.creditActivationScissors, 1, 'pct'),
      pct: Math.min(100, Math.abs(sc.creditActivationScissors) * 7),
      tone: sc.creditActivationScissors < -5 ? 'bg-[#991B1B]' : 'bg-[#1E3A5F]',
    },
    {
      label: '中美实际利差',
      v: `${sc.realRateDiffBps} bps`,
      pct: Math.min(100, Math.abs(sc.realRateDiffBps) / 3),
      tone: sc.realRateDiffBps >= 0 ? 'bg-[#1E3A5F]' : 'bg-[#B45309]',
    },
    {
      label: '铜金比',
      v: sc.copperGoldRatio.toFixed(2),
      pct: Math.min(100, sc.copperGoldRatio * 18),
      tone: 'bg-[#B45309]',
    },
  ];

  const wbRows = (['CHN', 'USA', 'XC', 'JPN'] as const).map((code) => {
    const p = snap.structural[code];
    return {
      code,
      name: p.nameZh,
      cons: p.metrics['NE.CON.PRVT.ZS'].latestValue,
      rnd: p.metrics['GB.XPD.RSDV.GD.ZS'].latestValue,
      aging: p.metrics['SP.POP.65UP.TO.ZS'].latestValue,
      cpi: p.metrics['FP.CPI.TOTL.ZG'].latestValue,
    };
  });

  const timeLensBlock = (
    <div className="bg-white border border-stone-200 rounded-lg p-1.5 shadow-2xs">
      <div className="grid grid-cols-3 gap-1">
        {TIME_LENSES.map((lens) => {
          const active = timeLens === lens.id;
          return (
            <button
              key={lens.id}
              type="button"
              onClick={() => setTimeLens(lens.id)}
              className={`py-1.5 px-1.5 rounded text-xs font-semibold text-center whitespace-nowrap truncate transition cursor-pointer ${
                active
                  ? 'bg-[#1E3A5F] text-white shadow-xs'
                  : 'bg-stone-50 text-stone-600 hover:bg-stone-100'
              }`}
            >
              {lens.shortLabel}
            </button>
          );
        })}
      </div>
    </div>
  );

  const verdictLeadCard = (
    <div className="bg-white border border-stone-200 border-l-4 border-l-[#1E3A5F] rounded-lg p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] border-b border-stone-100 pb-1.5">
        <span className="inline-flex items-center gap-1.5 font-bold text-[#1E3A5F]">
          <span className="px-2 py-0.5 rounded bg-[#1E3A5F]/10 text-[#1E3A5F] tabular-nums">
            {activeLensBadge}
          </span>
          <span>· {cl.regimeLabel}</span>
        </span>
        <span className="text-stone-500 tabular-nums">
          温度 {cl.economicTemperature} · 湿度 {cl.liquidityHumidity} · 信心 {report.confidenceScore}%
        </span>
      </div>
      <div>
        <div className="text-[11px] font-bold text-[#1E3A5F] mb-0.5">01 · 核心总判</div>
        <p className="text-xs leading-relaxed text-stone-800">{report.coreVerdict}</p>
      </div>
      <div className="bg-[#FAF9F6] border border-stone-200/80 rounded p-2 text-[11.5px] leading-relaxed text-stone-700">
        <span className="font-bold text-[#B45309] me-1">时间透镜推演：</span>
        {activeLensBody}
      </div>
    </div>
  );

  const historyMirrorCard = (
    <div className="bg-white border border-stone-200 rounded-lg p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1E3A5F]">
          <History className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
          <span>历史周期镜鉴</span>
        </span>
        <span className="text-[10.5px] text-stone-500 truncate">{activeMirror.eraTitle}</span>
      </div>
      <div className="grid grid-cols-3 gap-1 bg-stone-100 p-1 rounded-md">
        {HISTORY_MIRRORS.map((m) => {
          const active = historyMirror === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setHistoryMirror(m.id)}
              className={`py-1.5 px-1 rounded text-[11px] font-semibold text-center whitespace-nowrap truncate transition cursor-pointer ${
                active
                  ? 'bg-white text-[#1E3A5F] shadow-xs font-bold'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {m.tabLabel}
            </button>
          );
        })}
      </div>
      <div className="space-y-1.5 text-xs leading-relaxed">
        <p className="text-stone-700">
          <span className="font-bold text-stone-900">机制约束：</span>
          {activeMirror.mechanism}
        </p>
        <p className="text-stone-700 bg-[#FAF9F6] border border-stone-200/75 rounded p-2">
          <span className="font-bold text-[#991B1B]">当下映射：</span>
          {activeMirror.currentParallel}
        </p>
      </div>
    </div>
  );

  const g2OutlookCards = (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <div className="bg-white border border-stone-200 border-l-4 border-l-[#991B1B] rounded-lg p-3 space-y-1.5">
        <div className="text-[11px] font-bold text-[#991B1B]">02 · 中国预判</div>
        <p className="text-xs leading-relaxed text-stone-800">{report.chinaOutlook}</p>
        <div className="text-[11px] text-stone-600 bg-stone-50 rounded p-2">
          <span className="font-semibold text-stone-800">结构三角：</span>
          优先「{snap.coupling.triangles.CHN.dominantEdge}」；承压「
          {snap.coupling.triangles.CHN.sacrificedEdge}」。
        </div>
      </div>
      <div className="bg-white border border-stone-200 border-l-4 border-l-[#B45309] rounded-lg p-3 space-y-1.5">
        <div className="text-[11px] font-bold text-[#B45309]">03 · 中美与世界</div>
        <p className="text-xs leading-relaxed text-stone-800">{report.g2WorldOutlook}</p>
        <div className="text-[11px] text-stone-600 bg-stone-50 rounded p-2">
          <span className="font-semibold text-stone-800">美方约束：</span>
          {snap.coupling.triangles.USA.postureSummary}
        </div>
      </div>
    </div>
  );

  const guardAndRedlineCards = (
    <>
      <div className="bg-white border border-stone-200 rounded-lg p-3 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold text-[#1E3A5F]">04 · 独扫门雪（可执行防守与分群映射）</span>
          <span className="text-stone-500 tabular-nums">
            {aiResult ? `${aiResult.modelUsed} · ${aiResult.latencyMs}ms` : '结构耦合引擎'}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-stone-800">{report.actionableGuard}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-stone-600">
          {[
            snap.coupling.antifragilePlaybook.cashflow,
            snap.coupling.antifragilePlaybook.balanceSheet,
            snap.coupling.antifragilePlaybook.cognitiveDiscipline,
          ].map((l) => (
            <div key={l.title} className="bg-stone-50 border border-stone-200/70 rounded p-2">
              <div className="font-bold text-[#1E3A5F]">{l.title}</div>
              <div className="text-[#B45309] font-medium mt-0.5">{l.stance}</div>
              <div className="mt-0.5 leading-snug">{l.rule}</div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px] tabular-nums">
          {snap.coupling.crowdSlices.map((c) => (
            <div
              key={c.id}
              className="border border-stone-200/80 rounded p-2 bg-[#FAF9F6] flex flex-col justify-between gap-0.5"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#1E3A5F]">{c.title}</span>
                <span className="text-[10.5px] text-stone-500">
                  承压 {c.pressureIndex} · 机会 {c.opportunityIndex}
                </span>
              </div>
              <div className="text-stone-700">{c.actionCue}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-red-50/80 border border-red-200 rounded-lg p-3">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#991B1B] mb-1">
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>05 · 触发红线与长周期希望锚</span>
        </div>
        <p className="text-xs leading-relaxed text-[#7F1D1D]">{report.triggerRedLine}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 mt-2 text-[11px]">
          {snap.coupling.hopeAnchors.map((h) => (
            <div key={h.id} className="bg-white/85 border border-red-200/60 rounded p-2">
              <div className="font-bold text-[#1E3A5F]">{h.title}</div>
              <div className="text-[10px] text-[#B45309] tabular-nums">{h.metricBacking}</div>
            </div>
          ))}
        </div>
      </div>
    </>
  );

  const anchorsSummaryCards = (
    <section className="grid grid-cols-3 gap-1.5 shrink-0">
      {[
        { title: '中国坐标', tone: 'text-[#991B1B]', rows: cnCard },
        { title: '美国坐标', tone: 'text-[#1E3A5F]', rows: usCard },
        { title: '全球锚', tone: 'text-[#B45309]', rows: glCard },
      ].map((col) => (
        <div
          key={col.title}
          className="bg-white border border-stone-200 rounded-lg p-2 space-y-0.5 tabular-nums"
        >
          <div className={`text-[10px] font-bold ${col.tone} border-b border-stone-100 pb-0.5`}>
            {col.title}
          </div>
          {col.rows.map(([k, v, cls]) => (
            <div key={k} className="flex justify-between text-[10px] gap-1">
              <span className="text-stone-500 truncate">{k}</span>
              <span className={`font-semibold shrink-0 ${cls}`}>{v}</span>
            </div>
          ))}
        </div>
      ))}
    </section>
  );

  const scissorsPanel = (
    <div className="bg-white border border-stone-200 rounded-lg p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px] border-b border-stone-100 pb-1">
        <span className="font-bold text-[#991B1B]">五组宏观剪刀差</span>
        <span className="text-stone-500 tabular-nums">
          {cl.regimeLabel} · 焦灼 {cl.politicalAnxiety}
        </span>
      </div>
      {scissorBars.map((b) => (
        <div key={b.label} className="space-y-0.5">
          <div className="flex justify-between text-[11px] tabular-nums">
            <span className="text-stone-600">{b.label}</span>
            <span className="font-bold text-stone-900">{b.v}</span>
          </div>
          <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
            <div
              className={`h-full ${b.tone} rounded-full`}
              style={{ width: `${Math.max(8, b.pct)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );

  const wbComparisonPanel = (
    <div className="bg-white border border-stone-200 rounded-lg p-2.5 text-[11px] tabular-nums">
      <div className="flex items-center justify-between text-[10.5px] text-stone-500 pb-1 mb-1 border-b border-stone-100">
        <span className="font-bold text-[#1E3A5F]">G2+2 结构坐标 (World Bank)</span>
        <span>{a.liveSources.slice(0, 2).join(' · ')}</span>
      </div>
      <div className="grid grid-cols-5 text-stone-500 font-semibold pb-1 border-b border-stone-100">
        <span>经济体</span>
        <span>消费/GDP</span>
        <span>研发/GDP</span>
        <span>65岁+</span>
        <span>CPI</span>
      </div>
      {wbRows.map((r) => (
        <div
          key={r.code}
          className="grid grid-cols-5 py-1 border-b border-stone-50 last:border-0"
        >
          <span className="font-bold text-[#1E3A5F]">{r.name}</span>
          <span>{r.cons.toFixed(1)}%</span>
          <span>{r.rnd.toFixed(2)}%</span>
          <span>{r.aging.toFixed(1)}%</span>
          <span>{r.cpi.toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-[#FAF9F6] text-stone-900 select-none overflow-y-auto sm:overflow-hidden">
      <header
        className="sticky top-0 z-20 shrink-0 min-h-[44px] flex items-center justify-between gap-2 pt-[max(0.5rem,var(--safe-top,env(safe-area-inset-top)))] sm:pt-3 [@media(max-height:580px)]:pt-[max(0.35rem,var(--safe-top,env(safe-area-inset-top)))] pb-2 [@media(max-height:580px)]:pb-1.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 border-b border-stone-200 bg-white/95 backdrop-blur-sm"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-4 h-4 shrink-0 text-[#991B1B]" strokeWidth={1.75} />
          <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-[#1E3A5F] shrink-0">观澜</h1>
          <span className="text-[11px] text-stone-500 tabular-nums truncate">
            {snap.clock.nowLabel} · {a.updatedLabel}
          </span>
        </div>
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMatrixOpen(true)}
            className="h-7 px-2 inline-flex items-center gap-1 rounded-full border border-stone-300 bg-white text-[11px] font-medium text-[#1E3A5F] hover:bg-stone-50 active:scale-95 cursor-pointer"
          >
            <LayoutGrid className="w-3 h-3" />
            <span className="hidden xs:inline sm:inline">20项全貌</span>
          </button>
          <button
            type="button"
            onClick={handleDeepInfer}
            disabled={inferring}
            className="h-7 px-2 inline-flex items-center gap-1 rounded-full bg-[#1E3A5F] text-white text-[11px] font-medium hover:bg-[#162d4a] disabled:opacity-60 active:scale-95 cursor-pointer"
          >
            {inferring ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            <span>{inferring ? '推演中' : '深度预判'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopyBrief}
            aria-label="复制研判"
            className="h-7 px-2 inline-flex items-center gap-1 rounded-full border border-stone-300 bg-white text-[11px] font-medium text-stone-700 hover:bg-stone-50 active:scale-95 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-700" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span className="hidden sm:inline">{copied ? '已复制' : '复制'}</span>
          </button>
          <CircleCloseButton
            onClick={onClose}
            ariaLabel="关闭"
            dataBack={!matrixOpen}
            className="!text-[#1E3A5F] hover:!bg-stone-200/70 active:!bg-stone-300/70"
          />
        </div>
      </header>

      {/* 竖屏自然垂直滚动长阅读体验 (< 640px, min-h-[100dvh], 不锁死高度) */}
      <main className="sm:hidden min-h-[100dvh] flex flex-col gap-2.5 pt-2.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {timeLensBlock}
        {verdictLeadCard}
        {anchorsSummaryCards}
        {scissorsPanel}
        {g2OutlookCards}
        {wbComparisonPanel}
        {historyMirrorCard}
        {guardAndRedlineCards}
      </main>

      {/* 横屏/桌面双栏布局 (>= 640px, 左右两栏各自独立自然滚动) */}
      <main className="hidden sm:grid sm:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden pt-2.5 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]">
        <section className="col-span-5 h-full min-h-0 overflow-y-auto overscroll-contain pr-1 space-y-2.5 pb-[max(1.5rem,env(safe-area-inset-bottom))] tabular-nums">
          {timeLensBlock}
          {anchorsSummaryCards}
          {scissorsPanel}
          {wbComparisonPanel}
        </section>

        <section className="col-span-7 h-full min-h-0 overflow-y-auto overscroll-contain pr-1 space-y-2.5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {verdictLeadCard}
          {g2OutlookCards}
          {historyMirrorCard}
          {guardAndRedlineCards}
        </section>
      </main>

      {matrixOpen && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/45 backdrop-blur-sm flex items-center justify-center p-3"
          style={{
            paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
            paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
            paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
            paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
          }}
          onClick={() => setMatrixOpen(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[86dvh] bg-[#FAF9F6] border border-stone-300 rounded-xl shadow-xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-11 shrink-0 px-4 bg-white border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <LayoutGrid className="w-4 h-4 text-[#1E3A5F] shrink-0" />
                <span className="text-sm font-bold text-[#1E3A5F] truncate">
                  中国五维 20 项全貌矩阵
                </span>
                <span className="text-[11px] text-stone-500 tabular-nums shrink-0">
                  {snap.clock.nowLabel}
                </span>
              </div>
              <CircleCloseButton
                onClick={() => setMatrixOpen(false)}
                ariaLabel="关闭"
                dataBack
                className="!text-[#1E3A5F] hover:!bg-stone-200/70 active:!bg-stone-300/70"
              />
            </div>
            <div
              className="flex-1 min-h-0 overflow-y-auto p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              style={{ overscrollBehavior: 'contain' }}
            >
              {snap.coupling.fiveDimMatrix.map((g) => (
                <div key={g.id} className="bg-white border border-stone-200 rounded-lg p-2.5">
                  <div className="text-xs font-bold text-[#1E3A5F] border-b border-stone-100 pb-1 mb-1.5">
                    {g.title}
                  </div>
                  <div className="space-y-1 tabular-nums">
                    {g.items.map((it) => (
                      <div key={it.key} className="flex items-center justify-between text-xs gap-2">
                        <span className="text-stone-600 truncate">{it.label}</span>
                        <span
                          className={`font-semibold shrink-0 ${
                            it.live ? 'text-[#1E3A5F]' : 'text-stone-800'
                          }`}
                        >
                          {it.value}
                          {it.unit}
                          {it.live ? ' · 实时' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
