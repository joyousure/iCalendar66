# iCalendar Architecture Specification

## 1. Pure Web Platform & Build Targets
- **Web App Identity**: `iCalendar` — Pure Web & Progressive Web App (PWA) served by Express + Vite (`server.ts`, port `3000`).
- **Build & Runtime**:
  - `npm run dev`: Starts Express API proxy + Vite middleware server on port `3000`.
  - `npm run build`: Runs `node scripts/verify-arch.mjs && tsc && vite build` with Workbox PWA offline precaching (`vite-plugin-pwa`).
- **Automated Gate**: `scripts/verify-arch.mjs` enforces pure-web hygiene (forbids native/Capacitor configs, dependencies, or Android/iOS bridges; ignores runtime-generated `bun.lock` via `.gitignore`), prevents duplicate data between `public/` and `src/data/`, validates JSON integrity, and checks lazy loading in `src/App.tsx`.

## 2. Module Boundaries & Consolidated `src/data/` Architecture
- **Core Calendar Shell (Eager Entry)**: `MonthView`, `Header`, `BottomDock`, `CrossTimezoneSidebar`, `NotificationToast`, `systemBack`, and `offlineDb` core stores load immediately for fast first paint.
- **Lazy Feature & Tool Chunks (`React.lazy` + `Suspense` + `ShimmerSkeleton`)**:
  - `WeekView`, `DayView`, `YearView`, `AgendaView`, `ExploreLearningView`, `ToolsView`, `SettingsView`, `WeatherModal`, `WorldClockModal`, `LawsModal`, `ExploreEnglishModal`, `RatesPanel`, `MetalArbitrageTerminal`, `EnergyMarketPanel`, `OpinionsHubPanel`, `PolymarketPulsePanel`, `TravelPanel`, `SpeedTestPanel`, `LifeGuidePanel`, and modal dialogs load dynamically on demand.
  - `vite.config.ts` splits `vendor-react`, `icons`, `finance-core`, `i18n-pack`, `laws-data`, `explore-english-data`, and `lunar-weather` cleanly via `manualChunks(id)`.
- **Deduplicated `src/data/` & Externalized `public/data/` (`src/utils/assetLoader.ts`)**:
  - Compact strongly-typed configs & consolidated macroeconomic baseline (`src/data/macroBaseline2016_2026.json` unified via `macroOfflineArchive.ts`, `worldCities.ts`, `lifeGuideData.ts`, `opinionsArchivePack.ts`, `lawsData.ts`, `ieltsData.ts`, etc.) stay in `src/data/` with redundant archives (`macroOfflineArchive2016.json`, `openIeltsData.ts`) removed.
  - Large static JSON corpora (`public/data/k12/**` and `public/data/life-guide/lifeGuideBook.json`, `lifeGuideDocs.json`) are externalized under `public/data/` alongside CI feed snapshots (`opinions.json`, `macro.json`).
  - `assetLoader.ts` fetches externalized assets strictly via base-relative `./data/...` URLs (APK & subpath safe) with in-flight Promise deduplication, bounded LRU memory caching, and `offlineDb.ts` IndexedDB persistence.
- **Express Backend Proxy & Offline Fallback**:
  - Server routes (`/api/macro/tri-source`, `/api/forex/desk-snapshot`, `/api/metal/live`, `/api/energy/live`, `/api/travel/12306`, `/api/travel/flights`, `/api/polymarket/*`, etc.) provide CORS-safe live market and schedule data with graceful fallback to `public/data/*` and IndexedDB caches.

### 【观澜】宏观与政治经济决策室（GuanLan Module）
- **`src/services/guanLanEngine.ts`**：独立宏观与政治经济推演引擎。严禁依赖旧内置静态宏观文件，独立对接美国财政部官方 API、世界银行官方 v2 API 及仓库跨市场汇率/国债/大宗/Polymarket 抓包管道，构建中国五维 20 项全貌矩阵与全球跨市标尺；基于动态系统时钟与四组核心剪刀差（供需、利润挤压、信用活化、中美实际利率差）及铜金比，通过 `offlineDb.ts`（IndexedDB）异步持久化，并路由最新世代 Gemini 模型输出方向明确的综合预判与证伪红线。
- **`src/components/GuanLanView.tsx`**：【观澜】横竖屏一整页（`100dvh`）决策室视图。通过 `ToolsView.tsx` 懒加载（`React.lazy` + `ModuleErrorBoundary`）按需挂载，仅单向依赖 `guanLanEngine.ts` 与 `systemBack.ts`，支持竖屏四胶囊单屏切换、横屏双栏对照及中国 20 项全貌矩阵分层弹窗拦截。
