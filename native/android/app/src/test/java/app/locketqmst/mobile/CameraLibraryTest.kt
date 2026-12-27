package app.locketqmst.mobile

import org.junit.Assert.*
import org.junit.Test
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.LocalTime
import kotlinx.coroutines.runBlocking

class CameraLibraryTest {
    private fun rows(name:String):List<JSONObject> {
        val file=sequenceOf("../../shared/","../shared/","native/shared/").map { File(it+name+".json") }.first {it.isFile}
        val data=JSONArray(file.readText());return (0 until data.length()).map {data.getJSONObject(it)}
    }
    private val presets by lazy {rows("captions").map {CaptionPreset.read(it)!!}}
    @Test fun libraryMatchesWebsite() {
        assertEquals(401,presets.distinctBy {it.id}.size)
        assertEquals(128,presets.count {it.basic});assertEquals(12,presets.count {it.tool.isNotEmpty()})
        assertEquals("doi thuong", "Đời thường".searchKey())
        for(p in presets) {
            val style=p.style(p.label)!!; assertEquals(p.label,listOf(style.str("emoji"),style.str("text")).filter {it.isNotEmpty()}.joinToString(" "))
            assertEquals(p.colors.size,style.getJSONArray("colors").length())
        }
    }
    @Test fun toolsNeverUsePlaceholderClockOrStreak() {
        fun caption(tool:String,value:String="",choice:Int=0)=presets.first {it.tool==tool}.compose(value,"",choice,7,false,LocalTime.of(16,15))
        assertEquals("🕒 4:15 CH",caption("time"));assertEquals("🔥 7 ngày chuỗi QMST",caption("streak"))
        assertEquals("☀️ 27.5°C · Nắng",caption("weather","27,5"));assertNull(caption("weather","120"))
        assertEquals("⭐ Bánh · 5/5",caption("review","Bánh",4));assertEquals("♓ Mùa Song Ngư",caption("zodiac","",2))
        assertNull(caption("location","   "));assertNull(caption("music","<b>"));assertNull(presets.first().style("a".repeat(201)))
    }
    @Test fun framesHaveValidSlotsAndRequireTheCorrectLibrary() {
        val local=rows("frames").map {CameraFrame.read(it,it.getJSONArray("windows").length()>0,true)!!}
        assertEquals(listOf(2,3,4,5,6),local.filter {it.booth}.map {it.slots.size}.sorted())
        assertEquals(3,local.count {!it.booth})
        assertTrue(validFrameSize(2750,8281));assertFalse(validFrameSize(9000,9000));assertFalse(validFrameSize(0,256))
        assertTrue(allowedFrame("/assets/optimized/qmst-ice.webp",false))
        assertTrue(allowedFrame("/api/photobooth-library/image/optimized/vote-1234.webp",true))
        assertFalse(allowedFrame("/assets/optimized/booth-a.png",true))
        assertFalse(allowedFrame("https://other.invalid/assets/optimized/regular-a.webp",false))
        assertFalse(allowedFrame("/api/photobooth-library/image/optimized/booth-../a.webp",true))
        assertNull(PhotoSlot.read(json("x" to 0.9,"y" to 0,"width" to 0.3,"height" to 1)))
        assertNull(CameraFrame.read(rows("frames").first(),false))
    }
    @Test fun malformedAndDisabledCommunityPresetsAreSkipped() {
        val raw=rows("captions").first().put("backgroundStart","#123456").put("backgroundEnd","#abcdef").put("enabled",false)
        assertNull(CaptionPreset.read(raw,true));raw.put("enabled",true)
        assertFalse(CaptionPreset.read(raw,true)!!.basic); assertEquals("",CaptionPreset.read(raw,true)!!.tool)
        raw.put("textColor","yellow");assertNull(CaptionPreset.read(raw,true))
    }
    @Test fun adminFramesRequireAValidEnabledDesignAndIgnoreRemoteImages() {
        val record=json("id" to "qmst-test","name" to "Khung QMST","layout" to "strip","enabled" to true,
            "background" to "#fff1a2","border" to "#001234","textColor" to "#123456","label" to "Mùa hè",
            "imageUrl" to "https://example.invalid/frame")
        for(motif in listOf("none","sparkle","hearts","daisy","checker","film")) {
            val frame=CameraFrame.community(record.put("decoration",motif))!!
            assertEquals("community/qmst-test",frame.id);assertEquals(motif,frame.design?.decoration)
            assertEquals("Mùa hè",frame.design?.label);assertTrue(frame.image.isEmpty());assertFalse(frame.booth)
        }
        for((key,bad) in listOf("enabled" to false,"layout" to "other","label" to "<b>","id" to "--",
            "border" to "gold","decoration" to "unknown","name" to " ","textColor" to "#ffcczz")) {
            assertNull(CameraFrame.community(JSONObject(record.toString()).put(key,bad)))
        }
    }
    @Test fun cachedCameraReadsStayInOneSession() = runBlocking {
        var calls=0;val library=CameraCatalog()
        repeat(3) {library.get("photobooth-library") {calls++;JSONObject()} }
        library.get("frame-library") {calls++;JSONObject()}
        CameraCatalog().get("photobooth-library") {calls++;JSONObject()}
        assertEquals(3,calls)
    }
    @Test fun favoriteKeysSeparateAccountsDemoAndLibraries() {
        assertNull(favoriteFrameKey(null,false,false))
        assertNull(favoriteFrameKey("  ",true,false))
        val keys=listOf(favoriteFrameKey("me",false,false),favoriteFrameKey("another",false,false),
            favoriteFrameKey("me",true,false),favoriteFrameKey("me",true,true),favoriteFrameKey("me",false,true))
        assertEquals(5,keys.filterNotNull().distinct().size)
    }
    @Test fun favoritesSurviveEditsButOnlyShowCurrentLibraryEntries() {
        val first=CameraFrame("community/one","Xuân","","",emptyList())
        val renamed=first.copy(name="Tết")
        val other=first.copy(id="two")
        val ids=emptySet<String>().toggledFrame(first).toggledFrame(other)
        assertEquals(setOf(first.id,other.id),ids)
        assertEquals(listOf(renamed),listOf(renamed).favoriteFrames(ids))
        assertTrue(emptyList<CameraFrame>().favoriteFrames(ids).isEmpty())
        assertEquals(setOf(other.id),ids.toggledFrame(renamed))
        assertTrue(ids.toggledFrame(other).toggledFrame(renamed).isEmpty())
    }
}
