import { WASI } from '../assets/playground/runner/wasi.js';

async function asset(name) {
  const response = await fetch(new URL('../assets/playground/runner/' + name + '.gz', import.meta.url));
  if (!response.ok) throw new Error('Could not load ' + name);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
}

function file(path, content) {
  const now = new Date();
  return { path, content, mode: 'binary', timestamps: { access: now, modification: now, change: now } };
}

async function build(c, core, log) {
  const [clang, linker, headers] = await Promise.all([
    asset('clang.wasm').then(r => r.arrayBuffer()),
    asset('wasm-ld.wasm').then(r => r.arrayBuffer()),
    asset('sysroot.json').then(r => r.json())
  ]);
  const fs = Object.create(null);
  for (const [path, data] of Object.entries(headers)) {
    fs[path] = file(path, Uint8Array.from(atob(data), ch => ch.charCodeAt(0)));
  }
  fs['/main.c'] = file('/main.c', new TextEncoder().encode(c));
  if (core) fs['/sys/include/core.h'] = file('/sys/include/core.h', core);

  async function tool(bytes, args, files) {
    const wasi = new WASI({ args, fs: files, stdout: log, stderr: log });
    const result = wasi.start(await WebAssembly.instantiate(bytes, wasi.getImportObject()));
    if (result.exitCode) throw new Error(args[0] + ' could not build this program for the browser.');
    return result.fs;
  }

  postMessage({ phase: 'Building WebAssembly…' });
  const objects = await tool(clang, [
    'clang', '-cc1', '-triple', 'wasm32-unknown-wasi', '-isysroot', '/sys',
    '-internal-isystem', '/sys/include', '-internal-isystem', '/sys/lib/clang/8.0.1/include',
    '-Wno-parentheses-equality', '-ferror-limit', '4', '-emit-obj', '-o', '/main.o', '/main.c'
  ], fs);
  const linked = await tool(linker, [
    'wasm-ld', '--no-threads', '--max-memory=268435456', '-z', 'stack-size=8388608',
    '-L/sys/lib/wasm32-wasi', '/sys/lib/wasm32-wasi/crt1.o', '/main.o', '-lc',
    '/sys/lib/clang/8.0.1/lib/wasi/libclang_rt.builtins-wasm32.a', '-o', '/main.wasm'
  ], objects);
  return linked['/main.wasm'].content;
}

self.onmessage = async ({ data }) => {
  let diagnostics = '', stdout = '', stderr = '', remaining = 65536;
  function bounded(text) {
    remaining -= text.length;
    if (remaining < 0) throw new Error('Output limit exceeded (65,536 characters).');
    return text;
  }
  const log = text => { diagnostics += bounded(text); };
  try {
    const bytes = await build(data.c, data.core, log);
    // Give the program its own empty virtual filesystem and no browser APIs.
    const wasi = new WASI({ args: ['main'], fs: Object.create(null),
      stdout: text => { stdout += bounded(text); }, stderr: text => { stderr += bounded(text); } });
    const program = await WebAssembly.instantiate(bytes, wasi.getImportObject());
    postMessage({ phase: 'Running program…', executing: true });
    const started = performance.now();
    const { exitCode } = wasi.start(program);
    const runMs = performance.now() - started;
    if (exitCode) throw new Error('Program exited with code ' + exitCode + '.');
    // The page and the worker have different performance.now() origins.
    postMessage({ ok: true, stdout, stderr, diagnostics, runMs, runStartedAt: performance.timeOrigin + started });
  } catch (error) {
    postMessage({ ok: false, stdout, stderr, diagnostics, failure: error.message || String(error) });
  }
};
