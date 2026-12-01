// The noVNC client ships without type declarations; this covers the part Sklubot uses.
declare module "@novnc/novnc/lib/rfb.js" {
  export default class RFB extends EventTarget {
    // `url`: a ws(s):// address, or a raw channel with the WebSocket shape (docs/API.md: "urlOrChannel"; the dev gallery's fake screen).
    constructor(target: HTMLElement, url: string | object, options?: { wsProtocols?: string[]; shared?: boolean });
    viewOnly: boolean;
    scaleViewport: boolean;
    resizeSession: boolean;
    focusOnClick: boolean;
    clipViewport: boolean;
    background: string;
    /** JPEG quality 0–9 (docs/API.md), lowered while a finger drags (lib/remoteInput.ts). */
    qualityLevel: number;
    disconnect(): void;
    focus(): void;
    // L149 (noVNC 1.5 lib/rfb.js, public API in docs/API.md): paste, Ctrl+Alt+Del, keys, capture.
    clipboardPasteFrom(text: string): void;
    sendCtrlAltDel(): void;
    sendKey(keysym: number, code: string | null, down?: boolean): void;
    toBlob(callback: (blob: Blob | null) => void, type?: string, quality?: number): void;
  }
}

declare module "@novnc/novnc/lib/input/keysymdef.js" {
  /** Unicode code point → X11 keysym (noVNC 1.5 lib/input/keysymdef.js). */
  const keysymdef: { lookup(codepoint: number): number };
  export default keysymdef;
}
