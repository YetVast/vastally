import fs from "fs";
import path from "path";
import { createRequire, Module } from "module";

const require = createRequire(import.meta.url);
const projectRoot = process.cwd();

/** Reads settings from the local .env files. Settings that are already present win. */
export function loadEnvFiles() {
  for (const name of [".env.test", ".env.local"]) {
    const filePath = path.join(projectRoot, name);
    if (!fs.existsSync(filePath)) continue;
    for (const line of fs.readFileSync(filePath, "utf-8").split(/\r?\n/)) {
      const match = /^\s*([^#=\s][^=]*?)\s*=\s*(.*?)\s*$/.exec(line);
      if (!match) continue;
      const [, key, value] = match;
      process.env[key] ??= value.replace(/^(["'])(.*)\1$/, "$2");
    }
  }
}

/** Compiles a TypeScript command in memory and runs its `run(args)`, which returns the exit code. */
export async function runCli(fileName) {
  const entryPoint = path.join(projectRoot, "scripts", fileName);
  const built = require("esbuild").buildSync({
    entryPoints: [entryPoint],
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
    tsconfig: path.join(projectRoot, "tsconfig.json"),
    write: false,
  });
  const compiled = new Module(entryPoint);
  compiled.filename = entryPoint;
  compiled.paths = Module._nodeModulePaths(path.dirname(entryPoint));
  compiled._compile(built.outputFiles[0].text, entryPoint);
  process.exitCode = await compiled.exports.run(process.argv.slice(2));
}
