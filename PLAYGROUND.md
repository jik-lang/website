# How Jik works in the browser

**Run** translates Jik to C, builds WebAssembly and runs the program locally.
**Generate C** stops after translation. Both use the same release of the Jik
compiler and let visitors inspect and download the generated C.

## Editor suggestions

Enter keeps the current indentation and adds four spaces after a block
header or opening bracket. In leading whitespace, Backspace moves to the
previous four-column stop. Press Enter after `end` or a branch such as
`else:` to align it with its block. Ctrl+/ (Command+/ on Mac) toggles
`//` comments on the current line or selected lines.

Type `string::` to browse the module's functions, types and constants. Keep
typing to filter the list. Use the arrow keys to select a suggestion and
Tab or Enter to insert its name. Escape closes the list and Ctrl+Space
reopens it. Import aliases work too.

Hover over a qualified name to see its signature and documentation. Inside
a call, the editor highlights the current parameter. Suggestions use the
VS Code extension's `stdlib-index.json` bundled with the selected Jik release.
The editor can suggest an unimported module and will show the required
`use` statement. It leaves imports up to you.

## Sharing code

Select **Share** beside **Save .jik** to copy a snapshot of the editor and
the current Jik release. Anyone with the link can read the source. Opening it
loads the editor and waits for **Run** or **Generate C**. If the release is
unavailable, the playground shows a warning and uses the latest listed release.

The browser stores gzip-compressed UTF-8 source as Base64URL in the URL
fragment (`#v=<release>&code=<data>`). Sharing requires no snippet server.
The same 64 KiB source limit applies to shared links and compilation.
For links over 2,000 characters, the playground warns that some apps may
truncate the URL. Send the saved file if that happens.

## Playground dependencies and credits

The website serves the compiler and execution tools from `assets/playground/`.
The links below credit the upstream projects. Running a program requires no
connection to those projects or to a compilation server.

| Project | Role |
| --- | --- |
| [Jik](https://github.com/jik-lang/jik) | Translates Jik to C. Each release directory contains the matching compiler, library sources bundled in WebAssembly, and Jik license. |
| [Emscripten](https://emscripten.org/) | Builds the browser version of the Jik compiler and its JavaScript loader. Each release records the SDK version in `version.json`. |
| [Runno](https://github.com/taybenlor/runno) and [wasm-clang](https://github.com/binji/wasm-clang) | Runno distributes the browser C toolchain based on wasm-clang. Section 8 lists the exact source revision and bundled files. |
| [LLVM](https://llvm.org/), [Clang](https://clang.llvm.org/), [LLD](https://lld.llvm.org/WebAssembly.html) and [compiler-rt](https://compiler-rt.llvm.org/) | Compile C, link WebAssembly and supply compiler runtime routines. |
| [WASI libc](https://github.com/WebAssembly/wasi-libc) | Supplies C headers, startup code and the standard C library. |
| [@runno/wasi](https://www.npmjs.com/package/@runno/wasi/v/0.10.3) | Provides the in-memory filesystem and connects standard output and errors to the Playground. |

See the [Emscripten and musl notices](assets/playground/EMSCRIPTEN-LICENSE.txt)
and [Runno and C toolchain notices](assets/playground/runner/LICENSE.txt).
Local build requirements are in the [README](README.md#playground-compiler).

## 1. Building the browser compiler on the maintainer's computer

This happens when the maintainer runs `npm run update`, or just
`npm run update:playground`. It does not happen when someone visits the website.

The build goes through these steps:

1. Select the newest published Jik release, or a specific version with `--release`.
2. Download that release's native Jik compiler and its matching source code into
   the ignored `.cache/playground/` directory. Check the downloaded compiler's version.
3. Copy our small browser driver into that downloaded source tree.
4. Use native Jik to check the driver and translate it, including the compiler
   modules it imports, into C.
5. Use the locally installed Emscripten toolchain to compile that C into WebAssembly.
   Bundle the release's standard library sources and support header into its
   virtual filesystem at the same time.
6. Test valid and invalid Jik input in both support-library modes. Check that
   generated assets do not contain the maintainer's local paths. After these
   checks pass, replace the website's compiler assets.

In this process, **the program being compiled to WebAssembly is the Jik compiler**:

```text
Browser driver + Jik compiler modules
                  |
             native Jik
                  |
             generated C
                  |
              Emscripten
                  |
       browser compiler (.wasm)
```

Emscripten is a toolchain that compiles C to WebAssembly and supplies JavaScript
support for loading it in a browser. It is needed on the build machine. Visitors
do not install it, Jik, GCC, or Clang.

## 2. What our compiler.jik file is

[`src/playground/compiler.jik`](src/playground/compiler.jik) is a small driver,
written in Jik. It calls the existing compiler's analysis and C-generation code.
It also chooses the virtual input, output, and library paths and reports errors.
It does not implement another parser or another version of the language.

Its relative imports, such as `use "../../../jik/src/jik/compiler"`, refer to a
neighbouring compiler checkout when checking the driver locally:

```text
parent directory/
  jik/src/jik/compiler.jik             actual compiler module
  website/src/playground/compiler.jik  browser driver
```

The release builder does not use that neighbouring checkout. It copies the
driver into the downloaded release source and rewrites those imports to paths
such as `use "src/jik/compiler"`. Native Jik resolves them while translating the
browser compiler into C, in step 4 above.

**The browser never follows those local imports.** Their required code has
already been compiled into WebAssembly. A deployed website does not depend on
the maintainer's computer or its directories.

## 3. Files served by the website

| Files | Purpose |
| --- | --- |
| `playground.html`, `playground/playground.css` | Page and editor layout. |
| `playground/app.js`, `editor.js`, `examples.js` | Buttons, editing, highlighting, line numbers, and starter examples. |
| `playground/worker.js` | Loads the compiler and handles one translation away from the page's main thread. |
| `playground/runner.js` | Worker that builds and executes a program on Run. |
| `assets/playground/runner/` | Compressed Clang, wasm-ld and C support files, WASI implementation and licenses. |
| `script.js`, `styles.css` | Shared site behavior, highlighting/copy helpers, and styles. |
| `assets/playground/versions.json` | Available release tags and build IDs, newest first. |
| `assets/playground/<tag>/compiler.js` | Emscripten's JavaScript loader and browser support code. |
| `assets/playground/<tag>/compiler.wasm` | Compiled Jik compiler, with bundled library files. |
| `assets/playground/<tag>/version.json` | Release label, build ID and build details. |
| `assets/playground/<tag>/LICENSE.txt` | The matching Jik license. |

These are static files. Hosting them does not require a compilation server.
The generated assets must be deployed along with the frontend files.

Tool locations are stored in ignored `.cache/playground/config.json`, or supplied
through environment variables. Downloads, intermediate C, native tools, and build
caches stay in `.cache/playground/`. They are not part of the deployed website.
The update scripts do not stage, commit, or push anything.

## 4. Opening the page and translating Jik

On opening the page, JavaScript loads the editor and fetches `versions.json`.
The first entry is the newest bundled release. The toolbar links its version
to the release notes. The site updater refreshes this catalog at build time.

Both buttons start with the same translation steps.

1. The page creates a fresh Web Worker. A worker runs separately from the page's
   main JavaScript thread so normal translation work does not block the editor.
2. The worker loads `compiler.js` and `compiler.wasm`. Their URLs include the
   build ID so the browser can distinguish different compiler builds in its cache.
3. The worker copies the editor text into a virtual file named `/work/input.jik`.
4. The compiled Jik driver reads that file, loads imports, checks syntax, types,
   and region rules, and generates C if checking succeeds.
5. The worker reads `/work/output.c` and sends the C and compiler messages back
   to the page. The page displays them and enables copying and downloading.
6. The worker is terminated, releasing that compiler instance and its virtual files.

This second process is:

```text
Visitor's Jik source -> browser Jik compiler -> C text or diagnostics
```

The generated C is never passed to Emscripten or a local C compiler by the page.
Generating C does not execute the visitor's Jik program.

## 5. Files and imports inside the browser

The compiler uses an in-memory filesystem supplied by Emscripten. Its paths are
names inside that filesystem, not paths on the visitor's disk:

| Virtual path | Contents |
| --- | --- |
| `/work/input.jik` | Current editor text. |
| `/work/output.c` | Generated C, after successful translation. |
| `/jiklib/` | Standard library source files bundled from the compiler release. |
| `/support/core.h` | Matching C support header. |

For example, a visitor's `use "jik/string"` loads the bundled library source.
It does not fetch files from the maintainer's checkout or the visitor's computer.

The current interface supplies one user source file. It does not supply extra
user modules or a package repository. Using a library function in the source
generates C for that call; it does not call the function during translation.

## 6. Embed support library, copying, and downloading

By default the output includes `#include "core.h"`. To compile that output locally,
the user needs the matching support header from Jik.

Checking **Embed support library** includes the bundled header's contents directly
in the generated C, using the same code-generation option as `jik tran --embed-core`.
No separate `core.h` is then needed. A C compiler, system headers, and any external
native libraries used by the program are still required.

The option is off by default to keep the preview shorter. Changing it clears the
old output; select **Generate C** to produce output in the chosen mode. **Copy C**
and **Save .c** use that output. Highlighting and line numbers do not become part
of the copied or saved code. **Save .jik** downloads the editor's source.

Saving files uses normal browser downloads. It does not invoke the user's local
C compiler or start an executable.

## 7. Opening an example in the Playground

Compatible examples have an **Open in Playground** link. The source and filename
are carried in the URL fragment, the part after `#`. That fragment is handled in
the browser and is not sent to the website server in the HTTP request.

The Playground loads the source and shows its filename. It does not automatically
translate it. The link excludes multi-file examples and imports outside `jik/`.
The normal dropdown remains available for loading starter examples.

The existing Examples updater follows the compiler repository's main branch;
the browser compiler is pinned to a published release. A future example using a
feature newer than that release could therefore report a compiler error until
the browser compiler is updated.

## 8. Execution and limits

After a successful translation, **Run** starts a separate module worker. The
first run fetches about 18 MB of additional static assets. Browser HTTP caching
can reuse these downloads. Serve the .gz files as compressed binary files
without a Content-Encoding header, since the worker decompresses them.

Clang compiles the generated C with the matching core.h (unless embedded).
wasm-ld links the result with the WASI C library. The program runs with a
fresh in-memory filesystem and no interactive input. Standard output appears
under **Output**. Errors appear under **Messages**. The C remains available
even when the browser build or execution fails.

**Compiled in** measures elapsed time from starting the request until the
program is ready to run, including downloads, C preview rendering, compilation,
linking and WebAssembly initialization. **Ran in** measures the WASI start
call, including program output handling. Runs under one millisecond show
`<1 ms`.

The tools come from [Runno](https://github.com/taybenlor/runno/tree/af05728f02d907210d28587b4c32a306e79e312e/langs).
The two Wasm binaries are gzip-compressed. The sysroot is a gzip-compressed
JSON map of absolute virtual paths to base64 file contents from clang-fs.tar.gz.
It includes sys/include (excluding C++), sys/lib/clang, and the wasm32-wasi
crt1.o, libc.a and libc.imports. The WASI module is dist/main.js from
@runno/wasi 0.10.3. See [third-party notices](assets/playground/runner/LICENSE.txt).
These tools are independent of Jik release updates.

- Source is limited to 64 KiB. An Examples link never runs code automatically.
- Cancel terminates the active worker. Translation has 30 seconds, tool loading
  and compilation have 90 seconds, and program execution has 5 seconds.
- Program memory is limited to 256 MiB with an 8 MiB stack. The runner limits
  combined output and build messages to 65,536 UTF-16 code units.
- The program has no direct access to browser APIs or host files. Embedded C
  is compiled on Run. Native libraries and operating-system commands may fail
  to build or run. Downloaded code run locally has the user's local permissions.

The limits do not bound total browser memory or prevent every compiler or
runtime failure. The Playground has not had a full security audit.

## 9. Local preview and checks

Opening `index.html` directly produces a `file://` URL. Chrome can block the
Playground's JavaScript modules in that context, leaving the initial loading
message visible. Use a local HTTP server instead:

```powershell
npm.cmd run preview
```

Open <http://127.0.0.1:8100/playground.html>. A deployed HTTP/HTTPS site also supplies
the required loading environment; visitors need no local server.

The [README](README.md#playground-compiler) explains local tool configuration and
update commands. `npm test` checks site links and helper behavior.
`npm run test:playground` uses a temporary browser profile to check the actual
editor, worker, examples, and output modes. `node scripts/check-playground-core.cjs`
also compiles and runs two fixed test programs with GCC, confirming their embedded
C needs no separate support header. That native execution belongs to the local
test script, not to the webpage.
