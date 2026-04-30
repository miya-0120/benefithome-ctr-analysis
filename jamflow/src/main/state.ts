import type { Preset } from '@shared/types';

let _presets: Preset[] = [];
let _activePresetId: string | null = null;
let _isConnecting = false;

export function getPresets(): Preset[] {
  return _presets;
}

export function setPresets(presets: Preset[]): void {
  _presets = presets;
}

export function getActivePresetId(): string | null {
  return _activePresetId;
}

export function setActivePresetId(presetId: string | null): void {
  _activePresetId = presetId;
}

export function getActivePreset(): Preset | null {
  return _presets.find((preset) => preset.id === _activePresetId) ?? _presets[0] ?? null;
}

export function getIsConnecting(): boolean {
  return _isConnecting;
}

export function setIsConnecting(isConnecting: boolean): void {
  _isConnecting = isConnecting;
}
