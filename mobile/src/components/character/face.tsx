import { Circle, Ellipse, G, Path, Rect } from "react-native-svg";
import type { CharacterState } from "./model";

export const EYE_DX: Record<string, number> = { googly: 11.4, round: 13, oval: 12, wide: 14, dot: 12, sleepy: 13, visor: 11 };
const PUPIL = "#1b1d21";

export function Eyes({ style, state, feat, closed }: { style: string; state: CharacterState; feat: string; closed: boolean }) {
  const dx = EYE_DX[style] ?? 12;
  if (closed) return <G>{[-dx, dx].map((x) => <Path key={x} d={`M${x - 5.5} 1 Q${x} ${state === "happy" ? -4 : 5} ${x + 5.5} 1`} fill="none" stroke={style === "visor" ? "#cfe6ff" : feat} strokeWidth={2.6} strokeLinecap="round" />)}</G>;
  if (style === "visor") {
    return (
      <G>
        <Rect x="-25" y="-7.5" width="50" height="15" rx="7.5" fill="#17191d" />
        {[-dx, dx].map((x) => <Rect key={x} x={x - 4.6} y="-2.6" width="9.2" height="5.2" rx="2.6" fill="#cfe6ff" />)}
      </G>
    );
  }
  return (
    <G>
      {[-dx, dx].map((x) => (
        <G key={x} x={x}>
          {style === "dot" ? (
            <Ellipse rx="3.7" ry="4.7" fill={feat} />
          ) : style === "oval" ? (
            <G><Ellipse rx="6.6" ry="9.4" fill="#fff" /><Ellipse rx="3.6" ry="4.9" fill={PUPIL} /><Circle cx="-1.2" cy="-2" r="1.3" fill="#fff" /></G>
          ) : (
            <G>
              <Circle r={style === "googly" ? 10.8 : style === "wide" ? 10.4 : 8.5} fill="#fff" stroke="rgba(0,0,0,0.14)" strokeWidth={0.8} />
              <Circle cy={style === "sleepy" ? 2 : state === "thinking" ? -2 : 0} cx={state === "thinking" ? 2 : 0} r={style === "googly" ? 5.3 : style === "wide" ? 3.9 : 4.4} fill={PUPIL} />
              <Circle cx="-1.7" cy="-1.9" r="1.4" fill="#fff" />
              {style === "sleepy" && <Path d="M-9.4 -0.6 A9.4 9.4 0 0 1 9.4 -0.6 Z" fill="currentColor" />}
            </G>
          )}
        </G>
      ))}
    </G>
  );
}

export function Mouth({ state, feat }: { state: CharacterState; feat: string }) {
  if (state === "speaking" || state === "euphoric") return <G><Ellipse cy="15" rx={state === "euphoric" ? 8 : 4.5} ry={state === "euphoric" ? 7 : 5} fill={feat} /><Ellipse cy="18" rx="3" ry="1.5" fill="#ff8fa3" /></G>;
  if (state === "happy") return <Path d="M-7 11.5 Q0 21 7 11.5 Z" fill={feat} />;
  if (state === "sleeping") return <Ellipse cy="14" rx="1.7" ry="1.3" fill={feat} />;
  if (state === "thinking") return <Ellipse cx="3" cy="13.5" rx="2.2" ry="2.6" fill={feat} />;
  if (state === "working") return <Path d="M-3.6 13 Q0 14.6 3.6 13" fill="none" stroke={feat} strokeWidth={2.5} strokeLinecap="round" />;
  if (state === "waiting") return <Path d="M-4.4 14 H4.4" fill="none" stroke={feat} strokeWidth={2.5} strokeLinecap="round" />;
  return <Path d="M-5 12.6 Q0 16.6 5 12.6" fill="none" stroke={feat} strokeWidth={2.5} strokeLinecap="round" />;
}
