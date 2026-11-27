# PostgreSQL local

App chỉ đọc/ghi PostgreSQL qua Prisma; lỗi DB không fallback sang JSON.
`data/mock.json` chỉ còn là bản nguồn di chuyển và backup lịch sử.

1. Cài dependencies: `pnpm install`. Bộ PostgreSQL Windows/Linux/macOS được
   cung cấp bởi `embedded-postgres` (PostgreSQL thật, không phải JSON emulator).
2. Copy `.env.example` thành `.env`; đặt `DATABASE_URL` và ba secret ngẫu nhiên.
   Database local khuyến nghị cổng `55432`, chỉ bind `127.0.0.1`.
3. Terminal đầu: `pnpm db:local` để khởi tạo database UTF-8 và chạy PostgreSQL.
4. `pnpm db:migrate` tạo bảng bằng migration có version.
5. Di chuyển dữ liệu hiện có một lần: `pnpm db:import-json`. Script từ chối
   ghi đè database đã có User; không đổi password hash hay lịch sử.
6. `pnpm dev` chạy web, tự mở lại PostgreSQL local nếu cần. Mở localhost:3000.

PostgreSQL lưu cluster tại `data/postgres`, không commit. Không xóa thư mục này
khi dọn cache/build. Dừng bằng `pnpm db:stop` sau khi dừng ứng dụng.
Không dùng `prisma migrate reset` hoặc `db push --accept-data-loss` trên DB này.

Với PostgreSQL do công ty quản lý, đặt URL tương ứng, chạy `pnpm db:migrate`
và `pnpm dev:web` hoặc build/start bình thường. Không chạy `db:local` cho DB remote.
Backup định kỳ của môi trường triển khai cần được cấu hình ở máy chủ PostgreSQL.

`DEMO_LOGIN_ENABLED=true` chỉ mở nút điền tài khoản kiểm thử ở development;
production luôn ẩn. Nút điền form không bỏ qua đăng nhập hay kiểm tra mật khẩu.
