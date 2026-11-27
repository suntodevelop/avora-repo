import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { saveBrowserCheck, postLink } from "../src/lib/browser-check";
import { employeeReport } from "../src/lib/report";
import type { Store, User } from "../src/lib/types";
const staff: User = {
  id: "s",
  name: "Staff",
  email: "s@example.com",
  role: "user",
  passwordHash: "",
};
function fixture(): Store {
  return {
    users: [staff],
    fanpages: [
      {
        id: "p",
        pageId: "123",
        name: "Page",
        url: "https://facebook.com/profile.php?id=123",
        source: "manual",
        lastSync: null,
        employeeIds: [staff.id],
        tokenEncrypted: "",
      },
    ],
    posts: [],
    manualChecks: [
      {
        id: "import",
        fanpageId: "p",
        employeeId: "s",
        date: "2026-11-25",
        postCount: 5,
        commentCount: null,
        postCountRaw: "5",
        commentCountRaw: "",
        checked: true,
        note: "",
        sourceFile: "original.xlsx",
        sourceSheet: "Sheet",
        sourceRow: 1,
      },
    ],
    settings: { companyWide: false, cronEnabled: false },
  };
}
const row = {
  url: "https://www.facebook.com/demo/posts/pfbidTest?tracking=1",
  time: "09:15",
  message: "Bài test",
  likes: null,
  comments: 4,
  shares: null,
};
const body = {
  pageId: "p",
  date: "2026-11-25",
  employeeId: "s",
  complete: false,
  total: null,
  posts: [row],
};
const params = new URLSearchParams({ from: "2026-11-25", to: "2026-11-25" });
test("browser checks preserve unknown metrics, deduplicate tracking URLs and keep Excel counts from double counting", () => {
  const store = fixture();
  saveBrowserCheck(store, staff, body);
  assert.equal(store.posts[0].createdTime, "2026-11-25T02:15:00.000Z");
  assert.equal(store.posts[0].likesAvailable, false);
  assert.equal(store.posts[0].sharesAvailable, false);
  saveBrowserCheck(store, staff, {
    ...body,
    posts: [
      {
        ...row,
        url: "https://m.facebook.com/demo/posts/pfbidTest?other=2",
        comments: 8,
      },
    ],
  });
  assert.equal(store.posts.length, 1);
  assert.equal(store.posts[0].comments, 8);
  assert.equal(employeeReport(store, params)[0].posts, 5);
  assert.equal(store.manualChecks[0].postCount, 5);
  assert.equal(store.manualChecks.length, 1);
});
test("confirmed daily total supersedes Excel without duplication; explicit zero differs from not checked", () => {
  const store = fixture();
  saveBrowserCheck(store, staff, { ...body, complete: true, total: 3 });
  assert.equal(employeeReport(store, params)[0].posts, 3);
  assert.equal(store.manualChecks[0].sourceFile, "original.xlsx");
  saveBrowserCheck(store, staff, {
    ...body,
    posts: [],
    complete: true,
    total: 0,
  });
  assert.equal(store.posts.length, 0);
  const report = employeeReport(store, params)[0];
  assert.equal(report.posts, 0);
  assert.equal(report.hasCounts, true);
  const fresh = fixture();
  saveBrowserCheck(fresh, staff, { ...body, date: "2026-11-26", posts: [] });
  assert.equal(fresh.manualChecks.length, 1);
  assert.equal(
    employeeReport(
      fresh,
      new URLSearchParams({ from: "2026-11-26", to: "2026-11-26" }),
    )[0].hasCounts,
    false,
  );
});
test("browser writes enforce ownership, assignee, exact time, direct links and totals before mutation", () => {
  for (const [actor, input] of [
    [{ ...staff, id: "other" }, body],
    [staff, { ...body, employeeId: "other" }],
    [staff, { ...body, posts: [{ ...row, time: "25:00" }] }],
    [
      staff,
      { ...body, posts: [{ ...row, url: "https://evil.example/posts/123" }] },
    ],
    [staff, { ...body, posts: [row, row] }],
    [staff, { ...body, complete: true, total: 0 }],
  ] as [User, unknown][]) {
    const store = fixture();
    const before = JSON.stringify(store);
    assert.throws(() => saveBrowserCheck(store, actor, input));
    assert.equal(JSON.stringify(store), before);
  }
  assert.throws(() => postLink("https://facebook.com/profile.php?id=123"));
});
test("collector only reads rendered article data; unknown timestamp and rounded metrics remain unknown", () => {
  const code = readFileSync("tools/avora-browser-helper/extract.js", "utf8");
  const article: any = {
    getClientRects: () => [{}],
    querySelector: () => null,
  };
  const anchor = (href: string, text: string) => ({
    href,
    innerText: text,
    getAttribute: () => null,
    closest: () => article,
    querySelector: () => null,
  });
  const anchors = [
    anchor(
      "https://www.facebook.com/demo/posts/pfbidTest?tracking=x",
      "2 hours",
    ),
    anchor("https://www.facebook.com/demo/posts/pfbidTest", "12 comments"),
    anchor("https://www.facebook.com/demo/posts/pfbidTest", "1.2K likes"),
  ];
  article.querySelectorAll = (selector: string) =>
    selector === "a[href]" ? anchors : [];
  const result = runInNewContext(code, {
    URL,
    Intl,
    Date,
    Map,
    Set,
    location: {
      href: "https://www.facebook.com/profile.php?id=123&tracking=1",
    },
    document: { querySelectorAll: () => [article] },
    fetch: () => {
      throw new Error("Network forbidden");
    },
  });
  assert.equal(result.format, "avora-browser-v1");
  assert.equal(result.posts.length, 1);
  assert.equal(result.posts[0].comments, 12);
  assert.equal(result.posts[0].likes, null);
  assert.equal(result.posts[0].date, null);
  assert.equal(result.posts[0].time, null);
  assert.equal(result.pageUrl, "https://www.facebook.com/profile.php?id=123");
});
