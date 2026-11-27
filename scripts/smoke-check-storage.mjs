import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { db, persistPageResult } from "./check-database.mjs";
const marker = `qa-check-${randomUUID()}`;
const target = { id: marker, name: "QA disposable checklist", url: "https://www.facebook.com/profile.php?id=999999999999", employeeIds: ["avora:staff:minh.nhat"] };
try {
  await db.fanpage.create({ data: { id: target.id, name: target.name, url: target.url, pageId: "999999999999", source: "manual", employees: { create: { userId: target.employeeIds[0] } } } });
  const job = { id: marker, actorId: "admin", date: "2026-11-27" };
  const result = { ...target, complete: false, count: 1, capturedAt: new Date().toISOString(), posts: [{ url: "https://www.facebook.com/999999999999/posts/888888888888", date: "2026-11-27", createdTime: "2026-11-26T17:30:00.000Z", message: "QA only", likes: null, comments: 0, shares: 7 }] };
  await persistPageResult(job, result);
  let post = await db.post.findFirst({ where: { fanpageId: target.id } });
  assert.equal(post.postDate, "2026-11-27"); assert.equal(post.postHour, 0); assert.equal(post.likesAvailable, false); assert.equal(post.commentsAvailable, true); assert.equal(post.shares, 7);
  assert.equal(await db.manualCheck.count({ where: { fanpageId: target.id } }), 0);
  result.posts[0].likes = 12; result.posts[0].shares = 9;
  await persistPageResult(job, result);
  assert.equal(await db.post.count({ where: { fanpageId: target.id } }), 1);
  assert.equal(await db.postMetricSnapshot.count({ where: { runId: job.id } }), 1);
  post = await db.post.findFirst({ where: { fanpageId: target.id } }); assert.equal(post.likes, 12); assert.equal(post.shares, 9);
  await persistPageResult({ ...job, id: marker + "-again" }, result);
  assert.equal(await db.postMetricSnapshot.count({ where: { postId: post.id } }), 2);
  await persistPageResult(job, { ...result, complete: true });
  assert.equal((await db.manualCheck.findFirst({ where: { fanpageId: target.id } })).postCount, 1);
  await persistPageResult(job, { ...result, count: 0, posts: [], complete: false });
  assert.equal((await db.manualCheck.findFirst({ where: { fanpageId: target.id } })).postCount, 1);
  await persistPageResult(job, { ...result, url: "https://facebook.com/changed", posts: [{ ...result.posts[0], likes: 999 }] });
  assert.equal((await db.post.findUnique({ where: { id: post.id } })).likes, 12);
  console.log("PASS PostgreSQL check storage: partial posts persist; UTC+7; null versus zero; repeat upsert; metric history; complete-only totals; changed assignments/URL rejected");
} finally { await db.fanpage.deleteMany({ where: { id: marker } }); await db.$disconnect(); }
