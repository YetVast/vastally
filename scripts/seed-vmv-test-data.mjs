import { loadEnvFiles, runCli } from "./run-cli.mjs";

loadEnvFiles();
process.env.NODE_ENV ??= "development";
await runCli("seed-vmv-test-data-cli.ts");
