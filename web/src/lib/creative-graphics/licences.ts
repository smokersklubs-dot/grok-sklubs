// What the Design Studio must credit (MIT obliges keeping the copyright notice and the licence text). The SKLUBS-made
// parts belong to SKLUBS; only the third-party notices below are not ours. Names are proper nouns: not translated.
// Texts live beside the code: vendor/<name>/LICENSE (verbatim). Keep this list in step with web/package.json.
export interface Notice { id: "canvix" | "konva" | "react-konva"; name: string; role: "design.licRoleSnap" | "design.licRoleCanvas" | "design.licRoleReact"; licence: "MIT"; copyright: string; href: string }
export const NOTICES: readonly Notice[] = [
  { id: "canvix", name: "Canvix", role: "design.licRoleSnap", licence: "MIT", copyright: "© 2026 Ashiq Hussain Mir", href: "https://github.com/mir-ashiq/canvix" },
  { id: "konva", name: "Konva", role: "design.licRoleCanvas", licence: "MIT", copyright: "© 2011–2013 Eric Rowell (KineticJS) · © 2014–present Anton Lavrenov", href: "https://github.com/konvajs/konva" },
  { id: "react-konva", name: "react-konva", role: "design.licRoleReact", licence: "MIT", copyright: "© 2017 Anton Lavrenov", href: "https://github.com/konvajs/react-konva" },
];
