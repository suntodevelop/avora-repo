import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
const base = "http://127.0.0.1:3000";
async function login(email, password) {
  const response = await fetch(base + "/api/auth", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ email, password }) });
  assert.equal(response.status, 200, "login");
  return response.headers.get("set-cookie").split(";")[0];
}
async function call(cookie, path, body) {
  const response = await fetch(base + path, { method: body ? "POST" : "GET", headers: { Cookie: cookie, Origin: base, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: await response.json() };
}
const admin = await login("admin@media.local", "Demo@12345");
const marker = randomUUID();
const email = `qa.${marker}@avora.local`;
const password = "QA-local-only-12345";
let userId, pageId;
try {
  assert.equal((await call(admin, "/api/data", { action: "saveUser", name: "QA disposable user", email, password, role: "user" })).status, 200);
  const all = (await call(admin, "/api/data")).data;
  userId = all.users.find(user => user.email === email).id;
  const user = await login(email, password);
  let own = (await call(user, "/api/data")).data;
  assert.equal(own.users.length, 1); assert.equal(own.fanpages.length, 0);
  assert.equal((await call(user, "/api/data", { action: "savePage", name: "QA invalid", url: "https://example.com/not-facebook", source: "manual" })).status, 400);
  const created = await call(user, "/api/data", { action: "savePage", name: "QA disposable Page", url: "https://facebook.com/qa" + marker.replaceAll("-", ""), source: "manual", employeeIds: [userId] });
  assert.equal(created.status, 200); pageId = created.data.id;
  assert.equal((await call(user, "/api/data", { action: "savePage", id: pageId, name: "QA edited", url: "https://facebook.com/qa" + marker.replaceAll("-", ""), source: "manual", employeeIds: [userId] })).status, 200);
  own = (await call(user, "/api/data")).data;
  assert.equal(own.fanpages.length, 1); assert.equal(own.fanpages[0].name, "QA edited");
  assert.ok(!("tokenEncrypted" in own.fanpages[0]));
  assert.equal((await call(user, "/api/data", { action: "deletePage", id: all.fanpages[0].id })).status, 403);
  assert.equal((await call(user, "/api/data", { action: "saveUser", id: userId, name: "QA disposable user", email, role: "admin" })).status, 403);
  assert.equal((await call(user, "/api/data", { action: "savePage", id: pageId, name: "QA edited", url: own.fanpages[0].url, source: "manual", employeeIds: ["admin"] })).status, 403);
  assert.equal((await call(user, "/api/page-check", { action: "start", date: "2026-11-27" })).status, 403);
  assert.equal((await call(user, "/api/page-check")).status, 403);
  assert.equal((await call(user, "/api/summary")).data.totalPosts, 0);
  assert.equal((await call(admin, "/api/data", { action: "deleteUser", id: "admin" })).status, 400);
  assert.equal((await call(admin, "/api/data", { action: "saveUser", id: "admin", name: "Minh Anh", email: "admin@media.local", role: "user" })).status, 400);
  assert.equal((await call(admin, "/api/data", { action: "saveUser", id: userId, name: "QA user renamed", email, role: "user" })).status, 200);
  const exported = await fetch(base + "/api/export?from=2026-11-27&to=2026-11-27", { headers: { Cookie: admin } });
  assert.equal(exported.status, 200);
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(Buffer.from(await exported.arrayBuffer()));
  assert.ok(workbook.getWorksheet("Trạng thái check"), "Export preserves partial-check warnings");
  console.log("PASS PostgreSQL: Admin CRUD user; User CRUD own Page; cross-user reads/mutations, role escalation, check permissions and Admin protection");
} finally {
  if (pageId) assert.equal((await call(admin, "/api/data", { action: "deletePage", id: pageId })).status, 200);
  if (userId) assert.equal((await call(admin, "/api/data", { action: "deleteUser", id: userId })).status, 200);
}
