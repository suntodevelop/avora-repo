import assert from "node:assert/strict";
import ExcelJS from "exceljs";
const base=process.env.TEST_BASE_URL || "http://127.0.0.1:3000";
async function request(path,cookie,body){return fetch(base+path,{method:body?"POST":"GET",headers:{...(cookie?{Cookie:cookie}:{}),"Content-Type":"application/json",Origin:base},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});}
async function login(email,password){const r=await request("/api/auth",null,{email,password});assert.equal(r.status,200);return r.headers.get("set-cookie").split(";")[0];}
const admin=await login("admin@media.local","Demo@12345"),staff=await login("minh.nhat@avora.local","Avora@12345"),user=await login("viewer@avora.local","Demo@12345");
const data=await (await request("/api/data",admin)).json();
const owner=data.users.find(u=>u.email==="minh.nhat@avora.local");assert.ok(owner);
let id;
try {
 const created=await request("/api/data",admin,{action:"savePage",name:"QA disposable browser check",source:"manual",url:"https://www.facebook.com/profile.php?id=999999999977001",employeeIds:[owner.id]});assert.equal(created.status,200);id=(await created.json()).id;
 const body={pageId:id,date:"2026-11-26",employeeId:owner.id,complete:true,total:2,posts:[{url:"https://www.facebook.com/qa-disposable/posts/999999977001",time:"09:15",message:"QA disposable browser post",likes:null,comments:4,shares:null}]};
 assert.equal((await request("/api/browser-check",null,body)).status,401);
 assert.equal((await request("/api/browser-check",user,body)).status,403);
 const otherPage=data.fanpages.find(p=>!p.employeeIds.includes(owner.id));assert.ok(otherPage);
 assert.equal((await request("/api/browser-check",staff,{...body,pageId:otherPage.id})).status,403);
 assert.equal((await request("/api/browser-check",staff,body)).status,200);
 assert.equal((await request("/api/browser-check",staff,{...body,posts:[{...body.posts[0],comments:8}]})).status,200);
 const current=await (await request("/api/data",staff)).json();const posts=current.posts.filter(p=>p.fanpageId===id);assert.equal(posts.length,1);assert.equal(posts[0].comments,8);assert.equal(posts[0].likesAvailable,false);assert.equal(posts[0].sharesAvailable,false);
 const summary=await (await request("/api/summary?from=2026-11-26&to=2026-11-26",user)).json();assert.equal(summary.totalPosts,2);assert.equal(summary.posts,undefined);
 const exported=await request(`/api/export?from=2026-11-26&to=2026-11-26&page=${id}`,admin);assert.equal(exported.status,200);const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(Buffer.from(await exported.arrayBuffer()));const row=workbook.getWorksheet("Bài viết").getRow(2);assert.equal(row.getCell(2).value,"09:15:00");assert.equal(row.getCell(7).value,null);assert.equal(row.getCell(8).value,8);assert.equal(row.getCell(9).value,null);
 console.log("PASS: browser check save/update, known vs unknown metrics, nonduplicated daily total, counts-only User, scoped Staff, origin/auth and XLSX time/metrics.");
 const zip=await request("/tools/avora-browser-helper.zip",admin);assert.equal(zip.status,200);assert.equal(Buffer.from(await zip.arrayBuffer()).readUInt16LE(0),0x4b50);
} finally {if(id){const cleanup=await request("/api/data",admin,{action:"deletePage",id});assert.equal(cleanup.status,200);}}
