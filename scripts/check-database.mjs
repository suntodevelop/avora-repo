import { PrismaClient } from "@prisma/client";
export const db = new PrismaClient();
export async function persistPageResult(job, result) {
  // The same advisory lock as app mutations prevents a stale store snapshot overwriting worker results.
  await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(78219201)`;
      const actor = await tx.user.findUnique({ where: { id: job.actorId } });
      if (actor?.role !== "admin")
        throw new Error("Quyền chạy check đã thay đổi");
      const page = await tx.fanpage.findUnique({
        where: { id: result.id },
        include: { employees: true },
      });
      if (
        !page ||
        page.url !== result.url ||
        JSON.stringify(page.employees.map((e) => e.userId).sort()) !==
          JSON.stringify([...result.employeeIds].sort())
      )
        return;
      for (const observed of result.posts) {
        if (
          !observed.createdTime ||
          !Number.isFinite(Date.parse(observed.createdTime))
        )
          continue;
        const date = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Ho_Chi_Minh",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date(observed.createdTime));
        if (date !== job.date || date !== observed.date) continue;
        const url = new URL(observed.url);
        const storyId =
          url.searchParams.get("story_fbid") ||
          url.pathname.match(/\/posts\/([^/]+)/)?.[1];
        if (!storyId || !/^[a-zA-Z0-9_]+$/.test(storyId)) continue;
        const existing = await tx.post.findFirst({
          where: { fanpageId: page.id, permalinkUrl: observed.url },
        });
        const postId = existing?.id || `${page.pageId || page.id}_${storyId}`;
        const value = (key) =>
          Number.isInteger(observed[key]) &&
          observed[key] >= 0 &&
          observed[key] <= 2147483647
            ? observed[key]
            : null;
        const likes = value("likes"),
          comments = value("comments"),
          shares = value("shares");
        const data = {
          fanpageId: page.id,
          employeeId:
            page.employees.length === 1 ? page.employees[0].userId : null,
          message: observed.message || "",
          createdTime: new Date(observed.createdTime),
          postDate: date,
          postHour: Number(
            new Intl.DateTimeFormat("en-GB", {
              timeZone: "Asia/Ho_Chi_Minh",
              hour: "2-digit",
              hourCycle: "h23",
            }).format(new Date(observed.createdTime)),
          ),
          permalinkUrl: observed.url,
          likes: likes ?? 0,
          comments: comments ?? 0,
          shares: shares ?? 0,
          likesAvailable: likes !== null,
          commentsAvailable: comments !== null,
          sharesAvailable: shares !== null,
          attribution: "browser-auto",
          lastCheckedAt: result.capturedAt,
        };
        await tx.post.upsert({
          where: { id: postId },
          create: { id: postId, ...data, status: "pending", note: "" },
          update: data,
        });
        await tx.postMetricSnapshot.upsert({
          where: { runId_postId: { runId: job.id, postId } },
          create: {
            id: `${job.id}:${postId}`,
            runId: job.id,
            postId,
            likes,
            comments,
            shares,
            capturedAt: new Date(result.capturedAt),
          },
          update: {
            likes,
            comments,
            shares,
            capturedAt: new Date(result.capturedAt),
          },
        });
      }
      // Only a proven complete Page/day can replace its authoritative total.
      if (result.complete && result.count !== null) {
        const record = {
          fanpageId: page.id,
          employeeId:
            page.employees.length === 1 ? page.employees[0].userId : null,
          date: job.date,
          postCount: result.count,
          commentCount: null,
          postCountRaw: String(result.count),
          commentCountRaw: "",
          checked: true,
          note: `Phiên check ${job.id}`,
          sourceFile: "browser-auto",
          sourceSheet: "Check Page tự động",
          sourceRow: 0,
        };
        await tx.manualCheck.upsert({
          where: { id: `browser-check:${page.id}:${job.date}` },
          create: { id: `browser-check:${page.id}:${job.date}`, ...record },
          update: record,
        });
      }
      await tx.fanpage.update({
        where: { id: page.id },
        data: { lastSync: result.capturedAt },
      });
    },
    { timeout: 60000 },
  );
}
