import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { storiesFromPageResponse } from "../scripts/facebook-story-data.mjs";
import {
  checkTargets,
  applyAutomaticCounts,
  type PageCheckJob,
} from "../src/lib/auto-page-check";
import { employeeReport } from "../src/lib/report";
import { createMockData } from "../src/lib/mock";
import {
  facebookUrl,
  parsePostDate,
  summarizePage,
  readRenderedFeed,
  postBelongsToPage,
} from "../scripts/facebook-page-reader.mjs";

test("rendered reader supports FeedUnit containers and never counts comment permalink timestamps as posts", () => {
  const article = (comment: boolean) => {
    const node: any = {
      innerText: comment
        ? "A person replied 6 hours ago"
        : "Punto Italia · 27 tháng 11, 2026 · Nội dung bài đăng",
      getClientRects: () => [{}],
    };
    const link = {
      getClientRects: () => [{}],
      href: `https://www.facebook.com/page/posts/123${comment ? "?comment_id=456" : ""}`,
      innerText: "27 tháng 11, 2026",
      closest: () => node,
      getAttribute: (key: string) =>
        key === "aria-label" ? "27 tháng 11, 2026" : null,
      querySelector: () => null,
    };
    node.querySelectorAll = (selector: string) =>
      selector === "a[href]" ? [link] : [];
    node.querySelector = () => null;
    node.anchor = link;
    return node;
  };
  const nodes = [article(false), article(true)];
  const doc = {
    title: "Page",
    body: { innerText: "Page posts" },
    querySelector: () => null,
    querySelectorAll: (selector: string) =>
      selector.includes('[role="main"]')
        ? []
        : selector === "a[href]"
          ? nodes.map((n) => n.anchor)
          : nodes,
  };
  const readerSource = readFileSync("scripts/facebook-page-reader.mjs", "utf8");
  const expression = readerSource
    .slice(
      readerSource.indexOf("export function readRenderedFeed"),
      readerSource.indexOf("export function summarizePage"),
    )
    .replace(/^export /, "");
  const result = runInNewContext(expression + "\nreadRenderedFeed()", {
    document: doc,
    location: { pathname: "/profile.php" },
    URL,
    Date,
  });
  assert.equal(result.posts.length, 1);
  assert.equal(result.posts[0].url, "https://www.facebook.com/page/posts/123");
  assert.match(result.posts[0].message, /Nội dung bài đăng/);
});
test("automatic check reads assigned Staff Pages once and enforces Staff scope", () => {
  const store = createMockData();
  store.users[1].role = "user";
  store.users[2].role = "user";
  const admin = store.users.find((u) => u.role === "admin")!;
  const targets = checkTargets(store, admin);
  assert.ok(targets.length);
  assert.equal(new Set(targets.map((p) => p.id)).size, targets.length);
  const own = checkTargets(store, store.users[1]);
  assert.ok(own.every((p) => p.employeeIds.includes(store.users[1].id)));
  assert.ok(
    checkTargets(store, admin, store.users[2].id).every((p) =>
      p.employeeIds.includes(store.users[2].id),
    ),
  );
});

test("document Page data yields only owned Story posts, without comments, foreign actors or authentication fields", () => {
  const source = readFileSync("scripts/facebook-page-reader.mjs", "utf8");
  const expression = source
    .slice(
      source.indexOf("export function readRenderedFeed"),
      source.indexOf("export function summarizePage"),
    )
    .replace(/^export /, "");
  const payload = {
    secret: "DO-NOT-RETURN",
    nodes: [
      {
        __typename: "Story",
        post_id: "777",
        actors: [{ id: "123", name: "Page" }],
        creation_time: Date.parse("2026-11-26T02:00:00Z") / 1000,
        message: { text: "Bài chính" },
        feedback: {
          comments: [
            {
              __typename: "Comment",
              post_id: "999",
              actors: [{ id: "123" }],
              creation_time: Date.now() / 1000,
              message: { text: "Bình luận" },
            },
          ],
        },
      },
      {
        __typename: "Story",
        post_id: "888",
        actors: [{ id: "456" }],
        creation_time: Date.parse("2026-11-26T02:00:00Z") / 1000,
        message: { text: "Trang khác" },
      },
    ],
  };
  const doc = {
    title: "Page",
    body: { innerText: "Page" },
    querySelector: () => null,
    querySelectorAll: (selector: string) =>
      selector === 'script[type="application/json"]'
        ? [{ textContent: JSON.stringify(payload) }]
        : [],
  };
  const result = runInNewContext(
    expression + '\nreadRenderedFeed({pageId:"123",name:"Page"})',
    { document: doc, location: { pathname: "/profile.php" }, URL, Date },
  );
  assert.equal(result.embeddedPosts.length, 1);
  assert.equal(result.embeddedPosts[0].message, "Bài chính");
  assert.equal(
    result.embeddedPosts[0].url,
    "https://www.facebook.com/123/posts/777",
  );
  assert.equal(JSON.stringify(result).includes("DO-NOT-RETURN"), false);
});
test("Facebook reader validates URLs and exact or unambiguous Vietnamese dates", () => {
  assert.equal(
    postBelongsToPage("https://www.facebook.com/123/posts/777", {
      pageId: "123",
    }),
    true,
  );
  assert.equal(
    postBelongsToPage("https://www.facebook.com/456/posts/777", {
      pageId: "123",
    }),
    false,
  );
  assert.equal(
    postBelongsToPage("https://www.facebook.com/123/posts/777?comment_id=999", {
      pageId: "123",
    }),
    false,
  );
  assert.equal(
    facebookUrl("https://www.facebook.com/profile.php?id=123&ref=tracking"),
    "https://www.facebook.com/profile.php?id=123",
  );
  for (const url of [
    "http://facebook.com/page",
    "https://evil.example/page",
    "https://facebook.com/login",
    "https://facebook.com:444/page",
    "https://user:pass@facebook.com/page",
  ])
    assert.throws(() => facebookUrl(url));
  assert.equal(
    parsePostDate(["Thứ Sáu, 27 tháng 11, 2026 lúc 09:00"]),
    "2026-11-27",
  );
  assert.equal(
    parsePostDate(["Friday, November 27, 2026 at 9:00 AM"]),
    "2026-11-27",
  );
  assert.equal(parsePostDate(["2026-11-26T18:00:00Z"]), "2026-11-27");
  assert.equal(
    parsePostDate(["1 giờ"], Date.parse("2026-11-26T18:30:00Z")),
    null,
  );
  assert.equal(
    parsePostDate(["1 giờ"], Date.parse("2026-11-27T03:30:00Z")),
    "2026-11-27",
  );
  assert.equal(parsePostDate(["27 tháng 11"]), null);
});

test("already-delivered response data joins Story sections and rejects comments/foreign actors without exposing unrelated fields", () => {
  const payload = {
    privateValue: "KEEP-PRIVATE",
    data: {
      __typename: "Story",
      comet_sections: {
        feedback: { story: { __typename: "Story", post_id: "777" } },
        content: {
          story: {
            actors: [{ id: "123", name: "Page" }],
            creation_time: Date.parse("2026-11-26T02:00:00Z") / 1000,
            message: { text: "Bài thật" },
          },
        },
      },
      comments: [
        {
          __typename: "Comment",
          post_id: "888",
          creation_time: Date.now() / 1000,
        },
      ],
    },
  };
  const posts = storiesFromPageResponse("for (;;);" + JSON.stringify(payload), {
    pageId: "123",
    name: "Page",
  });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].message, "Bài thật");
  assert.equal(
    storiesFromPageResponse(JSON.stringify(payload), {
      pageId: "456",
      name: "Other",
    }).length,
    0,
  );
  assert.equal(JSON.stringify(posts).includes("KEEP-PRIVATE"), false);
});
test("counts deduplicate posts, filter selected date, and never infer a complete zero from stalled scrolling", () => {
  const post = {
    url: "https://www.facebook.com/page/posts/123",
    message: "Hi",
    hints: ["27 tháng 11, 2026"],
  };
  const unknown = {
    ...post,
    url: "https://www.facebook.com/page/posts/456",
    hints: [],
  };
  const old = {
    ...post,
    url: "https://www.facebook.com/page/posts/789",
    hints: ["26 tháng 11, 2026"],
  };
  const result = summarizePage([post, post, old], "2026-11-27", true);
  assert.equal(result.count, 1);
  assert.equal(result.complete, true);
  assert.equal(
    summarizePage([post, unknown], "2026-11-27", true).complete,
    false,
  );
  assert.equal(summarizePage([], "2026-11-27", false).complete, false);
  assert.equal(summarizePage([], "2026-11-27", true).complete, true);
});
test("only completed Page counts persist, replacing that day's total without changing Excel or counting details twice", () => {
  const store = createMockData();
  const page = store.fanpages[0];
  page.source = "manual";
  page.employeeIds = [store.users[1].id];
  store.users[1].role = "user";
  store.posts = [];
  const job: PageCheckJob = {
    id: "test",
    actorId: "admin",
    mode: "check",
    date: "2026-11-27",
    status: "done",
    createdAt: "",
    updatedAt: "",
    targets: [],
    results: [
      {
        id: page.id,
        name: page.name,
        url: page.url,
        employeeIds: page.employeeIds,
        status: "complete",
        count: 4,
        complete: true,
        message: "",
        posts: [],
      },
    ],
  };
  assert.equal(applyAutomaticCounts(store, job), 1);
  assert.equal(applyAutomaticCounts(store, job), 1);
  assert.equal(
    store.manualChecks.filter((c) => c.sourceFile === "browser-auto").length,
    1,
  );
  assert.equal(
    employeeReport(
      store,
      new URLSearchParams({ from: job.date, to: job.date }),
    ).reduce((s, r) => s + r.posts, 0),
    4,
  );
  const before = JSON.stringify(store);
  assert.equal(
    applyAutomaticCounts(store, {
      ...job,
      results: [
        { ...job.results[0], status: "partial", complete: false, count: 0 },
      ],
    }),
    0,
  );
  assert.equal(JSON.stringify(store), before);
});
