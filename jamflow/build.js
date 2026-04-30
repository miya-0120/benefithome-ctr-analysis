// JamFlow — esbuild dual-entry build script
// main (Figma sandbox) + ui (Preact iframe) → dist/

const esbuild = require('esbuild');
const path = require('path');
const fs = require('fs');

const isWatch = process.argv.includes('--watch');
const nodeEnv = isWatch ? (process.env.NODE_ENV || 'development') : 'production';
const packageJson = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const pluginVersion = packageJson.version;
const commonDefine = {
  'process.env.NODE_ENV': JSON.stringify(nodeEnv),
  __PLUGIN_VERSION__: JSON.stringify(pluginVersion),
};
const paths = {
  distDir: path.join(__dirname, 'dist'),
  mainJs: path.join(__dirname, 'dist/main.js'),
  uiJs: path.join(__dirname, 'dist/ui.js'),
  uiHtml: path.join(__dirname, 'dist/ui.html'),
  uiHtmlTemplate: path.join(__dirname, 'src/ui/ui.html'),
};

// Ensure dist/ exists
if (!fs.existsSync(paths.distDir)) fs.mkdirSync(paths.distDir);

// ── 1. Main (Figma sandbox) ─────────────────────────────────────────
const mainConfig = {
  entryPoints: ['src/main/index.ts'],
  bundle: true,
  outfile: 'dist/main.js',
  platform: 'browser',
  // Figma Plugin Sandbox(QuickJS) 호환성 — ES2018+ optional catch binding 등 미지원
  target: ['es2017'],
  format: 'iife',
  globalName: '__jamflow_main__',
  // Figma sandbox globals
  define: commonDefine,
  logLevel: 'info',
};

// ── 2. UI (Preact iframe) ───────────────────────────────────────────
const uiConfig = {
  entryPoints: ['src/ui/index.tsx'],
  bundle: true,
  outfile: 'dist/ui.js',
  platform: 'browser',
  target: ['es2020'],
  format: 'iife',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  inject: [],
  define: commonDefine,
  logLevel: 'info',
};

function formatSize(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function assembleUiHtml() {
  const uiJs = fs.readFileSync(paths.uiJs, 'utf8');
  const uiHtmlTemplate = fs.readFileSync(paths.uiHtmlTemplate, 'utf8');
  const uiHtml = uiHtmlTemplate.replace('<!-- INJECT_SCRIPT -->', `<script>${uiJs}</script>`);
  fs.writeFileSync(paths.uiHtml, uiHtml);

  // ui.html is the plugin artifact; ui.js is only an intermediate bundle.
  if (fs.existsSync(paths.uiJs)) fs.unlinkSync(paths.uiJs);

  return fs.statSync(paths.uiHtml).size;
}

function printBundleSizes() {
  const mainSize = fs.statSync(paths.mainJs).size;
  const uiSize = fs.statSync(paths.uiHtml).size;
  console.log(`\n📦 Bundle sizes:`);
  console.log(`   main.js  : ${formatSize(mainSize)}`);
  console.log(`   ui.html  : ${formatSize(uiSize)}`);
}

async function build() {
  try {
    // Build main.js
    await esbuild.build(mainConfig);
    console.log('✅ dist/main.js built');

    // Build ui.js
    await esbuild.build(uiConfig);
    console.log('✅ dist/ui.js built');

    // Inline ui.js into ui.html
    assembleUiHtml();
    console.log('✅ dist/ui.html assembled');

    // Print sizes
    printBundleSizes();
    console.log('\n🎉 Build complete → dist/');

  } catch (err) {
    console.error('❌ Build failed:', err.message);
    process.exit(1);
  }
}

function createMainWatchPlugin() {
  let buildCount = 0;

  return {
    name: 'jamflow-main-watch',
    setup(build) {
      build.onEnd((result) => {
        buildCount += 1;
        const action = buildCount === 1 ? 'built' : 'rebuilt';

        if (result.errors.length > 0) {
          console.error(`❌ dist/main.js ${action} failed (${result.errors.length} error(s))`);
          return;
        }

        const size = fs.existsSync(paths.mainJs) ? ` (${formatSize(fs.statSync(paths.mainJs).size)})` : '';
        console.log(`✅ dist/main.js ${action}${size}`);
      });
    },
  };
}

function createUiWatchPlugin() {
  let buildCount = 0;

  return {
    name: 'jamflow-ui-watch',
    setup(build) {
      build.onEnd((result) => {
        buildCount += 1;
        const action = buildCount === 1 ? 'built' : 'rebuilt';

        if (result.errors.length > 0) {
          console.error(`❌ dist/ui.js ${action} failed (${result.errors.length} error(s))`);
          return;
        }

        try {
          const size = assembleUiHtml();
          console.log(`✅ dist/ui.html ${action} (${formatSize(size)})`);
        } catch (err) {
          console.error('❌ dist/ui.html assembly failed:', err.message);
        }
      });
    },
  };
}

async function watch() {
  let mainCtx;
  let uiCtx;
  let isWatchingUiTemplate = false;
  let uiTemplateTimer;
  let pendingUiTemplateRebuild = Promise.resolve();
  let disposed = false;

  function scheduleUiTemplateRebuild() {
    clearTimeout(uiTemplateTimer);
    uiTemplateTimer = setTimeout(() => {
      pendingUiTemplateRebuild = pendingUiTemplateRebuild
        .catch(() => {})
        .then(async () => {
          console.log('↻ src/ui/ui.html changed; rebuilding UI bundle');
          try {
            await uiCtx.rebuild();
          } catch (err) {
            console.error('❌ UI rebuild failed:', err.message);
          }
        });
    }, 75);
  }

  async function dispose(signal) {
    if (disposed) return;
    disposed = true;
    clearTimeout(uiTemplateTimer);
    if (isWatchingUiTemplate) fs.unwatchFile(paths.uiHtmlTemplate);

    console.log(`\n${signal} received; stopping watch`);
    await Promise.allSettled([
      mainCtx ? mainCtx.dispose() : undefined,
      uiCtx ? uiCtx.dispose() : undefined,
    ]);
    process.exit(0);
  }

  try {
    mainCtx = await esbuild.context({
      ...mainConfig,
      plugins: [createMainWatchPlugin()],
    });
    uiCtx = await esbuild.context({
      ...uiConfig,
      plugins: [createUiWatchPlugin()],
    });

    await Promise.all([mainCtx.watch(), uiCtx.watch()]);

    fs.watchFile(paths.uiHtmlTemplate, { interval: 250 }, (curr, prev) => {
      if (curr.mtimeMs === prev.mtimeMs) return;
      scheduleUiTemplateRebuild();
    });
    isWatchingUiTemplate = true;

    process.once('SIGINT', () => dispose('SIGINT'));
    process.once('SIGTERM', () => dispose('SIGTERM'));

    console.log(`👀 Watching main, UI, and src/ui/ui.html (NODE_ENV=${nodeEnv})`);
  } catch (err) {
    console.error('❌ Watch failed:', err.message);
    await Promise.allSettled([
      mainCtx ? mainCtx.dispose() : undefined,
      uiCtx ? uiCtx.dispose() : undefined,
    ]);
    process.exit(1);
  }
}

if (isWatch) {
  watch();
} else {
  build();
}
