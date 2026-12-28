// Return text and selection after indenting/outdenting the selected lines.
export function indentSelection(text, start, end, outdent = false) {
  if (start === end && !outdent) {
    const lineStart = text.slice(0, start).lastIndexOf('\n') + 1;
    const spaces = ' '.repeat(4 - (start - lineStart) % 4);
    return { text: text.slice(0, start) + spaces + text.slice(end), start: start + spaces.length, end: start + spaces.length };
  }
  const first = text.slice(0, start).lastIndexOf('\n') + 1;
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const edits = [];
  let offset = first;
  do {
    const length = outdent ? (text[offset] === '\t' ? 1 : (text.slice(offset).match(/^ {0,4}/)[0].length)) : 0;
    edits.push({ offset, length, replacement: outdent ? '' : '    ' });
    const next = text.indexOf('\n', offset);
    if (next < 0 || next >= last) break;
    offset = next + 1;
  } while (offset <= last);
  const map = position => position + edits.reduce((delta, edit) => {
    if (edit.offset > position) return delta;
    return delta + edit.replacement.length - Math.min(edit.length, position - edit.offset);
  }, 0);
  let result = text;
  for (const edit of edits.toReversed()) result = result.slice(0, edit.offset) + edit.replacement + result.slice(edit.offset + edit.length);
  return { text: result, start: map(start), end: map(end) };
}

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function highlightC(text) {
  if (text.length > 1024 * 1024) return escape(text);
  return text.replace(/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|^[ \t]*#[^\n]*|\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?)\b|\b[A-Za-z_]\w*\b|[<>&]/gm, token => {
    let kind;
    if (token.startsWith('//') || token.startsWith('/*')) kind = 'comment';
    else if (/^["']/.test(token)) kind = 'string';
    else if (/^[ \t]*#/.test(token)) kind = 'annotation';
    else if (/^\d/.test(token)) kind = 'number';
    else if (/^(?:return|if|else|for|while|do|switch|case|default|break|continue|typedef|struct|enum|union|sizeof|const|static|extern|inline|NULL|true|false)$/.test(token)) kind = 'keyword';
    else if (/^(?:void|char|int|long|short|float|double|signed|unsigned|bool|size_t|u?int\d+_t|Jik\w*)$/.test(token)) kind = 'type';
    return kind ? `<span class="tok-${kind}">${escape(token)}</span>` : escape(token);
  });
}
