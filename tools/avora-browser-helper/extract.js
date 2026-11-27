// Runs only after the user clicks the extension. No fetch, cookies or hidden endpoints.
(() => {
  const page = new URL(location.href); page.hash="";
  for (const key of [...page.searchParams.keys()]) if (key!=="id") page.searchParams.delete(key);
  const posts = new Map();
  const parts = value => {
    if (!value || Number.isNaN(Date.parse(value))) return {date:null,time:null};
    const formatted = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value));
    return {date:formatted.slice(0,10),time:formatted.slice(11,16)};
  };
  for (const article of document.querySelectorAll('[role="article"]')) {
    if (!article.getClientRects().length) continue;
    const anchors = [...article.querySelectorAll('a[href]')].filter(a => a.closest('[role="article"]')===article);
    const link = anchors.find(a => {try {const u=new URL(a.href);return ["www.facebook.com","facebook.com","m.facebook.com","web.facebook.com"].includes(u.hostname) && (/\/posts\/[^/]+|\/reel\/\d+|\/videos\/\d+/.test(u.pathname) || u.searchParams.has("story_fbid"));}catch{return false;}});
    if (!link) continue;
    const url = new URL(link.href);url.hostname="www.facebook.com";url.hash="";
    for (const key of [...url.searchParams.keys()]) if (!["story_fbid","id"].includes(key)) url.searchParams.delete(key);
    const stamp = link.querySelector("time[datetime], abbr[data-utime]") || article.querySelector("time[datetime], abbr[data-utime]");
    const timestamp = stamp?.getAttribute("datetime") || (stamp?.getAttribute("data-utime") ? new Date(Number(stamp.getAttribute("data-utime"))*1000).toISOString() : null);
    const message = [...article.querySelectorAll('[data-ad-preview="message"], [data-ad-comet-preview="message"]')].filter(el=>el.closest('[role="article"]')===article).map(el=>el.innerText).join("\n").slice(0,20000);
    const labels = anchors.map(a=>a.getAttribute("aria-label") || a.innerText).filter(Boolean);
    const metric = words => {
      const values = labels.map(label => label.trim().match(new RegExp(`^(\\d+)\\s+(?:${words})$`,"iu"))).filter(Boolean).map(m=>Number(m[1]));
      return new Set(values).size===1 ? values[0] : null;
    };
    // Reactions are not likes. Rounded values such as 1.2K are left unknown.
    posts.set(url.href,{url:url.href,message,...parts(timestamp),likes:metric("likes?|lượt thích"),comments:metric("comments?|bình luận"),shares:metric("shares?|lượt chia sẻ")});
  }
  return {format:"avora-browser-v1",pageUrl:page.href,capturedAt:new Date().toISOString(),posts:[...posts.values()]};
})();
