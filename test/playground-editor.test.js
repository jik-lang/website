const test = require('node:test');
const assert = require('node:assert/strict');

test('Tab uses four-space stops, block indentation round trips, and outdent handles tabs', async () => {
  const { indentSelection } = await import('../playground/editor.js');
  assert.deepEqual(indentSelection('abc', 1, 1), { text: 'a   bc', start: 4, end: 4 });
  const text = 'one\n    two\nthree';
  const indented = indentSelection(text, 0, 12);
  assert.equal(indented.text, '    one\n        two\nthree');
  const restored = indentSelection(indented.text, indented.start, indented.end, true);
  assert.equal(restored.text, text);
  assert.equal(indentSelection('\ttext', 1, 1, true).text, 'text');
  assert.equal(indentSelection('\ntext', 0, 0).text, '    \ntext');
});

test('C highlighting escapes markup and preserves the original text', async () => {
  const { highlightC } = await import('../playground/editor.js');
  const html = highlightC('int main() { return 0; } // <script>&\n');
  assert.match(html, /tok-type/);
  assert.match(html, /tok-keyword/);
  assert.match(html, /&lt;script&gt;&amp;/);
  assert.doesNotMatch(html, /<script>/);
});
