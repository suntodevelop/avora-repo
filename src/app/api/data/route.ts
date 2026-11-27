import { NextResponse } from "next/server";
import { checkOrigin, HttpError, requireUser, visibleStore } from "@/lib/auth";
import { isMock, mutateStore, readStore } from "@/lib/db";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { encryptToken, hashPassword } from "@/lib/crypto";
import { parsePageInput, resolvePage } from "@/lib/facebook";
import { syncPages } from "@/lib/sync";
import { mockPosts } from "@/lib/mock";
import { canManagePage, userProtectionError } from "@/lib/permissions";
import type { User } from "@/lib/types";
import { checkCoverage } from "@/lib/auto-page-check";
export const dynamic = "force-dynamic";
const facebookUrl = z
  .string()
  .trim()
  .max(500)
  .default("")
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        [
          "facebook.com",
          "www.facebook.com",
          "m.facebook.com",
          "web.facebook.com",
        ].includes(url.hostname)
      );
    } catch {
      return false;
    }
  }, "Link Facebook không hợp lệ");
const pageSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(160),
  url: z.string().trim().max(500).default(""),
  token: z.string().max(4096).default(""),
  source: z.enum(["mock", "manual", "facebook"]),
  employeeIds: z.array(z.string()).optional(),
  managerFacebookName: z.string().trim().max(160).default(""),
  managerFacebookUrl: facebookUrl,
  trackingStatus: z.string().trim().max(160).default(""),
  topic: z.string().trim().max(160).default(""),
  note: z.string().max(2000).default(""),
});
export async function GET() {
  try {
    const actor = await requireUser();
    const data = visibleStore(await readStore(), actor);
    const pageChecks = await checkCoverage(
      data.fanpages.map((page) => page.id),
    );
    const { passwordHash: _hash, ...safeViewer } = actor;
    return NextResponse.json(
      {
        ...data,
        pageChecks,
        viewer: safeViewer,
        users: data.users.map(
          ({ passwordHash: _h, phone: _phone, address: _address, ...user }) =>
            user,
        ),
        fanpages: data.fanpages.map(({ tokenEncrypted: _t, ...page }) => page),
        mode: data.fanpages.some((page) => page.source !== "mock")
          ? isMock()
            ? "local"
            : "database"
          : "mock",
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const actor = await requireUser();
    const body = z.record(z.string(), z.unknown()).parse(await request.json());
    if (body.action === "sync") {
      const id = z.string().optional().parse(body.id);
      if (actor.role !== "admin")
        throw new HttpError(403, "Chỉ Admin được đồng bộ dữ liệu");
      return NextResponse.json({
        results: await syncPages(
          id,
          z.iso.date().optional().parse(body.date),
          z.string().optional().parse(body.employee),
        ),
      });
    }
    if (body.action === "savePage") {
      const input = pageSchema.parse(body);
      if (actor.role === "user" && input.source !== "manual")
        throw new HttpError(403, "User chỉ được thêm Fanpage thật để theo dõi");
      const initial = await readStore();
      const old = initial.fanpages.find((page) => page.id === input.id);
      if (input.id && !old) throw new HttpError(404, "Fanpage không tồn tại");
      if (old && !canManagePage(actor, old))
        throw new HttpError(403, "Bạn không được sửa Fanpage của người khác");
      if (
        actor.role === "user" &&
        input.employeeIds &&
        JSON.stringify([...new Set(input.employeeIds)].sort()) !==
          JSON.stringify([...(old?.employeeIds || [actor.id])].sort())
      )
        throw new HttpError(
          403,
          "User không được thay đổi nhân viên phụ trách",
        );
      let pageId: string | null = null;
      if (input.url) {
        try {
          pageId = parsePageInput(input.url);
        } catch {
          throw new HttpError(400, "URL Fanpage không hợp lệ");
        }
      }
      if (input.source !== "manual" && !pageId)
        throw new HttpError(400, "Cần link Fanpage hợp lệ hoặc Page ID");
      if (input.source === "facebook") {
        if (input.token)
          pageId = (await resolvePage(input.url, input.token)).id;
        else if (!old?.tokenEncrypted || old.pageId !== pageId)
          throw new HttpError(400, "Nhập token để kiểm tra kết nối");
      }
      const savedId = await mutateStore((store) => {
        const currentActor = store.users.find((user) => user.id === actor.id);
        if (!currentActor || !["admin", "user"].includes(currentActor.role))
          throw new HttpError(403, "Quyền truy cập đã thay đổi");
        const existing = store.fanpages.find((page) => page.id === input.id);
        if (input.id && (!existing || !canManagePage(currentActor, existing)))
          throw new HttpError(403, "Không được sửa Fanpage này");
        const employeeIds =
          currentActor.role === "user"
            ? existing?.employeeIds || [currentActor.id]
            : [...new Set(input.employeeIds || [])];
        if (
          !employeeIds.length ||
          employeeIds.some((id) => !store.users.some((user) => user.id === id))
        )
          throw new HttpError(400, "Chọn ít nhất một nhân viên phụ trách");
        if (
          pageId &&
          store.fanpages.some(
            (page) => page.pageId === pageId && page.id !== input.id,
          )
        )
          throw new HttpError(409, "Fanpage đã tồn tại");
        if (
          existing &&
          existing.pageId !== pageId &&
          store.posts.some((post) => post.fanpageId === existing.id)
        )
          throw new HttpError(
            400,
            "Page đã có bài chi tiết. Hãy thêm Page mới khi đổi định danh",
          );
        const page = {
          id: input.id || randomUUID(),
          name: input.name,
          url: input.url,
          pageId,
          employeeIds,
          source: input.source,
          tokenEncrypted:
            input.source === "facebook"
              ? input.token
                ? encryptToken(input.token)
                : existing?.tokenEncrypted || ""
              : "",
          syncedDates:
            existing?.source === input.source && existing.pageId === pageId
              ? existing.syncedDates || []
              : [],
          fullSync:
            existing?.source === input.source && existing.pageId === pageId
              ? existing.fullSync || false
              : false,
          lastSync:
            existing?.source === input.source && existing.pageId === pageId
              ? existing.lastSync
              : null,
          managerFacebookName: input.managerFacebookName,
          managerFacebookUrl: input.managerFacebookUrl,
          trackingStatus: input.trackingStatus,
          topic: input.topic,
          note: input.note,
        };
        if (existing) Object.assign(existing, page);
        else {
          store.fanpages.push(page);
          if (page.source === "mock") store.posts.push(...mockPosts(page));
        }
        return page.id;
      });
      if (actor.role === "admin" && input.source === "facebook")
        return NextResponse.json({
          ok: true,
          results: await syncPages(savedId),
        });
      return NextResponse.json({ ok: true, id: savedId });
    }
    await mutateStore((store) => {
      const currentActor = store.users.find((user) => user.id === actor.id);
      if (!currentActor)
        throw new HttpError(403, "Tài khoản không còn tồn tại");
      if (body.action === "deletePage") {
        const id = z.string().parse(body.id);
        const page = store.fanpages.find((page) => page.id === id);
        if (!page) throw new HttpError(404, "Không tìm thấy Fanpage");
        if (!canManagePage(currentActor, page))
          throw new HttpError(403, "Không được xóa Fanpage của người khác");
        store.fanpages = store.fanpages.filter((page) => page.id !== id);
        store.posts = store.posts.filter((post) => post.fanpageId !== id);
        store.manualChecks = store.manualChecks.filter(
          (check) => check.fanpageId !== id,
        );
        return;
      }
      if (currentActor.role !== "admin")
        throw new HttpError(
          403,
          "Chỉ Admin được quản lý nhân viên, kiểm duyệt và cấu hình",
        );
      switch (body.action) {
        case "saveUser": {
          const input = z
            .object({
              id: z.string().optional(),
              name: z.string().trim().min(1).max(120),
              email: z.email(),
              role: z.enum(["admin", "user"]),
              password: z.string().max(256).optional(),
              facebookUserId: z.string().regex(/^\d*$/).nullish(),
              facebookName: z.string().trim().max(160).default(""),
              facebookUrl,
            })
            .parse(body);
          if (
            store.users.some(
              (user) =>
                user.email.toLowerCase() === input.email.toLowerCase() &&
                user.id !== input.id,
            )
          )
            throw new HttpError(409, "Email đã tồn tại");
          if (
            input.facebookUserId &&
            store.users.some(
              (user) =>
                user.facebookUserId === input.facebookUserId &&
                user.id !== input.id,
            )
          )
            throw new HttpError(409, "Facebook User ID đã tồn tại");
          const existing = store.users.find((user) => user.id === input.id);
          if (input.id && !existing)
            throw new HttpError(404, "Nhân viên không tồn tại");
          const protection = userProtectionError(existing, "save", input.role);
          if (protection) throw new HttpError(400, protection);
          if (
            (!existing || input.password) &&
            (input.password || "").length < 10
          )
            throw new HttpError(400, "Mật khẩu cần ít nhất 10 ký tự");
          const user: User = {
            id: input.id || randomUUID(),
            name: input.name,
            email: input.email.toLowerCase(),
            role: input.role,
            facebookName: input.facebookName,
            facebookUrl: input.facebookUrl,
            facebookUserId: input.facebookUserId || null,
            passwordHash: input.password
              ? hashPassword(input.password)
              : existing!.passwordHash,
          };
          if (existing) Object.assign(existing, user);
          else store.users.push(user);
          break;
        }
        case "deleteUser": {
          const id = z.string().parse(body.id);
          const protection = userProtectionError(
            store.users.find((user) => user.id === id),
            "delete",
          );
          if (protection) throw new HttpError(400, protection);
          if (id === actor.id)
            throw new HttpError(400, "Không thể xóa tài khoản đang đăng nhập");
          store.users = store.users.filter((user) => user.id !== id);
          store.fanpages.forEach(
            (page) =>
              (page.employeeIds = page.employeeIds.filter(
                (user) => user !== id,
              )),
          );
          store.posts.forEach((post) => {
            if (post.employeeId === id) {
              post.employeeId = null;
              post.attribution = "unassigned";
            }
          });
          store.manualChecks.forEach((check) => {
            if (check.employeeId === id) check.employeeId = null;
          });
          break;
        }
        case "review": {
          const input = z
            .object({
              id: z.string(),
              status: z.enum(["pending", "approved", "flagged"]),
              note: z.string().max(2000),
              employeeId: z.string().nullable().optional(),
            })
            .parse(body);
          const post = store.posts.find((post) => post.id === input.id);
          if (!post) throw new HttpError(404, "Không tìm thấy bài viết");
          if (
            input.employeeId &&
            !store.fanpages
              .find((page) => page.id === post.fanpageId)
              ?.employeeIds.includes(input.employeeId)
          )
            throw new HttpError(400, "Nhân viên chưa được gán Page");
          Object.assign(
            post,
            { status: input.status, note: input.note },
            input.employeeId !== undefined
              ? { employeeId: input.employeeId, attribution: "manual" }
              : {},
          );
          break;
        }
        case "settings":
          store.settings = {
            companyWide: false,
            cronEnabled: z
              .boolean()
              .parse((body.settings as Record<string, unknown>)?.cronEnabled),
          };
          break;
        default:
          throw new HttpError(400, "Thao tác không hợp lệ");
      }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
function failure(error: unknown) {
  if (error instanceof HttpError)
    return NextResponse.json(
      { error: error.message },
      { status: error.status },
    );
  if (error instanceof z.ZodError)
    return NextResponse.json(
      {
        error: "Dữ liệu nhập không hợp lệ",
        details: error.issues.map((issue) => issue.path.join(".")),
      },
      { status: 400 },
    );
  return NextResponse.json(
    {
      error:
        error instanceof Error &&
        !/prisma|database|connect|constraint/i.test(error.message)
          ? error.message
          : "Không thể xử lý. Kiểm tra cấu hình server/database.",
    },
    { status: 500 },
  );
}
