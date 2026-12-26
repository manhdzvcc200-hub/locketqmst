package app.locketqmst.mobile

import org.junit.Assert.*
import org.junit.Test

class StoryTest {
    private val photo=Moment("p",Person("owner","Bạn"),"Nắng","",image="https://example.org/photo.jpg")

    @Test fun onlyOwnStillPhotosFromTheCurrentModeAreAvailable() {
        val items=listOf(photo.copy(author=Person("friend","An")),photo,photo,
            photo.copy(id="v",video="https://example.org/v.mp4"),photo.copy(id="blank",image=""),
            photo.copy(id="http",image="http://example.org/a.jpg"),photo.copy(id=""),
            photo.copy(id="demo",image="",art=11))
        assertEquals(listOf("p"),storyPhotos("owner",items,false,emptyMap()).map { it.id })
        assertEquals(listOf(11),storyPhotos("owner",items,true,emptyMap()).map { it.source })
        assertTrue(storyPhotos("",items,false,emptyMap()).isEmpty())
    }

    @Test fun selectionRespectsTapOrderAndLimitsAndCanBeCleared() {
        val selected=listOf("b","d","a","c","e").fold(emptyList<String>(),::toggleStory)
        assertEquals(listOf("b","d","a","c"),selected)
        assertEquals(listOf("b","a","c","e"),toggleStory(toggleStory(selected,"d"),"e"))
        assertTrue(selected.fold(selected,::toggleStory).isEmpty())
    }

    @Test fun titleDoesNotSplitASurrogatePair() {
        val expected="a".repeat(31)+"🌙"
        assertEquals(expected,(expected+"b").takeCodePoints(32))
    }
}
