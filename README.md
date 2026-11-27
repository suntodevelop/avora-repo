# AVORA MEDIA — Content Tracking

Web app nội bộ: Next.js App Router + TypeScript + Prisma + PostgreSQL.
Quy tắc làm việc cho AI: [CLAUDE.md](CLAUDE.md), [AGENTS.md](AGENTS.md).

## Local

Database vận hành là PostgreSQL, không fallback sang JSON.
Xem [hướng dẫn PostgreSQL](docs/postgresql.md) để khởi tạo máy mới.
Máy hiện tại đã có `.env`, database UTF-8 và dữ liệu checklist được di chuyển.

```powershell
pnpm install
pnpm dev
```

Mở http://127.0.0.1:3000. `pnpm dev` mở lại PostgreSQL local nếu chưa chạy,
sau đó chạy Next.js. Không ghi đè `.env` hiện có. Cluster nằm ở `data/postgres`.
Schema thay đổi được triển khai bằng `pnpm db:migrate`, không reset database.

## Hai quyền

- **Admin**: quản lý User/Fanpage toàn công ty, gán Page, check từng Page,
  từng nhân viên hoặc tất cả, thống kê ngày/tuần/tháng, xuất Excel, kiểm duyệt.
- **User**: nhân viên, xem dashboard/bài đăng của mình và CRUD Fanpage được giao.
  Page tự tạo luôn được gán cho chính User. Không sửa phân công, quản lý User,
  thay quyền, cấu hình hoặc chạy check của Admin.
- `/api/data`, `/api/summary`, export và mọi API ghi đều kiểm tra phạm vi ở server.
  User không được đọc dữ liệu công ty qua endpoint summary cũ.
- Tài khoản Admin được bảo vệ khỏi xóa/hạ quyền. Staff cũ đã chuyển thành User,
  giữ ID, hồ sơ, mật khẩu và phân công. `/staff` là URL tương thích cho Fanpage cá nhân,
  không còn là role. Traffic chưa được triển khai theo yêu cầu.

Development có thể bật `DEMO_LOGIN_ENABLED=true` để hiện hai nút điền form:

| Role  | Tài khoản local       | Mật khẩu local |
| ----- | --------------------- | -------------- |
| Admin | admin@media.local     | Demo@12345     |
| User  | minh.nhat@avora.local | Avora@12345    |

Chỉ dùng các mật khẩu này cho local. Production luôn ẩn nút thử nghiệm.
Nút điền form không thay thế bước xác thực mật khẩu.

## Checklist Facebook

1. Nhân viên cập nhật tên/link Page và Facebook giữ Page trong Quản lý Fanpage.
2. Admin mở Quản lý Fanpage, bấm Check theo từng nhân viên hoặc từng Page.
3. Chọn ngày Việt Nam; lần đầu mở đăng nhập Facebook trong Chrome/Edge riêng.
   Đăng nhập trực tiếp, không gửi mật khẩu cho AI hoặc nhập vào app AVORA.
4. Worker đọc các bài do chính Page đăng, loại comment, trùng link và bài nhúng.
   Mở permalink để đọc thêm chỉ số hiển thị. Không cần extension hoặc nhập từng bài.
5. `check_runs` lưu ngày, người chạy, tiến độ, phạm vi, kết quả và trạng thái trong
   PostgreSQL. Đóng popup không làm mất job. Các Admin xem lại được lượt check gần nhất.
6. Bài có timestamp chính xác được upsert vào `posts`, kể cả khi feed chưa đọc đủ.
   `post_metric_snapshots` giữ Like/Comment/Share theo lần check và thời điểm lấy.
   Bài cũ không bị nhân đôi; ghi chú/trạng thái kiểm duyệt được giữ lại.
7. Kết quả đọc chưa đủ hiển thị `≥ N`, lỗi/chưa rõ không tự đổi thành 0.
   Chỉ một kết quả đọc đủ mới thay tổng Page/ngày. Dashboard và Posts có cảnh báo
   khi phạm vi lọc chứa lượt check một phần. Chỉ số không đọc được hiển thị `—`.

**Giới hạn cần biết:** Facebook có thể tải thiếu feed, yêu cầu đăng nhập/xác minh,
không cung cấp timestamp hoặc chỉ số. Cuộn ngừng không chứng minh đã đọc hết.
Không coi tổng cảm xúc là số Like nếu chưa đọc được Like riêng. Luồng browser
chưa bảo đảm đủ mọi Page và đủ mọi chỉ số. Không dùng kết quả một phần để kết luận
nhân viên thiếu bài. Việc đọc đầy đủ có thể cần Graph API với quyền/token hợp lệ;
adapter Graph API vẫn có sẵn, nhưng chưa cấu hình token thật cho các Page.
Không bypass CAPTCHA hoặc cơ chế chặn của Facebook.

## Dữ liệu và bảo toàn lịch sử

- DB được di chuyển từ local cũ: 21 tài khoản, 204 Page (gồm fixture legacy),
  288 bài chi tiết và 145 dòng check. Page mẫu không cộng vào thống kê công ty.
- Checklist hiện tại: 15 nhân viên, 162 Page đang phân công. 36 Page cũ được bỏ
  phân công, không xóa lịch sử. Một số URL trống và Presspoint trùng tên còn cần bổ sung.
- [Cách cập nhật checklist](docs/checklist-refresh.md) ghép Page theo định danh,
  không ghép theo số dòng Excel. Không tự tạo bài/metric từ bảng tổng hợp.
- `data/mock.json` chỉ còn là bản nguồn di chuyển; app không ghi vào file này.
- Database, `.env`, browser profile, token, file nhập và backup không được commit.

## Kiểm tra

```powershell
pnpm test
pnpm typecheck
node scripts/smoke-two-roles.mjs
node --env-file=.env scripts/smoke-check-storage.mjs
pnpm build
```

Hai smoke script dùng bản ghi QA riêng và tự dọn, không xóa dữ liệu công ty.
Unit test/build không thay thế đối chiếu bài và chỉ số Facebook thực tế.
