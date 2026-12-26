package app.locketqmst.mobile

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import org.junit.Assert.*
import org.junit.Test

class AppearanceTest {
    @Test fun followsSystemUnlessManuallyChosen() {
        for (night in listOf(true,false)) {
            assertEquals(night,Appearance.SYSTEM.dark(night))
            assertTrue(Appearance.DARK.dark(night))
            assertFalse(Appearance.LIGHT.dark(night))
        }
    }

    @Test fun textContrastsWithEachSurface() {
        fun check(ink:Color,paper:Color) {
            val a=ink.luminance(); val b=paper.luminance()
            val ratio=(maxOf(a,b)+0.05f)/(minOf(a,b)+0.05f)
            assertTrue("$ink on $paper is only $ratio",ratio>=4.5f)
        }
        for(dark in listOf(true,false)) {
            val palette=appColors(dark)
            assertEquals(if(dark) Color.White else Color.Black,palette.onBackground)
            for(background in listOf(palette.background,palette.surfaceVariant,palette.tertiaryContainer,palette.surfaceContainerHigh)) {
                check(palette.onBackground,background);check(palette.onSurfaceVariant,background)
                check(palette.primary,background);check(palette.error,background);check(palette.tertiary,background)
            }
            check(palette.onPrimaryContainer,palette.primaryContainer)
            check(palette.onSecondaryContainer,palette.secondaryContainer)
        }
        check(Ink,Sun)
    }
}
