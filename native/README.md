# LocketQMST 2.4.0 cho Android và iOS

Android dùng Kotlin, Jetpack Compose và CameraX. iPhone dùng SwiftUI, AVFoundation và bộ chọn ảnh của iOS. Hai ứng dụng có cùng mã `app.locketqmst.mobile`, phiên bản 2.4.0, số bản dựng 7. Android yêu cầu Android 8.0 trở lên. iOS yêu cầu iOS 15 trở lên.

## Khi mở ứng dụng

Sau khi đăng nhập, ứng dụng giữ phiên trên thiết bị bằng Android Keystore hoặc iOS Keychain. Ứng dụng không lưu mật khẩu. Phiên được gia hạn khi dùng và có thể hết hạn sau 30 ngày không hoạt động hoặc bị máy chủ thu hồi. Khi mất kết nối, chọn **Thử lại**. Đăng xuất sẽ xóa phiên trên máy kể cả khi không có mạng.

Khi đã mở camera thành công và vẫn cấp quyền, lần khởi động sau sẽ vào thẳng Camera sau khi xác nhận tài khoản. Ứng dụng dừng xem trước khi rời màn hình hoặc chuyển sang nền. Bạn phải bấm nút chụp mới tạo ảnh. Khi ghép 4 ảnh trên Android, chọn hẹn giờ 3 hoặc 5 giây rồi nhấn chụp một lần. Ứng dụng xử lý từng tấm trong bộ nhớ và bắt đầu đếm tiếp sau khi thêm ảnh vào ô.

Từ bản 2.3.0, ứng dụng kiểm tra tệp nhỏ /downloads/latest.json khi mở và chỉ tải bộ cài nếu bạn chọn **Cập nhật**. Bạn cũng có thể vào **Cài đặt → Kiểm tra cập nhật**. Android kiểm tra chữ ký rồi chuyển sang trình cài hệ thống. Trên iOS, chọn KSign hoặc lưu IPA vào Tệp rồi ký và cài bằng cùng danh tính ứng dụng như bản đang dùng.

## Tìm và xem khoảnh khắc

Trên **Trang chủ**, chọn kính lúp để tìm theo tên hoặc lời nhắn. Ví dụ, nhập “da lat” để tìm “Đà Lạt”. Chọn **Hôm nay** hoặc **7 ngày** theo lịch trên thiết bị, kết hợp với **Video** nếu cần. Chạm biểu tượng lưới để xem ba ảnh mỗi hàng và mở một ảnh để vuốt qua các kết quả. Dùng **Xóa bộ lọc** để xem lại tất cả.

Tìm kiếm chỉ dùng những khoảnh khắc đã tải. Khi tìm hoặc xem lưới, chọn **Xem thêm ảnh** nếu muốn lấy thêm. Không lưu lịch sử tìm kiếm hay gửi từ khóa lên máy chủ.

## Dùng thử

Mở ứng dụng và chọn **Thử với ảnh mẫu**. Dữ liệu mẫu được giữ trong bộ nhớ. Bạn có thể chụp ảnh, nhập từ thư viện hoặc chạm biểu tượng ảnh mẫu ở góc trên bên phải màn hình camera. Chọn người nhận rồi bấm **Thêm vào bản thử**. Thoát bản thử sẽ xóa ảnh và tin nhắn thử khỏi bộ nhớ ứng dụng. Tệp đã lưu hoặc chia sẻ ra ngoài ứng dụng vẫn do bạn quản lý.

- **Trang chủ** tải thêm ảnh khi bạn cuộn gần cuối. Vuốt ngang trên ảnh hoặc khi mở toàn màn hình để xem ảnh kế tiếp. Thu nhỏ về mức ban đầu để chuyển ảnh sau khi phóng to. **Của mình** và **Cá nhân** lấy ảnh theo đúng tài khoản với phân trang riêng. Chạm hai lần để thả tim hoặc mở ảnh để phóng to và chia sẻ.
- **Chuông thông báo** mở thông báo hệ thống, lời mời kết bạn, lối vào hộp thư và hoạt động của từng ảnh. Kéo làm mới Trang chủ để tải lại thông báo. Thông báo nhanh nằm trong vùng an toàn của màn hình. Đây là thông báo trong ứng dụng. Phiên bản này chưa gửi thông báo đẩy khi ứng dụng đóng.
- **Camera** có đổi ống kính, đèn flash trên thiết bị hỗ trợ, ghép bốn ảnh, cắt, xoay, lật, bộ lọc, chú thích và chọn người nhận. Hẹn giờ phụ thuộc quyền của tài khoản và máy chủ.
- **Camera → Khung PTB** cho phép chọn khung trước khi chụp, chụp hoặc chọn từng ảnh từ thư viện và chụp lại ô cuối. Khung có từ 2 đến 6 ô. Chạm đồng hồ để chọn 3 hoặc 5 giây, sau đó nhấn nút chụp để tự chụp lần lượt các ô. Nhấn lại trong lúc đếm để dừng. Chạm tim trên khung ảnh hoặc khung PTB để lưu hoặc bỏ lưu. Bộ lọc Yêu thích lưu riêng trên máy theo tài khoản và loại khung. Chế độ thử có 5 khung PTB và 3 khung ảnh mẫu.
- **Sửa ảnh → Caption hoặc Khung ảnh** mở kho ngay tại ảnh đang sửa. Tài khoản Free có 128 mẫu caption. Gold có cả 401 mẫu, kho khung và nội dung quản trị được bật theo quyền tài khoản. Chạy `node native/sync-captions.mjs` từ bản sao đầy đủ của kho mã khi cập nhật danh mục caption.
- **Bạn bè** và **Hộp thư** cho phép xem ảnh của bạn bè, tìm kiếm, trả lời ảnh và nhắn tin. Hội thoại nhóm hỗ trợ đọc.
- **Cá nhân → Story QMST** ghép từ 1 đến 4 ảnh tĩnh cá nhân theo thứ tự chọn. Ảnh dọc 1080 × 1920 được tạo trên máy. Người dùng chọn nơi lưu hoặc chia sẻ trong bảng chia sẻ của hệ điều hành.
- **Của mình → Lượt xem và cảm xúc** hiển thị hoạt động từng ảnh do chính bạn đăng. Tài khoản Gold còn hiệu lực có thể xem người đã xem khi máy chủ trả về danh sách. Tên người thả cảm xúc được đối chiếu với danh sách bạn bè. Nếu thiếu dữ liệu, ứng dụng không tự tạo lượt xem.
- **Camera → Quay hoặc chọn video** mở trình quay hay thư viện của hệ điều hành. Chọn video MP4 dài tối đa 30 giây, kiểm tra bản xem trước và xác nhận người nhận trước khi gửi. Cần kết nối mạng để đăng video.
- **Cá nhân → Recap** cho phép dùng 1 đến 4 ảnh cá nhân để tạo một video dọc không tiếng trên máy. Mỗi ảnh hiển thị 2 giây. Cần Gold hoặc chế độ thử. Có thể chọn nơi lưu hoặc chia sẻ qua hệ điều hành.
- Camera, kho khung, Recap, album, cài đặt và chuỗi dùng giao diện của app. Công cụ quay PTB Live trên web chưa có bản tương đương trong app. Tài khoản và dữ liệu thật cần máy chủ LocketQMST và Internet.

## Cài đặt và cập nhật

**Android** · Mở APK đã ký. Khi máy yêu cầu, cho phép ứng dụng quản lý tệp cài bộ cài này. Để cập nhật từ 1.0, giữ nguyên ứng dụng cũ và chọn **Cập nhật**. Bản mới phải cùng mã ứng dụng và cùng khóa ký. AAB là gói dùng để phân phối trên cửa hàng.

**iPhone và iPad** · IPA được tạo cho thiết bị arm64 và chưa ký. Ký bằng chứng chỉ và hồ sơ cấp phép iOS hợp lệ của bạn trước khi cài. Có thể nhập tệp bằng KSign nếu đã có cấu hình ký phù hợp. Thời hạn sử dụng phụ thuộc chứng chỉ và hồ sơ. Để cập nhật, cần duy trì danh tính ứng dụng phù hợp sau khi ký. Không đưa chứng chỉ hoặc mật khẩu vào Git.

## Tạo bộ cài Android

Dùng JDK tương thích Java 17, Gradle 8.14.3, Android Gradle Plugin 8.10.1 và Android SDK Platform 36. Dự án đặt minSdk 26 và targetSdk 36. Các lệnh dưới đây chạy từ gốc kho mã.

~~~sh
gradle --no-daemon -p native/android testReleaseUnitTest
gradle --no-daemon -p native/android assembleRelease bundleRelease
~~~

Cấu hình ký qua môi trường riêng. ANDROID_KEYSTORE_PATH trỏ tới khóa PKCS12. ANDROID_KEYSTORE_PASSWORD được cấp từ nơi lưu bí mật. ANDROID_KEY_ALIAS là tên khóa. Kiểm tra chữ ký và mã phiên bản trước khi phân phối.

~~~sh
apksigner verify --verbose --print-certs native/android/app/build/outputs/apk/release/app-release.apk
aapt dump badging native/android/app/build/outputs/apk/release/app-release.apk
jarsigner -verify native/android/app/build/outputs/bundle/release/app-release.aab
~~~

## Tạo và kiểm tra IPA

Dùng macOS có Xcode và iOS SDK đầy đủ. Trình đóng gói chạy xcodebuild cho thiết bị thật, tạo cấu trúc Payload, kiểm tra tệp trong IPA và ghi SHA-256. Khi chạy trên GitHub Actions, script còn thực hiện kiểm thử và chụp các màn hình mẫu bằng iPhone Simulator.

~~~sh
bash native/ios/build-ipa.sh "$PWD/work/mobile-build"
swiftc native/ios/LocketQMST/MobileAPI.swift native/ios/Tests/TimelineTests.swift -o "$TMPDIR/qmst-timeline"
"$TMPDIR/qmst-timeline"
node --test test/native-*.test.mjs
~~~

Kết quả IPA có tên LocketQMST-2.4.0-unsigned.ipa. Tệp native/ios/check-simulator.sh có thể chạy thủ công với thư mục ảnh đầu ra và thư mục DerivedData. Khi kiểm tra trên thiết bị thật, dùng tài khoản được phép thử. Xác nhận camera, quyền truy cập, đăng nhập và gửi cho người nhận thử trước khi phát hành. Không thử gửi lại khi chưa rõ máy chủ đã nhận ảnh trước đó hay chưa.

## Tích hợp và bảo trì

Ứng dụng kết nối nguồn HTTPS của dự án tại https://locketqmst.vercel.app. Tài khoản, dữ liệu và các công cụ từ xa phụ thuộc dịch vụ hiện có. Ứng dụng không chứa khóa quản trị Supabase. Những thay đổi Kotlin, Swift, tài nguyên hoặc cách đóng gói cần bản cài mới.

Workflow mobile.yml chạy thủ công. Bước iOS tạo IPA chưa ký và chạy kiểm thử bằng trình mô phỏng. Android cần Gradle 8.14.3, SDK 36 và khóa ký tương thích. Hãy dùng lệnh build Android cục bộ ở trên vì bước Android của workflow cũ chưa được cấu hình cho phiên bản này. Build trên nhánh mobile không tự phát hành lên cửa hàng hay trang tải.
