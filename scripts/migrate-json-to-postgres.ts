import { readFile } from "node:fs/promises";
import { prisma, mutateStore } from "../src/lib/db";
import type { Store } from "../src/lib/types";
async function main() {
  const source = JSON.parse(
    await readFile(process.argv[2] || "data/mock.json", "utf8"),
  ) as Store;
  if (await prisma().user.count())
    throw new Error("Database đã có dữ liệu. Không ghi đè hoặc nhập trùng.");
  source.users = source.users.map((user) => ({
    ...user,
    role: user.role === "admin" ? "admin" : "user",
  }));
  await mutateStore((store) => Object.assign(store, source));
  const counts = {
    users: await prisma().user.count(),
    fanpages: await prisma().fanpage.count(),
    posts: await prisma().post.count(),
    checks: await prisma().manualCheck.count(),
  };
  if (
    counts.users !== source.users.length ||
    counts.fanpages !== source.fanpages.length ||
    counts.posts !== source.posts.length ||
    counts.checks !== source.manualChecks.length
  )
    throw new Error("Số bản ghi sau di chuyển không khớp");
  console.log("Di chuyển PostgreSQL thành công", counts);
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma().$disconnect());
