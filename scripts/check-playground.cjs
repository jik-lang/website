const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const serve = require('./preview-site.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  const deadline = setTimeout(() => { console.error('Browser check exceeded two minutes.'); process.exit(1); }, 120000);
  deadline.unref();
  const browserPath = process.env.PREVIEW_BROWSER;
  if (!browserPath) throw new Error('Set PREVIEW_BROWSER to a Chrome or Edge executable.');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jik-preview-browser-'));
  const server = serve(0);
  await new Promise(resolve => server.once('listening', resolve));
  const browser = spawn(browserPath, ['--headless=new', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let socket;
  try {
    const activePort = path.join(profile, 'DevToolsActivePort');
    for (let attempt = 0; !fs.existsSync(activePort) && attempt < 150; attempt++) await delay(200);
    const port = fs.readFileSync(activePort, 'utf8').split('\n')[0];
    const url = `http://127.0.0.1:${server.address().port}/playground.html`;
    console.log('Browser started; opening preview.');
    const target = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT', signal: AbortSignal.timeout(10000) }).then(response => response.json());
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0;
    const pending = new Map();
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const resolve = pending.get(message.id);
        pending.delete(message.id);
        resolve(message);
      }
    };
    const send = (method, params = {}) => new Promise(resolve => {
      pending.set(++id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = expression => send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 90000 });
    for (let attempt = 0; attempt < 100; attempt++) {
      const ready = await evaluate('document.querySelector("#playground-status")?.dataset.state === "ready"');
      if (ready.result?.result?.value) break;
      await delay(100);
    }
    const cases = require('../test/fixtures/playground-cases.json');
    const check = await evaluate(`(async () => {
      const get = name => document.querySelector('#playground-' + name);
      const cases = ${JSON.stringify([...cases, cases[0]])};
      const results = [];
      const [latest] = await (await fetch('assets/playground/versions.json')).json();
      results.push({ name: 'Latest release displayed', pass: !get('version') &&
        get('release').textContent === 'Jik ' + latest.release && get('release').href.endsWith('/' + latest.release) });
      const page = new DOMParser().parseFromString(await (await fetch('examples.html')).text(), 'text/html');
      const picker = get('example');
      const outputs = {
        hello: 'Hello, world!', functions: '20 C = 68 F', vectors: 'passing count: 3',
        variants: 'key: Key.ENTER', tables: 'red for 30 seconds', regions_basic: 'local scratch:',
        error_handling: 'rejected count: -1', fib: 'fib_iter:'
      };
      const ids = Array.from(picker.options, option => option.value).filter(Boolean);
      results.push({ name: 'Eight starters in order with Hello World selected',
        pass: ids.join() === Object.keys(outputs).join() && picker.value === 'hello' });
      for (const [name, expected] of Object.entries(outputs)) {
        if (name !== 'hello') {
          picker.value = name;
          picker.dispatchEvent(new Event('change'));
        }
        const original = page.getElementById(name).querySelector('code.language-jik').textContent;
        results.push({ name: 'Load ' + name + ' from Examples', pass: get('source').value === original &&
          !get('output').textContent && !get('result').textContent && get('status').dataset.state === 'ready' });
        get('embed').checked = name === 'functions';
        get('run').click();
        while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
        const ran = !get('result').hidden && get('result').textContent.includes(expected);
        const timing = get('status').textContent;
        results.push({ name: 'Separate timings for ' + name + ' — ' + timing,
          pass: /^Compiled in [0-9]+ ms[.] Ran in (<1|[1-9][0-9]*) ms[.]$/.test(timing) });
        get('output-label').click();
        results.push({ name: 'Run ' + name, pass: ran && !get('c-panel').hidden && !!get('output').textContent && !get('copy').disabled,
          output: get('result').textContent });
      }
      for (const item of cases) {
        get('source').value = item.source;
        get('source').dispatchEvent(new Event('input'));
        get('generate').click();
        while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
        const panel = get('result');
        results.push({ name: item.name, pass: get('outdated').hidden &&
          get('status').dataset.state === (item.ok ? 'success' : 'error') &&
          (item.ok ? panel.hidden && get('output').textContent.includes(item.output) && !get('copy').disabled
            : !panel.hidden && !get('output').textContent && !!panel.querySelector('.diagnostic-error') &&
              !!panel.querySelector('.diagnostic-location')) });
        if (!item.ok) {
          const previous = panel.textContent;
          get('source').value += ' ';
          get('source').dispatchEvent(new Event('input'));
          results.push({ name: item.name + ' remains visible while editing',
            pass: !get('outdated').hidden && panel.textContent === previous && !panel.hidden });
        }
      }
      get('source').value = 'func main():\\n    while true:\\n        println("output")\\n    end\\nend';
      get('source').dispatchEvent(new Event('input'));
      get('run').click();
      while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
      results.push({ name: 'Run output limit', pass: get('result').textContent.startsWith('output') &&
        get('result').textContent.includes('Output limit') && !get('result').hidden &&
        get('status').dataset.state === 'error' && !get('copy').disabled });
      get('source').value = 'func main():\\n    while true:\\n        x := 1\\n    end\\nend';
      get('source').dispatchEvent(new Event('input'));
      get('run').click();
      while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
      results.push({ name: 'Run timeout', pass: get('result').textContent.includes('Timed out after 5 seconds') &&
        !get('run').disabled, diagnostics: get('result').textContent });
      get('generate').click(); get('cancel').click();
      while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
      results.push({ name: 'Cancel', pass: get('status').dataset.state === 'cancelled' && !get('generate').disabled });
      get('source').value = 'x'.repeat(65537); get('source').dispatchEvent(new Event('input')); get('generate').click();
      results.push({ name: 'Input size limit', pass: get('status').textContent.includes('64 KiB') });
      return results;
    })()`);
    assert.equal(check.result.exceptionDetails, undefined, JSON.stringify(check));
    for (const result of check.result.result.value) { assert.ok(result.pass, JSON.stringify(result)); console.log('BROWSER PASS: ' + result.name); }
    const suggestions = await evaluate(`(() => {
      const get = name => document.querySelector('#playground-' + name);
      const source = get('source');
      source.focus();
      source.value = 'use "jik/string" as s\\ns::';
      source.dispatchEvent(new Event('input'));
      const options = get('options');
      const first = source.getAttribute('aria-activedescendant');
      if (options.children.length < 2 || get('hints').hidden || !first) return 'missing suggestions';
      const key = value => source.dispatchEvent(new KeyboardEvent('keydown', { key: value, cancelable: true }));
      key('ArrowDown');
      if (first === source.getAttribute('aria-activedescendant')) return 'navigation';
      source.value += 'sli';
      source.dispatchEvent(new Event('input'));
      if (!get('detail').textContent.includes('s::slice(')) return 'signature';
      key('Tab');
      if (!source.value.endsWith('s::slice')) return 'insert';
      source.value += '("a,b", ';
      source.dispatchEvent(new Event('input'));
      if (!get('detail').querySelector('strong')?.textContent.includes('from: int')) return 'argument';
      key('Escape');
      if (!get('hints').hidden) return 'dismiss';
      source.value = 'math::';
      source.dispatchEvent(new Event('input'));
      const option = options.firstElementChild;
      const name = option.textContent.replace('()', '');
      option.click();
      return source.value === 'math::' + name && get('detail').textContent.includes('jik/math');
    })()`);
    assert.equal(suggestions.result.result.value, true, 'Completion check: ' + suggestions.result.result.value);
    console.log('BROWSER PASS: standard library completions, keyboard, click and signature help');
    const editor = await evaluate(`(() => {
      const source = document.querySelector('#playground-source');
      source.value = ${JSON.stringify(cases[0].source)};
      source.dispatchEvent(new Event('input'));
      source.focus(); source.setSelectionRange(0, 0);
      const spans = document.querySelectorAll('#playground-highlight .tok-keyword, #playground-highlight .tok-string');
      return spans.length >= 2 && document.querySelector('#playground-highlight').textContent === source.value + '\\n';
    })()`);
    assert.equal(editor.result.result.value, true, 'Jik must highlight without changing text');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const tab = await evaluate('document.querySelector("#playground-source").value.startsWith("    func")');
    assert.equal(tab.result.result.value, true, 'Tab must indent');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 });
    const outdent = await evaluate('document.querySelector("#playground-source").value.startsWith("func")');
    assert.equal(outdent.result.result.value, true, 'Shift+Tab must outdent');
    await evaluate('document.querySelector("#playground-source").setSelectionRange(12, 12)');
    const press = async key => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: key.key, code: key.code });
    };
    await press({ key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    const readSource = async () => (await evaluate('document.querySelector("#playground-source").value')).result.result.value;
    const indented = cases[0].source.replace('\n', '\n    \n');
    assert.equal(await readSource(), indented);
    await evaluate('document.querySelector("#playground-source").select()');
    const slash = { key: '/', code: 'Slash', modifiers: 2, windowsVirtualKeyCode: 191 };
    await press(slash);
    assert.ok((await readSource()).startsWith('// func main():\n    \n    // println'));
    await press(slash);
    assert.equal(await readSource(), indented);
    console.log('BROWSER PASS: Enter indentation and Ctrl+/ comment toggle');
    const backspace = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 };
    const lineStart = indented.indexOf('\n') + 1;
    const caret = lineStart + 4;
    await evaluate(`document.querySelector("#playground-source").setSelectionRange(${caret}, ${caret})`);
    await press(backspace);
    assert.equal(await readSource(), indented.slice(0, lineStart) + indented.slice(caret));
    await press(backspace);
    assert.equal(await readSource(), cases[0].source);
    console.log('BROWSER PASS: Backspace removes auto-indent then the newline');
    const cHighlight = await evaluate(`(async () => {
      document.querySelector('#playground-generate').click();
      while (document.querySelector('#playground-status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
      return Boolean(document.querySelector('#playground-output .tok-keyword')) && document.querySelector('#playground-output').textContent.includes('Hello, world!');
    })()`);
    assert.equal(cHighlight.result.result.value, true, 'C must highlight without changing text');
    console.log('BROWSER PASS: editor Tab/Shift+Tab and Jik/C highlighting');
    const embedded = await evaluate(`(async () => {
      const get = name => document.querySelector('#playground-' + name);
      get('embed').click();
      const cleared = !get('output').textContent;
      get('generate').click();
      while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
      const c = get('output').textContent;
      const success = get('status').dataset.state === 'success' && c.includes('void\\njik_die(') && !c.includes('#include "core.h"');
      get('embed').click();
      get('generate').click();
      while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
      return cleared && success && get('output').textContent.includes('#include "core.h"');
    })()`);
    assert.equal(embedded.result.result.value, true, 'Embed support library must work, clear stale output, and switch back');
    console.log('BROWSER PASS: embed support library on/off');
    const lines = await evaluate(`(() => {
      const source = document.querySelector('#playground-source');
      const output = document.querySelector('#playground-output');
      const sourceLines = document.querySelector('#playground-source-lines');
      const outputLines = document.querySelector('#playground-output-lines');
      const outputCount = outputLines.textContent.split('\\n').length === output.textContent.split('\\n').length;
      source.value = Array.from({ length: 120 }, (_, i) => '// line ' + i).join('\\n');
      source.dispatchEvent(new Event('input'));
      source.scrollTop = 240;
      source.dispatchEvent(new Event('scroll'));
      return outputCount && sourceLines.textContent.split('\\n').length === 120 && sourceLines.scrollTop === source.scrollTop && source.scrollTop > 0 && !!output.textContent && !document.querySelector('#playground-outdated').hidden;
    })()`);
    assert.equal(lines.result.result.value, true, 'Line numbers must count lines, follow scrolling, and stay separate from code');
    console.log('BROWSER PASS: line numbers and scroll synchronization');
    for (const width of [1440, 390]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width === 390 });
      const layout = await evaluate(`Array.from(document.querySelectorAll('.playground-editors > .playground-panel'),
        panel => ({ width: panel.offsetWidth, top: panel.offsetTop }))`);
      const [source, output] = layout.result.result.value;
      assert.equal(source.width, output.width, 'Playground panels must have equal widths');
      assert.equal(source.top === output.top, width === 1440, 'Panels should stack only on narrow screens');
    }
    const mobile = await evaluate('document.documentElement.scrollWidth <= window.innerWidth');
    assert.equal(mobile.result.result.value, true, 'Playground must not overflow on a narrow screen');
    console.log('BROWSER PASS: narrow layout');
    const hints = await evaluate(`(async () => {
      const get = name => document.querySelector('#playground-' + name);
      const source = get('source');
      source.focus();
      source.value = 'use "jik/string"\\nstring::slice("abc", 0, 1)';
      source.scrollTop = 0;
      source.dispatchEvent(new Event('input'));
      // Let the viewport resize finish before starting the hover delay.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const box = source.getBoundingClientRect();
      const style = getComputedStyle(source);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = style.fontSize + ' ' + style.fontFamily;
      source.dispatchEvent(new MouseEvent('mousemove', {
        clientX: box.left + parseFloat(style.paddingLeft) + ctx.measureText('string::sl').width,
        clientY: box.top + parseFloat(style.paddingTop) + 1.5 * parseFloat(style.lineHeight)
      }));
      await new Promise(resolve => setTimeout(resolve, 400));
      if (get('hints').hidden || !get('detail').textContent.includes('string::slice(')) return 'hover';
      source.value = '\\n'.repeat(10) + 'string::';
      source.dispatchEvent(new Event('input'));
      const popup = get('hints').getBoundingClientRect();
      return popup.width > 0 && popup.left >= 0 && popup.right <= innerWidth &&
        popup.top >= box.top && popup.bottom <= box.bottom && get('options').clientHeight > 0;
    })()`);
    assert.equal(hints.result.result.value, true, 'Signature hover and narrow completion menu');
    console.log('BROWSER PASS: signature hover and narrow completion menu');
    const controlsFit = await evaluate(`(() => {
      const button = document.querySelector('#playground-download').getBoundingClientRect();
      const panel = document.querySelector('#playground-output').closest('.playground-panel').getBoundingClientRect();
      return button.right <= panel.right && button.left >= panel.left;
    })()`);
    assert.equal(controlsFit.result.result.value, true, 'Output toolbar must fit inside its panel');
    const hiddenCancel = await evaluate('getComputedStyle(document.querySelector("#playground-cancel")).display === "none"');
    assert.equal(hiddenCancel.result.result.value, true, 'Cancel must be hidden while idle');
    if (process.argv.includes('--screenshot')) {
      await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
      await evaluate(`(async () => {
        const source = document.querySelector('#playground-source');
        source.value = ${JSON.stringify(cases[0].source)};
        source.dispatchEvent(new Event('input'));
        document.querySelector('#playground-generate').click();
        while (document.querySelector('#playground-status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
      })()`);
      const capture = await send('Page.captureScreenshot', { format: 'png' });
      const folder = path.resolve(__dirname, '../.cache/playground');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'desktop.png'), Buffer.from(capture.result.data, 'base64'));
    }
    const homepageOutputs = {
      regions: 'Label: region-based-memory!', inference: '32 68 98.6', cli: 'Good day, Ada.',
      variants: 'first value: 10', errors: 'using port 8080'
    };
    for (const [name, expected] of Object.entries(homepageOutputs)) {
      const width = name === 'regions' ? 320 : 1440;
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      await send('Page.navigate', { url: new URL('index.html', url).href });
      for (let attempt = 0; attempt < 100; attempt++) {
        if ((await evaluate('!!document.querySelector("#example-playground:not([hidden])")')).result.result.value) break;
        await delay(50);
      }
      const home = await evaluate(`(() => {
        const select = document.querySelector('#example-select');
        select.value = ${JSON.stringify(name)};
        select.dispatchEvent(new Event('change'));
        const link = document.querySelector('#example-playground');
        const panel = select.closest('.example-panel').getBoundingClientRect();
        const rect = link.getBoundingClientRect();
        return { href: link.href, label: select.selectedOptions[0].textContent,
          source: document.querySelector('#example-code').textContent,
          fits: rect.width > 0 && rect.left >= select.getBoundingClientRect().right &&
            rect.right <= Math.min(panel.right, innerWidth) && rect.top < select.getBoundingClientRect().bottom };
      })()`);
      const example = home.result.result.value;
      assert.ok(example.fits, name + ' link must fit its panel');
      await send('Page.navigate', { url: example.href });
      for (let attempt = 0; attempt < 100; attempt++) {
        if ((await evaluate('document.querySelector("#playground-status")?.dataset.state === "ready"')).result.result.value) break;
        await delay(50);
      }
      const run = await evaluate(`(async () => {
        const get = id => document.querySelector('#playground-' + id);
        const initial = { source: get('source').value, label: get('loaded').textContent,
          idle: !get('output').textContent && !get('result').textContent && get('status').dataset.state === 'ready' };
        for (const action of ['generate', 'run']) {
          get(action).click();
          while (get('status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
          if (get('status').dataset.state !== 'success' || !get('output').textContent)
            throw new Error(action + ': ' + get('result').textContent);
        }
        return { ...initial, output: get('result').textContent };
      })()`);
      assert.equal(run.result.exceptionDetails, undefined, JSON.stringify(run.result.exceptionDetails));
      const result = run.result.result.value;
      assert.equal(result.source, example.source);
      assert.equal(result.label, 'Loaded from homepage: ' + example.label);
      assert.ok(result.idle && result.output.includes(expected), name + ': ' + result.output);
      console.log('BROWSER PASS: homepage ' + name + ' opens, generates C and runs');
    }
    await send('Page.navigate', { url: new URL('examples.html', url).href });
    for (let attempt = 0; attempt < 100; attempt++) {
      const ready = await evaluate('Boolean(document.querySelector(".examples-browser.is-ready"))');
      if (ready.result?.result?.value) break;
      await delay(100);
    }
    const linksResult = await evaluate(`(() => {
      if (document.querySelector('#modules\\\\/main .source-playground')) throw new Error('Multi-file example must not have a Playground link');
      return [...document.querySelectorAll('.source-playground')].map(link => {
        if (link.hidden || !link.querySelector('svg') || link.title !== 'Open in playground' ||
            link.getAttribute('aria-label') !== link.title || !link.parentElement.querySelector('.source-copy:not([hidden])')) {
          throw new Error('Expected a labeled Playground icon beside Copy');
        }
        return { href: link.href, source: link.closest('article').querySelector('code.language-jik').textContent };
      });
    })()`);
    assert.equal(linksResult.result.exceptionDetails, undefined, JSON.stringify(linksResult));
    const links = linksResult.result.result.value;
    assert.ok(links.length > 0);
    for (const link of links) assert.equal(new URLSearchParams(new URL(link.href).hash.slice(1)).get('source'), link.source);
    await send('Page.navigate', { url: links[0].href });
    for (let attempt = 0; attempt < 100; attempt++) {
      const ready = await evaluate('document.querySelector("#playground-status")?.dataset.state === "ready"');
      if (ready.result?.result?.value) break;
      await delay(100);
    }
    const imported = await evaluate('({ source: document.querySelector("#playground-source").value, output: document.querySelector("#playground-output").textContent, disabledOptions: document.querySelectorAll("#playground-example option:disabled").length, loaded: document.querySelector("#playground-loaded").textContent, selected: document.querySelector("#playground-example").value })');
    assert.equal(imported.result.result.value.source, links[0].source);
    assert.equal(imported.result.result.value.output, '');
    assert.equal(imported.result.result.value.disabledOptions, 0);
    assert.equal(imported.result.result.value.selected, '');
    assert.ok(imported.result.result.value.loaded.includes('Loaded from Examples:'));
    console.log('BROWSER PASS: Examples link opens the exact source without auto-translating');
    const catalog = await evaluate(`(async () => {
      const links = ${JSON.stringify(links)};
      const failures = [];
      for (const link of links) {
        const source = document.querySelector('#playground-source');
        source.value = link.source; source.dispatchEvent(new Event('input'));
        document.querySelector('#playground-generate').click();
        while (document.querySelector('#playground-status').dataset.state === 'running') await new Promise(r => setTimeout(r, 10));
        if (document.querySelector('#playground-status').dataset.state !== 'success') failures.push(document.querySelector('#playground-result').textContent);
      }
      return failures;
    })()`);
    assert.deepEqual(catalog.result.result.value, [], JSON.stringify(catalog));
    console.log('BROWSER PASS: all ' + links.length + ' linked examples translate');
    const shared = await evaluate(`(async () => {
      const get = name => document.querySelector('#playground-' + name);
      const versions = await (await fetch('assets/playground/versions.json')).json();
      const source = '// Živio 🌍 & + #\\n' + get('source').value;
      get('source').value = source;
      get('source').dispatchEvent(new Event('input'));
      let href;
      window.copyToClipboard = async text => { href = text; return true; };
      await get('share').onclick();
      const copied = get('status').textContent;
      window.copyToClipboard = async () => false;
      await get('share').onclick();
      const manual = !get('link').hidden && get('link').value === href;
      get('source').value = Array.from({ length: 2000 }, (_, i) => i).join(' ');
      get('source').dispatchEvent(new Event('input'));
      await get('share').onclick();
      return { href, source, versions, copied, manual, warning: get('status').textContent };
    })()`);
    assert.equal(shared.result.exceptionDetails, undefined, JSON.stringify(shared.result.exceptionDetails));
    const { href, source, versions, copied, manual, warning } = shared.result.result.value;
    assert.match(warning, /truncate/);
    assert.equal(copied, 'Link copied!');
    assert.ok(manual);
    const params = new URLSearchParams(new URL(href).hash.slice(1));
    assert.equal(params.get('v'), versions[0].release);
    async function openShare(link) {
      await send('Page.navigate', { url: link });
      for (let attempt = 0; attempt < 100; attempt++) {
        await delay(50);
        const page = await evaluate(`(() => {
          const get = name => document.querySelector('#playground-' + name);
          if (location.href !== ${JSON.stringify(link)} || !get('share') || get('share').disabled) return;
          return { source: get('source').value, release: get('release').textContent,
            label: get('loaded').textContent, state: get('status').dataset.state,
            idle: !get('output').textContent && !get('result').textContent };
        })()`);
        if (page.result?.result?.value) return page.result.result.value;
      }
      assert.fail('Shared link did not load');
    }
    await send('Page.navigate', { url: 'about:blank' });
    const snapshot = await openShare(href);
    assert.equal(snapshot.source, source);
    assert.ok(snapshot.idle && snapshot.state === 'ready');
    if (versions.length > 1) {
      params.set('v', versions[1].release);
      assert.equal((await openShare(url + '?older#' + params)).release, 'Jik ' + versions[1].release);
    }
    params.set('v', 'missing');
    const fallback = await openShare(url + '?missing#' + params);
    assert.equal(fallback.release, 'Jik ' + versions[0].release);
    assert.match(fallback.label, /unavailable/);
    assert.equal((await openShare(url + '?invalid#code=broken')).state, 'error');
    console.log('BROWSER PASS: sharing, manual copy, idle restore, compiler selection and invalid links');
    await send('Browser.close');
  } finally {
    socket?.close();
    browser.kill();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
