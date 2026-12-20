// Locates the native compiler binary for a 7.x alias, for runner.js and capture-diagnostics.js.
//
// The 7.x releases ship a bin/tsc that is a thin Node.js dispatcher around a native binary.
// Measuring the dispatcher would miss the compiler's time and memory, so we call the binary.
// Two 7.x releases are installed side by side, so npm nests one platform package under its
// alias and puts the other in the shared top-level slot. npm decides which, so check the
// version rather than trusting the location.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function versionOf(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, dir, "package.json"), "utf8")).version;
  } catch {
    return null; // not installed: spawning the binary will report that
  }
}

function nativeExe(alias) {
  const ext = process.platform === "win32" ? ".exe" : "";
  const pkg = `@typescript/typescript-${process.platform}-${process.arch}`;
  const nested = `node_modules/${alias}/node_modules/${pkg}`;
  const dir = fs.existsSync(path.join(ROOT, nested)) ? nested : `node_modules/${pkg}`;

  const wanted = versionOf(`node_modules/${alias}`);
  const found = versionOf(dir);
  if (wanted && found && wanted !== found) {
    throw new Error(`${alias} is ${wanted}, but ${dir} holds ${found}. Reinstall with npm install.`);
  }
  return `${dir}/lib/tsc${ext}`;
}

module.exports = { nativeExe };
