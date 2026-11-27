import { checkOrigin, requireUser, HttpError } from "@/lib/auth";
import { readStore, mutateStore } from "@/lib/db";
import {
  checkTargets,
  startPageCheck,
  readPageCheck,
  signalPageCheck,
  latestPageCheck,
  applyAutomaticCounts,
} from "@/lib/auto-page-check";
import { z } from "zod";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function actor() {
  const user = await requireUser(true);
  return user;
}
function failure(error: unknown) {
  return Response.json(
    {
      error:
        error instanceof z.ZodError
          ? "Ngày hoặc dữ liệu không hợp lệ"
          : error instanceof Error
            ? error.message
            : "Không thể check Page",
    },
    { status: error instanceof HttpError ? error.status : 400 },
  );
}
export async function GET(request: Request) {
  try {
    const user = await actor();
    const id = new URL(request.url).searchParams.get("id");
    const job = id ? await readPageCheck(id) : await latestPageCheck(user);
    if (job && user.role !== "admin" && job.actorId !== user.id)
      throw new HttpError(403, "Phiên check thuộc tài khoản khác");
    return Response.json({ job }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await actor();
    const input = z
      .object({
        action: z.enum(["start", "login", "finish", "cancel", "apply"]),
        date: z.iso.date().optional(),
        employee: z.string().optional(),
        page: z.string().optional(),
        id: z.uuid().optional(),
      })
      .parse(await request.json());
    if (["finish", "cancel", "apply"].includes(input.action)) {
      if (!input.id) throw new HttpError(400, "Thiếu mã phiên check");
      const job = await readPageCheck(input.id);
      if (user.role !== "admin" && job.actorId !== user.id)
        throw new HttpError(403, "Phiên check thuộc tài khoản khác");
      if (input.action === "apply") {
        if (!["done", "cancelled", "needs_login"].includes(job.status))
          throw new HttpError(409, "Phiên check chưa hoàn tất");
        if (job.mode !== "check")
          throw new HttpError(400, "Đây là phiên đăng nhập");
        const saved = await mutateStore((store) => {
          const current = store.users.find((u) => u.id === user.id);
          if (!current || current.role !== "admin")
            throw new HttpError(403, "Quyền truy cập đã thay đổi");
          const allowed = new Set(
            checkTargets(store, current).map((t) => t.id),
          );
          return applyAutomaticCounts(store, {
            ...job,
            results: job.results.filter((r) => allowed.has(r.id)),
          });
        });
        return Response.json({ saved });
      }
      await signalPageCheck(
        input.id,
        input.action === "finish" ? "finish" : "cancel",
      );
      return Response.json({ ok: true });
    }
    const date =
      input.date ||
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
    const targets =
      input.action === "login"
        ? []
        : checkTargets(await readStore(), user, input.employee, input.page);
    if (input.action === "start" && !targets.length)
      throw new HttpError(
        400,
        "Chưa có Fanpage được giao cho nhân viên trong phạm vi này",
      );
    return Response.json(
      {
        job: await startPageCheck(
          user,
          input.action === "login" ? "login" : "check",
          date,
          targets,
        ),
      },
      { status: 202 },
    );
  } catch (e) {
    return failure(e);
  }
}
