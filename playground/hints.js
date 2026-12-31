import { hintAt, signatureParts } from './completion.js';
import { sourceLimit } from './share.js';

// The source and its highlighting layer use the same unwrapped, fixed-width font.
function metrics(source) {
  const style = getComputedStyle(source);
  const canvas = document.createElement('canvas').getContext('2d');
  canvas.font = style.fontSize + ' ' + style.fontFamily;
  const unit = canvas.measureText('0').width;
  return {
    left: source.offsetLeft + parseFloat(style.paddingLeft) - source.scrollLeft,
    top: source.offsetTop + parseFloat(style.paddingTop) - source.scrollTop,
    height: parseFloat(style.lineHeight),
    width: line => line.split('\t').reduce((width, part, i) =>
      (i ? (Math.floor(width / (4 * unit)) + 1) * 4 * unit : 0) + canvas.measureText(part).width, 0)
  };
}

function pointerOffset(source, x, y) {
  const m = metrics(source);
  const rect = source.parentElement.getBoundingClientRect();
  const lines = source.value.split('\n');
  const row = Math.floor((y - rect.top - m.top) / m.height);
  const line = lines[row];
  if (!line?.includes('::')) return;
  const dx = x - rect.left - m.left;
  for (const match of line.matchAll(/::(\w+)/g)) {
    const start = match.index + 2;
    const end = start + match[1].length;
    if (dx >= m.width(line.slice(0, start)) && dx < m.width(line.slice(0, end))) {
      return lines.slice(0, row).reduce((n, value) => n + value.length + 1, end);
    }
  }
}

export function attachHints(source, index) {
  const popup = document.querySelector('#playground-hints');
  const list = document.querySelector('#playground-options');
  const detail = document.querySelector('#playground-detail');
  let hint, timer, hovering = false, selected = 0;

  function close() {
    clearTimeout(timer);
    hovering = false;
    hint = undefined;
    popup.hidden = true;
    source.removeAttribute('aria-activedescendant');
  }

  function position() {
    if (!hint) return;
    const m = metrics(source);
    const lines = source.value.slice(0, hint.start).split('\n');
    const y = m.top + (lines.length - 1) * m.height;
    if (y < 0 || y >= source.clientHeight) return close();
    const x = m.left + m.width(lines.at(-1));
    popup.style.left = Math.max(4, Math.min(x, source.parentElement.clientWidth - popup.offsetWidth - 5)) + 'px';
    popup.style.maxHeight = '';
    const below = source.clientHeight - y - m.height;
    const above = below < popup.offsetHeight + 6 && y > below;
    popup.style.maxHeight = Math.max(0, (above ? y : below) - 6) + 'px';
    popup.style.top = (above ? y - popup.offsetHeight - 3 : y + m.height + 3) + 'px';
  }

  function select(i) {
    selected = i;
    const symbol = hint.symbol || hint.items[i];
    if (hint.items) {
      const row = list.children[i];
      list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
      row.setAttribute('aria-selected', 'true');
      source.setAttribute('aria-activedescendant', row.id);
      if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
      if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
        list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
    const signature = document.createElement('div');
    const [left, active, right] = signatureParts(symbol.signature, hint.argument);
    signature.append((symbol.throws ? 'throws ' : '') + hint.alias + '::' + left);
    if (active) {
      const strong = document.createElement('strong');
      strong.textContent = active;
      signature.append(strong, right);
    }
    detail.replaceChildren(signature);
    detail.scrollTop = 0;
    if (symbol.doc) detail.append(symbol.doc);
    if (!hint.imported) {
      const note = document.createElement('div');
      note.textContent = 'Add use "jik/' + hint.alias + '" to import this module.';
      detail.append(note);
    }
    position();
  }

  function show(offset = source.selectionStart, mode = 'input') {
    close();
    if (source.readOnly || (mode !== 'hover' && (document.activeElement !== source ||
      source.selectionStart !== source.selectionEnd))) return;
    hint = hintAt(source.value, offset, index, mode);
    if (!hint) return;
    hovering = mode === 'hover';
    list.replaceChildren();
    list.hidden = !hint.items;
    for (const [i, symbol] of (hint.items || []).entries()) {
      const row = document.createElement('div');
      row.id = 'jik-option-' + i;
      row.setAttribute('role', 'option');
      row.textContent = symbol.name + (symbol.kind === 'function' ? '()' : '');
      row.addEventListener('mousemove', () => { if (selected !== i) select(i); });
      row.addEventListener('click', () => accept(i));
      list.append(row);
    }
    popup.hidden = false;
    list.scrollTop = 0;
    select(0);
  }

  function accept(i) {
    const { items, start, end } = hint;
    close();
    source.setSelectionRange(start, end);
    // Browser editing preserves the textarea's undo stack.
    if (!document.execCommand('insertText', false, items[i].name)) {
      source.setRangeText(items[i].name, start, end, 'end');
      source.dispatchEvent(new Event('input', { bubbles: true }));
    }
    show(source.selectionStart, 'inspect');
  }

  popup.addEventListener('mousedown', event => event.preventDefault());
  source.addEventListener('select', () => {
    if (source.selectionStart !== source.selectionEnd) close();
  });
  source.addEventListener('keydown', event => {
    clearTimeout(timer);
    if (event.isComposing) return;
    if (event.ctrlKey && event.code === 'Space') {
      event.preventDefault();
      show();
    } else if (hint && event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (hint?.items && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const n = hint.items.length;
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        select((selected + (event.key === 'ArrowDown' ? 1 : -1) + n) % n);
      } else if (['Enter', 'Tab'].includes(event.key)) {
        event.preventDefault();
        accept(selected);
      }
    }
  }, true);
  source.addEventListener('input', event => event.isComposing ? close() : show());
  source.addEventListener('keyup', event => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) ||
      (!hint?.items && ['ArrowDown', 'ArrowUp'].includes(event.key))) show(source.selectionStart, 'inspect');
  });
  source.addEventListener('click', () => show(source.selectionStart, 'inspect'));
  source.addEventListener('blur', close);
  source.addEventListener('scroll', () => hovering ? close() : position());
  window.addEventListener('resize', close);
  source.addEventListener('mousemove', event => {
    clearTimeout(timer);
    if (hint?.items || event.buttons || source.value.length > sourceLimit) return;
    timer = setTimeout(() => {
      const offset = pointerOffset(source, event.clientX, event.clientY);
      if (offset !== undefined) show(offset, 'hover');
      else if (hovering) close();
    }, 250);
  });
  source.addEventListener('mouseleave', () => {
    clearTimeout(timer);
    if (hovering) close();
  });
  if (document.activeElement === source) show();
}
