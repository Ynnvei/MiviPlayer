const test = require('node:test');
const assert = require('node:assert/strict');
const read = require('../electron/client/playlist-artwork.cjs');

test('uploaded playlist artwork can be read from the Apple artwork hosts without credentials', async () => {
  const source = 'https://store-033.blobstore.apple.com/fixture.jpg';
  const bytes = Uint8Array.from([11, 20, 33]);
  const downloaded = await read(source, async (url, options) => {
    assert.equal(url, source);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } });
  });
  assert.deepEqual(downloaded, { type: 'image/jpeg', bytes });
  await read('https://store-033.blobstore.apple.com.other.test/image/fixture.jpg', () => assert.fail('Unexpected request'));
  const html = await read(source, async () => new Response('fake image', { headers: { 'content-type': 'text/html' } }));
  assert.equal(html, undefined);
});
