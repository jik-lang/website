const test = require('node:test');
const assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const sharing = import('../playground/share.js');
const page = 'https://jik-lang.org/playground.html';

test('share links replace old parameters and preserve UTF-8 source and release', async () => {
  const { shareUrl, readSharedSource, sourceLimit } = await sharing;
  for (const source of ['', '\uFEFF// Živio 🌍 # & + %\n', 'é'.repeat(sourceLimit / 2)]) {
    const url = new URL(await shareUrl(page + '?old=1#source=old', source, 'v1.0.0'));
    assert.equal(url.href.split('#')[0], page);
    assert.match(url.hash, /^#v=v1\.0\.0&code=[A-Za-z0-9_-]+$/);
    const code = new URLSearchParams(url.hash.slice(1)).get('code');
    assert.equal(await readSharedSource(code), source);
    await assert.rejects(readSharedSource(code.slice(0, -4)));
  }
});

test('reject invalid links and enforce the byte limit before and after compression', async () => {
  const { shareUrl, readSharedSource, sourceLimit } = await sharing;
  const large = 'é'.repeat(sourceLimit / 2) + '!';
  await assert.rejects(shareUrl(page, large, 'v1.0.0'), RangeError);
  await assert.rejects(readSharedSource(gzipSync(large).toString('base64url')), RangeError);
  for (const code of ['', '!', 'bad', 'A'.repeat(90001), gzipSync(Buffer.of(255)).toString('base64url')]) {
    await assert.rejects(readSharedSource(code));
  }
});
