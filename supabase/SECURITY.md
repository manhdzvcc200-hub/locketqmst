# Bảo mật dữ liệu LocketQMST trên Supabase

## Nâng cấp cơ sở dữ liệu

Dùng đúng dự án Supabase của LocketQMST. Sao lưu dữ liệu trước khi nâng cấp. Chạy các tệp SQL **chưa áp dụng** trong `supabase/migrations/` theo thứ tự tên đầy đủ. Nhiều tệp có cùng ngày, nên chỉ đối chiếu ngày sẽ bỏ sót thay đổi.

1. Bắt đầu từ `20261209_sessions.sql` đến `20261212_admin_gold.sql` để thiết lập phiên, hồ sơ, quản trị, giới hạn đăng nhập, quyền và mã quà tặng.
2. Chạy lần lượt `20261213_engagement.sql`, `20261213_scheduled_posts.sql` và `20261213_trial_giftcodes.sql`.
3. Kiểm tra ảnh cũ theo hướng dẫn bên dưới. Chạy `20261214_community_media.sql`, `20261214_expiry.sql`, rồi `20261214_scheduled_media.sql`. Hai migration media loại bỏ cột ảnh cũ và tạo hàng đợi dọn tệp.
4. Dùng tài khoản chủ cơ sở dữ liệu để chạy `supabase/tests/security_assertions.sql` trên dự án đích trước khi mở dịch vụ. Truy vấn chỉ đọc này kiểm tra RLS, chính sách hạn chế, quyền trên bảng, cột và RPC. Sửa mọi lỗi trước khi phát hành.

### Nếu đã có ảnh từ phiên bản cũ

Tạm dừng tạo thêm ảnh cộng đồng và lịch mới trong lúc chuyển đổi. Sau nhóm migration 20261213 và **trước khi bỏ cột ảnh**, kiểm tra số bản ghi cần xử lý. Các truy vấn này chỉ trả số lượng.

```sql
select count(*) as community_rows from public.community_moments;
select count(*) as scheduled_with_image from public.luma_scheduled_posts where image is not null;
```

- Với lịch còn ảnh, cho hàng đợi cũ chạy hết hoặc để chủ tài khoản hủy lịch trước khi nâng cấp.
- Với ảnh cộng đồng cũ, cần chuyển từng ảnh gốc, ảnh mờ và ảnh ghép hiện có sang Firebase Storage bằng phiên hợp lệ của từng người tải lên. Điền đường dẫn và URL mã hóa tương ứng theo cấu trúc trong `20261214_community_media.sql`. Tệp SQL không tự tải ảnh lên Firebase.
- Nếu ảnh chưa được chuyển đủ, migration tương ứng sẽ dừng. Giữ nguyên kiểm tra này, xử lý dữ liệu còn thiếu rồi chạy lại tệp bị dừng. Tránh chạy lại các migration cũ đã được thay thế.

## Phiên và quyền truy cập

- Chỉ máy chủ dùng khóa Supabase. RLS và quyền SQL chặn hai vai trò trình duyệt `anon`, `authenticated` truy cập trực tiếp các bảng và RPC nội bộ. Các thao tác ghi từ trình duyệt yêu cầu phiên và mã CSRF cùng origin. Đường dẫn cron yêu cầu `GET` kèm `Authorization: Bearer ${CRON_SECRET}`.
- Mọi trang và API quản trị kiểm tra `auth.localId` của phiên Locket. Trang chính trên Vercel chỉ cho phép UID chủ sở hữu đã xác minh. Các môi trường khác dùng `ADMIN_LOCKET_UIDS` và từ chối mọi người khi danh sách trống. Tên, UID do trình duyệt khai báo và cookie quản trị kiểu cũ không cấp quyền.
- `public.profiles` lưu hạng theo UID đã xác minh, thời hạn chuẩn là `tier_expires_at`. `gold_expires_at` duy trì tương thích. `public.user_profiles` giữ tùy chọn hiển thị huy hiệu. Việc tự bật huy hiệu không cấp quyền Gold. Hạng hết hạn mất quyền đã xác minh và tài khoản bị chặn không được dùng dịch vụ. `LOCKET_GOLD_FOR_ALL` chỉ điều khiển quyền thử nghiệm của công cụ cũ trên website.
- Khi đổi mã, RPC khóa hồ sơ và mã trong cùng giao dịch, giới hạn lượt thử và ngăn một UID nhận cùng mã hai lần. Hạng Diamond còn hiệu lực sẽ giữ nguyên khi thử mã Gold mà không tiêu hao mã. Quyền thành viên trên website không thay đổi thuê bao Locket.
- Nếu thiếu schema thành viên, các chức năng cơ bản có thể vẫn hoạt động. Khi mất kết nối cơ sở dữ liệu, máy chủ không bỏ qua kiểm tra khóa tài khoản. Đăng nhập thành công chưa xác nhận migration đầy đủ.

## Ảnh và dọn dữ liệu

PostgreSQL chỉ lưu metadata ảnh. `community_moments` lưu đường dẫn và URL mã hóa AES-256-GCM bằng `SERVER_ENCRYPTION_KEY` cho cả ảnh gốc, ảnh mờ 16×16 tối đa 2.048 byte và ảnh ghép. Giữ khóa 32 byte an toàn qua các lần triển khai. Trình duyệt người nhận chỉ nhận URL ảnh bí mật sau khi máy chủ kiểm tra quyền và lưu cảm xúc hoặc lời nhắn. URL Firebase đã giải mã có thể cấp quyền tải trực tiếp, nên tránh ghi URL vào log hoặc chia sẻ.

`luma_scheduled_posts` lưu `storage_path`, `download_url` và `image_md5` cho lịch chờ đăng. Công việc tham chiếu phiên máy chủ hiện có, không sao chép token. Khi hủy, hệ thống yêu cầu xóa ảnh tạm. `luma_schedule_uploads` và `community_pending_media` giữ tham chiếu để thử dọn lại nếu cần.

Sau 30 ngày, quyền xem ảnh cộng đồng qua ứng dụng hết hạn. Cron hằng ngày dùng phiên hợp lệ của từng chủ tệp để xóa trên Firebase, sau đó xác nhận qua RPC. Nếu thiếu phiên hoặc Firebase chưa xác nhận, máy chủ giữ metadata để thử lại. Tệp có thể còn trên Storage sau mốc 30 ngày. Xem lịch và điều kiện chạy trong [README](../README.md).

## Kiểm thử riêng biệt

Chạy từ thư mục gốc của repo với PGlite đã cài. Lệnh tạo PostgreSQL tạm, kiểm tra cả hai vai trò trình duyệt, quyền cột cũ, chính sách RLS, quyền gọi RPC và hạng thành viên. Kết quả chỉ phản ánh cơ sở dữ liệu tạm.

```sh
node scripts/check-rls.mjs /absolute/path/to/@electric-sql/pglite/dist/index.js
```
