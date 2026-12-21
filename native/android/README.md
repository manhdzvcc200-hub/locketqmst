# LocketQMST Android

Android 8+ APK that opens the production website inside an origin-restricted WebView. Android System WebView or Chrome must be current for native downloads. Login cookies persist between launches. Camera, microphone and location access use Android runtime permissions and only the trusted website can request them. File upload opens the system document/photo picker.

Build using Java 17, Android SDK 35 and Gradle 8.11.1.

```sh
gradle --no-daemon -p native/android assembleRelease
```

Provide `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_ALIAS` to sign release builds. The key must be PKCS12 and its password must match the store password. Keep the same private key for all updates. Without these variables Gradle creates an unsigned APK. Never commit signing keys.

The shared `native/shared/native-bridge.js` is bundled as an Android asset. Its origin-restricted WebMessage channel accepts only main-frame messages. Native file transfer is bounded at 128 MiB. Android 10+ saves images/video to LocketQMST albums and other files to Downloads/LocketQMST. Android 8–9 uses the system Save dialog without storage permissions.

Output is `native/android/app/build/outputs/apk/release/app-release.apk` for signed builds. Native push notifications and home-screen widgets are not included.
