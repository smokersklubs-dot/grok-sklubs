package app.sklubot.voice

import android.media.AudioDeviceInfo

/**
 * Where a call's sound goes, from the output device types the platform offers (pure, unit-tested).
 * `null` means the built-in speaker.
 * - Speaker asked at the start of a call (or for reading a reply): a connected headset wins, as in a phone call.
 * - Speaker asked by the user during a call: the speaker, even with a headset.
 * - Speaker off: the headset, else the earpiece; a device without either (a tablet) keeps the speaker.
 * Device types: https://developer.android.com/reference/android/media/AudioDeviceInfo
 */
object AudioRoute {
    val HEADSETS = listOf(
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET,
    )

    fun target(on: Boolean, preferHeadset: Boolean, available: Collection<Int>): Int? {
        val headset = HEADSETS.firstOrNull { it in available }
        if (on) return if (preferHeadset) headset else null
        return headset ?: AudioDeviceInfo.TYPE_BUILTIN_EARPIECE.takeIf { it in available }
    }
}
