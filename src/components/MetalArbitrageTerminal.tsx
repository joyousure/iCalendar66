import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { isNativeCapacitor, nativeHttpGetText } from '../utils/network';
import { CircleCloseButton } from './IosNavChrome';

const AU_PT_USD_OZ_TO_RMB_G = 0.03215075;
const AG_USD_OZ_TO_RMB_KG = 32.1507466;
const LB_TO_MT = 2204.62262185;
const COMEX_HG_CENTS_LB_TO_USD_T = 22.046226;
const STORAGE_KEY = 'cm_terminal_4d_v1';
const TERMINAL_STATE_VERSION = 2;

export type MetalCode = 'AU' | 'AG' | 'PT' | 'CU' | 'AL' | 'ZN' | 'SN' | 'NI' | 'LC' | 'SI';
export type TradeMode = 'DUTY_PAID' | 'BONDED';
export type TaxRegime = 'FTA' | 'MFN';
export type GlobalAnchorMode = 'PRIMARY' | 'SECONDARY';
export type CopperComexUnit = 'usd_t' | 'cents_lb';

export interface MetalArbitrageTerminalProps {
  onDrawerOpenChange?: (open: boolean) => void;
  refreshTrigger?: number;
  onUpdatedTimeChange?: (timeStr: string) => void;
  initialMetalTarget?: { code: MetalCode; seq: number } | null;
}

interface MetalConfigInput {
  code: MetalCode;
  name: string;
  category: 'precious' | 'industrial';
  domSpotName: string;
  domSpotPrice: number;
  domFutName: string;
  domFutPrice: number;
  domUnit: string;
  mainName: string;
  mainPrice: number;
  mainUnit: '$/oz' | '$/t';
  subName?: string;
  subPrice?: number;
  subUnit?: '$/oz' | '$/t';
  cifPremium: number;
  cifUnit: '$/oz' | '$/t';
  brandSwapUsd: number;
  lmeCash3M: number;
  importVat: number;
  importDutyFTA: number;
  importDutyMFN: number;
  exportVatLoss: number;
  exportDuty: number;
  domContractSize: number;
  domContractUnit: 'g' | 'kg' | 't';
  domContractLabel: string;
  foreignContractSize: number;
  foreignContractUnit: 'oz' | 't';
  foreignContractLabel: string;
  foreignUsContractSize?: number;
  foreignUsContractLabel?: string;
  taxNote: string;
}

interface MetalLiveTelemetry {
  domPct?: number;
  foreignPct?: number;
  domHigh?: number;
  domLow?: number;
}

interface TerminalPersistedState {
  version: number;
  spotFx: number;
  swapPips3M: number;
  dteDays: number;
  usdRate: number;
  cnyRate: number;
  carryDays: number;
  nightGapBuffer: boolean;
  tradeMode: TradeMode;
  taxRegime: TaxRegime;
  globalAnchor: GlobalAnchorMode;
  comexCuUnit: CopperComexUnit;
  darkMode: boolean;
  metals: Record<MetalCode, MetalConfigInput>;
}

interface ComputedMetalMetrics {
  config: MetalConfigInput;
  contractFx: number;
  activeAnchorKind: 'PRIMARY' | 'SECONDARY';
  activeAnchorName: string;
  rawGlobalQuote: number;
  globalAlignedPrice: number;
  isPromptAligned: boolean;
  isSqueezeAlert: boolean;
  activeGlobalUnit: '$/oz' | '$/t';
  unitFactor: number;
  globalPureUsdUnit: number;
  globalAllInUsdUnit: number;
  fobUsdUnit: number;
  activeImportDuty: number;
  activeImportVat: number;
  activeExportVatLoss: number;
  activeExportDuty: number;
  baseImpParity: number;
  carryCost: number;
  gapCost: number;
  importParity: number;
  exportParity: number;
  deadbandLowerPct: number;
  futPremiumPct: number;
  spotPremiumPct: number;
  premiumZScore: number;
  isTwoSigma: boolean;
  domBasis: number;
  signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN';
  pureImpliedFx: number;
  fxDevBps: number;
  priceDecimals: number;
}

const SVG_ICONS = {
  radar: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M12 2a10 10 0 1 0 10 10" />
      <path d="M12 6a6 6 0 1 0 6 6" />
      <path d="M12 10a2 2 0 1 0 2 2" />
      <path d="M12 12l7-7" />
    </svg>
  ),
  sliders: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="1" y1="14" x2="7" y2="14" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="17" y1="16" x2="23" y2="16" />
    </svg>
  ),
  chevronDown: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  ),
  chevronUp: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <polyline points="18 15 12 9 6 15" />
    </svg>
  ),
  reset: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  ),
  sun: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  ),
  moon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  ),
  shield: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  ),
  alert: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  ),
  close: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  ),
  swap: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="m16 3 4 4-4 4" />
      <path d="M20 7H4" />
      <path d="m8 21-4-4 4-4" />
      <path d="M4 17h16" />
    </svg>
  ),
  calculator: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <rect width="16" height="20" x="4" y="2" rx="2" />
      <line x1="8" x2="16" y1="6" y2="6" />
      <line x1="16" x2="16" y1="14" y2="18" />
      <path d="M16 10h.01" />
      <path d="M12 10h.01" />
      <path d="M8 10h.01" />
      <path d="M12 14h.01" />
      <path d="M8 14h.01" />
      <path d="M12 18h.01" />
      <path d="M8 18h.01" />
    </svg>
  ),
  grid: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M3 9h18" />
      <path d="M3 15h18" />
      <path d="M9 3v18" />
      <path d="M15 3v18" />
    </svg>
  ),
  chart: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <path d="M3 3v18h18" />
      <path d="M7 10h7" />
      <path d="M7 14h11" />
      <path d="M7 6h4" />
    </svg>
  ),
  anchor: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5">
      <circle cx="12" cy="5" r="3" />
      <line x1="12" x2="12" y1="22" y2="8" />
      <path d="M5 12H2a10 10 0 0 0 20 0h-3" />
    </svg>
  ),
};

const METAL_ORDER: MetalCode[] = ['AU', 'AG', 'PT', 'CU', 'AL', 'ZN', 'SN', 'NI', 'LC', 'SI'];

function createDefaultBenchmarkState(initialDark = false): TerminalPersistedState {
  return {
    version: TERMINAL_STATE_VERSION,
    spotFx: 6.6802,
    swapPips3M: 0,
    dteDays: 45,
    usdRate: 0.048,
    cnyRate: 0.025,
    carryDays: 30,
    nightGapBuffer: false,
    tradeMode: 'DUTY_PAID',
    taxRegime: 'FTA',
    globalAnchor: 'PRIMARY',
    comexCuUnit: 'usd_t',
    darkMode: initialDark,
    metals: {
      AU: {
        code: 'AU',
        name: '黄金',
        category: 'precious',
        domSpotName: 'Au99.99',
        domSpotPrice: 781.73,
        domFutName: '上期所 AU主力',
        domFutPrice: 783.2,
        domUnit: '元/克',
        mainName: 'LBMA 伦敦金',
        mainPrice: 3795.15,
        mainUnit: '$/oz',
        subName: 'COMEX 黄金',
        subPrice: 3812.4,
        subUnit: '$/oz',
        cifPremium: 1.5,
        cifUnit: '$/oz',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0,
        exportDuty: 0,
        domContractSize: 1000,
        domContractUnit: 'g',
        domContractLabel: '1000g/手',
        foreignContractSize: 100,
        foreignContractUnit: 'oz',
        foreignContractLabel: 'COMEX 100oz/手',
        taxNote: '交易所通道 · 关税0% · 增值税0%',
      },
      AG: {
        code: 'AG',
        name: '白银',
        category: 'precious',
        domSpotName: '1#国标银',
        domSpotPrice: 10258,
        domFutName: '上期所 AG主力',
        domFutPrice: 10285,
        domUnit: '元/千克',
        mainName: 'LBMA 伦敦银',
        mainPrice: 46.35,
        mainUnit: '$/oz',
        subName: 'COMEX 白银',
        subPrice: 46.68,
        subUnit: '$/oz',
        cifPremium: 0.15,
        cifUnit: '$/oz',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 15,
        domContractUnit: 'kg',
        domContractLabel: '15kg/手',
        foreignContractSize: 5000,
        foreignContractUnit: 'oz',
        foreignContractLabel: 'COMEX 5000oz/手',
        taxNote: '进口0% · VAT 13% · 出口折损13%',
      },
      PT: {
        code: 'PT',
        name: '铂金',
        category: 'precious',
        domSpotName: 'Pt99.95',
        domSpotPrice: 301.2,
        domFutName: '上金所 Pt(T+D)参考',
        domFutPrice: 302.1,
        domUnit: '元/克',
        mainName: 'LPPM 伦敦铂',
        mainPrice: 1378.9,
        mainUnit: '$/oz',
        subName: 'NYMEX 铂金',
        subPrice: 1385.5,
        subUnit: '$/oz',
        cifPremium: 10.0,
        cifUnit: '$/oz',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0,
        exportDuty: 0,
        domContractSize: 1000,
        domContractUnit: 'g',
        domContractLabel: '1000g/手',
        foreignContractSize: 50,
        foreignContractUnit: 'oz',
        foreignContractLabel: 'NYMEX 50oz/手',
        taxNote: '交易所通道 · 关税0% · 增值税0%',
      },
      CU: {
        code: 'CU',
        name: '铜',
        category: 'industrial',
        domSpotName: '长江1#铜',
        domSpotPrice: 100460,
        domFutName: '上期所 CU主力',
        domFutPrice: 100280,
        domUnit: '元/吨',
        mainName: 'LME 铜(3M)',
        mainPrice: 12394.4,
        mainUnit: '$/t',
        subName: 'COMEX 铜',
        subPrice: 12554.4,
        subUnit: '$/t',
        cifPremium: 55,
        cifUnit: '$/t',
        brandSwapUsd: 0,
        lmeCash3M: 12,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 5,
        domContractUnit: 't',
        domContractLabel: '5t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        foreignUsContractSize: 11.3398,
        foreignUsContractLabel: 'COMEX 11.3398t/手',
        taxNote: '进口0% · VAT 13% · 出口折损13%',
      },
      AL: {
        code: 'AL',
        name: '铝',
        category: 'industrial',
        domSpotName: '长江A00铝',
        domSpotPrice: 22410,
        domFutName: '上期所 AL主力',
        domFutPrice: 22380,
        domUnit: '元/吨',
        mainName: 'LME 铝(3M)',
        mainPrice: 2856.35,
        mainUnit: '$/t',
        cifPremium: 110,
        cifUnit: '$/t',
        brandSwapUsd: 0,
        lmeCash3M: -18,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0.15,
        domContractSize: 5,
        domContractUnit: 't',
        domContractLabel: '5t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        taxNote: '进口0% · VAT 13% · 出口税15%',
      },
      ZN: {
        code: 'ZN',
        name: '锌',
        category: 'industrial',
        domSpotName: '长江0#锌',
        domSpotPrice: 24220,
        domFutName: '上期所 ZN主力',
        domFutPrice: 24190,
        domUnit: '元/吨',
        mainName: 'LME 锌(3M)',
        mainPrice: 3559.93,
        mainUnit: '$/t',
        cifPremium: 95,
        cifUnit: '$/t',
        brandSwapUsd: 0,
        lmeCash3M: 5,
        importVat: 0.13,
        importDutyFTA: 0.01,
        importDutyMFN: 0.01,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 5,
        domContractUnit: 't',
        domContractLabel: '5t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        taxNote: '进口1% · VAT 13% · 出口折损13%',
      },
      SN: {
        code: 'SN',
        name: '锡',
        category: 'industrial',
        domSpotName: '长江1#锡',
        domSpotPrice: 331100,
        domFutName: '上期所 SN主力',
        domFutPrice: 330800,
        domUnit: '元/吨',
        mainName: 'LME 锡(3M)',
        mainPrice: 41648.3,
        mainUnit: '$/t',
        cifPremium: 280,
        cifUnit: '$/t',
        brandSwapUsd: 0,
        lmeCash3M: 45,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0.1,
        domContractSize: 1,
        domContractUnit: 't',
        domContractLabel: '1t/手',
        foreignContractSize: 5,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 5t/手',
        taxNote: '进口0% · VAT 13% · 出口税10%',
      },
      NI: {
        code: 'NI',
        name: '镍',
        category: 'industrial',
        domSpotName: 'SMM 1#电解镍',
        domSpotPrice: 120150,
        domFutName: '上期所 NI主力',
        domFutPrice: 120300,
        domUnit: '元/吨',
        mainName: 'LME 镍(3M)',
        mainPrice: 15624.65,
        mainUnit: '$/t',
        cifPremium: 180,
        cifUnit: '$/t',
        brandSwapUsd: 0,
        lmeCash3M: -85,
        importVat: 0.13,
        importDutyFTA: 0.01,
        importDutyMFN: 0.01,
        exportVatLoss: 0.13,
        exportDuty: 0.15,
        domContractSize: 1,
        domContractUnit: 't',
        domContractLabel: '1t/手',
        foreignContractSize: 25,
        foreignContractUnit: 't',
        foreignContractLabel: 'LME 25t/手',
        taxNote: '进口1% · VAT 13% · 出口税15%',
      },
      LC: {
        code: 'LC',
        name: '碳酸锂',
        category: 'industrial',
        domSpotName: '电池级碳酸锂',
        domSpotPrice: 79200,
        domFutName: '广期所 LC主力',
        domFutPrice: 79500,
        domUnit: '元/吨',
        mainName: 'Fastmarkets Li2CO3 CIF',
        mainPrice: 9750,
        mainUnit: '$/t',
        cifPremium: 0,
        cifUnit: '$/t',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 1,
        domContractUnit: 't',
        domContractLabel: '1t/手',
        foreignContractSize: 1,
        foreignContractUnit: 't',
        foreignContractLabel: 'CME/SGX 1t/手',
        taxNote: '进口0% · VAT 13% · 广期所',
      },
      SI: {
        code: 'SI',
        name: '工业硅',
        category: 'industrial',
        domSpotName: '通氧553#硅',
        domSpotPrice: 11750,
        domFutName: '广期所 SI主力',
        domFutPrice: 11800,
        domUnit: '元/吨',
        mainName: '国际硅553 CIF',
        mainPrice: 1460,
        mainUnit: '$/t',
        cifPremium: 0,
        cifUnit: '$/t',
        brandSwapUsd: 0,
        lmeCash3M: 0,
        importVat: 0.13,
        importDutyFTA: 0,
        importDutyMFN: 0,
        exportVatLoss: 0.13,
        exportDuty: 0,
        domContractSize: 5,
        domContractUnit: 't',
        domContractLabel: '5t/手',
        foreignContractSize: 5,
        foreignContractUnit: 't',
        foreignContractLabel: 'CIF参考 5t/手',
        taxNote: '进口0% · VAT 13% · 广期所',
      },
    },
  };
}

function safeFinite(val: unknown, fallback: number, min = 0, max = 1e9): number {
  if (typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max) {
    return val;
  }
  return fallback;
}

function safeDeepMergeState(raw: unknown, initialDark: boolean): TerminalPersistedState {
  const base = createDefaultBenchmarkState(initialDark);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const obj = raw as Record<string, unknown>;
  const isUpgradingFromV1 = typeof obj.version !== 'number' || obj.version < TERMINAL_STATE_VERSION;
  const rawMetals =
    obj.metals && typeof obj.metals === 'object' && !Array.isArray(obj.metals)
      ? (obj.metals as Record<string, unknown>)
      : {};

  const mergedMetals = { ...base.metals };
  for (const code of METAL_ORDER) {
    const def = base.metals[code];
    const candidate = rawMetals[code];
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      const m = candidate as Record<string, unknown>;
      mergedMetals[code] = {
        ...def,
        domSpotPrice: safeFinite(m.domSpotPrice, def.domSpotPrice, 0.0001),
        domFutPrice: safeFinite(m.domFutPrice, def.domFutPrice, 0.0001),
        mainPrice: safeFinite(m.mainPrice, def.mainPrice, 0.0001),
        subPrice:
          def.subPrice !== undefined
            ? safeFinite(m.subPrice, def.subPrice, 0.0001)
            : undefined,
        cifPremium: safeFinite(m.cifPremium, def.cifPremium, -5000, 10000),
        brandSwapUsd: isUpgradingFromV1
          ? def.brandSwapUsd
          : safeFinite(m.brandSwapUsd, def.brandSwapUsd, 0, 5000),
        lmeCash3M: safeFinite(m.lmeCash3M, def.lmeCash3M, -5000, 5000),
      };
    }
  }

  return {
    version: TERMINAL_STATE_VERSION,
    spotFx: safeFinite(obj.spotFx, base.spotFx, 1, 20),
    swapPips3M: safeFinite(obj.swapPips3M, base.swapPips3M, -5000, 5000),
    dteDays: Math.round(safeFinite(obj.dteDays, base.dteDays, 1, 180)),
    usdRate: safeFinite(obj.usdRate, base.usdRate, 0, 0.5),
    cnyRate: safeFinite(obj.cnyRate, base.cnyRate, 0, 0.5),
    carryDays: Math.round(safeFinite(obj.carryDays, base.carryDays, 0, 365)),
    nightGapBuffer:
      typeof obj.nightGapBuffer === 'boolean' ? obj.nightGapBuffer : base.nightGapBuffer,
    tradeMode: obj.tradeMode === 'BONDED' ? 'BONDED' : 'DUTY_PAID',
    taxRegime: obj.taxRegime === 'MFN' ? 'MFN' : 'FTA',
    globalAnchor: obj.globalAnchor === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY',
    comexCuUnit: obj.comexCuUnit === 'cents_lb' ? 'cents_lb' : 'usd_t',
    darkMode: typeof obj.darkMode === 'boolean' ? obj.darkMode : initialDark,
    metals: mergedMetals,
  };
}

function loadStateSafe(initialDark: boolean): TerminalPersistedState {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const rawStr = window.localStorage.getItem(STORAGE_KEY);
      if (rawStr) {
        return safeDeepMergeState(JSON.parse(rawStr), initialDark);
      }
    }
  } catch {
    // fallback safely to benchmark snapshot
  }
  return createDefaultBenchmarkState(initialDark);
}

function saveStateSafe(state: TerminalPersistedState): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore localStorage quota/privacy errors
  }
}

function computeForwardFxRate(
  spotFx: number,
  cnyRateDecimal: number,
  usdRateDecimal: number,
  dteDays: number
): number {
  const clampedDte = Math.min(180, Math.max(1, dteDays));
  const denom = Math.max(0.0001, 1 + usdRateDecimal * (clampedDte / 360));
  return spotFx * ((1 + cnyRateDecimal * (clampedDte / 360)) / denom);
}

interface ParsedLiveMetalQuotes {
  spotFx?: number;
  domFutures: Partial<Record<MetalCode, number>>;
  foreignPrimary: Partial<Record<MetalCode, number>>;
  foreignSecondary: Partial<Record<MetalCode, number>>;
  telemetry: Partial<Record<MetalCode, MetalLiveTelemetry>>;
}

function parseLiveMetalQuotes(sinaText: string, tencentText = ''): ParsedLiveMetalQuotes | null {
  const sinaMap: Record<string, string[]> = {};
  if (sinaText && typeof sinaText === 'string') {
    const re = /hq_str_([a-zA-Z0-9_]+)\s*=\s*"([^"]*)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sinaText)) !== null) {
      if (m[2]) {
        sinaMap[m[1]] = m[2].split(',');
      }
    }
  }

  const tencentMap: Record<string, string[]> = {};
  if (tencentText && typeof tencentText === 'string') {
    const re = /v_([a-zA-Z0-9_]+)\s*=\s*"([^"]*)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(tencentText)) !== null) {
      if (m[2]) {
        tencentMap[m[1]] = m[2].split('~');
      }
    }
  }

  if (Object.keys(sinaMap).length === 0 && Object.keys(tencentMap).length === 0) {
    return null;
  }

  const parseNum = (s: string | undefined, min = 0.0001, max = 1e8): number | undefined => {
    if (!s) return undefined;
    const n = Number(s.trim());
    return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
  };

  const fxParts = sinaMap.fx_susdcnh;
  const spotFx = fxParts
    ? parseNum(fxParts[1], 4, 12) ?? parseNum(fxParts[8], 4, 12) ?? parseNum(fxParts[3], 4, 12)
    : undefined;

  const readNf = (
    key: string,
    min = 1,
    max = 2e6
  ): { price?: number; pct?: number; high?: number; low?: number } => {
    const p = sinaMap[key];
    if (!p) return {};
    const price =
      parseNum(p[8], min, max) ??
      parseNum(p[9], min, max) ??
      parseNum(p[10], min, max) ??
      parseNum(p[5], min, max) ??
      parseNum(p[2], min, max);
    const prevSettle =
      parseNum(p[10], min, max) ?? parseNum(p[5], min, max) ?? parseNum(p[2], min, max);
    const high = parseNum(p[3], min, max);
    const low = parseNum(p[4], min, max);
    const pct =
      price !== undefined && prevSettle !== undefined && prevSettle > 0
        ? ((price - prevSettle) / prevSettle) * 100
        : undefined;
    return { price, pct, high, low };
  };

  const readTencentFut = (
    key: string,
    min = 1,
    max = 2e6
  ): { price?: number; pct?: number; high?: number; low?: number } => {
    const p = tencentMap[key];
    if (!p) return {};
    const price = parseNum(p[3], min, max);
    const prevClose = parseNum(p[4], min, max) ?? parseNum(p[5], min, max);
    const high = parseNum(p[33], min, max);
    const low = parseNum(p[34], min, max);
    const pct =
      price !== undefined && prevClose !== undefined && prevClose > 0
        ? ((price - prevClose) / prevClose) * 100
        : undefined;
    return { price, pct, high, low };
  };

  const readHf = (key: string, min = 0.1, max = 1e6): { price?: number; pct?: number } => {
    const p = sinaMap[key];
    if (!p) return {};
    const price = parseNum(p[0], min, max) ?? parseNum(p[7], min, max);
    const prevClose = parseNum(p[7], min, max) ?? parseNum(p[8], min, max);
    const pct =
      price !== undefined && prevClose !== undefined && prevClose > 0
        ? ((price - prevClose) / prevClose) * 100
        : undefined;
    return { price, pct };
  };

  const nfAU = readNf('nf_AU0', 100, 10000);
  const nfAG = readNf('nf_AG0', 500, 100000);
  const nfCU = readNf('nf_CU0', 10000, 500000);
  const nfAL = readNf('nf_AL0', 5000, 100000);
  const nfZN = readNf('nf_ZN0', 5000, 150000);
  const nfNI = readNf('nf_NI0', 20000, 800000);
  const nfSN = readNf('nf_SN0', 50000, 1500000);
  const nfLC = readNf('nf_LC0', 5000, 500000);
  const txLC = readTencentFut('r_LC0', 5000, 500000);
  const lcDom = nfLC.price !== undefined ? nfLC : txLC;

  const nfSI = readNf('nf_SI0', 3000, 200000);
  const txSI = readTencentFut('r_SI0', 3000, 200000);
  const siDom = nfSI.price !== undefined ? nfSI : txSI;

  const domFutures: Partial<Record<MetalCode, number>> = {
    AU: nfAU.price,
    AG: nfAG.price,
    CU: nfCU.price,
    AL: nfAL.price,
    ZN: nfZN.price,
    NI: nfNI.price,
    SN: nfSN.price,
    LC: lcDom.price,
    SI: siDom.price,
  };

  const hfGC = readHf('hf_GC', 500, 20000);
  const hfSI = readHf('hf_SI', 5, 500);
  const hfXPT = readHf('hf_XPT', 200, 10000);
  const hfHG = readHf('hf_HG', 50, 2000);
  const hfCAD = readHf('hf_CAD', 2000, 50000);
  const hfAHD = readHf('hf_AHD', 500, 15000);
  const hfZSD = readHf('hf_ZSD', 500, 15000);
  const hfNID = readHf('hf_NID', 3000, 100000);
  const hfSND = readHf('hf_SND', 5000, 150000);

  const hgUsdT =
    hfHG.price !== undefined ? Number((hfHG.price * COMEX_HG_CENTS_LB_TO_USD_T).toFixed(2)) : undefined;

  const foreignPrimary: Partial<Record<MetalCode, number>> = {
    CU: hfCAD.price,
    AL: hfAHD.price,
    ZN: hfZSD.price,
    NI: hfNID.price,
    SN: hfSND.price,
  };
  if (hfGC.price !== undefined) foreignPrimary.AU = hfGC.price;
  if (hfSI.price !== undefined) foreignPrimary.AG = hfSI.price;
  if (hfXPT.price !== undefined) foreignPrimary.PT = hfXPT.price;

  const foreignSecondary: Partial<Record<MetalCode, number>> = {
    AU: hfGC.price,
    AG: hfSI.price,
    PT: hfXPT.price,
    CU: hgUsdT,
  };

  const telemetry: Partial<Record<MetalCode, MetalLiveTelemetry>> = {
    AU: { domPct: nfAU.pct, foreignPct: hfGC.pct, domHigh: nfAU.high, domLow: nfAU.low },
    AG: { domPct: nfAG.pct, foreignPct: hfSI.pct, domHigh: nfAG.high, domLow: nfAG.low },
    PT: { foreignPct: hfXPT.pct },
    CU: { domPct: nfCU.pct, foreignPct: hfCAD.pct ?? hfHG.pct, domHigh: nfCU.high, domLow: nfCU.low },
    AL: { domPct: nfAL.pct, foreignPct: hfAHD.pct, domHigh: nfAL.high, domLow: nfAL.low },
    ZN: { domPct: nfZN.pct, foreignPct: hfZSD.pct, domHigh: nfZN.high, domLow: nfZN.low },
    NI: { domPct: nfNI.pct, foreignPct: hfNID.pct, domHigh: nfNI.high, domLow: nfNI.low },
    SN: { domPct: nfSN.pct, foreignPct: hfSND.pct, domHigh: nfSN.high, domLow: nfSN.low },
    LC: { domPct: lcDom.pct, domHigh: lcDom.high, domLow: lcDom.low },
    SI: { domPct: siDom.pct, domHigh: siDom.high, domLow: siDom.low },
  };

  const hasAny =
    spotFx !== undefined ||
    Object.values(domFutures).some((v) => v !== undefined) ||
    Object.values(foreignPrimary).some((v) => v !== undefined) ||
    Object.values(foreignSecondary).some((v) => v !== undefined);

  return hasAny ? { spotFx, domFutures, foreignPrimary, foreignSecondary, telemetry } : null;
}

const DIRECT_SINA_METAL_LIVE_URL =
  'https://hq.sinajs.cn/list=fx_susdcnh,nf_AU0,nf_AG0,nf_CU0,nf_AL0,nf_ZN0,nf_NI0,nf_SN0,nf_LC0,nf_SI0,hf_GC,hf_SI,hf_XPT,hf_HG,hf_CAD,hf_AHD,hf_ZSD,hf_NID,hf_SND';
const DIRECT_TENCENT_GFEX_METAL_URL = 'https://qt.gtimg.cn/q=r_LC0,r_SI0';

async function fetchLiveMetalQuotes(): Promise<ParsedLiveMetalQuotes | null> {
  if (!isNativeCapacitor()) {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 8500);
    try {
      const resp = await fetch('/api/metal/live', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (resp.ok) {
        const payload = (await resp.json()) as {
          ok?: boolean;
          sinaText?: string;
          tencentText?: string;
        };
        if (payload && (payload.sinaText?.trim() || payload.tencentText?.trim())) {
          const parsed = parseLiveMetalQuotes(payload.sinaText || '', payload.tencentText || '');
          if (parsed) return parsed;
        }
      }
    } catch {
      // Fall through to direct/native fallback
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  try {
    const [sinaText, tencentText] = await Promise.all([
      nativeHttpGetText(DIRECT_SINA_METAL_LIVE_URL, {
        timeoutMs: 7500,
        headers: {
          Referer: 'https://finance.sina.com.cn',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: '*/*',
        },
      }),
      nativeHttpGetText(DIRECT_TENCENT_GFEX_METAL_URL, {
        timeoutMs: 6500,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: '*/*',
        },
      }),
    ]);
    return parseLiveMetalQuotes(sinaText || '', tencentText || '');
  } catch {
    return null;
  }
}

function getMetalUnitFactor(code: MetalCode): number {
  if (code === 'AU' || code === 'PT') return AU_PT_USD_OZ_TO_RMB_G;
  if (code === 'AG') return AG_USD_OZ_TO_RMB_KG;
  return 1;
}

function computeMetalMetrics(
  config: MetalConfigInput,
  params: {
    spotFx: number;
    swapPips3M: number;
    dteDays: number;
    usdRate: number;
    cnyRate: number;
    carryDays: number;
    nightGapBuffer: boolean;
    tradeMode: TradeMode;
    taxRegime: TaxRegime;
    globalAnchor: GlobalAnchorMode;
  },
  fxOverride?: number,
  globalPriceScale = 1
): ComputedMetalMetrics {
  const {
    spotFx,
    dteDays,
    usdRate,
    cnyRate,
    carryDays,
    nightGapBuffer,
    tradeMode,
    taxRegime,
    globalAnchor,
  } = params;

  const clampedDte = Math.min(180, Math.max(1, dteDays));

  // 全品种主屏与抽屉共用同一远期汇率 (ACT/360)
  const baseContractFx = computeForwardFxRate(spotFx, cnyRate, usdRate, clampedDte);
  const contractFx = fxOverride !== undefined ? fxOverride : baseContractFx;

  // 国际基准价对齐 P_global_aligned
  const hasSubAnchor = typeof config.subPrice === 'number' && Number.isFinite(config.subPrice);
  const useSecondary = globalAnchor === 'SECONDARY' && hasSubAnchor;
  const activeAnchorKind: 'PRIMARY' | 'SECONDARY' = useSecondary ? 'SECONDARY' : 'PRIMARY';
  const activeAnchorName = useSecondary && config.subName ? config.subName : config.mainName;
  const activeGlobalUnit = useSecondary && config.subUnit ? config.subUnit : config.mainUnit;
  const rawGlobalQuote =
    useSecondary && config.subPrice !== undefined ? config.subPrice : config.mainPrice;

  const isPromptAligned =
    !useSecondary &&
    config.category === 'industrial' &&
    config.code !== 'LC' &&
    config.code !== 'SI';
  const baseAligned = isPromptAligned
    ? rawGlobalQuote + config.lmeCash3M * ((90 - clampedDte) / 90)
    : rawGlobalQuote;
  const globalAlignedPrice = Math.max(0, baseAligned * globalPriceScale);
  const isSqueezeAlert = config.category === 'industrial' && config.lmeCash3M > 30;

  // 统一乘法换算: 基础人民币价 = (外盘美元价 + CIF) × 远期汇率(ACT/360) × 换算系数
  const cifRaw = config.cifPremium;
  const brandSwap = config.brandSwapUsd;
  const unitFactor = getMetalUnitFactor(config.code);

  const globalPureUsdUnit = globalAlignedPrice * unitFactor;
  const globalAllInUsdUnit = (globalAlignedPrice + cifRaw + brandSwap) * unitFactor;
  const fobUsdUnit = (config.code === 'AU' ? 0 : 0.5 * cifRaw) * unitFactor;

  // 2026年12月完税口径 vs 保税交割（关税0%、增值税0%）
  const isBonded = tradeMode === 'BONDED';
  const activeImportDuty = isBonded
    ? 0
    : taxRegime === 'FTA'
    ? config.importDutyFTA
    : config.importDutyMFN;
  const activeImportVat = isBonded ? 0 : config.importVat;
  const activeExportVatLoss = isBonded ? 0 : config.exportVatLoss;
  const activeExportDuty = isBonded ? 0 : config.exportDuty;

  const baseRmbPrice = globalAllInUsdUnit * contractFx;
  const baseImpParity = baseRmbPrice * (1 + activeImportDuty) * (1 + activeImportVat);

  // 全成本进口平价 = 含税人民币价 × (1 + 国内利率 × 资金天数 / 360)
  const carryMultiplier = 1 + cnyRate * (carryDays / 360);
  const carryCost = baseImpParity * (carryMultiplier - 1);
  const gapCost = nightGapBuffer ? baseImpParity * 0.003 : 0;
  const importParity = baseImpParity * carryMultiplier + gapCost;

  // 出口平价: 剔除不可退增值税 (/ 1.13) 及额外扣除出口关税 (铝 15%、镍 15%、锡 10%)
  const exportNumerator = Math.max(0, globalPureUsdUnit - fobUsdUnit) * contractFx;
  const exportParity =
    exportNumerator / ((1 + activeExportVatLoss) * (1 + activeExportDuty));

  const deadbandLowerPct =
    importParity > 0 ? ((exportParity - importParity) / importParity) * 100 : 0;

  const futPremiumPct =
    importParity > 0 ? ((config.domFutPrice - importParity) / importParity) * 100 : 0;
  const spotPremiumPct =
    importParity > 0 ? ((config.domSpotPrice - importParity) / importParity) * 100 : 0;
  const domBasis = config.domSpotPrice - config.domFutPrice;

  const baselineCenter = deadbandLowerPct * 0.35;
  const baselineStd = config.category === 'precious' ? 1.5 : 2.2;
  const premiumZScore = (futPremiumPct - baselineCenter) / baselineStd;
  const isTwoSigma = Math.abs(premiumZScore) >= 2;

  let signal: 'IMPORT_OPEN' | 'DEADBAND' | 'EXPORT_OPEN' = 'DEADBAND';
  if (config.domFutPrice > importParity) {
    signal = 'IMPORT_OPEN';
  } else if (config.domFutPrice < exportParity) {
    signal = 'EXPORT_OPEN';
  }

  const pureFxDenominator =
    globalAllInUsdUnit * (1 + activeImportDuty) * (1 + activeImportVat) * carryMultiplier;
  const pureImpliedFx =
    pureFxDenominator > 0
      ? (config.domFutPrice - gapCost) / pureFxDenominator
      : contractFx;
  const fxDevBps =
    contractFx > 0 ? ((pureImpliedFx - contractFx) / contractFx) * 10000 : 0;

  const priceDecimals = config.code === 'AU' || config.code === 'PT' ? 2 : 0;

  return {
    config,
    contractFx,
    activeAnchorKind,
    activeAnchorName,
    rawGlobalQuote,
    globalAlignedPrice,
    isPromptAligned,
    isSqueezeAlert,
    activeGlobalUnit,
    unitFactor,
    globalPureUsdUnit,
    globalAllInUsdUnit,
    fobUsdUnit,
    activeImportDuty,
    activeImportVat,
    activeExportVatLoss,
    activeExportDuty,
    baseImpParity,
    carryCost,
    gapCost,
    importParity,
    exportParity,
    deadbandLowerPct,
    futPremiumPct,
    spotPremiumPct,
    premiumZScore,
    isTwoSigma,
    domBasis,
    signal,
    pureImpliedFx,
    fxDevBps,
    priceDecimals,
  };
}

function fmtPrice(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtSignedPrice(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const prefix = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${prefix}${Math.abs(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function fmtSignedPct(value: number): string {
  if (!Number.isFinite(value)) return '0.00%';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}%`;
}

function fmtSignedBps(value: number): string {
  if (!Number.isFinite(value)) return '0 bps';
  const rounded = Math.round(value);
  const prefix = rounded > 0 ? '+' : '';
  return `${prefix}${rounded} bps`;
}

interface DecimalInputProps {
  value: number;
  decimals?: number;
  onChange: (nextVal: number) => void;
  className?: string;
  ariaLabel?: string;
  allowNegative?: boolean;
  minVal?: number;
  maxVal?: number;
}

const DecimalNumberInput: React.FC<DecimalInputProps> = ({
  value,
  decimals = 2,
  onChange,
  className = '',
  ariaLabel,
  allowNegative = false,
  minVal,
  maxVal,
}) => {
  const formatted = useMemo(() => {
    if (!Number.isFinite(value)) return '0';
    return decimals === 0 ? String(Math.round(value)) : String(Number(value.toFixed(decimals)));
  }, [value, decimals]);

  const [draft, setDraft] = useState(formatted);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatted);
    }
  }, [formatted, focused]);

  const commitValue = (parsed: number): number => {
    let next = Number.isFinite(parsed) ? parsed : 0;
    if (!allowNegative && next < 0) next = 0;
    if (minVal !== undefined && next < minVal) next = minVal;
    if (maxVal !== undefined && next > maxVal) next = maxVal;
    return Number.isFinite(next) ? next : 0;
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={focused ? draft : formatted}
      onFocus={(e) => {
        setFocused(true);
        setDraft(formatted);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim();
        if (trimmed === '' || trimmed === '-' || trimmed === '.') {
          const fallbackVal = commitValue(0);
          onChange(fallbackVal);
          setDraft(
            decimals === 0
              ? String(Math.round(fallbackVal))
              : String(Number(fallbackVal.toFixed(decimals)))
          );
          return;
        }
        const parsed = parseFloat(trimmed.replace(/,/g, ''));
        if (Number.isFinite(parsed)) {
          const clamped = commitValue(parsed);
          onChange(clamped);
          setDraft(
            decimals === 0
              ? String(Math.round(clamped))
              : String(Number(clamped.toFixed(decimals)))
          );
          return;
        }
        setDraft(formatted);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const regex = allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/;
        if (regex.test(raw) || raw === '' || (allowNegative && raw === '-')) {
          setDraft(raw);
          if (raw === '' || raw === '-' || raw === '.' || raw === '-.') {
            onChange(0);
            return;
          }
          const parsed = parseFloat(raw);
          if (Number.isFinite(parsed) && (allowNegative || parsed >= 0)) {
            let liveVal = parsed;
            if (maxVal !== undefined && liveVal > maxVal) liveVal = maxVal;
            onChange(liveVal);
          }
        }
      }}
      className={className}
    />
  );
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

export const MetalArbitrageTerminal: React.FC<MetalArbitrageTerminalProps> = ({
  onDrawerOpenChange,
  refreshTrigger = 0,
  onUpdatedTimeChange,
  initialMetalTarget = null,
}) => {
  const initialDarkDetected =
    typeof document !== 'undefined' &&
    document.documentElement.classList.contains('dark');

  const isDesktopMd = useIsDesktopMd();
  const [state, setState] = useState<TerminalPersistedState>(() =>
    loadStateSafe(initialDarkDetected)
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedCode, setSelectedCode] = useState<MetalCode | null>(
    () => initialMetalTarget?.code ?? null
  );
  const [liveTelemetry, setLiveTelemetry] = useState<Partial<Record<MetalCode, MetalLiveTelemetry>>>({});
  const [hedgeDomLots, setHedgeDomLots] = useState<number>(10);
  const [domMarginRatePct, setDomMarginRatePct] = useState<number>(12);
  const [resetToast, setResetToast] = useState<string | null>(null);
  const [isLiveSyncing, setIsLiveSyncing] = useState(false);
  const lastTriggerTargetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (initialMetalTarget?.code) {
      setSelectedCode(initialMetalTarget.code);
    }
  }, [initialMetalTarget]);

  useEffect(() => {
    saveStateSafe(state);
  }, [state]);

  const activeDetailCode: MetalCode | null = isDesktopMd
    ? selectedCode ?? 'AU'
    : selectedCode;
  const showMobileSheet = !isDesktopMd && Boolean(selectedCode);

  const closeDrawer = useCallback(() => {
    setSelectedCode(null);
    window.setTimeout(() => {
      lastTriggerTargetRef.current?.focus?.();
    }, 30);
  }, []);

  useEffect(() => {
    onDrawerOpenChange?.(showMobileSheet);
  }, [showMobileSheet, onDrawerOpenChange]);

  useEffect(() => {
    return () => {
      onDrawerOpenChange?.(false);
    };
  }, [onDrawerOpenChange]);

  useSystemBackLayer(
    showMobileSheet,
    closeDrawer,
    BACK_PRIORITY.MODAL,
    'metal-4d-drawer'
  );

  useEffect(() => {
    if (!showMobileSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMobileSheet, closeDrawer]);

  const applyLiveQuotes = useCallback(
    (quotes: ParsedLiveMetalQuotes, baseSnapshot?: TerminalPersistedState) => {
      setState((prev) => {
        const src = baseSnapshot ?? prev;
        const nextMetals = { ...src.metals };
        for (const code of METAL_ORDER) {
          const cur = src.metals[code];
          const liveDomFut = quotes.domFutures[code];
          const liveMain = quotes.foreignPrimary[code];
          const liveSub = quotes.foreignSecondary[code];
          let nextSpot = cur.domSpotPrice;
          if (liveDomFut !== undefined && cur.domFutPrice > 0) {
            const basis = cur.domSpotPrice - cur.domFutPrice;
            nextSpot = Math.max(0.01, Number((liveDomFut + basis).toFixed(code === 'AU' || code === 'PT' ? 2 : 0)));
          }
          nextMetals[code] = {
            ...cur,
            domFutPrice: liveDomFut ?? cur.domFutPrice,
            domSpotPrice: nextSpot,
            mainPrice: liveMain ?? cur.mainPrice,
            subPrice: cur.subPrice !== undefined ? (liveSub ?? cur.subPrice) : undefined,
          };
        }
        return {
          ...src,
          spotFx: quotes.spotFx ?? src.spotFx,
          metals: nextMetals,
        };
      });
      setLiveTelemetry(quotes.telemetry);
      onUpdatedTimeChange?.(
        new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    },
    [onUpdatedTimeChange]
  );

  const syncLiveFeed = useCallback(
    async (baseSnapshot?: TerminalPersistedState, silent = false) => {
      setIsLiveSyncing(true);
      try {
        const quotes = await fetchLiveMetalQuotes();
        if (quotes) {
          applyLiveQuotes(quotes, baseSnapshot);
          if (!silent) {
            setResetToast('已同步实时行情');
            window.setTimeout(() => setResetToast(null), 1800);
          }
        } else if (!silent) {
          setResetToast('已恢复基准快照');
          window.setTimeout(() => setResetToast(null), 1800);
        }
      } finally {
        setIsLiveSyncing(false);
      }
    },
    [applyLiveQuotes]
  );

  useEffect(() => {
    void syncLiveFeed(undefined, true);
  }, [syncLiveFeed]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      void syncLiveFeed(undefined, false);
    }
  }, [refreshTrigger, syncLiveFeed]);

  useEffect(() => {
    const onGlobalLiveSync = () => {
      void syncLiveFeed(undefined, true);
    };
    window.addEventListener('app-live-sync', onGlobalLiveSync);
    const timer = window.setInterval(() => {
      void syncLiveFeed(undefined, true);
    }, 20000);
    return () => {
      window.removeEventListener('app-live-sync', onGlobalLiveSync);
      window.clearInterval(timer);
    };
  }, [syncLiveFeed]);

  const handleResetBenchmark = useCallback(() => {
    const fresh = createDefaultBenchmarkState(state.darkMode);
    setState(fresh);
    saveStateSafe(fresh);
    setHedgeDomLots(10);
    setDomMarginRatePct(12);
    void syncLiveFeed(fresh, false);
  }, [state.darkMode, syncLiveFeed]);

  const updateMetalField = useCallback(
    (
      code: MetalCode,
      field:
        | 'domSpotPrice'
        | 'domFutPrice'
        | 'mainPrice'
        | 'subPrice'
        | 'cifPremium'
        | 'brandSwapUsd'
        | 'lmeCash3M',
      val: number
    ) => {
      setState((prev) => ({
        ...prev,
        metals: {
          ...prev.metals,
          [code]: {
            ...prev.metals[code],
            [field]: Number.isFinite(val) ? val : 0,
          },
        },
      }));
    },
    []
  );

  const engineParams = useMemo(
    () => ({
      spotFx: state.spotFx,
      swapPips3M: state.swapPips3M,
      dteDays: state.dteDays,
      usdRate: state.usdRate,
      cnyRate: state.cnyRate,
      carryDays: state.carryDays,
      nightGapBuffer: state.nightGapBuffer,
      tradeMode: state.tradeMode,
      taxRegime: state.taxRegime,
      globalAnchor: state.globalAnchor,
    }),
    [state]
  );

  const computedList = useMemo(() => {
    return METAL_ORDER.map((code) =>
      computeMetalMetrics(state.metals[code], engineParams)
    );
  }, [state.metals, engineParams]);

  const computedMap = useMemo(() => {
    const map = {} as Record<MetalCode, ComputedMetalMetrics>;
    for (const item of computedList) {
      map[item.config.code] = item;
    }
    return map;
  }, [computedList]);

  // 按期货盘面净溢价率 Fut_Premium_Pct 降序排列
  const sortedForBullet = useMemo(() => {
    return [...computedList].sort((a, b) => b.futPremiumPct - a.futPremiumPct);
  }, [computedList]);

  // 动态自适应比例尺：完整包裹最深死区、期货点与现货短竖线，且安全限制在 2%~98%
  const bulletScale = useMemo(() => {
    let minVal = -15;
    let maxVal = 10;
    for (const m of sortedForBullet) {
      minVal = Math.min(minVal, m.deadbandLowerPct, m.futPremiumPct, m.spotPremiumPct);
      maxVal = Math.max(maxVal, m.futPremiumPct, m.spotPremiumPct);
    }
    const minBound = Math.min(-15, Math.floor(minVal - 4));
    const maxBound = Math.max(10, Math.ceil(maxVal + 4));
    const span = Math.max(10, maxBound - minBound);
    return {
      minBound,
      maxBound,
      span,
      toPctPos: (val: number) =>
        Math.min(98, Math.max(2, ((val - minBound) / span) * 100)),
    };
  }, [sortedForBullet]);

  // 顶部雷达核心指标（全品种统一使用 ACT/360 远期汇率）
  const radarMetrics = useMemo(() => {
    const clampedDte = Math.min(180, Math.max(1, state.dteDays));
    const sharedForwardFx = computeForwardFxRate(
      state.spotFx,
      state.cnyRate,
      state.usdRate,
      clampedDte
    );
    const cuBasis =
      (state.metals.CU.subPrice ?? state.metals.CU.mainPrice) -
      state.metals.CU.mainPrice;
    const auEfp =
      (state.metals.AU.subPrice ?? state.metals.AU.mainPrice) -
      state.metals.AU.mainPrice;
    const cuDislocation = Math.abs(cuBasis) > 150;
    const auDislocation = Math.abs(auEfp) > 15;
    const usDislocation = cuDislocation || auDislocation;

    const auAgRatio =
      state.metals.AG.mainPrice > 0
        ? state.metals.AU.mainPrice / state.metals.AG.mainPrice
        : 0;
    const cuAuRatio =
      state.metals.AU.mainPrice > 0
        ? (state.metals.CU.mainPrice / LB_TO_MT / state.metals.AU.mainPrice) * 1000
        : 0;

    return {
      clampedDte,
      sharedForwardFx,
      cuBasis,
      auEfp,
      cuDislocation,
      auDislocation,
      usDislocation,
      auAgRatio,
      cuAuRatio,
    };
  }, [state]);

  const selectedMetrics = activeDetailCode ? computedMap[activeDetailCode] : null;

  // 3×3 敏感度分析矩阵 (汇率 -1%, 0%, +1% × 外盘价格 -2%, 0%, +2%)
  const sensitivityMatrix = useMemo(() => {
    if (!selectedMetrics) return null;
    const fxDeltas = [-0.01, 0, 0.01];
    const priceDeltas = [-0.02, 0, 0.02];
    return fxDeltas.map((fxD) => ({
      fxDelta: fxD,
      fxValue: selectedMetrics.contractFx * (1 + fxD),
      cells: priceDeltas.map((pD) => {
        const res = computeMetalMetrics(
          selectedMetrics.config,
          engineParams,
          selectedMetrics.contractFx * (1 + fxD),
          1 + pD
        );
        return {
          priceDelta: pD,
          futPremiumPct: res.futPremiumPct,
          signal: res.signal,
        };
      }),
    }));
  }, [selectedMetrics, engineParams]);

  // 双口径跨市对冲与保证金风控计算器
  const hedgeCalculation = useMemo(() => {
    if (!selectedMetrics) return null;
    const cfg = selectedMetrics.config;
    const lots = Math.max(0, Number.isFinite(hedgeDomLots) ? hedgeDomLots : 0);
    const marginRate = Math.min(1, Math.max(0.01, (Number.isFinite(domMarginRatePct) ? domMarginRatePct : 12) / 100));
    const totalDomQty = lots * cfg.domContractSize;

    // 统一乘法系数换算外盘物理单位
    let physicalForeignUnitQty = totalDomQty;
    if (cfg.domContractUnit === 'g') {
      physicalForeignUnitQty = totalDomQty * AU_PT_USD_OZ_TO_RMB_G;
    } else if (cfg.domContractUnit === 'kg') {
      physicalForeignUnitQty = totalDomQty * AG_USD_OZ_TO_RMB_KG;
    }

    const useComexCopperUnit =
      cfg.code === 'CU' &&
      selectedMetrics.activeAnchorKind === 'SECONDARY' &&
      Boolean(cfg.foreignUsContractSize);

    const foreignContractSize = useComexCopperUnit
      ? (cfg.foreignUsContractSize as number)
      : cfg.foreignContractSize;
    const foreignContractLabel = useComexCopperUnit
      ? (cfg.foreignUsContractLabel as string)
      : cfg.foreignContractLabel;

    const exactPhysicalForeignLots = foreignContractSize > 0 ? physicalForeignUnitQty / foreignContractSize : 0;
    const vatFactor = 1 + selectedMetrics.activeImportVat;
    const exactSpreadForeignLots = exactPhysicalForeignLots * vatFactor;

    const formatWholeLotNote = (exact: number): string => {
      if (!Number.isFinite(exact) || exact <= 0) return '整手 0';
      const rounded = Math.round(exact);
      if (rounded === 0) return '整手 0 · 需迷你合约对冲';
      const deltaPct = ((rounded - exact) / exact) * 100;
      if (Math.abs(deltaPct) < 0.1) return `整手 ${rounded}`;
      return `整手 ${rounded} · 敞口差 ${deltaPct > 0 ? '+' : ''}${deltaPct.toFixed(1)}%`;
    };

    const physicalWholeNote = formatWholeLotNote(exactPhysicalForeignLots);
    const spreadWholeNote = formatWholeLotNote(exactSpreadForeignLots);

    const domNotionalRmb = totalDomQty * cfg.domFutPrice;
    const domInitialMarginRmb = domNotionalRmb * marginRate;

    const foreignNotionalPhysicalUsd = totalDomQty * selectedMetrics.globalPureUsdUnit;
    const foreignNotionalSpreadUsd = foreignNotionalPhysicalUsd * vatFactor;

    const foreignInitialMarginPhysicalUsd = foreignNotionalPhysicalUsd * 0.1;
    const foreignInitialMarginSpreadUsd = foreignNotionalSpreadUsd * 0.1;

    // 交易摩擦损耗：双边手续费(约万分之二) + 20bps 锁汇滑点
    const foreignNotionalSpreadRmb = foreignNotionalSpreadUsd * selectedMetrics.contractFx;
    const bilateralCommissionRmb = (domNotionalRmb + foreignNotionalSpreadRmb) * 0.0002;
    const fxSlippageRmb = foreignNotionalSpreadRmb * 0.002;
    const totalFrictionRmb = bilateralCommissionRmb + fxSlippageRmb;

    // 外盘单边反向波动 10% 时的追加备用金需求
    const adverse10ReservePhysicalUsd = foreignNotionalPhysicalUsd * 0.1;
    const adverse10ReserveSpreadUsd = foreignNotionalSpreadUsd * 0.1;
    const adverse10ReserveSpreadRmb =
      adverse10ReserveSpreadUsd * selectedMetrics.contractFx;

    return {
      totalDomQty,
      domUnitLabel: cfg.domContractUnit,
      physicalForeignUnitQty,
      foreignUnitLabel: cfg.foreignContractUnit,
      foreignContractLabel,
      exactPhysicalForeignLots,
      exactSpreadForeignLots,
      physicalWholeNote,
      spreadWholeNote,
      vatFactor,
      domNotionalRmb,
      domInitialMarginRmb,
      foreignNotionalPhysicalUsd,
      foreignNotionalSpreadUsd,
      foreignInitialMarginPhysicalUsd,
      foreignInitialMarginSpreadUsd,
      bilateralCommissionRmb,
      fxSlippageRmb,
      totalFrictionRmb,
      adverse10ReservePhysicalUsd,
      adverse10ReserveSpreadUsd,
      adverse10ReserveSpreadRmb,
    };
  }, [selectedMetrics, hedgeDomLots, domMarginRatePct]);

  const d = state.darkMode;

  const theme = useMemo(
    () =>
      d
        ? {
            root: 'bg-black text-slate-100',
            stickyBar:
              'bg-[#1C1C1E]/88 border-white/[0.08] text-slate-100 backdrop-blur-2xl backdrop-saturate-180',
            surface: 'bg-[#1C1C1E] border-white/[0.08]',
            surfaceSubtle: 'bg-[#2C2C2E] border-white/[0.08]',
            card: 'bg-[#1C1C1E] border-white/[0.08] hover:border-amber-500/45',
            textMuted: 'text-neutral-400',
            textSoft: 'text-neutral-200',
            input:
              'bg-[#2C2C2E] border-white/[0.1] text-slate-100 focus:border-amber-400',
            controlNeutral:
              'bg-[#2C2C2E] text-slate-200 border-white/[0.08] hover:bg-[#3A3A3C]',
            sheetBg: 'bg-[#1C1C1E] border-white/[0.1] text-slate-100',
            divider: 'border-white/[0.08]',
            deadbandFill: 'bg-neutral-700/45 border-neutral-600/50',
            zeroLine: 'bg-amber-400',
            bridgeLine: 'bg-neutral-400/75',
          }
        : {
            root: 'bg-[#F2F2F7] text-slate-900',
            stickyBar:
              'bg-white/85 border-black/[0.06] text-slate-900 backdrop-blur-2xl backdrop-saturate-180',
            surface: 'bg-white border-black/[0.06] shadow-2xs',
            surfaceSubtle: 'bg-[#F2F2F7] border-black/[0.06]',
            card: 'bg-white border-black/[0.06] hover:border-amber-500/60 shadow-2xs',
            textMuted: 'text-neutral-500',
            textSoft: 'text-neutral-700',
            input:
              'bg-[#F2F2F7] border-black/[0.08] text-slate-900 focus:border-amber-500',
            controlNeutral:
              'bg-[#F2F2F7] text-slate-700 border-black/[0.08] hover:bg-black/[0.06]',
            sheetBg: 'bg-white border-black/[0.08] text-slate-900',
            divider: 'border-black/[0.06]',
            deadbandFill: 'bg-neutral-200/85 border-neutral-300/75',
            zeroLine: 'bg-amber-600',
            bridgeLine: 'bg-neutral-500/75',
          },
    [d]
  );

  const isPreciousZeroVat =
    selectedMetrics?.config.code === 'AU' || selectedMetrics?.config.code === 'PT';

  const detailPanelBody =
    selectedMetrics && hedgeCalculation && sensitivityMatrix ? (
      <div className="space-y-3.5">
        {/* 1. 四维价格与调期编辑 */}
        <div className={`p-3 rounded-2xl border space-y-2.5 ${theme.surfaceSubtle}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold">四维价格与调期编辑</span>
            <span className="text-[11px] font-bold text-amber-500 tabular-nums">
              期 {fmtSignedPct(selectedMetrics.futPremiumPct)} / 现 {fmtSignedPct(selectedMetrics.spotPremiumPct)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                国内期货 ({selectedMetrics.config.domFutName})
              </label>
              <DecimalNumberInput
                ariaLabel="国内期货价"
                value={selectedMetrics.config.domFutPrice}
                decimals={selectedMetrics.priceDecimals}
                onChange={(v) =>
                  updateMetalField(selectedMetrics.config.code, 'domFutPrice', v)
                }
                className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
              />
            </div>

            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                国内现货 ({selectedMetrics.config.domSpotName})
              </label>
              <DecimalNumberInput
                ariaLabel="国内现货价"
                value={selectedMetrics.config.domSpotPrice}
                decimals={selectedMetrics.priceDecimals}
                onChange={(v) =>
                  updateMetalField(selectedMetrics.config.code, 'domSpotPrice', v)
                }
                className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
              />
            </div>

            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                外盘主锚 ({selectedMetrics.config.mainName})
              </label>
              <DecimalNumberInput
                ariaLabel="外盘主锚价"
                value={selectedMetrics.config.mainPrice}
                decimals={2}
                onChange={(v) =>
                  updateMetalField(selectedMetrics.config.code, 'mainPrice', v)
                }
                className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
              />
            </div>

            {selectedMetrics.config.subPrice !== undefined ? (
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className={`text-[10px] font-bold truncate ${theme.textMuted}`}>
                    外盘次锚 ({selectedMetrics.config.subName} ·{' '}
                    {selectedMetrics.config.code === 'CU' &&
                    state.comexCuUnit === 'cents_lb'
                      ? '¢/lb'
                      : selectedMetrics.config.subUnit}
                    )
                  </label>
                  {selectedMetrics.config.code === 'CU' && (
                    <button
                      type="button"
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          comexCuUnit:
                            prev.comexCuUnit === 'usd_t'
                              ? 'cents_lb'
                              : 'usd_t',
                        }))
                      }
                      className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 text-[9.5px] font-extrabold flex items-center gap-0.5 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      {SVG_ICONS.swap}
                      <span>
                        {state.comexCuUnit === 'usd_t' ? '切¢/lb' : '切$/t'}
                      </span>
                    </button>
                  )}
                </div>
                {selectedMetrics.config.code === 'CU' &&
                state.comexCuUnit === 'cents_lb' ? (
                  <DecimalNumberInput
                    ariaLabel="COMEX铜美分每磅"
                    value={(selectedMetrics.config.subPrice / LB_TO_MT) * 100}
                    decimals={2}
                    onChange={(centsPerLb) =>
                      updateMetalField(
                        'CU',
                        'subPrice',
                        (centsPerLb / 100) * LB_TO_MT
                      )
                    }
                    className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                  />
                ) : (
                  <DecimalNumberInput
                    ariaLabel="外盘次锚价"
                    value={selectedMetrics.config.subPrice}
                    decimals={2}
                    onChange={(v) =>
                      updateMetalField(selectedMetrics.config.code, 'subPrice', v)
                    }
                    className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                  />
                )}
              </div>
            ) : (
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  LME Cash-3M 调期 ($/t)
                </label>
                <DecimalNumberInput
                  ariaLabel="LME Cash-3M 升贴水"
                  value={selectedMetrics.config.lmeCash3M}
                  decimals={0}
                  allowNegative
                  minVal={-5000}
                  maxVal={5000}
                  onChange={(v) =>
                    updateMetalField(selectedMetrics.config.code, 'lmeCash3M', v)
                  }
                  className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
            )}

            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                CIF 升贴水 ({selectedMetrics.config.cifUnit})
              </label>
              <DecimalNumberInput
                ariaLabel="CIF升贴水"
                value={selectedMetrics.config.cifPremium}
                decimals={selectedMetrics.config.category === 'precious' ? 2 : 0}
                allowNegative
                minVal={-5000}
                maxVal={10000}
                onChange={(v) =>
                  updateMetalField(selectedMetrics.config.code, 'cifPremium', v)
                }
                className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
              />
            </div>

            {selectedMetrics.config.category === 'industrial' && (
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  品牌置换费 Brand_Swap ($/t)
                </label>
                <DecimalNumberInput
                  ariaLabel="品牌置换费"
                  value={selectedMetrics.config.brandSwapUsd}
                  decimals={0}
                  minVal={0}
                  maxVal={5000}
                  onChange={(v) =>
                    updateMetalField(selectedMetrics.config.code, 'brandSwapUsd', v)
                  }
                  className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
            )}

            {selectedMetrics.config.code === 'CU' && (
              <div>
                <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                  LME Cash-3M 调期 ($/t)
                </label>
                <DecimalNumberInput
                  ariaLabel="铜 LME Cash-3M 升贴水"
                  value={selectedMetrics.config.lmeCash3M}
                  decimals={0}
                  allowNegative
                  minVal={-5000}
                  maxVal={5000}
                  onChange={(v) =>
                    updateMetalField('CU', 'lmeCash3M', v)
                  }
                  className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                />
              </div>
            )}
          </div>
        </div>

        {/* 2. 双口径跨市对冲与保证金风控计算器 */}
        <div className={`p-3 rounded-2xl border space-y-2.5 ${theme.surfaceSubtle}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <span className="text-amber-500">{SVG_ICONS.calculator}</span>
              <span>跨市对冲与保证金风控</span>
            </div>
            <span className={`text-[10px] font-bold ${theme.textMuted}`}>
              {selectedMetrics.config.domContractLabel} · {hedgeCalculation.foreignContractLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                国内目标手数 ({selectedMetrics.config.domContractLabel})
              </label>
              <DecimalNumberInput
                ariaLabel="国内目标手数"
                value={hedgeDomLots}
                decimals={1}
                minVal={0}
                maxVal={10000}
                onChange={(v) => setHedgeDomLots(v)}
                className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
              />
            </div>

            <div>
              <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                国内保证金率 (%)
              </label>
              <DecimalNumberInput
                ariaLabel="国内保证金率"
                value={domMarginRatePct}
                decimals={1}
                minVal={1}
                maxVal={100}
                onChange={(v) => setDomMarginRatePct(v)}
                className={`w-full px-2.5 py-1.5 rounded-xl border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
              />
            </div>
          </div>

          <div className={`text-[10.5px] tabular-nums ${theme.textMuted}`}>
            物理总量：{hedgeCalculation.totalDomQty.toLocaleString('en-US')}{' '}
            {hedgeCalculation.domUnitLabel} ≈{' '}
            {hedgeCalculation.physicalForeignUnitQty.toFixed(2)}{' '}
            {hedgeCalculation.foreignUnitLabel}
          </div>

          <div className={`grid grid-cols-1 ${isPreciousZeroVat ? '' : 'sm:grid-cols-2'} gap-2`}>
            <div className={`p-2.5 rounded-xl border ${theme.surface}`}>
              <div className="text-[10.5px] font-extrabold text-sky-500">
                ① 实物交割对冲 (1:1 物理重量)
              </div>
              <div className="text-base font-black tabular-nums mt-1 flex flex-wrap items-baseline gap-1.5">
                <span>{hedgeCalculation.exactPhysicalForeignLots.toFixed(2)} 手</span>
                <span className={`text-[11px] font-bold ${theme.textMuted}`}>
                  ({hedgeCalculation.physicalWholeNote})
                </span>
              </div>
              <div className={`text-[10px] font-bold tabular-nums mt-1 ${theme.textMuted}`}>
                外盘名义：${Math.round(hedgeCalculation.foreignNotionalPhysicalUsd).toLocaleString('en-US')}
              </div>
              {isPreciousZeroVat && (
                <div className="mt-1.5 px-2 py-1 rounded-lg bg-amber-500/12 border border-amber-500/25 text-[10.5px] font-bold text-amber-600 dark:text-amber-300">
                  交易所通道增值税 0%，建议搭配微型合约补齐敞口
                </div>
              )}
            </div>

            {!isPreciousZeroVat && (
              <div className={`p-2.5 rounded-xl border ${theme.surface}`}>
                <div className="text-[10.5px] font-extrabold text-emerald-500">
                  ② 含税价差博弈 (×{hedgeCalculation.vatFactor.toFixed(2)} VAT)
                </div>
                <div className="text-base font-black tabular-nums mt-1 flex flex-wrap items-baseline gap-1.5">
                  <span>{hedgeCalculation.exactSpreadForeignLots.toFixed(2)} 手</span>
                  <span className={`text-[11px] font-bold ${theme.textMuted}`}>
                    ({hedgeCalculation.spreadWholeNote})
                  </span>
                </div>
                <div className={`text-[10px] font-bold tabular-nums mt-1 ${theme.textMuted}`}>
                  外盘名义：${Math.round(hedgeCalculation.foreignNotionalSpreadUsd).toLocaleString('en-US')}
                </div>
              </div>
            )}
          </div>

          {/* 保证金、摩擦损耗与 10% 极端波动追加备用金 */}
          <div className={`p-2.5 rounded-xl border space-y-1.5 text-[11px] tabular-nums ${theme.surface}`}>
            <div className="flex items-center justify-between gap-2">
              <span className={theme.textMuted}>
                国内建仓保证金 ({domMarginRatePct.toFixed(1)}%)
              </span>
              <span className="font-extrabold">
                ¥{Math.round(hedgeCalculation.domInitialMarginRmb).toLocaleString('en-US')}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className={theme.textMuted}>
                {isPreciousZeroVat
                  ? '外盘初始保证金 (10% 名义)'
                  : '外盘初始保证金 (10% 名义 · 1:1 / 含税)'}
              </span>
              <span className="font-extrabold">
                {isPreciousZeroVat
                  ? `$${Math.round(hedgeCalculation.foreignInitialMarginPhysicalUsd).toLocaleString('en-US')}`
                  : `$${Math.round(hedgeCalculation.foreignInitialMarginPhysicalUsd).toLocaleString('en-US')} / $${Math.round(hedgeCalculation.foreignInitialMarginSpreadUsd).toLocaleString('en-US')}`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className={theme.textMuted}>
                交易摩擦损耗 (双边2‱手续费 + 20bps锁汇滑点)
              </span>
              <span className="font-extrabold text-amber-500">
                ¥{Math.round(hedgeCalculation.totalFrictionRmb).toLocaleString('en-US')}
              </span>
            </div>
            <div className={`pt-1.5 border-t flex items-center justify-between gap-2 ${theme.divider}`}>
              <span className="font-bold text-rose-500">
                {isPreciousZeroVat
                  ? '外盘反向波动 10% 追加备用金'
                  : '外盘反向波动 10% 追加备用金 (1:1 / 含税)'}
              </span>
              <span className="font-black text-rose-500 text-right">
                {isPreciousZeroVat
                  ? `$${Math.round(hedgeCalculation.adverse10ReservePhysicalUsd).toLocaleString('en-US')}`
                  : `$${Math.round(hedgeCalculation.adverse10ReservePhysicalUsd).toLocaleString('en-US')} / $${Math.round(hedgeCalculation.adverse10ReserveSpreadUsd).toLocaleString('en-US')}`}
                <span className={`block text-[9.5px] font-semibold ${theme.textMuted}`}>
                  (约 ¥{Math.round(hedgeCalculation.adverse10ReserveSpreadRmb).toLocaleString('en-US')})
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* 3. 3×3 敏感度分析矩阵 */}
        <div className={`p-3 rounded-2xl border space-y-2 ${theme.surfaceSubtle}`}>
          <div className="flex items-center gap-1.5 text-xs font-extrabold">
            <span className="text-amber-500">{SVG_ICONS.grid}</span>
            <span>3×3 敏感度分析矩阵（预期期货盘面净溢价率）</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-center border-collapse tabular-nums text-[11px]">
              <thead>
                <tr className={`border-b ${theme.divider}`}>
                  <th className={`py-1.5 px-1 text-left text-[10px] ${theme.textMuted}`}>
                    汇率 \ 外盘
                  </th>
                  <th className={`py-1.5 px-1 font-bold ${theme.textMuted}`}>
                    -2% (${(selectedMetrics.globalAlignedPrice * 0.98).toFixed(selectedMetrics.config.category === 'precious' ? 2 : 0)})
                  </th>
                  <th className={`py-1.5 px-1 font-bold ${theme.textMuted}`}>
                    0% (${selectedMetrics.globalAlignedPrice.toFixed(selectedMetrics.config.category === 'precious' ? 2 : 0)})
                  </th>
                  <th className={`py-1.5 px-1 font-bold ${theme.textMuted}`}>
                    +2% (${(selectedMetrics.globalAlignedPrice * 1.02).toFixed(selectedMetrics.config.category === 'precious' ? 2 : 0)})
                  </th>
                </tr>
              </thead>
              <tbody>
                {sensitivityMatrix.map((row) => (
                  <tr key={row.fxDelta} className={`border-b last:border-b-0 ${theme.divider}`}>
                    <td className="py-2 px-1 text-left font-bold">
                      {row.fxDelta === 0
                        ? '0%'
                        : `${row.fxDelta > 0 ? '+' : ''}${(row.fxDelta * 100).toFixed(0)}%`}
                      <span className={`block text-[9.5px] font-normal ${theme.textMuted}`}>
                        {row.fxValue.toFixed(4)}
                      </span>
                    </td>
                    {row.cells.map((cell) => {
                      const cellTone =
                        cell.signal === 'IMPORT_OPEN'
                          ? 'bg-emerald-500/15 text-emerald-500 font-extrabold'
                          : cell.signal === 'EXPORT_OPEN'
                          ? 'bg-rose-500/15 text-rose-500 font-extrabold'
                          : theme.textSoft;
                      return (
                        <td
                          key={cell.priceDelta}
                          className={`py-2 px-1 rounded-md ${cellTone}`}
                        >
                          {fmtSignedPct(cell.futPremiumPct)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <div
      className={`w-full flex-1 min-h-0 flex flex-col rounded-2xl border overflow-hidden transition-colors tabular-nums ${theme.root} ${
        d ? 'border-white/[0.08]' : 'border-black/[0.06]'
      }`}
    >
      {/* 1. 顶部吸顶雷达 (Sticky Global Radar) */}
      <div className={`shrink-0 z-20 border-b px-3 py-2 ${theme.stickyBar}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-amber-500 shrink-0">{SVG_ICONS.radar}</span>
            <span className="text-[12px] font-extrabold tracking-tight truncate">
              四维金属套利雷达
            </span>
            <span
              className={`text-[10.5px] font-bold shrink-0 ${
                radarMetrics.usDislocation
                  ? 'text-rose-500'
                  : state.globalAnchor === 'SECONDARY'
                  ? 'text-sky-500'
                  : 'text-emerald-500'
              }`}
            >
              ·{' '}
              {radarMetrics.usDislocation
                ? '伦敦/美盘异动'
                : state.globalAnchor === 'SECONDARY'
                ? '美盘次锚'
                : '伦敦主锚'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1 shrink-0">
            {/* 完税贸易 / 保税交割切换 */}
            <div className={`inline-flex p-0.5 rounded-lg border ${theme.surfaceSubtle}`}>
              {(
                [
                  { id: 'DUTY_PAID', label: '完税贸易' },
                  { id: 'BONDED', label: '保税交割' },
                ] as { id: TradeMode; label: string }[]
              ).map((tm) => (
                <button
                  key={tm.id}
                  type="button"
                  onClick={() =>
                    setState((prev) => ({ ...prev, tradeMode: tm.id }))
                  }
                  className={`px-2 py-1 rounded-md text-[10px] font-extrabold transition-all cursor-pointer whitespace-nowrap ${
                    state.tradeMode === tm.id
                      ? 'bg-amber-500 text-slate-950 shadow-xs'
                      : theme.textMuted
                  }`}
                >
                  {tm.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setState((prev) => ({
                  ...prev,
                  nightGapBuffer: !prev.nightGapBuffer,
                }))
              }
              title="休市跳空安全边际 (+0.3%)"
              className={`h-7 px-2 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer whitespace-nowrap ${
                state.nightGapBuffer
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : theme.controlNeutral
              }`}
            >
              {SVG_ICONS.shield}
              <span>夜盘跳空保护{state.nightGapBuffer ? ' · 开' : ''}</span>
            </button>

            <button
              type="button"
              onClick={handleResetBenchmark}
              disabled={isLiveSyncing}
              className={`h-7 px-2 rounded-lg border text-[10px] font-bold flex items-center gap-1 transition-all active:scale-95 cursor-pointer whitespace-nowrap ${
                resetToast
                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/40'
                  : theme.controlNeutral
              }`}
            >
              <span className={isLiveSyncing ? 'animate-spin inline-flex' : 'inline-flex'}>
                {SVG_ICONS.reset}
              </span>
              <span>{isLiveSyncing ? '同步中' : resetToast || '重置基准快照'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setState((prev) => ({ ...prev, darkMode: !prev.darkMode }))
              }
              aria-label={d ? '切换日间模式' : '切换夜盘交易室暗黑模式'}
              title={d ? '切换日间模式' : '切换夜盘交易室暗黑模式'}
              className={`w-7 h-7 rounded-lg border flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0 ${theme.controlNeutral}`}
            >
              {d ? SVG_ICONS.sun : SVG_ICONS.moon}
            </button>
          </div>
        </div>

        {/* 紧凑四格宏微观指标带 */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mt-1.5">
          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              USD/CNH 即期
            </div>
            <div className="text-[12px] font-extrabold tabular-nums">
              {state.spotFx.toFixed(4)}
            </div>
          </div>

          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              统一远期汇率 ACT/360 ({radarMetrics.clampedDte}D)
            </div>
            <div className="text-[12px] font-extrabold tabular-nums text-amber-500">
              {radarMetrics.sharedForwardFx.toFixed(4)}
            </div>
          </div>

          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              COMEX-LME 铜基差
            </div>
            <div
              className={`text-[12px] font-extrabold tabular-nums ${
                radarMetrics.cuDislocation
                  ? 'text-rose-500'
                  : radarMetrics.cuBasis >= 0
                  ? 'text-emerald-500'
                  : 'text-sky-500'
              }`}
            >
              {radarMetrics.cuBasis >= 0 ? '+' : ''}
              {radarMetrics.cuBasis.toFixed(0)} $/t
            </div>
          </div>

          <div className={`px-2 py-1 rounded-lg border ${theme.surfaceSubtle}`}>
            <div className={`text-[9.5px] font-semibold ${theme.textMuted}`}>
              金银比 / 铜金比
            </div>
            <div className="text-[11.5px] font-extrabold tabular-nums flex items-center justify-between gap-1">
              <span>{radarMetrics.auAgRatio.toFixed(1)}x</span>
              <span className={theme.textMuted}>/</span>
              <span>{radarMetrics.cuAuRatio.toFixed(2)}</span>
            </div>
          </div>
        </div>

        {radarMetrics.usDislocation && (
          <div className="mt-1.5 px-2.5 py-1 rounded-xl bg-rose-500/12 border border-rose-500/35 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-rose-500 min-w-0">
              <span className="shrink-0">{SVG_ICONS.alert}</span>
              <span className="truncate">
                跨洋警报：
                {radarMetrics.cuDislocation
                  ? `COMEX-LME铜 ${radarMetrics.cuBasis >= 0 ? '+' : ''}${radarMetrics.cuBasis.toFixed(0)}$/t`
                  : ''}
                {radarMetrics.cuDislocation && radarMetrics.auDislocation ? ' · ' : ''}
                {radarMetrics.auDislocation
                  ? `COMEX-伦敦金 ${radarMetrics.auEfp >= 0 ? '+' : ''}${radarMetrics.auEfp.toFixed(2)}$/oz`
                  : ''}
              </span>
            </div>
            {state.globalAnchor !== 'SECONDARY' && (
              <button
                type="button"
                onClick={() =>
                  setState((prev) => ({ ...prev, globalAnchor: 'SECONDARY' }))
                }
                className="px-2 py-0.5 rounded-md bg-rose-500 text-white text-[10px] font-extrabold shrink-0 cursor-pointer active:scale-95 transition-transform"
              >
                切次锚
              </button>
            )}
          </div>
        )}
      </div>

      {/* 主体：>=768px 为左侧58%(params+bullet+2列卡片) + 右侧42%(常驻详情)；<768px 单列滚动+z-50底部抽屉 */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        <div className="flex-1 md:flex-none md:w-[58%] min-h-0 overflow-y-auto overscroll-contain flex flex-col pb-[calc(env(safe-area-inset-bottom)+72px)] md:pb-3 md:border-r md:border-black/[0.06] dark:md:border-white/[0.08]">
          {/* 2. 可折叠宏观与资金参数抽屉 */}
          <div className={`border-b shrink-0 ${theme.divider}`}>
            <button
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer hover:opacity-90"
            >
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold min-w-0 flex-1">
                <span className="text-amber-500 shrink-0">{SVG_ICONS.sliders}</span>
                {drawerOpen ? (
                  <span className="truncate">宏观与资金参数</span>
                ) : (
                  <span className="truncate tabular-nums">
                    宏观参数 · DTE {state.dteDays}D · 美{(state.usdRate * 100).toFixed(1)}%/中
                    {(state.cnyRate * 100).toFixed(1)}% · 资金{state.carryDays}D
                  </span>
                )}
              </div>
              <span className={`${theme.textMuted} shrink-0`}>
                {drawerOpen ? SVG_ICONS.chevronUp : SVG_ICONS.chevronDown}
              </span>
            </button>

            {drawerOpen && (
              <div className={`px-3 pb-3 pt-1.5 space-y-2.5 border-t ${theme.divider}`}>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      即期汇率 Spot_FX
                    </label>
                    <DecimalNumberInput
                      ariaLabel="即期汇率"
                      value={state.spotFx}
                      decimals={4}
                      minVal={1}
                      maxVal={20}
                      onChange={(val) =>
                        setState((prev) => ({ ...prev, spotFx: val }))
                      }
                      className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      IRP 远期基差 (Pips)
                    </label>
                    <div
                      className={`w-full px-2 py-1.5 rounded-lg border text-xs font-extrabold tabular-nums ${theme.surfaceSubtle} ${
                        radarMetrics.sharedForwardFx - state.spotFx >= 0 ? 'text-amber-500' : 'text-emerald-500'
                      }`}
                    >
                      {(() => {
                        const pips = Math.round((radarMetrics.sharedForwardFx - state.spotFx) * 10000);
                        return `${pips >= 0 ? '+' : ''}${pips} bps`;
                      })()}
                    </div>
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      距交割日 DTE (1~180)
                    </label>
                    <DecimalNumberInput
                      ariaLabel="合约剩余交割天数"
                      value={state.dteDays}
                      decimals={0}
                      minVal={1}
                      maxVal={180}
                      onChange={(val) =>
                        setState((prev) => ({
                          ...prev,
                          dteDays: Math.min(180, Math.max(1, Math.round(val))),
                        }))
                      }
                      className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      美元利率 (%)
                    </label>
                    <DecimalNumberInput
                      ariaLabel="美元资金利率"
                      value={state.usdRate * 100}
                      decimals={2}
                      minVal={0}
                      maxVal={30}
                      onChange={(pct) =>
                        setState((prev) => ({ ...prev, usdRate: pct / 100 }))
                      }
                      className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      人民币利率 (%)
                    </label>
                    <DecimalNumberInput
                      ariaLabel="人民币资金利率"
                      value={state.cnyRate * 100}
                      decimals={2}
                      minVal={0}
                      maxVal={30}
                      onChange={(pct) =>
                        setState((prev) => ({ ...prev, cnyRate: pct / 100 }))
                      }
                      className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>
                  <div>
                    <label className={`block text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      资金占用天数 (Carry)
                    </label>
                    <DecimalNumberInput
                      ariaLabel="贸易资金占用天数"
                      value={state.carryDays}
                      decimals={0}
                      minVal={0}
                      maxVal={365}
                      onChange={(val) =>
                        setState((prev) => ({
                          ...prev,
                          carryDays: Math.min(365, Math.max(0, Math.round(val))),
                        }))
                      }
                      className={`w-full px-2 py-1.5 rounded-lg border text-base sm:text-xs font-extrabold tabular-nums focus:outline-none ${theme.input}`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <div className={`text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      进口关税税制
                    </div>
                    <div className={`grid grid-cols-2 p-0.5 rounded-lg border ${theme.surfaceSubtle}`}>
                      {(['FTA', 'MFN'] as TaxRegime[]).map((regime) => (
                        <button
                          key={regime}
                          type="button"
                          onClick={() =>
                            setState((prev) => ({ ...prev, taxRegime: regime }))
                          }
                          className={`py-1.5 rounded-md text-[11px] font-bold cursor-pointer transition-all whitespace-nowrap ${
                            state.taxRegime === regime
                              ? 'bg-amber-500 text-slate-950'
                              : theme.textMuted
                          }`}
                        >
                          {regime === 'FTA' ? 'FTA 零关税' : 'MFN 最惠国'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className={`text-[10px] font-bold mb-1 ${theme.textMuted}`}>
                      国际定价主锚 / 次锚
                    </div>
                    <div className={`grid grid-cols-2 p-0.5 rounded-lg border ${theme.surfaceSubtle}`}>
                      {(
                        [
                          { id: 'PRIMARY', label: '伦敦主锚 (调期)' },
                          { id: 'SECONDARY', label: '美盘次锚 (COMEX/NYM)' },
                        ] as { id: GlobalAnchorMode; label: string }[]
                      ).map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() =>
                            setState((prev) => ({ ...prev, globalAnchor: a.id }))
                          }
                          className={`py-1.5 rounded-md text-[10.5px] font-bold truncate px-1.5 cursor-pointer transition-all whitespace-nowrap ${
                            state.globalAnchor === a.id
                              ? 'bg-sky-500 text-white'
                              : theme.textMuted
                          }`}
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. 中部双指标全景子弹图 (实心点 + 垂直短刻度线) */}
          <div className={`px-3 py-3 border-b shrink-0 ${theme.divider}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 text-[12px] font-extrabold">
                <span className="text-amber-500">{SVG_ICONS.chart}</span>
                <span>双轨全景子弹图（按期货盘面溢价降序）</span>
              </div>
              <div className={`flex flex-wrap items-center gap-2.5 text-[10px] font-semibold ${theme.textMuted}`}>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-500" />
                  实心点: 期货溢价
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-[2.5px] h-3 rounded-full bg-sky-500" />
                  短竖线: 现货溢价
                </span>
                <span className="flex items-center gap-1">
                  <span className={`inline-block w-2.5 h-2 rounded-xs border ${theme.deadbandFill}`} />
                  税费死区
                </span>
              </div>
            </div>

            <div className="relative h-4 text-[9px] tabular-nums font-bold mb-1 flex items-center">
              <div className="w-11 shrink-0 mr-2" />
              <div className="relative flex-1 h-4">
                <span
                  className={`absolute left-0 text-slate-400 ${
                    bulletScale.toPctPos(0) < 34 ? 'hidden sm:inline' : ''
                  }`}
                >
                  {bulletScale.minBound}%
                </span>
                <span
                  className="absolute top-0 translate-x-[-100%] pr-1.5 text-amber-500 whitespace-nowrap"
                  style={{
                    left: `${bulletScale.toPctPos(0)}%`,
                  }}
                >
                  0% 进口平价线
                </span>
                <span className="absolute right-0 text-slate-400">+{bulletScale.maxBound}%</span>
              </div>
              <div className="w-16 shrink-0 ml-2" />
            </div>

            <div className="space-y-1.5">
              {sortedForBullet.map((m) => {
                const zeroPos = bulletScale.toPctPos(0);
                const deadPos = bulletScale.toPctPos(m.deadbandLowerPct);
                const futPos = bulletScale.toPctPos(m.futPremiumPct);
                const spotPos = bulletScale.toPctPos(m.spotPremiumPct);

                const deadLeft = Math.min(deadPos, zeroPos);
                const deadWidth = Math.max(1.5, Math.abs(zeroPos - deadPos));
                const bridgeLeft = Math.min(futPos, spotPos);
                const bridgeWidth = Math.abs(futPos - spotPos);

                const futDotColor =
                  m.signal === 'IMPORT_OPEN'
                    ? 'bg-emerald-500 border-emerald-400'
                    : m.signal === 'EXPORT_OPEN'
                    ? 'bg-rose-500 border-rose-400'
                    : 'bg-amber-500 border-amber-400';

                const spotTickColor =
                  m.spotPremiumPct > 0
                    ? 'bg-emerald-500'
                    : m.spotPremiumPct < m.deadbandLowerPct
                    ? 'bg-rose-500'
                    : d
                    ? 'bg-sky-400'
                    : 'bg-sky-600';

                const pctTextColor =
                  m.signal === 'IMPORT_OPEN'
                    ? 'text-emerald-500'
                    : m.signal === 'EXPORT_OPEN'
                    ? 'text-rose-500'
                    : theme.textSoft;

                return (
                  <button
                    key={m.config.code}
                    type="button"
                    onClick={() => setSelectedCode(m.config.code)}
                    className={`w-full flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-amber-500/8 transition-colors cursor-pointer text-left ${
                      activeDetailCode === m.config.code && isDesktopMd ? 'bg-amber-500/10' : ''
                    }`}
                  >
                    <div className="w-11 shrink-0 text-[11px] font-extrabold tabular-nums">
                      {m.config.code}
                      <span className={`block text-[9px] font-medium truncate ${theme.textMuted}`}>
                        {m.config.name}
                      </span>
                    </div>

                    {/* Dual-Marker Track */}
                    <div
                      className={`relative flex-1 h-5 rounded-md overflow-hidden ${
                        d ? 'bg-[#2C2C2E]' : 'bg-[#E5E5EA]'
                      }`}
                    >
                      {/* 专属灰底死区 */}
                      <div
                        className={`absolute top-0.5 bottom-0.5 rounded-xs border ${theme.deadbandFill}`}
                        style={{ left: `${deadLeft}%`, width: `${deadWidth}%` }}
                      />
                      {/* 0% 全成本进口平价线 */}
                      <div
                        className={`absolute top-0 bottom-0 w-0.5 ${theme.zeroLine}`}
                        style={{ left: `${zeroPos}%` }}
                      />
                      {/* 期现张力连接线 */}
                      {bridgeWidth > 0.2 && (
                        <div
                          className={`absolute top-1/2 -translate-y-1/2 h-[2px] ${theme.bridgeLine}`}
                          style={{ left: `${bridgeLeft}%`, width: `${bridgeWidth}%` }}
                        />
                      )}
                      {/* 垂直短刻度线：现货实际溢价率 */}
                      <div
                        title={`现货溢价 ${fmtSignedPct(m.spotPremiumPct)}`}
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[2.5px] h-3.5 rounded-full ${spotTickColor}`}
                        style={{ left: `${spotPos}%` }}
                      />
                      {/* 实心圆点：期货盘面溢价率 */}
                      <div
                        title={`期货溢价 ${fmtSignedPct(m.futPremiumPct)}`}
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full border ${futDotColor}`}
                        style={{ left: `${futPos}%` }}
                      />
                    </div>

                    <div className="w-16 text-right shrink-0 tabular-nums">
                      <div className={`text-[11px] font-extrabold leading-tight ${pctTextColor}`}>
                        {fmtSignedPct(m.futPremiumPct)}
                      </div>
                      <div className={`text-[9px] leading-tight ${theme.textMuted}`}>
                        现 {fmtSignedPct(m.spotPremiumPct)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. 10 大金属四维精算卡片流 */}
          <div className="p-3 space-y-2.5">
            <div className="space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-extrabold tracking-tight truncate min-w-0">
                  10大金属四维精算矩阵
                </span>
                <span
                  className={`text-[10px] font-semibold shrink-0 whitespace-nowrap px-2 py-0.5 rounded-md border ${theme.surfaceSubtle} ${theme.textMuted}`}
                >
                  {state.nightGapBuffer
                    ? '含 0.3% 跳空缓冲'
                    : state.tradeMode === 'BONDED'
                    ? '实时保税零税口径'
                    : '实时含息税口径'}
                </span>
              </div>
              <p className={`text-[10.5px] ${theme.textMuted}`}>
                {isDesktopMd
                  ? '点击左侧卡片可在右侧实时调期与风控对冲'
                  : '点击卡片可编辑调期与风控对冲'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {computedList.map((m) => {
                const signalLabel =
                  m.signal === 'IMPORT_OPEN'
                    ? '进口窗口打开'
                    : m.signal === 'EXPORT_OPEN'
                    ? '反套 / 出口窗口'
                    : '税费死区';

                const signalClass =
                  m.signal === 'IMPORT_OPEN'
                    ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                    : m.signal === 'EXPORT_OPEN'
                    ? 'bg-rose-500/15 text-rose-500 border-rose-500/35'
                    : theme.controlNeutral;

                const isBack = m.domBasis > 0;
                const isContango = m.domBasis < 0;
                const tel = liveTelemetry[m.config.code];
                const domPct = tel?.domPct;
                const foreignPct = tel?.foreignPct;
                const rangeLow = tel?.domLow ?? Math.min(m.config.domFutPrice, m.config.domSpotPrice);
                const rangeHigh = tel?.domHigh ?? Math.max(m.config.domFutPrice, m.config.domSpotPrice);
                const rangePct =
                  rangeHigh > rangeLow
                    ? Math.min(
                        100,
                        Math.max(0, ((m.config.domFutPrice - rangeLow) / (rangeHigh - rangeLow)) * 100)
                      )
                    : 50;
                const isSelected = isDesktopMd && activeDetailCode === m.config.code;

                return (
                  <button
                    key={m.config.code}
                    type="button"
                    onClick={(e) => {
                      lastTriggerTargetRef.current = e.currentTarget;
                      setSelectedCode(m.config.code);
                    }}
                    className={`ios-list-cv w-full text-left rounded-2xl border p-3 pb-2.5 transition-all cursor-pointer active:scale-[0.98] relative overflow-hidden ${
                      theme.card
                    } ${isSelected ? 'ring-2 ring-amber-500/60 border-amber-500/70' : ''}`}
                  >
                    {/* 头部：名称 + 静态锚/税制说明 + 套利状态 + 2σ极值 */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[14px] font-black tracking-tight">
                            {m.config.name}
                          </span>
                          <span className="text-[11px] font-extrabold text-amber-500 tabular-nums">
                            {m.config.code}
                          </span>
                          <span className={`text-[10.5px] font-semibold ${theme.textMuted}`}>
                            · {m.activeAnchorKind === 'SECONDARY' ? '美盘次锚' : '伦敦主锚'}
                          </span>
                        </div>
                        <div className={`text-[10px] mt-0.5 truncate ${theme.textMuted}`}>
                          {state.tradeMode === 'BONDED'
                            ? '保税交割 · 关税0% · 增值税0%'
                            : m.config.taxNote}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <div className="flex items-center gap-1 flex-wrap justify-end">
                          {m.isTwoSigma && (
                            <span
                              title={`跨市溢价 Z-Score: ${m.premiumZScore >= 0 ? '+' : ''}${m.premiumZScore.toFixed(2)}σ`}
                              className="px-1.5 py-0.5 rounded-md bg-amber-500/18 text-amber-600 dark:text-amber-300 border border-amber-500/40 text-[9.5px] font-extrabold tabular-nums"
                            >
                              2σ极值
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-extrabold tabular-nums ${signalClass}`}
                          >
                            {signalLabel} {fmtSignedPct(m.futPremiumPct)}
                          </span>
                        </div>
                        {m.isSqueezeAlert && (
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-500 border border-rose-500/35 text-[9.5px] font-extrabold">
                            LME近月挤仓警示 (+{m.config.lmeCash3M})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 第一行主视觉：国内主力期货价(含日内涨跌幅) vs 国际交割日对齐锚价(含日内涨跌幅) */}
                    <div className="grid grid-cols-2 gap-2 mt-2.5">
                      <div className={`p-2 rounded-lg border ${theme.surfaceSubtle}`}>
                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-[10px] truncate ${theme.textMuted}`}>
                            {m.config.domFutName}
                          </span>
                          <span
                            className={`text-[10px] font-bold tabular-nums shrink-0 ${
                              domPct === undefined
                                ? theme.textMuted
                                : domPct >= 0
                                ? 'text-rose-500'
                                : 'text-emerald-500'
                            }`}
                          >
                            {domPct !== undefined ? fmtSignedPct(domPct) : '--'}
                          </span>
                        </div>
                        <div className="text-[14.5px] font-black tabular-nums mt-0.5">
                          ¥{fmtPrice(m.config.domFutPrice, m.priceDecimals)}
                          <span className={`text-[10px] font-semibold ms-1 ${theme.textMuted}`}>
                            {m.config.domUnit}
                          </span>
                        </div>
                      </div>

                      <div className={`p-2 rounded-lg border ${theme.surfaceSubtle}`}>
                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-[10px] truncate ${theme.textMuted}`}>
                            {m.activeAnchorName}
                            {m.isPromptAligned ? ' (对齐)' : ''}
                          </span>
                          <span
                            className={`text-[10px] font-bold tabular-nums shrink-0 ${
                              foreignPct === undefined
                                ? theme.textMuted
                                : foreignPct >= 0
                                ? 'text-rose-500'
                                : 'text-emerald-500'
                            }`}
                          >
                            {foreignPct !== undefined ? fmtSignedPct(foreignPct) : '--'}
                          </span>
                        </div>
                        <div className="text-[14.5px] font-black tabular-nums mt-0.5">
                          ${fmtPrice(m.globalAlignedPrice, 2)}
                          <span className={`text-[10px] font-semibold ms-1 ${theme.textMuted}`}>
                            {m.activeGlobalUnit}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 第二行：国内现货价 + 期现基差(↑现货牵引/↓期货主导) & LME Cash-3M / 次锚差 */}
                    <div className="grid grid-cols-2 gap-2 mt-1.5">
                      <div className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${theme.surface}`}>
                        <div className="min-w-0">
                          <div className={`text-[9.5px] truncate ${theme.textMuted}`}>
                            现货 {m.config.domSpotName}
                          </div>
                          <div className="text-[11.5px] font-extrabold tabular-nums">
                            ¥{fmtPrice(m.config.domSpotPrice, m.priceDecimals)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-[9px] flex items-center justify-end gap-1 ${theme.textMuted}`}>
                            <span>基差</span>
                            <span
                              className={`font-bold ${
                                isBack
                                  ? 'text-emerald-500'
                                  : isContango
                                  ? 'text-amber-500'
                                  : theme.textMuted
                              }`}
                            >
                              {isBack ? '↑现货牵引' : isContango ? '↓期货主导' : '平水'}
                            </span>
                          </div>
                          <div
                            className={`text-[11px] font-extrabold tabular-nums ${
                              isBack
                                ? 'text-emerald-500'
                                : isContango
                                ? theme.textSoft
                                : theme.textMuted
                            }`}
                          >
                            {fmtSignedPrice(m.domBasis, m.priceDecimals)}
                          </div>
                        </div>
                      </div>

                      <div className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1 ${theme.surface}`}>
                        {m.config.category === 'industrial' ? (
                          <>
                            <div className="min-w-0">
                              <div className={`text-[9.5px] truncate ${theme.textMuted}`}>
                                {m.config.code === 'LC' || m.config.code === 'SI'
                                  ? '现货溢价率'
                                  : 'LME Cash-3M'}
                              </div>
                              <div
                                className={`text-[11.5px] font-extrabold tabular-nums ${
                                  m.config.code === 'LC' || m.config.code === 'SI'
                                    ? theme.textSoft
                                    : m.config.lmeCash3M > 30
                                    ? 'text-rose-500'
                                    : m.config.lmeCash3M > 0
                                    ? 'text-emerald-500'
                                    : theme.textMuted
                                }`}
                              >
                                {m.config.code === 'LC' || m.config.code === 'SI'
                                  ? fmtSignedPct(m.spotPremiumPct)
                                  : `${m.config.lmeCash3M >= 0 ? '+' : ''}${m.config.lmeCash3M.toFixed(0)} $/t`}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className={`text-[9px] ${theme.textMuted}`}>
                                品牌置换
                              </div>
                              <div className="text-[11px] font-bold tabular-nums">
                                +${m.config.brandSwapUsd}/t
                              </div>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="min-w-0">
                              <div className={`text-[9.5px] truncate ${theme.textMuted}`}>
                                现货溢价率
                              </div>
                              <div className="text-[11.5px] font-extrabold tabular-nums">
                                {fmtSignedPct(m.spotPremiumPct)}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className={`text-[9px] ${theme.textMuted}`}>
                                {m.config.subName || '次锚'}
                              </div>
                              <div className="text-[11px] font-bold tabular-nums">
                                ${fmtPrice(m.config.subPrice ?? m.config.mainPrice, 2)}
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* 底部通栏：全成本含税进口平价 + 纯净隐含汇率(Bps偏离) */}
                    <div
                      className={`mt-2 px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                        d
                          ? 'bg-amber-500/8 border-amber-500/25'
                          : 'bg-amber-50/90 border-amber-200/80'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className={`text-[9.5px] font-bold ${theme.textMuted}`}>
                          全成本{state.tradeMode === 'BONDED' ? '保税' : '含税'}进口平价 (息¥{m.carryCost.toFixed(m.priceDecimals)})
                        </div>
                        <div className="text-[13px] font-black tabular-nums text-amber-500">
                          ¥{fmtPrice(m.importParity, m.priceDecimals)}{' '}
                          <span className={`text-[10px] font-semibold ${theme.textMuted}`}>
                            / 出口 ¥{fmtPrice(m.exportParity, m.priceDecimals)}
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className={`text-[9.5px] font-bold ${theme.textMuted}`}>
                          纯净隐含汇率 ({m.contractFx.toFixed(4)})
                        </div>
                        <div className="text-[12px] font-black tabular-nums">
                          {m.pureImpliedFx.toFixed(4)}{' '}
                          <span
                            className={`text-[10.5px] ${
                              m.fxDevBps >= 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            ({fmtSignedBps(m.fxDevBps)})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 底部 2px 日内高低分位进度条 */}
                    <div
                      title={`日内高低分位 ${rangePct.toFixed(0)}%`}
                      className={`mt-2 h-[2px] w-full rounded-full overflow-hidden ${
                        d ? 'bg-white/10' : 'bg-black/8'
                      }`}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          domPct !== undefined && domPct < 0
                            ? 'bg-emerald-500'
                            : 'bg-amber-500'
                        }`}
                        style={{ width: `${rangePct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* >=768px 右侧 42% 常驻详情面板 */}
        {isDesktopMd && selectedMetrics && (
          <div className="w-[42%] min-w-0 min-h-0 flex flex-col overflow-hidden bg-transparent">
            <div className={`px-3.5 py-2.5 border-b flex items-center justify-between gap-2 shrink-0 ${theme.divider}`}>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-amber-500 shrink-0">{SVG_ICONS.anchor}</span>
                  <h3 className="text-sm font-black truncate">
                    {selectedMetrics.config.name} ({selectedMetrics.config.code}) 四维精算详情
                  </h3>
                </div>
                <p className={`text-[10.5px] truncate tabular-nums ${theme.textMuted}`}>
                  远期汇率 {selectedMetrics.contractFx.toFixed(4)} · 死区{' '}
                  {selectedMetrics.deadbandLowerPct.toFixed(2)}% ~ 0.00% · 期现差{' '}
                  {fmtSignedPrice(selectedMetrics.domBasis, selectedMetrics.priceDecimals)}
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${theme.surfaceSubtle} ${theme.textMuted}`}
              >
                {state.tradeMode === 'BONDED' ? '保税 0%' : '完税口径'}
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5">
              {detailPanelBody}
            </div>
          </div>
        )}
      </div>

      {/* 5. <768px 底部弹出精算与风控抽屉 (z-50 遮盖悬浮按钮) */}
      {showMobileSheet &&
        selectedMetrics &&
        (() => {
          const drawerNode = (
            <div
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs tabular-nums"
              onClick={closeDrawer}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`${selectedMetrics.config.name} (${selectedMetrics.config.code}) 四维精算抽屉`}
                onClick={(e) => e.stopPropagation()}
                className={`w-full max-h-[90dvh] rounded-t-3xl border shadow-2xl flex flex-col overflow-hidden pb-[max(0.75rem,env(safe-area-inset-bottom))] ${theme.sheetBg}`}
              >
                <div className="w-10 h-1 rounded-full bg-slate-400/40 mx-auto mt-2.5 shrink-0" />
                <div className={`px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0 ${theme.divider}`}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-amber-500">{SVG_ICONS.anchor}</span>
                      <h3 className="text-base font-black truncate">
                        {selectedMetrics.config.name} ({selectedMetrics.config.code}) 四维精算抽屉
                      </h3>
                    </div>
                    <p className={`text-[11px] truncate tabular-nums ${theme.textMuted}`}>
                      远期汇率 {selectedMetrics.contractFx.toFixed(4)} · 死区{' '}
                      {selectedMetrics.deadbandLowerPct.toFixed(2)}% ~ 0.00% · 期现差{' '}
                      {fmtSignedPrice(selectedMetrics.domBasis, selectedMetrics.priceDecimals)}
                    </p>
                  </div>
                  <CircleCloseButton
                    dataBack
                    onClick={closeDrawer}
                    ariaLabel="关闭"
                  />
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 pb-6">
                  {detailPanelBody}
                </div>
              </div>
            </div>
          );
          return typeof document !== 'undefined'
            ? createPortal(drawerNode, document.body)
            : drawerNode;
        })()}
    </div>
  );
};

export default MetalArbitrageTerminal;
