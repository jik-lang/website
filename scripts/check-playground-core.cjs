const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const [latest] = require('../assets/playground/versions.json');
const createCompiler = require(`../assets/playground/${latest.release}/compiler.js`);
const cases = require('../test/fixtures/playground-cases.json');

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'jik-embedded-core-'));
  for (const [index, item] of cases.filter(item => item.ok).entries()) {
    const diagnostics = [];
    const compiler = await createCompiler({ noInitialRun: true, print: line => diagnostics.push(line), printErr: line => diagnostics.push(line) });
    compiler.FS.mkdir('/work');
    compiler.FS.writeFile('/work/input.jik', item.source);
    assert.equal(compiler.callMain(['--embed-core']), 0, diagnostics.join('\n'));
    const c = compiler.FS.readFile('/work/output.c', { encoding: 'utf8' });
    assert.ok(!c.includes('#include "core.h"'));
    const file = path.join(temporary, `example-${index}.c`);
    const executable = path.join(temporary, `example-${index}${process.platform === 'win32' ? '.exe' : ''}`);
    fs.writeFileSync(file, c);
    // No Jik include directory or support header is supplied to the C compiler.
    execFileSync(process.env.JIK_CC || 'gcc', [file, '-o', executable]);
    assert.equal(execFileSync(executable, { encoding: 'utf8' }).trim(), item.output);
    console.log(`PASS: ${item.name} builds and runs without a separate core.h`);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
