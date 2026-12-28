const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const { sitePages } = require("../scripts/site-pages");
const pages = sitePages();
const { withSocialPreview } = require("../scripts/social-preview");

test("social previews are current and use public URLs", () => {
  for (const page of pages) {
    const html = fs.readFileSync(path.join(root, page), "utf8");
    const url = page === "index.html" ? "" : page.replaceAll("\\", "/");
    assert.ok(html.includes(`property="og:url" content="https://jik-lang.org/${url}"`), page);
    assert.ok(html.includes('name="twitter:card" content="summary_large_image"'), page);
    for (const [field, minimum] of [["title", 15], ["description", 30]]) {
      const value = html.match(new RegExp(`property="og:${field}" content="([^"]+)"`))[1];
      const length = value.replace(/&[\w#]+;/g, "x").length;
      assert.ok(length >= minimum && length <= 250, `${page} ${field} length is ${length}`);
    }
    assert.equal(withSocialPreview(html, page), html, page);
  }
  const image = fs.readFileSync(path.join(root, "assets/jik-social.png"));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
});

function localTarget(fromFile, href) {
  const [pathAndQuery, hash = ""] = href.split("#", 2);
  const hrefPath = pathAndQuery.split("?", 1)[0];
  if (!hrefPath) {
    return { file: fromFile, hash };
  }

  const decodedPath = decodeURIComponent(hrefPath);
  const resolved = decodedPath.startsWith("/")
    ? path.join(root, decodedPath.slice(1))
    : path.resolve(path.dirname(fromFile), decodedPath);
  return {
    file: decodedPath.endsWith("/") ? path.join(resolved, "index.html") : resolved,
    hash
  };
}

test("all internal HTML links, homepage example links, assets, and anchors resolve", () => {
  const failures = [];

  for (const file of [...pages, "script.js"]) {
    const page = path.join(root, file);
    const source = fs.readFileSync(page, "utf8");
    const linkPattern = page.endsWith(".js") ? /docsHref:\s*"([^"]+)"/g : /(?:href|src)="([^"]+)"/g;
    for (const match of source.matchAll(linkPattern)) {
      const reference = match[1].replaceAll("&amp;", "&");
      if (/^(?:https?:|mailto:|tel:|javascript:|data:)/i.test(reference)) {
        continue;
      }

      const target = localTarget(page, reference);
      const relativePage = path.relative(root, page);
      const relativeTarget = path.relative(root, target.file);
      if (!fs.existsSync(target.file) || !fs.statSync(target.file).isFile()) {
        failures.push(`${relativePage}: ${reference} (missing ${relativeTarget})`);
        continue;
      }

      if (target.hash && path.extname(target.file).toLowerCase() === ".html") {
        const targetHtml = fs.readFileSync(target.file, "utf8");
        const id = decodeURIComponent(target.hash).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (!new RegExp(`id=["']${id}["']`).test(targetHtml)) {
          failures.push(`${relativePage}: ${reference} (missing anchor)`);
        }
      }
    }
  }

  assert.deepEqual(failures, []);
});
