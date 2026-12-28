const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sections = ["docs", "news", "showcase"];

function sitePages(directory = "") {
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory() && (directory || sections.includes(entry.name))) {
      return sitePages(file);
    }
    return entry.isFile() && entry.name.endsWith(".html") ? [file] : [];
  });
}

module.exports = { sitePages };
