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

test('Backspace moves to the previous four-column stop only in leading spaces', async () => {
  const { backspaceSpaces } = await import('../playground/editor.js');
  for (const [prefix, count] of [['', 0], ['    ', 4], ['     ', 1], ['      ', 2],
    ['        ', 4], ['            ', 4], ['  \t   ', 3], ['\t', 0], ['x    ', 0], ['    x', 0]]) {
    const before = 'func main():\n' + prefix;
    assert.equal(backspaceSpaces(before + 'println()', before.length, before.length), count);
  }
  assert.equal(backspaceSpaces('    abc', 4, 6), 0);
});

test('Enter follows indentation and aligns nested Jik branches and end', async () => {
  const { newlineEdit } = await import('../playground/editor.js');
  function enter(text) {
    const { from, replacement } = newlineEdit(text, text.length);
    return text.slice(0, from) + replacement;
  }
  const block = 'func main():\n    if ready: // check';
  assert.equal(enter(block), block + '\n        ');
  assert.equal(enter(block + '\n        else:'), block + '\n    else:\n        ');
  assert.equal(enter(block + '\n        end'), block + '\n    end\n    ');
  assert.equal(enter('match x:\n    case A:\n        other:'), 'match x:\n    case A:\n    other:\n        ');
  for (const line of ['    // if x:', '    println("http://")', '    RED: "red"', '    x := 1']) {
    assert.equal(enter(line), line + '\n    ');
  }
});

test('toggle comments keeps selection, indentation, empty lines and existing comments', async () => {
  const { toggleComments } = await import('../playground/editor.js');
  const text = '    one\n\n\t// two\nthree';
  const end = text.indexOf('three');
  const change = toggleComments(text, 5, end);
  assert.equal(change.text, '    // one\n\n\t// // two\nthree');
  assert.deepEqual(toggleComments(change.text, change.start, change.end), { text, start: 5, end });
  assert.deepEqual(toggleComments('  //abc', 5, 5), { text: '  abc', start: 3, end: 3 });
  assert.deepEqual(toggleComments('', 0, 0), { text: '// ', start: 3, end: 3 });
});

test('C highlighting escapes markup and preserves the original text', async () => {
  const { highlightC } = await import('../playground/editor.js');
  const html = highlightC('int main() { return 0; } // <script>&\n');
  assert.match(html, /tok-type/);
  assert.match(html, /tok-keyword/);
  assert.match(html, /&lt;script&gt;&amp;/);
  assert.doesNotMatch(html, /<script>/);
});
