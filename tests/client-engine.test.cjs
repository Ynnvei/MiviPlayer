const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const createEngine = require('../electron/client/engine.cjs');

function fixture({ running, handoff = false, broken = false, recover = false, visible = true, windowEnabled = true, loginAvailable = true } = {}) {
  const counts = { spawned: 0, connections: [], clicks: 0, shown: 0, processReads: 0, stopped: 0 };
  let elapsed = 0;
  const page = { __miviProtected: true, isClosed: () => false, url: () => 'https://music.apple.com/us/browse', evaluate: async (_fn, request) => request.kind === 'status' ? { ready: true, authorized: false } : {}, getByRole: () => ({ count: async () => 0, first: () => ({ isVisible: async () => true, click: async () => { counts.clicks++; } }) }), locator: () => ({ count: async () => 2 }), frames: () => [{ url: () => 'https://idmsa.apple.com/', locator: () => ({ first: () => ({ isVisible: async () => loginAvailable && counts.clicks > 0 && elapsed >= 700 }) }) }] };
  const browser = { isConnected: () => true, contexts: () => [{ pages: () => [page], on: () => {} }], on: () => {}, newBrowserCDPSession: async () => ({ send: async () => {} }) };
  const dependencies = {
    executable: 'edge-fixture.exe', now: () => elapsed, delay: async ms => { elapsed += ms; }, remembered: () => null, remember: () => {}, freePort: async () => 10001,
    profileProcess: async () => { counts.processReads++; return counts.stopped ? null : running || (handoff && counts.processReads > 1 ? { pid: 88, port: 10002 } : null); },
    stopProfile: async () => { if (!recover) throw new Error('engine-unresponsive'); counts.stopped++; },
    endpoint: async port => (broken && !counts.stopped) ? null : (port === 10001 && handoff) ? null : `ws://127.0.0.1:${port}/devtools/browser/fixture`,
    connect: async url => { counts.connections.push(url); return browser; },
    spawn: () => { counts.spawned++; return { pid: 77, exitCode: handoff || (broken && !counts.stopped) ? 0 : null, once: () => {}, kill: () => {} }; },
    windowAction: async action => { if (action === 'show') counts.shown++; return { found: true, visible: action === 'show' && visible, enabled: windowEnabled }; },
  };
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-engine-unit-'));
  return { engine: createEngine({ profile, dependencies }), counts };
}

test('connect reattaches to the verified existing Edge profile without spawning another tab', async () => {
  const { engine, counts } = fixture({ running: { pid: 88, port: 10002 } });
  const connected = await engine.connect();
  assert.equal(connected.accountWindowVisible, true); assert.equal(connected.awaitingLogin, true);
  await engine.connect(); await engine.execute({ kind: 'status' });
  assert.deepEqual(await engine.audioSource(), { pid: 88 });
  assert.equal(counts.spawned, 0); assert.equal(counts.connections.length, 1); assert.equal(counts.clicks, 1);
  await engine.close();
  await assert.rejects(() => engine.audioSource(), /engine-closed/);
});

test('a successful Edge launcher handoff is not mistaken for startup failure', async () => {
  const { engine, counts } = fixture({ handoff: true });
  assert.equal((await engine.connect()).awaitingLogin, true);
  assert.equal(counts.spawned, 1); assert.match(counts.connections[0], /10002/);
  await engine.close();
});

test('a failed startup is latched so status polling cannot create repeated browser windows', async () => {
  const { engine, counts } = fixture({ broken: true });
  await assert.rejects(() => engine.execute({ kind: 'status' }), /engine-start-failed/);
  await assert.rejects(() => engine.execute({ kind: 'status' }), /engine-start-failed/);
  await assert.rejects(() => engine.execute({ kind: 'status' }), /engine-start-failed/);
  assert.equal(counts.spawned, 1);
  await assert.rejects(() => engine.connect(), /engine-start-failed/);
  assert.equal(counts.spawned, 2);
  await engine.close();
});

test('an unresponsive verified profile produces one stable error instead of launching new processes', async () => {
  const { engine, counts } = fixture({ running: { pid: 88, port: 10002 }, broken: true });
  await assert.rejects(() => engine.connect(), /engine-unresponsive/);
  await assert.rejects(() => engine.execute({ kind: 'status' }), /engine-unresponsive/);
  assert.equal(counts.spawned, 0);
  await engine.close();
});

test('an explicit connection request recovers the unresponsive app-owned service without deleting its profile', async () => {
  const { engine, counts } = fixture({ running: { pid: 88, port: 10002 }, broken: true, recover: true });
  assert.equal((await engine.connect()).accountWindowVisible, true);
  assert.equal(counts.stopped, 1); assert.equal(counts.spawned, 1);
  await engine.execute({ kind: 'status' });
  assert.equal(counts.spawned, 1);
  await engine.close();
});

test('ordinary page iframes cannot cause connection success before an actual Apple ID input exists', async () => {
  const { engine } = fixture({ loginAvailable: false });
  await assert.rejects(() => engine.connect(), /login-page-unavailable/);
  await engine.close();
});

test('a window handle that remains hidden is reported as a connection error', async () => {
  const { engine } = fixture({ visible: false });
  await assert.rejects(() => engine.connect(), /account-window-unavailable/);
  await engine.close();
});

test('a visible disabled native window cannot count as a usable account window', async () => {
  const { engine } = fixture({ windowEnabled: false });
  await assert.rejects(() => engine.connect(), /account-window-unavailable/);
  await engine.close();
});

test('closing during process discovery cancels startup without spawning an orphan browser', async () => {
  let release, spawned = 0;
  const engine = createEngine({ profile: fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-close-unit-')), dependencies: {
    executable: 'edge-fixture.exe', remembered: () => null,
    profileProcess: () => new Promise(resolve => { release = () => resolve(null); }),
    freePort: async () => 10001,
    spawn: () => { spawned++; throw new Error('must-not-spawn'); },
  } });
  const request = engine.execute({ kind: 'status' });
  const rejected = assert.rejects(request, /engine-closed/);
  await Promise.resolve();
  const closing = engine.close();
  release();
  await Promise.all([closing, rejected]);
  assert.equal(spawned, 0);
});
