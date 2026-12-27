package app.locketqmst.mobile

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Matrix
import androidx.camera.core.ImageProxy
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// Keep enough pixels for a booth tile and limit memory when editing a large single photo.
internal fun captureSample(width: Int, height: Int, tile: Int?): Int {
    require(width > 0 && height > 0 && (tile == null || tile > 0))
    var sample = 1
    if (tile != null) {
        while (min(width, height) / sample / 2 >= tile) sample *= 2
    } else {
        while (max(width, height) / sample > 2560) sample *= 2
    }
    return sample
}

// CameraX supplies sensor coordinates and a separate clockwise rotation for in-memory JPEGs.
internal fun capturedPhoto(image: ImageProxy, mirror: Boolean, tile: Int?): Bitmap {
    val crop = image.cropRect
    val raw = if (image.format == ImageFormat.JPEG) {
        val buffer = image.planes.first().buffer.duplicate().apply { rewind() }
        val bytes = ByteArray(buffer.remaining()).also { buffer.get(it) }
        val options = BitmapFactory.Options().apply {
            inSampleSize = captureSample(crop.width(), crop.height(), tile)
        }
        requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options))
    } else image.toBitmap()
    val sx = raw.width.toFloat() / image.width
    val sy = raw.height.toFloat() / image.height
    var x = (crop.left * sx).roundToInt()
    var y = (crop.top * sy).roundToInt()
    var width = (crop.right * sx).roundToInt() - x
    var height = (crop.bottom * sy).roundToInt() - y
    val transform = Matrix().apply {
        setRotate(image.imageInfo.rotationDegrees.toFloat())
        if (mirror) postScale(-1f, 1f)
    }
    if (tile != null) {
        val side = min(width, height)
        x += (width - side) / 2
        y += (height - side) / 2
        width = side
        height = side
        val scale = tile.toFloat() / side
        transform.postScale(scale, scale)
    }
    return Bitmap.createBitmap(raw, x, y, width, height, transform, true)
}
