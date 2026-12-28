onmessage = async ({ data: { source, version, embedCore, run } }) => {
  const diagnostics = [];
  try {
    const asset = name => new URL(`../assets/playground/${version.release}/${name}?v=${encodeURIComponent(version.buildId)}`, self.location.href).href;
    importScripts(asset('compiler.js'));
    const compiler = await createJikCompiler({
      noInitialRun: true, locateFile: asset,
      print: line => diagnostics.push(line), printErr: line => diagnostics.push(line)
    });
    compiler.FS.mkdir('/work');
    compiler.FS.writeFile('/work/input.jik', source);
    const status = compiler.callMain(embedCore ? ['--embed-core'] : []);
    const c = status === 0 ? compiler.FS.readFile('/work/output.c', { encoding: 'utf8' }) : '';
    const core = run && !embedCore && c ? compiler.FS.readFile('/support/core.h') : null;
    postMessage({ ok: status === 0, c, core, diagnostics: diagnostics.join('\n') });
  } catch (error) {
    postMessage({ ok: false, c: '', diagnostics: [...diagnostics, String(error)].join('\n') });
  }
};
