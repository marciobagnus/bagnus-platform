// Creates its own loopback PostgreSQL cluster. Does not load any environment file.
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import pg from "pg";

const root = fileURLToPath(new URL("../", import.meta.url));
const temporaryRoot = realpathSync(tmpdir());
const directory = mkdtempSync(join(temporaryRoot, "bagnus-intake-test-"));
const data = join(directory, "data");
const binary = name => process.platform === "win32"
  ? join(process.env.INTAKE_POSTGRES_BIN ?? "C:\\Program Files\\PostgreSQL\\18\\bin", `${name}.exe`)
  : process.env.INTAKE_POSTGRES_BIN ? join(process.env.INTAKE_POSTGRES_BIN, name) : name;
const env = { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1", NEXT_TELEMETRY_DISABLED: "1" };
for (const key of Object.keys(env)) if (/^(DATABASE_URL$|INTAKE_TEST_DATABASE_URL$|PG|GROQ_|WHATSAPP_|POC_|INTAKE_ASSISTANT_|NODE_OPTIONS$)/.test(key)) delete env[key];
const run = (command, args, capture = false) => {
  // A Windows postmaster inherits pipe handles: pg_ctl can exit while a piped
  // spawnSync still waits for EOF. Startup commands therefore use no pipes.
  const result = spawnSync(command, args, { cwd: root, env, encoding: "utf8", stdio: capture ? "ignore" : "inherit", windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(`Disposable test command failed: ${basename(command)} (exit ${result.status})`);
  return result.stdout;
};
const probe = createServer();
await new Promise((done, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", done); });
const port = probe.address().port;
await new Promise(done => probe.close(done));
let started = false;
try {
  run(binary("initdb"), ["-D", data, "-U", "intake_test", "-A", "trust", "--no-locale", "--encoding=UTF8"], true);
  run(binary("pg_ctl"), ["-D", data, "-l", join(directory, "postgres.log"), "-o", `-h 127.0.0.1 -p ${port}`, "-w", "start"], true);
  started = true;
  run(binary("createdb"), ["-h", "127.0.0.1", "-p", String(port), "-U", "intake_test", "bagnus_intake_test_h1"], true);
  env.INTAKE_TEST_DATABASE_URL = `postgresql://intake_test@127.0.0.1:${port}/bagnus_intake_test_h1`;
  env.DATABASE_URL = env.INTAKE_TEST_DATABASE_URL;
  const check = new pg.Client({ connectionString: env.INTAKE_TEST_DATABASE_URL });
  try {
    await check.connect();
    const result = await check.query("SELECT current_database() AS db, host(inet_server_addr()) AS host, inet_server_port() AS port");
    const actual = result.rows[0];
    if (actual.db !== "bagnus_intake_test_h1" || actual.host !== "127.0.0.1" || actual.port !== port) throw new Error("Unexpected database identity");
    console.log(JSON.stringify({ database: actual.db, host: actual.host, port, disposable: true, verified: true }));
  } finally { await check.end(); }
  // Only the freshly verified cluster receives migrations and test records.
  const cli = join(root, "node_modules/prisma/build/index.js");
  for (const args of [["validate"], ["migrate", "deploy"], ["generate"]]) {
    run(process.execPath, [cli, ...args, "--config", "prisma/disposable.config.ts"]);
  }
  run(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", "tests/intake-assistant/intake-h1.integration.test.ts"]);
} finally {
  if (started) run(binary("pg_ctl"), ["-D", data, "-w", "-m", "fast", "stop"], true);
  // The only recursive removal is our own mkdtemp directory, after checking its
  // resolved parent and task-specific prefix. No paths from database/env inputs.
  const actual = realpathSync(directory);
  if (dirname(actual) !== temporaryRoot || !basename(actual).startsWith("bagnus-intake-test-")) throw new Error("Unsafe cleanup path");
  rmSync(resolve(actual), { recursive: true, force: true });
}
