package app.sklubot.voice

import android.media.AudioDeviceInfo.TYPE_BLUETOOTH_SCO
import android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
import android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
import android.media.AudioDeviceInfo.TYPE_WIRED_HEADSET
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AudioRouteTest {
    private val phone = listOf(TYPE_BUILTIN_SPEAKER, TYPE_BUILTIN_EARPIECE)
    private val tablet = listOf(TYPE_BUILTIN_SPEAKER)

    @Test fun callStartPrefersAConnectedHeadset() {
        assertEquals(TYPE_BLUETOOTH_SCO, AudioRoute.target(true, true, phone + TYPE_BLUETOOTH_SCO))
        assertEquals(TYPE_WIRED_HEADSET, AudioRoute.target(true, true, tablet + TYPE_WIRED_HEADSET))
        assertNull(AudioRoute.target(true, true, phone))
    }

    @Test fun speakerChosenDuringACallStaysTheSpeaker() {
        assertNull(AudioRoute.target(true, false, phone + TYPE_BLUETOOTH_SCO))
    }

    @Test fun speakerOffGoesToHeadsetThenEarpiece() {
        assertEquals(TYPE_BLUETOOTH_SCO, AudioRoute.target(false, false, phone + TYPE_BLUETOOTH_SCO))
        assertEquals(TYPE_BUILTIN_EARPIECE, AudioRoute.target(false, false, phone))
    }

    @Test fun tabletWithoutEarpieceKeepsTheSpeaker() {
        assertNull(AudioRoute.target(false, false, tablet))
    }
}
