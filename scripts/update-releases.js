const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const releasesUrl = "https://api.github.com/repos/jik-lang/jik/releases";

function argValue(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? null : process.argv[index + 1];
}

function readJson(relativeOrAbsolutePath) {
  const filePath = path.isAbsolute(relativeOrAbsolutePath)
    ? relativeOrAbsolutePath
    : path.join(root, relativeOrAbsolutePath);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const headers = {
      Accept: "application/vnd.github+json",
      "User-Agent": "jik-web-release-generator"
    };

    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    https
      .get(url, { headers }, (response) => {
        let body = "";

        response.on("data", (chunk) => {
          body += chunk;
        });

        response.on("end", () => {
          if (response.statusCode < 200 || response.statusCode >= 300) {
            reject(new Error(`GitHub returned HTTP ${response.statusCode}: ${body}`));
            return;
          }

          resolve(JSON.parse(body));
        });
      })
      .on("error", reject);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatDate(value) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(value));
}

function findAsset(assets, matcher) {
  return assets.find((asset) => matcher(asset.name || ""));
}

function normalizeRelease(release) {
  const assets = release.assets || [];

  return {
    tag: release.tag_name,
    publishedAt: release.published_at || release.created_at,
    notesUrl: release.html_url,
    assets: {
      windowsStandalone: findAsset(assets, (name) => /win(?:dows)?-(?:x64|amd64)-toolchain\.zip$/i.test(name)),
      windows: findAsset(assets, (name) => /win(?:dows)?-(?:x64|amd64)\.zip$/i.test(name)),
      linux: findAsset(
        assets,
        (name) => /\.tar\.gz$/i.test(name) && /linux/i.test(name) && /(x64|amd64)/i.test(name)
      ),
      vscode: findAsset(assets, (name) => /\.vsix$/i.test(name))
    }
  };
}

function downloadLink(asset, label, description, indent, recommended = false) {
  if (!asset) {
    return null;
  }

  const badge = recommended ? ' <span class="download-badge">Recommended</span>' : "";
  const className = recommended ? ' class="recommended"' : "";
  return `${indent}<a${className} href="${escapeHtml(asset.browser_download_url)}">${label}${badge}<small>${description}</small></a>`;
}

function latestReleaseCard(release, options = {}) {
  const indent = " ".repeat(options.indent || 10);
  const linkIndent = `${indent}    `;
  const links = [
    downloadLink(release.assets.windowsStandalone, "Windows x64 &mdash; Standalone", "ZIP with GCC included", linkIndent, true),
    downloadLink(release.assets.windows, "Windows x64 &mdash; Jik only", "Smaller ZIP, requires GCC or Clang", linkIndent),
    downloadLink(release.assets.linux, "Linux x64", "tar.gz, requires GCC or Clang", linkIndent),
    downloadLink(release.assets.vscode, "VS Code extension", "VSIX for Jik language support", linkIndent)
  ].filter(Boolean);

  const downloadGrid =
    links.length > 0
      ? [
          `${indent}  <div class="download-grid">`,
          ...links,
          `${indent}  </div>`
        ]
      : [`${indent}  <p>No matching release assets found.</p>`];

  return [
    `${indent}<article class="release-card latest-release">`,
    `${indent}  <div class="release-head">`,
    `${indent}    <div>`,
    `${indent}      <h3>${escapeHtml(release.tag)}</h3>`,
    `${indent}      <p>Published ${escapeHtml(formatDate(release.publishedAt))}</p>`,
    `${indent}    </div>`,
    `${indent}    <a class="release-link" href="${escapeHtml(release.notesUrl)}">Release notes</a>`,
    `${indent}  </div>`,
    ...downloadGrid,
    `${indent}</article>`
  ].join("\n");
}

function linuxInstallCommands(asset) {
  if (!asset) {
    return '        <p>No Linux x64 archive is available for this release. See <a href="https://github.com/jik-lang/jik#building-jik-from-source">building Jik from source</a>.</p>';
  }

  return [
    '        <pre><code>mkdir -p "$HOME/.local/share/jik"',
    'curl --fail -L -o /tmp/jik-linux-x64.tar.gz \\',
    `  ${escapeHtml(asset.browser_download_url)}`,
    'tar -xzf /tmp/jik-linux-x64.tar.gz -C "$HOME/.local/share/jik" --strip-components=1',
    'export PATH="$HOME/.local/share/jik:$PATH"',
    'jik help</code></pre>'
  ].join("\n");
}

function vscodeInstallCommand(asset) {
  if (!asset) {
    return '        <p>No VS Code extension is available for this release.</p>';
  }

  return `        <pre><code>${escapeHtml(`code --install-extension "./${asset.name}"`)}</code></pre>`;
}

function replaceGeneratedBlock(page, startMarker, endMarker, content) {
  const escapedStart = startMarker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = endMarker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(^[ \\t]*${escapedStart})[\\s\\S]*?(^[ \\t]*${escapedEnd})`,
    "m"
  );

  if (!pattern.test(page)) {
    throw new Error(`Could not find generated block: ${startMarker}`);
  }

  return page.replace(pattern, `$1\n${content}\n$2`);
}

async function main() {
  const source = argValue("--source");
  const rawReleases = source ? readJson(source) : await fetchJson(releasesUrl);

  const releases = rawReleases
    .filter((release) => !release.draft)
    .map(normalizeRelease)
    .filter((release) => release.tag && release.publishedAt && release.notesUrl)
    .sort((left, right) => new Date(right.publishedAt) - new Date(left.publishedAt));

  if (releases.length === 0) {
    throw new Error("No publishable releases found");
  }

  const installPath = path.join(root, "install.html");
  let installPage = fs.readFileSync(installPath, "utf8");

  installPage = replaceGeneratedBlock(
    installPage,
    "<!-- RELEASE_LATEST_START -->",
    "<!-- RELEASE_LATEST_END -->",
    latestReleaseCard(releases[0], { indent: 8 })
  );

  installPage = replaceGeneratedBlock(
    installPage,
    "<!-- RELEASE_LINUX_START -->",
    "<!-- RELEASE_LINUX_END -->",
    linuxInstallCommands(releases[0].assets.linux)
  );

  installPage = replaceGeneratedBlock(
    installPage,
    "<!-- RELEASE_VSCODE_START -->",
    "<!-- RELEASE_VSCODE_END -->",
    vscodeInstallCommand(releases[0].assets.vscode)
  );

  fs.writeFileSync(installPath, installPage);
  console.log(`Updated install.html with latest release ${releases[0].tag}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = { latestReleaseCard, linuxInstallCommands, normalizeRelease, replaceGeneratedBlock, vscodeInstallCommand };
