// Return routing information only. Proxy credentials and URL query strings are never exposed.
function safeProxyRoute(value) {
  return String(value || 'DIRECT').split(';').map(part => {
    const fields = part.trim().split(/\s+/); const type = fields.shift()
    if (type === 'DIRECT') return 'DIRECT'
    if (!['PROXY', 'HTTPS', 'HTTP', 'SOCKS', 'SOCKS4', 'SOCKS5'].includes(type)) return '系统代理'
    try { const url = new URL('http://' + fields.join(' ')); return `${type} ${url.hostname}${url.port ? ':' + url.port : ''}` } catch { return '系统代理' }
  }).join('; ')
}
module.exports = { safeProxyRoute }
