package app.locketqmst.mobile

import android.content.Context
import android.view.Window
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat

internal enum class Appearance(val title:String, val icon:ImageVector) {
    SYSTEM("Theo máy",Icons.Rounded.BrightnessAuto),
    LIGHT("Sáng",Icons.Rounded.LightMode),
    DARK("Tối",Icons.Rounded.DarkMode);

    fun dark(systemDark:Boolean) = when(this) { SYSTEM -> systemDark; LIGHT -> false; DARK -> true }
    companion object {
        fun read(context:Context):Appearance {
            val name = context.getSharedPreferences("ui",Context.MODE_PRIVATE).getString("appearance",null)
            return entries.firstOrNull { it.name == name } ?: SYSTEM
        }
    }
}

private data class AppearanceSetting(val preference:Appearance,val select:(Appearance)->Unit)
private val LocalAppearance = staticCompositionLocalOf<AppearanceSetting> { error("Missing app appearance") }

// Solid yellow controls keep dark lettering. Gold text on a pale surface uses amber.
internal val Ink = Color(0xff0b0b0e)
internal val Sun = Color(0xffffd252)
private val darkColors = darkColorScheme(
    primary=Sun, onPrimary=Ink, secondary=Sun, onSecondary=Ink,
    background=Ink, surface=Ink, onBackground=Color.White, onSurface=Color.White,
    surfaceVariant=Color(0xff1c1c21), onSurfaceVariant=Color(0xffbcbcc7), error=Color(0xffff7295),
    surfaceContainer=Color(0xff1c1c21), surfaceContainerHigh=Color(0xff242429),
    primaryContainer=Color(0xff302a18),onPrimaryContainer=Sun,
    secondaryContainer=Color(0xff47474f),onSecondaryContainer=Color.White,
    tertiary=Color(0xffffae84), tertiaryContainer=Color(0xff27241e), outline=Color(0xff858591)
)
private val lightColors = lightColorScheme(
    primary=Color(0xff815200), onPrimary=Color.White, secondary=Color(0xff815200), onSecondary=Color.White,
    background=Color(0xfffffdf9), surface=Color(0xfffffdf9), onBackground=Color.Black, onSurface=Color.Black,
    surfaceVariant=Color(0xffefedf0), onSurfaceVariant=Color(0xff555460), error=Color(0xffb01241),
    surfaceContainer=Color(0xffefedf0), surfaceContainerHigh=Color.White,
    primaryContainer=Color(0xffffefbf),onPrimaryContainer=Color(0xff724600),
    secondaryContainer=Color.White,onSecondaryContainer=Color.Black,
    tertiary=Color(0xff923810), tertiaryContainer=Color(0xfffff3d5), outline=Color(0xff777581)
)
internal fun appColors(dark:Boolean) = if(dark) darkColors else lightColors
internal val PageColor:Color @Composable get()=MaterialTheme.colorScheme.background
internal val PageText:Color @Composable get()=MaterialTheme.colorScheme.onBackground
internal val SurfaceShade:Color @Composable get()=MaterialTheme.colorScheme.surfaceVariant
internal val Muted:Color @Composable get()=MaterialTheme.colorScheme.onSurfaceVariant
internal val Honey:Color @Composable get()=MaterialTheme.colorScheme.primary
internal val Pink:Color @Composable get()=MaterialTheme.colorScheme.error
internal val ProfileSurface:Color @Composable get()=if(LightPage) Color.White else Color(0xff161519)
internal val ProfileControl:Color @Composable get()=if(LightPage) Color(0xfff4f3f5) else Color(0xff232226)
internal val LightPage:Boolean @Composable get()=PageText==Color.Black

@Composable internal fun SystemBarContrast(window:Window?) {
    val light=LightPage
    SideEffect {
        if(window!=null) WindowCompat.getInsetsController(window,window.decorView).apply {
            isAppearanceLightStatusBars=light
            isAppearanceLightNavigationBars=light
        }
    }
}

@Composable internal fun AppAppearance(window:Window,content:@Composable ()->Unit) {
    val context=LocalContext.current
    var mode by remember { mutableStateOf(Appearance.read(context)) }
    val setting=remember(mode,context) {
        AppearanceSetting(mode) { next ->
            mode=next
            context.getSharedPreferences("ui",Context.MODE_PRIVATE).edit().putString("appearance",next.name).apply()
        }
    }
    val dark=mode.dark(isSystemInDarkTheme())
    CompositionLocalProvider(LocalAppearance provides setting) {
        MaterialTheme(colorScheme=appColors(dark)) {
            SystemBarContrast(window)
            Surface(Modifier.fillMaxSize(),color=PageColor,contentColor=PageText,content=content)
        }
    }
}

@Composable internal fun AppearanceMenu(compact:Boolean=false) {
    val setting=LocalAppearance.current
    var expanded by remember { mutableStateOf(false) }
    val mode=setting.preference
    Box {
        if (compact) {
            IconButton(onClick={expanded=true},modifier=Modifier.size(48.dp).background(SurfaceShade,CircleShape)) {
                Icon(mode.icon,"Giao diện, "+mode.title,Modifier.size(22.dp),tint=PageText)
            }
        } else {
            Surface(onClick={expanded=true},color=SurfaceShade,contentColor=PageText,shape=RoundedCornerShape(22.dp),modifier=Modifier.fillMaxWidth()) {
                Row(Modifier.padding(16.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                    Icon(mode.icon,null,tint=Honey)
                    Column(Modifier.weight(1f)) { Text("Giao diện",fontWeight=FontWeight.Bold); Hint(mode.title) }
                    Icon(Icons.Rounded.UnfoldMore,"Đổi giao diện",tint=Muted)
                }
            }
        }
        DropdownMenu(expanded=expanded,onDismissRequest={expanded=false},containerColor=MaterialTheme.colorScheme.surfaceContainerHigh,shape=RoundedCornerShape(18.dp)) {
            for(choice in Appearance.entries) {
                val active=choice==mode
                DropdownMenuItem(text={Text(choice.title,color=PageText,fontWeight=if(active) FontWeight.Bold else FontWeight.Normal)},
                    leadingIcon={Icon(choice.icon,null,tint=if(active) Honey else Muted)},
                    trailingIcon={if(active) Icon(Icons.Rounded.Check,null,tint=Honey)},
                    modifier=Modifier.widthIn(min=192.dp).heightIn(min=48.dp).semantics {selected=active; role=Role.RadioButton},
                    onClick={ expanded=false; setting.select(choice) })
            }
        }
    }
}
