const { createWriteStream } = require('node:fs')
const { mkdtemp, rename, rm } = require('node:fs/promises')
const { dirname, join, extname } = require('node:path')
const { createHash } = require('node:crypto')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const repository = 'Ynnvei/MiviPlayer'
const releases = 'https://github.com/' + repository + '/releases'
const latestRelease = 'https://api.github.com/repos/' + repository + '/releases/latest'
const downloadHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'])
const versionPattern = /^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/

function createGitHubFetch(net) {
  return (url, { headers, redirect, signal } = {}) => new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const request = net.request({ url, headers, credentials: 'omit', redirect: 'manual' })
    const abort = () => { request.abort(); reject(signal.reason) }
    signal?.addEventListener('abort', abort, { once: true })
    request.once('close', () => signal?.removeEventListener('abort', abort))
    request.once('error', reject)
    let redirects = 0
    request.on('redirect', (_status, _method, location) => {
      const next = new URL(location)
      if (redirect === 'error' || ++redirects > 5 || next.protocol !== 'https:' ||
          !downloadHosts.has(next.hostname) || next.port || next.username || next.password) {
        request.abort()
        reject(new Error('Unexpected GitHub redirect'))
        return
      }
      url = next.href
      request.followRedirect()
    })
    request.once('response', incoming => {
      try {
        const response = new Response(Readable.toWeb(incoming), {
          status: incoming.statusCode,
          headers: incoming.headers,
        })
        Object.defineProperty(response, 'url', { value: url })
        resolve(response)
      } catch (error) {
        request.abort()
        reject(error)
      }
    })
    request.end()
  })
}

function newerVersion(release, currentVersion) {
  const latest = typeof release?.tag_name === 'string' && versionPattern.exec(release.tag_name)
  const current = versionPattern.exec(currentVersion)
  if (!latest || !current || release.draft || release.prerelease) return null
  const parts = latest.slice(1).map(Number)
  const order = parts.map((part, index) => part - Number(current[index + 1])).find(delta => delta !== 0)
  if (!order || order < 0) return null

  return parts.join('.')
}

function releaseArchive(tag, version) {
  const filename = 'MiviPlayer-' + version + '-Windows-x64.zip'
  return { version, filename, url: releases + '/download/' + tag + '/' + filename }
}

function findUpdate(release, currentVersion) {
  const version = newerVersion(release, currentVersion)
  if (!version) return null
  const { filename, url } = releaseArchive(release.tag_name, version)
  const asset = release.assets?.find(item => item.name === filename && item.browser_download_url === url && item.state === 'uploaded')
  if (!asset || !Number.isSafeInteger(asset.size) || asset.size <= 0 || !/^sha256:[a-f\d]{64}$/i.test(asset.digest || '')) {
    throw new Error('Latest release has no verified Windows ZIP')
  }
  return { version, filename, url, size: asset.size, digest: asset.digest.slice(7).toLowerCase() }
}

async function findPublicUpdate(fetch, currentVersion, signal) {
  // The public release page is a fallback when the shared GitHub API quota is exhausted.
  const latest = await fetch(releases + '/latest', { credentials: 'omit', signal })
  const prefix = releases + '/tag/'
  const tag = latest.url.startsWith(prefix) ? latest.url.slice(prefix.length) : ''
  await latest.body?.cancel()
  if (!latest.ok || !versionPattern.test(tag)) throw new Error('Could not read the latest release')
  const version = newerVersion({ tag_name: tag }, currentVersion)
  if (!version) return null

  const archive = releaseArchive(tag, version)
  const files = await fetch(releases + '/expanded_assets/' + tag, { credentials: 'omit', redirect: 'error', signal })
  if (!files.ok) throw new Error('Could not read release assets')
  const label = 'aria-label="Copy to clipboard digest for ' + archive.filename + '"'
  const copy = (await files.text()).split('<clipboard-copy ').find(part => part.split('>', 1)[0].includes(label))
  const digest = copy?.split('>', 1)[0].match(/\bvalue="sha256:([a-f\d]{64})"/i)?.[1]
  if (!digest) throw new Error('Latest release has no verified Windows ZIP')
  return { ...archive, digest: digest.toLowerCase() }
}

async function requestArchive(fetch, url, signal) {
  const response = await fetch(url, { credentials: 'omit', signal })
  const address = new URL(response.url || url)
  if (address.protocol !== 'https:' || !downloadHosts.has(address.hostname) || address.username ||
      address.password || address.port || response.status !== 200 || !response.body) {
    await response.body?.cancel()
    throw new Error('Update download failed')
  }
  const contentLength = Number(response.headers.get('content-length'))
  const size = Number.isSafeInteger(contentLength) && contentLength > 0 ? contentLength : undefined
  return { body: response.body, size }
}

function createUpdater({ fetch, currentVersion, enabled, saveDialog, reveal, changed }) {
  let state = { phase: enabled ? 'idle' : 'unavailable', currentVersion }
  let candidate, saved, checking, downloading, checkAbort, downloadAbort
  let closed = false, manualCheck = false
  const setState = (phase, details = {}) => {
    state = { phase, currentVersion, ...details }
    if (!closed) changed(state)
  }
  const updateInfo = () => ({ version: candidate.version, size: candidate.size })

  function check(manual = false) {
    if (!enabled || closed || downloading) return
    if (manual) {
      manualCheck = true
      setState('checking')
    }
    if (checking) return checking
    checkAbort = new AbortController()
    const timeout = setTimeout(() => checkAbort.abort(), 15000)
    checking = (async () => {
      try {
        const response = await fetch(latestRelease, {
          credentials: 'omit', cache: 'no-store', redirect: 'error', signal: checkAbort.signal,
          headers: { Accept: 'application/vnd.github+json' },
        })
        if ([403, 429].includes(response.status)) {
          await response.body?.cancel()
          candidate = await findPublicUpdate(fetch, currentVersion, checkAbort.signal)
        } else {
          if (!response.ok) throw new Error('Update check failed')
          candidate = findUpdate(await response.json(), currentVersion)
        }
        if (!candidate) setState('current')
        else if (saved?.digest === candidate.digest) setState('downloaded', updateInfo())
        else setState('available', updateInfo())
      } catch {
        if (manualCheck) setState('check-error')
      } finally {
        clearTimeout(timeout)
        checking = undefined
        manualCheck = false
      }
    })()
    return checking
  }

  function download() {
    if (!candidate || closed || checking || downloading || !['available', 'download-error'].includes(state.phase)) return
    downloading = (async () => {
      let workDir, timeout
      try {
        setState('choosing', updateInfo())
        const target = await saveDialog(candidate.filename)
        if (!target || closed) {
          setState('available', updateInfo())
          return
        }
        if (extname(target).toLowerCase() !== '.zip') throw new Error('Expected ZIP filename')
        workDir = await mkdtemp(join(dirname(target), '.mivi-update-'))
        const partial = join(workDir, 'download')
        downloadAbort = new AbortController()
        const signal = downloadAbort.signal
        timeout = setTimeout(() => downloadAbort.abort(new Error('Update download timed out')), 45000)
        setState('downloading', updateInfo())
        const { body, size: contentLength } = await requestArchive(fetch, candidate.url, signal)
        const size = candidate.size || contentLength
        const hash = createHash('sha256')
        let received = 0
        let lastUpdate = 0
        const progress = new Transform({
          transform(chunk, _encoding, callback) {
            timeout.refresh()
            received += chunk.length
            if (size && received > size) return callback(new Error('Update is larger than expected'))
            hash.update(chunk)
            if (size && Date.now() - lastUpdate >= 250) {
              lastUpdate = Date.now()
              setState('downloading', { ...updateInfo(), progress: Math.min(99, Math.floor(received * 100 / size)) })
            }
            callback(null, chunk)
          },
        })
        await pipeline(body, progress, createWriteStream(partial, { flags: 'wx' }), { signal })
        signal.throwIfAborted()
        if ((size && received !== size) || hash.digest('hex') !== candidate.digest) throw new Error('Update checksum mismatch')
        await rename(partial, target)
        saved = { digest: candidate.digest, path: target }
        setState('downloaded', updateInfo())
      } catch {
        if (downloadAbort?.signal.reason?.name === 'AbortError') setState('available', updateInfo())
        else setState('download-error', updateInfo())
      } finally {
        clearTimeout(timeout)
        downloadAbort = undefined
        if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => {})
        downloading = undefined
      }
    })()
    return downloading
  }

  return {
    status: () => state,
    check,
    download,
    cancel: () => downloadAbort?.abort(),
    reveal: () => { if (saved && state.phase === 'downloaded') reveal(saved.path) },
    async close() {
      closed = true
      checkAbort?.abort()
      downloadAbort?.abort()
      if (downloadAbort) await downloading
    },
  }
}

module.exports = { createGitHubFetch, createUpdater, findUpdate }
