const { test } = require('node:test')
const assert = require('node:assert/strict')
const { validateAppleAPI } = require('../electron/apple-api-policy.cjs')
test('account-region catalog search and numeric library pagination are permitted', () => {
  assert.deepEqual(validateAppleAPI({ path: '/v1/catalog/tr/search', options: { term: 'Tarkan', types: 'songs', limit: 25 } }).options, { term: 'Tarkan', types: 'songs', limit: 25 })
  assert.equal(validateAppleAPI({ path: '/v1/me/library/songs?offset=100', options: { limit: 100 } }).options.offset, 100)
})
test('cloud writes accept only the required playlist and add-to-library fields', () => {
  const created = validateAppleAPI({ path: '/v1/me/library/playlists', request: { fetchOptions: { method: 'POST', body: JSON.stringify({ attributes: { name: '我的歌单', unrelated: 'ignored' } }) } } })
  assert.deepEqual(JSON.parse(created.request.fetchOptions.body), { attributes: { name: '我的歌单' } })
  assert.equal(validateAppleAPI({ path: '/v1/me/library', options: { 'ids[songs]': '123' }, request: { fetchOptions: { method: 'POST' } } }).request.fetchOptions.method, 'POST')
})
test('unrelated endpoints, origins, mutation methods, and pagination abuse are rejected', () => {
  for (const payload of [{ path: 'https://example.org/v1/me/library/songs' }, { path: '/v1/me/account' }, { path: '/v1/me/library/songs', request: { fetchOptions: { method: 'DELETE' } } }, { path: '/v1/me/library/songs', options: { offset: '-1' } }, { path: '/v1/me/library/songs', options: { authorization: 'not-allowed' } }]) assert.throws(() => validateAppleAPI(payload))
})
