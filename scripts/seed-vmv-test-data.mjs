import fs from "fs";
import path from "path";
import { createRequire, Module } from "module";

const require = createRequire(import.meta.url);

function loadEnvFileWithoutOverride(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf-8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

const projectRoot = process.cwd();
loadEnvFileWithoutOverride(path.join(projectRoot, ".env.test"));
loadEnvFileWithoutOverride(path.join(projectRoot, ".env.local"));

if (process.env.NODE_ENV === undefined) {
  process.env.NODE_ENV = "development";
}

const esbuild = require("esbuild");
const entryPoint = path.join(projectRoot, "scripts", "seed-vmv-test-data-cli.ts");
const tsconfigPath = path.join(projectRoot, "tsconfig.json");

const built = esbuild.buildSync({
  entryPoints: [entryPoint],
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  tsconfig: tsconfigPath,
  write: false,
});

const virtualFilename = path.join(projectRoot, "scripts", ".seed-vmv-test-data-cli.cjs");
const mod = new Module(virtualFilename);
mod.filename = virtualFilename;
mod.paths = Module._nodeModulePaths(path.dirname(virtualFilename));
mod._compile(built.outputFiles[0].text, virtualFilename);

const exitCode = await mod.exports.runSeedCli(process.argv.slice(2));
process.exitCode = exitCode;
