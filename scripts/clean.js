#!/usr/bin/env node
// Removes leftover dist/ output dirs and .tsbuildinfo files under tests/.
const fs = require("fs");
const path = require("path");

const TESTS_DIR = path.join(__dirname, "..", "tests");

function clean(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "dist") fs.rmSync(full, { recursive: true, force: true });
      else clean(full);
    } else if (e.name.endsWith(".tsbuildinfo")) {
      fs.rmSync(full, { force: true });
    }
  }
}

clean(TESTS_DIR);
console.log("cleaned dist/ and .tsbuildinfo under tests/");
