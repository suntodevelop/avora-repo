export function facebookUrl(value) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !["", "443"].includes(url.port) ||
    ![
      "www.facebook.com",
      "facebook.com",
      "m.facebook.com",
      "web.facebook.com",
    ].includes(url.hostname)
  )
    throw new Error("Link Fanpage không hợp lệ");
  if (
    url.pathname === "/" ||
    /\/(?:login|checkpoint|groups)\b/.test(url.pathname)
  )
    throw new Error("Cần link Fanpage cụ thể");
  url.hostname = "www.facebook.com";
  url.hash = "";
  for (const key of [...url.searchParams.keys()])
    if (key !== "id") url.searchParams.delete(key);
  return url.href;
}
export function postBelongsToPage(value, target) {
  try {
    const url = new URL(value);
    if (
      ["comment_id", "reply_comment_id", "parent_comment_id"].some((k) =>
        url.searchParams.has(k),
      )
    )
      return false;
    if (target.pageId)
      return (
        (url.searchParams.has("story_fbid") &&
          url.searchParams.get("id") === target.pageId) ||
        url.pathname.startsWith("/" + target.pageId + "/posts/") ||
        url.pathname.startsWith("/" + target.pageId + "/videos/")
      );
    const page = new URL(target.url);
    const slug = page.pathname.split("/").filter(Boolean)[0];
    return (
      !!slug &&
      url.pathname
        .toLowerCase()
        .startsWith("/" + slug.toLowerCase() + "/posts/")
    );
  } catch {
    return false;
  }
}
const vnDate = (value) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
export function parsePostDate(hints, now = Date.now()) {
  for (const raw of hints) {
    const text = String(raw || "").trim();
    if (
      /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(text) &&
      !Number.isNaN(Date.parse(text))
    )
      return vnDate(text);
    let match = text.match(
      /(\d{1,2})\s+tháng\s+(\d{1,2})(?:\s+năm|,)?\s+(\d{4})/i,
    );
    if (match) {
      const date = `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
      if (
        !Number.isNaN(Date.parse(date + "T12:00:00Z")) &&
        new Date(date + "T12:00:00Z").toISOString().slice(0, 10) === date
      )
        return date;
    }
    match = text.match(
      /(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}/i,
    );
    if (match && !Number.isNaN(Date.parse(match[0] + " 12:00:00 UTC")))
      return new Date(Date.parse(match[0] + " 12:00:00 UTC"))
        .toISOString()
        .slice(0, 10);
    if (/^(?:Hôm nay|Today)(?:\s|$)/i.test(text)) return vnDate(now);
    if (/^(?:Hôm qua|Yesterday)(?:\s|$)/i.test(text))
      return vnDate(now - 86400000);
    if (/^(?:Vừa xong|Just now)$/i.test(text)) return vnDate(now);
    match = text.match(
      /^(\d+)\s*(phút|giờ|minutes?|mins?|hours?|hrs?|h|m)(?:\s+ago)?$/i,
    );
    if (match) {
      const step = /^(giờ|hours?|hrs?|h)$/i.test(match[2]) ? 3600000 : 60000;
      const upper = now - Number(match[1]) * step,
        lower = upper - step;
      if (vnDate(upper) === vnDate(lower)) return vnDate(upper);
    }
  }
  return null;
}
// Serialized by Playwright; only rendered DOM, no hidden API calls or credential access.
export function readRenderedFeed(target = {}) {
  const embeddedPosts = [];
  const ignore = new Set([
    "feedback",
    "comments",
    "comment",
    "top_level_comments",
    "attached_story",
    "reshared_story",
    "related_stories",
    "quoted_post",
  ]);
  function findField(node, key, postId, depth = 0) {
    if (
      !node ||
      typeof node !== "object" ||
      depth > 14 ||
      node.__typename === "Comment"
    )
      return null;
    if (node.post_id && String(node.post_id) !== postId) return null;
    if (node[key] !== undefined && node[key] !== null) return node[key];
    for (const [k, value] of Object.entries(node)) {
      if (ignore.has(k)) continue;
      if (value && typeof value === "object") {
        const found = findField(value, key, postId, depth + 1);
        if (found !== null) return found;
      }
    }
    return null;
  }
  let budget = 160000;
  function visit(node) {
    if (
      !node ||
      typeof node !== "object" ||
      --budget < 0 ||
      node.__typename === "Comment"
    )
      return;
    if (node.__typename === "Story" && node.post_id) {
      const postId = String(node.post_id),
        actors = findField(node, "actors", postId),
        created = findField(node, "creation_time", postId);
      const owned =
        Array.isArray(actors) &&
        actors.some((actor) =>
          target.pageId
            ? String(actor.id) === target.pageId
            : target.name &&
              String(actor.name || "")
                .normalize("NFKC")
                .toLocaleLowerCase() ===
                target.name.normalize("NFKC").toLocaleLowerCase(),
        );
      if (
        owned &&
        typeof created === "number" &&
        created > 1104537600 &&
        created < Date.now() / 1000 + 300
      ) {
        const message = findField(node, "message", postId);
        const number = (value) =>
          Number.isInteger(value) && value >= 0 && value <= 2147483647
            ? value
            : null;
        const count = (value) =>
          number(
            typeof value === "number"
              ? value
              : (value?.total_count ?? value?.count),
          );
        const reactions = findField(node, "top_reactions", postId);
        const like = reactions?.edges?.find(
          (edge) =>
            edge.node?.reaction_type === "LIKE" ||
            edge.node?.reaction_type === 1,
        );
        embeddedPosts.push({
          url: `https://www.facebook.com/${target.pageId || actors[0].id}/posts/${postId}`,
          hints: [new Date(created * 1000).toISOString()],
          createdTime: new Date(created * 1000).toISOString(),
          likes:
            count(findField(node, "like_count", postId)) ??
            number(like?.reaction_count),
          comments: count(findField(node, "comment_count", postId)),
          shares: count(findField(node, "share_count", postId)),
          message: typeof message === "string" ? message : message?.text || "",
        });
      }
    }
    for (const [key, value] of Object.entries(node)) {
      if (!ignore.has(key) && value && typeof value === "object") visit(value);
    }
  }
  // Only read the Page data already delivered in the document; never call private endpoints or return authentication fields.
  if (target.pageId || target.name)
    for (const script of document.querySelectorAll(
      'script[type="application/json"]',
    )) {
      try {
        if (script.textContent.length < 15000000)
          visit(JSON.parse(script.textContent));
      } catch {}
    }
  const unitSelector =
    '[role="article"],[data-pagelet*="FeedUnit"],[data-pagelet*="Timeline"],[aria-posinset]';
  const posts = [];
  const probes = [];
  const allAnchors = [...document.querySelectorAll("a")];
  const probed = new Set();
  for (const message of document.querySelectorAll(
    '[data-ad-preview="message"],[data-ad-comet-preview="message"]',
  )) {
    let root = message.parentElement;
    for (let depth = 0; root && depth < 9; depth++, root = root.parentElement) {
      const candidates = [...root.querySelectorAll("a")].filter((a) => {
        if (!a.getClientRects().length) return false;
        const href = a.getAttribute("href") || "";
        if (href && !href.startsWith("#") && !href.startsWith("javascript:"))
          return false;
        const text = a.innerText.trim();
        return (
          !/^(xem thêm|see more|see translation|xem bản dịch|thích|like|share|chia sẻ)$/i.test(
            text,
          ) &&
          (a.hasAttribute("aria-describedby") ||
            /giờ|phút|tháng|hour|minute|ago|\d/.test(text))
        );
      });
      if (candidates.length) {
        for (const link of candidates.slice(0, 2)) {
          if (probed.has(link)) continue;
          probed.add(link);
          probes.push({
            index: allAnchors.indexOf(link),
            message: message.innerText.slice(0, 3000),
            hint: link.innerText.slice(0, 300),
          });
        }
        break;
      }
    }
  }
  const links = [...document.querySelectorAll("a[href]")].filter(
    (a) => a.getClientRects().length,
  );
  for (const link of links) {
    let url;
    try {
      url = new URL(link.href);
      if (
        ![
          "facebook.com",
          "www.facebook.com",
          "m.facebook.com",
          "web.facebook.com",
        ].includes(url.hostname)
      )
        continue;
      if (
        ["comment_id", "reply_comment_id", "parent_comment_id"].some((k) =>
          url.searchParams.has(k),
        )
      )
        continue;
      if (!(
        /\/(?:posts|permalink|reel|videos)\/[^/]+/.test(url.pathname) ||
        url.searchParams.has("story_fbid") ||
        (/\/photo(?:\.php)?\/?$/.test(url.pathname) &&
          url.searchParams.has("fbid"))
      ))
        continue;
    } catch {
      continue;
    }
    let root = link.closest(unitSelector);
    if (!root) {
      let ancestor = link.parentElement;
      for (
        let depth = 0;
        ancestor && depth < 10;
        depth++, ancestor = ancestor.parentElement
      ) {
        if (
          ancestor.querySelector(
            '[data-ad-preview="message"],[data-ad-comet-preview="message"]',
          )
        ) {
          root = ancestor;
          break;
        }
      }
    }
    const stamp = link.querySelector("time[datetime],abbr[data-utime]");
    const hints = [
      link.getAttribute("aria-label"),
      link.getAttribute("title"),
      link.getAttribute("data-tooltip-content"),
      link.innerText,
      stamp?.getAttribute("datetime"),
    ].filter(Boolean);
    const utime = Number(stamp?.getAttribute("data-utime"));
    if (utime > 0) hints.push(new Date(utime * 1000).toISOString());
    const message = root
      ? [
          ...root.querySelectorAll(
            '[data-ad-preview="message"],[data-ad-comet-preview="message"]',
          ),
        ]
          .map((el) => el.innerText)
          .join("\n") || root.innerText
      : "";
    url.hostname = "www.facebook.com";
    url.hash = "";
    for (const key of [...url.searchParams.keys()])
      if (!["story_fbid", "id", "fbid"].includes(key))
        url.searchParams.delete(key);
    posts.push({ url: url.href, hints, message: message.slice(0, 3000) });
  }
  const text = document.body.innerText;
  const notices = [
    ...document.querySelectorAll('[role="main"] div,[role="main"] span'),
  ]
    .filter(
      (el) => !el.closest('[role="article"]') && el.childElementCount === 0,
    )
    .map((el) => el.innerText.trim());
  return {
    embeddedPosts,
    probes,
    posts,
    articleCount: posts.length,
    unreadArticles: 0,
    login:
      !!document.querySelector('input[type="password"]') ||
      /\/login|\/checkpoint/.test(location.pathname),
    blocked:
      /captcha|confirm you.re human|xác nhận bạn là con người|tạm thời bị chặn|temporarily blocked/i.test(
        text,
      ),
    end: notices.some((t) =>
      /^(?:không còn bài viết|no more posts|you.re all caught up|bạn đã xem hết)[.!]?$/i.test(
        t,
      ),
    ),
    empty: notices.some((t) =>
      /^(?:chưa có bài viết nào|no posts available|no posts yet|không có bài viết nào để hiển thị)[.!]?$/i.test(
        t,
      ),
    ),
    unavailable:
      /nội dung này hiện không hiển thị|this content isn.t available|trang này không khả dụng/i.test(
        text,
      ),
  };
}
export function summarizePage(observations, date, ended, uncertain = false) {
  const unique = new Map();
  for (const post of observations) {
    const key =
      new URL(post.url).searchParams.get("story_fbid") ||
      post.url.match(/\/(?:posts|permalink|reel|videos)\/([^/?]+)/)?.[1] ||
      post.url;
    const previous = unique.get(key);
    unique.set(
      key,
      previous
        ? {
            ...previous,
            ...post,
            hints: [...previous.hints, ...post.hints],
            likes: post.likes ?? previous.likes ?? null,
            comments: post.comments ?? previous.comments ?? null,
            shares: post.shares ?? previous.shares ?? null,
          }
        : post,
    );
  }
  const all = [...unique.values()].map((p) => ({
    ...p,
    createdTime:
      p.createdTime || p.hints.find((hint) => /^\d{4}-\d{2}-\d{2}T/.test(hint)),
    date: parsePostDate(p.hints),
  }));
  const posts = all.filter((p) => p.date === date).map(({ hints, ...p }) => p);
  const unknown = all.filter((p) => !p.date).length;
  return {
    posts,
    count: posts.length,
    observedDates: [...new Set(all.map((p) => p.date).filter(Boolean))].sort(),
    observedSamples: all
      .filter((p) => p.date)
      .slice(0, 3)
      .map(({ hints, ...p }) => p),
    unknownDates: unknown,
    complete: ended && unknown === 0 && !uncertain,
  };
}
