# LocketQMST cho Android và iOS

Hai ứng dụng mở `https://locketqmst.vercel.app/#feed` bằng WebView của hệ điều hành. Đăng nhập và nội dung được giữ trong ứng dụng. Giao diện và tính năng web cập nhật cùng website. Ứng dụng cần Internet. Bản 1.0.0 dùng mã ứng dụng `app.locketqmst.mobile` trên cả hai nền tảng.

Trang tải công khai tại `https://locketqmst.vercel.app/download.html`.

## Cài trên Android

Android 8 trở lên.

1. Tải `LocketQMST-1.0.0.apk` từ trang tải.
2. Mở APK, cho phép trình duyệt hoặc ứng dụng Tệp cài ứng dụng khi điện thoại yêu cầu.
3. Chọn **Cài đặt**, mở LocketQMST và đăng nhập.
4. Cho phép camera, micro hoặc vị trí khi sử dụng tính năng tương ứng.

Để cập nhật và giữ dữ liệu đăng nhập, dùng APK có cùng mã ứng dụng và cùng khóa ký. Giữ khóa ký Android ngoài Git trong nơi lưu trữ bí mật đã chọn cho dự án.

## Cài trên iPhone hoặc iPad bằng KSign

iOS 15 trở lên. Tệp IPA được cung cấp ở dạng chưa ký để ký lại bằng KSign.

1. Tải `LocketQMST-1.0.0-unsigned.ipa` từ trang tải.
2. Chia sẻ IPA sang KSign hoặc nhập từ ứng dụng Tệp trong KSign.
3. Chọn chứng chỉ và hồ sơ cấp phép hợp lệ của bạn. Hồ sơ phải cho phép cài lên thiết bị và phù hợp với mã ứng dụng sau khi ký.
4. Ký IPA, rồi chọn cài ứng dụng trong KSign. Nếu iOS yêu cầu tin cậy nhà phát triển, làm theo hướng dẫn trong Cài đặt của thiết bị.

Việc cài và thời hạn sử dụng phụ thuộc chứng chỉ, hồ sơ và quy trình ký của bạn. Không cần đưa chứng chỉ vào mã nguồn hay gửi chứng chỉ cho người khác để tải bản IPA này.

## Build Android

Cần Java 17, Gradle 8.11.1, Android SDK Platform 35 và Build Tools tương thích. Dự án dùng Android Gradle Plugin 8.9.2.

```sh
gradle --no-daemon -p native/android assembleRelease
```

Để tạo APK release đã ký, cung cấp các biến môi trường sau qua kho bí mật hoặc môi trường build riêng.

- `ANDROID_KEYSTORE_PATH` là đường dẫn tuyệt đối tới tệp khóa PKCS12.
- `ANDROID_KEYSTORE_PASSWORD` là mật khẩu kho khóa và khóa ký.
- `ANDROID_KEY_ALIAS` là tên khóa ký.

Với cấu hình ký, đầu ra nằm ở `native/android/app/build/outputs/apk/release/app-release.apk`. Nếu chưa cấu hình ký, Gradle tạo `app-release-unsigned.apk`. Tệp phát hành cho Android phải là APK đã ký.

Không commit khóa, mật khẩu hoặc cấu hình chứa bí mật. Cùng một khóa ký cần được dùng cho các bản cập nhật tiếp theo.

## Build iOS IPA chưa ký

Cần macOS với Xcode đầy đủ và iOS SDK. Không cần chứng chỉ hoặc hồ sơ để tạo bản IPA chưa ký.

```sh
bash native/ios/build-ipa.sh "$PWD/work/mobile-build"
```

Script build dự án `native/ios/LocketQMST.xcodeproj`, scheme `LocketQMST`, cấu hình Release cho thiết bị iOS, tắt ký mã và đóng gói ứng dụng vào `Payload/`. Tệp kết quả là `LocketQMST-1.0.0-unsigned.ipa` trong thư mục đầu ra. IPA cho thiết bị dùng kiến trúc arm64, cần ký trước khi cài.

Để kiểm tra build trực tiếp bằng Xcode CLI, có thể chạy lệnh sau từ thư mục gốc dự án.

```sh
xcodebuild -project native/ios/LocketQMST.xcodeproj \
  -scheme LocketQMST -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath "$PWD/work/ios-derived" \
  CODE_SIGNING_ALLOWED=NO build
```

## Phạm vi phiên bản đầu

Ứng dụng hỗ trợ các thao tác web hiện có cùng quyền truy cập camera, micro, chọn tệp và lưu hoặc chia sẻ tệp theo cơ chế của hệ điều hành. Ứng dụng chưa có widget màn hình chính hoặc thông báo đẩy native. Cần kiểm tra thực tế trên Android và iPhone đã cài ứng dụng để xác nhận camera, đăng nhập, xuất ảnh và cách cấp quyền trên từng thiết bị.

Các bộ cài đã xác minh sẽ được đưa vào `public/downloads/` để tải từ website. Bản build CI và mã nguồn không chứa chứng chỉ KSign của người dùng.
