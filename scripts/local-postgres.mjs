import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";
if (!process.env.DATABASE_URL) throw new Error("Thiếu DATABASE_URL trong .env");
const url = new URL(process.env.DATABASE_URL);
if (!["127.0.0.1", "localhost"].includes(url.hostname))
  throw new Error("Script chỉ dành cho PostgreSQL local");
const directory = path.resolve("data/postgres");
const pg = new EmbeddedPostgres({
  databaseDir: directory,
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  port: Number(url.port || 5432),
  persistent: true,
  authMethod: "scram-sha-256",
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", "127.0.0.1"],
  onLog: () => {},
  onError: () => {},
});
if (process.argv.includes("--stop")) {
  await pg.stop();
  console.log("PostgreSQL local đã dừng");
} else {
  if (!existsSync(path.join(directory, "PG_VERSION"))) await pg.initialise();
  const client = pg.getPgClient();
  try {
    await client.connect();
    await client.query("SELECT 1");
    await client.end();
  } catch {
    await pg.start();
  }
  const admin = pg.getPgClient();
  await admin.connect();
  const database = url.pathname.slice(1);
  if (!/^[a-z_][a-z0-9_]*$/.test(database))
    throw new Error("Tên database local không hợp lệ");
  const result = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname=$1",
    [database],
  );
  if (!result.rowCount)
    await admin.query(
      `CREATE DATABASE "${database}" ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`,
    );
  console.log(
    "PostgreSQL local đang chạy tại 127.0.0.1:" +
      url.port +
      "; database " +
      database,
  );
  await admin.end();
}
