/**
 * A part of a character in its own HTML box, so the browser's compositor can move it (transform, opacity) without
 * recomputing or repainting anything: Chromium runs every animation inside an SVG on the main thread, but moves an
 * animated HTML element on its own (measured: 60 such layers ≈ 0.3 % of the main thread, the same inside SVG ≈ 11 %).
 *
 * Coordinates stay the drawing's own (the 100×100 grid, or the face's units): a layer covers `box` of its parent and,
 * when it draws, holds an SVG whose viewBox is that same box, so the shapes keep their exact geometry. `origin` is the
 * pivot of its transforms in the same units (what `transform-box: fill-box` gave inside the SVG).
 */
import { createContext, useContext, type CSSProperties, type ReactNode, type Ref } from "react";

export type Box = readonly [x: number, y: number, w: number, h: number];
export const GRID: Box = [0, 0, 100, 100];
const Frame = createContext<Box>(GRID);

const pc = (v: number) => `${+(v * 100).toFixed(3)}%`;

export interface LayerProps {
  /** The area it covers, in its parent's units (default: all of it). */
  box?: Box;
  /** The units its children use, if not those of `box` (the face: the box it covers on the body, in face units). */
  units?: Box;
  origin?: readonly [number, number];
  className?: string;
  style?: CSSProperties;
  /** Draw `children` as SVG in the box's coordinates; otherwise they are more layers. */
  draw?: boolean;
  nodeRef?: Ref<HTMLSpanElement>;
  children?: ReactNode;
}

export function Layer({ box, units, origin, className, style, draw = false, nodeRef, children }: LayerProps) {
  const frame = useContext(Frame);
  const b = box ?? frame;
  const own = units ?? b;
  const full = !box;
  const st: CSSProperties = full ? { ...style } : { left: pc((b[0] - frame[0]) / frame[2]), top: pc((b[1] - frame[1]) / frame[3]), width: pc(b[2] / frame[2]), height: pc(b[3] / frame[3]), ...style };
  if (origin) st.transformOrigin = `${pc((origin[0] - own[0]) / own[2])} ${pc((origin[1] - own[1]) / own[3])}`;
  return (
    <span ref={nodeRef} className={className ? `chr-l ${className}` : "chr-l"} style={st}>
      {draw ? (
        <svg viewBox={own.join(" ")} focusable="false" aria-hidden="true">{children}</svg>
      ) : (
        <Frame.Provider value={own}>{children}</Frame.Provider>
      )}
    </span>
  );
}
