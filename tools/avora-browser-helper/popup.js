const status = document.getElementById("status");
const capture = document.getElementById("capture");
const exportButton = document.getElementById("export");
let batch;
chrome.storage.local.get("batch").then(({batch: saved}) => {batch = saved; exportButton.disabled = !batch?.posts?.length;});
capture.addEventListener("click", async () => {
  capture.disabled = true;
  try {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    const url = new URL(tab.url);
    if (!/^https:$/.test(url.protocol) || !["www.facebook.com","facebook.com","m.facebook.com","web.facebook.com"].includes(url.hostname)) throw new Error("Hãy mở Fanpage Facebook trước khi lấy bài.");
    const [{result}] = await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["extract.js"]});
    if (!result?.posts?.length) throw new Error("Chưa nhận diện được bài có link trực tiếp. Cuộn tải bài hoặc mở từng bài. Có thể thêm link thủ công trong AVORA.");
    const samePage = batch?.pageUrl === result.pageUrl;
    const map = new Map((samePage ? batch.posts : []).map(p => [p.url,p]));
    for (const post of result.posts) map.set(post.url, post);
    batch = {...result, posts: [...map.values()]};
    if (batch.posts.length > 500) throw new Error("Tối đa 500 bài mỗi file. Xuất file hiện có trước khi lấy thêm.");
    await chrome.storage.local.set({batch}); exportButton.disabled = false;
    status.textContent = `Đã gom ${batch.posts.length} bài. Chỉ là nội dung đã tải, cần kiểm tra đúng ngày và Fanpage trong AVORA.`;
  } catch (error) {status.textContent = error.message || "Không thể đọc trang.";}
  finally {capture.disabled = false;}
});
exportButton.addEventListener("click", () => {
  if (!batch?.posts?.length) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(batch,null,2)], {type:"application/json"}));
  const link = document.createElement("a"); link.href=url; link.download=`avora-facebook-check-${new Date().toISOString().slice(0,10)}.json`; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
});
document.getElementById("clear").addEventListener("click", async () => {await chrome.storage.local.remove("batch");batch=null;exportButton.disabled=true;status.textContent="Đã xóa bộ nhớ bài đã gom trên máy.";});
