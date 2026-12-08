// GLSL for the Boule 01 GLB: body deformation (mirrors deform() in boule-motion.mjs), the procedural mouth drawn on
// the rest surface (so it follows every deformation), the colour tint, and the eyes' own shader (iris, sclera, lids,
// glints). Injected with onBeforeCompile into the GLB's PBR material; three.js 0.180 chunk names.

export const DEFORM_GLSL = /* glsl */`
uniform float uH, uSquash, uBreath, uLeanX, uLeanZ, uArm, uArmR, uPokeAmp, uPokeR, uFurLag;
uniform vec3 uPokeP, uPokeD, uArmPivot, uVel;
attribute vec2 armWeight; // x: waving arm (-x), y: other arm (+x)
varying vec3 vRest;
vec3 bouleDeform(vec3 p, vec2 w) {
  float a = uArm * w.x, b = uArmR * w.y;
  vec2 d = p.xy - uArmPivot.xy; float c = cos(a), s = sin(a);
  p.xy = uArmPivot.xy + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  vec2 pr = vec2(-uArmPivot.x, uArmPivot.y); d = p.xy - pr; c = cos(b); s = sin(b);
  p.xy = pr + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  float h = clamp(p.y / uH, 0.0, 1.2);
  float band = smoothstep(0.0, 1.0, (h - 0.05) / 0.4) * (1.0 - smoothstep(0.0, 1.0, (h - 0.75) / 0.3));
  float chest = 1.0 + uBreath * band; p.x *= chest; p.z *= chest; p.y *= 1.0 + uBreath * 0.35;
  float sq = max(0.5, uSquash); p.y *= sq; p.xz *= inversesqrt(sq);
  vec3 q = p - uPokeP; p += uPokeD * (exp(-dot(q, q) / (uPokeR * uPokeR)) * uPokeAmp);
  float bend = h * h * uH; p.x += uLeanX * bend; p.z += uLeanZ * bend;
  return p;
}
`;

// Replaces <beginnormal_vertex> + <begin_vertex>: deformed position, normal from two deformed tangents, fur lag.
export const DEFORM_MAIN = /* glsl */`
  vRest = position;
  vec3 bN = normalize(normal);
  vec3 bT = normalize(abs(bN.y) < 0.95 ? cross(bN, vec3(0.0, 1.0, 0.0)) : cross(bN, vec3(1.0, 0.0, 0.0)));
  vec3 bB = cross(bN, bT);
  vec3 bP = bouleDeform(position, armWeight);
  vec3 bPT = bouleDeform(position + bT * 0.004, armWeight) - bP;
  vec3 bPB = bouleDeform(position + bB * 0.004, armWeight) - bP;
  vec3 objectNormal = normalize(cross(bPT, bPB));
  if (dot(objectNormal, bN) < 0.0) objectNormal = -objectNormal;
  float bLag = clamp(position.y / uH, 0.0, 1.0);
  objectNormal = normalize(objectNormal - uVel * (uFurLag * bLag));
  #ifdef USE_TANGENT
  vec3 objectTangent = vec3(tangent.xyz);
  #endif
`;
export const DEFORM_POSITION = /* glsl */`
  vec3 transformed = bP;
`;

export const FRAGMENT_HEAD = /* glsl */`
varying vec3 vRest;
uniform vec3 uMouthC;   // centre x, y, minimum z of the mouth zone (rest space)
uniform vec4 uMouth;    // half width, curve (+ smile / - sad), open 0..1, round 0..1
uniform vec3 uHsv;      // hue shift (turns), saturation and value scales of the tint
uniform float uTint;
uniform vec3 uKeyView; uniform float uWrap;
vec3 bouleRgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + 1e-10)), d / (q.x + 1e-10), q.x);
}
vec3 bouleHsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
// Signed distance (metres) to the mouth shape, plus the tongue mask in .y.
vec2 bouleMouth(vec2 m) {
  float W = uMouth.x * (1.0 - 0.3 * uMouth.w) * (1.0 - 0.1 * uMouth.z); // stays wide: a soft round mouth, not a slot
  float u = clamp(m.x / W, -1.0, 1.0);
  float s = sqrt(max(0.0, 1.0 - u * u));
  float mid = uMouth.y * 0.028 * (u * u - 0.45) * (1.0 - uMouth.w) * (1.0 - 0.6 * uMouth.z);
  float thick = 0.0062 + 0.0022 * (1.0 - abs(u));
  float H = 0.046 * uMouth.z;
  float upper = mid + thick + H * (0.22 + 0.5 * uMouth.w) * s;
  float lower = mid - thick - H * s;
  float dx = max(abs(m.x) - W, 0.0);
  float dy = max(m.y - upper, lower - m.y);
  float d = dx > 0.0 ? length(vec2(dx, max(dy, 0.0))) - thick * 0.3 : dy;
  vec2 tc = vec2(m.x * 0.9, mid - thick - H * 0.95);
  float tongue = uMouth.z > 0.3 ? 1.0 - smoothstep(0.6, 1.0, length((m - tc) / vec2(W * 0.42, H * 0.34 + 1e-4))) : 0.0;
  return vec2(d, tongue);
}
`;

// After <map_fragment>: tint + mouth over the albedo.
export const FRAGMENT_COLOR = /* glsl */`
  if (uTint > 0.5) {
    vec3 hsv = bouleRgb2hsv(diffuseColor.rgb);
    hsv.x = fract(hsv.x + uHsv.x); hsv.y = clamp(hsv.y * uHsv.y, 0.0, 1.0); hsv.z = clamp(hsv.z * uHsv.z, 0.0, 1.0);
    diffuseColor.rgb = bouleHsv2rgb(hsv);
  }
  float bMouthA = 0.0;
  if (vRest.z > uMouthC.z && abs(vRest.x - uMouthC.x) < 0.12 && abs(vRest.y - uMouthC.y) < 0.09) {
    vec2 mm = bouleMouth(vRest.xy - uMouthC.xy);
    float aa = max(fwidth(mm.x), 1e-4);
    bMouthA = 1.0 - smoothstep(-aa, aa, mm.x);
    vec3 inner = mix(vec3(0.05, 0.012, 0.032), vec3(0.018, 0.004, 0.012), clamp(-mm.x / 0.03, 0.0, 1.0) * uMouth.z);
    inner = mix(inner, vec3(0.36, 0.08, 0.15), mm.y * 0.75);
    diffuseColor.rgb = mix(diffuseColor.rgb, inner, bMouthA);
  }
`;
// After <roughnessmap_fragment>: a slightly wet, smooth mouth.
export const FRAGMENT_ROUGHNESS = /* glsl */`
  roughnessFactor = mix(roughnessFactor, 0.85, bMouthA);
`;

export const EYE_VERTEX = /* glsl */`
varying vec3 vLocal; varying vec3 vViewN; varying vec3 vViewP;
void main() {
  vLocal = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewP = mv.xyz; vViewN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}
`;
export const EYE_FRAGMENT = /* glsl */`
uniform vec2 uGaze; uniform float uIris, uSide, uOpenA;
uniform vec4 uLid; uniform float uSadTilt, uUpperArch;
uniform vec3 uFur, uKeyDir;
varying vec3 vLocal; varying vec3 vViewN; varying vec3 vViewP;
float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vLocal);
  vec3 n = normalize(vViewN), v = normalize(-vViewP), l = normalize(uKeyDir);
  float x = d.x, inner = x * uSide;
  float up = uLid.x - uUpperArch * x * x - uSadTilt * max(inner, 0.0) * 1.2;
  float lo = uLid.y + uLid.z * (1.0 - x * x);
  float rim = acos(clamp(d.z, -1.0, 1.0));
  bool lid = d.y > up || d.y < lo || rim > uOpenA;
  vec3 g = normalize(vec3(uGaze.x * 0.42, uGaze.y * 0.34, 1.0));
  float ang = acos(clamp(dot(d, g), -1.0, 1.0));
  float irisA = 0.84 * uIris;
  float diff = 0.6 + 0.4 * max(dot(n, l), 0.0);
  vec3 col;
  if (lid) {
    // Fur-like lid: fine strands radiating from the eye centre (no ring banding), shaded darker toward the socket so
    // the lid melts into the surrounding fur instead of reading as a flat disc.
    float a = atan(d.y, d.x);
    float h1 = bHash(vec2(floor(a * 90.0), 1.0));
    float h2 = bHash(vec2(floor(a * 180.0 + 3.0), 2.0));
    float strands = 0.88 + 0.18 * h1 - 0.14 * step(0.8, h2) * smoothstep(0.15, 0.6, rim);
    float ao = smoothstep(uOpenA * 1.05, uOpenA * 0.55, rim);
    col = uFur * strands * mix(0.66, 1.0, ao) * diff;
    bool closed = up < lo + 0.2;
    float edge = min(abs(d.y - up), abs(d.y - lo));
    if (!closed && rim < uOpenA && edge < 0.05) col *= mix(0.2, 1.0, edge / 0.05);
    // Closed: ONE soft lash line, curving down when asleep/blinking, a happy arch where the squinting lids meet.
    float squintK = clamp((uUpperArch - 0.12) / 0.43, 0.0, 1.0);
    float meet = mix(-0.12 - 0.3 * x * x, 0.5 * (up + lo), squintK);
    float lash = abs(d.y - meet);
    if (closed && rim < uOpenA * 0.97) col *= mix(0.22, 1.0, smoothstep(0.012, 0.05, lash));
  } else {
    float aa = fwidth(ang) * 1.2;
    float iris = 1.0 - smoothstep(irisA - aa, irisA + aa, ang);
    vec3 sclera = vec3(0.97, 0.95, 0.99) * (0.86 + 0.14 * smoothstep(uOpenA, 0.2, rim));
    vec3 irisCol = mix(vec3(0.012, 0.008, 0.02), vec3(0.09, 0.05, 0.14), smoothstep(irisA * 0.55, irisA, ang));
    col = mix(sclera * diff, irisCol, iris);
    float lidShadow = smoothstep(0.22, 0.0, up - d.y);
    col *= 1.0 - 0.45 * lidShadow;
    vec3 h = normalize(l + v);
    col += vec3(1.0) * pow(max(dot(n, h), 0.0), 120.0) * 0.9;
    col += vec3(0.6, 0.62, 0.7) * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.25;
    float g1 = smoothstep(0.988, 0.994, dot(n, normalize(vec3(-0.42, 0.5, 0.76))));
    float g2 = smoothstep(0.9965, 0.998, dot(n, normalize(vec3(0.3, -0.36, 0.88))));
    col = mix(col, vec3(1.0), max(g1, g2 * 0.85) * step(d.y, up - 0.04));
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Before <opaque_fragment>: wrapped diffuse from the key light (plush softness: light bleeds past the terminator).
export const FRAGMENT_WRAP = /* glsl */`
  float bNL = dot(normal, normalize(uKeyView));
  outgoingLight += diffuseColor.rgb * uWrap * max(0.0, (bNL + 0.6) / 1.6 - max(bNL, 0.0)) * (1.0 - bMouthA);
`;

// Fur shells: the same deformed mesh pushed out along its normal, visible only near the silhouette (fresnel) and
// broken into strands by a texel hash, so the outline looks fuzzy like the illustration. Cheap: 1–3 layers by tier.
export const SHELL_VERTEX = /* glsl */`
uniform float uShell;
varying vec2 vUv; varying vec3 vViewN; varying vec3 vViewP;
${DEFORM_GLSL}
void main() {
  vUv = uv;
  ${DEFORM_MAIN}
  vec3 p = bP + objectNormal * uShell;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vViewP = mv.xyz; vViewN = normalize(normalMatrix * objectNormal);
  gl_Position = projectionMatrix * mv;
}
`;
export const SHELL_FRAGMENT = /* glsl */`
uniform sampler2D map; uniform float uLayer, uDensity; uniform vec3 uKeyView, uHsv; uniform float uTint;
varying vec2 vUv; varying vec3 vViewN; varying vec3 vViewP;
float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 sTint(vec3 c) {
  if (uTint < 0.5) return c;
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn;
  float h = d < 1e-5 ? 0.0 : mx == c.r ? mod((c.g - c.b) / d, 6.0) : mx == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  vec3 hsv = vec3(fract(h / 6.0 + uHsv.x), clamp((mx > 0.0 ? d / mx : 0.0) * uHsv.y, 0.0, 1.0), clamp(mx * uHsv.z, 0.0, 1.0));
  vec3 q = abs(fract(hsv.xxx + vec3(1.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return hsv.z * mix(vec3(1.0), clamp(q - 1.0, 0.0, 1.0), hsv.y);
}
void main() {
  vec3 n = normalize(vViewN), v = normalize(-vViewP);
  float edge = 1.0 - abs(dot(n, v));
  float strand = step(0.42 + 0.17 * uLayer, sHash(floor(vUv * uDensity)));
  float a = smoothstep(0.45, 0.95, edge) * strand * (0.85 - 0.25 * uLayer);
  if (a < 0.03) discard;
  vec3 albedo = sTint(texture2D(map, vUv).rgb);
  float light = 0.55 + 0.45 * max(0.0, (dot(n, normalize(uKeyView)) + 0.6) / 1.6) + 0.35 * edge;
  gl_FragColor = vec4(albedo * light, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
