// Read a disposable copy of this app's lyric DB. Apple login partitions are not accessed.
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('playwright')
;(async () => {
  const source = path.join(process.env.APPDATA, 'Sequoia Lyrics', 'IndexedDB')
  const output = path.resolve('../_work/player-effect-20261129/cache-profile-' + Date.now())
  const destination = path.join(output, 'Default', 'IndexedDB')
  fs.mkdirSync(destination, { recursive: true })
  for (const name of fs.readdirSync(source).filter(name => /^http_127\.0\.0\.1_17655\.indexeddb\.(leveldb|blob)$/.test(name))) {
    fs.cpSync(path.join(source, name), path.join(destination, name), { recursive: true, filter: file => path.basename(file) !== 'LOCK' })
  }
  const context = await chromium.launchPersistentContext(output, { headless: true })
  try {
    await context.route('http://127.0.0.1:17655/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Local lyric cache diagnostic</title>' }))
    const page = await context.newPage(); await page.goto('http://127.0.0.1:17655/')
    const records = await page.evaluate(filter => new Promise((resolve, reject) => {
      const request = indexedDB.open('sequoia-music')
      request.onerror = () => reject(new Error('Cache unavailable'))
      request.onsuccess = () => {
        const database = request.result
        if (!database.objectStoreNames.contains('media')) { database.close(); reject(new Error('No media store')); return }
        const query = database.transaction('media').objectStore('media').getAll()
        query.onerror = () => { database.close(); reject(new Error('Cache read failed')) }
        query.onsuccess = () => { resolve(query.result.filter(item => !filter || filter === '*' || item.id.includes(filter)).map(item => ({ id: item.id, credit: item.lyricsCredit, version: item.lyricParserVersion, count: item.lyrics?.length, first: item.lyrics?.slice(0, 5), last: item.lyrics?.slice(-1), ...(filter ? { lines: item.lyrics } : {}) }))); database.close() }
      }
    }), process.argv[2] || '')
    fs.writeFileSync(path.resolve('../_work/player-effect-20261129/lyric-cache-diagnostic.json'), JSON.stringify(records, null, 2))
    console.log(JSON.stringify(records))
  } finally { await context.close() }
})().catch(error => { console.error(error.message); process.exit(1) })
