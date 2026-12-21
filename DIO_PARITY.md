# Đối chiếu tính năng Dio và Luma

Cập nhật ngày 07/12/2026 cho bản **0.3**, với hướng giao diện **LocketQMST trắng/vàng** theo ảnh người dùng cung cấp. Mobile có năm tab Feed/Bạn bè/Camera/Thông báo/Hồ sơ; Tin nhắn/Video/Rollcall/Cài đặt qua menu mở rộng. Chưa có xác nhận visual QA đầy đủ hoặc khớp từng điểm ảnh. Đối chiếu chức năng dựa trên bundle Dio và source công khai `doi2523/Client-Locket-Dio` tại `b477e7e`, cùng các SDK đã ghi nguồn. Backend Dio production chưa được công khai đầy đủ; source self-host không tự chứng minh mọi hành vi của bản production.

**Đã kiểm chứng bằng tài khoản thật trên Luma cổng 4173:** đăng nhập email, danh sách bạn bè và feed mới nhất. **Các nhóm mới:** đã có mã/giao diện và test local/mock, cần nghiệm thu từng luồng với Locket thật. Tài liệu này không tuyên bố đã đưa toàn bộ Dio sang Luma.

| Nhóm | Luma hiện tại | Việc còn lại |
|---|---|---|
| Đăng nhập email | Người dùng đã tự đăng nhập thành công; phiên trên backend | Kiểm tra refresh sau khi token hết hạn; không coi mock là xác minh tuổi thọ phiên |
| Điện thoại + mật khẩu | Có luồng `signInWithPhonePassword` → Firebase custom token → lookup, kiểm thử mock | Chưa xác minh đăng nhập thật; đây không phải OTP |
| Google/OTP | Không triển khai theo phạm vi đã chọn | Không hiển thị như lựa chọn đăng nhập đang hoạt động |
| Hồ sơ | Hiển thị dữ liệu thật; chỉnh tên/họ/ngày sinh bằng API và đọc lại để xác nhận; bài của chính tài khoản từ lịch sử | Adapter/mock đã kiểm tra, chưa sửa hồ sơ thật; chưa đổi avatar/username. Đã lưu chưa hỗ trợ và có giải thích rõ |
| Bạn bè, feed mới nhất | Có mã; bạn bè/feed thật đã hiển thị | Đối chiếu thêm các kiểu media và tình huống lỗi |
| Camera/photobooth | Camera, ảnh local, ảnh trước/sau, ảnh preview áp filter, photobooth bốn khung có thể chụp lại từng ô, đổi thứ tự, lưới 2×2 hoặc dải phim dọc; tải JPEG | Nghiệm thu camera/âm thanh/đổi camera và photobooth trên thiết bị thật |
| Studio ảnh | Crop/zoom/dịch khung, xoay/lật, sáng/tương phản/bão hòa, tám preset, năm hiệu ứng ánh sáng được vẽ vào ảnh xuất, năm khung có sẵn, khung màu/nhãn tự thiết kế từ admin, sáu caption skin, gợi ý caption và 12 sticker emoji | Nghiệm thu thao tác/chất lượng xuất trên desktop/mobile; chưa phải mọi preset/caption/overlay của Dio |
| Đăng ảnh | JPEG dưới 1 MiB, upload Storage, postMoment, chọn/kiểm tra người nhận | Xác nhận ảnh thật xuất hiện đúng người nhận; không tự đăng khi kiểm thử |
| Video | Giữ nút chụp để quay; clip chuyển vào Video studio, crop/trim tối đa 10 giây, thumbnail và chuẩn bị MP4 tối đa 2,5 MB trước khi gửi | Kiểm tra mã hóa/âm thanh trên thiết bị thật; upload Locket thật còn phụ thuộc quyền Firebase/Storage |
| Lịch sử | Named Firestore database `locket`, pageToken thật, lọc tác giả, tìm trong phần đã tải | Đối chiếu dữ liệu và tải nhiều trang thật; không hứa truy xuất được mọi lịch sử tài khoản |
| Reaction/lượt xem | Gửi reaction moment, đọc views/reactions, hiển thị lỗi quyền | Thử thật theo thao tác người dùng; quyền xem vẫn do Locket/thuê bao quyết định |
| Tìm bạn/lời mời | Tìm username qua invite public, lời mời đến/đi, gửi/chấp nhận | Thử live; chưa có hủy/từ chối trong UI. Remove/block/unblock có adapter nhưng chưa nghiệm thu UI |
| Chat | Hội thoại, phân trang tin, văn bản 1:1, trả lời moment, hiển thị reaction đã đọc | Thử live; chưa group send/realtime/voice/file/thu hồi/gửi reaction tin nhắn |
| Rollcall | Chọn năm/tuần, đọc bài và media | Kiểm tra schema thật; chưa tạo bài/comment/reaction Rollcall |
| Streak | Chưa có luồng đầy đủ | Lịch streak và cơ chế được máy chủ hỗ trợ; không suy ra khả năng khôi phục chỉ từ tên tool |
| Xuất dữ liệu | Xuất JSON khoảnh khắc đã tải; xuất/nhập cài đặt riêng | Chưa xuất toàn bộ lịch sử/media ZIP hoặc toàn bộ dữ liệu tài khoản |
| Theme/PWA | Sáng/tối/hệ thống, accent, chuyển động, manifest/SW, giao diện cài/kiểm tra update | Nghiệm thu cài PWA theo trình duyệt; offline chỉ có giao diện, không có dữ liệu tài khoản |
| Hộp thông báo | Có trang riêng; capability false và endpoint 501 rõ ràng | Chưa tìm được giao thức inbox thật; không tạo thông báo/số đếm mẫu |
| Push/widget | Chưa có | Push cần backend/cấu hình/quyền; widget iOS/Android cần app native, không phải tính năng web đã hoàn thành |
| Nhạc/thời tiết/vị trí | Chưa có | Tích hợp và quyền/khóa dịch vụ tương ứng |
| Thành viên/coupon/thanh toán | Chưa có | Là hệ thống riêng cần xây nếu sản phẩm Luma cần |
| Locket Gold | Không cấp quyền lợi | Thuê bao thật do Locket xác nhận; không dùng nhãn/UI để giả quyền |

## Tình trạng bàn giao

Địa chỉ chính là cổng 4173; cổng 4174 chỉ chuyển hướng về 4173. Bản mở rộng trước đã có kiểm tra HTTP sửa lỗi thiếu route/asset; bản 0.3 cần kiểm tra lại sau triển khai. Không dùng kết quả kiểm tra server trước đó để khẳng định giao diện tham chiếu trắng/vàng, năm tab mobile hoặc các trang mới đã được nghiệm thu trực quan.

## Đối chiếu filter và overlay Dio

Bundle web Dio đã lưu xác nhận các endpoint công khai có yêu cầu `x-api-key` cho danh mục filter, overlay và collections. Các response mẫu lưu trong `work/dio-filters.json` và `work/dio-overlays.json` là lỗi thiếu API key, không chứa catalog, tên hiệu ứng, asset hay pipeline xử lý. Vì vậy chưa thể tuyên bố đã chép hết Dio hoặc biết đầy đủ danh sách filter web. Một số lựa chọn màu/filter trong studio Flutter tự host chỉ cập nhật trạng thái chọn trong UI; chúng không chứng minh hiệu ứng thực sự được render. Luma hiện dùng bộ preset/hiệu ứng của riêng mình, đã áp lên preview ảnh và pixel JPEG xuất.

Source Android Dio có ghi overlay/caption nâng cao như chữ/emoji, gradient, sticker và metadata. Đây là bằng chứng cho phiên bản Android được ghi trong changelog, không tự xác nhận các endpoint web dùng cùng catalog hoặc hành vi. Các mục như thời tiết, địa điểm, Spotify và poll cần được xác minh/thiết kế riêng trước khi tuyên bố đã có.

## Điều kiện nghiệm thu

### Studio sáng tạo local — 08/12/2026

- PTB có 12 theme tự thiết kế (film, scrapbook, tim, nơ, bưu thiếp, ô cờ, sao, mây, lá…), hai bố cục lưới/dải, nhãn chân ảnh riêng. Hoạ tiết được clip khỏi bốn ô ảnh và được render vào ảnh xuất.
- Chụp camera bốn ảnh hoặc ghép đúng bốn ảnh từ thư viện; giữ ảnh nguồn để đổi khung, đổi bố cục, đổi thứ tự và chụp lại từng ô.
- Hẹn giờ bắt đầu 3/5/10 giây, khoảng nghỉ 2/3/5/10 giây, đếm ngược theo đồng hồ monotonic và huỷ trực tiếp trên viewfinder. Hẹn giờ áp dụng cả khi chụp lại một ô.
- Khung/caption có thể chọn trước khi có ảnh; sau khi chụp mở trực tiếp tab trang trí. Có 9 khung ảnh thêm lựa chọn không khung, 14 kiểu caption, 29 câu theo năm chủ đề và tìm kiếm. Chữ có thể kéo hoặc di chuyển bằng phím, đổi font/màu/cỡ/vị trí và bật viền chữ.
- Lưu local PNG 1024×1024; gửi Locket vẫn dùng JPEG theo giới hạn hiện có. Cả hai đi qua cùng canvas chứa khung/chữ.
- Kiểm tra: 139/139 test với Node bundled, gồm bộ đếm giờ và xử lý xuất ảnh. Smoke DOM editor với canvas native và xuất JPEG 1024×1024 thành công; render pixel thật 24 theme/bố cục, 14 caption và 10 lựa chọn khung có kết quả riêng. HTTP 4173 đang phục vụ đúng file mới.
- Chưa nghiệm thu trực tiếp camera thật hoặc layout trong trình duyệt/điện thoại ở lượt này vì công cụ browser của chat không khả dụng. Không suy ra đã hoàn tất toàn bộ tính năng Dio từ bộ sáng tạo local này.

Một nhóm chỉ được gọi là hoàn thành khi có thao tác người dùng rõ ràng, dữ liệu/hành động thật được đối chiếu và tình huống lỗi không bị biến thành kết quả thành công. Các capability của server mô tả đường mã hiện có, không phải giấy xác nhận live cho mọi chức năng.

Đọc dữ liệu được kiểm tra trước. Đăng ảnh/video, gửi tin, reaction hoặc đổi quan hệ bạn bè chỉ được thực hiện khi người dùng chủ động chọn thao tác. Khi mất phản hồi, hiển thị trạng thái chưa xác nhận và kiểm tra app gốc trước khi thử lại.

Luma dùng máy chủ Locket gốc cho dữ liệu xã hội, không lấy token phiên hoặc phụ thuộc backend riêng Dio. Khi tái sử dụng mã, giữ thông báo bản quyền/giấy phép áp dụng; giao thức được triển khai độc lập không đồng nghĩa sao chép toàn bộ dịch vụ.
