const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
(async () => {
  const root = path.resolve(__dirname, '..');
  const executable = path.resolve(process.argv[2] || path.join(root, 'release/win-unpacked/MiviPlayer.exe'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mivi-client-native-'));
  const app = await electron.launch({ executablePath: executable, args: [`--user-data-dir=${profile}`, '--mute-audio', '--disable-features=CalculateNativeWinOcclusion'], env: { ...process.env, MIVIPLAYER_SMOKE_TEST: '1' }, timeout: 30000 });
  const errors = [];
  try {
    const page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message));
    await page.waitForSelector('.music-client');
    const state = await page.evaluate(() => window.desktop.appleClient('status'));
    assert.equal(state.ok, true); assert.equal(state.data.authorized, false);
    assert.equal(typeof state.data.available, 'boolean');
    let officialLoginVisible = false;
    if (process.argv.includes('--connect')) {
      const reply = await page.evaluate(() => window.desktop.appleClient('connect'));
      assert.equal(reply.ok, true, JSON.stringify(reply.error));
      assert.equal(reply.data.accountWindowVisible, true);
      for (let attempt = 0; attempt < 30; attempt++) {
        const details = await page.evaluate(() => window.desktop.appleClient('connection-details'));
        if (details.ok && details.data.loginFieldVisible) { officialLoginVisible = true; break; }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      assert.equal(officialLoginVisible, true, 'The packaged app must display the official Apple ID input');
    }
    let liveCatalog = false, liveSearchRanking = false, liveArtistProfile = false, liveLeanTracks = false, liveCompilationAlbums = false;
    if (process.argv.includes('--live-catalog')) {
      let reply;
      for (let attempt = 0; attempt < 30; attempt++) {
        reply = await page.evaluate(() => window.desktop.appleClient('catalog', { path: '/v1/catalog/us/search', options: { term: 'Apple Music', types: 'stations', limit: 1 } }));
        if (reply.ok || reply.error?.code !== 'page-loading') break;
        await new Promise(resolve => setTimeout(resolve, 700));
      }
      assert.equal(reply.ok, true, JSON.stringify(reply.error));
      assert.ok(reply.data.results.stations.data.length > 0);
      liveCatalog = true;
      for (const [term, expected] of [['Waa Wei', 'artists'], ['Waa Wei heaven', 'songs']]) {
        const search = await page.evaluate(term => window.desktop.appleClient('catalog', { path: '/v1/catalog/tr/search', options: { term, types: 'songs,albums,artists,playlists,stations', with: 'topResults', limit: 6 } }), term);
        assert.equal(search.ok, true, JSON.stringify(search.error));
        assert.equal(search.data.results.topResults.data[0].type, expected);
      }
      liveSearchRanking = true;
      const artist = await page.evaluate(() => window.desktop.appleClient('catalog', { path: '/v1/catalog/tr/artists/426913195', options: { views: 'latest-release,top-songs,full-albums,singles,playlists,live-albums,appears-on-albums,similar-artists' } }));
      assert.equal(artist.ok, true, JSON.stringify(artist.error));
      assert.ok(artist.data.data[0].attributes.artwork.url.startsWith('https://'));
      for (const name of ['latest-release','top-songs','full-albums','singles','playlists','live-albums','appears-on-albums','similar-artists']) assert.ok(artist.data.data[0].views[name].data.length > 0, name);
      liveArtistProfile = true;
      const compilations = await page.evaluate(() => window.desktop.appleClient('catalog', { path: '/v1/catalog/tr/artists/20044', options: { views: 'compilation-albums' } }));
      assert.equal(compilations.ok, true, JSON.stringify(compilations.error));
      assert.ok(compilations.data.data[0].views['compilation-albums'].data.length > 0);
      liveCompilationAlbums = true;
      const tracks=await page.evaluate(()=>window.desktop.appleClient('catalog',{path:'/v1/catalog/tr/albums/1487931231/tracks',options:{limit:100,extend:'artistUrl'}}));
      assert.equal(tracks.ok,true,JSON.stringify(tracks.error));assert.ok(tracks.data.data.length>0);assert.ok(JSON.stringify(tracks.data).length<100000);assert.ok(tracks.data.data[0].attributes.artistUrl);liveLeanTracks=true;
    }
    await page.waitForSelector('.music-client[data-startup="ready"]', { timeout: 60000 });
    assert.equal(await page.locator('.startup-screen').count(), 0);
    assert.equal(await page.locator('.client-shell').getAttribute('inert'), null);
    const homePosters = await page.locator('button.featured-poster').evaluateAll(nodes => nodes.map(node => { const box = node.getBoundingClientRect(); return { ratio: box.width / box.height, portrait: node.dataset.portrait }; }));
    assert.ok(homePosters.every(poster => poster.portrait === 'true' && Math.abs(poster.ratio - .75) < .01));
    await page.locator('button[aria-label="全屏歌词"]').click();
    await page.waitForFunction(() => document.querySelector('.client-lyrics-layer').dataset.phase === 'open');
    assert.equal(await page.locator('.reference-player').count(), 1);
    assert.equal(await page.locator('.reference-player .artwork-background canvas').count(), 1);
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0], original = win.setShape.bind(win);
      global.__miviShapeChecks = [];
      win.setShape = rects => { global.__miviShapeChecks.push(rects); return original(rects); };
    });
    await page.locator('.client-lyrics-layer button[aria-label="进入全屏"]').dispatchEvent('click');
    await page.waitForFunction(async () => (await window.desktop.windowState()).fullscreen);
    await page.waitForFunction(() => document.querySelector('.music-client').dataset.edgeToEdge === 'true');
    const fullscreenCoverage = await page.evaluate(() => {
      const root = document.querySelector('.music-client'), layer = document.querySelector('.client-lyrics-layer'), player = layer.querySelector('.reference-player');
      const rect = player.getBoundingClientRect();
      return { rootRadius: getComputedStyle(root).borderRadius, layerRadius: getComputedStyle(layer).borderRadius, layerClip: getComputedStyle(layer).clipPath, left: rect.left, top: rect.top, width: rect.width, height: rect.height, viewportWidth: innerWidth, viewportHeight: innerHeight, cornersCovered: [[1,1],[innerWidth-2,1],[1,innerHeight-2],[innerWidth-2,innerHeight-2]].every(([x,y]) => !!document.elementFromPoint(x,y)?.closest('.reference-player')) };
    });
    assert.equal(fullscreenCoverage.rootRadius,'0px'); assert.equal(fullscreenCoverage.layerRadius,'0px'); assert.equal(fullscreenCoverage.layerClip,'none');
    assert.equal(fullscreenCoverage.left,0); assert.equal(fullscreenCoverage.top,0); assert.equal(fullscreenCoverage.width,fullscreenCoverage.viewportWidth); assert.equal(fullscreenCoverage.height,fullscreenCoverage.viewportHeight); assert.equal(fullscreenCoverage.cornersCovered,true);
    await page.locator('.client-lyrics-layer button[aria-label="退出全屏"]').dispatchEvent('click');
    await page.waitForFunction(async () => !(await window.desktop.windowState()).fullscreen);
    const shapes = await app.evaluate(() => global.__miviShapeChecks);
    if (process.platform === 'win32') { assert.ok(shapes.some(rects => rects.length === 1 && rects[0].x === 0 && rects[0].y === 0)); assert.ok(shapes.some(rects => rects.length === 0)); }
    await page.locator('button[aria-label="隐藏歌词"]').dispatchEvent('click');
    assert.equal(await page.locator('.reference-lyrics').getAttribute('aria-hidden'), 'true');
    await page.locator('button[aria-label="显示歌词"]').dispatchEvent('click');
    await page.locator('button[aria-label="返回主界面"]').dispatchEvent('click');
    await page.waitForFunction(() => document.querySelector('.client-lyrics-layer').dataset.phase === 'closed');
    const icon = await (await page.request.get(new URL('icon.ico', page.url()).href)).body();
    const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(hash(icon), hash(fs.readFileSync(path.join(root, 'public/icon.ico'))));
    assert.deepEqual(errors, []);
    const version = await app.evaluate(({ app }) => app.getVersion());
    assert.equal(version, require('../package.json').version);
    const startupStages = await app.evaluate(() => global.__miviStartup || null);
    const report = { result: 'PASS', version, executable: path.basename(executable), isolatedProfile: true, startupReady: true, portraitPosterCount: homePosters.length, portraitPosterRatiosValid: true, clientBridge: true, originalLyrics: true, transitions: true, fullscreenCoverage, nativeFullscreenRegionRestored: process.platform === 'win32' ? shapes.some(rects => !rects.length) : null, iconMatchesBaseline: true, edgeAvailable: state.data.available, liveCatalog, liveSearchRanking, liveArtistProfile, liveLeanTracks, liveCompilationAlbums, officialLoginVisible, startupStages, pageErrors: errors, subscriptionPlaybackTested: false };
    fs.mkdirSync(path.join(root, 'docs/verification'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/verification/native-client.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally { await app.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
