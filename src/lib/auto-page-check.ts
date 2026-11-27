import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import type { Store, User, PageCheckCoverage } from "./types";
import { companyStore } from "./permissions";
import { parsePageInput } from "./facebook";
export type CheckTarget = {
  id: string;
  name: string;
  url: string;
  employeeIds: string[];
};
export type ObservedPost = {
  url: string;
  message: string;
  date: string;
  createdTime?: string;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
};
export type PageResult = CheckTarget & {
  status: "complete" | "partial" | "login_required" | "error";
  count: number | null;
  complete: boolean;
  unknownDates?: number;
  message: string;
  posts: ObservedPost[];
  observedDates?: string[];
  capturedAt?: string;
};
export type PageCheckJob = {
  id: string;
  actorId: string;
  mode: "login" | "check";
  status:
    | "queued"
    | "waiting_login"
    | "running"
    | "needs_login"
    | "done"
    | "cancelled"
    | "error";
  date: string;
  createdAt: string;
  updatedAt: string;
  current?: string;
  message?: string;
  targets: CheckTarget[];
  results: PageResult[];
};
export function checkTargets(
  store: Store,
  actor: User,
  employee?: string,
  pageId?: string,
): CheckTarget[] {
  const employees = new Set(
    store.users.filter((user) => user.role === "user").map((user) => user.id),
  );
  return companyStore(store)
    .fanpages.filter(
      (page) =>
        page.employeeIds.some((id) => employees.has(id)) &&
        (actor.role === "admin" || page.employeeIds.includes(actor.id)) &&
        (!employee || page.employeeIds.includes(employee)) &&
        (!pageId || page.id === pageId),
    )
    .map((page) => {
      let url = "";
      try {
        const id = parsePageInput(page.url || page.pageId || "");
        url = /^\d+$/.test(id)
          ? `https://www.facebook.com/profile.php?id=${id}`
          : `https://www.facebook.com/${id}`;
      } catch {}
      // Preserve the stored URL for the configuration-change check, but remove reels filters on navigation in the worker.
      return {
        id: page.id,
        name: page.name,
        url: page.url || url,
        employeeIds: page.employeeIds,
      };
    });
}
const json = (job: PageCheckJob) =>
  JSON.parse(JSON.stringify(job)) as Prisma.InputJsonValue;
export async function checkCoverage(
  pageIds: string[],
): Promise<PageCheckCoverage[]> {
  const allowed = new Set(pageIds);
  const runs = await prisma().checkRun.findMany({
    where: { mode: "check" },
    orderBy: { createdAt: "desc" },
    select: { id: true, payload: true },
  });
  const result = new Map<string, PageCheckCoverage>();
  for (const run of runs) {
    const job = run.payload as unknown as PageCheckJob;
    for (const page of job.results) {
      const key = `${page.id}:${job.date}`;
      if (!allowed.has(page.id) || result.has(key)) continue;
      result.set(key, {
        fanpageId: page.id,
        date: job.date,
        runId: job.id,
        status: page.status,
        complete: page.complete,
        count: page.count,
        checkedAt: page.capturedAt || job.updatedAt,
        message: page.message,
      });
    }
  }
  return [...result.values()];
}
export async function readPageCheck(id: string): Promise<PageCheckJob> {
  if (!/^[a-f0-9-]{36}$/.test(id))
    throw new Error("Mã phiên check không hợp lệ");
  const run = await prisma().checkRun.findUnique({ where: { id } });
  if (!run) throw new Error("Không tìm thấy phiên check");
  return {
    ...(run.payload as unknown as PageCheckJob),
    status: run.status as PageCheckJob["status"],
    updatedAt: run.updatedAt.toISOString(),
  };
}
export async function latestPageCheck(actor: User) {
  const run = await prisma().checkRun.findFirst({
    where: actor.role === "admin" ? {} : { actorId: actor.id },
    orderBy: { createdAt: "desc" },
  });
  return run ? readPageCheck(run.id) : null;
}
export async function startPageCheck(
  actor: User,
  mode: "login" | "check",
  date: string,
  targets: CheckTarget[],
): Promise<PageCheckJob> {
  if (actor.role !== "admin") throw new Error("Chỉ Admin được check Fanpage");
  const active = await prisma().checkRun.findFirst({
    where: { status: { in: ["queued", "running", "waiting_login"] } },
  });
  if (active) {
    let alive = false;
    try {
      if (active.workerPid) {
        process.kill(active.workerPid, 0);
        alive = true;
      }
    } catch {}
    const age = Date.now() - active.updatedAt.getTime();
    if (age < 120000 && (alive || age < 60000))
      throw new Error(
        "Có phiên check/đăng nhập đang chạy. Chờ hoặc dừng phiên trước.",
      );
    await prisma().checkRun.update({
      where: { id: active.id },
      data: { status: "error" },
    });
  }
  const now = new Date().toISOString();
  const job: PageCheckJob = {
    id: randomUUID(),
    actorId: actor.id,
    mode,
    status: "queued",
    date,
    createdAt: now,
    updatedAt: now,
    targets,
    results: [],
  };
  try {
    await prisma().checkRun.create({
      data: {
        id: job.id,
        actorId: actor.id,
        mode,
        status: job.status,
        date,
        payload: json(job),
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002")
      throw new Error("Có phiên check khác vừa được bắt đầu");
    throw error;
  }
  try {
    const child = spawn(
      process.execPath,
      [
        path.join(process.cwd(), "scripts", "facebook-check-worker.mjs"),
        job.id,
      ],
      {
        cwd: process.cwd(),
        detached: true,
        windowsHide: true,
        stdio: "ignore",
      },
    );
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    await prisma().checkRun.update({
      where: { id: job.id },
      data: { workerPid: child.pid },
    });
    child.unref();
    return job;
  } catch (error) {
    await prisma().checkRun.update({
      where: { id: job.id },
      data: { status: "error" },
    });
    throw error;
  }
}
export async function signalPageCheck(id: string, signal: "cancel" | "finish") {
  await prisma().checkRun.update({
    where: { id },
    data:
      signal === "cancel"
        ? { cancelRequested: true }
        : { finishRequested: true },
  });
}
export function applyAutomaticCounts(store: Store, job: PageCheckJob) {
  let saved = 0;
  for (const result of job.results) {
    if (
      !result.complete ||
      result.status !== "complete" ||
      result.count === null
    )
      continue;
    const page = store.fanpages.find((page) => page.id === result.id);
    if (
      !page ||
      page.url !== result.url ||
      JSON.stringify([...page.employeeIds].sort()) !==
        JSON.stringify([...result.employeeIds].sort())
    )
      continue;
    const existing = store.manualChecks.find(
      (check) =>
        check.fanpageId === page.id &&
        check.date === job.date &&
        ["browser-review", "browser-auto"].includes(check.sourceFile),
    );
    const record = {
      id: existing?.id || `browser-check:${page.id}:${job.date}`,
      fanpageId: page.id,
      employeeId:
        result.employeeIds.length === 1 ? result.employeeIds[0] : null,
      date: job.date,
      postCount: result.count,
      commentCount: null,
      postCountRaw: String(result.count),
      commentCountRaw: "",
      checked: true,
      note: "Tự động đọc hết nội dung Facebook hiển thị. Phiên " + job.id,
      sourceFile: "browser-auto",
      sourceSheet: "Check Page tự động",
      sourceRow: 0,
    };
    if (existing) Object.assign(existing, record);
    else store.manualChecks.push(record);
    saved++;
  }
  return saved;
}
