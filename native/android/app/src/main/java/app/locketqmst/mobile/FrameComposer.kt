package app.locketqmst.mobile

import android.content.Context
import android.graphics.*
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.util.Base64
import android.util.LruCache
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.json.JSONArray
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import kotlin.math.*

internal data class LoadedFrame(val item:CameraFrame,val bitmap:Bitmap)
internal class FrameImages(private val sessionCookie: () -> String?) {
    private val gate=Semaphore(4)
    private val memory=object:LruCache<String,Bitmap>(10*1024*1024) {
        override fun sizeOf(key:String,value:Bitmap)=value.byteCount
    }
    suspend fun image(frame:CameraFrame,small:Boolean):Bitmap = withContext(Dispatchers.IO) {
        val key=frame.key+":"+frame.design.toString()+if(small) ":preview" else ":full"
        gate.withPermit {
            memory.get(key)?.let { return@withPermit it }
            val limit=if(small) 200 else 1080
            frame.design?.let { design ->
                val bitmap=drawCommunityFrame(design,limit)
                ensureActive();memory.put(key,bitmap);return@withPermit bitmap
            }
            val bytes=if(frame.localArt.isNotEmpty()) Base64.decode(frame.localArt,Base64.DEFAULT)
                else download(if(small) frame.thumb else frame.image,frame.booth)
            ensureActive()
            val bounds=BitmapFactory.Options().apply { inJustDecodeBounds=true }
            BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds)
            require(validFrameSize(bounds.outWidth,bounds.outHeight))
            val opt=BitmapFactory.Options().apply {
                inSampleSize=1
                while(max(bounds.outWidth,bounds.outHeight)/inSampleSize>=limit*2) inSampleSize*=2
                inPreferredConfig=Bitmap.Config.ARGB_8888
            }
            val raw=BitmapFactory.decodeByteArray(bytes,0,bytes.size,opt) ?: throw AppError("Không đọc được ảnh khung.")
            val factor=min(1f,limit.toFloat()/max(raw.width,raw.height))
            val bitmap=if(factor>=1) raw else Bitmap.createScaledBitmap(raw,(raw.width*factor).roundToInt().coerceAtLeast(1),(raw.height*factor).roundToInt().coerceAtLeast(1),true)
            ensureActive(); memory.put(key,bitmap);bitmap
        }
    }
    private suspend fun download(path:String,booth:Boolean):ByteArray {
        require(allowedFrame(path,booth))
        val conn=URL(ORIGIN+path).openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects=false;conn.useCaches=false
            conn.connectTimeout=12000;conn.readTimeout=18000
            if(booth) conn.setRequestProperty("Cookie",sessionCookie() ?: throw AppError("Chưa xác nhận được phiên để tải khung. Hãy thử lại."))
            if(conn.responseCode!=200 || conn.contentType?.startsWith("image/")!=true) throw AppError("Chưa tải được khung. Chạm lại để thử.")
            return conn.inputStream.use { stream ->
                val output=ByteArrayOutputStream();val buf=ByteArray(16384)
                while(true) {
                    currentCoroutineContext().ensureActive()
                    val n=stream.read(buf);if(n<0) break
                    require(output.size()+n<=5*1024*1024);output.write(buf,0,n)
                }
                output.toByteArray()
            }
        } finally {conn.disconnect()}
    }
}
internal suspend fun CameraCatalog.readAssets(ctx:Context) = withContext(Dispatchers.IO) {
    fun records(file:String)=JSONArray(ctx.assets.open(file).bufferedReader().use {it.readText()})
    if(captions.isEmpty()) {
        val items=records("captions.json")
        captions=(0 until items.length()).mapNotNull { CaptionPreset.read(items.getJSONObject(it)) }
    }
    if(samples.isEmpty()) {
        val items=records("frames.json")
        samples=(0 until items.length()).mapNotNull { i -> val item=items.getJSONObject(i);CameraFrame.read(item,item.getJSONArray("windows").length()>0,true) }
    }
}
// Match Studio's drawCustomFrame proportions for both thumbnail and final pixels.
private fun drawCommunityFrame(design:FrameDesign,size:Int):Bitmap {
    val result=Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888)
    val canvas=Canvas(result);val side=size.toFloat();val edge=side*.032f
    val footer=if(design.label.isNotEmpty()) side*.11f else edge
    val border=Color.parseColor(design.border);val ink=Color.parseColor(design.textColor)
    val paint=TextPaint(Paint.ANTI_ALIAS_FLAG).apply {color=Color.parseColor(design.background)}
    canvas.clipOutRect(edge,edge,side-edge,side-footer)
    canvas.drawPaint(paint)
    paint.color=border
    val stroke=max(1f,side*.003f)
    canvas.drawRect(edge-stroke,edge-stroke,side-edge+stroke,side-footer+stroke,paint)
    if(design.decoration!="none") {
        val radius=edge*.29f
        val icon=Path().apply {
            when(design.decoration) {
                "checker","film" -> {
                    val w=if(design.decoration=="film") radius*.65f else radius
                    addRect(-w,-radius,w,radius,Path.Direction.CW)
                }
                "hearts" -> {
                    moveTo(0f,radius)
                    cubicTo(-1.6f*radius,0f,-radius,-1.5f*radius,0f,-.45f*radius)
                    cubicTo(radius,-1.5f*radius,1.6f*radius,0f,0f,radius);close()
                }
                "sparkle" -> {
                    val a=radius*.28f
                    moveTo(0f,-radius);lineTo(a,-a);lineTo(radius,0f);lineTo(a,a)
                    lineTo(0f,radius);lineTo(-a,a);lineTo(-radius,0f);lineTo(-a,-a);close()
                }
                "daisy" -> repeat(6) { n ->
                    val angle=n*PI/3
                    addCircle(cos(angle).toFloat()*radius*.58f,sin(angle).toFloat()*radius*.58f,radius*.43f,Path.Direction.CW)
                }
            }
        }
        fun motif(x:Float,y:Float) {
            canvas.save();canvas.translate(x,y);canvas.drawPath(icon,paint)
            if(design.decoration=="daisy") {paint.color=ink;canvas.drawCircle(0f,0f,radius*.3f,paint);paint.color=border}
            canvas.restore()
        }
        repeat(11) { i ->
            val pos=side*(.05f+i*.09f)
            motif(pos,edge/2)
            if(pos<side-footer) {motif(edge/2,pos);motif(side-edge/2,pos)}
            if(design.label.isEmpty() || pos<side*.15f || pos>side*.85f) motif(pos,side-footer/2)
        }
    }
    if(design.label.isNotEmpty()) {
        paint.textSize=side*.026f;paint.color=ink;paint.textAlign=Paint.Align.CENTER
        val label=design.label.replace(10.toChar(),' ')
        while(paint.textSize>side*.014f && paint.measureText(label)>side*.84f) paint.textSize-=side*.001f
        val fitted=TextUtils.ellipsize(label,paint,side*.84f,TextUtils.TruncateAt.END).toString()
        canvas.drawText(fitted,side/2,side-footer/2-(paint.ascent()+paint.descent())/2,paint)
    }
    return result
}
internal fun framePhoto(source:Bitmap,frame:LoadedFrame?):Bitmap {
    if(frame==null) return source
    val width=source.width.toFloat();val height=source.height.toFloat()
    val result=source.copy(Bitmap.Config.ARGB_8888,true)
    val f=frame.bitmap;val scale=min(width/f.width,height/f.height)
    val x=(width-f.width*scale)/2;val y=(height-f.height*scale)/2
    Canvas(result).drawBitmap(f,null,RectF(x,y,width-x,height-y),Paint(Paint.FILTER_BITMAP_FLAG))
    return result
}
internal fun boothPhoto(photos:List<Bitmap>,frame:LoadedFrame,edge:Int=1080):Bitmap {
    val slots=frame.item.slots
    require(slots.size in 2..8 && photos.size<=slots.size && edge in 128..2160)
    val result=Bitmap.createBitmap(edge,edge,Bitmap.Config.ARGB_8888)
    val canvas=Canvas(result);canvas.drawColor(0xff181816.toInt())
    val overlay=frame.bitmap;val scale=edge.toFloat()/max(overlay.width,overlay.height)
    val w=overlay.width*scale;val h=overlay.height*scale;val x=(edge-w)/2;val y=(edge-h)/2
    val paint=Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
    slots.forEachIndexed { i,r ->
        val l=x+r.x*w;val t=y+r.y*h;val sw=r.width*w;val sh=r.height*h
        val pad=if(frame.item.localArt.isEmpty()) edge*.002f else 0f
        canvas.save();canvas.clipRect(max(x,l-pad),max(y,t-pad),min(x+w,l+sw+pad),min(y+h,t+sh+pad))
        if(i<photos.size) {
            val image=photos[i];val ratio=max((sw+2*pad)/image.width,(sh+2*pad)/image.height)
            val left=l+(sw-image.width*ratio)/2;val top=t+(sh-image.height*ratio)/2
            canvas.drawBitmap(image,null,RectF(left,top,left+image.width*ratio,top+image.height*ratio),paint)
        } else {
            canvas.drawColor(if(i==photos.size) 0xff68532a.toInt() else 0xff303038.toInt())
            val label=Paint(Paint.ANTI_ALIAS_FLAG).apply { color=Color.WHITE;textAlign=Paint.Align.CENTER;textSize=min(sh*.4f,edge*.10f);isFakeBoldText=true }
            canvas.drawText((i+1).toString(),l+sw/2,t+sh/2-(label.ascent()+label.descent())/2,label)
        }
        canvas.restore()
    }
    canvas.drawBitmap(overlay,null,RectF(x,y,x+w,y+h),paint)
    return result
}
// A scheduled post and a Free post cannot carry the Gold overlay object. Keep
// the chosen design in the JPEG for those paths, as in the website exporter.
internal fun flattenCaption(source:Bitmap,preset:CaptionPreset?,caption:String):Bitmap {
    val text=caption.trim().replace('\n',' ')
    if(preset==null || text.isBlank()) return source
    val out=source.copy(Bitmap.Config.ARGB_8888,true);val canvas=Canvas(out);val edge=source.width.toFloat()
    // Wrap long text instead of shrinking an entire sentence onto one unreadable line.
    val p=TextPaint(Paint.ANTI_ALIAS_FLAG).apply { typeface=Typeface.DEFAULT_BOLD;color=Color.parseColor(preset.textColor);textSize=edge*.046f }
    val maxWidth=(edge*.84f).toInt().coerceAtLeast(1)
    fun layout()=StaticLayout.Builder.obtain(text,0,text.length,p,maxWidth)
        .setAlignment(Layout.Alignment.ALIGN_CENTER).setIncludePad(false).build()
    var lines=layout()
    while(lines.lineCount>4 && p.textSize>edge*.024f) {p.textSize*=.9f;lines=layout()}
    val width=(0 until lines.lineCount).maxOf {lines.getLineWidth(it)}.coerceAtMost(maxWidth.toFloat())+edge*.07f
    val h=lines.height+edge*.025f;val bottom=edge*.925f;val top=bottom-h
    val bg=Paint(Paint.ANTI_ALIAS_FLAG).apply {shader=LinearGradient(0f,top,0f,bottom,preset.colors.map {Color.parseColor(it)}.toIntArray(),null,Shader.TileMode.CLAMP)}
    val radius=min(h/2,edge*.04f)
    canvas.drawRoundRect(RectF((edge-width)/2,top,(edge+width)/2,bottom),radius,radius,bg)
    canvas.translate((edge-maxWidth)/2,top+edge*.0125f);lines.draw(canvas);return out
}
