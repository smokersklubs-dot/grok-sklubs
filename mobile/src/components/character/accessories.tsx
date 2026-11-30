import { Circle, Ellipse, G, Path, Rect } from "react-native-svg";
import type { ShapeDef } from "./shapes";
import { mix } from "./model";

export function AccessoryArt({ kind, shape, front, accent, shade }: { kind: string; shape: ShapeDef; front: boolean; accent: string; shade: string }) {
  const { top, fy, hw, bow, pointy, s } = shape;
  switch (kind) {
    case "antenna":
      return front ? (
        <G>
          <Path d={`M50 ${top + 4} V${top - 8}`} stroke={shade} strokeWidth="3" strokeLinecap="round" />
          <Circle cx="50" cy={top - 11.5} r="7" fill={accent} opacity="0.3" />
          <Circle cx="50" cy={top - 11.5} r="4" fill={accent} />
        </G>
      ) : null;
    case "sprout":
      return front ? (
        <G>
          <Path d={`M50 ${top + 4} Q49 ${top - 2} 50 ${top - 7}`} fill="none" stroke="#3f8f3a" strokeWidth="2.6" strokeLinecap="round" />
          <Path d={`M50 ${top - 6} C46 ${top - 13} 38 ${top - 14} 35 ${top - 10} C39 ${top - 5} 46 ${top - 4} 50 ${top - 6} Z`} fill="#6cc04a" stroke="#3f8f3a" strokeWidth="1.2" strokeLinejoin="round" />
          <Path d={`M50 ${top - 7} C53 ${top - 16} 62 ${top - 18} 66 ${top - 14} C62 ${top - 8} 55 ${top - 6} 50 ${top - 7} Z`} fill="#86d65e" stroke="#3f8f3a" strokeWidth="1.2" strokeLinejoin="round" />
        </G>
      ) : null;
    case "bow":
      return front ? (
        <G transform={`translate(${bow[0]} ${bow[1]}) rotate(-24) scale(1.2)`} fill={accent} stroke="rgba(0,0,0,0.18)" strokeWidth="1" strokeLinejoin="round">
          <Path d="M0 0 C-4 -8 -13 -8.5 -13 0 C-13 8.5 -4 8 0 0 Z" />
          <Path d="M0 0 C4 -8 13 -8.5 13 0 C13 8.5 4 8 0 0 Z" />
          <Path d="M-2 2 L-6 10 L-2.5 9 L0 3 M2 2 L6 10 L2.5 9 L0 3" />
          <Circle r="3.3" />
        </G>
      ) : null;
    case "cap": {
      if (!front) return null;
      const k = pointy ? 0.95 : 1.3;
      const base = top + (pointy ? 7 : 13);
      return (
        <G transform={`translate(50 ${base}) scale(${k})`}>
          <Path d="M-19 0 C-19 -21 19 -21 19 0 Z" fill={accent} stroke="rgba(0,0,0,0.2)" strokeWidth="1" />
          <Path d="M-6 -16 Q0 -8 0 0 M6 -16 Q2 -8 2 0" fill="none" stroke="rgba(0,0,0,0.12)" strokeWidth="1" />
          <Path d="M8 -1 Q22 -5 30 0.5 Q22 3.5 8 2 Z" fill={mix(accent, "#3a2a20", 0.72)} stroke="rgba(0,0,0,0.25)" strokeWidth="1" strokeLinejoin="round" />
          <Circle cy="-15.6" r="2.4" fill={mix(accent, "#3a2a20", 0.72)} stroke="rgba(0,0,0,0.2)" strokeWidth="0.8" />
        </G>
      );
    }
    case "halo":
      return front ? (
        <G>
          <Ellipse cx="50" cy={top - 9} rx="17" ry="4.6" fill="none" stroke="#ffd45c" strokeWidth="6" opacity="0.25" />
          <Ellipse cx="50" cy={top - 9} rx="17" ry="4.6" fill="none" stroke="#f5c22e" strokeWidth="2.8" />
        </G>
      ) : null;
    case "headset": {
      const x1 = 50 - hw;
      const x2 = 50 + hw;
      const dark = "#30333a";
      if (!front) {
        return <Path d={`M${x1} ${fy - 4} C${x1} ${top - 14} ${x2} ${top - 14} ${x2} ${fy - 4}`} fill="none" stroke={dark} strokeWidth="3.6" strokeLinecap="round" />;
      }
      const my = fy + 14 * s;
      return (
        <G>
          <Path d={`M${x1 + 1} ${fy + 6} Q${x1 + 3} ${my + 6} ${50 - 10 * s} ${my + 1}`} fill="none" stroke={dark} strokeWidth="2.2" strokeLinecap="round" />
          <Circle cx={50 - 10 * s} cy={my + 1} r="2.8" fill={dark} />
          <Circle cx={50 - 10 * s} cy={my + 1} r="1.1" fill={accent} />
          {[x1, x2].map((x) => (
            <G key={x}>
              <Rect x={x - 5} y={fy - 10} width="10" height="18" rx="4.6" fill={dark} />
              <Rect x={x - 2.2} y={fy - 6} width="4.4" height="10" rx="2.2" fill={accent} opacity="0.9" />
            </G>
          ))}
        </G>
      );
    }
    default:
      return null;
  }
}
