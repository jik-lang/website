import { examples } from './examples.js';
import { indentSelection, highlightC } from './editor.js';

const get = name => document.querySelector(`#playground-${name}`);
const source = get('source');
const highlight = get('highlight');
const lineNumbers = text => Array.from({ length: text.split('\n').length }, (_, index) => index + 1).join('\n');
function paintSource() {
  const code = highlight.querySelector('code');
  if (source.value.length <= 65536) code.innerHTML = highlightJik(source.value) + '\n';
  else code.textContent = source.value + '\n';
  get('source-lines').textContent = lineNumbers(source.value);
  get('source-lines').scrollTop = source.scrollTop;
  highlight.scrollTop = source.scrollTop;
  highlight.scrollLeft = source.scrollLeft;
}
source.addEventListener('scroll', () => { highlight.scrollTop = source.scrollTop; highlight.scrollLeft = source.scrollLeft; get('source-lines').scrollTop = source.scrollTop; });
source.addEventListener('input', paintSource);
let leaveEditor = false;
source.addEventListener('keydown', event => {
  if (event.key === 'Escape') { leaveEditor = true; return; }
  if (event.key !== 'Tab') { leaveEditor = false; return; }
  if (leaveEditor || source.readOnly) { leaveEditor = false; return; }
  event.preventDefault();
  const change = indentSelection(source.value, source.selectionStart, source.selectionEnd, event.shiftKey);
  const top = source.scrollTop, left = source.scrollLeft;
  source.setRangeText(change.text, 0, source.value.length, 'preserve');
  source.setSelectionRange(change.start, change.end);
  source.scrollTop = top; source.scrollLeft = left;
  source.dispatchEvent(new Event('input', { bubbles: true }));
});
source.addEventListener('blur', () => { leaveEditor = false; });
const output = get('output').querySelector('code');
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
  get('result').hidden = c;
  get('c-panel').hidden = get('c-actions').hidden = !c;
  get('show-result').setAttribute('aria-pressed', String(!c));
  get('output-label').setAttribute('aria-pressed', String(c));
  get('placeholder').hidden = Boolean(c ? output.textContent : get('result').textContent);
  get('placeholder').textContent = c ? 'Select Generate C to see the translation.' : 'Select Run to see program output.';
}
get('show-result').onclick = () => showPanel(false);
get('output-label').onclick = () => showPanel(true);

function clearOutput() {
  get('result').textContent = '';
  output.textContent = '';
  get('output-lines').textContent = '';
  get('output').scrollTop = get('output').scrollLeft = 0;
  showPanel(showingC);
  get('copy').disabled = get('download').disabled = true;
  get('copy').textContent = 'Copy C';
}
function reset() {
  clearOutput();
  get('diagnostics').textContent = '';
  get('messages').hidden = true;
}
source.addEventListener('input', () => { edited = true; if (!active) { reset(); setStatus('Ready.', 'ready'); } });
// Fragments stay in the browser; loading an example does not translate it.
const incoming = new URLSearchParams(location.hash.slice(1));
let imported = false;
if (incoming.has('source')) {
  const text = incoming.get('source');
  if (new TextEncoder().encode(text).length <= 65536) {
    source.value = text;
    const homepage = incoming.get('homepage')?.slice(0, 100);
    get('loaded').textContent = homepage
      ? `Loaded from homepage: ${homepage}`
      : `Loaded from Examples: ${incoming.get('filename')?.slice(0, 100) || 'example'}`;
    get('loaded').hidden = false;
    get('example').value = '';
    selectedExample = '';
    imported = true;
  }
}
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
  for (const id of ['run', 'generate', 'example', 'embed']) get(id).disabled = value;
  get('cancel').hidden = !value;
  source.readOnly = value;
}

async function compile(run) {
  if (active || !version) return;
  if (new TextEncoder().encode(source.value).length > 65536) { setStatus('Please keep the source under 64 KiB.', 'error'); return; }
  reset();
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
        get('result').textContent = result.stdout || (result.ok ? 'Program finished without output.' : '');
        result.diagnostics = [translation.diagnostics, result.diagnostics].filter(Boolean).join('\n');
      }
      get('copy').disabled = get('download').disabled = false;
    }
    showPanel(showingC);
    get('diagnostics').textContent = result.diagnostics || '';
    get('messages').hidden = !result.diagnostics;
    if (result.cancelled) setStatus('Cancelled.', 'cancelled');
    else if (!result.ok) setStatus('Failed. See messages below.', 'error');
    else if (run) {
      const compileMs = Math.round(result.runStartedAt - (performance.timeOrigin + started));
      const duration = result.runMs < 1 ? '<1' : Math.round(result.runMs);
      setStatus(`Compiled in ${compileMs} ms. Ran in ${duration} ms.`, 'success');
    } else setStatus(`C generated in ${Math.round(performance.now() - started)} ms.`, 'success');
  } finally { busy(false); }
}
get('generate').onclick = () => compile(false);
get('run').onclick = () => compile(true);

try {
  const response = await fetch(new URL('../assets/playground/versions.json', import.meta.url), { cache: 'no-store' });
  if (!response.ok) throw new Error('Version unavailable');
  const versions = (await response.json()).filter(item => /^v\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(item.release) && item.buildId);
  if (!versions.length) throw new Error('No compilers available');
  version = versions[0];
  get('release').textContent = 'Jik ' + version.release;
  get('release').href = `https://github.com/jik-lang/jik/releases/tag/${version.release}`;
  get('release').hidden = false;
  busy(false);
  setStatus(imported ? 'Example loaded. Select Run or Generate C.' : 'Ready.', 'ready');
} catch {
  version = undefined;
  setStatus('The compiler could not load. Please reload the page and try again.', 'error');
}
