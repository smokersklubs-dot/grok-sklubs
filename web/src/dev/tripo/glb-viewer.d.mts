export interface GlbInfo { meshes: number; triangles: number; size: number[] }
export interface GlbViewer { setYaw(value: number): void; setAuto(on: boolean): void; dispose(): void }
export function createGlbViewer(host: HTMLElement, options: { url: string; reducedMotion?: boolean; onInfo?: (info: GlbInfo) => void; onError?: (error: Error) => void }): GlbViewer;
