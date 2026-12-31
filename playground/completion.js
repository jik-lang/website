import { sourceLimit } from './share.js';

function moduleAt(text, alias, index) {
  const match = [...text.matchAll(/^[ \t]*use[ \t]+"jik\/(\w+)"(?:[ \t]+as[ \t]+(\w+))?/gm)]
    .find(([, name, rename]) => (rename || name) === alias);
  const name = match?.[1] || alias;
  if (!Object.hasOwn(index, name)) return;
  return { alias, symbols: index[name].symbols, imported: Boolean(match) };
}

// Preserve offsets and delimiters outside literals. Commas in strings, vectors
// and nested calls must not advance the enclosing function's argument number.
function codeOnly(text) {
  return text.replace(/\/\/[^\n]*|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?/g, token => ' '.repeat(token.length));
}

function activeCall(code) {
  const stack = [];
  for (const token of code.matchAll(/(?:\b([A-Za-z_]\w*)::(\w+)[ \t]*)?\(|[)\[\]{},]/g)) {
    const [, alias, name] = token;
    const ch = token[0].at(-1);
    if ('([{'.includes(ch)) stack.push({ alias, name, argument: 0 });
    else if (ch !== ',') stack.pop();
    else if (stack.length) stack.at(-1).argument++;
  }
  return stack.findLast(frame => frame.alias);
}

export function hintAt(text, offset, index, mode = 'input') {
  if (text.length > sourceLimit) return;
  const before = text.slice(0, offset);
  const code = codeOnly(before);
  const after = text.slice(offset).match(/^\w*/)[0];
  const member = code.match(/\b([A-Za-z_]\w*)::(\w*)$/);
  if (member) {
    const [, alias, prefix] = member;
    const mod = moduleAt(text, alias, index);
    if (!mod) return;
    const start = offset - prefix.length;
    const symbols = mod.symbols.filter(s => !s.name.startsWith('_'));
    if (mode === 'hover' || (mode === 'inspect' && (prefix || after))) {
      const symbol = symbols.find(s => s.name === prefix + after);
      if (symbol) return { ...mod, symbol, start };
      if (mode === 'hover') return;
    }
    const items = symbols.filter(s => s.name.startsWith(prefix)).sort((a, b) =>
      Number(b.kind === 'function') - Number(a.kind === 'function') || a.name.localeCompare(b.name));
    if (items.length) return { ...mod, items, start, end: offset + after.length };
  }
  if (mode === 'hover') return;
  const call = activeCall(code);
  if (!call) return;
  const mod = moduleAt(text, call.alias, index);
  const symbol = mod?.symbols.find(s => s.name === call.name && s.kind === 'function');
  if (symbol) return { ...mod, symbol, start: offset, argument: call.argument };
}

export function signatureParts(signature, argument) {
  if (argument === undefined) return [signature];
  const open = signature.indexOf('(');
  const close = signature.lastIndexOf(')');
  let depth = 0, start = open + 1;
  for (let i = start; i <= close; i++) {
    if (signature[i] === '[') depth++;
    if (signature[i] === ']') depth--;
    if (i === close || (signature[i] === ',' && !depth)) {
      if (argument-- === 0) return [signature.slice(0, start), signature.slice(start, i), signature.slice(i)];
      start = i + 1;
    }
  }
  return [signature];
}
