// Parse only Story fields from JSON responses the Facebook UI has already requested.
// This module never sends requests, constructs GraphQL queries, or reads authentication fields.
export function storiesFromPageResponse(text, target) {
  if (
    typeof text !== "string" ||
    text.length > 15000000 ||
    !text.includes('"post_id"') ||
    !text.includes('"creation_time"')
  )
    return [];
  const skip = new Set([
    "comments",
    "comment",
    "top_level_comments",
    "attached_story",
    "reshared_story",
    "related_stories",
    "quoted_post",
  ]);
  const posts = new Map();
  let budget = 200000;
  function find(node, key, id, depth = 0) {
    if (
      !node ||
      typeof node !== "object" ||
      depth > 16 ||
      node.__typename === "Comment" ||
      (id && node.post_id && String(node.post_id) !== id)
    )
      return null;
    if (node[key] !== undefined && node[key] !== null) return node[key];
    for (const [k, v] of Object.entries(node))
      if (!skip.has(k) && v && typeof v === "object") {
        const result = find(v, key, id, depth + 1);
        if (result !== null) return result;
      }
    return null;
  }
  function visit(node) {
    if (
      !node ||
      typeof node !== "object" ||
      --budget < 0 ||
      node.__typename === "Comment"
    )
      return;
    if (node.__typename === "Story") {
      const id = String(node.post_id || find(node, "post_id", "") || "");
      if (id) {
        const actors = find(node, "actors", id),
          created = find(node, "creation_time", id);
        const owned =
          Array.isArray(actors) &&
          actors.some((a) =>
            target.pageId
              ? String(a.id) === target.pageId
              : String(a.name || "")
                  .normalize("NFKC")
                  .toLowerCase() ===
                target.name.normalize("NFKC").toLowerCase(),
          );
        if (
          owned &&
          typeof created === "number" &&
          created > 1104537600 &&
          created < Date.now() / 1000 + 300
        ) {
          const message = find(node, "message", id);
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
          const reactions = find(node, "top_reactions", id);
          const like = reactions?.edges?.find(
            (edge) =>
              edge.node?.reaction_type === "LIKE" ||
              edge.node?.reaction_type === 1,
          );
          const likes =
            count(find(node, "like_count", id)) ?? number(like?.reaction_count);
          const comments = count(find(node, "comment_count", id));
          const shares = count(find(node, "share_count", id));
          const url = `https://www.facebook.com/${target.pageId || actors[0].id}/posts/${id}`;
          posts.set(url, {
            url,
            hints: [new Date(created * 1000).toISOString()],
            createdTime: new Date(created * 1000).toISOString(),
            likes,
            comments,
            shares,
            message:
              typeof message === "string" ? message : message?.text || "",
          });
        }
      }
    }
    for (const [k, v] of Object.entries(node))
      if (!skip.has(k) && v && typeof v === "object") visit(v);
  }
  const cleaned = text.replace(/^for\s*\(;;\);\s*/, "");
  try {
    visit(JSON.parse(cleaned));
  } catch {
    for (const line of cleaned.split("\n"))
      try {
        visit(JSON.parse(line));
      } catch {}
  }
  return [...posts.values()];
}
