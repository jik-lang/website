const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { findSdk, selectRelease } = require('../scripts/update-playground.cjs');
const releases = ['v0.1.0-beta.10', 'v0.1.0-beta.2'].map(tag_name => ({ tag_name }));

test('Playground finds a nearby activated SDK and respects explicit paths', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jik-sdk-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'jik-lang', 'website');
  const home = path.join(dir, 'home');
  const sdk = path.join(dir, 'emsdk', 'emsdk');
  fs.mkdirSync(path.join(sdk, 'upstream/emscripten'), { recursive: true });
  fs.writeFileSync(path.join(sdk, 'upstream/emscripten/emcc.py'), '');
  assert.throws(() => findSdk(project, home), /EMSDK/);
  fs.writeFileSync(path.join(sdk, '.emscripten'), '');
  assert.equal(findSdk(project, home), sdk);
  assert.throws(() => findSdk(project, home, home), /EMSDK/);
  fs.cpSync(sdk, home, { recursive: true });
  assert.equal(findSdk(project, home, home), home);
});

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
