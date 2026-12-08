export type PlushAccessorySlot = 'head' | 'face' | 'left' | 'right' | 'back';
export type AccessoryVector = readonly [number, number, number];

export interface PlushAccessoryDeclaration {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly shapeId: '01';
  readonly slot: PlushAccessorySlot;
  readonly transform: Readonly<{
    position: AccessoryVector;
    rotation: AccessoryVector;
    scale: AccessoryVector;
  }>;
  readonly preserveFace: true;
}

export const PLUSH_ACCESSORY_SLOTS: readonly PlushAccessorySlot[];
export const BOULE_ATTACHMENT_CONTRACT: Readonly<{
  schemaVersion: 1;
  shapeId: '01';
  slots: readonly PlushAccessorySlot[];
  mustKeepVisible: readonly ['left-eye', 'right-eye', 'mouth'];
  accessoriesEnabled: false;
}>;
export function validateAccessoryDeclaration(value: unknown): PlushAccessoryDeclaration;
export function validateAccessorySet(value: unknown): readonly PlushAccessoryDeclaration[];
