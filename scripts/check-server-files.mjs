/**
 * Runs after every build. The host receives only the files that the build lists for each page, so a
 * file missing from a list goes unnoticed on this computer and breaks the page once deployed. This
 * loads every page with nothing but its own list, and stops the build when one of them cannot start.
 */
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const server = resolve(".next", "server");
const require = createRequire(join(server, "server.js"));
const LIST = ".nft.json";
const PICTURE_LANGUAGE = resolve("public", "ocr", "eng.traineddata");

function filesIn(list) {
  const { files } = JSON.parse(readFileSync(list, "utf8"));
  return files.map((file) => resolve(dirname(list), file));
}

/** The host adds the framework itself, so its files are not on the lists. */
const FRAMEWORK = /[\\/]node_modules[\\/](next|react|react-dom|styled-jsx|@swc[\\/]helpers)[\\/]/;
let received = null;

registerHooks({
  resolve(name, context, nextResolve) {
    const found = nextResolve(name, context);
    if (received && found.url.startsWith("file:")) {
      const file = realpathSync(fileURLToPath(found.url));
      if (!received.has(file) && !FRAMEWORK.test(file)) {
        const error = new Error(`Cannot find module '${name}' (${relative(".", file)})`);
        throw Object.assign(error, { code: "MODULE_NOT_FOUND" });
      }
    }
    return found;
  },
});

/** Layouts and content of a page load only when somebody opens it, so this asks for each part. */
async function loadParts([, children, parts]) {
  for (const part of Object.values(parts)) {
    if (typeof part?.[0] === "function") await part[0]();
  }
  for (const child of Object.values(children)) await loadParts(child);
}

/** Reading the text of a picture runs in a thread of its own, which starts with the first picture. */
async function loadPictureReader() {
  const thread = "tesseract.js/src/worker-script";
  for (const file of ["index", "node/gunzip", "node/cache"]) require(`${thread}/${file}.js`);
  await require(`${thread}/node/getCore.js`)(true, undefined, { progress() {} });
  const core = Object.keys(require.cache).find((file) => file.includes("tesseract.js-core"));
  const program = core.replace(/\.js$/, ".wasm");
  if (!received.has(program)) throw new Error(`Cannot find ${relative(".", program)}`);
}

require("next/dist/server/node-environment");
require("next/dist/server/require-hook");

const lists = readdirSync(server, { recursive: true }).filter((name) => name.endsWith(LIST));
const problems = [];
for (const list of lists) {
  const page = list.slice(0, -LIST.length);
  for (const file of Object.keys(require.cache)) delete require.cache[file];
  received = new Set([join(server, page), ...filesIn(join(server, list))]);
  try {
    const { routeModule } = await require(join(server, page));
    if (routeModule?.ensureUserland) await routeModule.ensureUserland();
    else if (routeModule) await loadParts(routeModule.userland.loaderTree);
    if (received.has(PICTURE_LANGUAGE)) await loadPictureReader();
  } catch (error) {
    problems.push(`${page}: ${error.message.split("\n")[0]}`);
  }
}

if (lists.length === 0 || problems.length > 0) {
  console.error(["These pages would fail once deployed:", ...problems].join("\n"));
  process.exit(1);
}
console.log(`All ${lists.length} parts of the server start with the files the host receives.`);
