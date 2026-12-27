/** Unique native playback ids across call reconnects and independent read-aloud sessions. */
let nextId=0;
export const nextNativePlaybackId=()=>++nextId;
