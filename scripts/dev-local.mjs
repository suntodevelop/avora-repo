import { spawn } from "node:child_process";
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
let ready = false;
try { await db.$queryRaw`SELECT 1`; ready = true; } catch {}
if (!ready) {
  const url = new URL(process.env.DATABASE_URL || "");
  if (!["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("PostgreSQL chưa kết nối được. Kiểm tra DATABASE_URL.");
  const child = spawn(process.execPath, ["--env-file=.env", "scripts/local-postgres.mjs"], { detached: true, windowsHide: true, stdio: "ignore" });
  child.unref();
  for (let attempt = 0; attempt < 40; attempt++) {
    try { await db.$queryRaw`SELECT 1`; ready = true; break; } catch { await new Promise(resolve => setTimeout(resolve, 500)); }
  }
}
await db.$disconnect();
if (!ready) throw new Error("PostgreSQL chưa sẵn sàng; chạy pnpm db:local để xem lỗi.");
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", ...process.argv.slice(2)], { stdio: "inherit", windowsHide: true });
app.on("exit", code => { process.exitCode = code || 0; });
