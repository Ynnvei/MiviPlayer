const { test } = require('node:test')
const assert = require('node:assert/strict')
const { allowAppleStorage } = require('../electron/apple-permissions.cjs')
test('Apple account iframe can finish storage access inside the official Apple Music site', () => {
  assert.equal(allowAppleStorage('storage-access', 'https://idmsa.apple.com', 'https://music.apple.com/cn/new', 'https://music.apple.com'), true)
  assert.equal(allowAppleStorage('top-level-storage-access', 'https://idmsa.apple.com/appleauth/auth/authorize/signin', 'https://music.apple.com/cn/new'), true)
})
test('storage exception excludes other sites, insecure origins and device permissions', () => {
  for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read']) assert.equal(allowAppleStorage(permission, 'https://idmsa.apple.com', 'https://music.apple.com'), false)
  for (const origin of ['https://apple.com.example.org', 'https://notapple.com', 'http://idmsa.apple.com', '', 'file:///tmp']) assert.equal(allowAppleStorage('storage-access', origin, 'https://music.apple.com'), false)
  assert.equal(allowAppleStorage('storage-access', 'https://idmsa.apple.com', 'https://example.org'), false)
  assert.equal(allowAppleStorage('storage-access', 'https://idmsa.apple.com', 'https://music.apple.com', 'https://example.org'), false)
})
