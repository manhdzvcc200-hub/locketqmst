package app.locketqmst.mobile

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable internal fun visibleMoments(s: MobileState, items: List<Moment>): List<Moment> {
    val filter = s.browse.filter ?: return items
    val search = remember(items, s.user, s.friends) { TimelineSearch(items, s.user, s.friends) }
    var zone by remember { mutableStateOf(ZoneId.systemDefault()) }
    var today by remember { mutableStateOf(LocalDate.now(zone)) }
    if (filter.period != null) {
        // Follow local midnight even if a search remains open in the foreground.
        val scope = rememberCoroutineScope()
        LifecycleResumeEffect(Unit) {
            val job = scope.launch {
                while (true) {
                    zone = ZoneId.systemDefault()
                    today = LocalDate.now(zone)
                    val midnight = today.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
                    delay((midnight - System.currentTimeMillis()).coerceAtLeast(1000))
                }
            }
            onPauseOrDispose { job.cancel() }
        }
    }
    return remember(search, filter, today, zone) { search.matches(filter, today, zone) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable internal fun TimelineTools(s: MobileState, matches: Int, loaded: Int) {
    val browse = s.browse
    val filter = browse.filter
    val focus = LocalFocusManager.current
    var focusSearch by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val stacked = (maxWidth.value - 108) / LocalDensity.current.fontScale < 166
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (stacked) TimelineSegments(s, Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End),
                    verticalAlignment = Alignment.CenterVertically) {
                if (!stacked) TimelineSegments(s, Modifier.weight(1f))
                Action(if (filter == null) Icons.Rounded.Search else Icons.Rounded.Close,
                    if (filter == null) "Tìm khoảnh khắc" else "Đóng tìm kiếm",
                    tint = if (filter == null) PageText else Honey) {
                    focus.clearFocus()
                    focusSearch = filter == null
                    s.browse = browse.copy(filter = if (filter == null) MomentFilter() else null)
                }
                Action(if (browse.grid) Icons.Rounded.ViewAgenda else Icons.Rounded.GridView,
                    if (browse.grid) "Xem dạng danh sách" else "Xem dạng lưới",
                    tint = if (browse.grid) Honey else PageText) {
                    focus.clearFocus()
                    s.browse = browse.copy(grid = !browse.grid)
                }
                }
            }
        }
        if (filter != null) {
            val requester = remember { FocusRequester() }
            if (focusSearch) LaunchedEffect(Unit) {
                requester.requestFocus()
                focusSearch = false
            }
            Field(filter.query, { s.browse = browse.copy(filter = filter.copy(query = it)) },
                "Tên hoặc lời nhắn", Modifier.focusRequester(requester).semantics { contentDescription = "Tìm khoảnh khắc" },
                keyboard = KeyboardOptions(imeAction = ImeAction.Search, autoCorrectEnabled = false),
                actions = KeyboardActions(onSearch = { focus.clearFocus() }),
                leading = { Icon(Icons.Rounded.Search, null, tint = Muted) },
                trailing = {
                    if (filter.query.isNotEmpty()) IconButton(onClick = { s.browse = browse.copy(filter = filter.copy(query = "")) }) {
                        Icon(Icons.Rounded.Cancel, "Xóa từ khóa", tint = Muted)
                    }
                })
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (period in MomentPeriod.entries) {
                    val chosen = filter.period == period
                    FilterChip(chosen, {
                        focus.clearFocus()
                        s.browse = browse.copy(filter = filter.copy(period = if (chosen) null else period))
                    }, { Text(period.title) }, colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Sun, selectedLabelColor = Ink))
                }
                FilterChip(filter.videosOnly, {
                    focus.clearFocus()
                    s.browse = browse.copy(filter = filter.copy(videosOnly = !filter.videosOnly))
                }, { Text("Video") }, colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Sun, selectedLabelColor = Ink))
            }
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text("$matches / $loaded đã tải", Modifier.align(Alignment.CenterVertically).semantics { liveRegion = LiveRegionMode.Polite },
                    color = Muted, fontSize = 14.sp)
                if (filter.active) TextButton(onClick = {
                    focus.clearFocus()
                    s.browse = browse.copy(filter = MomentFilter())
                }) { Text("Xóa bộ lọc") }
            }
        }
    }
}

@Composable private fun TimelineSegments(s: MobileState, modifier: Modifier) {
    val focus = LocalFocusManager.current
    Row(modifier.background(SurfaceShade, RoundedCornerShape(15.dp)).padding(4.dp)) {
        listOf("Mới nhất", "Của mình").forEachIndexed { n, title ->
            val active = (n == 1) == s.mine
            val bg by animateColorAsState(if (active) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent, label = "Bảng ảnh")
            Box(Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(bg).clickable {
                focus.clearFocus()
                s.mine = n == 1
            }.semantics { selected = active; role = Role.Tab }.heightIn(min = 40.dp), contentAlignment = Alignment.Center) {
                Text(title, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium, fontSize = 14.sp,
                    color = if (active) PageText else Muted, textAlign = TextAlign.Center)
            }
        }
    }
}
