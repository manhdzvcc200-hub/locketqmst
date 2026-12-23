# LocketQMST • Luma 0.3

LocketQMST là ứng dụng web Node.js kết nối trực tiếp với tài khoản, API, Firestore và Firebase Storage của Locket. Giao diện dùng nền Obsidian và điểm nhấn vàng Gold. Năm tab chính trên điện thoại là **Trang chủ / Bạn bè / Camera / Thông báo / Cá nhân**. Các công cụ khác nằm trong menu mở rộng. Có thể chạy trên máy cá nhân hoặc dùng Vercel và Supabase.

Quyền Free, Gold và Diamond của website độc lập với thuê bao Locket. Máy chủ kiểm tra hạng và thời hạn của tài khoản. Quản trị viên có thể cấp hạng hoặc phát mã quà tặng.

## Chạy

Yêu cầu Node.js 22 trở lên, không cần cài thư viện runtime.

```bash
cd locketqmst
npm start
```

Mở [localhost:4173](http://localhost:4173). Có thể đổi `PORT` trong `.env`. Đăng nhập trực tiếp trong ứng dụng bằng email hoặc số điện thoại và mật khẩu. Không đưa mật khẩu, token hoặc khóa thật vào mã nguồn. Bộ kết nối đã có cấu hình Firebase công khai mặc định.

Máy chủ local dùng RAM cho phiên và hàng đợi lịch đăng. Khởi động lại sẽ mất các tham chiếu này. Dùng dữ liệu thử trong quá trình phát triển.

## Triển khai Vercel

Repo `manhdzvcc200-hub/locketqmst` dùng `api/index.mjs` và `public/`. `vercel.json` đặt vùng chạy API tại Singapore (`sin1`), định tuyến cùng origin và chạy `npm run build`. Đích production là [locketqmst.vercel.app](https://locketqmst.vercel.app). Nếu đặt `PUBLIC_ORIGIN`, dùng chính xác origin HTTPS của ứng dụng.

1. Áp dụng các tệp còn thiếu trong `supabase/migrations/` theo thứ tự tên trên dự án Supabase dành riêng cho LocketQMST. Sau nhóm `20261213_*.sql`, chạy `20261214_community_media.sql`, `20261214_expiry.sql`, `20261214_scheduled_media.sql`, `20261215_membership_limits.sql` và `20261215_scheduling_limits.sql`. **Nếu còn ảnh cũ**, chuyển ảnh cộng đồng sang Firebase và cho lịch cũ chạy hết hoặc để chủ tài khoản hủy lịch. Migration sẽ dừng nếu dữ liệu chưa được xử lý. Xem [hướng dẫn nâng cấp](supabase/SECURITY.md) trước khi chạy.
2. Chạy `supabase/tests/security_assertions.sql` trên cơ sở dữ liệu đích. Trình duyệt không có quyền trực tiếp trên các bảng và RPC nội bộ. Các thao tác ghi của người dùng yêu cầu phiên và mã CSRF cùng origin.
3. Đặt các biến máy chủ dưới đây trong **Vercel → Settings → Environment Variables → Production**. Xem [.env.example](.env.example). Chạy kiểm thử và build trước khi phát hành. Các thay đổi biến môi trường có hiệu lực với lần triển khai mới.
4. Kiểm tra hai tác vụ trong **Cron Jobs** sau khi deploy. Cấu hình mặc định dùng hai lịch hằng ngày tương thích với Hobby. Để lịch đăng chạy theo phút, cấu hình riêng Supabase Cron hoặc đổi riêng lịch đăng trên Vercel thành `* * * * *` nếu gói hỗ trợ.

| Biến | Cấu hình máy chủ |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | URL dự án và khóa máy chủ. Với khóa `service_role` cũ, dùng `SUPABASE_SERVICE_ROLE_KEY` thay cho `SUPABASE_SECRET_KEY`. |
| `ADMIN_LOCKET_UIDS` | Các UID Locket đã xác minh, phân tách bằng dấu phẩy. Để trống sẽ khóa toàn bộ quyền quản trị. Đăng nhập ở trang chính rồi mở `/admin`. |
| `CRON_SECRET` | Giá trị ngẫu nhiên riêng cho Vercel Cron. Thiếu biến này thì máy chủ từ chối cron và tắt xếp lịch trên Vercel. |
| `SERVER_ENCRYPTION_KEY` | Khóa AES-256-GCM dài đúng 32 byte, biểu diễn bằng 64 chữ số hex hoặc Base64 chuẩn. Giữ khóa cũ để tiếp tục dọn ảnh cộng đồng đã mã hóa. |

Có thể tạo từng giá trị mới cho hai biến cuối bằng cách chạy riêng `openssl rand -hex 32` hai lần trên máy tin cậy. Giữ chúng độc lập và chỉ lưu trong kho bí mật của máy chủ. Giữ nguyên `SERVER_ENCRYPTION_KEY` qua các lần deploy. Mất khóa sẽ khiến máy chủ không đọc hoặc dọn được các URL đã mã hóa.

Phiên Locket dùng chung giữa các instance qua Supabase. Cookie HttpOnly chỉ chứa mã phiên. Phiên có hạn 30 ngày và được gia hạn khi dùng. Đăng xuất hoặc thu hồi phiên sẽ xóa bản ghi dùng chung. Mất kết nối Supabase trả 503. Giới hạn đăng nhập là 8 lần trong 15 phút trên mỗi mã băm IP.

### Vercel Cron

Vercel tự gửi `Authorization: Bearer ${CRON_SECRET}` tới hai route `GET`. Thiếu hoặc sai giá trị sẽ nhận 403. Không truyền khóa trong URL.

| Route | Lịch UTC | Công việc |
|---|---|---|
| `/api/cron/scheduled-posts` | `0 2 * * *` lúc 02:00 UTC, 09:00 Việt Nam | Xử lý lịch đến hạn, xóa lịch lỗi hoặc quá hạn và thử lại thao tác xóa tệp tạm. |
| `/api/cron/cleanup` | `0 3 * * *` lúc 03:00 UTC, 10:00 Việt Nam | Gọi RPC dọn phiên và lượt thử hết hạn, xử lý ảnh cộng đồng quá 30 ngày và tệp chưa gắn với bài. |

## Tính năng mới ngày 13/12/2026

- Trong Camera, mở **Thêm vào ảnh** để gắn giờ chụp, thời tiết hoặc nhạc vào lời nhắn của ảnh và video. **Giờ chụp** thêm giờ ngay. **Thời tiết** (Diamond) mở ô địa điểm, chỉ xin quyền vị trí khi bạn bấm **Lấy thời tiết tại đây** để tra cứu trên Open-Meteo. **Nhạc** cho phép chọn tâm trạng hoặc dán liên kết Spotify/YouTube. Với Diamond, nếu bỏ trống tâm trạng, máy chủ lấy tên bài qua oEmbed khi bấm gắn nhạc. Nhạc không tự phát.
- **Khiên chuỗi** cấp 1 khiên cho Gold và 2 khiên cho Diamond mỗi tháng theo hạng đã xác minh. Bấm **Dùng khiên cho hôm qua**. Server xác minh lịch sử của chính chủ, nối một ngày bỏ lỡ trên website và không trừ hai lần khi bấm lại. Chuỗi Locket gốc không bị thay đổi. Lời nhắc trước hết ngày chỉ hiển thị khi trang đang mở.
- Trong Camera, mở **Hẹn giờ đăng ảnh** để chọn người nhận và xếp tối đa 3 ảnh cho Gold hoặc 5 ảnh cho Diamond. Các ảnh cách nhau 5 hoặc 10 phút. Diamond có thể chọn giờ bắt đầu trong 7 ngày tới. Thời điểm gửi thực tế phụ thuộc vào tần suất chạy cron ở trên. Có thể đóng tab. Khi chạy local cần giữ máy chủ hoạt động. Đăng xuất hoặc thu hồi phiên sẽ ngăn lịch cũ gửi ảnh. Đăng nhập rồi xếp lại nếu cần. Trạng thái chưa chắc chắn không tự đăng lại để tránh trùng ảnh.
- Admin → **Mã quà tặng** có mặc định Gold 3 ngày, mã tùy đặt như QMSTVIP/TET2027, giới hạn lượt dùng/thời hạn và link `/?gift=CODE`. Không tự tạo mã hoặc tự dùng mã khi mở link. Người nhận đăng nhập rồi bấm kích hoạt. Hết hạn sẽ mất quyền mới theo hồ sơ.

### Lưu và xóa ảnh

`prepareImageForUpload` nén ảnh thành JPEG vuông tối đa 1.080 px, bắt đầu ở chất lượng `0.82` rồi giảm chất lượng hoặc kích thước nếu cần để tệp nhỏ hơn 300.000 byte. Dữ liệu ảnh đi qua bộ nhớ máy chủ để tải lên Firebase Storage của Locket. **PostgreSQL chỉ lưu metadata ảnh**, kể cả với bản xem trước. Không ghi tệp hoặc chuỗi Base64 ảnh vào hai bảng dưới đây.

- `public.luma_scheduled_posts` lưu `storage_path`, `download_url` và `image_md5` ngay khi xếp lịch. Cron xác minh lại phiên và người nhận rồi gọi `postMomentV2` bằng URL có sẵn. Khi hủy lịch đang chờ, máy chủ yêu cầu xóa tệp ngay. Nếu chưa xóa được thì hàng đợi giữ đường dẫn để thử lại. Tệp đã đăng hoặc chưa rõ kết quả đăng được giữ để tránh làm hỏng bài đã gửi.
- **Ảnh bí mật và Khung bạn thân** dùng chung hạn mức tạo 3 lần/ngày cho Gold, tính theo giờ Việt Nam. Diamond không giới hạn số lần tạo. Free mở ảnh bằng tim hoặc lời nhắn. URL ảnh được mã hóa bằng AES-256-GCM với `SERVER_ENCRYPTION_KEY`. Khi thiếu khóa, tính năng ảnh riêng tạm dừng. Khung đôi nhận một lời mời mỗi lần. Từ chối sẽ ẩn lời mời trên thiết bị.
- **ZIP kỷ niệm** đóng gói trên thiết bị từ ảnh chính chủ. Gold xuất theo tháng, tối đa 300 ảnh. Diamond xuất theo tháng hoặc năm, tối đa 1.000 ảnh. Giới hạn 150 MB ảnh mỗi lượt, kèm `captions.json`.
- **Hồ sơ** cho phép ghim 2 ảnh với Gold và 4 ảnh với Diamond trên thiết bị. Lượt xem là số bạn khác nhau trong 24 giờ tính trên bộ nhớ tạm của từng máy chủ, tối đa 500 bạn. Diamond xem được danh sách. Khi đổi máy chủ hoặc khởi động lại, số liệu có thể thay đổi.
- **Tin nhắn** hỗ trợ trả lời bằng văn bản có tham chiếu khoảnh khắc. Bản ghi âm có thể phát lại, tải về hoặc chia sẻ qua hệ điều hành. Trạng thái đang nhắn, online và gọi điện phụ thuộc vào thông tin bạn bè mà Locket cung cấp.
- Bản cập nhật giữ nguyên dữ liệu cũ trong `public.community_moments`. Tác vụ dọn ảnh cộng đồng vẫn áp dụng thời hạn 30 ngày. Mỗi lượt cron xem xét tối đa 100 bản ghi cần dọn và cần phiên hợp lệ của từng người đã tải tệp lên Firebase. Nếu thiếu phiên hoặc xóa thất bại, ứng dụng giữ metadata để thử lại.

### Khởi tạo và chuyển tab

`GET /api/bootstrap` trả thông tin phiên, hạng thành viên, chuỗi, khiên và cấu hình hệ thống. Với tài khoản đã đăng nhập, máy chủ lấy song song tối đa 18 bài Feed và 30 mục lịch sử để tính chuỗi. Giao diện dùng lại dữ liệu này khi mở trang.

Camera chỉ tải thư viện khung và nội dung sáng tạo khi người dùng mở màn hình này và có quyền sử dụng. Feed cộng đồng chỉ cần kiểm tra danh sách bạn bè hiện tại, không tải lại toàn bộ hồ sơ.

Nếu Locket trả thiếu hồ sơ, ứng dụng dùng tên và ảnh đại diện đã nhận cho cùng mã bạn bè, kể cả từ bài đăng. Bản triển khai trực tuyến giữ tạm tối đa 500 hồ sơ mỗi phiên trong bộ nhớ của từng tiến trình, tối đa 100 phiên, và bỏ dữ liệu sau 10 phút không cập nhật hoặc khi tiến trình đó nhận yêu cầu đăng xuất. Bộ nhớ này không được ghi vào cơ sở dữ liệu và không quyết định danh sách người nhận. Khi còn thiếu tên, người dùng có thể nhấn **Tải lại tên** trên Feed. Đăng xuất cũng xóa số bạn bè trên thanh điều hướng.

Feed và lưới Hồ sơ hiển thị theo đợt 18 khoảnh khắc. `IntersectionObserver` nạp tiếp khi cuộn gần cuối, có nút tải thêm dự phòng. Hai ảnh Feed đầu được ưu tiên, các ảnh sau tải khi đến gần màn hình và giải mã bất đồng bộ. Ứng dụng dùng lại dữ liệu Feed, bạn bè và hoạt động thông báo trong 60 giây trừ khi thay đổi dữ liệu hoặc chủ động tải lại. Cảm xúc và phản hồi nhanh hiện ngay, rồi được hoàn tác khi gửi lỗi. Bài đăng được chèn lên đầu Feed khi máy chủ xác nhận thành công.

## Tìm các chức năng

Đăng nhập email, danh sách bạn bè và Feed đã được xác nhận bằng tài khoản thật trên máy cá nhân ngày 07/12/2026. Các kiểm thử mô phỏng chưa xác nhận mọi thao tác ghi với hệ thống Locket thật.

| Vị trí trong Luma | Nội dung đã tích hợp | Mức xác minh |
|---|---|---|
| **Camera** | Camera, ảnh từ máy, Photobooth (PTB), chỉnh ảnh, lưu PNG và gửi ảnh | Đã thử trên Chrome với camera giả và ảnh mẫu. Huỷ chụp lại một ô giữ nguyên ảnh ghép. Bắt đầu lại xoá cả ảnh đang chờ. Chưa thử camera phần cứng hoặc đăng ảnh thật |
| **Studio ảnh** trong trang Camera | Crop vuông, phóng to/dịch khung, xoay/lật, sáng/tương phản/bão hòa, tám preset, khung, chữ và emoji | Có mã và kiểm thử xử lý local. Chưa nghiệm thu đầy đủ trên các thiết bị |
| **Feed → Mới nhất** | Feed của tài khoản Locket | Đã xem được dữ liệu tài khoản thật |
| **Feed → Lịch sử** | Firestore database `locket`, phân trang thật, lọc người đăng, tìm chú thích trong phần đã tải, xuất JSON phần đã tải | Có adapter, UI và test mock/HTTP. Chưa xác minh dữ liệu lịch sử thật |
| Trên một khoảnh khắc | Gửi cảm xúc, mở hoạt động/lượt xem, trả lời qua chat | Có mã và test. Chưa thử thao tác ghi thật. Lượt xem vẫn chịu quyền sở hữu/thuê bao do Locket quyết định |
| **Bạn bè** | Danh sách bạn, tìm trong danh sách, công cụ tìm username, lời mời đến/đi và gửi/chấp nhận lời mời | Danh sách bạn thật đã xem được. Tìm kiếm và thay đổi quan hệ chưa thử live |
| **Tin nhắn** | Danh sách hội thoại, đọc/phân trang tin, gửi văn bản 1:1 và trả lời một khoảnh khắc | Có adapter, UI và test. Chưa xác minh chat thật. Chưa có đồng bộ realtime hoặc gửi chat nhóm |
| **Video studio** | Chọn MP4, crop vuông, chọn đoạn tối đa 10 giây, tạo thumbnail, chuẩn bị/tải video và gửi cho người nhận đã chọn | Có pipeline và test. Khả năng xuất MP4 phụ thuộc trình duyệt, chưa xác nhận đăng video thật |
| **Rollcall** | Chọn năm/tuần và đọc bài Rollcall | Có adapter, UI và test. Chưa xác minh response của tài khoản thật |
| **Hồ sơ** | Tên/username/avatar thật từ phiên và API, bài đăng của chính tài khoản từ lịch sử, chỉnh tên/họ/ngày sinh qua `changeProfileInfo` và đọc lại để xác nhận | Adapter và mock đã kiểm tra. Chưa xác minh sửa hồ sơ thật. Có luồng đổi avatar, chưa hỗ trợ đổi username. Tab Đã lưu giải thích rõ chưa hỗ trợ |
| **Thông báo** | Tổng hợp lời mời và hội thoại, hỗ trợ lọc và chấp nhận lời mời | Chưa có giao thức inbox Locket được xác minh. Không tạo thông báo hoặc số đếm giả |
| **Cài đặt** | Giao diện Obsidian & Gold, chuyển động, xuất/nhập/đặt lại cài đặt, PWA/cập nhật giao diện | Có mã và kiểm thử schema/cache. Chưa nghiệm thu cài PWA trên mọi thiết bị |

Trên màn hình nhỏ, năm tab chính luôn sẵn có và các công cụ phụ nằm trong menu mở rộng. `capabilities` từ `/api/status` cho biết đường mã được triển khai. `notifications: false` biểu thị inbox chưa hỗ trợ. `liveVerified: false` là trạng thái thận trọng chung của tích hợp mở rộng, không phủ nhận kết quả đăng nhập email/bạn bè/feed mà người dùng đã xác nhận.

## Giới hạn hiện tại

- Luồng số điện thoại + mật khẩu mới chỉ kiểm thử mock. Chưa có xác nhận đăng nhập tài khoản thật. Không có Google hoặc OTP theo phạm vi đã chọn.
- Chỉnh tên/họ/ngày sinh đã có adapter và bước đọc lại xác nhận, nhưng chưa thử ghi thật. Đã có công cụ đổi avatar và chưa hỗ trợ sửa username.
- Hộp thông báo gốc của Locket và danh sách bài đã lưu chưa hỗ trợ. Giao diện không thay bằng thông báo, ảnh hoặc số đếm mẫu.
- Chưa xác nhận gửi ảnh/video, gửi tin, cảm xúc, lời mời hay thay đổi bạn bè trên tài khoản thật. Mỗi thao tác ghi cần người dùng tự chọn và bấm gửi.
- Chưa gửi chat nhóm, đồng bộ chat realtime, gửi file/voice trong chat, thu hồi tin hoặc gửi/xóa reaction tin nhắn. Một số reaction đã có trong dữ liệu tin nhắn chỉ được hiển thị.
- Chưa có giao diện hủy/từ chối lời mời. Adapter có remove/block/unblock nhưng chưa coi là luồng UI đã hoàn thiện.
- Chưa đăng/bình luận/reaction Rollcall hoặc khôi phục chuỗi trong app Locket gốc. Khiên trong bản này chỉ nối ngày bỏ lỡ trên website như mô tả ở phần tính năng mới.
- Xuất JSON chỉ bao gồm các khoảnh khắc đã tải vào trang.
- Chưa có widget native iOS/Android, push notification hoặc đọc dữ liệu tài khoản khi offline.
- Chưa có thanh toán hoặc phát nhạc trực tiếp. Có link Spotify/YouTube, mood, giờ, thời tiết và tên địa điểm trong caption như mô tả ở phần tính năng mới. Quyền website không cấp thuê bao Locket gốc.

Ở chế độ Ảnh, chạm nút chụp để chụp ngay, giữ từ 300 ms để quay và thả để dừng (tối đa 30 giây). Camera trước và Photobooth giữ cùng hướng giữa ảnh xem trước và ảnh đã chụp. Có thể chủ động lật ảnh trong Studio. Clip mở trong hộp xem lại để chọn đoạn, chuẩn bị, chọn người nhận và bấm gửi. Không có tab Video riêng. Photobooth vẫn chỉ chụp ảnh. Nút “Quay video” hỗ trợ thao tác bằng bàn phím. Video trước khi gửi chỉ nằm tạm trong RAM của trang, không tự lưu vào thư viện máy. Bấm “Lưu video gốc” để tải tệp. Rời camera hoặc đăng xuất sẽ xóa bản tạm. Khi gửi, backend chuyển dữ liệu trong bộ nhớ lên Firebase Storage của Locket (`locket-video`, thumbnail `locket-img`) rồi gọi `postMomentV2`. Không lưu media vào Supabase hoặc đĩa máy chủ website.

Tệp WebM chỉ được nhận từ luồng quay. Không đổi nhãn WebM thành MP4. Video đăng tối đa 10 giây, 2,5 MB và 100 người nhận để phần thân JSON base64 vừa giới hạn request của Vercel. Trình duyệt cần hỗ trợ mã hóa MP4 để cắt/xuất. Nếu không, chỉ nhận video MP4 vuông, ngắn và nhỏ sẵn theo giới hạn. Việc giữ âm thanh phụ thuộc khả năng capture của trình duyệt. Người dùng phải chủ động cho phép xuất không âm thanh khi cần. Luồng upstream chưa được xác nhận bằng bài đăng video thật.

## Kiểm chứng với dữ liệu thật

1. Dùng cùng bản ở cổng 4173 đã đăng nhập. Đối chiếu **Bạn bè** và **Mới nhất** với app Locket.
2. Mở **Lịch sử**, thử tải trang tiếp và đối chiếu một số mốc ngày/người đăng. Lỗi truy cập phải hiện lỗi, không được coi là tài khoản không có ảnh.
3. Kiểm tra các phần chỉ đọc như hội thoại, lời mời và Rollcall trước.
4. Chỉ thử đăng ảnh/video, nhắn tin hoặc cảm xúc khi người dùng chủ động thực hiện. Xác nhận kết quả trong app Locket gốc và đúng người nhận.
5. Nếu hiện “chưa xác nhận”, kiểm tra app gốc trước khi gửi lại. Server không tự phát lại thao tác ghi sau timeout hoặc lỗi 401.

## Kiến trúc và dữ liệu

```text
Trình duyệt → API Node.js cùng origin → Firebase Auth / API / Firestore / Storage của Locket
                                    └→ Supabase trên Vercel hoặc RAM khi chạy local
```

- `public/app.js` điều phối camera, phiên, Feed và điều hướng. `public/sw.js` chỉ lưu đệm các tệp giao diện, loại trừ API và ảnh hoặc video tài khoản.
- `src/server.mjs` kiểm tra phiên, CSRF và người nhận. `src/locket.mjs`, `src/social.mjs` và `src/video.mjs` kết nối các API Locket.
- `src/media-storage.mjs` mã hóa URL ảnh cộng đồng. `src/engagement-routes.mjs` kiểm tra quyền mở ảnh. `src/scheduled-posts.mjs` xử lý lịch đăng và hàng đợi dọn tệp.

Máy chủ giữ token đăng nhập và token làm mới trong kho phiên. Ứng dụng không ghi mật khẩu vào tệp hoặc localStorage. Thiết bị lưu cài đặt giao diện, mã ảnh ghim và mã lời mời đã ẩn. Xử lý ảnh/video ở trình duyệt. Backend không lưu media lên đĩa.

## Kiểm thử

Cần Node.js, npm và Git CLI. Để kiểm tra đủ PostgreSQL và RLS trên cơ sở dữ liệu tạm, cài riêng `@electric-sql/pglite` (đã thử với 0.3.14). Từ thư mục gốc repo, thay đường dẫn module bằng đường dẫn thực rồi chạy các lệnh dưới đây.

```bash
export PGLITE_MODULE_PATH="/absolute/path/to/@electric-sql/pglite/dist/index.js"
export LOCKET_SECURITY_MIGRATIONS_DIR="$PWD/supabase/migrations"
npm test
node scripts/check-rls.mjs "$PGLITE_MODULE_PATH"
npm run build
```

Nếu thiếu các biến này, một số kiểm thử PostgreSQL sẽ bị bỏ qua. Các lệnh trên không cần khóa production. Build kiểm tra cú pháp, tài nguyên, các tệp ngoại tuyến và quét bí mật trong `public/`. Kiểm thử local không xác nhận quyền thực tế trên Supabase. Vẫn cần chạy `supabase/tests/security_assertions.sql` trên cơ sở dữ liệu đích.

Lệnh `npm run diagnose:auth` chỉ gửi JSON trống để kiểm tra kết nối. `reachable` xác nhận đường kiểm tra nhận được yêu cầu. Xem phần **Tìm các chức năng** và **Giới hạn hiện tại** cho phạm vi tích hợp, `supabase/SECURITY.md` cho cấu hình dữ liệu và `THIRD_PARTY_NOTICES.md` cho nguồn/giấy phép.

## Bảo trì tài nguyên tùy chọn

Ảnh tối ưu và thumbnail cần để chạy đã có trong `public/assets/`. Không cần tạo lại khi khởi động hoặc build. Nếu bảo trì catalog, các script `analyze-public-photobooth.mjs`, `optimize-frame-assets.mjs` và `create-frame-thumbnails.mjs` cần gói tùy chọn `@napi-rs/canvas` được cài cạnh mã nguồn. Riêng script phân tích cho phép đặt `LUMA_CANVAS_PACKAGE` để dùng đường dẫn module khác. Script tải lại ảnh gốc `download-public-photobooth.py` cần Python và Pillow. Ảnh gốc trong `source-assets/` không nằm trong gói bàn giao.
