import assert from "node:assert/strict";
import { isIP } from "node:net";

// Test-only: never load dotenv or accept a cloud database/connection override.
export function intakeTestDatabase(env: NodeJS.ProcessEnv) {
  const local = env.INTAKE_TEST_DATABASE_URL !== undefined;
  const url = local ? env.INTAKE_TEST_DATABASE_URL : env.GITHUB_ACTIONS === "true" ? env.DATABASE_URL : undefined;
  const invalid = () => new Error("A verified disposable loopback database is required");
  if (!url) throw invalid();
  let target: URL;
  try { target = new URL(url); } catch { throw invalid(); }
  if (!/^postgres(?:ql)?:$/.test(target.protocol) || target.hostname !== "127.0.0.1" || target.hash ||
      [...target.searchParams].some(([key, value]) => key !== "schema" || value !== "public") || target.searchParams.getAll("schema").length > 1 ||
      !target.username) throw invalid();
  const port = Number(target.port || "5432");
  let user: string;
  try { user = decodeURIComponent(target.username); } catch { throw invalid(); }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw invalid();
  if (local) {
    if (!/^\/bagnus_intake_test_[a-z0-9_]+$/.test(target.pathname)) throw invalid();
    return { mode: "local" as const, url, database: target.pathname.slice(1), user, port };
  }
  // Match this workflow's literal URL and the cluster identified by docker exec
  // against job.services.postgres.id, not an arbitrary private network address.
  const systemIdentifier = env.INTAKE_CI_POSTGRES_SYSTEM_ID;
  if (target.pathname !== "/bagnus_ci" || user !== "bagnus" || port !== 5432 ||
      !systemIdentifier || !/^[1-9]\d{0,19}$/.test(systemIdentifier)) throw invalid();
  return { mode: "github-actions" as const, url, database: "bagnus_ci", user, port, systemIdentifier };
}

export type IntakeTestIdentity = { db: string; user: string; host: string | null; port: number; systemIdentifier: string | null };

export function assertIntakeTestIdentity(config: ReturnType<typeof intakeTestDatabase>, actual: IntakeTestIdentity) {
  assert.equal(actual.db, config.database);
  assert.equal(actual.user, config.user);
  assert.equal(actual.port, config.port);
  if (config.mode === "local") assert.equal(actual.host, "127.0.0.1");
  else {
    assert.ok(actual.host && isIP(actual.host), "Expected a PostgreSQL TCP connection");
    assert.equal(actual.systemIdentifier, config.systemIdentifier, "PostgreSQL must be the disposable service of this CI job");
  }
}
