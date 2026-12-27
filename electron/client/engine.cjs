const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { chromium } = require('playwright-core');
const { appleURL } = require('./policy.cjs');
const processTools = require('./engine-process.cjs');
const operation = require('./apple-page.cjs');
const sourcePage = require('../karaoke/source-page.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function edgeExecutable() {
  for (const folder of [process.env['PROGRAMFILES(X86)'], process.env.PROGRAMFILES, process.env.LOCALAPPDATA].filter(Boolean)) {
    const file = path.join(folder, 'Microsoft/Edge/Application/msedge.exe'); if (fs.existsSync(file)) return file;
  }
  return null;
}
module.exports = function createClientEngine({ profile, diagnostics, showAccount = true, dependencies = {} }) {
  const processAPI = { ...processTools, ...dependencies };
  const spawnProcess = dependencies.spawn || spawn, connectBrowser = dependencies.connect || ((url, options) => chromium.connectOverCDP(url, options));
  const now = dependencies.now || Date.now, sleep = dependencies.delay || delay;
  let browser, page, child, opening, stopped = false, ownerPid, fault;
  let accountVisible = false, currentPort;
  let karaokeCapture, captureReady = false;
  const captureBindings = new WeakSet();
  function report(event, detail = {}) { diagnostics?.({ event, ...detail }); }
  async function windowAction(action) {
    if (stopped || !ownerPid || (action === 'show' && !showAccount)) return { found: false };
    if (dependencies.windowAction) return dependencies.windowAction(action, ownerPid);
    const helper = path.join(__dirname, 'window.ps1').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
    return new Promise((resolve, reject) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper, '-OwnerPid', String(ownerPid), '-Action', action], { windowsHide: true, timeout: 12000, encoding: 'utf8' }, (error, stdout) => {
      if (error) { report('window-helper-failed', { action }); return reject(new Error('account-window-unavailable')); }
      try { resolve(JSON.parse(stdout.trim())); } catch { resolve({ found: false }); }
    }));
  }
  function choosePage(context) {
    const existing = context.pages().filter(candidate => !candidate.isClosed());
    return existing.find(candidate => candidate.url().startsWith('https://music.apple.com/')) || existing.find(candidate => appleURL(candidate.url()));
  }
  function protect(candidate) {
    if (candidate.__miviProtected) return;
    candidate.__miviProtected = true;
    candidate.on('framenavigated', frame => { if (frame !== candidate.mainFrame()) return; const url = frame.url(); if (url !== 'about:blank' && !appleURL(url)) void candidate.close().catch(() => {}); });
  }
  async function attach(port, pid, karaokeReady = false) {
    if (stopped) throw new Error('engine-closed');
    const url = await processAPI.endpoint(port);
    if (stopped) throw new Error('engine-closed');
    if (!url) return false;
    const connected = await connectBrowser(url, { timeout: 18000 });
    browser = connected; currentPort = port; ownerPid = pid; captureReady = karaokeReady;
    if (stopped) throw new Error('engine-closed');
    const context = browser.contexts()[0];
    if (!context) throw new Error('engine-start-failed');
    page = choosePage(context) || await context.newPage();
    for (const candidate of context.pages()) protect(candidate);
    context.on('page', protect);
    connected.on('disconnected', () => { if (browser === connected) { page = undefined; browser = undefined; fault = 'engine-closed'; } });
    processAPI.remember(profile, port, pid);
    if (!page.url().startsWith('https://music.apple.com/')) await page.goto('https://music.apple.com/', { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.evaluate(async () => { const previous = window.__miviEqCapture; if (!previous) return; delete window.__miviEqCapture; previous.stream?.getTracks().forEach(track => track.stop()); await previous.context?.close().catch(() => {}); }).catch(() => {});
    report('attached', { port, reused: !child || child.pid !== pid });
    return true;
  }
  async function start(explicit = false) {
    if (stopped) throw new Error('engine-closed');
    if (browser?.isConnected()) {
      if (!page || page.isClosed()) page = choosePage(browser.contexts()[0]);
      if (page && !page.isClosed()) return;
    }
    if (opening) return opening;
    if (fault && !explicit) throw new Error(fault);
    fault = undefined;
    opening = (async () => {
      const executable = dependencies.executable || edgeExecutable(); if (!executable) throw new Error('edge-required');
      fs.mkdirSync(profile, { recursive: true });
      const cached = processAPI.remembered(profile);
      const running = await processAPI.profileProcess(profile);
      if (stopped) throw new Error('engine-closed');
      if (running) {
        report('reusing-profile', { pid: running.pid, port: running.port });
        try { if (await attach(running.port, running.pid, !!running.karaokeCapture)) return; } catch { if (stopped) throw new Error('engine-closed'); }
        if (!explicit) throw new Error('engine-unresponsive');
        report('restarting-unresponsive-profile', { pid: running.pid });
        await processAPI.stopProfile(profile, running.pid);
        browser = undefined; page = undefined;
        await sleep(400);
      }
      if (cached && await processAPI.endpoint(cached.port)) {
        // Only attach when process ownership was established. Never use an unrelated port.
        report('stale-endpoint');
      }
      currentPort = await processAPI.freePort();
      if (stopped) throw new Error('engine-closed');
      child = spawnProcess(executable, [`--user-data-dir=${profile}`, `--remote-debugging-port=${currentPort}`, '--remote-debugging-address=127.0.0.1', '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--disable-session-crashed-bubble', '--auto-accept-this-tab-capture', '--window-position=-24000,-24000', '--window-size=1100,820', '--app=https://music.apple.com/'], { windowsHide: true, stdio: 'ignore' });
      ownerPid = child.pid; let processError;
      child.once('error', error => { processError = error; });
      const until = now() + 25000;
      while (now() < until) {
        if (stopped) throw new Error('engine-closed');
        if (processError) throw new Error('engine-start-failed');
        if (await processAPI.endpoint(currentPort)) { await attach(currentPort, ownerPid, true); return; }
        if (child.exitCode !== null) {
          // Edge's launcher can hand off to an existing profile then exit successfully.
          const handoff = await processAPI.profileProcess(profile);
          if (handoff && await attach(handoff.port, handoff.pid, !!handoff.karaokeCapture)) return;
          throw new Error('engine-start-failed');
        }
        await sleep(200);
      }
      throw new Error('engine-start-failed');
    })();
    try { await opening; }
    catch (error) { fault = ['edge-required','engine-unresponsive','engine-start-failed','engine-closed'].includes(error.message) ? error.message : 'engine-unresponsive'; report('start-failed', { code: fault }); throw new Error(fault); }
    finally { opening = undefined; }
  }
  async function execute(request) {
    await start(false);
    if (stopped) throw new Error('engine-closed');
    if (!page || page.isClosed()) throw new Error('engine-closed');
    if (!page.url().startsWith('https://music.apple.com/')) return { error: 'page-loading' };
    let timer;
    try { return await Promise.race([page.evaluate(operation, request), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('request-timeout')), request.kind === 'play' ? 30000 : 18000); })]); }
    catch (error) { if (error.message === 'request-timeout') throw error; if (!browser?.isConnected()) throw new Error('engine-closed'); return { error: 'page-loading' }; }
    finally { clearTimeout(timer); }
  }
  async function accountView() {
      if (!page || page.isClosed()) return { visible: false };
      const frames = [];
      for (const accountPage of browser.contexts().flatMap(context => context.pages()).filter(candidate => !candidate.isClosed())) {
        for (const frame of accountPage.frames()) {
          let hostname; try { hostname = new URL(frame.url()).hostname; } catch { continue; }
          if (hostname !== 'apple.com' && !hostname.endsWith('.apple.com')) continue;
          const loginField = await frame.locator('input[autocomplete="username"],input[type="email"],#account_name_text_field,input[name="accountName"],#accountName').first().isVisible().catch(() => false);
          frames.push({ hostname, loginField });
        }
      }
      return { frames, loginFieldVisible: frames.some(frame => frame.loginField), dialogs: await page.getByRole('dialog').count().catch(() => 0) };
  }
  async function stopKaraoke(token) {
    const capture = karaokeCapture;
    if (!capture || capture.token !== token) return;
    karaokeCapture = undefined;
    await capture.page.evaluate(sourcePage, { action: 'stop', token }).catch(() => {});
  }
  async function captureKaraoke(token, receive) {
    await start(false);
    if (!captureReady) throw Error('karaoke-restart-required');
    const target = page;
    if (!target || target.isClosed() || !target.url().startsWith('https://music.apple.com/')) throw Error('karaoke-capture-unavailable');
    if (karaokeCapture) await stopKaraoke(karaokeCapture.token);
    if (!captureBindings.has(target)) {
      await target.exposeBinding('__miviKaraokeInput', (origin, input) => {
        const capture = karaokeCapture;
        if (!capture || capture.page !== target || origin.page !== target || origin.frame !== target.mainFrame() || input?.token !== capture.token) return;
        capture.receive(input);
      });
      const ended = () => { const capture = karaokeCapture; if (capture?.page === target) { karaokeCapture = undefined; capture.receive({ token: capture.token, ended: true }); } };
      target.on('close', ended); target.on('crash', ended);
      target.on('framenavigated', frame => { if (frame === target.mainFrame()) ended(); });
      captureBindings.add(target);
    }
    const capture = { token, page: target, receive }; karaokeCapture = capture;
    const connection = await target.context().newCDPSession(target);
    try {
      const expression = `(${sourcePage.toString()})(${JSON.stringify({ action: 'start', token })})`;
      const response = await connection.send('Runtime.evaluate', { expression, userGesture: true, awaitPromise: true, returnByValue: true });
      if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description?.includes('karaoke-cancelled') ? 'karaoke-cancelled' : 'karaoke-capture-unavailable');
      if (karaokeCapture !== capture) { await target.evaluate(sourcePage, { action: 'stop', token }).catch(() => {}); throw Error('karaoke-cancelled'); }
      return { ...response.result?.value, stop: () => stopKaraoke(token), reset: async (epoch, playing) => { if (karaokeCapture === capture) await target.evaluate(sourcePage, { action: 'reset', token, epoch, playing }); } };
    } catch (e) { await stopKaraoke(token); throw e; }
    finally { await connection.detach().catch(() => {}); }
  }
  return {
    available: () => !!edgeExecutable(),
    async audioSource() { await start(false); if (!ownerPid || stopped) throw new Error('engine-closed'); return { pid: ownerPid }; },
    accountView,
    captureKaraoke,
    stopKaraoke,
    async connect() {
      accountVisible = true; await start(true);
      const visible = await windowAction('show');
      if (showAccount && (!visible.found || !visible.visible || visible.enabled !== true)) throw new Error('account-window-unavailable');
      const until = now() + 30000;
      let clickedAt = -Infinity;
      while (now() < until && page && !page.isClosed()) {
        if (stopped) throw new Error('engine-closed');
        const view = await accountView();
        if (view.loginFieldVisible) return { ready: true, authorized: false, accountWindowVisible: !!visible.visible, awaitingLogin: true };
        if (!page.url().startsWith('https://music.apple.com/')) { await sleep(250); continue; }
        const status = await execute({ kind: 'status' });
        if (status.authorized) return { ...status, accountWindowVisible: !!visible.visible };
        const button = page.getByRole('button', { name: /^(?:Sign In|登录|登入)$/i }).first();
        if (now() - clickedAt > 2500 && await button.isVisible().catch(() => false)) {
          await button.click({ timeout: 3000 }).catch(() => {});
          clickedAt = now();
        }
        await sleep(350);
      }
      throw new Error('login-page-unavailable');
    },
    execute,
    async hide() { if (!accountVisible) return; accountVisible = false; await windowAction('hide').catch(() => {}); },
    async close() {
      if (karaokeCapture) await stopKaraoke(karaokeCapture.token);
      stopped = true;
      if (opening) await opening.catch(() => {});
      const owned = browser; browser = undefined; page = undefined;
      if (owned?.isConnected()) { try { const connection = await owned.newBrowserCDPSession(); await connection.send('Browser.close'); } catch {} }
      if (child && child.exitCode === null) child.kill();
    },
  };
};
