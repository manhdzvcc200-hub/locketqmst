# LocketQMST • Luma 0.3

LocketQMST là ứng dụng web Node.js kết nối trực tiếp với tài khoản, API, Firestore và Firebase Storage của Locket. Giao diện dùng nền Obsidian và điểm nhấn vàng Gold. Năm tab chính trên điện thoại là **Trang chủ / Bạn bè / Camera / Thông báo / Cá nhân**. Các công cụ khác nằm trong menu mở rộng. Có thể chạy trên máy cá nhân hoặc dùng Vercel và Supabase.

**Gold vĩnh viễn** được cấp tự động cho mọi tài khoản Locket đăng nhập thành công và không bị khóa khi máy chủ đã kết nối với dữ liệu thành viên trên Supabase. Gold chỉ có hiệu lực trong LocketQMST. Thuê bao và quyền truy cập dữ liệu trong ứng dụng Locket gốc vẫn do Locket quyết định.

## Tìm khoảnh khắc

Trên Trang chủ, tìm theo tên hoặc lời nhắn, kể cả khi gõ không dấu. Nhấn phím `/` để vào ô tìm kiếm. Chọn **Của mình**, **Video**, **Hôm nay** hoặc **7 ngày** để thu hẹp kết quả. Ngày tính theo thiết bị, gồm cả hôm nay.

Trong lưới ba cột, mở một ảnh rồi vuốt hoặc dùng phím mũi tên để chuyển giữa các kết quả. Nhấn **Esc** để quay lại lưới hoặc **Xem bài đăng** để trả lời. Tìm kiếm chạy trên máy với những khoảnh khắc đã tải. Khi lọc hoặc mở lưới, chọn **Tải thêm ảnh cũ** để xem tiếp từng trang.

## Chạy

Yêu cầu Node.js 22 trở lên, không cần cài thư viện runtime.

```bash
cd locketqmst
npm start
```

Mở [localhost:4173](http://localhost:4173). Có thể đổi `PORT` trong `.env`. Đăng nhập trực tiếp trong ứng dụng bằng email hoặc số điện thoại và mật khẩu. Không đưa mật khẩu, token hoặc khóa thật vào mã nguồn. Bộ kết nối đã có cấu hình Firebase công khai mặc định.

Máy chủ local dùng RAM cho phiên và hàng đợi lịch đăng. Khởi động lại sẽ mất các tham chiếu này. Dùng dữ liệu thử trong quá trình phát triển.

## Triển khai Vercel

Repo `manhdzvcc200-hub/locketqmst` dùng `api/index.mjs` và mã nguồn giao diện ở `public/`. `vercel.json` đặt vùng chạy API tại Singapore (`sin1`), định tuyến cùng origin và xuất giao diện từ `dist/`. Đích production là [locketqmst.vercel.app](https://locketqmst.vercel.app). Nếu đặt `PUBLIC_ORIGIN`, dùng chính xác origin HTTPS của ứng dụng.

Để tạo bản phát hành trên máy, chạy `npm ci` rồi `npm run build`. Lệnh build tạo lại `dist/`, gộp JavaScript bằng esbuild và nối CSS theo thứ tự trong trang. Tên hai tệp chứa mã băm nội dung để trình duyệt có thể dùng lại tệp cũ. Service worker chỉ chuẩn bị sẵn năm tệp giao diện và đối chiếu nội dung khi cập nhật. Các cuộc gọi API và dữ liệu tài khoản không vào bộ nhớ đệm này.

Camera tải danh mục khi mở trình sửa tương ứng. Khi có bài đến hạn, trình duyệt chỉ tự kiểm tra trạng thái nếu bảng lịch đăng đang mở và tab đang hiển thị. Đóng bảng hoặc tab không ảnh hưởng đến tác vụ đăng trên máy chủ.

1. Áp dụng các tệp còn thiếu trong `supabase/migrations/` theo thứ tự tên trên dự án Supabase dành riêng cho LocketQMST. Sau nhóm `20261213_*.sql`, chạy `20261214_community_media.sql`, `20261214_expiry.sql`, `20261214_scheduled_media.sql`, `20261215_membership_limits.sql` và `20261215_scheduling_limits.sql`. **Nếu còn ảnh cũ**, chuyển ảnh cộng đồng sang Firebase và cho lịch cũ chạy hết hoặc để chủ tài khoản hủy lịch. Migration sẽ dừng nếu dữ liệu chưa được xử lý. Xem [hướng dẫn nâng cấp](supabase/SECURITY.md) trước khi chạy.
2. Chạy `supabase/tests/security_assertions.sql` trên cơ sở dữ liệu đích. Trình duyệt không có quyền trực tiếp trên các bảng và RPC nội bộ. Các thao tác ghi của người dùng yêu cầu phiên và mã CSRF cùng origin.
3. Đặt các biến máy chủ dưới đây trong **Vercel → Settings → Environment Variables → Production**. Xem [.env.example](.env.example). Chạy kiểm thử và build trước khi phát hành. Các thay đổi biến môi trường có hiệu lực với lần triển khai mới.
4. Kiểm tra hai tác vụ trong **Cron Jobs** sau khi deploy. Cấu hình mặc định dùng hai lịch hằng ngày tương thích với Hobby. Để lịch đăng chạy theo phút, cấu hình riêng Supabase Cron hoặc đổi riêng lịch đăng trên Vercel thành `* * * * *` nếu gói hỗ trợ.

| Biến | Cấu hình máy chủ |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | URL dự án và khóa máy chủ. Với khóa `service_role` cũ, dùng `SUPABASE_SERVICE_ROLE_KEY` thay cho `SUPABASE_SECRET_KEY`. |
| `ADMIN_LOCKET_UIDS` | Danh sách UID quản trị cho máy cá nhân và môi trường thử nghiệm. Trang chính trên Vercel chỉ cấp quyền theo UID chủ sở hữu đã xác minh. |
| `CRON_SECRET` | Giá trị ngẫu nhiên riêng cho Vercel Cron. Thiếu biến này thì máy chủ từ chối cron và tắt xếp lịch trên Vercel. |
| `SERVER_ENCRYPTION_KEY` | Khóa AES-256-GCM dài đúng 32 byte, biểu diễn bằng 64 chữ số hex hoặc Base64 chuẩn. Giữ khóa cũ để tiếp tục dọn ảnh cộng đồng đã mã hóa. |

Có thể tạo từng giá trị mới cho hai biến cuối bằng cách chạy riêng `openssl rand -hex 32` hai lần trên máy tin cậy. Giữ chúng độc lập và chỉ lưu trong kho bí mật của máy chủ. Giữ nguyên `SERVER_ENCRYPTION_KEY` qua các lần deploy. Mất khóa sẽ khiến máy chủ không đọc hoặc dọn được các URL đã mã hóa.

Phiên Locket dùng chung giữa các instance qua Supabase. Cookie HttpOnly chỉ chứa mã phiên. Phiên khách hết hạn sau 24 giờ không hoạt động. Phiên đã đăng nhập giữ hạn 30 ngày và được gia hạn khi dùng. Phiên khách cũ được áp dụng hạn mới khi truy cập lại hoặc hết hạn theo mốc cũ. Đăng xuất hoặc thu hồi phiên sẽ xóa bản ghi dùng chung. Mất kết nối Supabase trả 503. Giới hạn đăng nhập là 8 lần trong 15 phút trên mỗi mã băm IP.

### Trang quản trị

1. Bản chính trên `locketqmst.vercel.app` chỉ cho phép UID chủ sở hữu trong `src/admin-routes.mjs`. Ở máy cá nhân, cấu hình `ADMIN_LOCKET_UIDS` bằng UID dùng để kiểm thử. Để trống sẽ tắt quản trị ở máy cá nhân.
2. Mở [trang quản trị](https://locketqmst.vercel.app/admin) hoặc [`/admin` trên máy cá nhân](http://localhost:4173/admin). Khi chưa đăng nhập, bạn sẽ được chuyển đến `/admin/login`. Đăng nhập bằng tài khoản Locket đã được cấp quyền.
3. Nếu đang dùng tài khoản khác, chọn **Đăng xuất để đổi tài khoản**. Trang quản trị dùng chung phiên với ứng dụng nên thao tác này cũng đăng xuất khỏi trang chính. Khi đã có quyền, bạn có thể vào thẳng **Vào Admin** từ menu ứng dụng.

Máy chủ kiểm tra UID đã xác thực cho cả trang quản trị và API quản trị. Hạng Gold không cấp quyền quản trị. Trong **Tổng quan**, **Tổng người dùng** đếm mỗi UID Locket đã ghi nhận một lần, kể cả tài khoản bị khóa. Đăng nhập nhiều lần hoặc dùng nhiều thiết bị không làm tăng số đếm. **Thành viên Gold** đếm các tài khoản có Gold còn hiệu lực, gồm cả các gói cũ đã được quy về Gold.

### Vercel Cron

Vercel tự gửi `Authorization: Bearer ${CRON_SECRET}` tới hai route `GET`. Thiếu hoặc sai giá trị sẽ nhận 403. Không truyền khóa trong URL.

| Route | Lịch UTC | Công việc |
|---|---|---|
| `/api/cron/scheduled-posts` | `0 2 * * *` lúc 02:00 UTC, 09:00 Việt Nam | Xử lý lịch đến hạn, xóa lịch lỗi hoặc quá hạn và thử lại thao tác xóa tệp tạm. |
| `/api/cron/cleanup` | `0 3 * * *` lúc 03:00 UTC, 10:00 Việt Nam | Gọi RPC dọn phiên và lượt thử hết hạn, xử lý ảnh cộng đồng quá 30 ngày và tệp chưa gắn với bài. |

## Gold trên LocketQMST

Mở **Cài đặt → Quyền lợi Gold và mã quà tặng** để kiểm tra hạng và thời hạn. Với phiên đăng nhập có từ trước khi cập nhật, mở lại ứng dụng để máy chủ kiểm tra và cấp Gold vĩnh viễn cho tài khoản đủ điều kiện. Máy chủ lưu quyền theo UID. Chạy cục bộ mà chưa kết nối dữ liệu thành viên trên Supabase sẽ không tự cấp Gold.

- **Camera** có đầy đủ khung Photobooth và caption đặc biệt. Trong **Thêm vào ảnh**, chọn **Giờ chụp**, **Thời tiết** hoặc **Nhạc**. Ứng dụng chỉ hỏi quyền vị trí khi bạn bấm **Lấy thời tiết tại đây** để tra cứu trên Open-Meteo. Dán liên kết Spotify hoặc YouTube và để trống tâm trạng để tự lấy tên bài hát. Nhạc không tự phát.
- **Khoảnh khắc** có hiệu ứng mưa cảm xúc và danh sách người đã xem ảnh của bạn nếu Locket cung cấp dữ liệu. Hiệu ứng tuân theo cài đặt giảm chuyển động.
- **Chuỗi** có 2 khiên mỗi tháng. Chọn **Dùng khiên cho hôm qua** để bảo vệ một ngày bỏ lỡ sau chuỗi đã có. Máy chủ kiểm tra lịch sử và chỉ trừ một khiên cho cùng một ngày. Khiên chỉ nối chuỗi trên LocketQMST. Lời nhắc mặc định xuất hiện trong 6 giờ cuối ngày khi trang đang mở và bạn có thể tắt lời nhắc.
- **Camera → Hẹn giờ đăng ảnh** cho phép chọn người nhận, xếp 1–5 ảnh mỗi lượt, cách nhau 5 hoặc 10 phút và chọn giờ bắt đầu trong 7 ngày tới. Thời điểm gửi thực tế phụ thuộc vào tần suất chạy cron. Có thể đóng tab. Khi chạy cục bộ, hãy giữ máy chủ hoạt động. Đăng xuất hoặc thu hồi phiên sẽ ngăn lịch cũ gửi ảnh. Lịch chưa rõ kết quả sẽ không tự đăng lại.

### Quản lý hạng và mã quà tặng

Trong **Quản lý thành viên**, quản trị viên có thể thay đổi hạng hoặc thời hạn. Thay đổi được áp dụng cho phiên đã qua bước cấp Gold tự động. Lần đăng nhập tiếp theo sẽ cấp lại Gold vĩnh viễn nếu tài khoản không bị khóa. Để ngăn truy cập, dùng chức năng khóa tài khoản.

Trong **Mã Giftcode**, quản trị viên có thể tạo mã Gold 3 ngày (mặc định), 30 ngày, 1 năm hoặc vĩnh viễn, đặt tên mã, số lượt dùng và hạn đổi. Người nhận mở liên kết `/?gift=CODE`, đăng nhập rồi bấm kích hoạt. Mã có thời hạn không rút ngắn gói Gold vĩnh viễn đang có.

### Lưu và xóa ảnh

`prepareImageForUpload` nén ảnh thành JPEG vuông tối đa 1.080 px, bắt đầu ở chất lượng `0.82` rồi giảm chất lượng hoặc kích thước nếu cần để tệp nhỏ hơn 300.000 byte. Dữ liệu ảnh đi qua bộ nhớ máy chủ để tải lên Firebase Storage của Locket. **PostgreSQL chỉ lưu metadata ảnh**, kể cả với bản xem trước. Không ghi tệp hoặc chuỗi Base64 ảnh vào hai bảng dưới đây.

- `public.luma_scheduled_posts` lưu `storage_path`, `download_url` và `image_md5` ngay khi xếp lịch. Cron xác minh lại phiên và người nhận rồi gọi `postMomentV2` bằng URL có sẵn. Khi hủy lịch đang chờ, máy chủ yêu cầu xóa tệp ngay. Nếu chưa xóa được thì hàng đợi giữ đường dẫn để thử lại. Tệp đã đăng hoặc chưa rõ kết quả đăng được giữ để tránh làm hỏng bài đã gửi.
- **Ảnh bí mật và Khung bạn thân** cho phép thành viên Gold tạo ảnh không giới hạn số lần trong ngày. Người nhận hạng Thường có thể mở ảnh bằng tim hoặc lời nhắn. Gold có thêm các biểu tượng cảm xúc. URL ảnh được mã hóa bằng AES-256-GCM với `SERVER_ENCRYPTION_KEY`. Khi thiếu khóa, tính năng ảnh riêng tạm dừng. Khung đôi nhận một lời mời mỗi lần. Từ chối sẽ ẩn lời mời trên thiết bị.
- **ZIP kỷ niệm** đóng gói trên thiết bị từ ảnh chính chủ. Gold xuất theo tháng hoặc năm, tối đa 1.000 ảnh và 150 MB mỗi lượt, kèm `captions.json`. ZIP và Recap giới hạn truy vấn theo kỳ đã chọn, múi giờ Việt Nam. ZIP ưu tiên tải trực tiếp ảnh hợp lệ của chủ tài khoản từ Locket. Nếu không được, ứng dụng dùng API kiểm tra quyền sở hữu. Liên kết tải ảnh không được đưa vào tệp ZIP.
- **Hồ sơ** cho phép thành viên Gold ghim tối đa 4 ảnh trên thiết bị và xem danh sách bạn bè đã ghé hồ sơ trên LocketQMST trong 24 giờ qua. Mỗi máy chủ lưu tạm tối đa 500 người xem khác nhau. Khi đổi máy chủ hoặc khởi động lại, số liệu có thể thay đổi.
- **Tin nhắn** hỗ trợ trả lời bằng văn bản có tham chiếu khoảnh khắc. Bản ghi âm có thể phát lại, tải về hoặc chia sẻ qua hệ điều hành. Trạng thái đang nhắn, online và gọi điện phụ thuộc vào thông tin bạn bè mà Locket cung cấp.
- Bản cập nhật giữ nguyên dữ liệu cũ trong `public.community_moments`. Tác vụ dọn ảnh cộng đồng vẫn áp dụng thời hạn 30 ngày. Mỗi lượt cron xem xét tối đa 100 bản ghi cần dọn và cần phiên hợp lệ của từng người đã tải tệp lên Firebase. Nếu thiếu phiên hoặc xóa thất bại, ứng dụng giữ metadata để thử lại.

### Photobooth Live, Streak đôi và QMST Recap

- **Camera → PTB → Dải ảnh của bạn → Photobooth Live**. Chụp hoặc chọn đủ ảnh, rồi chọn tốc độ. Video phát xuôi và ngược, giữ bộ lọc và hiệu ứng của ảnh. Khung ghép dành cho ảnh tĩnh.
- **Cá nhân → Chuỗi → Streak đôi**. Chọn một người bạn để xem các ngày cả hai cùng đăng theo giờ Việt Nam. Ứng dụng dùng bài đã tải, bỏ qua ngày được bảo vệ bằng khiên và tính huy hiệu theo kỷ lục 3, 7, 14, 30, 100 hoặc 365 ngày. Khi lịch sử còn thiếu, số ngày và huy hiệu có thể thay đổi sau khi tải thêm. Chuỗi này không xác nhận hai người đã gửi ảnh trực tiếp cho nhau.
- **Cá nhân → Recap**. Thành viên Gold chọn một tháng hoặc cả năm. Khi bấm **Tạo Recap**, ứng dụng tìm trong tối đa 20 trang lịch sử, mỗi trang tối đa 100 bài, và chọn tối đa 18 ảnh chính chủ theo thời gian. Ứng dụng ưu tiên tải thẳng ảnh hợp lệ từ kho Locket. Khi không thể tải trực tiếp, ứng dụng dùng API ảnh kỷ niệm kiểm tra chủ sở hữu. Ảnh lỗi hoặc lịch sử chưa đầy đủ được báo trong màn hình kết quả.

Trình duyệt dựng video vuông 720 × 720, không âm thanh. Giữ trang mở đến khi hoàn tất. Có thể tải MP4 hoặc chuyển sang xem trước nếu kết nối hỗ trợ đăng video. Trình duyệt chỉ xuất được WebM sẽ cho phép tải về. Chỉ nút **Đăng video** mới bắt đầu gửi tệp. Ba tính năng này dùng lại dữ liệu và phiên hiện có, không tạo bảng hay lưu video trên Supabase.

### Khởi tạo và chuyển tab

Web gửi `X-QMST-Guest: defer` khi gọi `GET /api/bootstrap`. Nếu chưa có phiên hợp lệ, máy chủ trả `deferredGuest: true` mà không tạo bản ghi phiên, đặt cookie hay cấp mã CSRF. Web vẫn có thể đọc thông báo hệ thống. Khi người dùng đăng nhập, biểu mẫu gọi `/api/session` để nhận phiên và mã CSRF trước khi gửi thông tin. Đăng xuất không tự tạo phiên khách mới. Nếu nhiều yêu cầu dùng cùng một phiên đang bận, máy chủ giãn thời gian chờ giữa các lần kiểm tra, tối đa 1,2 giây mỗi lần trong tổng thời gian 30 giây.

`GET /api/bootstrap` trả thông tin phiên, hạng thành viên, chuỗi, khiên và cấu hình hệ thống. Với tài khoản đã đăng nhập, máy chủ lấy song song tối đa 18 bài Feed và 30 mục lịch sử để tính chuỗi. Giao diện dùng lại dữ liệu này khi mở trang.

Ứng dụng di động dùng `GET /api/bootstrap?history=mine` để nhận ngay trang ảnh cá nhân trong cùng yêu cầu. Máy chủ lấy mã người đăng từ phiên hiện tại. Nếu trang không có `ownerId` khớp với tài khoản, ứng dụng tải lịch sử cá nhân riêng khi cần. Mở thêm trang và làm mới thủ công vẫn dùng API. Story ghép và xuất trên thiết bị, không gửi kết quả lên máy chủ.

Camera tải từng thư viện khi người dùng mở công cụ tương ứng và có quyền sử dụng. Feed cộng đồng chỉ cần kiểm tra danh sách bạn bè hiện tại, không tải lại toàn bộ hồ sơ.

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
| **Video từ thư viện** | Chọn video trong mục Chụp thường, tự nén trên máy, chỉnh khung vuông và đoạn tối đa 30 giây, gửi thẳng tới Locket | Khả năng đọc và xuất MP4 tùy trình duyệt. Chưa xác nhận đăng thật |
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
- Chưa đăng/bình luận/reaction Rollcall hoặc khôi phục chuỗi trong app Locket gốc. Khiên trong bản này chỉ nối ngày bỏ lỡ trên website như mô tả ở phần Gold trên LocketQMST.
- Xuất JSON chỉ bao gồm các khoảnh khắc đã tải vào trang.
- Chưa có widget native iOS/Android, push notification hoặc đọc dữ liệu tài khoản khi offline.
- Chưa có thanh toán hoặc phát nhạc trực tiếp. Có link Spotify/YouTube, mood, giờ, thời tiết và tên địa điểm trong caption như mô tả ở phần Gold trên LocketQMST. Quyền website không cấp thuê bao Locket gốc.

## Ảnh và video từ thư viện

Nút chụp chỉ chụp ảnh. Trong chế độ **Chụp thường**, bấm **Chọn ảnh hoặc video** để mở thư viện. Photobooth chỉ nhận ảnh. Camera trước và Photobooth giữ cùng hướng giữa ảnh xem trước và ảnh đã chụp.

Video được chuẩn bị ngay trên máy. Trình duyệt cần đọc được tệp nguồn và hỗ trợ mã hóa MP4 H.264 nếu cần chuyển đổi. Ứng dụng chọn sẵn tối đa 30 giây đầu, cho phép chỉnh đoạn và khung vuông, xuất tối đa 1080 × 1080 với mục tiêu 30 hình/giây. MP4 tương thích đã gọn có thể được giữ nguyên để tránh giảm chất lượng. Nếu không giữ được âm thanh, người dùng có thể chủ động chọn xuất không tiếng. Bản nháp bị xóa khi đóng hộp thoại hoặc đăng xuất.

Khi bấm **Đăng video**, trình duyệt gửi kích thước, thời lượng, chú thích và 1–100 người nhận tới API LocketQMST. API kiểm tra phiên và bạn bè, mở hai phiên tải lên rồi trả địa chỉ ghi tạm thời. Trình duyệt gửi trực tiếp video đến kho `locket-video` và ảnh bìa JPEG đến `locket-img` của Locket trên Firebase Storage. Vercel và Supabase không nhận nội dung hai tệp này. Supabase chỉ giữ mã băm đối chiếu và hạn 15 phút cho lượt tải trong phiên đăng nhập. API xác minh thông tin tệp và người nhận rồi gọi `postMomentV2`. Dung lượng video do Locket quyết định. Nếu kết nối trực tiếp bị chặn, thao tác dừng và bản nháp được giữ lại. Không có đường tải dự phòng qua LocketQMST.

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
npm ci
npm test
node scripts/check-rls.mjs "$PGLITE_MODULE_PATH"
npm run build
```

Nếu thiếu các biến này, một số kiểm thử PostgreSQL sẽ bị bỏ qua. Các lệnh trên không cần khóa production. Build kiểm tra cú pháp, tài nguyên, các tệp ngoại tuyến và quét bí mật trong `public/`. Kiểm thử local không xác nhận quyền thực tế trên Supabase. Vẫn cần chạy `supabase/tests/security_assertions.sql` trên cơ sở dữ liệu đích.

Lệnh `npm run diagnose:auth` chỉ gửi JSON trống để kiểm tra kết nối. `reachable` xác nhận đường kiểm tra nhận được yêu cầu. Xem phần **Tìm các chức năng** và **Giới hạn hiện tại** cho phạm vi tích hợp, `supabase/SECURITY.md` cho cấu hình dữ liệu và `THIRD_PARTY_NOTICES.md` cho nguồn/giấy phép.

## Bảo trì tài nguyên tùy chọn

Ảnh tối ưu và thumbnail cần để chạy đã có trong `public/assets/`. Không cần tạo lại khi khởi động hoặc build. Nếu bảo trì catalog, các script `analyze-public-photobooth.mjs`, `optimize-frame-assets.mjs` và `create-frame-thumbnails.mjs` cần gói tùy chọn `@napi-rs/canvas` được cài cạnh mã nguồn. Riêng script phân tích cho phép đặt `LUMA_CANVAS_PACKAGE` để dùng đường dẫn module khác. Script tải lại ảnh gốc `download-public-photobooth.py` cần Python và Pillow. Ảnh gốc trong `source-assets/` không nằm trong gói bàn giao.
