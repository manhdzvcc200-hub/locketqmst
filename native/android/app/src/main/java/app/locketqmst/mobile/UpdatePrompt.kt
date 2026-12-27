package app.locketqmst.mobile

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.text.format.Formatter
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal class AppUpdates(private val scope: CoroutineScope) {
    var offer by mutableStateOf<AndroidRelease?>(null)
    var detail by mutableStateOf(""); private set
    private var checking = false
    private var manual = false

    fun checkForUpdates(userRequested: Boolean = false) {
        if (userRequested) manual = true
        if (checking) return
        checking = true
        detail = "Đang kiểm tra…"
        scope.launch {
            try {
                val latest = withContext(Dispatchers.IO) { latestAndroidRelease() }
                offer = latest.takeIf { it.newerThan(BuildConfig.VERSION_CODE) }
                detail = if (offer == null) "Bạn đang dùng phiên bản mới nhất." else "Đã có bản " + latest.version
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                detail = if (manual) "Chưa kiểm tra được. Hãy kiểm tra kết nối rồi thử lại." else ""
            } finally { checking = false; manual = false }
        }
    }
}

@Composable internal fun UpdatePrompt(updates: AppUpdates) {
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var selected by remember { mutableStateOf<AndroidRelease?>(null) }
    var waitingForPermission by rememberSaveable { mutableStateOf<AndroidRelease?>(null) }
    var progress by remember { mutableIntStateOf(0) }
    var error by remember { mutableStateOf("") }
    val permission = rememberLauncherForActivityResult(StartActivityForResult()) {
        val wanted = waitingForPermission
        waitingForPermission = null
        if (wanted != null) {
            updates.offer = wanted
            if (context.packageManager.canRequestPackageInstalls()) selected = wanted
            else error = "Bạn chưa cho phép cài từ nguồn này. Chọn Cập nhật để thử lại."
        }
    }
    LaunchedEffect(selected) {
        val release = selected ?: return@LaunchedEffect
        try {
            val file = withContext(Dispatchers.IO) {
                verifiedUpdate(context.applicationContext, release) { value ->
                    withContext(Dispatchers.Main.immediate) { progress = value }
                }
            }
            lifecycle.currentStateFlow.first { it.isAtLeast(Lifecycle.State.RESUMED) }
            if (context.packageManager.canRequestPackageInstalls()) {
                context.startActivity(installerRequest(context, file))
                updates.offer = null
            } else {
                waitingForPermission = release
                permission.launch(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName)))
            }
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) {
            waitingForPermission = null
            error = (e as? AppError)?.message ?: "Chưa thể cập nhật. Hãy kiểm tra kết nối và dung lượng trống rồi thử lại."
        } finally { if (selected == release) selected = null }
    }
    val release = selected ?: waitingForPermission ?: updates.offer ?: return
    val busy = selected != null || waitingForPermission != null
    val dismiss = {
        selected = null
        waitingForPermission = null
        updates.offer = null
        error = ""
    }
    AlertDialog(onDismissRequest = dismiss,
        title = { Head("Đã có LocketQMST " + release.version) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Bản cập nhật có dung lượng " + Formatter.formatFileSize(context, release.bytes) + ". Android sẽ hỏi bạn trước khi cài đặt.")
                if (!context.packageManager.canRequestPackageInstalls()) {
                    Text("Sau khi tải, hãy cho phép LocketQMST cài ứng dụng từ nguồn này rồi quay lại để tiếp tục.")
                }
                if (busy) {
                    LinearProgressIndicator(progress = { progress / 100f }, modifier = Modifier.fillMaxWidth(), color = Honey)
                    Text(if (progress == 100) "Đang kiểm tra tệp…" else "Đang chuẩn bị bản cập nhật · $progress%")
                }
                if (error.isNotEmpty()) Hint(error, warning = true)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = { progress = 0; error = ""; selected = release }) { Text("Cập nhật") }
        },
        dismissButton = { TextButton(onClick = dismiss) { Text("Để sau") } })
}
