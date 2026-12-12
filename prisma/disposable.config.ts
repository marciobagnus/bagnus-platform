// Explicit local-test configuration. Never loads dotenv or the pilot configuration.
import { defineConfig } from "prisma/config";

const url = process.env.INTAKE_TEST_DATABASE_URL;
if (!url) throw new Error("INTAKE_TEST_DATABASE_URL is required");
const target = new URL(url);
if (!/^postgres(?:ql)?:$/.test(target.protocol) || target.hostname !== "127.0.0.1" || target.hash ||
    [...target.searchParams].some(([key, value]) => key !== "schema" || value !== "public") || target.searchParams.getAll("schema").length > 1 ||
    !/^\/bagnus_intake_test_[a-z0-9_]+$/.test(target.pathname)) {
  throw new Error("Only a disposable loopback intake test database is permitted");
}

export default defineConfig({
  schema: "schema.prisma",
  migrations: { path: "migrations" },
  datasource: { url },
});
