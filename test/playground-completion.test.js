const test = require('node:test');
const assert = require('node:assert/strict');
const versions = require('../assets/playground/versions.json');
const load = release => require('../assets/playground/' + release + '/stdlib-index.json');
const index = load('v0.1.0-beta.4');

test('each Playground release has its own completion data', async () => {
  const { hintAt } = await import('../playground/completion.js');
  for (const { release } of versions) {
    const data = load(release);
    const hint = hintAt('string::', 8, data);
    assert.ok(hint.items.some(item => item.name === 'slice'));
    assert.equal(hint.imported, false);
  }
  assert.equal(hintAt('utf8::', 6, load('v0.1.0-beta.3')), undefined);
});

test('completions resolve aliases, filter public names and replace the whole identifier', async () => {
  const { hintAt } = await import('../playground/completion.js');
  const text = 'use "jik/utf8" as u\nu::slice';
  const hint = hintAt(text, text.length - 3, index);
  assert.deepEqual(hint.items.map(item => item.name), ['slice']);
  assert.ok(hint.imported);
  assert.equal(text.slice(hint.start, hint.end), 'slice');
  assert.equal(hintAt(text, text.length - 2, index, 'hover').symbol.name, 'slice');
  assert.equal(hintAt('fs::', 4, index).items.some(item => item.name.startsWith('_')), false);
  for (const input of ['// math::', 'println("math::', 'missing::', 'constructor::']) {
    assert.equal(hintAt(input, input.length, index), undefined);
  }
});

test('signature help tracks nested calls, delimiters, strings and comments', async () => {
  const { hintAt, signatureParts } = await import('../playground/completion.js');
  const at = text => hintAt(text, text.length, index);
  const input = 'utf8::slice(utf8::from_string("a,b")!, // ,\n    arr[f(1,2)], ';
  const hint = at(input);
  assert.equal(hint.symbol.name, 'slice');
  assert.equal(signatureParts(hint.symbol.signature, hint.argument)[1].trim(), 'stop: int');
  assert.equal(at(input + 'utf8::from_string(').symbol.throws, true);
  assert.equal(at(input + '4)'), undefined);
});
