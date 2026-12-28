import { loadEnvFiles, runCli } from "./run-cli.mjs";

loadEnvFiles();
await runCli("migrate-profile-status-not-verified-cli.ts");
