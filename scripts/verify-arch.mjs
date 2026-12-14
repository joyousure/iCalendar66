import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

function fail(msg) {
  errors.push(msg);
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (!exts || exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

// 1. Forbidden native/Capacitor & duplicate offline data paths (note: runtime-generated bun.lock is gitignored and never breaks builds)
const forbiddenPaths = [
  'app',
  'android',
  'ios',
  'gradle',
  'build.gradle.kts',
  'settings.gradle.kts',
  'gradle.properties',
  'capacitor.config.json',
  'capacitor.config.ts',
  '.github/workflows/build.yml',
  'services/opinions_flutter_client',
  'public/k12-data',
  'public/data/lifeGuideBook.json',
  'public/data/lifeGuideDocs.json',
  'src/data/cn-math-taxonomy',
  'src/data/k12/mappings/hujiao_math.json',
  'src/data/k12/mappings/hujiao_math.example.json',
];
for (const rel of forbiddenPaths) {
  if (fs.existsSync(path.join(ROOT, rel))) {
    fail(`Forbidden legacy/native/duplicate path exists: ${rel}`);
  }
}

// 2. Pure-web package.json checks (no Capacitor packages or native build scripts)
const pkgPath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
for (const [name] of [
  ...Object.entries(pkg.dependencies || {}),
  ...Object.entries(pkg.devDependencies || {}),
]) {
  if (name.startsWith('@capacitor/')) {
    fail(`Native Capacitor dependency forbidden in pure-web package.json: ${name}`);
  }
}
for (const scriptName of Object.keys(pkg.scripts || {})) {
  if (scriptName.startsWith('cap:') || scriptName === 'build:cap') {
    fail(`Native Capacitor script forbidden in pure-web package.json: ${scriptName}`);
  }
}
if (!String(pkg.scripts?.build || '').includes('verify-arch.mjs')) {
  fail('package.json "build" script must invoke node scripts/verify-arch.mjs');
}
if (!fs.existsSync(path.join(ROOT, 'src/utils/assetLoader.ts'))) {
  fail('Missing unified concurrency-safe loader: src/utils/assetLoader.ts');
}

// 3. Zero SimpleCalendar, Capacitor, or Android native bridge refs in src/ and root configs
const srcFiles = walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx', '.js', '.jsx']);
const legacyBrandPattern = /SimpleCalendar|simplecalendar/i;
const nativeBridgePattern =
  /@capacitor\/|CapacitorHttp|isNativeCapacitor|capacitorBackButton|AndroidExploreSpeech|__onNativeSpeech|__onNativeTts/;

for (const file of srcFiles) {
  const rel = path.relative(ROOT, file);
  const content = fs.readFileSync(file, 'utf8');
  if (legacyBrandPattern.test(content)) {
    fail(`Legacy SimpleCalendar reference found in: ${rel}`);
  }
  if (nativeBridgePattern.test(content)) {
    fail(`Native/Capacitor bridge reference found in pure-web source: ${rel}`);
  }
}

for (const cfgRel of ['package.json', 'index.html', 'tsconfig.json']) {
  const full = path.join(ROOT, cfgRel);
  if (fs.existsSync(full)) {
    const content = fs.readFileSync(full, 'utf8');
    if (legacyBrandPattern.test(content)) {
      fail(`Legacy SimpleCalendar reference found in: ${cfgRel}`);
    }
  }
}

// 4. Required Opinions modular structure & lazy App.tsx loading checks
const requiredOpinionsFiles = [
  'src/services/opinions/types.ts',
  'src/services/opinions/http.ts',
  'src/services/opinions/interceptor.ts',
  'src/services/opinions/parser.ts',
  'src/services/opinions/scraper.ts',
];
for (const rel of requiredOpinionsFiles) {
  if (!fs.existsSync(path.join(ROOT, rel))) {
    fail(`Missing Opinions service module: ${rel}`);
  }
}

const appTsx = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
const lazyExpected = [
  'WeekView',
  'DayView',
  'DateScheduleModal',
  'EventDetailModal',
  'SearchModal',
  'SettingsModal',
  'PrivacyBadgeModal',
  'VoiceModal',
];
for (const comp of lazyExpected) {
  const lazyRe = new RegExp(`const\\s+${comp}\\s*=\\s*lazy\\(`);
  if (!lazyRe.test(appTsx)) {
    fail(`Component ${comp} must be lazy-loaded via React.lazy() in src/App.tsx`);
  }
}

// 5. Validate consolidated static JSON packs under src/data & live snapshot JSONs under public/data
for (const reqJson of [
  'src/data/lifeGuideBook.json',
  'src/data/lifeGuideDocs.json',
  'src/data/k12/topics.json',
  'src/data/k12/mappings/hujiao-math.json',
]) {
  if (!fs.existsSync(path.join(ROOT, reqJson))) {
    fail(`Missing consolidated offline data file: ${reqJson}`);
  }
}

for (const jsonDir of ['src/data', 'public/data']) {
  const fullDir = path.join(ROOT, jsonDir);
  if (!fs.existsSync(fullDir)) continue;
  for (const file of walkFiles(fullDir, ['.json'])) {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      fail(`Invalid JSON in ${path.relative(ROOT, file)}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

if (errors.length > 0) {
  console.error('\n[verify-arch] Architecture gate FAILED with the following violations:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  console.error('');
  process.exit(1);
}

console.log('[verify-arch] All pure-web architecture, consolidated src/data, and lazy-load gates PASSED.');
