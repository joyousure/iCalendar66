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
- **Unified Offline Data (`src/data/`) & Lazy Asset Loader (`src/utils/assetLoader.ts`)**:
  - All bundled offline datasets (`src/data/k12/**`, `src/data/lifeGuideBook.json`, `src/data/lifeGuideDocs.json`, `src/data/macroBaseline2016_2026.json`, `src/data/macroOfflineArchive2016.json`, `src/data/*.ts`) live under a single `src/data/` root with zero duplicates in `public/`.
  - `assetLoader.ts` imports `src/data/k12/**/*.json` and `src/data/lifeGuide*.json` via Vite `?url` asset manifests (`import.meta.glob`), keeping JS chunks lean while loading JSON packs lazily with in-flight Promise deduplication, bounded memory caching, and IndexedDB persistence.
  - `public/data/` retains only live CI-updated feed snapshots (`opinions.json`, `macro.json`).
- **Express Backend Proxy & Offline Fallback**:
  - Server routes (`/api/macro/tri-source`, `/api/forex/desk-snapshot`, `/api/metal/live`, `/api/energy/live`, `/api/travel/12306`, `/api/travel/flights`, `/api/polymarket/*`, etc.) provide CORS-safe live market and schedule data with graceful fallback to `public/data/*` and IndexedDB caches.
