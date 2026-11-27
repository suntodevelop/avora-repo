import { PrismaClient } from "@prisma/client";
import { readFile } from "node:fs/promises";
const db = new PrismaClient();
try {
  const original = JSON.parse(await readFile("data/mock.json", "utf8"));
  const [users, pages, posts, checks, encoding] = await Promise.all([db.user.findMany(), db.fanpage.count(), db.post.findMany(), db.manualCheck.findMany(), db.$queryRaw`SHOW server_encoding`]);
  const passwordsPreserved = original.users.every(user => users.find(current => current.id === user.id)?.passwordHash === user.passwordHash);
  const historyPreserved = original.manualChecks.every(check => checks.some(current => current.id === check.id && current.postCount === check.postCount && current.date === check.date)) && original.posts.every(post => posts.some(current => current.id === post.id && current.message === post.message && current.createdTime.toISOString() === post.createdTime));
  if (!passwordsPreserved || !historyPreserved) throw new Error("Dữ liệu di chuyển chưa khớp");
  console.log(JSON.stringify({ database: "PostgreSQL", users: users.length, pages, posts: posts.length, checks: checks.length, roles: [...new Set(users.map(user => user.role))], passwordsPreserved, historyPreserved, encoding }));
} finally { await db.$disconnect(); }
