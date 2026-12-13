import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { transformWithOxc } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_SRC = path.resolve(__dirname, '..');
const FRONTEND_ROOT = path.resolve(FRONTEND_SRC, '..');
const require = createRequire(path.join(FRONTEND_ROOT, 'package.json'));
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// Set minimal Web globals before importing api.js
globalThis.window = globalThis.window || {
  location: { hostname: 'localhost', origin: 'http://localhost:5173', protocol: 'http:' },
  localStorage: {
    _data: new Map(),
    getItem(k) { return this._data.has(k) ? this._data.get(k) : null; },
    setItem(k, v) { this._data.set(k, String(v)); },
    removeItem(k) { this._data.delete(k); },
  },
  sessionStorage: {
    _data: new Map(),
    getItem(k) { return this._data.has(k) ? this._data.get(k) : null; },
    setItem(k, v) { this._data.set(k, String(v)); },
    removeItem(k) { this._data.delete(k); },
  },
};
globalThis.localStorage = globalThis.window.localStorage;
globalThis.sessionStorage = globalThis.window.sessionStorage;

const { streamChat } = await import('../services/api.js');
const {
  buildChatRecoveryMessage,
  shouldFallbackToNonStreamingChat,
  STREAM_FALLBACK_ERROR_MESSAGES,
} = await import('../utils/chatErrorRecovery.js');

function makeSseResponse(chunks) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
  );
}

test('FIND-151-01 (1): Valid SSE start -> token -> done resolves complete payload cleanly', async () => {
  const origFetch = globalThis.fetch;
  const starts = [];
  const tokens = [];
  const dones = [];
  globalThis.fetch = async () =>
    makeSseResponse([
      'data: {"type":"start"}\n\n',
      'data: {"type":"token","content":"Jai Mata "}\n\n',
      'data: {"type":"token","content":"Di!"}\n\n',
      'data: {"type":"done","response":{"session_id":"s-ok","reply":"Jai Mata Di!","response_language":"en"}}\n\n',
    ]);
  try {
    const res = await streamChat(
      { message: 'Hi', session_id: 's-ok' },
      {
        onStart: (e) => starts.push(e),
        onToken: (t) => tokens.push(t),
        onDone: (d) => dones.push(d),
      }
    );
    assert.equal(starts.length, 1);
    assert.equal(tokens.join(''), 'Jai Mata Di!');
    assert.equal(res.reply, 'Jai Mata Di!');
    assert.equal(dones.length, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('FIND-151-01 (2 & 8-10): SSE error preserves localized message across all 7 languages and skips duplicate fallback', async () => {
  const localizedCases = [
    ['en', 'An error occurred while streaming the response.'],
    ['hi', 'क्षमा करें, उत्तर स्ट्रीम करते समय अस्थायी समस्या आई। कृपया पुनः प्रयास करें।'],
    ['ur', 'معذرت، جواب موصول کرتے وقت عارضی خرابی پیش آگئی۔ براہ کرم دوبارہ کوشش کریں۔'],
    ['pa', 'ਮਾਫ਼ ਕਰਨਾ, ਜਵਾਬ ਪ੍ਰਾਪਤ ਕਰਦੇ ਸਮੇਂ ਅਸਥਾਈ ਸਮੱਸਿਆ ਆਈ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।'],
    ['as', 'ক্ষমা কৰিব, উত্তৰ প্ৰাপ্ত কৰোঁতে অস্থায়ী সমস্যা হৈছে। অনুগ্ৰহ কৰি পুনৰ চেষ্টা কৰক।'],
    ['ta', 'மன்னிக்கவும், பதிலைப் பெறும்போது தற்காலிகப் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.'],
    ['te', 'క్షమించండి, సమాధానాన్ని పొందుతున్నప్పుడు తాత్కాలిక అంతరాయం ఏర్పడింది. దయచేసి మళ్లీ ప్రయత్నించండి.'],
  ];

  const origFetch = globalThis.fetch;
  try {
    for (const [lang, msg] of localizedCases) {
      let onErrorCount = 0;
      let capturedErr = null;
      globalThis.fetch = async () =>
        makeSseResponse([
          `data: ${JSON.stringify({
            type: 'error',
            error: msg,
            error_category: 'CHAT_STREAM_ERROR',
            status: 'ERROR',
            response_language: lang,
            correlation_id: `cid-${lang}`,
          })}\n\n`,
        ]);

      await assert.rejects(
        () =>
          streamChat(
            { message: 'Weather?', session_id: `s-${lang}`, conversation_language: lang },
            {
              onError: (err) => {
                onErrorCount += 1;
                capturedErr = err;
              },
            }
          ),
        (err) => {
          assert.equal(err.isBackendStreamError, true);
          assert.equal(err.hasLocalizedMessage, true);
          assert.equal(err.responseLanguage, lang);
          assert.equal(err.errorCategory, 'CHAT_STREAM_ERROR');
          assert.equal(err.message, msg);
          return true;
        }
      );

      assert.equal(onErrorCount, 1);
      assert.equal(shouldFallbackToNonStreamingChat(capturedErr), false);
      const uiMsg = buildChatRecoveryMessage({
        err: capturedErr,
        chatLanguagePref: lang,
        userText: 'Weather?',
      });
      assert.equal(uiMsg, msg, `Localized backend message lost for ${lang}`);
      if (lang !== 'en') {
        assert.ok(!uiMsg.includes('Connection Issue'), `Must not replace ${lang} with generic English`);
      }
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('FIND-151-01 (3-5): Missing message, malformed/truncated stream, and trailing events after error never resolve null', async () => {
  const origFetch = globalThis.fetch;
  try {
    // 3. SSE error with missing error text
    globalThis.fetch = async () =>
      makeSseResponse(['data: {"type":"error","response_language":"ta","error_category":"CHAT_STREAM_ERROR"}\n\n']);
    let missingErr = null;
    await assert.rejects(
      () => streamChat({ message: 'Hi' }, { onError: (e) => { missingErr = e; } }),
      (err) => err.isBackendStreamError === true && err.hasLocalizedMessage === false
    );
    assert.equal(
      buildChatRecoveryMessage({ err: missingErr, chatLanguagePref: 'ta' }),
      STREAM_FALLBACK_ERROR_MESSAGES.ta
    );

    // 4. Malformed / truncated stream ending without done rejects (never returns null)
    globalThis.fetch = async () =>
      makeSseResponse(['data: {"type":"error","malformed":\n\n']);
    let malformedErr = null;
    await assert.rejects(
      () => streamChat({ message: 'Hi' }, { onError: (e) => { malformedErr = e; } }),
      (err) => err.code === 'INCOMPLETE_STREAM'
    );
    assert.equal(shouldFallbackToNonStreamingChat(malformedErr), true);

    // 5. Trailing token / done events after SSE error must NOT execute
    globalThis.fetch = async () =>
      makeSseResponse([
        'data: {"type":"error","error":"Stream failed","response_language":"hi"}\n\n' +
          'data: {"type":"token","content":"SHOULD_NOT_EMIT"}\n\n' +
          'data: {"type":"done","response":{"reply":"SHOULD_NOT_DONE"}}\n\n',
      ]);
    const trailingTokens = [];
    let trailingDone = false;
    await assert.rejects(
      () =>
        streamChat(
          { message: 'Hi' },
          {
            onToken: (t) => trailingTokens.push(t),
            onDone: () => { trailingDone = true; },
          }
        ),
      /Stream failed/
    );
    assert.deepEqual(trailingTokens, []);
    assert.equal(trailingDone, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('FIND-151-01 (6-8): Network interruption falls back once; user AbortError does NOT trigger fallback; AIChat guards null', async () => {
  const origFetch = globalThis.fetch;
  try {
    // 6. Network interruption during reading
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => {
            throw new TypeError('network connection lost');
          },
        }),
      },
    });
    let netErr = null;
    await assert.rejects(
      () => streamChat({ message: 'Hi' }, { onError: (e) => { netErr = e; } }),
      /network connection lost/
    );
    assert.equal(shouldFallbackToNonStreamingChat(netErr), true);

    // 7. User AbortController cancellation
    const abortCtrl = new AbortController();
    globalThis.fetch = async (_u, opts) => {
      assert.equal(opts.signal, abortCtrl.signal);
      const ae = new Error('The operation was aborted.');
      ae.name = 'AbortError';
      throw ae;
    };
    let abortErr = null;
    await assert.rejects(
      () => streamChat({ message: 'Hi' }, { signal: abortCtrl.signal, onError: (e) => { abortErr = e; } }),
      (e) => e.name === 'AbortError'
    );
    assert.equal(shouldFallbackToNonStreamingChat(abortErr), false);

    // 8-9. Inspect AIChat.jsx wiring for fallback guard & null safety
    const chatSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/AIChat.jsx'), 'utf8');
    assert.ok(chatSrc.includes('shouldFallbackToNonStreamingChat(streamErr)'));
    assert.ok(chatSrc.includes("if (!data || typeof data !== 'object')"));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('FIND-151-03 Web: RootErrorBoundary renders normal tree, isolates render crashes safely, recovers without clearing storage', async () => {
  const boundaryPath = path.join(FRONTEND_SRC, 'components/common/RootErrorBoundary.jsx');
  const boundarySrc = fs.readFileSync(boundaryPath, 'utf8');
  assert.ok(!boundarySrc.includes('react-native'), 'Web RootErrorBoundary must not depend on react-native');

  const compiled = await transformWithOxc(boundarySrc, boundaryPath, {
    lang: 'jsx',
    jsx: { runtime: 'classic' },
  });
  const cjsCode = compiled.code
    .replace(/import\s+React\s+from\s+["']react["'];?/, 'const React = require("react");')
    .replace(/export\s+default\s+class\s+RootErrorBoundary/, 'class RootErrorBoundary') +
    '\nmodule.exports = { default: RootErrorBoundary };';
  const mod = { exports: {} };
  const wrapper = new Function('require', 'module', 'exports', cjsCode);
  wrapper((id) => (id === 'react' ? React : require(id)), mod, mod.exports);
  const RootErrorBoundary = mod.exports.default;

  // 1. Normal child renders cleanly
  const normalHtml = renderToStaticMarkup(
    React.createElement(
      RootErrorBoundary,
      null,
      React.createElement('div', { 'data-testid': 'healthy-child' }, 'Namaste Katra')
    )
  );
  assert.ok(normalHtml.includes('Namaste Katra'));
  assert.ok(!normalHtml.includes('Something went wrong'));

  // 2. Descendant render error triggers fallback UI without exposing secret stack details
  globalThis.localStorage.setItem('yatra_auth_token', 'tok_keep_me');
  function BrokenView() {
    throw new Error('Synthetic render boom secret_token_xyz_123');
  }
  let capturedHtml = '';
  const origErrLog = console.error;
  console.error = () => {};
  try {
    try {
      renderToStaticMarkup(React.createElement(BrokenView));
    } catch (boom) {
      const derived = RootErrorBoundary.getDerivedStateFromError(boom);
      assert.equal(derived.hasError, true);
      const boundary = new RootErrorBoundary({ children: React.createElement('span', null, 'Recovered child') });
      boundary.componentDidCatch(boom);
      boundary.state = { ...boundary.state, ...derived };
      capturedHtml = renderToStaticMarkup(boundary.render());

      assert.ok(capturedHtml.includes('Something went wrong displaying this screen'));
      assert.ok(capturedHtml.includes('Try Again'));
      assert.ok(!capturedHtml.includes('secret_token_xyz_123'), 'Must never render raw error details/tokens');
      assert.equal(globalThis.localStorage.getItem('yatra_auth_token'), 'tok_keep_me');

      // 3. Recovery resets cleanly & avoids infinite auto-retry loops
      let updatedState = null;
      boundary.setState = (updater) => {
        updatedState = typeof updater === 'function' ? updater(boundary.state) : updater;
        boundary.state = { ...boundary.state, ...updatedState };
      };
      boundary.handleRecover();
      assert.equal(boundary.state.hasError, false);
      assert.equal(boundary.state.retryKey, 1);
      assert.equal(boundary.state.recoveryAttempts, 1);
      const recoveredHtml = renderToStaticMarkup(boundary.render());
      assert.ok(recoveredHtml.includes('Recovered child'));
    }
  } finally {
    console.error = origErrLog;
  }

  // 4. App.jsx wraps root with RootErrorBoundary
  const appSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'App.jsx'), 'utf8');
  assert.ok(appSrc.includes("import RootErrorBoundary from './components/common/RootErrorBoundary'"));
  assert.ok(appSrc.includes('<RootErrorBoundary>'));
});
