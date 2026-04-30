import type { MarkerType } from '../shared/types';

export type ViewKind = 'list' | 'add' | 'edit';

export interface EditingPreset {
  id?: string;
  name: string;
  hex: string;
  startMarker: MarkerType;
  endMarker: MarkerType;
  defaultLabel: string;
  labelOnByDefault: boolean;
}

export interface ToastState {
  message: string;
  isError: boolean;
  id: number;
}
