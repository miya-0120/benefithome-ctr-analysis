/**
 * Line style domain — PR 3 (Phase 1)
 *
 * Preset과 LineOverrides의 의미 경계를 명확히 분리.
 * "parent preset 값으로 되돌리면 override key가 사라진다"는 계약을 helper에서 보장.
 *
 * 가이드 §6.2 SSOT.
 */

import type { Preset, MarkerType, DashPattern } from '../types';

export interface LineStyle {
  hex: string;
  startMarker: MarkerType;
  endMarker: MarkerType;
  dashPattern: DashPattern;
  label: string;
}

export interface LineOverrides {
  hex?: string;
  startMarker?: MarkerType;
  endMarker?: MarkerType;
  dashPattern?: DashPattern;
  label?: string;
}

/** Preset → LineStyle (1:1 매핑. defaultLabel을 label에 사상). */
export function presetToLineStyle(preset: Preset): LineStyle {
  return {
    hex: preset.hex,
    startMarker: preset.startMarker,
    endMarker: preset.endMarker,
    dashPattern: preset.dashPattern,
    label: preset.defaultLabel,
  };
}

/**
 * parent preset + overrides → 최종 LineStyle.
 * overrides의 각 필드가 undefined면 parent 값 사용.
 */
export function resolveLineStyle(parent: Preset, overrides?: LineOverrides): LineStyle {
  const base = presetToLineStyle(parent);
  return {
    ...base,
    ...(overrides?.hex !== undefined ? { hex: overrides.hex } : {}),
    ...(overrides?.startMarker !== undefined ? { startMarker: overrides.startMarker } : {}),
    ...(overrides?.endMarker !== undefined ? { endMarker: overrides.endMarker } : {}),
    ...(overrides?.dashPattern !== undefined ? { dashPattern: overrides.dashPattern } : {}),
    ...(overrides?.label !== undefined ? { label: overrides.label } : {}),
  };
}

/**
 * parent preset + 최종 LineStyle → 차이만 담은 LineOverrides.
 * parent 값과 같은 필드는 overrides에서 제외.
 *
 * 이게 replace 모델의 핵심: 사용자가 parent 값으로 되돌리면 자연스럽게 key가 사라짐.
 */
export function deriveLineOverrides(parent: Preset, next: LineStyle): LineOverrides {
  const base = presetToLineStyle(parent);
  const overrides: LineOverrides = {};
  if (next.hex !== base.hex) overrides.hex = next.hex;
  if (next.startMarker !== base.startMarker) overrides.startMarker = next.startMarker;
  if (next.endMarker !== base.endMarker) overrides.endMarker = next.endMarker;
  if (next.dashPattern !== base.dashPattern) overrides.dashPattern = next.dashPattern;
  if (next.label !== base.label) overrides.label = next.label;
  return overrides;
}

/** 모든 필드가 undefined이거나 객체 자체가 undefined면 true. */
export function isEmptyLineOverrides(overrides: LineOverrides | undefined): boolean {
  if (!overrides) return true;
  return overrides.hex === undefined
    && overrides.startMarker === undefined
    && overrides.endMarker === undefined
    && overrides.dashPattern === undefined
    && overrides.label === undefined;
}

/**
 * 시각 스타일(색·마커·대시) override만 검사. label은 별도 영역.
 * preset chip active 판단 기준 (가이드 §6.6).
 */
export function hasVisualStyleOverrides(overrides?: LineOverrides): boolean {
  return Boolean(
    overrides?.hex !== undefined
      || overrides?.startMarker !== undefined
      || overrides?.endMarker !== undefined
      || overrides?.dashPattern !== undefined,
  );
}

/** label 단독 override 여부. badge 표시 판단용. */
export function hasLabelOverride(overrides?: LineOverrides): boolean {
  return overrides?.label !== undefined;
}
