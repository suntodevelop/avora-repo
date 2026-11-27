import { createHash } from "node:crypto";
import { hashPassword } from "./crypto";
import { parsePageInput } from "./facebook";
import type { SourceWorkbook } from "./import-avora";
import type { Fanpage, Store } from "./types";

const clean = (value: string) => value.replace(/\s+/g, " ").trim();
const key = (value: string) =>
  clean(value).normalize("NFC").toLocaleLowerCase("vi");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex").slice(0, 20);

// Refresh the directory only. Checklist counts are not verified posts and are never imported here.
export function refreshChecklist(store: Store, source: SourceWorkbook) {
  const sheet = source.sheets.find((sheet) => sheet.name === "CHECK LIST");
  if (!sheet) throw new Error("Không tìm thấy sheet CHECK LIST");
  const cells = new Map(
    sheet.rows.flatMap((row) => row.cells).map((cell) => [cell.cell, cell]),
  );
  const get = (column: string, row: number) => {
    const direct = cells.get(`${column}${row}`);
    if (direct) return direct;
    for (const range of sheet.merged) {
      const match = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
      if (
        match &&
        match[1] === column &&
        match[3] === column &&
        row >= +match[2] &&
        row <= +match[4]
      )
        return cells.get(`${column}${match[2]}`);
    }
  };
  const issues: { row: number; page: string; issue: string }[] = [];
  const assignments = new Map<string, Set<string>>();
  const staff = new Set<string>();
  const seen = new Set<string>();
  const unresolved = new Set<string>();
  let created = 0,
    updated = 0,
    newStaff = 0,
    validUrls = 0,
    blankUrls = 0;
  for (const row of sheet.rows.filter((row) => row.row >= 5)) {
    const name = clean(get("B", row.row)?.value || "");
    const employee = clean(get("A", row.row)?.value || "");
    if (!name || !employee) {
      if (get("C", row.row)?.url || get("C", row.row)?.value)
        issues.push({
          row: row.row,
          page: name,
          issue:
            "Dòng chỉ có link, thiếu tên Page hoặc nhân viên; không tự gán",
        });
      continue;
    }
    const matches = store.users.filter(
      (user) => key(user.name) === key(employee),
    );
    if (matches.length > 1 || matches.some((user) => user.role !== "staff"))
      throw new Error(
        `Tên nhân viên không duy nhất hoặc sai role: ${employee}`,
      );
    let user = matches[0];
    if (!user) {
      const id = `avora:staff:${digest(key(employee))}`;
      user = {
        id,
        name: employee,
        role: "staff",
        email: `staff.${digest(key(employee))}@avora.local`,
        passwordHash: hashPassword("Avora@12345"),
      };
      store.users.push(user);
      newStaff++;
    }
    staff.add(user.id);
    const raw = clean(get("C", row.row)?.url || get("C", row.row)?.value || "");
    let pageId: string | null = null;
    if (raw) {
      try {
        pageId = parsePageInput(raw);
        validUrls++;
      } catch {
        issues.push({
          row: row.row,
          page: name,
          issue: "Link không hợp lệ; giữ link cũ nếu có",
        });
      }
    } else {
      blankUrls++;
      issues.push({
        row: row.row,
        page: name,
        issue: "File thiếu URL; giữ link cũ nếu có",
      });
    }
    const identity = pageId
      ? `id:${pageId.toLowerCase()}`
      : `name:${key(name)}`;
    const duplicate = `${identity}:${user.id}`;
    if (seen.has(duplicate)) {
      issues.push({
        row: row.row,
        page: name,
        issue: "Dòng lặp, không tạo thêm Page",
      });
      continue;
    }
    seen.add(duplicate);
    const byId = pageId
      ? store.fanpages.filter(
          (page) => page.pageId?.toLowerCase() === pageId!.toLowerCase(),
        )
      : [];
    const byName = store.fanpages.filter(
      (page) => key(page.name) === key(name),
    );
    if (byId.length > 1 || (!byId.length && byName.length > 1)) {
      byName.forEach((page) => unresolved.add(page.id));
      issues.push({
        row: row.row,
        page: name,
        issue:
          "Tên Page trùng và chưa có URL để phân biệt; giữ nguyên các bản ghi cũ",
      });
      continue;
    }
    // A different numeric identity is a new Page, even if its display name was reused.
    let page: Fanpage | undefined =
      byId[0] ||
      byName.find(
        (page) =>
          !page.pageId ||
          !pageId ||
          page.pageId.toLowerCase() === pageId.toLowerCase(),
      );
    if (!page) {
      page = {
        id: `avora:page:current:${digest(identity)}`,
        name,
        pageId,
        url: pageId ? raw : "",
        tokenEncrypted: "",
        source: "manual",
        lastSync: null,
        employeeIds: [],
      };
      store.fanpages.push(page);
      created++;
    } else updated++;
    page.name = name;
    if (pageId) {
      page.pageId = pageId;
      page.url = raw;
    }
    page.trackingStatus = clean(get("D", row.row)?.value || "");
    page.topic = clean(get("E", row.row)?.value || "");
    page.note = clean(get("H", row.row)?.value || "");
    if (!assignments.has(page.id)) assignments.set(page.id, new Set());
    assignments.get(page.id)!.add(user.id);
  }
  if (!assignments.size) throw new Error("Checklist không có Fanpage hợp lệ");
  const released: { id: string; name: string }[] = [];
  for (const page of store.fanpages) {
    const assigned = assignments.get(page.id);
    if (assigned) page.employeeIds = [...assigned];
    else if (page.id.startsWith("avora:page:") && !unresolved.has(page.id)) {
      const previous = page.employeeIds.length;
      page.employeeIds = page.employeeIds.filter((id) => !staff.has(id));
      if (page.employeeIds.length !== previous)
        released.push({ id: page.id, name: page.name });
    }
  }
  return {
    source: source.source,
    staff: staff.size,
    newStaff,
    pages: assignments.size,
    created,
    updated,
    validUrls,
    blankUrls,
    released,
    retainedOutsideChecklist: store.fanpages
      .filter((page) => !assignments.has(page.id) && page.source !== "mock")
      .map((page) => ({ id: page.id, name: page.name })),
    issues,
  };
}
