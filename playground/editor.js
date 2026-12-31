// Ignore comments and quoted delimiters without changing source offsets.
export function codeOnly(text) {
  return text.replace(/\/\/[^\n]*|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/g,
    token => (token.startsWith('//') ? ' ' : token[0]).repeat(token.length));
}

export function newlineEdit(text, start) {
  const before = text.slice(0, start);
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  const code = codeOnly(line).trim();
  let indent = line.match(/^[ \t]*/)[0];
  let from = start;
  let prefix = '';
  // Align closing and branch lines with their block when Enter commits them.
  if (/^(?:end|(?:else|elif|except|case|other)\b.*:)$/.test(code)) {
    const blocks = [];
    for (const previous of codeOnly(before.slice(0, lineStart)).split('\n')) {
      const body = previous.trim();
      if (body === 'end') blocks.pop();
      else if (body.endsWith(':') && !/^(?:else|elif|except|case|other)\b/.test(body)) {
        blocks.push(previous.match(/^[ \t]*/)[0]);
      }
    }
    if (blocks.length) {
      const aligned = blocks.at(-1) + (/^(?:case|other)\b/.test(code) ? '    ' : '');
      if (aligned !== indent) {
        from = lineStart;
        prefix = aligned + line.slice(indent.length);
        indent = aligned;
      }
    }
  }
  if (/[:([{]$/.test(code)) indent += '    ';
  return { from, replacement: prefix + '\n' + indent };
}

// A literal tab already ends at a tab stop. Let native Backspace remove it.
export function backspaceSpaces(text, start, end) {
  if (start !== end || text[start - 1] !== ' ') return 0;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const prefix = text.slice(lineStart, start);
  if (/[^ \t]/.test(prefix)) return 0;
  const spaces = prefix.length - prefix.lastIndexOf('\t') - 1;
  return spaces % 4 || 4;
}

// Return text and selection after indenting/outdenting the selected lines.
export function indentSelection(text, start, end, outdent = false) {
  if (start === end && !outdent) {
    const lineStart = text.slice(0, start).lastIndexOf('\n') + 1;
    const spaces = ' '.repeat(4 - (start - lineStart) % 4);
    return { text: text.slice(0, start) + spaces + text.slice(end), start: start + spaces.length, end: start + spaces.length };
  }
  const edits = selectedLines(text, start, end).map(({ offset }) => {
    const length = outdent ? (text[offset] === '\t' ? 1 : text.slice(offset, offset + 4).match(/^ */)[0].length) : 0;
    return { offset, length, replacement: outdent ? '' : '    ' };
  });
  return applyEdits(text, start, end, edits);
}

export function toggleComments(text, start, end) {
  const lines = selectedLines(text, start, end);
  const targets = lines.filter(line => lines.length === 1 || line.content.trim());
  const uncomment = targets.every(line => line.content.startsWith('//'));
  const edits = targets.map(({ offset, indent, content }) => ({
    offset: offset + indent,
    length: uncomment ? (content.startsWith('// ') ? 3 : 2) : 0,
    replacement: uncomment ? '' : '// '
  }));
  return applyEdits(text, start, end, edits);
}

function selectedLines(text, start, end) {
  const first = text.slice(0, start).lastIndexOf('\n') + 1;
  const last = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const lines = [];
  let offset = first;
  do {
    const next = text.indexOf('\n', offset);
    const line = text.slice(offset, next < 0 ? text.length : next);
    const content = line.trimStart();
    lines.push({ offset, content, indent: line.length - content.length });
    if (next < 0 || next >= last) break;
    offset = next + 1;
  } while (offset <= last);
  return lines;
}

function applyEdits(text, start, end, edits) {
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
