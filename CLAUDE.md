# CODING_RULES — AVORA MEDIA

Áp dụng cho toàn bộ dự án và mọi AI sửa code. Đọc `AGENTS.md` và tài liệu
Next.js trong `node_modules/next/dist/docs/` trước khi sửa phần liên quan.
Yêu cầu mới nhất của người dùng là nguồn quyết định nghiệp vụ.

## Phạm vi sản phẩm
- Chỉ có hai role: `admin` và `user`. Không thêm Staff hoặc Viewer.
- User là nhân viên: dashboard cá nhân, xem bài của mình, CRUD Fanpage được giao.
- Admin: CRUD User/Fanpage, kiểm tra bài và tổng hợp ngày/tuần/tháng toàn công ty.
- Traffic chưa thuộc phạm vi. Không tự thêm tính năng, framework hay redesign.
- Tái sử dụng AppShell, PageHeading, Select, DateRangePicker, Modal và bảng/card.

## Database và bảo mật
- PostgreSQL là nguồn dữ liệu vận hành. Không fallback sang JSON khi DB lỗi.
- JSON chỉ được đọc làm nguồn di chuyển/fixture; không làm database của app.
- Thay đổi schema cần migration SQL; không reset/xóa DB hay seed đè dữ liệu thật.
- Giữ lịch sử nhập Excel, định danh Page, assignment và mật khẩu khi migrate.
- Mọi endpoint phải xác thực; quyền được kiểm tra ở server và lúc ghi dữ liệu.
- User không được đọc/sửa Page hoặc bài của người khác, sửa role hay quản lý User.
- Không ghi token, cookie, password, database URL vào log/commit/client bundle.
- Tài khoản test chỉ hiển thị khi bật cấu hình demo local; không mặc định ở production.

## Checklist Facebook — ưu tiên cao nhất
- Mọi lần check có ngày theo `Asia/Ho_Chi_Minh`, người chạy và thời điểm lấy số liệu.
- Chỉ đếm bài do đúng Page đăng; loại bình luận, bài được chia sẻ nhúng và trùng link.
- Upsert theo định danh ổn định; check lại cập nhật chỉ số, không tăng số bài trùng.
- Like, Comment, Share thiếu phải là chưa rõ, không tự điền 0 hoặc dùng mock thay thế.
- Chưa tải đủ feed phải là kết quả một phần; không kết luận 0 bài hay thiếu KPI.
- Lưu kết quả và tiến độ vào PostgreSQL; đóng popup không mất job/kết quả.
- Không phụ thuộc người dùng nhập tay từng bài cho luồng tự động chính.
- Không bypass đăng nhập, CAPTCHA hay cơ chế chặn. Báo rõ khi cần người dùng xử lý.
- Không tuyên bố hoàn thiện chỉ vì test/build pass: cần đối chiếu dữ liệu thật.

## Cách triển khai
- Đọc code liên quan, sửa đúng nguyên nhân, giữ thay đổi nhỏ và kiểm tra được.
- Test quyền User/Admin, UTC+7, upsert, số 0/chưa rõ và bảo toàn lịch sử khi liên quan.
- Với UI, kiểm tra layout desktop/mobile và thao tác thực tế sau khi sửa.
- Commit local sau mỗi phần đã triển khai và kiểm tra: `fix: ...`, `feat: ...`
  hoặc `docs: ...`. Không push nếu người dùng chưa yêu cầu.
- Không commit `.env`, dữ liệu nhân sự, database, browser profile hoặc file backup.
- Khi bàn giao: liệt kê đã làm, kiểm chứng, phần chưa đạt và giới hạn thực tế.
- Không lan man, không hỏi lại điều đã được phép, không dừng ở việc đề xuất kế hoạch.
