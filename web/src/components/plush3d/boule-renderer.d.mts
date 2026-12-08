export type BouleAngle = 'front' | 'threeQuarter' | 'side' | 'back';
export interface BouleOptions {
  colorId?: string;
  state?: string;
  level?: number;
  reducedMotion?: boolean;
  paused?: boolean;
  angle?: BouleAngle;
  /** 'procedural' (default): the original sculpted pilot; 'glb': the optimised Tripo model, animated. */
  asset?: 'procedural' | 'glb';
  /** GLB level of detail; 'auto' follows the device (coarse pointer or narrow screen: mobile). */
  /** 'ultra' (8K colour, not versioned) is only used when asked for and the GPU allows 8K textures. */
  quality?: 'auto' | 'mobile' | 'desktop' | 'ultra';
  glbUrl?: string;
  onReady?: () => void;
  onError?: (error: Error) => void;
}
export interface BouleDiagnostics {
  ready: boolean;
  frames: number;
  mode: 'error' | 'disposed' | 'paused' | 'reduced-motion' | 'suspended' | 'animated';
  lod: 'compact' | 'detailed';
  asset: 'procedural' | 'glb';
  tier: 'procedural' | 'mobile' | 'desktop' | 'ultra';
  furShells: number;
  fps: number;
  loadMs: number;
  triangles: number;
  furStrands: number;
  anchors: string[];
  disposed: boolean;
  colorId: string;
  angle: BouleAngle;
  state: string;
  voiceLevel: number;
  gaze: number[];
  canvasCount: number;
}
export interface BouleRenderer {
  update(options: Partial<BouleOptions>): void;
  poke(): void;
  trigger(kind: 'wave' | 'hop'): void;
  /** Fixed-step frame for reproducible captures; no argument returns to the live loop. */
  step(dt?: number): boolean;
  dispose(): void;
  getDiagnostics(): BouleDiagnostics;
}
export function createBouleRenderer(host: HTMLElement, options?: BouleOptions): BouleRenderer;
