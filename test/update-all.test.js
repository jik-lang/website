const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');

test('fixture updates work without Emscripten and leave Playground assets alone', () => {
  const root = path.resolve(__dirname, '..');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'jik-website-update-'));
  fs.cpSync(path.join(root, 'scripts'), path.join(temporary, 'scripts'), { recursive: true });
  fs.cpSync(path.join(root, 'src/partials'), path.join(temporary, 'src/partials'), { recursive: true });
  for (const file of ['install.html', 'packages.html']) fs.copyFileSync(path.join(root, file), path.join(temporary, file));
  fs.mkdirSync(path.join(temporary, 'docs'));
  fs.mkdirSync(path.join(temporary, 'assets/playground'), { recursive: true });
  const marker = path.join(temporary, 'assets/playground/versions.json');
  fs.writeFileSync(marker, 'unchanged');
  const fixtures = path.join(root, 'test/fixtures');
  const output = execFileSync(process.execPath, [path.join(temporary, 'scripts/update-all.js'),
    '--docs-source', path.join(fixtures, 'docs'),
    '--releases-source', path.join(fixtures, 'github-releases.json'),
    '--packages-source', path.join(fixtures, 'jik-packages-readme.md'),
    '--examples-source', path.join(fixtures, 'examples')],
  { encoding: 'utf8', env: { ...process.env, EMSDK: '', EMSDK_PYTHON: '' } });
  assert.match(output, /Updated website content \(fixtures\)/);
  assert.match(fs.readFileSync(path.join(temporary, 'install.html'), 'utf8'), /v0\.1\.0-alpha\.999/);
  assert.equal(fs.readFileSync(marker, 'utf8'), 'unchanged');
  const examples = fs.readFileSync(path.join(temporary, 'examples.html'), 'utf8');
  assert.ok(examples.includes('property="og:url" content="https://jik-lang.org/examples.html"'));
  assert.ok(examples.includes('name="twitter:card" content="summary_large_image"'));
  const starters = fs.readFileSync(path.join(temporary, 'playground/examples.js'), 'utf8');
  assert.match(starters, /Hello, Jik!/);
  assert.doesNotMatch(starters, /"fib"/);
});
