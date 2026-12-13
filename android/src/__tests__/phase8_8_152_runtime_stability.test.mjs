import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ANDROID_SRC = path.resolve(__dirname, '..');
const ANDROID_ROOT = path.resolve(ANDROID_SRC, '..');
const require = createRequire(path.join(ANDROID_ROOT, 'package.json'));
const babel = require('@babel/core');

test('FIND-151-02: ApplicationSettingsScreen imports colors and spacing strictly from valid theme modules (zero undefined exports)', () => {
  const screenSrc = fs.readFileSync(
    path.join(ANDROID_SRC, 'screens/ApplicationSettingsScreen.jsx'),
    'utf8'
  );
  assert.ok(!/\{[^}]*\bspacing\b[^}]*\}\s*from\s*['"]\.\.\/theme\/colors['"]/.test(screenSrc));
  assert.ok(!/\{[^}]*\btypography\b[^}]*\}\s*from\s*['"]\.\.\/theme\/colors['"]/.test(screenSrc));
  assert.ok(screenSrc.includes("import { colors } from '../theme/colors';"));
  assert.ok(screenSrc.includes("import { spacing } from '../theme/spacing';"));

  // Full Android module named/default import graph check (ignoring external packages & assets)
  const files = [];
  function walk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory() && !p.includes('__tests__') && !p.includes('node_modules')) walk(p);
      else if (/\.(js|jsx)$/.test(p)) files.push(p);
    }
  }
  walk(ANDROID_SRC);
  files.push(path.join(ANDROID_ROOT, 'App.js'));

  const exportsMap = new Map();
  const namedExportRe = /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([\w$]+)/g;
  const exportListRe = /export\s*\{([^}]+)\}/g;
  const importRe = /import\s+(?:([\w*$]+)\s*,?\s*)?(?:\{([^}]+)\}\s*)?(?:from\s+)?['"]([^'"]+)['"]/g;

  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const names = new Set();
    const hasDefault = /export\s+default\b/.test(src);
    for (const m of src.matchAll(namedExportRe)) names.add(m[1]);
    for (const m of src.matchAll(exportListRe)) {
      for (const part of m[1].split(',')) {
        const cleaned = part.trim().split(/\s+as\s+/).pop().trim();
        if (cleaned) names.add(cleaned);
      }
    }
    exportsMap.set(path.resolve(f), { hasDefault, names, src });
  }

  function resolveRel(fromFile, spec) {
    if (!spec.startsWith('.')) return null;
    const base = path.resolve(path.dirname(fromFile), spec);
    for (const c of [base, `${base}.js`, `${base}.jsx`, `${base}.json`]) {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    return { missing: spec };
  }

  const issues = [];
  for (const [f, info] of exportsMap.entries()) {
    for (const m of info.src.matchAll(importRe)) {
      const defName = m[1];
      const namedBlock = m[2];
      const spec = m[3];
      const resolved = resolveRel(f, spec);
      if (!resolved) continue;
      if (resolved.missing) {
        issues.push({ file: f, spec, issue: 'missing_file' });
        continue;
      }
      if (resolved.endsWith('.json')) continue;
      const target = exportsMap.get(resolved);
      if (!target) continue;
      if (defName && defName !== '*' && !target.hasDefault) {
        issues.push({ file: f, spec, symbol: defName, issue: 'missing_default' });
      }
      if (namedBlock) {
        for (const item of namedBlock.split(',')) {
          const orig = item.trim().split(/\s+as\s+/)[0].trim();
          if (orig && !target.names.has(orig)) {
            issues.push({ file: f, spec, symbol: orig, issue: 'missing_named' });
          }
        }
      }
    }
  }
  assert.deepEqual(issues, [], `Unexpected missing Android imports/exports: ${JSON.stringify(issues)}`);
});

test('FIND-151-03 Android: RootErrorBoundary catches render failures cleanly, uses zero browser APIs, and wraps App.js', () => {
  const boundaryPath = path.join(ANDROID_SRC, 'components/RootErrorBoundary.jsx');
  const boundarySrc = fs.readFileSync(boundaryPath, 'utf8');

  // Strictly no browser-only APIs
  for (const forbidden of ['window.', 'document.', 'localStorage', 'sessionStorage']) {
    assert.ok(!boundarySrc.includes(forbidden), `Android boundary must not use ${forbidden}`);
  }

  const transformed = babel.transformSync(boundarySrc, {
    filename: boundaryPath,
    plugins: [
      [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'classic' }],
      [require.resolve('@babel/plugin-transform-modules-commonjs')],
    ],
  });

  const MockReact = {
    Component: class Component {
      constructor(props) { this.props = props; this.state = {}; }
    },
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  };
  const MockRN = {
    SafeAreaView: 'SafeAreaView',
    View: 'View',
    Text: 'Text',
    TouchableOpacity: 'TouchableOpacity',
    StyleSheet: { create: (s) => s },
  };

  const mod = { exports: {} };
  const wrapper = new Function('require', 'module', 'exports', transformed.code);
  wrapper(
    (id) => (id === 'react' ? MockReact : id === 'react-native' ? MockRN : {}),
    mod,
    mod.exports
  );
  const RootErrorBoundary = mod.exports.default;

  // Normal tree passes straight through
  const healthy = new RootErrorBoundary({ children: 'OK_TREE' });
  assert.equal(healthy.render().children[0], 'OK_TREE');

  // Descendant render error activates fallback without revealing stack/secret data
  const origErrLog = console.error;
  console.error = () => {};
  try {
    const boom = new Error('Render crash top_secret_token_999');
    const derived = RootErrorBoundary.getDerivedStateFromError(boom);
    assert.equal(derived.hasError, true);

    const broken = new RootErrorBoundary({ children: 'OK_TREE' });
    broken.componentDidCatch(boom);
    broken.state = { ...broken.state, ...derived };
    const fallbackEl = broken.render();
    const serialized = JSON.stringify(fallbackEl);
    assert.ok(serialized.includes('Something went wrong displaying this screen'));
    assert.ok(serialized.includes('Try Again'));
    assert.ok(!serialized.includes('top_secret_token_999'));

    broken.setState = (updater) => {
      const next = typeof updater === 'function' ? updater(broken.state) : updater;
      broken.state = { ...broken.state, ...next };
    };
    broken.handleRecover();
    assert.equal(broken.state.hasError, false);
    assert.equal(broken.state.retryKey, 1);
    assert.equal(broken.state.recoveryAttempts, 1);
  } finally {
    console.error = origErrLog;
  }

  const appJs = fs.readFileSync(path.join(ANDROID_ROOT, 'App.js'), 'utf8');
  assert.ok(appJs.includes("import RootErrorBoundary from './src/components/RootErrorBoundary';"));
  assert.ok(appJs.includes('<RootErrorBoundary>'));
});
