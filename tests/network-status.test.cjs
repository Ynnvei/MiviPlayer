const { test } = require('node:test')
const assert = require('node:assert/strict')
const { safeProxyRoute } = require('../electron/network-status.cjs')
test('network diagnostics strip credentials from proxy routes', () => {
  assert.equal(safeProxyRoute('PROXY username:password@127.0.0.1:7890; DIRECT'), 'PROXY 127.0.0.1:7890; DIRECT')
  assert.equal(safeProxyRoute('SOCKS5 [::1]:1080'), 'SOCKS5 [::1]:1080')
  assert.equal(safeProxyRoute('DIRECT'), 'DIRECT')
})
