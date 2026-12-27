package app.locketqmst.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class CapturedPhotoTest {
    @Test fun singlePhotoUsesTheLongEdgeInEitherOrientation() {
        assertEquals(1, captureSample(2560, 1440, null))
        assertEquals(2, captureSample(1440, 2561, null))
        assertEquals(2, captureSample(2561, 1440, null))
    }

    @Test fun largeSinglePhotoIsReducedEnoughForEditing() {
        assertEquals(8, captureSample(12000, 9000, null))
    }

    @Test fun boothKeepsEnoughPixelsForTheSelectedSquareAfterRotation() {
        for ((width, height) in listOf(4032 to 3024, 3024 to 4032)) {
            assertEquals(4, captureSample(width, height, 540))
            assertEquals(2, captureSample(width, height, 840))
        }
    }

    @Test fun boothOnlyHalvesWhenTheShortEdgeStillFitsTheTile() {
        for (tile in listOf(540, 840)) {
            assertEquals(1, captureSample(640, 480, tile))
            assertEquals(1, captureSample(4096, tile * 2 - 1, tile))
            assertEquals(2, captureSample(4096, tile * 2, tile))
        }
    }

    @Test fun rejectsNonPositiveDimensionsAndTileSizes() {
        for (invalid in listOf(0, -1)) {
            assertThrows(IllegalArgumentException::class.java) { captureSample(invalid, 1080, null) }
            assertThrows(IllegalArgumentException::class.java) { captureSample(1920, invalid, 540) }
            assertThrows(IllegalArgumentException::class.java) { captureSample(1920, 1080, invalid) }
        }
    }
}
