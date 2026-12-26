package app.locketqmst.mobile

import android.graphics.*

internal enum class StoryTheme(val title:String, val top:Int, val bottom:Int, val ink:Int, val accent:Int) {
    SUN("Nắng", 0xfffff2cf.toInt(), 0xffffb56b.toInt(), 0xff602f18.toInt(), 0xffd85918.toInt()),
    NIGHT("Đêm", 0xff101333.toInt(), 0xff504187.toInt(), 0xfffff1da.toInt(), 0xffffd580.toInt()),
    ROSE("Hồng", 0xffffe7ec.toInt(), 0xfff6a8c0.toInt(), 0xff67233c.toInt(), 0xffc1235c.toInt())
}

/** A single, opaque export at device-independent pixel dimensions. */
internal object StoryRenderer {
    fun render(images:List<Bitmap>, title:String, theme:StoryTheme):Bitmap {
        val frames = when (images.size) {
            1 -> listOf(RectF(60f,380f,1020f,1580f))
            2 -> listOf(RectF(60f,380f,1020f,972f), RectF(60f,988f,1020f,1580f))
            3 -> listOf(RectF(60f,380f,1020f,1092f), RectF(60f,1108f,532f,1580f), RectF(548f,1108f,1020f,1580f))
            4 -> List(4) { i ->
                val x=60f+(i%2)*488f; val y=380f+(i/2)*608f
                RectF(x,y,x+472f,y+592f)
            }
            else -> throw IllegalArgumentException("Chọn từ 1 đến 4 ảnh.")
        }
        val bitmap=Bitmap.createBitmap(1080,1920,Bitmap.Config.ARGB_8888)
        val canvas=Canvas(bitmap)
        val paint=Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        paint.shader=LinearGradient(0f,0f,440f,1920f,theme.top,theme.bottom,Shader.TileMode.CLAMP)
        canvas.drawPaint(paint)
        paint.shader=null
        paint.style=Paint.Style.STROKE; paint.strokeWidth=2.5f; paint.color=theme.accent; paint.alpha=75
        for (radius in listOf(374f,407f,440f)) {
            canvas.drawCircle(-120f,-140f,radius,paint)
            canvas.drawCircle(1200f,2060f,radius,paint)
        }
        paint.style=Paint.Style.FILL; paint.color=theme.accent
        emblem(canvas,paint,theme)
        sparkle(canvas,paint,376f,140f,15f); sparkle(canvas,paint,704f,140f,15f)
        sparkle(canvas,paint,130f,1740f,28f); sparkle(canvas,paint,182f,1704f,13f)
        sparkle(canvas,paint,950f,1740f,28f); sparkle(canvas,paint,898f,1704f,13f)
        val caption=title.trim().ifEmpty { "Ngày của mình" }
        paint.textAlign=Paint.Align.CENTER; paint.color=theme.ink
        paint.typeface=Typeface.create("serif", Typeface.BOLD_ITALIC)
        paint.textSize=108f
        paint.textSize*=minOf(1f,928f/paint.measureText(caption).coerceAtLeast(1f))
        canvas.drawText(caption,540f,273f-(paint.ascent()+paint.descent())/2,paint)
        paint.typeface=Typeface.create("sans-serif-medium", Typeface.NORMAL)
        paint.textSize=31f; paint.letterSpacing=.22f
        canvas.drawText("LOCKET QMST",540f,1735f,paint)
        paint.strokeWidth=3f; paint.alpha=130
        canvas.drawLine(222f,1723f,350f,1723f,paint); canvas.drawLine(730f,1723f,858f,1723f,paint)
        paint.color=if(theme==StoryTheme.NIGHT) 0xffe6defd.toInt() else 0xfffffaf1.toInt()
        canvas.drawRoundRect(RectF(44f,364f,1036f,1596f),50f,50f,paint)
        images.forEachIndexed { i,photo ->
            val frame=frames[i]
            val scale=maxOf(frame.width()/photo.width,frame.height()/photo.height)
            val dest=RectF(0f,0f,photo.width*scale,photo.height*scale)
            dest.offset(frame.centerX()-dest.centerX(),frame.centerY()-dest.centerY())
            canvas.save()
            canvas.clipPath(Path().apply { addRoundRect(frame,34f,34f,Path.Direction.CW) })
            canvas.drawBitmap(photo,null,dest,paint)
            canvas.restore()
        }
        return bitmap
    }

    private fun sparkle(canvas:Canvas, paint:Paint, x:Float, y:Float, r:Float) {
        val p=Path().apply {
            moveTo(x,y-r); quadTo(x,y,x+r*.8f,y); quadTo(x,y,x,y+r)
            quadTo(x,y,x-r*.8f,y); quadTo(x,y,x,y-r); close()
        }
        canvas.drawPath(p,paint)
    }

    private fun emblem(canvas:Canvas, paint:Paint, theme:StoryTheme) {
        canvas.save(); canvas.translate(540f,134f)
        when(theme) {
            StoryTheme.SUN -> {
                canvas.drawCircle(0f,0f,31f,paint)
                paint.strokeCap=Paint.Cap.ROUND; paint.strokeWidth=7f
                repeat(12) { canvas.drawLine(0f,43f,0f,54f,paint); canvas.rotate(30f) }
            }
            StoryTheme.NIGHT -> {
                val moon=Path().apply {
                    moveTo(6f,-44f); cubicTo(-63f,-44f,-55f,60f,15f,41f)
                    quadTo(39f,34f,44f,10f); cubicTo(5f,36f,-23f,-17f,6f,-44f); close()
                }
                canvas.drawPath(moon,paint); sparkle(canvas,paint,26f,-21f,22f)
            }
            StoryTheme.ROSE -> canvas.drawPath(Path().apply {
                moveTo(0f,42f); cubicTo(-90f,-18f,-25f,-65f,0f,-25f)
                cubicTo(25f,-65f,90f,-18f,0f,42f); close()
            },paint)
        }
        canvas.restore()
    }
}
