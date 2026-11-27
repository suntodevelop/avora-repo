// Read a single post's visible feedback. Abbreviated/ambiguous counts remain unknown.
export function readPostMetrics(storyId) {
  const roots = [...document.querySelectorAll('[role="article"]')].filter(
    (root) =>
      [...root.querySelectorAll("a[href]")].some(
        (link) =>
          link.href.includes(storyId) &&
          !/[?&](?:comment_id|reply_comment_id)=/.test(link.href),
      ),
  );
  const root = roots.find(
    (root) => !roots.some((other) => other !== root && root.contains(other)),
  );
  if (!root) return { likes: null, comments: null, shares: null };
  const texts = new Set();
  for (const el of root.querySelectorAll('span,a,button,[role="button"]')) {
    if (
      el.closest('[role="article"]') !== root ||
      el.closest('a[href*="comment_id="]')
    )
      continue;
    if (!el.getClientRects().length) continue;
    for (const text of [
      el.childElementCount === 0 ? el.textContent : "",
      el.getAttribute("aria-label"),
    ])
      if (text) texts.add(text.trim());
  }
  const metric = (pattern) => {
    const values = new Set();
    for (const text of texts) {
      const match = text.match(pattern);
      if (!match || !/^\d{1,3}(?:[.,\s]\d{3})*$|^\d+$/.test(match[1])) continue;
      const count = Number(match[1].replace(/[.,\s]/g, ""));
      if (Number.isInteger(count) && count >= 0 && count <= 2147483647)
        values.add(count);
    }
    return values.size === 1 ? [...values][0] : null;
  };
  return {
    likes: metric(/^(\d[\d.,\s]*)\s+(?:lượt thích|likes?)$/i),
    comments: metric(/^(\d[\d.,\s]*)\s+(?:bình luận|comments?)$/i),
    shares: metric(/^(\d[\d.,\s]*)\s+(?:lượt chia sẻ|chia sẻ|shares?)$/i),
  };
}
