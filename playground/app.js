import { examples } from './examples.js';
import { readSharedSource, shareUrl, sourceLimit } from './share.js';
import { backspaceSpaces, indentSelection, highlightC, newlineEdit, toggleComments } from './editor.js';
import { attachHints } from './hints.js';

const get = name => document.querySelector(`#playground-${name}`);
const source = get('source');
const highlight = get('highlight');
const lineNumbers = text => Array.from({ length: text.split('\n').length }, (_, index) => index + 1).join('\n');
function paintSource() {
  const code = highlight.querySelector('code');
  if (source.value.length <= sourceLimit) code.innerHTML = highlightJik(source.value) + '\n';
  else code.textContent = source.value + '\n';
  get('source-lines').textContent = lineNumbers(source.value);
  get('source-lines').scrollTop = source.scrollTop;
  highlight.scrollTop = source.scrollTop;
  highlight.scrollLeft = source.scrollLeft;
}
source.addEventListener('scroll', () => { highlight.scrollTop = source.scrollTop; highlight.scrollLeft = source.scrollLeft; get('source-lines').scrollTop = source.scrollTop; });
source.addEventListener('input', paintSource);
function replaceSource(from, to, replacement) {
  source.setSelectionRange(from, to);
  // Native insertion keeps the edit in the textarea's undo history.
  if (!document.execCommand?.('insertText', false, replacement)) {
    source.setRangeText(replacement, from, to, 'end');
    source.dispatchEvent(new Event('input', { bubbles: true }));
  }
}
source.addEventListener('beforeinput', event => {
  if (!event.cancelable || event.isComposing || source.readOnly) return;
  if (event.inputType === 'deleteContentBackward') {
    const count = backspaceSpaces(source.value, source.selectionStart, source.selectionEnd);
    if (count > 1) {
      event.preventDefault();
      replaceSource(source.selectionStart - count, source.selectionStart, '');
    }
    return;
  }
  if (event.inputType !== 'insertLineBreak') return;
  const { from, replacement } = newlineEdit(source.value, source.selectionStart);
  if (replacement === '\n') return;
  event.preventDefault();
  replaceSource(from, source.selectionEnd, replacement);
});
let leaveEditor = false;
source.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.isComposing || source.readOnly) { leaveEditor = false; return; }
  if (event.key === 'Escape') { leaveEditor = true; return; }
  const comment = (event.ctrlKey || event.metaKey) && !event.altKey && event.key === '/';
  const tab = event.key === 'Tab' && !leaveEditor;
  leaveEditor = false;
  if (!comment && !tab) return;
  event.preventDefault();
  const change = comment ? toggleComments(source.value, source.selectionStart, source.selectionEnd)
    : indentSelection(source.value, source.selectionStart, source.selectionEnd, event.shiftKey);
  if (change.text === source.value) return;
  const top = source.scrollTop, left = source.scrollLeft;
  const direction = source.selectionDirection;
  replaceSource(0, source.value.length, change.text);
  source.setSelectionRange(change.start, change.end, direction);
  source.scrollTop = top; source.scrollLeft = left;
  paintSource();
});
source.addEventListener('blur', () => { leaveEditor = false; });
const output = get('output').querySelector('code');
const resultPanel = get('result');
let compiledSource;

function appendDiagnostics(text) {
  // Keep the compiler's spacing and treat source excerpts as plain text.
  const tokens = /^(?:jik )?(?:error|warning):|^ *--> .+|^ *(?:\d+ *)?\||\^+|: (?:fatal error|error|warning):/gmi;
  let start = 0;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    const span = document.createElement('span');
    span.className = token.includes('-->') ? 'diagnostic-location'
      : token.endsWith('|') ? 'diagnostic-gutter'
      : /warning/i.test(token) ? 'diagnostic-warning' : 'diagnostic-error';
    span.textContent = token;
    resultPanel.append(text.slice(start, match.index), span);
    start = match.index + token.length;
  }
  resultPanel.append(text.slice(start));
}

function displayResult(translation, result, run) {
  const diagnostics = [translation.diagnostics, run && translation.ok && result.diagnostics].filter(Boolean).join('\n');
  if (diagnostics) appendDiagnostics(diagnostics);
  if (run && translation.ok) {
    if (diagnostics && (result.stdout || result.ok)) resultPanel.append('\n\n');
    resultPanel.append(result.stdout || (result.ok ? 'Program finished without output.' : ''));
  }
  if (result.stderr) {
    if (resultPanel.textContent) resultPanel.append('\n');
    resultPanel.append(result.stderr);
  }
  if (result.failure || (!result.ok && !result.cancelled && !diagnostics)) {
    const failure = document.createElement('span');
    failure.className = 'diagnostic-error';
    failure.textContent = result.failure || 'Compilation failed.';
    if (resultPanel.textContent) resultPanel.append('\n');
    resultPanel.append(failure);
  }
  if (result.cancelled) resultPanel.append('Cancelled.');
  showPanel(!run && result.ok);
  resultPanel.scrollTop = result.ok ? 0 : result.stdout ? resultPanel.scrollHeight : 0;
}
get('output').addEventListener('scroll', () => { get('output-lines').scrollTop = get('output').scrollTop; });
const status = get('status');
let version;
let active;
let edited = false;
let selectedExample = 'hello';
for (const [id, example] of Object.entries(examples)) {
  get('example').add(new Option(example.title, id));
}
get('example').value = selectedExample;
source.value = examples[selectedExample].source;
const setStatus = (text, state) => { status.textContent = text; status.dataset.state = state; };
let showingC = false;
function showPanel(c) {
  showingC = c;
  resultPanel.hidden = c;
  get('c-panel').hidden = get('c-actions').hidden = !c;
  get('show-result').setAttribute('aria-pressed', String(!c));
  get('output-label').setAttribute('aria-pressed', String(c));
  get('placeholder').hidden = Boolean(c ? output.textContent : resultPanel.textContent);
  get('placeholder').textContent = c ? 'Select Generate C to see the translation.' : 'Select Run to see program output.';
}
get('show-result').onclick = () => showPanel(false);
get('output-label').onclick = () => showPanel(true);

function clearOutput() {
  resultPanel.textContent = '';
  compiledSource = undefined;
  get('outdated').hidden = true;
  output.textContent = '';
  get('output-lines').textContent = '';
  get('output').scrollTop = get('output').scrollLeft = 0;
  showPanel(showingC);
  get('copy').disabled = get('download').disabled = true;
  get('copy').textContent = 'Copy C';
}
function reset() {
  get('link').hidden = true;
  clearOutput();
}
source.addEventListener('input', () => {
  edited = true;
  get('link').hidden = true;
  get('outdated').hidden = compiledSource === undefined || source.value === compiledSource;
  if (!active) setStatus('Ready.', 'ready');
});
// Fragments stay in the browser; loading an example does not translate it.
const incoming = new URLSearchParams(location.hash.slice(1));
const shared = incoming.has('code');
let imported = false;
let importError = '';
if (shared || incoming.has('source')) {
  source.readOnly = true;
  try {
    const text = shared ? await readSharedSource(incoming.get('code')) : incoming.get('source');
    if (new TextEncoder().encode(text).length > sourceLimit) throw new RangeError();
    source.value = text;
    const homepage = incoming.get('homepage')?.slice(0, 100);
    get('loaded').textContent = shared ? 'Shared code' : homepage
      ? `Loaded from homepage: ${homepage}`
      : `Loaded from Examples: ${incoming.get('filename')?.slice(0, 100) || 'example'}`;
    get('loaded').hidden = false;
    get('example').value = '';
    selectedExample = '';
    imported = true;
  } catch {
    importError = shared && !window.DecompressionStream
      ? 'This browser cannot decompress shared links.'
      : 'Could not open the link. It may be incomplete, invalid or over 64 KiB.';
  } finally {
    source.readOnly = false;
  }
}
// Pasting a link into an already open playground can change only the fragment.
window.addEventListener('hashchange', event => {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!params.has('code') && !params.has('source')) return;
  if (edited && !confirm('Replace your code with the linked program?')) {
    history.replaceState(null, '', event.oldURL);
    return;
  }
  location.reload();
});
paintSource();
get('example').addEventListener('change', () => {
  if (!get('example').value) return;
  if (edited && !confirm('Replace your code with this example?')) { get('example').value = selectedExample; return; }
  selectedExample = get('example').value;
  source.value = examples[selectedExample].source;
  source.scrollTop = source.scrollLeft = 0;
  get('loaded').hidden = true;
  paintSource();
  edited = false;
  reset();
  setStatus('Ready.', 'ready');
});
function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
get('save').onclick = () => download('main.jik', source.value);
const share = get('share');
share.onclick = async () => {
  const snapshot = source.value;
  const link = get('link');
  link.hidden = true;
  share.disabled = true;
  try {
    const url = await shareUrl(location.href, snapshot, version.release);
    const copied = await copyToClipboard(url);
    if (active || source.value !== snapshot) return;
    const warning = url.length > 2000 ? ' Some apps may truncate this long link. You can also send the .jik file.' : '';
    if (!copied) {
      link.value = url;
      link.hidden = false;
      link.focus();
      link.select();
    }
    setStatus((copied ? 'Link copied!' : 'Copy the selected link manually.') + warning, copied ? 'success' : 'error');
  } catch (error) {
    setStatus(error instanceof RangeError ? 'Please keep the source within 64 KiB.'
      : 'Could not create a link. Use Save .jik to share the file.', 'error');
  } finally {
    share.disabled = Boolean(active);
  }
};
get('download').onclick = () => download('main.c', output.textContent);
get('copy').onclick = async () => {
  const copied = await copyToClipboard(output.textContent);
  get('copy').textContent = copied ? 'Copied' : 'Copy failed';
  setStatus(copied ? 'C copied to the clipboard.' : 'Could not copy. Select the C output to copy it manually.', copied ? 'success' : 'error');
};
get('cancel').onclick = () => active?.();
get('embed').addEventListener('change', () => { reset(); setStatus('Ready.', 'ready'); });
function work(script, data, seconds, options) {
  return new Promise(resolve => {
    let worker, timer;
    function finish(result) {
      clearTimeout(timer);
      worker?.terminate();
      active = undefined;
      resolve(result);
    }
    function limit(seconds) {
      clearTimeout(timer);
      timer = setTimeout(() => finish({ diagnostics: 'Timed out after ' + seconds + ' seconds.' }), seconds * 1000);
    }
    try {
      worker = new Worker(new URL(script, import.meta.url), options);
      limit(seconds);
      active = () => finish({ cancelled: true });
      worker.onmessage = ({ data }) => {
        if (!data.phase) return finish(data);
        setStatus(data.phase, 'running');
        if (data.executing) limit(5);
      };
      worker.onerror = event => finish({ diagnostics: event.message || 'Could not load the compiler tools.' });
      worker.postMessage(data);
    } catch (error) { finish({ diagnostics: String(error) }); }
  });
}

function busy(value) {
  for (const id of ['run', 'generate', 'example', 'embed', 'share']) get(id).disabled = value;
  get('cancel').hidden = !value;
  source.readOnly = value;
}

async function compile(run) {
  if (active || !version) return;
  if (new TextEncoder().encode(source.value).length > sourceLimit) { setStatus('Please keep the source within 64 KiB.', 'error'); return; }
  reset();
  compiledSource = source.value;
  showPanel(!run);
  busy(true);
  setStatus('Generating C...', 'running');
  const started = performance.now();
  try {
    const translation = await work('./worker.js', { source: source.value, version, run, embedCore: get('embed').checked }, 30);
    let result = translation;
    if (translation.ok) {
      output.innerHTML = highlightC(translation.c);
      get('output-lines').textContent = lineNumbers(translation.c);
      get('output-lines').scrollTop = 0;
      showPanel(showingC);
      if (run) {
        setStatus('Loading browser compiler tools...', 'running');
        result = await work('./runner.js', { c: translation.c, core: translation.core }, 90, { type: 'module' });
      }
      get('copy').disabled = get('download').disabled = false;
    }
    displayResult(translation, result, run);
    if (result.cancelled) setStatus('Cancelled.', 'cancelled');
    else if (!result.ok) setStatus(translation.ok ? 'Run failed.' : 'Compilation failed.', 'error');
    else if (run) {
      const compileMs = Math.round(result.runStartedAt - (performance.timeOrigin + started));
      const duration = result.runMs < 1 ? '<1' : Math.round(result.runMs);
      setStatus(`Compiled in ${compileMs} ms. Ran in ${duration} ms.`, 'success');
    } else {
      const notice = translation.diagnostics ? ' See Output for compiler messages.' : '';
      setStatus(`C generated in ${Math.round(performance.now() - started)} ms.` + notice, 'success');
    }
  } finally { busy(false); }
}
get('generate').onclick = () => compile(false);
get('run').onclick = () => compile(true);

try {
  const response = await fetch(new URL('../assets/playground/versions.json', import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error('Version unavailable');
  const versions = (await response.json()).filter(item => /^v\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(item.release) && item.buildId);
  if (!versions.length) throw new Error('No compilers available');
  const requested = shared && imported && incoming.get('v');
  version = versions.find(item => item.release === requested) || versions[0];
  if (requested && version.release !== requested) {
    get('loaded').textContent = 'Shared code uses an unavailable compiler. Using Jik ' + version.release + ' instead.';
  }
  get('release').textContent = 'Jik ' + version.release;
  get('release').href = `https://github.com/jik-lang/jik/releases/tag/${version.release}`;
  get('release').hidden = false;
  fetch(new URL(`../assets/playground/${version.release}/stdlib-index.json?v=${encodeURIComponent(version.buildId)}`, import.meta.url))
    .then(response => response.json())
    .then(index => attachHints(source, index))
    .catch(error => console.warn('Playground suggestions unavailable', error));
  busy(false);
  if (importError) setStatus(importError, 'error');
  else if (shared) setStatus('Shared code loaded. Select Run or Generate C.', 'ready');
  else setStatus(imported ? 'Example loaded. Select Run or Generate C.' : 'Ready.', 'ready');
} catch {
  version = undefined;
  setStatus('The compiler could not load. Please reload the page and try again.', 'error');
}
