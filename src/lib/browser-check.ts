import { createHash } from "node:crypto";
import { z } from "zod";
import { syncWindow, vietnamTime } from "./time";
import { canManagePage } from "./permissions";
import type { Store, User, Post } from "./types";

export function postLink(value: string) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    ![
      "facebook.com",
      "www.facebook.com",
      "m.facebook.com",
      "web.facebook.com",
    ].includes(url.hostname)
  )
    throw new Error("Link bài viết phải thuộc facebook.com");
  url.hostname = "www.facebook.com";
  url.hash = "";
  const story = url.searchParams.get("story_fbid");
  if (story && /^[a-zA-Z0-9]+$/.test(story))
    return `https://www.facebook.com/story.php?story_fbid=${story}${url.searchParams.get("id") ? `&id=${url.searchParams.get("id")}` : ""}`;
  if (
    !/^\/(?:[^/]+\/posts\/[^/]+|permalink\/[^/]+|reel\/\d+|[^/]+\/videos\/\d+)\/?$/.test(
      url.pathname,
    )
  )
    throw new Error(
      "Cần link trực tiếp bài viết, không dùng link Fanpage hoặc link chia sẻ rút gọn",
    );
  return `https://www.facebook.com${url.pathname.replace(/\/$/, "")}`;
}
const metric = z.number().int().min(0).max(2147483647).nullable();
export const browserCheckSchema = z.object({
  pageId: z.string().min(1),
  date: z.iso.date(),
  employeeId: z.string().nullable(),
  complete: z.boolean(),
  total: z.number().int().min(0).max(10000).nullable(),
  note: z.string().max(2000).default(""),
  posts: z
    .array(
      z.object({
        url: z.string().max(1000),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        message: z.string().max(20000),
        likes: metric,
        comments: metric,
        shares: metric,
      }),
    )
    .max(500),
});
export function saveBrowserCheck(store: Store, actor: User, raw: unknown) {
  const input = browserCheckSchema.parse(raw);
  syncWindow(input.date);
  const page = store.fanpages.find((p) => p.id === input.pageId);
  if (!page || !canManagePage(actor, page))
    throw new Error("Không được ghi nhận Fanpage này");
  if (input.employeeId && !page.employeeIds.includes(input.employeeId))
    throw new Error("Nhân viên chưa được giao Fanpage");
  const incoming: Post[] = input.posts.map((row) => {
    const url = postLink(row.url);
    const existing = store.posts.find(
      (p) => postIdentity(p.permalinkUrl) === postIdentity(url),
    );
    if (existing && existing.fanpageId !== page.id)
      throw new Error("Bài viết đã được ghi nhận cho Fanpage khác");
    if (existing && existing.postDate !== input.date)
      throw new Error(
        "Bài viết đã được lưu ở ngày khác. Hãy kiểm tra ngày đăng",
      );
    if (existing && !existing.id.startsWith("browser:"))
      throw new Error(
        "Bài đã có từ nguồn đồng bộ khác; không ghi đè bằng bản check trình duyệt",
      );
    return {
      id:
        existing?.id ||
        `browser:${createHash("sha256")
          .update(`${page.id}|${postIdentity(url)}`)
          .digest("hex")}`,
      fanpageId: page.id,
      employeeId: input.employeeId,
      message: row.message,
      createdTime: new Date(`${input.date}T${row.time}:00+07:00`).toISOString(),
      ...vietnamTime(`${input.date}T${row.time}:00+07:00`),
      permalinkUrl: url,
      likes: row.likes ?? 0,
      comments: row.comments ?? 0,
      shares: row.shares ?? 0,
      likesAvailable: row.likes !== null,
      commentsAvailable: row.comments !== null,
      sharesAvailable: row.shares !== null,
      attribution: "manual",
      status: existing?.status || "pending",
      note: existing?.note || "",
    };
  });
  if (new Set(incoming.map((p) => p.id)).size !== incoming.length)
    throw new Error("Có link bài viết trùng nhau");
  const retained = store.posts.filter(
    (p) =>
      !(
        p.fanpageId === page.id &&
        p.postDate === input.date &&
        p.id.startsWith("browser:")
      ),
  );
  const count =
    retained.filter((p) => p.fanpageId === page.id && p.postDate === input.date)
      .length + incoming.length;
  if (input.complete && (input.total === null || input.total < count))
    throw new Error(
      "Tổng số bài phải lớn hơn hoặc bằng số bài chi tiết đã lưu",
    );
  const prior = store.manualChecks.find(
    (c) =>
      c.fanpageId === page.id &&
      c.date === input.date &&
      c.sourceFile === "browser-review",
  );
  if (
    prior &&
    !input.complete &&
    prior.postCount !== null &&
    count > prior.postCount
  )
    throw new Error(
      "Số bài chi tiết vượt tổng đã xác nhận. Hãy xác nhận lại tổng số bài",
    );
  store.posts = [...retained, ...incoming];
  if (input.complete) {
    const check = {
      id: prior?.id || `browser-check:${page.id}:${input.date}`,
      fanpageId: page.id,
      employeeId: input.employeeId,
      date: input.date,
      postCount: input.total,
      commentCount: null,
      postCountRaw: String(input.total),
      commentCountRaw: "",
      checked: true,
      note: input.note,
      sourceFile: "browser-review",
      sourceSheet: "Kiểm tra trình duyệt",
      sourceRow: 0,
    };
    if (prior) Object.assign(prior, check);
    else store.manualChecks.push(check);
  }
  return {
    saved: incoming.length,
    total: input.complete ? input.total : null,
    complete: input.complete,
  };
}
function postIdentity(value: string) {
  try {
    const url = new URL(postLink(value));
    const story = url.searchParams.get("story_fbid");
    if (story) return `post:${story}`;
    const match = url.pathname.match(
      /\/(posts|permalink|reel|videos)\/([^/]+)$/,
    );
    return match
      ? `${match[1] === "posts" || match[1] === "permalink" ? "post" : match[1]}:${match[2]}`
      : url.href;
  } catch {
    return value;
  }
}
