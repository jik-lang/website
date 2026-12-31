const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { normalizeRelease } = require('./update-releases');

const root = path.resolve(__dirname, '..');
const api = 'https://api.github.com/repos/jik-lang/jik';
const arg = name => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const releaseTag = /^v\d+\.\d+\.\d+(?:-beta\.\d+)?$/;
function newestFirst(a, b) {
  const [left, leftBeta] = a.split('-beta.');
  const [right, rightBeta] = b.split('-beta.');
  return right.localeCompare(left, 'en', { numeric: true }) ||
    Number(rightBeta ?? Infinity) - Number(leftBeta ?? Infinity);
}
function writeCatalog(directory) {
  const versions = fs.readdirSync(directory).filter(name => releaseTag.test(name))
    .sort(newestFirst)
    .map(name => {
      const { release, buildId } = JSON.parse(fs.readFileSync(path.join(directory, name, 'version.json'), 'utf8'));
      if (release !== name || !buildId) throw new Error(`Invalid compiler metadata for ${name}`);
      return { release, buildId };
    });
  fs.writeFileSync(path.join(directory, 'versions.json'), JSON.stringify(versions, null, 2) + '\n');
}
function selectRelease(releases, tag) {
  const release = releases.filter(item => !item.draft && releaseTag.test(item.tag_name) && (!tag || item.tag_name === tag))
    .sort((a, b) => newestFirst(a.tag_name, b.tag_name))[0];
  if (!release) throw new Error('No matching published Jik release.');
  return release;
}
async function request(url, json = false) {
  const headers = { 'User-Agent': 'jik-website-playground' };
  if (process.env.GITHUB_TOKEN && new URL(url).hostname === 'api.github.com') headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(120000) });
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${url}`);
  return json ? response.json() : Buffer.from(await response.arrayBuffer());
}
async function download(url, file, digest) {
  if (fs.existsSync(file) && (!digest || digest === `sha256:${sha256(fs.readFileSync(file))}`)) return;
  const data = await request(url);
  if (digest && digest !== `sha256:${sha256(data)}`) throw new Error(`Checksum mismatch: ${url}`);
  fs.writeFileSync(file, data);
}
function validateCompiler(createCompiler, cases) {
  return (async () => {
    for (const item of cases.flatMap(item => [item, { ...item, embedCore: true }])) {
      const diagnostics = [];
      const compiler = await createCompiler({ noInitialRun: true, print: text => diagnostics.push(text), printErr: text => diagnostics.push(text) });
      compiler.FS.mkdir('/work');
      compiler.FS.writeFile('/work/input.jik', item.source);
      const previousExitCode = process.exitCode;
      const success = compiler.callMain(item.embedCore ? ['--embed-core'] : []) === 0;
      // Emscripten's Node wrapper sets this for rejected input too.
      process.exitCode = previousExitCode;
      if (success !== item.ok) throw new Error(`Compiler check failed: ${item.name}\n${diagnostics.join('\n')}`);
      if (success && !compiler.FS.readFile('/work/output.c', { encoding: 'utf8' }).includes(item.output)) throw new Error(`Missing C output: ${item.name}`);
      if (success && compiler.FS.readFile('/work/output.c', { encoding: 'utf8' }).includes('#include "core.h"') === Boolean(item.embedCore)) throw new Error(`Incorrect support-library mode: ${item.name}`);
      if (!success && !diagnostics.length) throw new Error(`Missing diagnostic: ${item.name}`);
    }
  })();
}
function findSdk(project, home, configured) {
  const candidates = configured ? [configured] : [
    path.join(home, 'emsdk'),
    path.resolve(project, '../emsdk'),
    path.resolve(project, '../../emsdk'),
    path.resolve(project, '../../emsdk/emsdk')
  ];
  const sdk = candidates.find(dir => fs.existsSync(path.join(dir, '.emscripten')) &&
    fs.existsSync(path.join(dir, 'upstream/emscripten/emcc.py')));
  if (!sdk) throw new Error('Cannot find an activated Emscripten SDK. Set EMSDK or configure .cache/playground/config.json. See README.md.');
  return sdk;
}
async function main() {
  const configPath = path.join(root, '.cache/playground/config.json');
  const local = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
  const sdk = findSdk(root, require('node:os').homedir(), process.env.EMSDK || local.emsdk);
  if (!['win32', 'linux'].includes(process.platform) || process.arch !== 'x64') throw new Error('Release compiler downloads currently support Windows x64 and Linux x64 build hosts.');
  const releases = await request(`${api}/releases`, true);
  const release = selectRelease(releases, arg('--release'));
  const native = normalizeRelease(release).assets[process.platform === 'win32' ? 'windows' : 'linux'];
  if (!native) throw new Error(`No compiler download for this platform in ${release.tag_name}.`);
  const commit = (await request(`${api}/commits/${encodeURIComponent(release.tag_name)}`, true)).sha;
  const cache = path.join(root, '.cache/playground');
  fs.mkdirSync(cache, { recursive: true });
  const work = fs.mkdtempSync(path.join(cache, `${release.tag_name}-`));
  const sources = path.join(work, 'source');
  const nativeDir = path.join(work, 'native');
  const output = path.join(work, 'output');
  for (const folder of [sources, nativeDir, output]) fs.mkdirSync(folder);
  const sourceArchive = path.join(cache, `${commit}.tar.gz`);
  const nativeArchive = path.join(cache, native.name);
  console.log(`Building Playground for ${release.tag_name} (${commit.slice(0, 12)})`);
  await download(`${api}/tarball/${commit}`, sourceArchive);
  await download(native.browser_download_url, nativeArchive, native.digest);
  const env = { ...process.env, EM_CONFIG: path.join(sdk, '.emscripten'), EM_CACHE: path.join(cache, 'emscripten') };
  const run = (command, args) => execFileSync(command, args, { cwd: work, env, stdio: 'inherit' });
  run('tar', ['-xzf', sourceArchive, '-C', sources, '--strip-components=1']);
  run('tar', ['-xf', nativeArchive, '-C', nativeDir]);
  const driver = fs.readFileSync(path.join(root, 'src/playground/compiler.jik'), 'utf8').replaceAll('use "../../../jik/src/jik/', 'use "src/jik/');
  const entry = path.join(sources, 'playground.jik');
  fs.writeFileSync(entry, driver);
  const compiler = path.join(nativeDir, process.platform === 'win32' ? 'jik.exe' : 'jik');
  const actualVersion = execFileSync(compiler, ['version'], { encoding: 'utf8' }).trim();
  if (actualVersion !== `jik version: ${release.tag_name.slice(1)}`) throw new Error(`Downloaded compiler version mismatch: ${actualVersion}`);
  const cFile = path.join(output, 'compiler.c');
  execFileSync(compiler, ['check', 'playground.jik'], { cwd: sources, env, stdio: 'inherit' });
  execFileSync(compiler, ['tran', 'playground.jik', '--embed-core', '--out', cFile], { cwd: sources, env, stdio: 'inherit' });
  // Runtime diagnostic strings can include paths from the native compiler's
  // standard library. Replace only our build roots before distributing them.
  let translated = fs.readFileSync(cFile, 'utf8');
  for (const prefix of [work.replaceAll('\\', '/'), work.replaceAll('\\', '\\\\')]) translated = translated.split(prefix).join('/build');
  fs.writeFileSync(cFile, translated);
  const python = process.env.EMSDK_PYTHON || local.python || 'python';
  run(python, [path.join(sdk, 'upstream/emscripten/emcc.py'), cFile,
    '-O2', '-Wno-parentheses-equality', `-ffile-prefix-map=${work}=/build`, `-ffile-prefix-map=${sdk}=/emsdk`, '-include', 'unistd.h', '-sMODULARIZE=1', '-sEXPORT_NAME=createJikCompiler',
    '-sENVIRONMENT=worker,node', '-sALLOW_MEMORY_GROWTH=1', '-sMAXIMUM_MEMORY=268435456',
    '-sSTACK_SIZE=8388608', '-sEXPORTED_RUNTIME_METHODS=FS,callMain', '-sINVOKE_RUN=0', '-sEXIT_RUNTIME=1',
    '--embed-file', `${path.join(sources, 'jiklib')}@/jiklib`,
    '--embed-file', `${path.join(sources, 'support/include/core.h')}@/support/core.h`, '-o', path.join(output, 'compiler.js')]);
  // Validate the newly built module before replacing the deployed assets.
  await validateCompiler(require(path.join(output, 'compiler.js')), require('../test/fixtures/playground-cases.json'));
  const js = fs.readFileSync(path.join(output, 'compiler.js'));
  const wasm = fs.readFileSync(path.join(output, 'compiler.wasm'));
  const personalRoots = [root, sdk, process.env.USERPROFILE, process.env.HOME].filter(Boolean);
  for (const local of personalRoots) {
    for (const spelling of [local, local.replaceAll('\\', '/'), local.replaceAll('\\', '\\\\')]) {
      if (js.includes(Buffer.from(spelling)) || wasm.includes(Buffer.from(spelling))) throw new Error('A local build path was found in the generated assets; assets were not replaced.');
    }
  }
  const version = { release: release.tag_name, compilerCommit: commit, buildId: sha256(Buffer.concat([js, wasm])).slice(0, 20), bootstrap: actualVersion,
    emscripten: execFileSync(python, [path.join(sdk, 'upstream/emscripten/emcc.py'), '--version'], { env, encoding: 'utf8' }).split(/\r?\n/)[0] };
  const directory = path.join(root, 'assets/playground');
  const index = fs.readFileSync(path.join(sources, 'tools/vscode-jik/data/stdlib-index.json'));
  if (!JSON.parse(index).string?.symbols?.length) throw new Error('Missing standard library completions');
  const destination = path.join(directory, release.tag_name);
  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(path.join(destination, 'compiler.js'), js);
  fs.writeFileSync(path.join(destination, 'compiler.wasm'), wasm);
  fs.writeFileSync(path.join(destination, 'stdlib-index.json'), index);
  fs.writeFileSync(path.join(destination, 'version.json'), JSON.stringify(version, null, 2) + '\n');
  fs.copyFileSync(path.join(sources, 'LICENSE'), path.join(destination, 'LICENSE.txt'));
  writeCatalog(directory);
  console.log(`Playground updated to ${release.tag_name}; compiler checks passed.`);
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { findSdk, selectRelease, validateCompiler, writeCatalog };
