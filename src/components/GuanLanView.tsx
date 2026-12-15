import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArrowUpRight,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Compass,
  Copy,
  Download,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  type CrowdLivelihoodSlice,
  type GuanLanAiInsightReport,
  type GuanLanArchiveWithDrift,
  type GuanLanEconomyProfile,
  type GuanLanEngineSnapshot,
  type ImpossibleTriangleDiagnostic,
  type WorldBankIndicatorCode,
  buildGuanLanInitialSnapshot,
  deleteGuanLanArchive,
  exportGuanLanArchiveBackupJson,
  importGuanLanArchiveBackupJson,
  isGuanLanInferenceLocked,
  listGuanLanArchives,
  refreshGuanLanFullSnapshot,
  runGuanLanGeminiInference,
  sealGuanLanArchive,
} from '../services/guanLanEngine';
import {
  blurActiveElement,
  useBodyScrollLock,
  usePortalThemeSync,
} from '../utils/portalLayer';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';

interface GuanLanViewProps {
  onClose: () => void;
  onToast?: (msg: string) => void;
}

type TimeHorizonMode = 'now' | 'twoQuarters' | 'tenYears';
type MobileSectionTab = 'convergence' | 'sandbox' | 'antifragile';
type HistoricalMirrorKey = '1973' | '1985' | '2018';
type StressPresetKey =
  | 'baseline'
  | 'fed_higher_longer'
  | 'tariff_shock_20'
  | 'cn_consumption_boost'
  | 'ai_grid_capex_boom';

interface StressScenarioOutput {
  presetLabel: string;
  chinaLine: string;
  usaLine: string;
  spilloverLine: string;
  householdLedger: string;
  quadrantPoint: { x: number; y: number }; // -1..1 (x: deflation..reflation, y: tight..loose)
  quadrantVerdict: string;
  assetSignals: Array<{ label: string; bias: '超配' | '标配' | '减配'; note: string }>;
}

const WB_DISPLAY_CODES: WorldBankIndicatorCode[] = [
  'NE.CON.PRVT.ZS',
  'NE.GDI.TOTL.ZS',
  'BN.CAB.XOKA.GD.ZS',
  'SP.POP.65UP.TO.ZS',
  'SL.UEM.TOTL.ZS',
  'GB.XPD.RSDV.GD.ZS',
  'FP.CPI.TOTL.ZG',
  'NY.GDP.PCAP.KD.ZG',
];

const HISTORICAL_MIRRORS: Record<
  HistoricalMirrorKey,
  {
    tabLabel: string;
    eraTitle: string;
    structuralParallel: string;
    differenceAlert: string;
    outcomeLesson: string;
  }
> = {
  '1973': {
    tabLabel: '1973 滞胀硬约束',
    eraTitle: '1973—1979 能源算力硬约束与实物重估',
    structuralParallel:
      '地缘与供应链分割重塑上游资源与电力定价权，黄金与铜作为实物硬约束锚持续跑赢纯信用扩张叙事。',
    differenceAlert:
      '本轮同时叠加中国庞大制造业供给通缩与 AI 生产率提升，不会重演单一农产品与油价螺旋恶性滞胀。',
    outcomeLesson:
      '高波动滞胀阶段，零护城河高杠杆扩张最快出清；拥有低负债表+刚性实物/技术底盘的家庭和企业穿越周期。',
  },
  '1985': {
    tabLabel: '1985 汇率再平衡',
    eraTitle: '1985 广场协议前后的制造业出海与汇率弹性',
    structuralParallel:
      '顺差经济体面临贸易关税壁垒与本币汇率双向重估压力，逼迫头部制造企业加速从“商品出口”转向“海外本地化产线”。',
    differenceAlert:
      '中国拥有完整全产业链与更强内需纵深，且本轮中债长端保持低利率韧性，未出现类似东京地产式的极速刺破杠杆。',
    outcomeLesson:
      '制造业出海者必须将汇率与海外合规成本纳入常态定价，银发低息储蓄者需警惕利差倒挂后的本币稳健配置陷阱。',
  },
  '2018': {
    tabLabel: '2018 供应链重构',
    eraTitle: '2018—2020 双循环加速与研发突围临界点',
    structuralParallel:
      '关税摩擦与技术限制倒逼高强度研发投入，离岸 CNH 承担外部冲击“减震阀”职能，消费与投资的剪刀差成为内生主线。',
    differenceAlert:
      '当前中美 10Y 利差与美债绝对利率显著高于 2018 年，全球财政偿债压力与 AI 就业结构分化同步进入深水区。',
    outcomeLesson:
      '紧盯外贸顺差向转口贸易迁移的真实度，家庭端避免盲目押注单边汇率，以现金流纪律应对高频噪音。',
  },
};

function clampVal(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function copyTextSafely(text: string): boolean {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function buildScenarioSimulation(
  snapshot: GuanLanEngineSnapshot,
  preset: StressPresetKey,
  customHypothesis: string
): StressScenarioOutput {
  const { anchors, coupling } = snapshot;
  const hyp = customHypothesis.trim();
  const baseX = clampVal((coupling.climate.economicTemperature - 50) / 38, -0.88, 0.88);
  const baseY = clampVal((coupling.climate.liquidityHumidity - 50) / 38, -0.88, 0.88);

  const keywordShock = (() => {
    if (!hyp) return null;
    const isTight = /加息|紧缩|高利率|崩|滞胀|危机|战争|断供|关税/.test(hyp);
    const isStimulus = /降息|放水|刺激|消费|补贴|宽松|AI|电网|突破/.test(hyp);
    return {
      dx: isStimulus ? 0.28 : isTight ? -0.25 : 0.08,
      dy: isStimulus ? 0.34 : isTight ? -0.35 : -0.1,
    };
  })();

  let presetLabel = '基准实盘推演';
  let chinaLine = `中债10Y(${anchors.cn10y.toFixed(2)}%)保持低波托底，制造出海与内需渐进修复维持紧平衡。`;
  let usaLine = `美债10Y(${anchors.us10y.toFixed(2)}%)与DXY(${anchors.dxy.toFixed(2)})维持温和约束，AI资本开支托举生产力。`;
  let spilloverLine = `离岸USD/CNH(${anchors.usdcnh.toFixed(4)})波动温和，金铜比反映避险与电气化需求并行。`;
  let householdLedger = `按揭与存款利差稳中有降，建议保持6–12个月高流动性现金垫并审慎控制新增长期负债。`;
  let qx = baseX;
  let qy = baseY;
  let quadrantVerdict = '防御与结构成长哑铃平衡';
  let assetSignals: StressScenarioOutput['assetSignals'] = [
    { label: '高流动性现金 / 短债', bias: '标配', note: '保留6–12个月应急冗余' },
    { label: '黄金 / 实物资源硬约束', bias: '超配', note: `对冲焦灼度(${coupling.climate.politicalAnxiety})` },
    { label: '高股息稳健现金流', bias: '超配', note: '替代低息定期存款折旧' },
    { label: '高杠杆同质顺周期', bias: '减配', note: '回避应收账款长账期' },
  ];

  if (preset === 'fed_higher_longer') {
    presetLabel = '压力情境：美联储延后降息 / 强美元';
    const simUs10y = (anchors.us10y + 0.55).toFixed(2);
    const simDxy = (anchors.dxy + 3.2).toFixed(2);
    chinaLine = `中美利差倒挂进一步走阔，中国货币政策优先以精准结构工具稳汇率(${anchors.usdcnh.toFixed(3)}附近)，长端降息节奏后移。`;
    usaLine = `美债10Y冲向 ${simUs10y}%、DXY ${simDxy}，联邦付息与商业地产再融资压力陡增，美股高估值长久期板块承压。`;
    spilloverLine = '亚洲汇率联动承压(日元率先波动)，黄金短期受真实利率压制但随后吸收主权债务焦虑溢价。';
    householdLedger = '美元外币定存息差维持高吸引力但需防汇兑反转；国内购房与创业贷款严禁高杠杆加码。';
    qx = clampVal(baseX - 0.32, -0.92, 0.92);
    qy = clampVal(baseY - 0.45, -0.92, 0.92);
    quadrantVerdict = '紧缩防御象限（现金为王 + 黄金对冲）';
    assetSignals = [
      { label: '短久期现金 / 货币工具', bias: '超配', note: '等待高估值资产风险出清' },
      { label: '黄金（分批定投）', bias: '超配', note: '对冲主权债务利息失控' },
      { label: '高息消费与非核心按揭', bias: '减配', note: '优先降负债止血' },
      { label: '新兴高波成长股', bias: '减配', note: '折现率抬升压缩估值' },
    ];
  } else if (preset === 'tariff_shock_20') {
    presetLabel = '压力情境：外贸关税加征 + 供应链再分割';
    chinaLine = `出口制造业加速向东南亚/拉美转口与本地化装配迁移，内需政策权重被动抬升以对冲外需缺口。`;
    usaLine = `美国进口商品成本回升推高居民核心CPI约 0.4–0.7pct，民生生活成本再次挤占中低收入群体可支配支出。`;
    spilloverLine = `离岸USD/CNH弹性放大成为主要缓冲垫，LME伦铜($${anchors.lmeCopperUsd.toFixed(0)}/t)受供应链双份建厂备货支撑。`;
    householdLedger = '外贸产业链就业波动增大，宜加强跨区域客户分散；日常进口耐用品提价，优先购置耐用耐修高性价比国货。';
    qx = clampVal(baseX - 0.25, -0.92, 0.92);
    qy = clampVal(baseY - 0.28, -0.92, 0.92);
    quadrantVerdict = '供给冲击滞胀倾向（防通胀+供应链备份）';
    assetSignals = [
      { label: '黄金与战略资源铜', bias: '超配', note: '重估供应链冗余资本开支' },
      { label: '国内内需刚性高股息', bias: '超配', note: '弱外部相关性稳态分红' },
      { label: '单一市场外贸代工', bias: '减配', note: '防关税与账期双杀' },
      { label: '多币种流动性准备', bias: '标配', note: '平滑汇率日内跳跃' },
    ];
  } else if (preset === 'cn_consumption_boost') {
    presetLabel = '情景推演：财政直达居民消费 + 社保托底';
    chinaLine = `居民消费占GDP(${snapshot.structural.CHN.metrics['NE.CON.PRVT.ZS'].latestValue.toFixed(1)}%)有望稳步脱离谷底，CPI温和回升改善中下游企业议价。`;
    usaLine = `全球总需求边际企稳减轻通缩输出，大宗工业原料与跨境服务贸易迎来增量。`;
    spilloverLine = `LME伦铜与人民币风险偏好同步走暖，中债10Y(${anchors.cn10y.toFixed(2)}%)温和上行筑底，人民币资产折价收敛。`;
    householdLedger = '就业议价权向本地服务与耐用品消费回流，家庭预防性超额储蓄可适度转为技能投资与品质消费升级。';
    qx = clampVal(baseX + 0.42, -0.92, 0.92);
    qy = clampVal(baseY + 0.36, -0.92, 0.92);
    quadrantVerdict = '温润修复象限（消费+顺周期龙头占优）';
    assetSignals = [
      { label: '顺周期铜 / 工业龙头', bias: '超配', note: '补库与内需弹性共振' },
      { label: '消费服务与现金流资产', bias: '超配', note: '受益于居民边际消费改善' },
      { label: '超长久期低息利率债', bias: '减配', note: '警惕经济温差修复导致回调' },
      { label: '黄金', bias: '标配', note: '保留底仓但不追高' },
    ];
  } else if (preset === 'ai_grid_capex_boom') {
    presetLabel = '情景推演：AI算力与全球电网资本开支共振';
    chinaLine = `特高压、储能与工业自动化产业链订单饱和，研发密度(${snapshot.structural.CHN.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}%)向实际全要素生产率兑现。`;
    usaLine = `美国研发占GDP(${snapshot.structural.USA.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}%)支撑高生产力叙事，但电力瓶颈制约数据中心上线节奏。`;
    spilloverLine = `LME伦铜($${anchors.lmeCopperUsd.toFixed(0)}/t)脱离传统地产周期进入结构性短缺重估，白领初级岗位加速洗牌。`;
    householdLedger = 'AI工作流熟练者与电网电力工程师薪酬剪刀差走阔；个人教育预算优先投入AI实践工具与实体技术证照。';
    qx = clampVal(baseX + 0.35, -0.92, 0.92);
    qy = clampVal(baseY + 0.12, -0.92, 0.92);
    quadrantVerdict = '生产力跃迁象限（铜+算力基建+高阶人力资本）';
    assetSignals = [
      { label: 'LME铜 / 电网算力基建', bias: '超配', note: 'AI物理瓶颈硬资产' },
      { label: '硬科技研发护城河', bias: '超配', note: '生产率兑现核心载体' },
      { label: '纯流程外包型资产', bias: '减配', note: '毛利受大模型自动化侵蚀' },
      { label: '家庭应急现金储备', bias: '标配', note: '预留职业转型窗口期成本' },
    ];
  }

  if (hyp) {
    presetLabel = hyp.length > 26 ? `自定义假设：${hyp.slice(0, 26)}…` : `自定义假设：${hyp}`;
    if (keywordShock) {
      qx = clampVal(qx + keywordShock.dx, -0.92, 0.92);
      qy = clampVal(qy + keywordShock.dy, -0.92, 0.92);
    }
    chinaLine = `【纳入假设「${hyp}」】${chinaLine}`;
    spilloverLine = `【跨市传导】基于中债${anchors.cn10y.toFixed(2)}%/美债${anchors.us10y.toFixed(2)}%与金$${anchors.londonGoldUsd.toFixed(0)}基准，假设落地将首先经由USD/CNH(${anchors.usdcnh.toFixed(4)})与工业金属定价释放二阶波动。`;
  }

  return {
    presetLabel,
    chinaLine,
    usaLine,
    spilloverLine,
    householdLedger,
    quadrantPoint: { x: qx, y: qy },
    quadrantVerdict,
    assetSignals,
  };
}

function buildGuanLanMarkdownReport(
  snapshot: GuanLanEngineSnapshot,
  horizon: TimeHorizonMode,
  aiInsight: GuanLanAiInsightReport | null,
  scenario: StressScenarioOutput
): string {
  const { clock, anchors, structural, coupling } = snapshot;
  const horizonText =
    horizon === 'now'
      ? clock.nowLabel
      : horizon === 'twoQuarters'
      ? clock.twoQuartersLabel
      : clock.tenYearsLabel;

  const lines: string[] = [
    `# 【观澜】宏观结构与人间烟火内参 (${clock.nowLabel})`,
    `> 视角透镜：${horizonText} · 实时锚点：${anchors.updatedLabel} (${anchors.liveSources.join(' / ')})`,
    '',
    '## 一、全球定价锚与气候仪表盘',
    `- **中债 10Y / 美债 10Y**：${anchors.cn10y.toFixed(2)}% / ${anchors.us10y.toFixed(2)}%（利差 ${anchors.cnUsSpreadBps} bps）`,
    `- **汇率中枢**：USD/CNH ${anchors.usdcnh.toFixed(4)} · USD/CNY ${anchors.usdcny.toFixed(4)} · DXY ${anchors.dxy.toFixed(2)} · USD/JPY ${anchors.usdjpy.toFixed(2)}`,
    `- **硬资产风向**：伦敦金 $${anchors.londonGoldUsd.toFixed(2)}/oz · LME 伦铜 $${anchors.lmeCopperUsd.toFixed(2)}/t`,
    `- **三维气候读数**：经济温度 ${coupling.climate.economicTemperature}/100 · 流动性湿度 ${coupling.climate.liquidityHumidity}/100 · 政治焦灼度 ${coupling.climate.politicalAnxiety}/100（${coupling.climate.regimeLabel}）`,
    '',
    '## 二、时代不可能三角与中美结构对照',
    `- **中国三角**：主导「${coupling.triangles.CHN.dominantEdge}」｜代价「${coupling.triangles.CHN.sacrificedEdge}」｜张力 ${coupling.triangles.CHN.tensionScore}/100`,
    `- **美国三角**：主导「${coupling.triangles.USA.dominantEdge}」｜代价「${coupling.triangles.USA.sacrificedEdge}」｜张力 ${coupling.triangles.USA.tensionScore}/100`,
    `- **中国核心结构（世界银行）**：居民消费 ${structural.CHN.metrics['NE.CON.PRVT.ZS'].latestValue.toFixed(1)}% · 资本形成 ${structural.CHN.metrics['NE.GDI.TOTL.ZS'].latestValue.toFixed(1)}% · 研发 ${structural.CHN.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}% · 65岁+ ${structural.CHN.metrics['SP.POP.65UP.TO.ZS'].latestValue.toFixed(1)}%`,
    `- **美国核心结构（世界银行）**：居民消费 ${structural.USA.metrics['NE.CON.PRVT.ZS'].latestValue.toFixed(1)}% · 经常项目 ${structural.USA.metrics['BN.CAB.XOKA.GD.ZS'].latestValue.toFixed(1)}% · 研发 ${structural.USA.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}% · CPI ${structural.USA.metrics['FP.CPI.TOTL.ZG'].latestValue.toFixed(2)}%`,
    '',
    '## 三、五大结构性拉力 (-100 ~ +100)',
    `- 消费—制造引力差：${coupling.fivePulls.consumptionVsManufacturing}`,
    `- 利率—债务张力：${coupling.fivePulls.rateVsDebtTension}`,
    `- 创新—人口对冲力：${coupling.fivePulls.innovationVsDemographics}`,
    `- 货币—汇率传导压：${coupling.fivePulls.currencyVsFxTransmission}`,
    `- 虚拟—物理硬约束：${coupling.fivePulls.virtualVsPhysicalConstraint}`,
    '',
    '## 四、四类人群众生相与家庭映射',
    ...coupling.crowdSlices.map(
      (c) => `- **${c.title}**（承压 ${c.pressureIndex} / 机遇 ${c.opportunityIndex}）：${c.coreConflict}｜应对：${c.actionCue}`
    ),
    '',
    `## 五、推演沙盘（${scenario.presetLabel}）`,
    `- **中国线**：${scenario.chinaLine}`,
    `- **美国线**：${scenario.usaLine}`,
    `- **家庭账本**：${scenario.householdLedger}`,
    '',
    '## 六、反脆弱三层防身术',
    `- **${coupling.antifragilePlaybook.cashflow.title}**：${coupling.antifragilePlaybook.cashflow.rule}`,
    `- **${coupling.antifragilePlaybook.balanceSheet.title}**：${coupling.antifragilePlaybook.balanceSheet.rule}`,
    `- **${coupling.antifragilePlaybook.cognitiveDiscipline.title}**：${coupling.antifragilePlaybook.cognitiveDiscipline.rule}`,
  ];

  if (aiInsight) {
    lines.push(
      '',
      '## 七、AI 深度推演洞察',
      `- **核心判词**：${aiInsight.headline}`,
      `- **此刻立足**：${aiInsight.horizonSynthesis.nowStance}`,
      `- **未来两季**：${aiInsight.horizonSynthesis.twoQuarterOutlook}`,
      `- **十年长河**：${aiInsight.horizonSynthesis.tenYearVector}`
    );
  }

  return lines.join('\n');
}

// ============================================================================
// Pure Native Editorial SVG Visual Components
// ============================================================================

const TufteSparkline: React.FC<{
  points: Array<{ year: number; value: number }>;
  strokeColor: string;
}> = ({ points, strokeColor }) => {
  const safePts = points.length >= 2 ? points : [{ year: 2020, value: 0 }, { year: 2025, value: 0 }];
  const vals = safePts.map((p) => p.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = Math.max(maxVal - minVal, 0.05);
  const W = 74;
  const H = 22;
  const PX = 3;
  const PY = 3;

  const coords = safePts.map((pt, idx) => {
    const x = PX + (idx / Math.max(1, safePts.length - 1)) * (W - PX * 2);
    const y = PY + ((maxVal - pt.value) / span) * (H - PY * 2);
    return { x, y };
  });

  const polylineStr = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const lastCoord = coords[coords.length - 1];
  const areaStr = `M ${coords[0].x.toFixed(1)} ${H - 1} ${coords
    .map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ')} L ${lastCoord.x.toFixed(1)} ${H - 1} Z`;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="shrink-0 overflow-visible" aria-hidden="true">
      <path d={areaStr} fill={strokeColor} fillOpacity={0.08} />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polylineStr}
      />
      <circle cx={lastCoord.x} cy={lastCoord.y} r={2.3} fill={strokeColor} />
    </svg>
  );
};

const ImpossibleTriangleSvg: React.FC<{
  diagnostic: ImpossibleTriangleDiagnostic;
  accentHex: string;
}> = ({ diagnostic, accentHex }) => {
  const { supplyChainSecurity, livelihoodCostOfLiving, fiscalDebtAndProductivity } = diagnostic.weights;
  // Triangle vertices in 148x114 box: Top(74,20), BottomLeft(26,94), BottomRight(122,94)
  const wTop = supplyChainSecurity / 100;
  const wLeft = livelihoodCostOfLiving / 100;
  const wRight = fiscalDebtAndProductivity / 100;
  const cx = 74 * wTop + 26 * wLeft + 122 * wRight;
  const cy = 20 * wTop + 94 * wLeft + 94 * wRight;

  return (
    <svg width="148" height="114" viewBox="0 0 148 114" className="w-[132px] h-[102px] shrink-0" aria-hidden="true">
      <polygon
        points="74,20 26,94 122,94"
        fill={accentHex}
        fillOpacity={0.05}
        stroke="#C7C1B5"
        strokeWidth="1.25"
      />
      <line x1="74" y1="20" x2={cx} y2={cy} stroke={accentHex} strokeOpacity={0.78} strokeWidth="1.25" strokeDasharray="2.5 2" />
      <line x1="26" y1="94" x2={cx} y2={cy} stroke={accentHex} strokeOpacity={0.78} strokeWidth="1.25" strokeDasharray="2.5 2" />
      <line x1="122" y1="94" x2={cx} y2={cy} stroke={accentHex} strokeOpacity={0.78} strokeWidth="1.25" strokeDasharray="2.5 2" />
      <circle cx="74" cy="20" r="3" fill="#1E3A5F" />
      <circle cx="26" cy="94" r="3" fill="#B45309" />
      <circle cx="122" cy="94" r="3" fill="#991B1B" />
      <text x="74" y="11" textAnchor="middle" fontSize="9" fontWeight="600" fill="#1E3A5F">安全</text>
      <text x="20" y="108" textAnchor="middle" fontSize="9" fontWeight="600" fill="#B45309">民生</text>
      <text x="128" y="108" textAnchor="middle" fontSize="9" fontWeight="600" fill="#991B1B">财政</text>
      <circle cx={cx} cy={cy} r="4.5" fill={accentHex} stroke="#FFFFFF" strokeWidth="1.4" />
    </svg>
  );
};

const FivePullsSpectrumSvg: React.FC<{
  pulls: GuanLanEngineSnapshot['coupling']['fivePulls'];
}> = ({ pulls }) => {
  const rows = [
    { label: '消费—制造引力差', left: '制造/投资', right: '居民消费', value: pulls.consumptionVsManufacturing },
    { label: '利率—债务张力', left: '低息通缩', right: '高息偿债', value: pulls.rateVsDebtTension },
    { label: '创新—人口对冲力', left: '老龄拖累', right: '研发生产率', value: pulls.innovationVsDemographics },
    { label: '货币—汇率传导压', left: '汇率外溢压', right: '汇率韧性', value: pulls.currencyVsFxTransmission },
    { label: '虚拟—物理硬约束', left: '金融虚拟', right: '金铜硬约束', value: pulls.virtualVsPhysicalConstraint },
  ];

  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const clamped = clampVal(row.value, -100, 100);
        const isPos = clamped >= 0;
        const barWidthPct = Math.abs(clamped) / 2;
        const barLeftPct = isPos ? 50 : 50 - barWidthPct;
        const barColor = isPos ? '#1E3A5F' : '#991B1B';

        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between text-[11px] gap-2">
              <span className="font-semibold text-[#1C1917]">{row.label}</span>
              <span
                className="font-mono tabular-nums font-bold"
                style={{ color: barColor }}
              >
                {clamped > 0 ? `+${clamped}` : clamped}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-[62px] text-[10px] text-[#6B655D] text-right shrink-0 truncate">
                {row.left}
              </span>
              <div className="relative flex-1 h-2 bg-[#EFECE5] rounded-full overflow-hidden">
                <div className="absolute left-1/2 top-0 bottom-0 w-px bg-[#B8B1A4]" />
                <div
                  className="absolute top-0 bottom-0 rounded-full transition-all duration-300"
                  style={{
                    left: `${barLeftPct}%`,
                    width: `${Math.max(2, barWidthPct)}%`,
                    backgroundColor: barColor,
                  }}
                />
              </div>
              <span className="w-[62px] text-[10px] text-[#6B655D] shrink-0 truncate">
                {row.right}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

const AssetFourQuadrantSvg: React.FC<{
  point: { x: number; y: number };
}> = ({ point }) => {
  const W = 250;
  const H = 166;
  const cx = W / 2;
  const cy = H / 2;
  const px = cx + clampVal(point.x, -0.92, 0.92) * (W / 2 - 22);
  const py = cy - clampVal(point.y, -0.92, 0.92) * (H / 2 - 20);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[280px] h-auto mx-auto block" role="img" aria-label="四象限资产方向标尺">
      <rect x="6" y="6" width={W - 12} height={H - 12} rx="8" fill="#FAF9F6" stroke="#E5E2DC" strokeWidth="1" />
      <line x1={cx} y1="10" x2={cx} y2={H - 10} stroke="#C7C1B5" strokeWidth="1" strokeDasharray="3 3" />
      <line x1="10" y1={cy} x2={W - 10} y2={cy} stroke="#C7C1B5" strokeWidth="1" strokeDasharray="3 3" />

      <text x="16" y="22" fontSize="9.5" fill="#1E3A5F" fontWeight="600">宽松 + 偏冷</text>
      <text x="16" y="34" fontSize="8.5" fill="#6B655D">利率债 · 高股息</text>

      <text x={W - 16} y="22" fontSize="9.5" fill="#1E3A5F" fontWeight="600" textAnchor="end">宽松 + 回暖</text>
      <text x={W - 16} y="34" fontSize="8.5" fill="#6B655D" textAnchor="end">伦铜 · AI基建 · 出海</text>

      <text x="16" y={H - 22} fontSize="9.5" fill="#991B1B" fontWeight="600">紧缩 + 避险</text>
      <text x="16" y={H - 11} fontSize="8.5" fill="#6B655D">现金 · 黄金防御</text>

      <text x={W - 16} y={H - 22} fontSize="9.5" fill="#B45309" fontWeight="600" textAnchor="end">紧缩 + 过热</text>
      <text x={W - 16} y={H - 11} fontSize="8.5" fill="#6B655D" textAnchor="end">实物资源 · 短久期</text>

      <line x1={cx} y1={cy} x2={px} y2={py} stroke="#991B1B" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="3" fill="#6B655D" />
      <circle cx={px} cy={py} r="7" fill="#991B1B" fillOpacity="0.16" />
      <circle cx={px} cy={py} r="4.2" fill="#991B1B" stroke="#FFFFFF" strokeWidth="1.4" />
    </svg>
  );
};

// ============================================================================
// Main View Component
// ============================================================================

export const GuanLanView: React.FC<GuanLanViewProps> = ({ onClose, onToast }) => {
  const [snapshot, setSnapshot] = useState<GuanLanEngineSnapshot>(() => buildGuanLanInitialSnapshot());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [timeHorizon, setTimeHorizon] = useState<TimeHorizonMode>('now');
  const [mobileTab, setMobileTab] = useState<MobileSectionTab>('convergence');
  const [mirrorTab, setMirrorTab] = useState<HistoricalMirrorKey>('1985');
  const [isMobileLeadCollapsed, setIsMobileLeadCollapsed] = useState(false);

  // Interactive Sandbox
  const [stressPreset, setStressPreset] = useState<StressPresetKey>('baseline');
  const [customHypothesis, setCustomHypothesis] = useState('');

  // AI Inference
  const [aiInsight, setAiInsight] = useState<GuanLanAiInsightReport | null>(null);
  const [aiMetaText, setAiMetaText] = useState<string>('');
  const [isAiBusy, setIsAiBusy] = useState(false);

  // Archives & Modals
  const [archives, setArchives] = useState<GuanLanArchiveWithDrift[]>([]);
  const [isSealModalOpen, setIsSealModalOpen] = useState(false);
  const [sealNote, setSealNote] = useState('');
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'brief' | 'backup' | null>(null);
  const [importJsonText, setImportJsonText] = useState('');
  const [showImportBox, setShowImportBox] = useState(false);

  const portalTheme = usePortalThemeSync(isSealModalOpen || isArchiveModalOpen);
  const anyModalOpen = isSealModalOpen || isArchiveModalOpen;
  useBodyScrollLock(anyModalOpen);

  const handleCloseSealModal = useCallback(() => {
    blurActiveElement();
    setIsSealModalOpen(false);
  }, []);

  const handleCloseArchiveModal = useCallback(() => {
    blurActiveElement();
    setIsArchiveModalOpen(false);
  }, []);

  const handleCloseView = useCallback(() => {
    blurActiveElement();
    onClose();
  }, [onClose]);

  // Layered native back-stack interception (Modals at BACK_PRIORITY.MODAL > SubView at BACK_PRIORITY.SUB_VIEW)
  useSystemBackLayer(isSealModalOpen, handleCloseSealModal, BACK_PRIORITY.MODAL, 'guanlan-seal-modal');
  useSystemBackLayer(isArchiveModalOpen, handleCloseArchiveModal, BACK_PRIORITY.MODAL, 'guanlan-archive-modal');
  useSystemBackLayer(true, handleCloseView, BACK_PRIORITY.SUB_VIEW, 'guanlan-decision-room');

  const notify = useCallback(
    (msg: string) => {
      onToast?.(msg);
    },
    [onToast]
  );

  // Background silent refresh on mount + archive hydration
  useEffect(() => {
    let cancelled = false;
    refreshGuanLanFullSnapshot(false)
      .then((nextSnap) => {
        if (!cancelled) {
          setSnapshot(nextSnap);
          void listGuanLanArchives(nextSnap.anchors).then((list) => {
            if (!cancelled) setArchives(list);
          });
        }
      })
      .catch(() => {});

    void listGuanLanArchives().then((list) => {
      if (!cancelled) setArchives(list);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleManualRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const nextSnap = await refreshGuanLanFullSnapshot(true);
      setSnapshot(nextSnap);
      const nextArchives = await listGuanLanArchives(nextSnap.anchors);
      setArchives(nextArchives);
      notify(`观澜实盘锚点已同步 (${nextSnap.anchors.updatedLabel})`);
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleTriggerAiInference = async () => {
    if (isAiBusy || isGuanLanInferenceLocked()) return;
    setIsAiBusy(true);
    try {
      const res = await runGuanLanGeminiInference(snapshot, {
        userFocusPrompt: customHypothesis.trim() || undefined,
      });
      setAiInsight(res.report);
      setAiMetaText(
        res.mode === 'deterministic_fallback'
          ? `本地耦合合成引擎 · ${res.latencyMs}ms`
          : `${res.modelUsed} · ${res.latencyMs}ms`
      );
      notify('AI 深度推演已生成');
    } finally {
      setIsAiBusy(false);
    }
  };

  const handleOpenSealModal = () => {
    blurActiveElement();
    setSealNote('');
    setIsSealModalOpen(true);
  };

  const handleConfirmSealArchive = async () => {
    await sealGuanLanArchive(snapshot, sealNote, aiInsight ?? undefined);
    const updated = await listGuanLanArchives(snapshot.anchors);
    setArchives(updated);
    handleCloseSealModal();
    notify(`已封存当前时空切片（共 ${updated.length} 期）`);
  };

  const handleOpenArchiveModal = async () => {
    blurActiveElement();
    const list = await listGuanLanArchives(snapshot.anchors);
    setArchives(list);
    setSelectedArchiveId(list[0]?.record.id ?? null);
    setIsArchiveModalOpen(true);
  };

  const handleDeleteArchive = async (id: string) => {
    const ok = await deleteGuanLanArchive(id);
    if (ok) {
      const updated = await listGuanLanArchives(snapshot.anchors);
      setArchives(updated);
      if (selectedArchiveId === id) {
        setSelectedArchiveId(updated[0]?.record.id ?? null);
      }
      notify('已移除该期时空切片');
    }
  };

  const handleExportAllBackups = async () => {
    const jsonStr = await exportGuanLanArchiveBackupJson();
    if (copyTextSafely(jsonStr)) {
      setCopiedKey('backup');
      window.setTimeout(() => setCopiedKey((prev) => (prev === 'backup' ? null : prev)), 1800);
      notify('全量时空档案 JSON 已复制到剪贴板');
    }
  };

  const handleImportBackup = async () => {
    if (!importJsonText.trim()) return;
    const res = await importGuanLanArchiveBackupJson(importJsonText);
    if (res.ok) {
      const list = await listGuanLanArchives(snapshot.anchors);
      setArchives(list);
      setImportJsonText('');
      setShowImportBox(false);
      notify(`已恢复 ${res.importedCount} 期观澜时空档案`);
    } else {
      notify(res.error || '导入格式无效');
    }
  };

  const scenarioOutput = useMemo(
    () => buildScenarioSimulation(snapshot, stressPreset, customHypothesis),
    [snapshot, stressPreset, customHypothesis]
  );

  const handleCopyMarkdownBrief = () => {
    const md = buildGuanLanMarkdownReport(snapshot, timeHorizon, aiInsight, scenarioOutput);
    if (copyTextSafely(md)) {
      setCopiedKey('brief');
      window.setTimeout(() => setCopiedKey((prev) => (prev === 'brief' ? null : prev)), 1800);
      notify('《观澜》Markdown 内参已复制');
    }
  };

  const handleInputFocusScroll = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    window.setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 180);
  };

  const { clock, anchors, structural, coupling } = snapshot;
  const activeHorizonBadge =
    timeHorizon === 'now'
      ? clock.nowLabel
      : timeHorizon === 'twoQuarters'
      ? clock.twoQuartersLabel
      : clock.tenYearsLabel;

  const latestArchiveCompare = archives[0] ?? null;

  const leadBriefByHorizon = useMemo(() => {
    if (timeHorizon === 'twoQuarters') {
      return {
        kicker: `${clock.twoQuartersLabel} · 政策与盈利验证期`,
        headline:
          aiInsight?.horizonSynthesis.twoQuarterOutlook ||
          `未来两季核心博弈聚焦于美债(${anchors.us10y.toFixed(2)}%)高位韧性与国内内需(${structural.CHN.metrics['NE.CON.PRVT.ZS'].latestValue.toFixed(1)}%)斜率修复的速度差。`,
        echo: latestArchiveCompare
          ? `对比 ${latestArchiveCompare.record.clockNowLabel} 封存切片（历经 ${latestArchiveCompare.drift.elapsedDays} 天）：中债偏离 ${latestArchiveCompare.drift.cn10yBpsDrift > 0 ? '+' : ''}${latestArchiveCompare.drift.cn10yBpsDrift} bps · 伦金偏离 ${latestArchiveCompare.drift.goldPctDrift > 0 ? '+' : ''}${latestArchiveCompare.drift.goldPctDrift}%。`
          : `尚未建立历史对比切片；点击右上角「封存」即可锚定此刻利率与资产基准。`,
      };
    }
    if (timeHorizon === 'tenYears') {
      return {
        kicker: `${clock.tenYearsLabel} · 人口与技术长坡分水岭`,
        headline:
          aiInsight?.horizonSynthesis.tenYearVector ||
          `十年尺度上，中国65岁+老龄化(${structural.CHN.metrics['SP.POP.65UP.TO.ZS'].latestValue.toFixed(1)}%)与研发强度(${structural.CHN.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}%)的赛跑决定家庭复利边界。`,
        echo: `过去6年人均GDP实际增速与研发密度同步构筑“新质生产力护城河”，决定代际财富向技术资产与低负债现金流迁移。`,
      };
    }
    return {
      kicker: `${clock.nowLabel} · 反共识头版研判`,
      headline:
        aiInsight?.headline ||
        `外需制造顺差(${structural.CHN.metrics['BN.CAB.XOKA.GD.ZS'].latestValue.toFixed(1)}%)与高悬的美中利差(${anchors.cnUsSpreadBps}bps)撕扯出“宏观数字有韧性、微观体感偏收敛”的温差时代。`,
      echo: latestArchiveCompare
        ? `时空回响：距最近封存(${latestArchiveCompare.record.clockNowLabel})已过 ${latestArchiveCompare.drift.elapsedDays} 天，实盘综合偏离度 ${latestArchiveCompare.drift.compositeDriftScore}/100。`
        : `实时采集中债 ${anchors.cn10y.toFixed(2)}% / 美债 ${anchors.us10y.toFixed(2)}% / CNH ${anchors.usdcnh.toFixed(4)} / 金 $${anchors.londonGoldUsd.toFixed(0)}，将宏观指标直连家庭日常账本。`,
    };
  }, [timeHorizon, clock, aiInsight, anchors, structural, latestArchiveCompare]);

  const activeMirror = HISTORICAL_MIRRORS[mirrorTab];
  const selectedArchiveItem =
    archives.find((a) => a.record.id === selectedArchiveId) || archives[0] || null;
  const sealFocusRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isSealModalOpen) {
      window.setTimeout(() => {
        sealFocusRef.current?.focus();
      }, 120);
    }
  }, [isSealModalOpen]);

  const renderEconomyStreamCard = (
    eco: GuanLanEconomyProfile,
    accentHex: string,
    phaseLabel: string
  ) => (
    <div className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 space-y-2.5">
      <div className="flex items-baseline justify-between gap-2 border-b border-[#EFECE5] pb-2">
        <div className="flex items-baseline gap-2 min-w-0">
          <h4 className="font-serif text-[15px] font-bold text-[#1C1917] whitespace-nowrap">
            {eco.nameZh}
          </h4>
          <span className="text-[11px] font-mono tabular-nums text-[#6B655D]">
            {eco.code} · {eco.currency}
          </span>
        </div>
        <span
          className="text-[11px] font-semibold truncate"
          style={{ color: accentHex }}
        >
          {phaseLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-3 gap-y-2">
        {WB_DISPLAY_CODES.map((code) => {
          const metric = eco.metrics[code];
          const deltaVal = metric.delta ?? 0;
          const deltaStr =
            metric.delta === null
              ? '--'
              : `${deltaVal > 0 ? '+' : ''}${deltaVal.toFixed(2)}`;
          return (
            <div
              key={code}
              className="flex items-center justify-between gap-2 py-1 border-b border-[#F4F1EA] last:border-b-0"
            >
              <div className="min-w-0">
                <div className="text-[11.5px] font-medium text-[#1C1917] truncate">
                  {metric.nameZh}
                </div>
                <div className="text-[10px] text-[#6B655D] font-mono tabular-nums">
                  {metric.latestYear} · 较上年 {deltaStr}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <TufteSparkline points={metric.history6Y} strokeColor={accentHex} />
                <span className="text-[12.5px] font-mono tabular-nums font-bold text-[#1C1917] w-[46px] text-right">
                  {metric.latestValue.toFixed(1)}%
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  // Shared section blocks so desktop 2-column & mobile 3-tab share identical real-time data with zero duplicate state
  const leadHeadlineCard = (
    <article className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#991B1B] font-semibold">
        <span>{leadBriefByHorizon.kicker}</span>
        <span className="font-mono tabular-nums text-[#6B655D]">
          {anchors.isLive ? '实盘在线' : '离线基准'} · {anchors.updatedLabel}
        </span>
      </div>
      <h2
        className="font-serif text-[16px] sm:text-[18px] font-bold leading-snug text-[#1C1917]"
        style={{ textWrap: 'balance' }}
      >
        {leadBriefByHorizon.headline}
      </h2>
      <p className="text-[12px] leading-relaxed text-[#57524B]">
        {leadBriefByHorizon.echo}
      </p>
      {aiInsight && (
        <div className="pt-2 border-t border-[#EFECE5] space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[#1E3A5F] font-semibold">
            <span>AI 深度研判 · {aiInsight.triangleVerdict}</span>
            <span className="font-mono tabular-nums text-[#6B655D]">{aiMetaText}</span>
          </div>
          <p className="text-[11.5px] text-[#44403C] leading-relaxed">
            {aiInsight.horizonSynthesis.nowStance}
          </p>
        </div>
      )}
    </article>
  );

  const impossibleTriangleCard = (
    <section className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-2 border-b border-[#EFECE5] pb-2">
        <h3 className="font-serif text-[15px] font-bold text-[#1C1917]">
          01. 时代不可能三角诊断
        </h3>
        <span className="text-[11px] text-[#6B655D]">
          供应链安全 · 生活成本 · 财政与生产率
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {([
          { diag: coupling.triangles.CHN, accent: '#1E3A5F' },
          { diag: coupling.triangles.USA, accent: '#991B1B' },
        ] as const).map(({ diag, accent }) => (
          <div key={diag.economy} className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-serif text-[13.5px] font-bold" style={{ color: accent }}>
                {diag.economyNameZh}
              </span>
              <span className="text-[11px] font-mono tabular-nums font-semibold text-[#6B655D]">
                张力指数 {diag.tensionScore}/100
              </span>
            </div>

            <div className="flex items-center gap-3">
              <ImpossibleTriangleSvg diagnostic={diag} accentHex={accent} />
              <div className="flex-1 min-w-0 space-y-1 text-[11px]">
                <div className="flex justify-between font-mono tabular-nums text-[#1C1917]">
                  <span>供应链安全</span>
                  <span className="font-bold">{diag.weights.supplyChainSecurity}%</span>
                </div>
                <div className="flex justify-between font-mono tabular-nums text-[#1C1917]">
                  <span>民生生活成本</span>
                  <span className="font-bold">{diag.weights.livelihoodCostOfLiving}%</span>
                </div>
                <div className="flex justify-between font-mono tabular-nums text-[#1C1917]">
                  <span>财政与生产率</span>
                  <span className="font-bold">{diag.weights.fiscalDebtAndProductivity}%</span>
                </div>
              </div>
            </div>

            <div className="text-[11px] leading-relaxed text-[#44403C] space-y-0.5 pt-1 border-t border-[#E5E2DC]">
              <div>
                <span className="font-semibold text-[#1C1917]">优先取向：</span>
                {diag.dominantEdge}
              </div>
              <div>
                <span className="font-semibold text-[#991B1B]">承受代价：</span>
                {diag.sacrificedEdge}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );

  const centralConvergenceCard = (
    <section className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-3.5">
      <div className="flex items-baseline justify-between gap-2 border-b border-[#EFECE5] pb-2">
        <h3 className="font-serif text-[15px] font-bold text-[#1C1917]">
          02. 全球资产中轴汇聚与五维拉力
        </h3>
        <span className="text-[11px] font-mono tabular-nums text-[#6B655D]">
          利差 {anchors.cnUsSpreadBps} bps
        </span>
      </div>

      {/* Global Pricing Anchors Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {[
          { label: '中债 10Y', val: `${anchors.cn10y.toFixed(2)}%`, sub: `LPR5Y ${anchors.lpr5Y.toFixed(2)}%`, tone: '#1E3A5F' },
          { label: '美债 10Y', val: `${anchors.us10y.toFixed(2)}%`, sub: `倒挂 ${Math.abs(anchors.cnUsSpreadBps)}bp`, tone: '#991B1B' },
          { label: '离岸 USD/CNH', val: anchors.usdcnh.toFixed(4), sub: `在岸 ${anchors.usdcny.toFixed(4)}`, tone: '#1E3A5F' },
          { label: '美元指数 DXY', val: anchors.dxy.toFixed(2), sub: `JPY ${anchors.usdjpy.toFixed(2)}`, tone: '#1C1917' },
          { label: '伦敦金 XAU', val: `$${anchors.londonGoldUsd.toFixed(0)}`, sub: '避险信用锚', tone: '#B45309' },
          { label: 'LME 伦铜', val: `$${anchors.lmeCopperUsd.toFixed(0)}`, sub: '电气化与算力', tone: '#1E3A5F' },
        ].map((item) => (
          <div key={item.label} className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg px-2.5 py-2">
            <div className="text-[10.5px] text-[#6B655D] truncate">{item.label}</div>
            <div className="text-[14px] font-mono tabular-nums font-bold mt-0.5" style={{ color: item.tone }}>
              {item.val}
            </div>
            <div className="text-[10px] font-mono tabular-nums text-[#6B655D] truncate">{item.sub}</div>
          </div>
        ))}
      </div>

      {/* Five Structural Pulls Spectrum */}
      <div className="pt-1">
        <div className="text-[12px] font-semibold text-[#1C1917] mb-2">
          五大结构性拉力光谱（-100 至 +100）
        </div>
        <FivePullsSpectrumSvg pulls={coupling.fivePulls} />
      </div>

      {/* Europe & Japan Buffer Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-[#EFECE5]">
        {([structural.XC, structural.JPN] as const).map((buf) => (
          <div key={buf.code} className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-bold text-[#1C1917]">
                外围缓冲 · {buf.nameZh} ({buf.code})
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#6B655D] mt-0.5">
                消费 {buf.metrics['NE.CON.PRVT.ZS'].latestValue.toFixed(1)}% · 研发 {buf.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}% · 65岁+ {buf.metrics['SP.POP.65UP.TO.ZS'].latestValue.toFixed(1)}%
              </div>
            </div>
            <div className="text-right shrink-0 font-mono tabular-nums">
              <div className="text-[12px] font-bold text-[#1E3A5F]">
                经常项 {buf.metrics['BN.CAB.XOKA.GD.ZS'].latestValue.toFixed(1)}%
              </div>
              <div className="text-[10px] text-[#6B655D]">
                CPI {buf.metrics['FP.CPI.TOTL.ZG'].latestValue.toFixed(1)}%
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );

  const dualStreamAndHouseholdCard = (
    <section className="space-y-3">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {renderEconomyStreamCard(structural.CHN, '#1E3A5F', '供给韧性 · 内需筑底')}
        {renderEconomyStreamCard(structural.USA, '#991B1B', '高息约束 · 算力驱动')}
      </div>

      {/* Household Mapping */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-2.5">
        <div className="flex items-baseline justify-between gap-2 border-b border-[#EFECE5] pb-2">
          <h3 className="font-serif text-[15px] font-bold text-[#1C1917]">
            03. 冷峻人间烟火 · 个体与家庭账本映射
          </h3>
          <span className="text-[11px] text-[#B45309] font-medium">
            就业 · 利息差 · 购买力
          </span>
        </div>
        <div className="space-y-2.5">
          {coupling.macroPulses.map((pulse) => (
            <div key={pulse.id} className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-3 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[13px] font-bold text-[#1C1917]">{pulse.title}</span>
                <span className="text-[11.5px] font-mono tabular-nums font-semibold text-[#1E3A5F]">
                  {pulse.signalValue}
                </span>
              </div>
              <p className="text-[11.5px] text-[#57524B] leading-relaxed">
                {pulse.macroTransmission}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-[#E5E2DC] text-[11px] leading-relaxed text-[#44403C]">
                <div>
                  <span className="font-semibold text-[#1E3A5F]">就业议价：</span>
                  {pulse.householdMapping.employmentBargainingPower}
                </div>
                <div>
                  <span className="font-semibold text-[#991B1B]">存贷利差：</span>
                  {pulse.householdMapping.depositMortgageSpread}
                </div>
                <div>
                  <span className="font-semibold text-[#B45309]">购买力：</span>
                  {pulse.householdMapping.dailyPurchasingPower}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );

  const crowdSlicesCard = (
    <section className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-2 border-b border-[#EFECE5] pb-2">
        <h3 className="font-serif text-[15px] font-bold text-[#1C1917]">
          04. 四类典型人群众生相切片
        </h3>
        <span className="text-[11px] text-[#6B655D]">承压指数与突围窗口</span>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
        {coupling.crowdSlices.map((crowd: CrowdLivelihoodSlice) => (
          <div key={crowd.id} className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-serif text-[14px] font-bold text-[#1C1917]">{crowd.title}</h4>
              <span className="text-[11px] font-mono tabular-nums text-[#6B655D]">
                承压 {crowd.pressureIndex} · 机遇 {crowd.opportunityIndex}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[10px] font-mono tabular-nums">
              <div className="space-y-0.5">
                <div className="h-1.5 bg-[#E7E3DA] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#991B1B] rounded-full"
                    style={{ width: `${crowd.pressureIndex}%` }}
                  />
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="h-1.5 bg-[#E7E3DA] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1E3A5F] rounded-full"
                    style={{ width: `${crowd.opportunityIndex}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="text-[11.5px] leading-relaxed text-[#44403C] space-y-1">
              <p>
                <span className="font-semibold text-[#991B1B]">矛盾：</span>
                {crowd.coreConflict}
              </p>
              <p>
                <span className="font-semibold text-[#1C1917]">体感：</span>
                {crowd.tangibleImpact}
              </p>
              <p>
                <span className="font-semibold text-[#1E3A5F]">实操：</span>
                {crowd.actionCue}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );

  const historicalAndSignalCard = (
    <section className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-2 border-b border-[#EFECE5] pb-2">
        <h3 className="font-serif text-[15px] font-bold text-[#1C1917]">
          05. 去伪存真与历史镜鉴
        </h3>
        <span className="text-[11px] text-[#6B655D]">以史校今 · 证伪边界</span>
      </div>

      {/* Historical Era Selector */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-[#F2EFE8] rounded-lg">
        {(['1973', '1985', '2018'] as HistoricalMirrorKey[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setMirrorTab(key)}
            className={`px-1 sm:px-2.5 py-1.5 rounded-md text-[10.5px] sm:text-[11px] font-semibold whitespace-nowrap text-center cursor-pointer transition-colors ${
              mirrorTab === key
                ? 'bg-white text-[#1E3A5F] shadow-2xs'
                : 'text-[#6B655D] hover:text-[#1C1917]'
            }`}
          >
            {HISTORICAL_MIRRORS[key].tabLabel}
          </button>
        ))}
      </div>

      <div className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-3 space-y-1.5 text-[11.5px] leading-relaxed text-[#44403C]">
        <div className="font-serif font-bold text-[13px] text-[#1C1917]">{activeMirror.eraTitle}</div>
        <p>
          <span className="font-semibold text-[#1E3A5F]">历史共振：</span>
          {activeMirror.structuralParallel}
        </p>
        <p>
          <span className="font-semibold text-[#B45309]">结构差异：</span>
          {activeMirror.differenceAlert}
        </p>
        <p>
          <span className="font-semibold text-[#991B1B]">镜鉴结论：</span>
          {activeMirror.outcomeLesson}
        </p>
      </div>

      {/* Strong Signal vs Noise Stripping */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11.5px]">
        <div className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-2.5 space-y-1">
          <div className="font-semibold text-[#1E3A5F]">真实强信号（只信硬数据）</div>
          <p className="text-[#44403C] leading-relaxed">
            中美10Y利差({anchors.cnUsSpreadBps}bp)、铜价(${anchors.lmeCopperUsd.toFixed(0)})与世界银行多年研发占比斜率直接映射实体需求与债务边界。
          </p>
        </div>
        <div className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-2.5 space-y-1">
          <div className="font-semibold text-[#6B655D]">短期噪音剥离</div>
          <p className="text-[#44403C] leading-relaxed">
            剥离单日口头表态、情绪化社交媒体末日/暴富叙事与未经账期校验的短期概念炒作。
          </p>
        </div>
      </div>

      {/* Falsification Redlines */}
      <div className="bg-[#FDF7F7] border border-[#EED6D6] rounded-lg p-2.5 space-y-1 text-[11.5px]">
        <div className="font-semibold text-[#991B1B]">逻辑证伪红线（触发即推翻当前基准判词）</div>
        <div className="font-mono tabular-nums text-[#5C2424] leading-relaxed">
          美债10Y有效突破 4.85% 或跌破 3.25% · 离岸USD/CNH连续5日偏离7.35 · 中国CPI连续两季超 +2.2% 或滑破 -0.8%
        </div>
      </div>
    </section>
  );

  const interactiveSandboxCard = (
    <section className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-3">
      <div className="flex items-baseline justify-between gap-2 border-b border-[#EFECE5] pb-2">
        <h3 className="font-serif text-[15px] font-bold text-[#1C1917]">
          06. 交互式推演沙盘与资产标尺
        </h3>
        <button
          type="button"
          onClick={() => {
            setStressPreset('baseline');
            setCustomHypothesis('');
          }}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A5F] hover:underline cursor-pointer whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
          <span>重置基准</span>
        </button>
      </div>

      {/* Stress Preset Controls */}
      <div className="flex flex-wrap gap-1.5">
        {([
          { id: 'baseline', label: '基准实盘' },
          { id: 'fed_higher_longer', label: '美延后降息' },
          { id: 'tariff_shock_20', label: '关税冲击' },
          { id: 'cn_consumption_boost', label: '内需消费托底' },
          { id: 'ai_grid_capex_boom', label: 'AI电网爆发' },
        ] as Array<{ id: StressPresetKey; label: string }>).map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setStressPreset(p.id)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              stressPreset === p.id
                ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                : 'bg-[#FAF9F6] text-[#44403C] border-[#E5E2DC] hover:border-[#1E3A5F]/40'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Custom Hypothesis Input (<= 100 chars, smooth keyboard scroll) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-[#6B655D]">
          <label htmlFor="guanlan-custom-hypothesis" className="font-semibold text-[#1C1917]">
            自定义假设推演输入（限 100 字）
          </label>
          <span className="font-mono tabular-nums">{customHypothesis.length}/100</span>
        </div>
        <input
          id="guanlan-custom-hypothesis"
          type="text"
          maxLength={100}
          value={customHypothesis}
          onChange={(e) => setCustomHypothesis(e.target.value)}
          onFocus={handleInputFocusScroll}
          placeholder="例如：若海外长债突破4.8%且国内加码育儿消费补贴…"
          className="w-full px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#D8D3C8] text-[12px] text-[#1C1917] placeholder:text-[#9A9388] focus:outline-none focus:border-[#1E3A5F]"
        />
      </div>

      {/* Scenario Outputs */}
      <div className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-3 space-y-1.5 text-[11.5px] leading-relaxed text-[#44403C]">
        <div className="text-[12px] font-bold text-[#1E3A5F]">{scenarioOutput.presetLabel}</div>
        <p><span className="font-semibold text-[#1E3A5F]">中国线：</span>{scenarioOutput.chinaLine}</p>
        <p><span className="font-semibold text-[#991B1B]">美国线：</span>{scenarioOutput.usaLine}</p>
        <p><span className="font-semibold text-[#B45309]">汇聚外溢：</span>{scenarioOutput.spilloverLine}</p>
        <p className="pt-1 border-t border-[#E5E2DC]">
          <span className="font-semibold text-[#1C1917]">家庭账本传导：</span>
          {scenarioOutput.householdLedger}
        </p>
      </div>

      {/* 4-Quadrant Asset Scale SVG + Bias List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center pt-1">
        <div className="lg:col-span-6 space-y-1">
          <AssetFourQuadrantSvg point={scenarioOutput.quadrantPoint} />
          <div className="text-center text-[11px] font-semibold text-[#991B1B]">
            {scenarioOutput.quadrantVerdict}
          </div>
        </div>
        <div className="lg:col-span-6 space-y-1.5">
          {scenarioOutput.assetSignals.map((sig) => (
            <div
              key={sig.label}
              className="flex items-start justify-between gap-2 bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg px-2.5 py-1.5 text-[11px]"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[#1C1917] truncate">{sig.label}</div>
                <div className="text-[10.5px] text-[#6B655D]">{sig.note}</div>
              </div>
              <span
                className={`font-mono font-bold shrink-0 ${
                  sig.bias === '超配'
                    ? 'text-[#1E3A5F]'
                    : sig.bias === '减配'
                    ? 'text-[#991B1B]'
                    : 'text-[#B45309]'
                }`}
              >
                {sig.bias}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );

  const antifragileAndHopeCard = (
    <section className="bg-white border border-[#E5E2DC] rounded-xl p-3.5 sm:p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 border-b border-[#EFECE5] pb-2">
        <h3 className="font-serif text-[14.5px] sm:text-[15px] font-bold text-[#1C1917] whitespace-nowrap truncate">
          07. 趋利避害 · 反脆弱防身术
        </h3>
        <span className="text-[11px] font-semibold text-[#B45309] whitespace-nowrap shrink-0">{coupling.climate.regimeLabel}</span>
      </div>

      {/* 3 Climate Gauges */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: '经济温度', val: coupling.climate.economicTemperature, color: '#1E3A5F' },
          { label: '流动性湿度', val: coupling.climate.liquidityHumidity, color: '#B45309' },
          { label: '政治焦灼度', val: coupling.climate.politicalAnxiety, color: '#991B1B' },
        ].map((g) => (
          <div key={g.label} className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-2.5 space-y-1.5">
            <div className="flex items-baseline justify-between text-[11px]">
              <span className="text-[#6B655D]">{g.label}</span>
              <span className="font-mono tabular-nums font-bold" style={{ color: g.color }}>
                {g.val}
              </span>
            </div>
            <div className="h-1.5 bg-[#E7E3DA] rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${g.val}%`, backgroundColor: g.color }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* 3-Layer Antifragile Playbook */}
      <div className="space-y-2">
        {[
          coupling.antifragilePlaybook.cashflow,
          coupling.antifragilePlaybook.balanceSheet,
          coupling.antifragilePlaybook.cognitiveDiscipline,
        ].map((layer) => (
          <div key={layer.title} className="bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg p-3 space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-serif text-[13px] font-bold text-[#1E3A5F]">{layer.title}</span>
              <span className="text-[11px] font-semibold text-[#B45309]">{layer.stance}</span>
            </div>
            <p className="text-[11.5px] leading-relaxed text-[#44403C]">{layer.rule}</p>
          </div>
        ))}
      </div>

      {/* Long-Cycle Hope Anchors */}
      <div className="pt-2 border-t border-[#EFECE5] space-y-2">
        <div className="text-[12px] font-serif font-bold text-[#1C1917]">
          长周期希望之锚（穿越噪音的结构性复利）
        </div>
        <div className="space-y-1.5">
          {coupling.hopeAnchors.map((hope) => (
            <div key={hope.id} className="bg-[#F6F8FA] border border-[#DCE3EC] rounded-lg p-2.5 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-[11.5px]">
                <span className="font-bold text-[#1E3A5F]">{hope.title}</span>
                <span className="font-mono tabular-nums text-[10.5px] text-[#6B655D]">{hope.horizonTag}</span>
              </div>
              <div className="text-[10.5px] font-mono tabular-nums text-[#1E3A5F]">{hope.metricBacking}</div>
              <p className="text-[11px] leading-relaxed text-[#44403C]">{hope.rationale}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );

  return (
    <div
      className="fixed inset-0 z-30 flex flex-col h-dvh w-full bg-[#FAF9F6] text-[#1C1917] overflow-hidden select-text"
      style={{
        paddingTop: 'max(0.25rem, var(--safe-top, env(safe-area-inset-top)))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
      }}
    >
      {/* Top Editorial Bar */}
      <header className="shrink-0 border-b border-[#E5E2DC] pb-1.5 sm:pb-2 mb-1.5 sm:mb-2 flex flex-wrap items-center justify-between gap-1 sm:gap-2">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={handleCloseView}
            aria-label="返回工具九宫格"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-white border border-[#E5E2DC] hover:border-[#1E3A5F] text-[#1C1917] flex items-center justify-center cursor-pointer active:scale-95 transition-transform shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-1.5 min-w-0">
            <Compass className="w-4 h-4 text-[#991B1B] shrink-0" strokeWidth={1.8} />
            <h1 className="font-serif text-[16px] sm:text-[19px] font-black tracking-tight text-[#1C1917] whitespace-nowrap">
              观澜
            </h1>
            <span className="hidden lg:inline text-[11px] text-[#6B655D] whitespace-nowrap">
              · 宏观结构与民生推演室
            </span>
          </div>

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
            aria-label="刷新实时数据"
            className="w-7 h-7 rounded-lg bg-white border border-[#E5E2DC] hover:border-[#1E3A5F] text-[#1E3A5F] flex items-center justify-center cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Dynamic 3-State Time Lens */}
        <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-[#EFECE5] rounded-lg w-full sm:w-auto">
          {([
            { id: 'now', shortLabel: '立足此刻', label: clock.nowLabel },
            { id: 'twoQuarters', shortLabel: '未来两季', label: clock.twoQuartersLabel },
            { id: 'tenYears', shortLabel: '十年长河', label: clock.tenYearsLabel },
          ] as Array<{ id: TimeHorizonMode; shortLabel: string; label: string }>).map((lens) => (
            <button
              key={lens.id}
              type="button"
              onClick={() => setTimeHorizon(lens.id)}
              className={`px-1.5 sm:px-2.5 py-1 rounded-md text-[11px] font-semibold font-mono tabular-nums whitespace-nowrap text-center cursor-pointer transition-colors ${
                timeHorizon === lens.id
                  ? 'bg-white text-[#1E3A5F] shadow-2xs'
                  : 'text-[#6B655D] hover:text-[#1C1917]'
              }`}
            >
              <span className="sm:hidden">{lens.shortLabel}</span>
              <span className="hidden sm:inline">{lens.label}</span>
            </button>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={handleTriggerAiInference}
            disabled={isAiBusy}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-[#1E3A5F] hover:bg-[#162C49] text-white text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isAiBusy ? 'animate-spin' : ''}`} />
            <span>{isAiBusy ? '推演中…' : 'AI 深度推演'}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenSealModal}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-white border border-[#E5E2DC] hover:border-[#991B1B] text-[#1C1917] text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookmarkCheck className="w-3.5 h-3.5 text-[#991B1B]" />
            <span>封存</span>
          </button>

          <button
            type="button"
            onClick={handleOpenArchiveModal}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-white border border-[#E5E2DC] hover:border-[#B45309] text-[#1C1917] text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5 text-[#B45309]" />
            <span>时空档案{archives.length > 0 ? `(${archives.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyMarkdownBrief}
            className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-white border border-[#E5E2DC] hover:border-[#1E3A5F] text-[#1E3A5F] text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedKey === 'brief' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>复制内参</span>
          </button>
        </div>
      </header>

      {/* Mobile Portrait Persistent Header + 3 Switcher Tabs (< 640px) */}
      <div className="sm:hidden shrink-0 space-y-1.5 pb-1.5">
        <div className="bg-white border border-[#E5E2DC] rounded-xl px-2.5 py-2 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-[#991B1B]">
            <span className="font-semibold truncate">{activeHorizonBadge}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[#6B655D]">
                中{anchors.cn10y.toFixed(2)}% / 美{anchors.us10y.toFixed(2)}% · CNH {anchors.usdcnh.toFixed(3)}
              </span>
              <button
                type="button"
                onClick={() => setIsMobileLeadCollapsed((prev) => !prev)}
                aria-label={isMobileLeadCollapsed ? '展开头版导语' : '折叠头版导语'}
                className="w-5 h-5 rounded-md bg-[#FAF9F6] border border-[#E5E2DC] flex items-center justify-center text-[#6B655D] hover:text-[#1C1917] cursor-pointer"
              >
                {isMobileLeadCollapsed ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
          {!isMobileLeadCollapsed && (
            <>
              <p className="font-serif text-[13px] font-bold text-[#1C1917] leading-snug line-clamp-2">
                {leadBriefByHorizon.headline}
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#EFECE5] text-[10.5px] font-mono tabular-nums">
                <div className="text-[#1E3A5F]">
                  中国：消费 {structural.CHN.metrics['NE.CON.PRVT.ZS'].latestValue.toFixed(1)}% · 研发 {structural.CHN.metrics['GB.XPD.RSDV.GD.ZS'].latestValue.toFixed(2)}%
                </div>
                <div className="text-[#991B1B]">
                  美国：消费 {structural.USA.metrics['NE.CON.PRVT.ZS'].latestValue.toFixed(1)}% · CPI {structural.USA.metrics['FP.CPI.TOTL.ZG'].latestValue.toFixed(1)}%
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE5] rounded-lg">
          {([
            { id: 'convergence', label: '全局汇聚与众生相' },
            { id: 'sandbox', label: '去伪存真与推演' },
            { id: 'antifragile', label: '趋利避害防身策' },
          ] as Array<{ id: MobileSectionTab; label: string }>).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={`flex-1 py-1.5 px-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap truncate cursor-pointer transition-colors ${
                mobileTab === tab.id
                  ? 'bg-white text-[#1E3A5F] shadow-2xs'
                  : 'text-[#6B655D]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Portrait Active Tab Scroll Container (< 640px) */}
      <div className="sm:hidden flex-1 min-h-0 overflow-y-auto overscroll-y-contain space-y-3 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        {mobileTab === 'convergence' && (
          <>
            {impossibleTriangleCard}
            {centralConvergenceCard}
            {dualStreamAndHouseholdCard}
            {crowdSlicesCard}
          </>
        )}
        {mobileTab === 'sandbox' && (
          <>
            {historicalAndSignalCard}
            {interactiveSandboxCard}
          </>
        )}
        {mobileTab === 'antifragile' && antifragileAndHopeCard}
      </div>

      {/* Desktop / Landscape Locked 100dvh Split Decision Room (>= 640px, Left 58% | Right 42%) */}
      <div className="hidden sm:grid sm:grid-cols-[58fr_42fr] gap-3 flex-1 min-h-0 overflow-hidden pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {/* Left 58%: Lead + Impossible Triangle + Dual Stream + Central Convergence + Crowd Slices */}
        <div className="h-full min-h-0 overflow-y-auto overscroll-y-contain space-y-3 pe-1 pb-4">
          {leadHeadlineCard}
          {impossibleTriangleCard}
          {dualStreamAndHouseholdCard}
          {centralConvergenceCard}
          {crowdSlicesCard}
        </div>

        {/* Right 42%: Historical Mirror & Signals + Interactive Sandbox + Climate & Antifragile */}
        <div className="h-full min-h-0 overflow-y-auto overscroll-y-contain space-y-3 pe-1 pb-4">
          {historicalAndSignalCard}
          {interactiveSandboxCard}
          {antifragileAndHopeCard}
        </div>
      </div>

      {/* Modal 1: 封存批注 (Portal + SystemBack + Overscroll Contain) */}
      {isSealModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`${portalTheme.isDark ? 'dark' : ''} fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4`}
            onClick={handleCloseSealModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="封存时空切片批注"
              onClick={(e) => e.stopPropagation()}
              style={{ overscrollBehavior: 'contain' }}
              className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#FAF9F6] text-[#1C1917] border border-[#E5E2DC] shadow-2xl p-4 sm:p-5 space-y-3 max-h-[88dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#E5E2DC] pb-2.5">
                <div>
                  <h3 className="font-serif text-[16px] font-bold text-[#1C1917]">
                    封存此刻时空切片
                  </h3>
                  <div className="text-[11px] font-mono tabular-nums text-[#6B655D]">
                    {clock.nowLabel} · 中债 {anchors.cn10y.toFixed(2)}% / 美债 {anchors.us10y.toFixed(2)}% / CNH {anchors.usdcnh.toFixed(4)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCloseSealModal}
                  aria-label="关闭封存弹窗"
                  className="w-8 h-8 rounded-full bg-white border border-[#E5E2DC] flex items-center justify-center text-[#6B655D] hover:text-[#1C1917] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <label htmlFor="guanlan-seal-note" className="font-semibold text-[#1E3A5F]">
                    私人战略批注（最多 200 字，记录此刻判断以便日后复盘偏离度）
                  </label>
                  <span className="font-mono tabular-nums text-[#6B655D]">
                    {sealNote.length}/200
                  </span>
                </div>
                <textarea
                  ref={sealFocusRef}
                  id="guanlan-seal-note"
                  rows={4}
                  maxLength={200}
                  value={sealNote}
                  onChange={(e) => setSealNote(e.target.value)}
                  onFocus={handleInputFocusScroll}
                  placeholder="记录此刻仓位纪律、家庭大额支出计划或对未来两季的独立判断…"
                  className="w-full rounded-xl bg-white border border-[#D8D3C8] p-3 text-[12.5px] leading-relaxed text-[#1C1917] placeholder:text-[#9A9388] focus:outline-none focus:border-[#1E3A5F]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCloseSealModal}
                  className="px-4 py-2 rounded-lg bg-white border border-[#E5E2DC] text-[12px] font-semibold text-[#6B655D] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSealArchive}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E3A5F] text-white text-[12px] font-semibold cursor-pointer"
                >
                  <BookmarkCheck className="w-3.5 h-3.5" />
                  <span>确认封存档案</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal 2: 时空档案 (Portal + SystemBack + Overscroll Contain + Full Backup Export) */}
      {isArchiveModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`${portalTheme.isDark ? 'dark' : ''} fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] p-0 sm:p-4`}
            onClick={handleCloseArchiveModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="观澜时空档案与实盘偏离对照"
              onClick={(e) => e.stopPropagation()}
              style={{ overscrollBehavior: 'contain' }}
              className="w-full sm:max-w-3xl rounded-t-2xl sm:rounded-2xl bg-[#FAF9F6] text-[#1C1917] border border-[#E5E2DC] shadow-2xl p-4 sm:p-5 flex flex-col gap-3 max-h-[88dvh] overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E2DC] pb-2.5 shrink-0">
                <div>
                  <h3 className="font-serif text-[16px] font-bold text-[#1C1917]">
                    时空档案库（上限 50 期 · 自动实时偏离对照）
                  </h3>
                  <div className="text-[11px] text-[#6B655D] font-mono tabular-nums">
                    已存 {archives.length} 期 · 当前实盘参照：中债 {anchors.cn10y.toFixed(2)}% / 美债 {anchors.us10y.toFixed(2)}% / 金 ${anchors.londonGoldUsd.toFixed(0)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportAllBackups}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1E3A5F] text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    {copiedKey === 'backup' ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                    <span>一键复制导出全部档案备份</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImportBox((v) => !v)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E2DC] text-[11px] font-semibold text-[#1C1917] whitespace-nowrap cursor-pointer"
                  >
                    恢复备份
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseArchiveModal}
                    aria-label="关闭档案弹窗"
                    className="w-8 h-8 rounded-full bg-white border border-[#E5E2DC] flex items-center justify-center text-[#6B655D] hover:text-[#1C1917] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {showImportBox && (
                <div className="bg-white border border-[#E5E2DC] rounded-xl p-3 space-y-2 shrink-0">
                  <textarea
                    rows={3}
                    value={importJsonText}
                    onChange={(e) => setImportJsonText(e.target.value)}
                    onFocus={handleInputFocusScroll}
                    placeholder="粘贴之前导出的 guanlan_v4_backup JSON 备份内容…"
                    className="w-full rounded-lg bg-[#FAF9F6] border border-[#D8D3C8] p-2 text-[11.5px] font-mono text-[#1C1917] focus:outline-none focus:border-[#1E3A5F]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowImportBox(false)}
                      className="px-3 py-1 rounded-md text-[11px] text-[#6B655D] cursor-pointer"
                    >
                      收起
                    </button>
                    <button
                      type="button"
                      onClick={handleImportBackup}
                      className="px-3 py-1 rounded-md bg-[#1E3A5F] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      确认导入合并
                    </button>
                  </div>
                </div>
              )}

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain space-y-2.5 pe-0.5">
                {archives.length === 0 ? (
                  <div className="bg-white border border-[#E5E2DC] rounded-xl p-8 text-center space-y-2">
                    <p className="font-serif text-[14px] font-bold text-[#1C1917]">暂无已封存时空档案</p>
                    <p className="text-[12px] text-[#6B655D]">
                      点击顶栏「封存」即可留存当下利率、汇率与私人战略判断，系统将在日后自动计算时间跨度与实盘偏离度。
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {archives.map(({ record, drift }) => {
                        const isSelected = selectedArchiveItem?.record.id === record.id;
                        return (
                          <div
                            key={record.id}
                            onClick={() => setSelectedArchiveId(record.id)}
                            className={`rounded-xl bg-white border p-3 space-y-1.5 cursor-pointer transition-colors ${
                              isSelected ? 'border-[#1E3A5F]' : 'border-[#E5E2DC] hover:border-[#B8B1A4]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <ArrowUpRight className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" />
                                <span className="font-mono tabular-nums text-[12px] font-bold text-[#1C1917] truncate">
                                  {record.clockNowLabel}
                                </span>
                                <span className="text-[10.5px] font-mono tabular-nums text-[#6B655D]">
                                  · 历经 {drift.elapsedDays} 天
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteArchive(record.id);
                                }}
                                aria-label="删除此档案"
                                className="p-1 text-[#9A9388] hover:text-[#991B1B] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="text-[12px] text-[#44403C] line-clamp-2 leading-relaxed">
                              {record.note}
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#EFECE5] text-[10.5px] font-mono tabular-nums">
                              <span className="text-[#6B655D]">
                                封存：CN {record.anchors.cn10y.toFixed(2)}% / US {record.anchors.us10y.toFixed(2)}%
                              </span>
                              <span
                                className={`font-bold ${
                                  drift.driftLevel === 'divergent'
                                    ? 'text-[#991B1B]'
                                    : drift.driftLevel === 'moderate'
                                    ? 'text-[#B45309]'
                                    : 'text-[#1E3A5F]'
                                }`}
                              >
                                实盘偏离 {drift.compositeDriftScore}/100
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {selectedArchiveItem && (
                      <div className="bg-white border border-[#1E3A5F]/40 rounded-xl p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE5] pb-1.5">
                          <span className="font-serif text-[13.5px] font-bold text-[#1E3A5F]">
                            切片实盘对照明细 · {selectedArchiveItem.record.clockNowLabel}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-[#6B655D]">
                            封存时间 {selectedArchiveItem.record.sealedAtIso.slice(0, 16).replace('T', ' ')} UTC · 历经 {selectedArchiveItem.drift.elapsedDays} 天
                          </span>
                        </div>
                        <p className="text-[12px] text-[#1C1917] leading-relaxed">
                          <span className="font-semibold text-[#991B1B]">批注回看：</span>
                          {selectedArchiveItem.record.note}
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                          <div>中债10Y偏离：{selectedArchiveItem.drift.cn10yBpsDrift > 0 ? '+' : ''}{selectedArchiveItem.drift.cn10yBpsDrift} bps</div>
                          <div>美债10Y偏离：{selectedArchiveItem.drift.us10yBpsDrift > 0 ? '+' : ''}{selectedArchiveItem.drift.us10yBpsDrift} bps</div>
                          <div>CNH偏离：{selectedArchiveItem.drift.usdcnhPipsDrift > 0 ? '+' : ''}{selectedArchiveItem.drift.usdcnhPipsDrift} pips</div>
                          <div>DXY偏离：{selectedArchiveItem.drift.dxyPctDrift > 0 ? '+' : ''}{selectedArchiveItem.drift.dxyPctDrift}%</div>
                          <div>伦敦金偏离：{selectedArchiveItem.drift.goldPctDrift > 0 ? '+' : ''}{selectedArchiveItem.drift.goldPctDrift}%</div>
                          <div>LME铜偏离：{selectedArchiveItem.drift.copperPctDrift > 0 ? '+' : ''}{selectedArchiveItem.drift.copperPctDrift}%</div>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
