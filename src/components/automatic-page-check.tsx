"use client";
import { useEffect, useRef, useState } from "react";
import { Play, LogIn, Square, X, RefreshCw, ExternalLink } from "lucide-react";
import type { Snapshot } from "@/lib/types";
import type { PageCheckJob } from "@/lib/auto-page-check";
import { todayVN } from "@/lib/time";
import { Select, ScrollArea } from "./ui/primitives";
export default function AutomaticPageCheck({
  data,
  initialDate,
  initialEmployee = "",
  initialPage = "",
  onClose,
  onSaved,
  onManual,
}: {
  data: Snapshot;
  initialDate: string;
  initialEmployee?: string;
  initialPage?: string;
  onClose: () => void;
  onSaved: (date: string) => Promise<void>;
  onManual: () => void;
}) {
  const [date, setDate] = useState(initialDate || todayVN()),
    [employee, setEmployee] = useState(initialEmployee),
    [selectedPage, setSelectedPage] = useState(initialPage),
    [quota, setQuota] = useState("");
  const [job, setJob] = useState<PageCheckJob | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const applied = useRef(new Set<string>());
  const root = useRef<HTMLDivElement>(null);
  const staff = data.users.filter(
    (u) =>
      u.role === "user" &&
      data.fanpages.some((p) => p.employeeIds.includes(u.id)),
  );
  const pages = data.fanpages.filter(
    (p) =>
      p.employeeIds.some((id) => staff.some((u) => u.id === id)) &&
      (!employee || p.employeeIds.includes(employee)),
  );
  const targetPages = pages.filter(
    (page) => !selectedPage || page.id === selectedPage,
  );
  const running =
    !!job && ["queued", "running", "waiting_login"].includes(job.status);
  async function action(action: string, id?: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/page-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          id,
          date,
          employee: employee || undefined,
          page: selectedPage || undefined,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      if (body.job) {
        setJob(body.job);
        setNotice("");
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể chạy check Page");
      return false;
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    root.current?.focus();
    fetch("/api/page-check", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (body?.job) setJob(body.job);
      })
      .catch(() => {});
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    if (!job?.id) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`/api/page-check?id=${job.id}`, {
          cache: "no-store",
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (stopped) return;
        setJob(body.job);
        if (
          body.job.mode === "check" &&
          ["done", "needs_login", "cancelled"].includes(body.job.status) &&
          !applied.current.has(job.id)
        ) {
          applied.current.add(job.id);
          const saved = await fetch("/api/page-check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "apply", id: job.id }),
          });
          const result = await saved.json();
          if (!saved.ok) {
            applied.current.delete(job.id);
            throw new Error(result.error);
          }
          setNotice(
            result.saved > 0
              ? `Đã ghi nhận báo cáo của ${result.saved} Fanpage đọc đủ nội dung. Trang đọc chưa đủ hoặc lỗi không được lưu thành 0 bài.`
              : "Chưa có Fanpage nào đọc đủ. Báo cáo chưa được cập nhật số tổng.",
          );
          await onSaved(body.job.date);
        }
        if (["queued", "running", "waiting_login"].includes(body.job.status))
          timer = setTimeout(poll, 2000);
      } catch (e) {
        if (!stopped) {
          setError(e instanceof Error ? e.message : "Mất kết nối tiến độ");
          timer = setTimeout(poll, 5000);
        }
      }
    };
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [job?.id]);
  const results = job?.results || [];
  return (
    <div className="modal-backdrop">
      <section
        ref={root}
        tabIndex={-1}
        className="modal auto-check-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auto-check-title"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <header className="modal-heading">
          <div>
            <h2 id="auto-check-title">Check Page tự động</h2>
            <p>
              Đọc tất cả Fanpage được giao cho nhân viên, lọc bài theo ngày và
              tổng hợp số lượng.
            </p>
          </div>
          <button
            className="icon-btn"
            onClick={onClose}
            aria-label="Đóng check Page"
          >
            <X size={20} />
          </button>
        </header>
        <div className="form-grid">
          <label>
            Ngày đăng cần kiểm tra
            <input
              type="date"
              required
              value={date}
              max={todayVN()}
              disabled={running}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Nhân viên
            <Select
              value={employee}
              disabled={running}
              onChange={(e) => {
                setEmployee(e.target.value);
                setSelectedPage("");
              }}
            >
              <option value="">Tất cả nhân viên</option>
              {staff.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Fanpage
            <Select
              value={selectedPage}
              disabled={running}
              onChange={(event) => setSelectedPage(event.target.value)}
            >
              <option value="">Tất cả Fanpage</option>
              {pages.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.name}
                </option>
              ))}
            </Select>
          </label>
          <label>
            Mục tiêu bài / nhân viên (tùy chọn)
            <input
              type="number"
              min="1"
              max="10000"
              placeholder="Nhập số bài cần đạt"
              value={quota}
              onChange={(e) => setQuota(e.target.value)}
            />
          </label>
        </div>
        <div className="auto-check-start">
          <div>
            <strong>
              {targetPages.length} Fanpage · {employee ? 1 : staff.length} nhân
              viên
            </strong>
            <p>
              Không cần extension, không nhập link bài. Hệ thống dùng
              Chrome/Edge riêng trên máy chạy dự án.
            </p>
          </div>
          <button
            className="btn primary"
            disabled={busy || running || !date || !pages.length}
            onClick={() => void action("start")}
          >
            <Play size={16} />
            Check tất cả Fanpage
          </button>
        </div>
        <div className="auto-login-strip">
          <span>
            Facebook yêu cầu đăng nhập? Thực hiện một lần trong trình duyệt
            check; phiên được lưu trên máy.
          </span>
          <button
            className="btn"
            disabled={busy || running}
            onClick={() => void action("login")}
          >
            <LogIn size={16} />
            Mở đăng nhập Facebook
          </button>
        </div>
        {job && (
          <section className="auto-check-progress" aria-live="polite">
            <strong>
              {job.mode === "login"
                ? "Phiên đăng nhập"
                : `Check ngày ${job.date.split("-").reverse().join("/")}`}
            </strong>
            <p>
              {job.status === "running"
                ? `Đang đọc ${job.current || "Fanpage"} · ${results.length}/${job.targets.length} trang`
                : job.status === "queued"
                  ? "Đang mở trình duyệt check…"
                  : job.status === "waiting_login"
                    ? "Đăng nhập trong cửa sổ Chrome vừa mở, sau đó bấm xác nhận bên dưới."
                    : job.status === "needs_login"
                      ? "Cần đăng nhập Facebook để tiếp tục đọc Fanpage."
                      : job.status === "done"
                        ? "Đã kết thúc lượt đọc · xem trạng thái đủ/chưa đủ của từng Page bên dưới"
                        : job.status === "cancelled"
                          ? "Đã dừng phiên check"
                          : "Không chạy được phiên check"}
              {job.message && ` · ${job.message}`}
            </p>
            <div className="browser-check-toolbar">
              {job.status === "waiting_login" && (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void action("finish", job.id)}
                >
                  Tôi đã đăng nhập
                </button>
              )}
              {running && (
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => void action("cancel", job.id)}
                >
                  <Square size={14} />
                  Dừng
                </button>
              )}
            </div>
          </section>
        )}
        {error && (
          <div role="alert" className="notice error">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="notice">
            {notice}
          </div>
        )}
        {job?.mode === "check" && (
          <>
            <div className="auto-check-summary">
              <strong>
                {results.reduce((sum, r) => sum + (r.count || 0), 0)} bài đã đọc
                đúng ngày
              </strong>
              <span>
                {results.filter((r) => r.complete).length} Page đọc đủ ·{" "}
                {results.filter((r) => r.status === "partial").length} chưa đủ ·{" "}
                {
                  results.filter(
                    (r) =>
                      r.status === "error" || r.status === "login_required",
                  ).length
                }{" "}
                lỗi
              </span>
            </div>
            <ScrollArea className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>NHÂN VIÊN</th>
                    <th>FANPAGE</th>
                    <th>BÀI ĐÃ TÌM THẤY</th>
                    <th>ĐÁNH GIÁ</th>
                  </tr>
                </thead>
                <tbody>
                  {staff
                    .filter((u) =>
                      job.targets.some((p) => p.employeeIds.includes(u.id)),
                    )
                    .map((u) => {
                      const targets = job.targets.filter((p) =>
                          p.employeeIds.includes(u.id),
                        ),
                        own = results.filter((r) =>
                          r.employeeIds.includes(u.id),
                        ),
                        count = own.reduce((n, r) => n + (r.count || 0), 0),
                        full =
                          own.length === targets.length &&
                          own.every((r) => r.complete),
                        enough = Number(quota) > 0 && count >= Number(quota);
                      return (
                        <tr key={u.id}>
                          <td>
                            <strong>{u.name}</strong>
                          </td>
                          <td>
                            {own.length}/{targets.length} đã check
                          </td>
                          <td>
                            {full
                              ? count
                              : own.some((r) => r.count !== null)
                                ? `≥ ${count}`
                                : "Chưa đọc"}
                          </td>
                          <td>
                            <span
                              className={`status ${enough ? "approved" : full && quota ? "flagged" : "pending"}`}
                            >
                              {enough
                                ? "Đã thấy đủ mục tiêu"
                                : full && quota
                                  ? `Thiếu ${Number(quota) - count} bài`
                                  : !full
                                    ? "Chưa đọc đủ"
                                    : quota
                                      ? "Đủ số bài"
                                      : "Chưa đặt mục tiêu"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </ScrollArea>
            <div className="auto-page-results">
              {job.targets.map((target) => {
                const result = results.find((r) => r.id === target.id);
                return (
                  <details key={target.id} className="auto-page-result">
                    <summary>
                      <strong>{target.name}</strong>
                      <span>
                        {!result
                          ? "Đang chờ"
                          : result.status === "complete"
                            ? `${result.count} bài`
                            : result.status === "partial"
                              ? `≥ ${result.count} bài · Chưa đọc đủ`
                              : "Không đọc được"}
                      </span>
                    </summary>
                    <p>{result?.message || "Chờ trình duyệt đọc Fanpage"}</p>
                    {!!result?.observedDates?.length && (
                      <p>
                        Ngày đăng đã đọc được:{" "}
                        {result.observedDates
                          .map((date) => date.split("-").reverse().join("/"))
                          .join(", ")}
                        . Chỉ các bài đúng ngày chọn được đưa vào bộ đếm.
                      </p>
                    )}
                    <a
                      className="text-link"
                      href={target.url || undefined}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Mở Fanpage <ExternalLink size={13} />
                    </a>
                    {result?.posts.map((post) => (
                      <article key={post.url}>
                        <a
                          className="text-link"
                          href={post.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {post.date.split("-").reverse().join("/")} · Xem bài
                          đăng <ExternalLink size={13} />
                        </a>
                        <p>
                          {post.message ||
                            "Bài không có nội dung văn bản hiển thị"}
                        </p>
                        <p className="block">
                          {post.createdTime
                            ? new Intl.DateTimeFormat("vi-VN", {
                                timeZone: "Asia/Ho_Chi_Minh",
                                hour: "2-digit",
                                minute: "2-digit",
                              }).format(new Date(post.createdTime))
                            : "Chưa rõ giờ"}
                          {" · Like: "}
                          {post.likes ?? "—"}
                          {" · Comment: "}
                          {post.comments ?? "—"}
                          {" · Share: "}
                          {post.shares ?? "—"}
                        </p>
                      </article>
                    ))}
                  </details>
                );
              })}
            </div>
          </>
        )}
        <footer className="modal-actions">
          <button className="text-link" onClick={onManual} disabled={running}>
            Nhập/chỉnh kết quả thủ công
          </button>
          <button className="btn" onClick={onClose}>
            Đóng · Tiếp tục chạy nền
          </button>
        </footer>
      </section>
    </div>
  );
}
