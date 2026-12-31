const socialTitles = {
  "examples.html": "Jik Code Examples",
  "install.html": "Download and Install Jik",
  "news.html": "Jik News and Releases",
  "packages.html": "Official Jik Packages",
  "playground.html": "Jik Playground – Run Jik Online",
};

function withSocialPreview(html, pagePath) {
  const pathname = pagePath.replaceAll("\\", "/");
  const url = new URL(pathname === "index.html" ? "/" : pathname, "https://jik-lang.org/");
  const heading = /^([ \t]*)<title>(.*?)<\/title>(\r?\n)?/m;
  const [, indent, pageTitle] = html.match(heading);
  const title = socialTitles[pathname] || pageTitle;
  const intro = html.match(/<article class="docs-content">[\s\S]*?<p>(?!<a )([\s\S]*?)<\/p>/)?.[1];
  let description = html.match(/<meta\s+name="description"\s+content="([^"]+)"/)?.[1]
    || intro?.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()
    || "Jik is a readable, statically typed language that compiles to C and manages memory with regions.";

  if (pathname.startsWith("docs/jiklib/")) {
    const moduleName = pathname.slice("docs/jiklib/".length, -".html".length);
    description += ` See the Jik standard library reference for jik/${moduleName}.`;
  }
  if (description.length > 250) {
    const excerpt = description.slice(0, 249);
    const end = excerpt.lastIndexOf(". ");
    description = end >= 50 ? excerpt.slice(0, end + 1) : excerpt.replace(/\s+\S*$/, "") + "…";
  }

  // Large X cards use the Open Graph title, description and image.
  const tags = [
    '<meta property="og:site_name" content="Jik">',
    '<meta property="og:type" content="website">',
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:title" content="${title.replace(/<[^>]+>/g, "").replaceAll('"', "&quot;")}">`,
    `<meta property="og:description" content="${description.replaceAll('"', "&quot;")}">`,
    '<meta property="og:image" content="https://jik-lang.org/assets/jik-social.png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="Jik Programming Language and the Jik logo">',
    '<meta name="twitter:card" content="summary_large_image">',
  ];
  const clean = html.replace(/^[ \t]*<meta (?:property="og:|name="twitter:card")[^\r\n]*>\r?\n/gm, "");
  // Generated pages can include CRLF partials inside an LF template.
  const newline = clean.match(/\r?\n/)?.[0] || "\n";
  return clean.replace(heading, (line, _, __, ending) =>
    [line.trimEnd(), ...tags].join(newline + indent) + (ending ? newline : ""));
}

module.exports = { withSocialPreview };
