"use client";
import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  Plus,
  Save,
  Trash2,
  X,
  Download,
  Upload,
} from "lucide-react";
import type { Snapshot } from "@/lib/types";
import { todayVN } from "@/lib/time";
import { Select } from "./ui/primitives";
import { pageHref } from "./management";
type Row = {
  url: string;
  time: string;
  message: string;
  likes: string;
  comments: string;
  shares: string;
};
const empty = (): Row => ({
  url: "",
  time: "",
  message: "",
  likes: "",
  comments: "",
  shares: "",
});
export default function BrowserCheckDialog({
  data,
  initialPage,
  onClose,
  onSaved,
}: {
  data: Snapshot;
  initialPage: string;
  onClose: () => void;
  onSaved: (date: string, page: string) => Promise<void>;
}) {
  const [pageId, setPage] = useState(initialPage || data.fanpages[0]?.id || "");
  const [date, setDate] = useState(todayVN());
  const [employee, setEmployee] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [complete, setComplete] = useState(false);
  const [total, setTotal] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const page = data.fanpages.find((p) => p.id === pageId);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    root.current?.focus();
    return () => previous?.focus();
  }, []);
  useEffect(() => {
    const posts = data.posts.filter(
      (p) =>
        p.fanpageId === pageId &&
        p.postDate === date &&
        p.id.startsWith("browser:"),
    );
    const check = data.manualChecks.find(
      (c) =>
        c.fanpageId === pageId &&
        c.date === date &&
        c.sourceFile === "browser-review",
    );
    setRows(
      posts.map((p) => ({
        url: p.permalinkUrl,
        time: new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Ho_Chi_Minh",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(new Date(p.createdTime)),
        message: p.message,
        likes: p.likesAvailable === false ? "" : String(p.likes),
        comments: p.commentsAvailable === false ? "" : String(p.comments),
        shares: p.sharesAvailable === false ? "" : String(p.shares),
      })),
    );
    setEmployee(
      check?.employeeId ||
        (page?.employeeIds.length === 1 ? page.employeeIds[0] : ""),
    );
    setComplete(!!check);
    setTotal(
      check?.postCount === null || check?.postCount === undefined
        ? ""
        : String(check.postCount),
    );
    setNote(check?.note || "");
    setError("");
    setNotice("");
  }, [pageId, date]);
  function change(index: number, key: keyof Row, value: string) {
    setRows((old) =>
      old.map((r, i) => (i === index ? { ...r, [key]: value } : r)),
    );
  }
  async function importFile(file: File) {
    setError("");
    try {
      if (file.size > 2_000_000) throw new Error("File tối đa 2 MB");
      const body = JSON.parse(await file.text());
      if (typeof body.pageUrl === "string") {
        const captured = new URL(body.pageUrl);
        const capturedId = captured.searchParams.get("id");
        if (
          capturedId &&
          page?.pageId &&
          /^\d+$/.test(page.pageId) &&
          capturedId !== page.pageId
        )
          throw new Error(
            "File được lấy từ Fanpage có ID khác. Hãy chọn đúng Fanpage trước khi nhập",
          );
      }
      if (
        body.format !== "avora-browser-v1" ||
        !Array.isArray(body.posts) ||
        body.posts.length > 500
      )
        throw new Error("File không đúng định dạng của tiện ích AVORA");
      const matches = body.posts.filter(
        (p: { date?: string }) => !p.date || p.date === date,
      );
      const imported: Row[] = matches.map((p: Record<string, unknown>) => ({
        url: typeof p.url === "string" ? p.url : "",
        time: typeof p.time === "string" ? p.time : "",
        message: typeof p.message === "string" ? p.message : "",
        likes: typeof p.likes === "number" ? String(p.likes) : "",
        comments: typeof p.comments === "number" ? String(p.comments) : "",
        shares: typeof p.shares === "number" ? String(p.shares) : "",
      }));
      setRows((old) => {
        const map = new Map(old.map((r) => [r.url, r]));
        for (const r of imported) map.set(r.url, r);
        return [...map.values()];
      });
      setComplete(false);
      setNotice(
        `Đã đọc ${imported.length} bài; bỏ qua ${body.posts.length - imported.length} bài thuộc ngày khác. Xác nhận đúng Fanpage, ngày, giờ và chỉ số trước khi lưu. Chưa tự xác nhận đã check đủ ngày.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể đọc file");
    }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const metric = (value: string) =>
        value.trim() === "" ? null : Number(value);
      const response = await fetch("/api/browser-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pageId,
          date,
          employeeId: employee || null,
          complete,
          total: total === "" ? null : Number(total),
          note,
          posts: rows.map((r) => ({
            ...r,
            likes: metric(r.likes),
            comments: metric(r.comments),
            shares: metric(r.shares),
          })),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      await onSaved(date, pageId);
      setNotice(
        `Đã lưu ${body.saved} bài chi tiết${body.complete ? ` · Đã xác nhận ${body.total} bài trong ngày` : " · Ngày chưa được xác nhận kiểm tra đầy đủ"}.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể lưu");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal-backdrop">
      <div
        ref={root}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="browser-check-title"
        className="modal browser-check-modal"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) onClose();
          if (e.key === "Tab") {
            const items = root.current?.querySelectorAll<HTMLElement>(
              "button:not(:disabled), input:not(:disabled), textarea, a[href]",
            );
            const first = items?.[0],
              last = items?.[items.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <header className="modal-heading">
          <div>
            <h2 id="browser-check-title">Check Facebook không API</h2>
            <p>
              Mở Page → lấy bài đang hiển thị → kiểm tra và lưu. Không cần
              token.
            </p>
          </div>
          <button
            className="icon-btn"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng check Facebook"
          >
            <X size={20} />
          </button>
        </header>
        <div className="browser-check-guide">
          <a
            className="text-link"
            href="/tools/avora-browser-helper.zip"
            download
          >
            <Download size={15} />
            Tải tiện ích Chrome
          </a>
          <details>
            <summary>Cách cài và lấy dữ liệu</summary>
            <ol>
              <li>
                Tải ZIP, giải nén. Mở chrome://extensions, bật Chế độ nhà phát
                triển → Tải tiện ích đã giải nén → chọn thư mục vừa giải nén.
              </li>
              <li>
                Mở Fanpage trong Chrome, đăng nhập Facebook nếu cần. Cuộn để tải
                các bài trong ngày. Bấm tiện ích AVORA → “Lấy bài đang hiển
                thị”. Có thể lấy nhiều lần để gom thêm bài.
              </li>
              <li>
                Bấm “Xuất file check”, rồi nhập file bên dưới. Kiểm tra đúng
                Page, giờ đăng, chỉ số trước khi lưu.
              </li>
            </ol>
            <p>
              Chỉ đọc nội dung đã tải trên trang. Không tự cuộn, không đọc
              cookie/mật khẩu; không bảo đảm đã lấy đủ bài. Nếu Facebook không
              cung cấp giờ/chỉ số, bổ sung hoặc để trống. Bạn cũng có thể thêm
              bài trực tiếp bằng link.
            </p>
          </details>
        </div>
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <div className="form-grid">
              <label>
                Fanpage
                <Select
                  value={pageId}
                  onChange={(e) => setPage(e.target.value)}
                >
                  {data.fanpages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ·{" "}
                      {data.users
                        .filter((u) => p.employeeIds.includes(u.id))
                        .map((u) => u.name)
                        .join(", ")}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                Ngày kiểm tra (Việt Nam)
                <input
                  type="date"
                  required
                  value={date}
                  max={todayVN()}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label>
                Nhân viên phụ trách
                <Select
                  value={employee}
                  onChange={(e) => setEmployee(e.target.value)}
                >
                  <option value="">Chưa phân công</option>
                  {data.users
                    .filter((u) => page?.employeeIds.includes(u.id))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                </Select>
              </label>
            </div>
            <div className="browser-check-toolbar">
              {page && pageHref(page) && (
                <a
                  className="btn"
                  href={pageHref(page)!}
                  target="_blank"
                  rel="noreferrer"
                >
                  <ExternalLink size={16} />
                  Mở Fanpage
                </a>
              )}
              <label className="btn file-import">
                <Upload size={16} />
                Nhập file từ tiện ích
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void importFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                type="button"
                className="btn"
                onClick={() => setRows((old) => [...old, empty()])}
              >
                <Plus size={16} />
                Thêm bài
              </button>
            </div>
            <p className="muted">
              {rows.length} bài chi tiết · Chỉ số không nhìn thấy để trống (—);
              nhập 0 khi đã xác nhận là 0.
            </p>
            {rows.map((row, index) => (
              <section key={index} className="browser-check-row">
                <div className="browser-check-row-heading">
                  <strong>Bài {index + 1}</strong>
                  <button
                    className="icon-btn"
                    type="button"
                    aria-label={`Bỏ bài ${index + 1}`}
                    onClick={() =>
                      setRows((old) => old.filter((_, i) => i !== index))
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
                <label>
                  Link trực tiếp bài đăng
                  <input
                    required
                    type="url"
                    value={row.url}
                    placeholder="https://www.facebook.com/.../posts/..."
                    onChange={(e) => change(index, "url", e.target.value)}
                  />
                </label>
                <div className="browser-check-metrics">
                  <label>
                    Giờ đăng
                    <input
                      required
                      type="time"
                      value={row.time}
                      onChange={(e) => change(index, "time", e.target.value)}
                    />
                  </label>
                  {(["likes", "comments", "shares"] as const).map((key) => (
                    <label key={key}>
                      {key === "likes"
                        ? "Like"
                        : key === "comments"
                          ? "Comment"
                          : "Share"}
                      <input
                        type="number"
                        min="0"
                        max="2147483647"
                        step="1"
                        placeholder="Chưa rõ"
                        value={row[key]}
                        onChange={(e) => change(index, key, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
                <label>
                  Nội dung
                  <textarea
                    maxLength={20000}
                    value={row.message}
                    onChange={(e) => change(index, "message", e.target.value)}
                  />
                </label>
              </section>
            ))}
            <div className="sync-scope">
              <label className="browser-check-confirm">
                <input
                  type="checkbox"
                  checked={complete}
                  onChange={(e) => setComplete(e.target.checked)}
                />
                Tôi đã kiểm tra đầy đủ bài đăng của Fanpage trong ngày đã chọn
              </label>
              {complete && (
                <label>
                  Tổng số bài trong ngày (gồm cả bài chưa nhập chi tiết)
                  <input
                    type="number"
                    required
                    min={rows.length}
                    max={10000}
                    step="1"
                    value={total}
                    onChange={(e) => setTotal(e.target.value)}
                  />
                </label>
              )}
              <p>
                Chỉ xác nhận 0 bài sau khi kiểm tra. Tổng này thay thế số check
                Excel của đúng Fanpage/ngày, không cộng trùng với bài chi tiết.
              </p>
              <label>
                Ghi chú khi xác nhận đã kiểm tra đầy đủ
                <textarea
                  value={note}
                  maxLength={2000}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            </div>
          </fieldset>
          {error && (
            <p className="error notice" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          <footer className="modal-actions">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={onClose}
            >
              Đóng
            </button>
            <button
              className="btn primary"
              disabled={busy || !page || (!rows.length && !complete)}
            >
              <Save size={16} />
              {busy ? "Đang lưu…" : "Lưu kết quả check"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
