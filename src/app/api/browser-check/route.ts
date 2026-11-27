import { checkOrigin, requireUser, HttpError } from "@/lib/auth";
import { mutateStore } from "@/lib/db";
import { saveBrowserCheck } from "@/lib/browser-check";
import { z } from "zod";
import { canManagePage } from "@/lib/permissions";
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const actor = await requireUser(true);
    const text = await request.text();
    if (text.length > 2_000_000) throw new HttpError(413, "Dữ liệu quá lớn");
    const body = JSON.parse(text);
    const result = await mutateStore((store) => {
      const current = store.users.find((u) => u.id === actor.id);
      if (!current || current.role !== "admin")
        throw new HttpError(403, "Quyền truy cập đã thay đổi");
      const page = store.fanpages.find((p) => p.id === body.pageId);
      if (!page || !canManagePage(current, page))
        throw new HttpError(403, "Không được ghi nhận Fanpage này");
      return saveBrowserCheck(store, current, body);
    });
    return Response.json(result);
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof z.ZodError
            ? "Kiểm tra ngày, giờ đăng, link và các chỉ số nhập vào"
            : error instanceof Error && !/prisma|database/i.test(error.message)
              ? error.message
              : "Không thể lưu check",
      },
      { status: error instanceof HttpError ? error.status : 400 },
    );
  }
}
