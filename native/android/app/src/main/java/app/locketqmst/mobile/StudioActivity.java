package app.locketqmst.mobile;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public final class StudioActivity extends Activity {
    private static final String ORIGIN = "https://locketqmst.vercel.app";
    private String home = ORIGIN + "/#camera";
    private static final long MAX_BYTES = 128L * 1024L * 1024L;
    private static final int MEDIA_PERMISSION = 100;
    private static final int GEO_PERMISSION = 101;
    private static final int PICK_FILE = 102;
    private static final int SAVE_FILE = 103;
    private final ExecutorService files = Executors.newSingleThreadExecutor();
    private FrameLayout root;
    private Button done;
    private TextView title, detail;
    private boolean light;
    private WebView web;
    private LinearLayout offline;
    private ProgressBar loading;
    private ValueCallback<Uri[]> picker;
    private PermissionRequest mediaRequest;
    private GeolocationPermissions.Callback locationCallback;
    private String locationOrigin;
    private String bridgeScript;
    private Transfer transfer;
    private Transfer awaitingSave;
    private volatile boolean destroyed;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String page = getIntent().getStringExtra("page");
        if ("recap".equals(page)) home = ORIGIN + "/?tool=recap#profile";
        else if ("booth".equals(page)) home = ORIGIN + "/?tool=booth#camera";
        else if (page != null && page.matches("camera|profile|chat|settings|streak|notifications|rollcall|friends")) home = ORIGIN + "/#" + page;
        root = new FrameLayout(this);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets safe = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);
        web = new WebView(this);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        LinearLayout stack = new LinearLayout(this);
        stack.setOrientation(LinearLayout.VERTICAL);
        done = new Button(this, null, android.R.attr.borderlessButtonStyle);
        done.setText("‹   Trở về ứng dụng");
        done.setAllCaps(false);
        done.setMinHeight(dp(48));
        done.setOnClickListener(v -> finish());
        stack.addView(done, new LinearLayout.LayoutParams(-2, -2));
        stack.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(stack, new FrameLayout.LayoutParams(-1, -1));
        loading = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        FrameLayout.LayoutParams progress = new FrameLayout.LayoutParams(-1, dp(3), Gravity.TOP);
        root.addView(loading, progress);
        createOffline(root);
        applyAppearance();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString() + " LocketQMST/" + BuildConfig.VERSION_NAME + " Android");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        configureBridge();
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (trusted(request.getUrl())) return false;
                if (request.isForMainFrame()) openExternal(request.getUrl());
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (!trusted(Uri.parse(url))) {
                    view.stopLoading();
                    openExternal(Uri.parse(url));
                    return;
                }
                loading.setVisibility(View.VISIBLE);
                files.execute(() -> abandonTransfer("Việc tải xuống đã dừng vì bạn đã chuyển trang."));
                denyPendingPermissions();
            }
            @Override public void onPageFinished(WebView view, String url) {
                loading.setVisibility(View.GONE);
                if (trusted(Uri.parse(url)) && bridgeScript != null) {
                    web.evaluateJavascript(bridgeScript, null);
                    syncAppearance();
                }
                CookieManager.getInstance().flush();
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) offline.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, android.webkit.WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 500) offline.setVisibility(View.VISIBLE);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int progress) {
                loading.setProgress(progress);
                loading.setVisibility(progress < 100 ? View.VISIBLE : View.GONE);
            }
            @Override public void onPermissionRequest(PermissionRequest request) { requestMedia(request); }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (mediaRequest == request) mediaRequest = null;
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                requestLocation(origin, callback);
            }
            @Override public void onGeolocationPermissionsHidePrompt() {
                if (locationCallback != null) locationCallback.invoke(locationOrigin, false, false);
                locationCallback = null;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!trusted(Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) return false;
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                String[] accept = params.getAcceptTypes();
                ArrayList<String> types = new ArrayList<>();
                for (String type : accept) if (type != null && type.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.*+-]+")) types.add(type);
                pick.setType(types.size() == 1 ? types.get(0) : "*/*");
                if (types.size() > 1) pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(pick, PICK_FILE); }
                catch (ActivityNotFoundException error) { picker.onReceiveValue(null); picker = null; }
                return true;
            }
        });
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            Uri uri = Uri.parse(url);
            if (!trusted(uri)) {
                if ("https".equalsIgnoreCase(uri.getScheme())) openExternal(uri);
                return;
            }
            String script = "(async()=>{try{const r=await fetch(" + JSONObject.quote(url) + ",{credentials:'same-origin'});if(!r.ok)throw Error();const b=await r.blob();const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='locketqmst-download';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}catch(e){alert('Không tải được tệp. Hãy thử lại.')}})()";
            web.evaluateJavascript(script, null);
        });
        if (state == null || web.restoreState(state) == null) web.loadUrl(home);
    }

    @Override public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        applyAppearance();
    }
    private void applyAppearance() {
        if (offline == null) return;
        boolean night = (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        light = !Appearance.Companion.read(this).dark(night);
        int pageColor = light ? 0xfffffdf9 : 0xff0b0b0e;
        root.setBackgroundColor(pageColor);
        web.setBackgroundColor(pageColor);
        offline.setBackgroundColor(pageColor);
        title.setTextColor(light ? Color.BLACK : Color.WHITE);
        detail.setTextColor(light ? Color.DKGRAY : Color.LTGRAY);
        done.setTextColor(light ? 0xff815200 : getColor(R.color.champagne_gold));
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightStatusBars(light);
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightNavigationBars(light);
        syncAppearance();
    }
    private void syncAppearance() {
        if (trustedPage()) web.evaluateJavascript("window.__qmstSetLight && window.__qmstSetLight(" + light + ")", null);
    }
    private int dp(int value) { return (int) (value * getResources().getDisplayMetrics().density); }
    private void createOffline(FrameLayout root) {
        offline = new LinearLayout(this);
        offline.setOrientation(LinearLayout.VERTICAL);
        offline.setGravity(Gravity.CENTER);
        offline.setPadding(dp(24), dp(24), dp(24), dp(24));
        title = new TextView(this);
        title.setText("Chưa kết nối được LocketQMST");
        title.setTextSize(22);
        title.setGravity(Gravity.CENTER);
        detail = new TextView(this);
        detail.setText("Kiểm tra kết nối Internet rồi thử lại nhé.");
        detail.setGravity(Gravity.CENTER);
        detail.setPadding(0, dp(16), 0, dp(24));
        Button retry = new Button(this);
        retry.setText("Thử lại");
        retry.setTextColor(getColor(R.color.on_champagne_gold));
        retry.setBackgroundTintList(android.content.res.ColorStateList.valueOf(getColor(R.color.champagne_gold)));
        retry.setMinHeight(dp(48));
        retry.setPadding(dp(24), 0, dp(24), 0);
        retry.setOnClickListener(view -> { offline.setVisibility(View.GONE); web.loadUrl(home); });
        offline.addView(title); offline.addView(detail); offline.addView(retry);
        offline.setVisibility(View.GONE);
        root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
    }
    private static boolean trusted(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
                && "locketqmst.vercel.app".equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
    }
    private boolean trustedPage() { return web != null && trusted(Uri.parse(web.getUrl() == null ? "" : web.getUrl())); }
    private void openExternal(Uri uri) {
        String scheme = uri.getScheme();
        if (scheme == null || !(scheme.equalsIgnoreCase("https") || scheme.equalsIgnoreCase("http")
                || scheme.equalsIgnoreCase("mailto") || scheme.equalsIgnoreCase("tel") || scheme.equalsIgnoreCase("geo"))) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException error) { Toast.makeText(this, "Chưa có ứng dụng để mở liên kết này.", Toast.LENGTH_SHORT).show(); }
    }

    private void configureBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            new AlertDialog.Builder(this).setTitle("Cập nhật Android System WebView")
                    .setMessage("Cập nhật Android System WebView hoặc Chrome để lưu ảnh và tệp trong ứng dụng.")
                    .setPositiveButton("Đã hiểu", null).show();
            return;
        }
        try (InputStream input = getAssets().open("native-bridge.js")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
            bridgeScript = new String(bytes.toByteArray(), StandardCharsets.UTF_8)
                    .replace("/*QMST_LIGHT*/false", Boolean.toString(light));
        } catch (Exception error) { throw new IllegalStateException("Missing native-bridge.js asset", error); }
        WebViewCompat.addWebMessageListener(web, "LocketNative", Collections.singleton(ORIGIN), (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
            if (!isMainFrame || !trusted(sourceOrigin) || !trustedPage() || destroyed) return;
            String text;
            try { text = message.getData(); } catch (RuntimeException error) { return; }
            if (text == null || text.length() > 300000) return;
            files.execute(() -> receive(text));
        });
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT))
            WebViewCompat.addDocumentStartJavaScript(web, bridgeScript, Collections.singleton(ORIGIN));
    }
    private void requestMedia(PermissionRequest request) {
        if (!trusted(request.getOrigin()) || !trustedPage() || mediaRequest != null || locationCallback != null) { request.deny(); return; }
        String[] resources = request.getResources();
        if (resources.length != 1 || !PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])) {
            request.deny();
            return;
        }
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            request.grant(resources);
            return;
        }
        mediaRequest = request;
        requestPermissions(new String[]{Manifest.permission.CAMERA}, MEDIA_PERMISSION);
    }
    private void requestLocation(String origin, GeolocationPermissions.Callback callback) {
        if (!trusted(Uri.parse(origin)) || !trustedPage() || mediaRequest != null || locationCallback != null) {
            callback.invoke(origin, false, false); return;
        }
        if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
            callback.invoke(origin, true, false); return;
        }
        locationOrigin = origin; locationCallback = callback;
        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, GEO_PERMISSION);
    }
    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(requestCode, permissions, grants);
        if (requestCode == MEDIA_PERMISSION && mediaRequest != null) {
            PermissionRequest request = mediaRequest; mediaRequest = null;
            if (trustedPage() && trusted(request.getOrigin())
                    && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            } else request.deny();
        }
        if (requestCode == GEO_PERMISSION && locationCallback != null) {
            locationCallback.invoke(locationOrigin, trustedPage() && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED, false);
            locationCallback = null;
        }
    }
    private void denyPendingPermissions() {
        if (mediaRequest != null) { mediaRequest.deny(); mediaRequest = null; }
        if (locationCallback != null) { locationCallback.invoke(locationOrigin, false, false); locationCallback = null; }
    }

    private static final class Transfer {
        final String id, name, mime;
        final long expected;
        final File file;
        OutputStream output;
        long written;
        Transfer(String id, String name, String mime, long expected, File file) throws Exception {
            this.id = id; this.name = name; this.mime = mime; this.expected = expected; this.file = file;
            output = new FileOutputStream(file);
        }
        void close() { if (output != null) { try { output.close(); } catch (Exception ignored) {} output = null; } }
        void delete() { close(); file.delete(); }
    }
    private void receive(String text) {
        String id = "";
        try {
            JSONObject message = new JSONObject(text);
            id = message.getString("id");
            if (!id.matches("[A-Za-z0-9_-]{1,100}")) throw new IllegalArgumentException();
            String type = message.getString("type");
            if (type.equals("begin")) {
                if (transfer != null || awaitingSave != null) throw new IllegalStateException("Đang có một tệp được tải xuống");
                long size = message.getLong("size");
                if (size < 0 || size > MAX_BYTES) throw new IllegalArgumentException();
                String name = message.optString("name", "locketqmst-download").replaceAll("[\\\\/\\p{Cntrl}:*?\"<>|]", "_").trim();
                if (name.isEmpty() || name.equals(".") || name.equals("..")) name = "locketqmst-download";
                if (name.length() > 120) name = name.substring(0, 120);
                String mime = message.optString("mime", "application/octet-stream");
                if (!mime.matches("[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+")) mime = "application/octet-stream";
                transfer = new Transfer(id, name, mime, size, File.createTempFile("locket-download-", ".tmp", getCacheDir()));
            } else if (type.equals("chunk")) {
                requireTransfer(id);
                String encoded = message.getString("data");
                if (encoded.length() > 262144 || !encoded.matches("[A-Za-z0-9+/]*={0,2}")) throw new IllegalArgumentException();
                byte[] bytes = android.util.Base64.decode(encoded, android.util.Base64.NO_WRAP);
                if (bytes.length > 196608 || transfer.written + bytes.length > transfer.expected) throw new IllegalArgumentException();
                transfer.output.write(bytes); transfer.written += bytes.length;
            } else if (type.equals("end")) {
                requireTransfer(id);
                if (transfer.written != transfer.expected) throw new IllegalArgumentException();
                Transfer finished = transfer; transfer = null; finished.close();
                if (Build.VERSION.SDK_INT >= 29) saveMedia(finished);
                else {
                    awaitingSave = finished;
                    runOnUiThread(() -> {
                        Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                                .setType(finished.mime).putExtra(Intent.EXTRA_TITLE, finished.name);
                        try { startActivityForResult(save, SAVE_FILE); }
                        catch (ActivityNotFoundException error) { files.execute(() -> { awaitingSave = null; finished.delete(); result(finished.id, "Không mở được nơi lưu tệp."); }); }
                    });
                }
            } else if (type.equals("cancel")) {
                if (transfer != null && transfer.id.equals(id)) { transfer.delete(); transfer = null; }
                if (awaitingSave != null && awaitingSave.id.equals(id)) { awaitingSave.delete(); awaitingSave = null; }
                result(id, "Đã hủy tải xuống.");
            }
        } catch (Exception error) {
            if (transfer != null && transfer.id.equals(id)) { transfer.delete(); transfer = null; }
            if (!id.isEmpty()) result(id, "Không lưu được tệp. Hãy thử lại.");
        }
    }
    private void requireTransfer(String id) {
        if (transfer == null || !transfer.id.equals(id)) throw new IllegalArgumentException();
    }
    private void saveMedia(Transfer finished) {
        Uri destination = null;
        try {
            boolean image = finished.mime.matches("image/(jpeg|png|webp|gif|heic|heif|avif)");
            boolean video = finished.mime.startsWith("video/");
            Uri collection = image ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, finished.name);
            values.put(MediaStore.MediaColumns.MIME_TYPE, finished.mime);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, (image ? Environment.DIRECTORY_PICTURES : video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_DOWNLOADS) + "/LocketQMST");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            destination = getContentResolver().insert(collection, values);
            if (destination == null) throw new IllegalStateException();
            copyTo(finished, destination);
            values.clear(); values.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContentResolver().update(destination, values, null, null);
            result(finished.id, null);
        } catch (Exception error) {
            if (destination != null) getContentResolver().delete(destination, null, null);
            result(finished.id, "Không lưu được tệp. Hãy kiểm tra dung lượng máy.");
        } finally { finished.delete(); }
    }
    private void copyTo(Transfer finished, Uri destination) throws Exception {
        try (InputStream input = new FileInputStream(finished.file); OutputStream output = getContentResolver().openOutputStream(destination, "w")) {
            if (output == null) throw new IllegalStateException();
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
        }
    }
    private void abandonTransfer(String error) {
        if (transfer != null) { String id = transfer.id; transfer.delete(); transfer = null; result(id, error); }
    }
    private void result(String id, String error) {
        runOnUiThread(() -> {
            if (destroyed || !trustedPage()) return;
            web.evaluateJavascript("window.__locketNativeResult&&window.__locketNativeResult(" + JSONObject.quote(id) + "," + (error == null ? "null" : JSONObject.quote(error)) + ")", null);
            if (error == null) Toast.makeText(this, "Đã lưu tệp vào máy.", Toast.LENGTH_SHORT).show();
        });
    }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_FILE && picker != null) {
            ArrayList<Uri> selected = new ArrayList<>();
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) for (int i = 0; i < data.getClipData().getItemCount(); i++) selected.add(data.getClipData().getItemAt(i).getUri());
                else if (data.getData() != null) selected.add(data.getData());
            }
            picker.onReceiveValue(selected.isEmpty() ? null : selected.toArray(new Uri[0])); picker = null;
        }
        if (requestCode == SAVE_FILE) {
            Uri destination = resultCode == RESULT_OK && data != null ? data.getData() : null;
            files.execute(() -> {
                Transfer finished = awaitingSave; awaitingSave = null;
                if (finished == null) return;
                try {
                    if (destination == null) { result(finished.id, "Đã hủy lưu tệp."); return; }
                    copyTo(finished, destination); result(finished.id, null);
                } catch (Exception error) { result(finished.id, "Không lưu được tệp. Hãy thử lại."); }
                finally { finished.delete(); }
            });
        }
    }
    @Override public void onBackPressed() {
        // The website uses replaceState for tabs, so WebView history alone misses Camera → Feed.
        web.evaluateJavascript("(()=>{const d=[...document.querySelectorAll('dialog[open]')].pop();if(d){d.close();return true}return false})()", result -> {
            if ("true".equals(result)) return;
            Uri current = Uri.parse(web.getUrl() == null ? home : web.getUrl());
            String fragment = current.getFragment();
            if (home.equals(current.toString())) finish();
            else if (trusted(current) && fragment != null && !fragment.isEmpty() && !fragment.equals("feed"))
                web.evaluateJavascript("location.hash='feed'", null);
            else if (web.canGoBack()) web.goBack();
            else finish();
        });
    }
    @Override protected void onSaveInstanceState(Bundle state) { web.saveState(state); super.onSaveInstanceState(state); }
    @Override protected void onPause() { CookieManager.getInstance().flush(); web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onDestroy() {
        destroyed = true;
        denyPendingPermissions();
        if (picker != null) { picker.onReceiveValue(null); picker = null; }
        files.execute(() -> { abandonTransfer("Đã đóng ứng dụng."); if (awaitingSave != null) { awaitingSave.delete(); awaitingSave = null; } });
        files.shutdown();
        if (web.getParent() instanceof ViewGroup) ((ViewGroup)web.getParent()).removeView(web); web.destroy();
        super.onDestroy();
    }
}
