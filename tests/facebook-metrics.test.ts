import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { storiesFromPageResponse } from "../scripts/facebook-story-data.mjs";
test("Page metric reader distinguishes likes from all reactions, unknown from zero, and excludes comments", () => {
  const target = { pageId: "123", name: "Page" };
  const story = {
    __typename: "Story",
    post_id: "456",
    actors: [{ id: "123" }],
    creation_time: 1795701600,
    feedback: {
      reaction_count: { count: 999 },
      top_reactions: {
        edges: [{ node: { reaction_type: "LIKE" }, reaction_count: 12 }],
      },
      comment_count: { total_count: 0 },
      share_count: { count: 7 },
    },
    comments: [{ __typename: "Comment", share_count: { count: 99999 } }],
  };
  let [post] = storiesFromPageResponse(JSON.stringify(story), target);
  assert.equal(post.likes, 12);
  assert.equal(post.comments, 0);
  assert.equal(post.shares, 7);
  const { top_reactions, ...feedback } = story.feedback;
  [post] = storiesFromPageResponse(
    JSON.stringify({ ...story, feedback }),
    target,
  );
  assert.equal(post.likes, null);
  assert.equal(
    post.createdTime,
    new Date(story.creation_time * 1000).toISOString(),
  );
});
test("visible post metrics reject rounded counts and conflicting feedback instead of inventing exact values", () => {
  let labels = [
    "17 lượt thích",
    "1,234 bình luận",
    "1.2K chia sẻ",
    "All reactions: 100",
  ];
  const root = {
    querySelectorAll: (selector: string): unknown[] =>
      selector === "a[href]"
        ? [{ href: "https://www.facebook.com/123/posts/456" }]
        : labels.map((text) => ({
            textContent: text,
            childElementCount: 0,
            closest: (selector: string) =>
              selector === '[role="article"]' ? root : null,
            getClientRects: () => [{}],
            getAttribute: () => null,
          })),
  };
  const source = readFileSync(
    "scripts/facebook-post-metrics.mjs",
    "utf8",
  ).replace("export function", "function");
  const read = () =>
    runInNewContext(source + '\nreadPostMetrics("456")', {
      document: { querySelectorAll: () => [root] },
    });
  assert.equal(read().likes, 17);
  assert.equal(read().comments, 1234);
  assert.equal(read().shares, null);
  labels.push("19 lượt thích");
  assert.equal(read().likes, null);
});
