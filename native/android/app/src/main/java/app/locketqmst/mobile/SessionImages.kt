package app.locketqmst.mobile

import androidx.compose.runtime.RememberObserver
import androidx.compose.runtime.staticCompositionLocalOf
import coil.ImageLoader

internal val LocalSessionImages = staticCompositionLocalOf<SessionImages> { error("Missing session images") }

// A late result from an old screen can only reach its own loader, never the next account's cache.
internal class SessionImages(create: () -> ImageLoader) : RememberObserver {
    private val cached = lazy(create)
    val loader by cached

    override fun onRemembered() = Unit
    override fun onForgotten() { if (cached.isInitialized()) loader.shutdown() }
    override fun onAbandoned() = onForgotten()
}
