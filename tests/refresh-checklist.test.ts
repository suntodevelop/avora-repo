import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshChecklist } from "../src/lib/refresh-checklist";
import type { Store } from "../src/lib/types";
import type { SourceWorkbook } from "../src/lib/import-avora";
const user = {
  id: "staff",
  name: "Nhân viên",
  role: "staff" as const,
  email: "staff@example.com",
  passwordHash: "unchanged",
};
const page = (id: string, name: string, pageId: string | null) => ({
  id,
  name,
  pageId,
  url: pageId ? `https://facebook.com/profile.php?id=${pageId}` : "",
  employeeIds: [user.id],
  tokenEncrypted: "keep-token",
  source: "manual" as const,
  lastSync: null,
});
const source = (rows: string[][]): SourceWorkbook => ({
  source: "new.xlsx",
  sheets: [
    {
      name: "CHECK LIST",
      merged: ["A5:A8"],
      rows: rows.map((values, index) => ({
        row: index + 5,
        cells: values
          .map((value, col) => ({
            cell: `${String.fromCharCode(65 + col)}${index + 5}`,
            value,
          }))
          .filter((cell) => cell.value),
      })),
    },
  ],
});
const store = (): Store => ({
  users: [structuredClone(user)],
  fanpages: [
    page("avora:page:5", "Old name", "123456"),
    page("avora:page:6", "Removed", "987654"),
  ],
  posts: [],
  manualChecks: [],
  settings: { companyWide: false, cronEnabled: false },
});
test("refresh matches Page identity after row changes and preserves credentials/history", () => {
  const data = store();
  const workbook = source([
    [user.name, "Renamed", "https://facebook.com/profile.php?id=123456"],
    ["", "Added", "https://facebook.com/profile.php?id=555555"],
  ]);
  const result = refreshChecklist(data, workbook);
  assert.equal(result.created, 1);
  assert.equal(data.fanpages[0].name, "Renamed");
  assert.equal(data.fanpages[0].tokenEncrypted, "keep-token");
  assert.equal(data.users[0].passwordHash, "unchanged");
  assert.deepEqual(data.fanpages[1].employeeIds, []);
  assert.equal(data.fanpages.length, 3);
  assert.equal(data.manualChecks.length, 0);
  refreshChecklist(data, workbook);
  assert.equal(data.fanpages.length, 3);
});
test("blank URL retains known link; ambiguous names are reported rather than guessed", () => {
  const data = store();
  data.fanpages.push(
    page("a", "Duplicate", null),
    page("b", "Duplicate", null),
  );
  const result = refreshChecklist(
    data,
    source([
      [user.name, "Old name", ""],
      ["", "Duplicate", ""],
      ["", "Duplicate", ""],
    ]),
  );
  assert.equal(data.fanpages[0].pageId, "123456");
  assert.equal(
    data.fanpages[0].url,
    "https://facebook.com/profile.php?id=123456",
  );
  assert.deepEqual(data.fanpages[2].employeeIds, [user.id]);
  assert.equal(data.fanpages.length, 4);
  assert.ok(result.issues.some((issue) => issue.issue.includes("trùng")));
});

test("an orphan hyperlink never creates a Page or changes its owner", () => {
  const data = store();
  const result = refreshChecklist(
    data,
    source([
      [user.name, "Old name", ""],
      ["", "", "https://facebook.com/profile.php?id=987654"],
    ]),
  );
  assert.equal(result.created, 0);
  assert.ok(
    result.issues.some(
      (issue) => issue.row === 6 && issue.issue.includes("thiếu tên"),
    ),
  );
});
