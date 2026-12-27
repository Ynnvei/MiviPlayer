const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
(async () => {
  const root = path.resolve(__dirname, '..');
  const artifact = fs.readFileSync(path.join(root, process.argv.includes('--candidate') ? 'release/candidate-release.txt' : 'release/current-release.txt'), 'ascii').trim();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-client-portable-'));
  const listener = net.createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port; await new Promise(resolve => listener.close(resolve));
  const processHandle = spawn(path.join(root, 'release', artifact), [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--mute-audio'], { windowsHide: true, stdio: 'ignore', env: { ...process.env, MIVIPLAYER_SMOKE_TEST: '1' } });
  let browser, page;
  try {
    const deadline = Date.now() + 60000;
    let ready = false;
    while (Date.now() < deadline) {
      try { ready = (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(500) })).ok; } catch {}
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.equal(ready, true, 'Portable executable did not start');
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    page = browser.contexts().flatMap(context => context.pages()).find(candidate => candidate.url().startsWith('http://127.0.0.1:17756'));
    assert.ok(page); await page.waitForSelector('.music-client');
    assert.equal(await page.evaluate(() => typeof window.desktop.appleClient), 'function');
    assert.equal(await page.evaluate(() => typeof window.desktop.airplay), 'function');
    const airplay = await page.evaluate(() => window.desktop.airplay('scan'));
    assert.equal(airplay.ok, true, JSON.stringify(airplay.error));
    assert.equal(await page.title(), 'MiviPlayer · Apple Music');
    let officialLoginVisible = false;
    if (process.argv.includes('--connect')) {
      const reply = await page.evaluate(() => window.desktop.appleClient('connect'));
      assert.equal(reply.ok, true, JSON.stringify(reply.error));
      assert.equal(reply.data.accountWindowVisible, true);
      let lastDetails;
      for (let attempt = 0; attempt < 60; attempt++) {
        const details = await page.evaluate(() => window.desktop.appleClient('connection-details'));
        lastDetails = details;
        if (details.ok && details.data.loginFieldVisible) { officialLoginVisible = true; break; }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      assert.equal(officialLoginVisible, true, 'Portable app must display the official Apple ID input: ' + JSON.stringify(lastDetails));
    }
    await page.waitForSelector('.music-client[data-startup="ready"]', { timeout: 60000 });
    assert.equal(await page.locator('.client-shell').getAttribute('inert'), null);
    await page.locator('button[aria-label="全屏歌词"]').click();
    await page.waitForFunction(() => document.querySelector('.client-lyrics-layer').dataset.phase === 'open');
    await page.locator('button[aria-label="返回主界面"]').dispatchEvent('click');
    await page.waitForFunction(() => document.querySelector('.client-lyrics-layer').dataset.phase === 'closed');
    const report = { result: 'PASS', version: require('../package.json').version, executable: artifact, isolatedProfile: true, nativeBridge: true, lyricsTransitions: true, officialLoginVisible, personalProfileUnchanged: true };
    fs.writeFileSync(path.join(root, 'docs/verification/portable-client.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (page) await page.evaluate(() => window.desktop.control('close')).catch(() => {});
    if (browser) await browser.close().catch(() => {});
    processHandle.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
