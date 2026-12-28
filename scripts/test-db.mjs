import path from "path";
import { loadEnvFiles, runCli } from "./run-cli.mjs";

loadEnvFiles();
process.env.NODE_ENV ??= "test";
if (!process.env.FIRESTORE_EMULATOR_HOST && !process.env.VMV_FIREBASE_PROJECT_ID) {
  process.env.VASTALLY_DB_MODE ??= "local-test-db";
}
if (process.env.VASTALLY_DB_MODE === "local-test-db") {
  process.env.VASTALLY_TEST_DB_PATH ??= path.join("data", "test-db", "vastally-test.json");
}
await runCli("test-db-cli.ts");
