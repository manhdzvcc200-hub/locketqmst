package app.locketqmst.mobile

import android.content.Context
import android.graphics.*
import android.net.Uri
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import java.io.ByteArrayOutputStream
import java.io.InputStream
import kotlin.math.max
import kotlin.math.min

/** Limit decoding costs and apply the complete EXIF transform. Export only redrawn pixels. */
internal fun readPhoto(open:()->InputStream?):Bitmap {
    val bounds=BitmapFactory.Options().apply { inJustDecodeBounds=true }
    open()?.use {BitmapFactory.decodeStream(it,null,bounds)}
    val longest=max(bounds.outWidth,bounds.outHeight)
    if(min(bounds.outWidth,bounds.outHeight)<=0 || longest>65536) throw AppError("Không đọc được ảnh này. Hãy chọn ảnh khác.")
    val exif=runCatching {open()?.use {ExifInterface(it)}}.getOrNull()
    var sample=1
    while(longest/sample>2560) sample*=2
    val options=BitmapFactory.Options().apply {inSampleSize=sample;inPreferredConfig=Bitmap.Config.ARGB_8888}
    val raw=open()?.use { BitmapFactory.decodeStream(it,null,options) } ?: throw AppError("Chưa mở được ảnh này.")
    val flip=exif?.isFlipped==true;val degrees=exif?.rotationDegrees ?: 0
    if(!flip && degrees==0) return raw
    val matrix=Matrix().apply { if(flip) postScale(-1f,1f);postRotate(degrees.toFloat()) }
    return Bitmap.createBitmap(raw,0,0,raw.width,raw.height,matrix,true)
}
internal fun libraryPhoto(ctx:Context,uri:Uri):Bitmap {
    if(uri.scheme!="content") throw AppError("Hãy chọn tệp ảnh từ thư viện.")
    return readPhoto {ctx.contentResolver.openInputStream(uri)}
}
internal enum class Look(val title:String) {
    ORIGINAL("Gốc"), GOLDEN("Nắng"), MONO("Đen trắng"), SOFT("Dịu");
    fun matrix():ColorMatrix? = when(this) {
        ORIGINAL -> null
        GOLDEN -> ColorMatrix(floatArrayOf(1.09f,0f,0f,0f,5f,0f,1f,0f,0f,1f,0f,0f,.87f,0f,0f,0f,0f,0f,1f,0f))
        MONO -> ColorMatrix().apply { setSaturation(0f) }
        SOFT -> ColorMatrix(floatArrayOf(.9f,0f,0f,0f,18f,0f,.9f,0f,0f,15f,0f,0f,.96f,0f,12f,0f,0f,0f,1f,0f))
    }
}
internal fun turn(source:Bitmap,mirror:Boolean=false):Bitmap {
    val transform=Matrix().apply { if(mirror) setScale(-1f,1f) else setRotate(90f) }
    return Bitmap.createBitmap(source,0,0,source.width,source.height,transform,true)
}
internal fun square(source:Bitmap,size:Int=1080,look:Look=Look.ORIGINAL,zoom:Float=1f,x:Float=0f,y:Float=0f):Bitmap {
    val image=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888)
    val ratio=size.toFloat()/min(source.width,source.height)*zoom
    val paint=Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {look.matrix()?.let { colorFilter=ColorMatrixColorFilter(it) }}
    val w=source.width*ratio;val h=source.height*ratio
    val left=((size-w)/2+x*size).coerceIn(min(0f,size-w),0f)
    val top=((size-h)/2+y*size).coerceIn(min(0f,size-h),0f)
    Canvas(image).apply {drawColor(Color.BLACK);drawBitmap(source,null,RectF(left,top,left+w,top+h),paint)}
    return image
}
internal fun jpeg(source:Bitmap,avatar:Boolean=false):String {
    val sizes=if(avatar) listOf(512) else listOf(1080,900,720,540)
    val limit=if(avatar) 150000 else 300000
    for(size in sizes) {
        val image=if(source.width==size && source.height==size) source else square(source,size)
        for(quality in listOf(92,85,77,69,57,45)) {
            val stream=ByteArrayOutputStream()
            if(image.compress(Bitmap.CompressFormat.JPEG,quality,stream) && stream.size()<limit)
                return "data:image/jpeg;base64,"+Base64.encodeToString(stream.toByteArray(),Base64.NO_WRAP)
        }
    }
    throw AppError("Ảnh chưa thể thu nhỏ. Chọn ảnh khác nhé.")
}
internal fun collage(frames:List<Bitmap>):Bitmap {
    require(frames.size==4)
    val image=Bitmap.createBitmap(1080,1080,Bitmap.Config.ARGB_8888)
    val canvas=Canvas(image);canvas.drawColor(Color.rgb(255,244,212))
    val paint=Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    frames.forEachIndexed { i,frame ->
        val x=26f+(i%2)*523f;val y=26f+(i/2)*523f
        canvas.drawBitmap(frame,null,RectF(x,y,x+505f,y+505f),paint)
    }
    return image
}
