import { chromium } from "playwright-core";
import { db, persistPageResult } from "./check-database.mjs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { storiesFromPageResponse } from "./facebook-story-data.mjs";
import { readPostMetrics } from "./facebook-post-metrics.mjs";
import {
  facebookUrl,
  readRenderedFeed,
  summarizePage,
  parsePostDate,
  postBelongsToPage,
} from "./facebook-page-reader.mjs";
const id = process.argv[2];
if (!/^[a-f0-9-]{36}$/.test(id || "")) throw new Error("Invalid job");
const dir = path.join(process.cwd(), "data", "facebook-check");
const run = await db.checkRun.findUnique({ where: { id } });
if (!run) throw new Error("Không tìm thấy phiên check trong PostgreSQL");
const job = run.payload;
const signal = async (name) => {
  try {
    const run = await db.checkRun.findUnique({ where: { id } });
    return name === "cancel" ? run?.cancelRequested : run?.finishRequested;
  } catch {
    return false;
  }
};
async function save() {
  job.updatedAt = new Date().toISOString();
  await db.checkRun.update({
    where: { id },
    data: { status: job.status, payload: job, workerPid: process.pid },
  });
}
let context;
let heartbeat;
try {
  heartbeat = setInterval(() => {
    db.checkRun
      .update({ where: { id }, data: { updatedAt: new Date() } })
      .catch(() => {});
  }, 5000);
  const profile = path.join(
    dir,
    "browser-profile",
    createHash("sha256").update(job.actorId).digest("hex").slice(0, 24),
  );
  await mkdir(profile, { recursive: true });
  let channel = "chrome";
  try {
    context = await chromium.launchPersistentContext(profile, {
      channel,
      headless: false,
      locale: "vi-VN",
      timezoneId: "Asia/Ho_Chi_Minh",
      viewport: { width: 1440, height: 1000 },
    });
  } catch {
    channel = "msedge";
    context = await chromium.launchPersistentContext(profile, {
      channel,
      headless: false,
      locale: "vi-VN",
      timezoneId: "Asia/Ho_Chi_Minh",
      viewport: { width: 1440, height: 1000 },
    });
  }
  context.setDefaultTimeout(7000);
  const page = context.pages()[0] || (await context.newPage());
  let responseTarget = null;
  let deliveredPosts = [];
  page.on("response", (response) => {
    const target = responseTarget,
      bucket = deliveredPosts;
    if (
      !target ||
      !["xhr", "fetch"].includes(response.request().resourceType())
    )
      return;
    try {
      if (
        ![
          "www.facebook.com",
          "facebook.com",
          "m.facebook.com",
          "web.facebook.com",
        ].includes(new URL(response.url()).hostname)
      )
        return;
    } catch {
      return;
    }
    if (!/json|javascript/.test(response.headers()["content-type"] || ""))
      return;
    void response
      .text()
      .then((text) => bucket.push(...storiesFromPageResponse(text, target)))
      .catch(() => {});
  });
  if (job.mode === "login") {
    await page.goto("https://www.facebook.com/", {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });
    job.status = "waiting_login";
    await save();
    const deadline = Date.now() + 10 * 60 * 1000;
    while (Date.now() < deadline && !(await signal("cancel"))) {
      if (await signal("finish")) {
        const state = await page.evaluate(readRenderedFeed);
        if (state.login || state.blocked) {
          job.message =
            "Facebook vẫn đang yêu cầu đăng nhập/xác minh. Hoàn tất trong cửa sổ Chrome rồi bấm xác nhận lại.";
          await db.checkRun.update({
            where: { id },
            data: { finishRequested: false },
          });
          await save();
        } else {
          job.status = "done";
          job.message = "Đã lưu phiên trình duyệt check trên máy này.";
          break;
        }
      }
      if (context.pages().length === 0)
        throw new Error(
          "Bạn đã đóng trình duyệt. Mở đăng nhập lại để lưu phiên.",
        );
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (job.status !== "done") {
      job.status = "cancelled";
      job.message = "Đã dừng đăng nhập.";
    }
  } else {
    job.status = "running";
    await save();
    for (const target of job.targets) {
      if (await signal("cancel")) {
        job.status = "cancelled";
        break;
      }
      job.current = target.name;
      await save();
      let abortRemaining = false;
      try {
        const pageUrl = new URL(target.url);
        // A URL copied from the Reels tab must not restrict a complete Page check to Reels only.
        const navigationUrl = new URL(target.url);
        navigationUrl.searchParams.delete("sk");
        responseTarget = {
          url: target.url,
          pageId:
            pageUrl.searchParams.get("id") ||
            (/^\/\d+\/?$/.test(pageUrl.pathname)
              ? pageUrl.pathname.replaceAll("/", "")
              : null),
          name: target.name,
        };
        deliveredPosts = [];
        await page.goto(facebookUrl(navigationUrl.href), {
          waitUntil: "domcontentloaded",
          timeout: 45000,
        });
        await page
          .locator(
            'a[href*="/posts/"],a[href*="story_fbid"],a[href*="/photo"],a[href*="/reel/"],a[href*="/videos/"],input[type="password"]',
          )
          .first()
          .waitFor({ state: "visible", timeout: 18000 })
          .catch(() => {});
        let observations = [];
        let ended = false;
        let uncertain = false;
        let stalled = 0;
        let previous = "";
        const hovered = new Set();
        const probedCards = new Set();
        let usesEmbedded = false;
        for (let scroll = 0; scroll < 35; scroll++) {
          if (await signal("cancel")) break;
          const targetUrl = new URL(target.url);
          let state = await page.evaluate(readRenderedFeed, {
            pageId:
              targetUrl.searchParams.get("id") ||
              (/^\/\d+\/?$/.test(targetUrl.pathname)
                ? targetUrl.pathname.replaceAll("/", "")
                : null),
            name: target.name,
          });
          if (state.login) {
            abortRemaining = true;
            throw new Error("Cần đăng nhập Facebook trong trình duyệt check");
          }
          if (state.blocked) {
            abortRemaining = true;
            throw new Error(
              "Facebook yêu cầu xác minh hoặc tạm chặn. Hãy mở đăng nhập để kiểm tra",
            );
          }
          if (state.unavailable)
            throw new Error("Facebook không cho xem nội dung Fanpage này");
          if (state.embeddedPosts.length) {
            if (!usesEmbedded) observations = [];
            usesEmbedded = true;
            observations.push(...state.embeddedPosts);
          }
          if (deliveredPosts.length) {
            if (!usesEmbedded) observations = [];
            usesEmbedded = true;
            observations.push(...deliveredPosts);
            deliveredPosts.length = 0;
          }
          for (const probe of (usesEmbedded ? [] : state.probes || []).slice(
            0,
            20,
          )) {
            const identity = probe.message.slice(0, 150) + "|" + probe.hint;
            if (probedCards.has(identity) || probe.index < 0) continue;
            probedCards.add(identity);
            const link = page.locator("a").nth(probe.index);
            try {
              await page.mouse.move(0, 0);
              await link.hover({ timeout: 1800 });
              await page
                .locator('[role="tooltip"]')
                .first()
                .waitFor({ state: "visible", timeout: 1200 })
                .catch(() => {});
              const observed = await link.evaluate((el) => ({
                url: el.href,
                hints: [
                  el.innerText,
                  el.getAttribute("aria-label"),
                  el.getAttribute("title"),
                  ...(el.getAttribute("aria-describedby") || "")
                    .split(/\s+/)
                    .filter(Boolean)
                    .map((id) => document.getElementById(id)?.textContent),
                ].filter(Boolean),
              }));
              const url = new URL(observed.url);
              if (!postBelongsToPage(url.href, responseTarget)) continue;
              if (
                ![
                  "facebook.com",
                  "www.facebook.com",
                  "m.facebook.com",
                  "web.facebook.com",
                ].includes(url.hostname) ||
                ["comment_id", "reply_comment_id", "parent_comment_id"].some(
                  (k) => url.searchParams.has(k),
                )
              )
                continue;
              if (!(
                /\/(?:posts|permalink|reel|videos)\/[^/]+/.test(url.pathname) ||
                url.searchParams.has("story_fbid") ||
                url.searchParams.has("fbid")
              ))
                continue;
              const tips = await page
                .locator('[role="tooltip"]')
                .allTextContents();
              observed.hints.push(...tips);
              url.hostname = "www.facebook.com";
              url.hash = "";
              for (const key of [...url.searchParams.keys()])
                if (!["story_fbid", "id", "fbid"].includes(key))
                  url.searchParams.delete(key);
              observations.push({
                url: url.href,
                hints: observed.hints,
                message: probe.message,
              });
            } catch {}
          }
          // Hover timestamp links to reveal the full visible date, rather than guessing dates from post order.
          const unknown = (usesEmbedded ? [] : state.posts)
            .filter((p) => !parsePostDate(p.hints) && !hovered.has(p.url))
            .slice(0, 15);
          for (const post of unknown) {
            hovered.add(post.url);
            const postUrl = new URL(post.url);
            const key =
              postUrl.searchParams.get("story_fbid") ||
              postUrl.searchParams.get("fbid") ||
              postUrl.pathname.split("/").filter(Boolean).at(-1) ||
              "";
            if (!/^[a-zA-Z0-9_]+$/.test(key)) continue;
            const link = page
              .locator(`a[href*="${key}"]:not(:has(img))`)
              .first();
            if (await link.count()) {
              try {
                await page.mouse.move(0, 0);
                await link.hover({ timeout: 1800 });
              } catch {
                continue;
              }
              await page
                .locator('[role="tooltip"]')
                .first()
                .waitFor({ state: "visible", timeout: 900 })
                .catch(() => {});
              const tips = await page
                .locator('[role="tooltip"]')
                .allTextContents();
              const labels = await link.evaluate((el) =>
                [
                  el.getAttribute("aria-label"),
                  el.getAttribute("title"),
                  ...(el.getAttribute("aria-describedby") || "")
                    .split(/\s+/)
                    .filter(Boolean)
                    .map((id) => document.getElementById(id)?.textContent),
                ].filter(Boolean),
              );
              post.hints.push(...labels);
              if (tips.length) post.hints.push(...tips);
            }
          }
          if (!usesEmbedded)
            observations.push(
              ...state.posts.filter((p) =>
                postBelongsToPage(p.url, responseTarget),
              ),
            );
          if (scroll % 3 === 0) {
            const progress = summarizePage(observations, job.date, false);
            job.message = `Lượt đọc ${scroll + 1}/35 · đã thấy ${progress.count} bài đúng ngày · ${progress.unknownDates} bài chưa rõ ngày`;
            await save();
          }
          uncertain ||=
            state.unreadArticles > 0 ||
            (!usesEmbedded &&
              state.articleCount > 0 &&
              state.posts.length === 0);
          if (state.end || (state.empty && observations.length === 0)) {
            ended = true;
            break;
          }
          const signature =
            state.posts.map((p) => p.url).join("|") +
            "|" +
            new Set(observations.map((p) => p.url)).size;
          stalled = signature === previous ? stalled + 1 : 0;
          previous = signature;
          if (stalled >= 4) break;
          await page.mouse.wheel(0, 850);
          await page.waitForTimeout(1000);
        }
        const result = summarizePage(observations, job.date, ended, uncertain);
        // Opening the real permalink often exposes feedback omitted from the Page feed.
        for (const observed of result.posts.slice(0, 100)) {
          if (await signal("cancel")) break;
          if (
            [observed.likes, observed.comments, observed.shares].every(
              Number.isInteger,
            )
          )
            continue;
          const detail = await context.newPage();
          const feedback = [];
          const postId = new URL(observed.url).pathname.match(
            /\/posts\/([^/]+)/,
          )?.[1];
          detail.on("response", (response) => {
            try {
              if (
                new URL(response.url()).hostname !== "www.facebook.com" ||
                !["fetch", "xhr"].includes(response.request().resourceType()) ||
                !/json|javascript/.test(
                  response.headers()["content-type"] || "",
                )
              )
                return;
              void response
                .text()
                .then((text) =>
                  feedback.push(
                    ...storiesFromPageResponse(text, responseTarget),
                  ),
                )
                .catch(() => {});
            } catch {}
          });
          try {
            job.message = `Đang đọc chỉ số bài ${result.posts.indexOf(observed) + 1}/${result.posts.length} của ${target.name}`;
            await save();
            await detail.goto(observed.url, {
              waitUntil: "domcontentloaded",
              timeout: 25000,
            });
            await detail
              .locator('[role="article"],input[type="password"]')
              .first()
              .waitFor({ state: "visible", timeout: 7000 })
              .catch(() => {});
            await detail
              .waitForLoadState("networkidle", { timeout: 4000 })
              .catch(() => {});
            const state = await detail.evaluate(
              readRenderedFeed,
              responseTarget,
            );
            if (!state.login && !state.blocked) {
              const embedded = [...state.embeddedPosts, ...feedback].filter(
                (post) => post.url === observed.url,
              );
              const visible = postId
                ? await detail.evaluate(readPostMetrics, postId)
                : {};
              for (const key of ["likes", "comments", "shares"]) {
                const value = embedded
                  .map((post) => post[key])
                  .find(Number.isInteger);
                if (Number.isInteger(value)) observed[key] = value;
                else if (Number.isInteger(visible[key]))
                  observed[key] = visible[key];
              }
            }
          } catch {
          } finally {
            await detail.close().catch(() => {});
          }
        }
        const pageResult = {
          ...target,
          ...result,
          status: result.complete ? "complete" : "partial",
          capturedAt: new Date().toISOString(),
          message: result.complete
            ? "Đã đọc hết nội dung Facebook hiển thị"
            : "Chưa xác nhận đã đọc đủ: có thể còn bài chưa tải hoặc chưa đọc được ngày",
        };
        await persistPageResult(job, pageResult);
        job.results.push(pageResult);
      } catch (error) {
        job.results.push({
          ...target,
          status: abortRemaining ? "login_required" : "error",
          count: null,
          posts: [],
          complete: false,
          message: abortRemaining
            ? error.message
            : !target.url
              ? "Fanpage chưa có link. Nhân viên cần cập nhật URL trong Quản lý Fanpage."
              : "Không đọc được Fanpage. Kiểm tra link, quyền xem hoặc thử lại.",
        });
      }
      await save();
      if (abortRemaining) {
        job.status = "needs_login";
        break;
      }
    }
    if (job.status === "running")
      job.status = (await signal("cancel")) ? "cancelled" : "done";
  }
} catch (error) {
  job.status = "error";
  job.message = context
    ? `Phiên check bị gián đoạn (${error.code || error.name || "runtime"}). Có thể bấm Check để chạy lại bằng phiên đã đăng nhập.`
    : "Không mở được trình duyệt check. Cần cài Chrome hoặc Edge trên máy chạy server, sau đó thử lại.";
} finally {
  clearInterval(heartbeat);
  await save();
  await context?.close().catch(() => {});
  await save();
  await db.$disconnect();
}
