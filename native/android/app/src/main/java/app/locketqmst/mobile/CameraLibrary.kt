package app.locketqmst.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

internal enum class CameraTool(val label:String) { CAPTION("Caption"), FRAME("Khung ảnh"), BOOTH("Khung PTB") }
internal fun String.searchKey() = Normalizer.normalize(lowercase(Locale.ROOT).replace('đ','d'),Normalizer.Form.NFD).replace(Regex("\\p{M}+"),"").trim()
internal fun String.hexColor() = matches(Regex("#[0-9a-fA-F]{6}"))
internal fun String.safeCaption() = isNotBlank() && codePointCount(0,length)<=200 && none { it=='<' || it=='>' || it.isISOControl() && it!='\n' && it!='\t' && it!='\r' }
internal val weatherOptions=listOf("☀️ Nắng","☁️ Nhiều mây","🌧️ Mưa","⛈️ Giông","❄️ Tuyết","🌫️ Sương mù")
internal val signOptions=listOf("♑ Ma Kết","♒ Bảo Bình","♓ Song Ngư","♈ Bạch Dương","♉ Kim Ngưu","♊ Song Tử","♋ Cự Giải","♌ Sư Tử","♍ Xử Nữ","♎ Thiên Bình","♏ Bọ Cạp","♐ Nhân Mã")
internal val captionPrompts=mapOf("text" to "Nội dung", "color" to "Nội dung", "location" to "Địa điểm", "review" to "Bạn đang đánh giá gì?", "music" to "Tên bài hát", "weather" to "Nhiệt độ (°C)", "quote" to "Trích dẫn", "news" to "Tiêu đề", "poll" to "Câu hỏi để bạn bè trả lời")
internal data class CaptionPreset(val id:String,val group:String,val text:String,val emoji:String,val colors:List<String>,val textColor:String,val tool:String="",val basic:Boolean=false) {
    val label get()=when(tool) { "time"->"🕒 Giờ hiện tại"; "streak"->"🔥 Chuỗi QMST"; "zodiac"->"♐ Cung hoàng đạo"; else->listOf(emoji,text).filter {it.isNotEmpty()}.joinToString(" ") }
    fun style(body:String):JSONObject? {
        val full=body.trim()
        if(!full.safeCaption()) return null
        val icon=emoji.takeIf { it.isNotEmpty() && full.startsWith(it+" ") }.orEmpty()
        val content=if(icon.isEmpty()) full else full.removePrefix(icon+" ").trim()
        if(content.isEmpty() || icon.isNotEmpty() && icon+" "+content!=full) return null
        return json("text" to content,"emoji" to icon,"colors" to JSONArray(colors),"textColor" to textColor)
    }
    fun compose(first:String,other:String,choice:Int,streak:Int,partial:Boolean=false,time:LocalTime=LocalTime.now()):String? {
        val value=first.trim(); val second=other.trim().takeIf {it.isNotEmpty()}?.let { " — "+it }.orEmpty()
        if(tool in captionPrompts && value.isEmpty()) return null
        val rendered=when(tool) {
            ""->label
            "text","color"->value
            "poll"->"👍 "+value
            "review"->if(choice in 0..4) "⭐ "+value+" · "+(choice+1)+"/5" else return null
            "music"->"🎵 "+value+second
            "quote"->"❝ "+value+second
            "news"->"Tin nóng · "+value
            "location"->"📍 "+value
            "weather"->{
                val temp=value.replace(',','.').toDoubleOrNull()?.takeIf {it in -100.0..70.0} ?: return null
                val option=weatherOptions.getOrNull(choice) ?: return null
                val degree=java.math.BigDecimal.valueOf(Math.round(temp*10)/10.0).stripTrailingZeros().toPlainString()
                option.substringBefore(' ')+" "+degree+"°C · "+option.substringAfter(' ')
            }
            "time"->"🕒 "+time.format(DateTimeFormatter.ofPattern("h:mm",Locale.ROOT))+if(time.hour<12) " SA" else " CH"
            "streak"->"🔥 "+streak+" ngày chuỗi QMST"+if(partial) " · lịch sử đã tải" else ""
            "zodiac"->signOptions.getOrNull(choice)?.replaceFirst(" "," Mùa ") ?: return null
            else->return null
        }
        return rendered.takeIf { it.safeCaption() && (tool.isEmpty() || it.length<=140) }
    }
    companion object {
        fun read(o:JSONObject,community:Boolean=false):CaptionPreset? {
            val id=o.str("id").trim();val text=o.str("text").trim();val emoji=o.str("emoji").trim()
            if(id.isBlank() || id.length>160 || !text.safeCaption() || emoji.length>12 || (emoji.isNotEmpty() && !emoji.safeCaption())) return null
            if(community && o.opt("enabled")!=true) return null
            val kind=o.str("tool").takeUnless {community}.orEmpty()
            val group=if(community) "Từ QMST" else o.str("group")
            val stops=if(community) listOf(o.str("backgroundStart"),o.str("backgroundEnd")) else o.optJSONArray("colors")?.let { a->(0 until a.length()).map { a.optString(it) } }.orEmpty()
            val ink=o.str("textColor")
            if(group.isBlank() || stops.size !in 2..5 || !stops.all {it.hexColor()} || !ink.hexColor()) return null
            return CaptionPreset(if(community) "community/"+id else id,group,text,emoji,stops,ink,kind,!community && o.opt("basic")==true)
        }
    }
}
internal data class PhotoSlot(val x:Float,val y:Float,val width:Float,val height:Float) {
    companion object {
        fun read(o:JSONObject):PhotoSlot? {
            fun number(k:String)=(o.opt(k) as? Number)?.toFloat() ?: Float.NaN
            val r=PhotoSlot(number("x"),number("y"),number("width"),number("height"))
            return r.takeIf { it.x>=0 && it.y>=0 && it.width>0 && it.height>0 && it.x+it.width<=1.001f && it.y+it.height<=1.001f }
        }
    }
}
// The UEder strip is 2750 × 8281. Keep the total source pixel budget unchanged.
internal fun validFrameSize(width:Int,height:Int) = width in 1..9000 && height in 1..9000 && width*height<=8192*8192
internal fun allowedFrame(path:String,booth:Boolean):Boolean {
    val root=if(booth) "/api/photobooth-library/image/" else "/assets/"
    val prefix=if(booth) "(?:booth-|vote-)" else "(?:regular-|qmst-|vote-)"
    return path.matches(Regex(root+"(?:thumbnails|optimized)/"+prefix+"[a-zA-Z0-9_-]{1,174}\\.(?:webp|png|jpe?g)",RegexOption.IGNORE_CASE))
}
internal data class FrameDesign(val background:String,val border:String,val textColor:String,val label:String,val decoration:String)
internal data class CameraFrame(val id:String,val name:String,val image:String,val thumb:String,val slots:List<PhotoSlot>,val category:String="",val localArt:String="",val design:FrameDesign?=null) {
    val booth get()=slots.isNotEmpty()
    val key get()=if(booth) "booth/"+id else "frame/"+id
    companion object {
        // Admin frames supply bounded color and motif instructions, never remote URLs.
        fun community(o:JSONObject):CameraFrame? {
            val id=o.str("id");val name=o.str("name").trim();val label=o.str("label").trim()
            if(o.opt("enabled")!=true || !id.matches(Regex("[A-Za-z0-9][A-Za-z0-9_-]{0,63}"))) return null
            if(name.length>80 || !name.safeCaption() || label.length>80 || (label.isNotEmpty() && !label.safeCaption())) return null
            if(!o.isNull("label") && o.opt("label") !is String || o.str("layout") !in setOf("grid","strip")) return null
            val decoration=if(o.isNull("decoration")) "none" else o.str("decoration")
            if(decoration !in setOf("none","sparkle","hearts","daisy","checker","film")) return null
            val design=FrameDesign(o.str("background"),o.str("border"),o.str("textColor"),label,decoration)
            if(!design.background.hexColor() || !design.border.hexColor() || !design.textColor.hexColor()) return null
            return CameraFrame("community/"+id,name,"","",emptyList(),"Từ QMST",design=design)
        }
        fun read(o:JSONObject, booth:Boolean, local:Boolean=false):CameraFrame? {
            val id=o.str("id");val name=o.str("name").trim();val image=o.str("imageUrl");val thumb=o.str("thumbnailUrl")
            if(id.isBlank() || id.length>160 || name.isBlank() || name.length>260) return null
            val raw=o.optJSONArray("windows")
            val slots=o.rows("windows").mapNotNull { PhotoSlot.read(it) }
            if(booth && (slots.size !in 2..8 || raw?.length()!=slots.size) || !booth && (raw?.length() ?: 0)>0) return null
            if(!local && (!allowedFrame(image,booth) || !allowedFrame(thumb,booth))) return null
            if(local && o.str("art").isEmpty()) return null
            return CameraFrame(id,name,image,thumb,slots,if(local) "QMST" else o.str("category").take(80),if(local) o.str("art") else "")
        }
    }
}
// Save only IDs. A renamed or repainted admin frame keeps its heart, and a
// removed frame cannot be displayed from the saved list alone.
internal fun favoriteFrameKey(userId:String?,demo:Boolean,booth:Boolean):String? {
    if(userId.isNullOrBlank()) return null
    val owner=if(demo) "demo" else "user/$userId"
    return (if(booth) "booth/" else "frame/")+owner
}
internal fun Set<String>.toggledFrame(frame:CameraFrame):Set<String> =
    if(frame.id in this) this-frame.id else this+frame.id
internal fun List<CameraFrame>.favoriteFrames(ids:Set<String>) = filter { it.id in ids }

internal class CameraCatalog {
    var captions=listOf<CaptionPreset>()
    var samples=listOf<CameraFrame>()
    private val tables=mutableMapOf<String,Pair<Long,JSONObject>>()
    suspend fun get(key:String,fetch:suspend ()->JSONObject):JSONObject {
        val now=System.currentTimeMillis()
        tables[key]?.let {if(now-it.first in 0L until 300000L) return it.second}
        val raw=fetch();tables[key]=now to raw;return raw
    }
}
