package app.locketqmst.mobile

import coil.ImageLoader
import java.lang.reflect.Proxy
import org.junit.Assert.*
import org.junit.Test

class SessionImagesTest {
    private var created = 0
    private val stopped = mutableListOf<Int>()
    private fun loader(): ImageLoader {
        val id = ++created
        return Proxy.newProxyInstance(ImageLoader::class.java.classLoader, arrayOf(ImageLoader::class.java)) { _, method, _ ->
            check(method.name == "shutdown")
            stopped.add(id)
            null
        } as ImageLoader
    }

    @Test fun sameSessionReusesImagesAndNextSessionHasItsOwnCache() {
        val first = SessionImages(::loader)
        first.onRemembered()
        val old = first.loader
        assertSame(old, first.loader)
        val next = SessionImages(::loader)
        val active = next.loader
        assertNotSame(old, active)
        first.onForgotten()
        assertEquals(listOf(1), stopped)
        assertSame(active, next.loader)
        next.onForgotten()
        assertEquals(listOf(1, 2), stopped)
    }

    @Test fun abandonedScreenReleasesImagesAndUnusedScreenCreatesNothing() {
        SessionImages(::loader).onForgotten()
        assertEquals(0, created)
        val abandoned = SessionImages(::loader)
        abandoned.loader
        abandoned.onAbandoned()
        assertEquals(listOf(1), stopped)
    }
}
