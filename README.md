# Jik Website

Static website for the Jik programming language.

## Local Preview

Open `index.html` in a browser.

For the Playground, run `npm.cmd run preview` and open
<http://127.0.0.1:8100/playground.html>. It needs HTTP to load its worker and compiler.

## Build Shared Layout

Shared navigation and footer live in `src/partials/`.
The build also refreshes social previews from page titles and descriptions.
Documentation pages use their introductory paragraph. The shared 1200 × 630
image lives in `assets/jik-social.png`.

After changing them, run:

```powershell
node scripts/build-site.js
```

On Windows PowerShell, this also works:

```powershell
npm.cmd run build
```

## Update After a Jik Release

After publishing a new Jik release, regenerate the website content:

```powershell
npm.cmd run update
```

This updates the generated documentation pages, latest release card, and the package
list on `packages.html`, and the example sources on `examples.html`. It also keeps
the Linux download and VS Code extension installation commands in sync with the latest release,
and rebuilds the Playground compiler for the newest published release.
The package list is read from the `## Packages`
section of the
[`jik-packages` README](https://github.com/jik-lang/jik-packages#packages).
To test the flow with fixtures:

```powershell
npm.cmd run update:test
```

Commit `install.html`, `packages.html`, `examples.html`, `playground/examples.js`, and the generated `docs/` HTML files
plus `assets/playground/` after regenerating them. The update scripts do not stage,
commit, or push anything.

## Playground compiler

See [How Jik works in the browser](PLAYGROUND.md) for the build process, browser
behavior, files, imports, support-library option, and safety limits.

The updater downloads the selected release's source and native compiler, checks the
compiler version, builds WebAssembly with the local Emscripten SDK, and tests valid
and invalid programs before updating `assets/playground/<tag>/`. The browser still needs
only static hosting. Generated assets include a release label, matching license,
and a build ID used to avoid mixing cached compiler files from different builds.
The matching support header is bundled into the virtual filesystem for the
Playground's **Embed support library** checkbox. It is off by default; enabling
it includes the header in the displayed, copied, and downloaded C output.

Local builds currently support Windows x64 and Linux x64, with Node 22+, Python,
`tar`, and an installed and activated Emscripten SDK.

Run `npm run update` directly. Both update commands look for an activated SDK in
`~/emsdk`, then in `../emsdk`, `../../emsdk`, and `../../emsdk/emsdk` relative to the
website repository. You can skip running `emsdk_env` in each new terminal.

To override detection, set `EMSDK` and optionally `EMSDK_PYTHON`, or put local tool locations in the ignored
`.cache/playground/config.json`:

```json
{
  "emsdk": "path/to/emsdk",
  "python": "path/to/python"
}
```

Use absolute paths in that local file. Environment variables take precedence.
Downloads, native tools, generated C, and the Emscripten cache all stay under
`.cache/playground/`, which is ignored by Git. The build removes local build paths
from diagnostic strings and checks the published assets for local paths.

The Playground always uses the newest release in `assets/playground/versions.json`.
Updating a specific older release keeps the newest one active. Publish the entire
`assets/playground/` directory, including the shared runner assets. **Run** loads
those tools on demand. **Generate C** only loads the Jik compiler.

```powershell
npm.cmd run update:playground
npm.cmd run update:playground -- --release v0.1.0-beta.1
```

The fixture updater (`npm.cmd run update:test`) skips the WebAssembly build because
its release URLs are fake and needs no Emscripten installation.

Run `npm.cmd test` for unit and link checks. For browser checks, set
`PREVIEW_BROWSER` to a Chrome or Edge executable and run `npm.cmd run test:playground`.
The check uses a temporary browser profile and its own local server.
Run `node scripts/check-playground-core.cjs` to compile and run the fixed hello
and standard-library fixtures with GCC, without supplying a separate `core.h`.

To refresh just the examples from the compiler repository, run `npm.cmd run update:examples`.
For a local compiler checkout, use `node scripts/update-examples.js --source ../jik/examples`.
All `.jik` files are included, with new files appearing under "More examples" until grouped
in `scripts/update-examples.js`. Sources are embedded in the page, so browsing works offline
and does not need GitHub requests from visitors. The modules example includes both files.

The same update generates `playground/examples.js` from the examples listed in
`playgroundIds` in `scripts/update-examples.js`. Hello World is the default.
Run `npm.cmd run test:playground` to check that each starter matches the Examples
page and runs with the bundled compiler.

## Files

- `index.html` - homepage
- `examples.html` - generated examples browser
- `examples.js` - example selection and copy controls
- `install.html` - install instructions and generated latest release card
- `packages.html` - official package setup and usage instructions
- `docs/` - generated documentation pages
- `styles.css` - site styling
- `script.js` - syntax highlighting and examples dropdown
- `assets/` - logo images
- `src/partials/` - shared header and footer
- `scripts/` - build and release generation scripts
- `test/fixtures/` - fake documentation, release, and package data for local testing
