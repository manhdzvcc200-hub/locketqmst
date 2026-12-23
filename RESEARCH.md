# Nghiên cứu và kiểm chứng kết nối Locket — 07/12/2026

## Trạng thái đã xác minh

Ngày 10/12/2026, production Vercel đã đăng nhập tài khoản thật và tải danh sách 68 bạn bè. Request đăng ảnh nhận 403 tại bước khởi tạo Firebase Storage: trace có đọc bạn bè, `fetchUsers`, rồi POST tới `locket-img`; không có request truyền bytes hoặc `postMomentV2`. Vì vậy chưa xác nhận được đăng ảnh thật thành công, và lỗi này không đủ để kết luận Locket bắt buộc App Check.

Đã chuẩn hóa image/video upload theo [Firebase JS SDK](https://github.com/firebase/firebase-js-sdk/blob/master/packages/storage/src/implementation/requests.ts): POST bucket collection `/v0/b/<bucket>/o?name=...`, `X-Goog-Upload-Header-Content-Type/Length`, rồi POST bytes tới URL phiên upload được máy chủ cấp. Giữ Authorization `Firebase` bằng token của chính tài khoản, metadata người tạo, kiểm tra host và token download được cấp; không tự gửi lại bài đăng. Object URL của giao thức iOS cũng tồn tại, nên khác biệt endpoint cũ tự nó chưa chứng minh nguyên nhân 403. Bản sửa cần được kiểm chứng bằng lần đăng ảnh thật tiếp theo. Response lỗi đăng ảnh/video chỉ thêm công đoạn từ danh sách cho phép; không trả token, UID, URL media hoặc raw upstream body.

Người dùng đã tự đăng nhập email thành công trên bản Luma ở `http://localhost:4173`, xem được danh sách bạn bè và feed mới nhất của tài khoản thật. Kết quả này xác nhận kết nối cơ bản, không tự xác nhận history, lời mời, reaction, chat, Rollcall hoặc đăng ảnh/video vừa được tích hợp.

Các phần mở rộng đã có adapter, giao diện và test mock/HTTP local. Chưa thực hiện thao tác ghi thật tự động để kiểm thử. `liveVerified: false` trong status vẫn là tuyên bố thận trọng cho toàn bộ phạm vi tích hợp, không phải phủ nhận ba luồng cơ bản đã được người dùng xác nhận.

## Giao diện tham chiếu và địa chỉ bàn giao 0.3

Bản server cũ ở cổng 4173 từng trả 404 cho route history/chat và asset mới; lần sửa trước đã có kiểm tra HTTP asset 200 và API riêng tư 401 `AUTH_REQUIRED`. Bản 0.3 tiếp tục dùng 4173 làm địa chỉ chính, 4174 chuyển hướng 307 về 4173, và cần kiểm tra lại sau triển khai.

Ảnh tham chiếu người dùng yêu cầu là giao diện **LocketQMST trắng/vàng**. Hướng triển khai 0.3 dùng thẻ trắng bo góc, điểm nhấn vàng, năm tab mobile **Feed / Bạn bè / Camera / Thông báo / Hồ sơ** và menu phụ **Tin nhắn / Video / Rollcall / Cài đặt**. Chưa có visual QA đầy đủ; mô tả này không phải xác nhận giao diện khớp từng điểm ảnh hoặc hoạt động đúng trên mọi kích thước.

## Sửa đường xác thực

Ban đầu yêu cầu JSON trống `{}` tới Firebase v1 `accounts:signInWithPassword` và v3 `verifyPassword` đều trả 403 `PERMISSION_DENIED`, reason `ACCESS_DENIED`, service `identitytoolkit.googleapis.com`. Không có email, mật khẩu hoặc token tài khoản trong các phép thử này.

| So sánh yêu cầu trống | Kết quả quan sát |
|---|---|
| Public project key, User-Agent Luma, thiếu bundle context | 403 `ACCESS_DENIED` |
| Key sai dùng làm đối chứng | 400 `API_KEY_INVALID` |
| Public key và `CLIENT_TYPE_WEB`, không bundle context | 403 `ACCESS_DENIED` |
| Public key, thêm `X-Ios-Bundle-Identifier: com.locket.Locket`, vẫn User-Agent Luma | 400 `MISSING_EMAIL` |

Bundle identifier là định danh ứng dụng công khai trong hai SDK và source Dio. Bổ sung header này cho preflight/login/refresh giúp yêu cầu tới bước kiểm tra đầu vào. Không đủ bằng chứng suy ra chính sách nội bộ cụ thể của Firebase; không kết luận lỗi ban đầu là bắt buộc App Check hoặc sai mật khẩu.

Sau phép thử trống, người dùng tự đăng nhập tài khoản thật và xác nhận bạn bè/feed. Luma giữ User-Agent riêng, không đóng gói token App Check của bên khác. Nếu operator cung cấp App Check hợp lệ, adapter gửi đồng nhất ở auth và các request phiên liên quan.

## Đăng nhập số điện thoại và phạm vi xác thực

Luồng mới dựa trên module auth của SDK MIT `jumpogpo/locket-api`: số điện thoại + mật khẩu → callable Locket `signInWithPhonePassword` → Firebase `accounts:signInWithCustomToken` → lookup tài khoản. Sau đó dùng phiên backend của Luma như luồng email. Đã có kiểm thử mock cho giao thức và chuẩn hóa phiên, nhưng **chưa xác minh đăng nhập điện thoại bằng tài khoản thật**. Email/password giữ luồng đã xác nhận trước đó. Không triển khai Google hoặc OTP theo phạm vi người dùng chọn; không gọi luồng phone/password này là OTP.

## Dio và Elingo lấy dữ liệu từ đâu?

Giao diện là client thay thế; phiên đăng nhập cho phép gửi yêu cầu tới API/Firestore/Storage của Locket. Không cần có bản sao toàn bộ database mới hiển thị được dữ liệu tài khoản cũ.

Frontend Dio đã đọc gọi `validateEmailAddress`, sau đó gửi HTTPS email/password tới `auth.locket-dio.com/locket/loginV2`; điện thoại dùng `/locket/loginWithPhoneV2`. Backend trả `idToken`, `refreshToken`, `localId`. Không có bằng chứng luồng điện thoại là OTP. Bundle có thư viện Turnstile, nhưng thành phần CAPTCHA ở snapshot đã đọc trả null.

Repo `Client-Locket-Dio` có `apps/self-hosted/api`, trong đó `AuthService.js` dùng Firebase `verifyPassword`; `instanceGoogleBase.js` thêm bundle identifier. Env mẫu để trống Firebase key. README xác nhận production backend còn riêng tư, nên không khẳng định source self-host chính là mã backend production.

Elingo cũng có `/locket/login`, refresh, feed/upload/DM qua backend riêng; một số thao tác gọi thẳng Locket/Firestore. Tên route frontend không cho biết đầy đủ server triển khai thế nào. Luma không gửi mật khẩu hoặc phiên sang backend Dio/Elingo.

## Giao thức đã đưa vào Luma

| Luồng | Nguồn giao thức và cách triển khai | Mức kiểm chứng |
|---|---|---|
| Email/password | Firebase Identity Toolkit v1 | Tài khoản thật đã đăng nhập |
| Điện thoại + mật khẩu | `signInWithPhonePassword` → Firebase custom token → lookup, theo SDK MIT | Có kiểm thử mock; chưa đăng nhập thật |
| Refresh | Secure Token form `grant_type=refresh_token` | Test mock; chưa chứng minh refresh sau expiry thật |
| Hồ sơ/bạn bè | `fetchUserV2`, Firestore default database `users/{self}/friends`, `fetchUsers` | Danh sách bạn thật đã hiển thị; enrichment/lỗi có test |
| Chỉnh hồ sơ | `changeProfileInfo` với `first_name`, `last_name`, `birthdate`, đối chiếu `locketlam/modules/user.py` dòng 52–65; đọc lại hồ sơ để xác nhận | Adapter/mock đã có; chưa sửa thông tin tài khoản thật. Không đổi avatar/username |
| Thông báo/đã lưu | Chưa có giao thức inbox hoặc saved-posts đã xác minh | Inbox trả 501/capability false; UI giải thích chưa hỗ trợ, không dùng dữ liệu mẫu |
| Feed mới nhất | `getLatestMomentV2` | Feed thật đã hiển thị. `sync_token` là token đồng bộ, không dùng làm lịch sử giả |
| Lịch sử | Firestore named database `locket`, `history/{self}/entries`, `orderBy=date desc`, pageToken thật | Có test payload/cursor/chuẩn hóa; chưa đối chiếu lịch sử thật |
| Reaction/hoạt động | `reactToMoment`, `getMomentViews`, default Firestore `moments/{id}/reactions` | Có test; không che lỗi quyền sở hữu/Gold |
| Tìm bạn/lời mời | Invite public từ host Locket → `fetchUserForInviteToken`; collections incoming/outgoing | Có test và giới hạn redirect host; chưa thử live |
| Hành động bạn bè | `sendFriendRequest`, `acceptFriendRequest`, `removeFriend`, `blockFriend`, `unblockUser` | Có adapter/test; UI gửi/chấp nhận, chưa nghiệm thu các thay đổi thật |
| Chat | User-scoped conversation refs, membership, messages theo Firestore pageToken; `sendChatMessageV2` | Có mock/HTTP test; chỉ gửi 1:1; không realtime/group send |
| Rollcall | `getRollcallPosts`, protobuf Int64 year/week, `data.posts` | Có test; chưa đối chiếu response live |
| Ảnh | Resumable Storage `locket-img` → `postMomentV2` | Test mock và kiểm tra JPEG/người nhận; chưa đăng thật |
| Video | Thumbnail `locket-img`, MP4 `locket-video` → `postMomentV2` | Test chữ ký MP4/storage/recipient/no retry; chưa đăng thật |
| Studio/settings/PWA | Xử lý trình duyệt, local preference schema và cache asset allowlist | Có mã và test local; chưa nghiệm thu mọi thiết bị/browser |

History protocol được đối chiếu từ source Dio `LocketMoment/getMoment.js`, env Firebase base và `instanceFirestore.js`: dùng database **`locket`**, khác database **`(default)`** của bạn bè/chat. Luôn truy cập lịch sử được cấp cho **session.localId**; bộ lọc người đăng không thay user trong đường dẫn. Trang lọc có thể rỗng nhưng vẫn giữ cursor thật.

Khi đọc lỗi, adapter trả lỗi; không biến permission/network error thành danh sách rỗng. Profile enrichment tùy chọn có cảnh báo rõ. Chat xác minh membership trước khi đọc messages; server chỉ gửi tin tới UID trong danh sách bạn của phiên. Thao tác ghi không tự phát lại sau timeout/401, tránh đăng/gửi trùng.

Trang hồ sơ chỉ lấy danh tính từ phiên/API và bài có tác giả khớp tài khoản hiện tại trong lịch sử; ảnh bìa, nếu có, lấy từ bài thật đã tải. Không suy tổng số bài hoặc lượt thích từ một trang dữ liệu. Chỉnh hồ sơ chỉ nhận các trường được hỗ trợ, diễn ra sau khi người dùng bấm lưu, và chỉ xác nhận thành công sau bước đọc lại. Thông báo chưa hỗ trợ không được thay bằng hoạt động suy đoán từ bạn bè/chat hoặc số đếm mẫu.

## Xử lý local và riêng tư

Studio ảnh dùng nguồn gốc để render không phá hủy: crop/zoom/dịch khung, xoay/lật, điều chỉnh màu, preset, khung, chữ và emoji. Chọn video từ thư viện để xử lý trên thiết bị. Video được giới hạn ở 30 giây và nén thành MP4 H.264 khi cần. Trình duyệt tải trực tiếp cả MP4 lẫn JPEG xem trước lên Firebase Storage của Locket. API LocketQMST chỉ xử lý thông tin phiên, siêu dữ liệu và lệnh đăng bài. Nếu trình duyệt không giữ được âm thanh, cần chủ động chọn xuất không tiếng.

Token chỉ ở RAM backend và cookie phiên HttpOnly; mật khẩu không lưu file/localStorage. Service worker chỉ cache asset giao diện local trong allowlist, không cache `/api`, ảnh/video tài khoản hoặc auth. Xuất JSON khoảnh khắc chỉ gồm dữ liệu đã tải trên trang; không có cam kết xuất trọn tài khoản. Xuất cài đặt whitelist theme/accent/motion, không bao gồm token hoặc mật khẩu.

## Nguồn đã đọc

- `jumpogpo/locket-api` commit `52b2cac`: MIT; TypeScript auth, friends, moments/reactions và types. Không mặc định mọi giao thức còn tương thích live.
- `leanhminh2104/locketlam` commit `1cc48f8`: MIT; modules friends/chat/moments/user và upload. Luma không chạy code tải về, không dùng phần giả lập thiết bị/token của repo.
- `hanngoc1406/naive-locket` commit `baa41da`: Swift/Firebase sample mô tả trực tiếp luồng **FirebaseAuth → Firebase Storage → `postMomentV2`**. Ảnh dùng bucket `locket-img` và đường dẫn `users/{uid}/moments/thumbnails/...`; video dùng bucket `locket-video` và `users/{uid}/moments/videos/...`, sau đó gửi `thumbnail_url`, `video_url`, `caption` tới `postMomentV2`. Đây là nguồn phù hợp nhất để đối chiếu thứ tự upload, nhưng sample dùng Firebase SDK iOS và không chứng minh quyền truy cập của một web/server integration.
- `Aedotris/locket` (public Python sample): có Firebase login và một số endpoint đọc hồ sơ/feed, nhưng không có triển khai upload media hoặc `postMomentV2` trong các module đã đọc. Repo còn chứa App Check JWT hardcode có thời hạn cũ; không dùng token đó và không dùng repo này làm cách vượt 403.
- `laravel/locket` `API.md`: là API của một ứng dụng Laravel chia sẻ **link** (`/api/links`, `/api/statuses`) với personal access token; không phải Locket Camera, không có Firebase Storage, `postMomentV2`, ảnh hay video. Không tương thích với ứng dụng này.
- `doi2523/Client-Locket-Dio` commit `b477e7e`: source public self-host/web, history/rollcall và auth context. Root ghi MIT, package API ghi ISC; giữ thông báo nguồn, không bê nguyên backend hay các token hardcode.
- Dio public bundle `index-Dnf6I9-o.js`, Login chunk và docs; Elingo public bundle `main.79f620f2.js`: quan sát frontend, không phải bằng chứng mọi dịch vụ production đã tái tạo.
- Website, terms và privacy Locket được đọc trong giai đoạn nghiên cứu: không phải tài liệu cấp quyền developer API. Biết endpoint hoặc có mã MIT không tự cấp quyền mọi dữ liệu/quyền lợi.

Firebase key/project ID công khai xác định dự án. Chúng không cấp quyền đọc tài khoản người khác; quyền cuối cùng vẫn do phiên người dùng và server kiểm tra.

## Kết quả đối chiếu ba repo người dùng gửi — 11/12/2026

Đã clone đúng commit hiện tại của cả ba repo vào thư mục tạm và kiểm tra source, không gửi dữ liệu tài khoản hay media thật. `naive-locket` là repo duy nhất trong ba repo có đủ chuỗi upload ảnh/video và gọi `postMomentV2`; test `test/video.test.mjs` của Luma đã mô phỏng đúng hai bucket, đường dẫn object, token download do Storage cấp, payload video và không retry khi kết quả đăng chưa xác nhận. Vì vậy không thay adapter bằng mã Swift của repo: adapter hiện tại đã giữ cùng giao thức ở mức HTTP, đồng thời kiểm tra chữ ký MP4, host upload, token và người nhận.

`Aedotris/locket` chỉ phù hợp làm tham khảo endpoint đọc và cấu trúc đăng nhập cũ. App Check JWT hardcode trong repo đã hết hạn và việc chép User-Agent/bundle/App Check giả có thể khiến Locket tiếp tục từ chối, nên không được dùng để “mở khóa” upload. `laravel/locket/API.md` không liên quan đến Locket Camera và đã bị loại khỏi phương án.

Các test tương thích chạy offline/mock chứng minh đường mã và thứ tự request, không chứng minh quyền Storage của tài khoản production. Lần kiểm tra live trước đó bị Firebase Storage trả 403 ngay ở bước khởi tạo phiên; chưa có bằng chứng bytes hoặc `postMomentV2` đã được chấp nhận. Do đó trạng thái đúng vẫn là **chưa xác nhận đăng ảnh/video thật thành công**; chỉ có thể kết luận live sau khi Locket cấp quyền tích hợp hoặc một lần gửi do người dùng chủ động xác nhận xuất hiện trong ứng dụng Locket.

## Phần chưa có và cần kiểm chứng tiếp

Phone/password và chỉnh tên/họ/ngày sinh đã có mã/mock nhưng còn chờ xác minh live. Không triển khai Google/OTP theo phạm vi đã chọn. Chưa hỗ trợ hộp thông báo, bài đã lưu, sửa avatar/username, group send/realtime chat, voice/file/thu hồi/reaction tin nhắn, UI hủy/từ chối lời mời, Rollcall ghi/comment/reaction, streak đầy đủ, export toàn bộ media, widget native, push, nhạc/thời tiết/vị trí, thanh toán/coupon/gói thành viên riêng hoặc quyền lợi Gold. Widget iOS/Android cần phần native riêng, không được coi là đã có chỉ vì web/PWA cài được.

Ưu tiên kiểm tra chỉ đọc trên cùng bản 4173: lịch sử nhiều trang, lời mời, hội thoại, Rollcall. Sau đó người dùng chủ động thử từng thao tác ghi và kiểm tra đúng dữ liệu/người nhận trong app gốc. Không cần cung cấp mật khẩu hoặc token trong chat. Phạm vi chi tiết nằm trong `DIO_PARITY.md`.

### Upload-only audit, 11/12/2026

Nhánh `fix/locket-upload`: ảnh dùng bucket `locket-img`, path `users/{uid}/moments/thumbnails/<id>.jpg`. Khởi tạo và đọc metadata đã dùng `Authorization: Firebase <idToken>` trước lần thử thật; không có Bearer ở hai bước này. Truyền bytes nay cũng gửi Firebase và bộ header Storage. Bearer trong `call()` là riêng API `api.locketcamera.com`, không dùng thay Firebase cho Storage.

Hai checkout hiện tại chỉ có `.env.example`, không có `.env` ghi đè bucket/path. Biến `LOCKET_FIREBASE_API_KEY` và `LOCKET_APP_CHECK_TOKEN` được đọc ở server; không có App Check mặc định. Video dùng `locket-video`; thumbnail video dùng `locket-img`. Không có cấu hình `locket-app.appspot.com` trong ứng dụng.

Log live ngày 11/12/2026: refresh token trả idToken mới, hạn 3600 giây. Cả endpoint collection cũ và object iOS mới đều trả `403 {"error":{"code":403,"message":"Permission denied."}}`. Vì vậy endpoint/header/refresh chưa giải quyết quyền ghi, và response không đủ để khẳng định App Check.

Bổ sung `X-Client-Version: iOS/FirebaseSDK/10.23.1/FirebaseCore-iOS`, giá trị công khai từ Dio `src/services/locket/constants.js:16` và `src/utils/constants.js`. Nguồn này gắn header ở auth/post; việc bổ sung cho Storage cần được kiểm thử thật, không phải bằng chứng header bắt buộc. Giữ `X-Firebase-GMPID: 1:641029076083:ios:cc8eb46290d69b234fa606` được LAM và Dio auth corroborate. Không sao chép App Check JWT từ nguồn tham chiếu.

Không tìm được endpoint chính thức nhận bytes ảnh/cấp signed upload URL trong các nguồn SDK/LAM/Dio/Swift và bundle frontend đã lưu. `postMomentV2` nhận `thumbnail_url` trỏ tới ảnh đã tải lên; không thể gọi với bytes hoặc URL giả để thay Storage. `/locket/upload-session` trong bundle Elingo là proxy riêng, không có code upstream để xác định endpoint Locket phía sau.
