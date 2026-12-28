const assert = require('node:assert/strict');
const test = require('node:test');
const { selectRelease } = require('../scripts/update-playground.cjs');
const releases = ['v0.1.0-beta.10', 'v0.1.0-beta.2'].map(tag_name => ({ tag_name }));

test('Playground selects the newest published release and supports a pinned version', () => {
  const draft = { tag_name: 'v0.1.0-beta.11', draft: true };
  const other = [{ tag_name: 'v0.2.0-alpha.1' }];
  assert.equal(selectRelease([releases[1], draft, releases[0], ...other]).tag_name, releases[0].tag_name);
  const stable = { tag_name: 'v0.1.0' };
  assert.equal(selectRelease([...releases, stable]), stable);
  assert.throws(() => selectRelease(other), /No matching/);
  assert.equal(selectRelease(releases, releases[1].tag_name).tag_name, releases[1].tag_name);
  assert.throws(() => selectRelease(releases, 'v0.0.0-missing'), /No matching/);
  assert.throws(() => selectRelease([{ ...releases[0], tag_name: '../outside' }]), /No matching/);
});
