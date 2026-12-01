// Export the single vector icon to a PNG and a multi-resolution Windows ICO.
const { chromium } = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
;(async () => {
  const option = (flag, fallback) => { const index = process.argv.indexOf(flag); return index < 0 ? fallback : process.argv[index + 1] || fallback }
  const source = path.resolve(option('--source', '../_work/player-icon-20261129/m-icon.svg'))
  const desktop = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; [Environment]::GetFolderPath("Desktop")'], { encoding: 'utf8', windowsHide: true }).trim()
  const baseStem = option('--name', 'M图标')
  if (path.basename(baseStem) !== baseStem) throw new Error('Icon name must be a filename, not a path')
  let stem = baseStem
  if (!process.argv.includes('--replace')) for (let version = 2; ['png', 'ico'].some(ext => fs.existsSync(path.join(desktop, `${stem}.${ext}`))); version++) stem = `${baseStem}-${version}`
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const images = await page.evaluate(async svg => {
      const image = new Image(); image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await image.decode()
      const master = document.createElement('canvas'); master.width = master.height = 2048
      master.getContext('2d').drawImage(image, 0, 0, 2048, 2048)
      return [1024, 16, 20, 24, 32, 40, 48, 64, 96, 128, 256].map(size => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = size
        const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(master, 0, 0, size, size)
        return { size, png: canvas.toDataURL('image/png').split(',')[1] }
      })
    }, fs.readFileSync(source, 'utf8'))
    fs.writeFileSync(path.join(desktop, `${stem}.png`), Buffer.from(images[0].png, 'base64'))
    const entries = images.slice(1).map(item => ({ size: item.size, bytes: Buffer.from(item.png, 'base64') }))
    const header = Buffer.alloc(6 + 16 * entries.length); header.writeUInt16LE(1, 2); header.writeUInt16LE(entries.length, 4)
    let offset = header.length
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index], at = 6 + index * 16
      header[at] = header[at + 1] = entry.size === 256 ? 0 : entry.size
      header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6)
      header.writeUInt32LE(entry.bytes.length, at + 8); header.writeUInt32LE(offset, at + 12); offset += entry.bytes.length
    }
    fs.writeFileSync(path.join(desktop, `${stem}.ico`), Buffer.concat([header, ...entries.map(entry => entry.bytes)]))
    const report = { svg: source, png: path.join(desktop, `${stem}.png`), ico: path.join(desktop, `${stem}.ico`), sizes: entries.map(entry => entry.size) }
    const reportName = path.basename(source) === 'm-icon.svg' ? 'export.json' : path.basename(source, '.svg') + '-export.json'
    fs.writeFileSync(path.join(path.dirname(source), reportName), JSON.stringify(report, null, 2))
    console.log(JSON.stringify(report))
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exit(1) })
