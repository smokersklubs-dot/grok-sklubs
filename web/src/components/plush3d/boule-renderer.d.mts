export type BouleAngle = 'front' | 'threeQuarter' | 'side' | 'back';
export interface BouleOptions {
  colorId?: string;
  state?: string;
  level?: number;
  reducedMotion?: boolean;
  paused?: boolean;
  angle?: BouleAngle;
  onReady?: () => void;
  onError?: (error: Error) => void;
}
export interface BouleDiagnostics {
  ready: boolean;
  frames: number;
  mode: 'error' | 'disposed' | 'paused' | 'reduced-motion' | 'suspended' | 'animated';
  lod: 'compact' | 'detailed';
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
  dispose(): void;
  getDiagnostics(): BouleDiagnostics;
}
export function createBouleRenderer(host: HTMLElement, options?: BouleOptions): BouleRenderer;
