package app.locketqmst.mobile

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

@Composable internal fun PhotoActivityButton(s: MobileState, m: Moment) {
    if (s.user?.id != m.author.id || m.author.id.isBlank()) return
    var show by remember(m.id) { mutableStateOf(false) }
    Row(Modifier.clip(CircleShape).background(SurfaceShade).clickable(role = Role.Button) { show = true }
        .heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(Icons.Rounded.Visibility, null, Modifier.size(20.dp), tint = Honey)
        Text("Lượt xem và cảm xúc", Modifier.weight(1f, fill = false), fontSize = 15.sp, fontWeight = FontWeight.Bold)
        Icon(Icons.Rounded.ChevronRight, null, Modifier.size(20.dp), tint = Muted)
    }
    if (show) PhotoActivitySheet(s, m) { show = false }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable internal fun PhotoActivitySheet(s: MobileState, m: Moment, close: () -> Unit) {
    val owner = s.user?.id?.takeIf { it.isNotBlank() && it == m.author.id } ?: return
    val tick = s.session
    // Never persist identities. Discard the whole report when the account,
    // permission, photo or expiry changes, including while the sheet is open.
    var expired by remember(s.profileAccess) { mutableStateOf(false) }
    LaunchedEffect(s.profileAccess) {
        s.profileAccess.until?.let {
            delay(Duration.between(Instant.now(), it).toMillis().coerceAtLeast(0))
            expired = true
        }
    }
    val permitted = !expired && s.maySeeViewers
    var retry by remember { mutableIntStateOf(0) }
    var reactionsTab by remember(m.id) { mutableStateOf(false) }
    var report by remember(tick, owner, m.id, permitted, retry) { mutableStateOf<PhotoActivity?>(null) }
    var issue by remember(tick, owner, m.id, permitted, retry) { mutableStateOf("") }
    LaunchedEffect(tick, owner, m.id, permitted, retry) {
        if (s.demo) return@LaunchedEffect
        try {
            val raw = s.request("moment-activity?momentId=" + encode(m.id))
            if (tick != s.session || s.user?.id != owner) return@LaunchedEffect
            report = readPhotoActivity(raw, m, owner, permitted && s.maySeeViewers)
            s.load("friends")
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if (tick != s.session || s.user?.id != owner) return@LaunchedEffect
            if ((e as? AppError)?.expired == true) s.handle(e)
            else issue = (e as? AppError)?.message ?: "Chưa tải được lượt xem và cảm xúc."
        }
    }
    ModalBottomSheet(onDismissRequest = close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = PageColor, contentColor = PageText) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp).navigationBarsPadding(),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Photo(s, m, Modifier.size(44.dp).clip(CircleShape))
                Column(Modifier.weight(1f)) { Head("Lượt xem và cảm xúc"); Hint(relative(m.date)) }
                Action(Icons.Rounded.Close, "Đóng danh sách", click = close)
            }
            val activity = report
            when {
                s.demo -> Hint("Ảnh thử không có lượt xem và cảm xúc thật.")
                issue.isNotBlank() -> {
                    Hint(issue, warning = true)
                    TextButton(onClick = { retry++ }) { Text("Thử lại") }
                }
                activity == null -> Box(Modifier.fillMaxWidth().padding(20.dp), contentAlignment = Alignment.Center) { Progress() }
                else -> {
                    val suffix = if (activity.warning.isBlank()) " · " + activity.reactions.size else ""
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        FilterChip(!reactionsTab, { reactionsTab = false }, { Text("Lượt xem · " + activity.count) }, Modifier.weight(1f))
                        FilterChip(reactionsTab, { reactionsTab = true }, { Text("Cảm xúc" + suffix) }, Modifier.weight(1f))
                    }
                    key(reactionsTab) {
                        LazyColumn(Modifier.fillMaxWidth().heightIn(min = 136.dp, max = 420.dp),
                            contentPadding = PaddingValues(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            if (!reactionsTab) {
                                when {
                                    activity.locked || !permitted -> item { Hint("Danh sách người xem dành cho tài khoản Gold còn hiệu lực.") }
                                    activity.count == 0 -> item { Hint("Chưa có ai xem ảnh này.") }
                                    else -> {
                                        items(activity.viewers) { row -> PersonRow(s.person(row.person.id, row.person), detail = relative(row.date)) }
                                        if (activity.viewers.size < activity.count) item { Hint("Locket chưa cung cấp đầy đủ tên người xem.") }
                                    }
                                }
                            } else {
                                if (activity.warning.isNotBlank()) item {
                                    Hint(activity.warning, warning = true)
                                    TextButton(onClick = { retry++ }) { Text("Thử lại") }
                                } else if (activity.reactions.isEmpty()) item { Hint("Chưa có ai thả cảm xúc.") }
                                items(activity.reactions) { row ->
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        PersonRow(s.person(row.person.id, row.person), Modifier.weight(1f), relative(row.date))
                                        Text(row.reaction, fontSize = 26.sp)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}
