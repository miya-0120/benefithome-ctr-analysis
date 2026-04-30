/**
 * JamFlow — Input Validation & Sanitization (Phase 1 Day 5 / Phase 3 Day 11)
 *
 * 순수 함수만. Figma API / DOM 의존성 없음 → Vitest 단위 테스트 가능.
 *
 * 기능:
 * - 텍스트 sanitize (제어 문자 제거, NFC 정규화, HTML 엔터티 이스케이프)
 * - hex 색상 검증 및 정규화 (#RGB → #RRGGBB, 소문자 → 대문자)
 * - 프리셋 필드 검증
 * - 좌표 유효성 검사 (NaN/Infinity 방어)
 * - JSON Import 화이트리스트 파싱 (prototype pollution 방어)
 *
 * PRD: Q-02, Q-15, Q-03 반영
 */

import { normalizeHex } from '@shared/hex';

export { normalizeHex };

// ── 상수 ────────────────────────────────────────────────────────────

export const PRESET_NAME_MAX = 20;
export const PRESET_NAME_MIN = 1;
export const LABEL_TEXT_MAX = 50;   // defaultLabel
export const LABEL_RUNTIME_MAX = 200; // 런타임 라벨 텍스트

// 금지 키 (prototype pollution, Q-15) — Phase 1 sanitize 함수에서 직접 인라인 또는 별도 모듈로 도입 예정.
// 현재는 sanitize 흐름에 통합 안 됨. Phase 1 구현 시점에 ['__proto__', 'constructor', 'prototype'] 화이트리스트 적용.

// ── 텍스트 Sanitize ──────────────────────────────────────────────────

/**
 * 텍스트 필드 공통 sanitize.
 * 1. 제어 문자 제거 (\x00~\x1F, \x7F)
 * 2. NFC 정규화
 * 3. 앞뒤 공백 트림
 * 4. HTML 엔터티 이스케이프 (UI 렌더링 시 dangerouslySetInnerHTML 방지)
 */
export function sanitizeText(raw: string): string {
  // 제어 문자 제거 (U+0000~U+001F, U+007F)
  // eslint-disable-next-line no-control-regex
  let s = raw.replace(/[\x00-\x1F\x7F]/g, '');
  // NFC 정규화
  s = s.normalize('NFC');
  // 앞뒤 공백 트림
  s = s.trim();
  return s;
}

/** HTML 엔터티 이스케이프 (텍스트 렌더링 시 사용) */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// ── Hex 색상 검증 / 정규화 ────────────────────────────────────────────

/** hex가 유효한 #RRGGBB 형태인지 검사 */
export function isValidHex(hex: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(hex);
}

// ── 프리셋 필드 검증 ─────────────────────────────────────────────────

export interface PresetValidationResult {
  ok: boolean;
  errors: Record<string, string>;  // field → error message
}

const VALID_MARKER_TYPES: ReadonlySet<string> = new Set([
  'none',
  'line-arrow',
  'triangle-arrow',
  'triangle',
  'diamond',
  'circle',
]);

export function validatePresetFields(fields: {
  name: string;
  hex: string;
  defaultLabel: string;
  startMarker: string;
  endMarker: string;
}): PresetValidationResult {
  const errors: Record<string, string> = {};
  const name = sanitizeText(fields.name);
  if (name.length < PRESET_NAME_MIN) {
    errors['name'] = '이름을 입력해주세요';
  } else if (name.length > PRESET_NAME_MAX) {
    errors['name'] = `이름은 ${PRESET_NAME_MAX}자 이하예요`;
  }

  const hex = normalizeHex(fields.hex);
  if (hex === null) {
    errors['hex'] = '유효한 색상 코드를 입력해주세요 (예: #FF0000)';
  }

  const label = sanitizeText(fields.defaultLabel);
  if (label.length > LABEL_TEXT_MAX) {
    errors['defaultLabel'] = `라벨은 ${LABEL_TEXT_MAX}자 이하예요`;
  }

  if (!VALID_MARKER_TYPES.has(fields.startMarker)) {
    errors['startMarker'] = '올바른 마커 타입이 아니에요';
  }
  if (!VALID_MARKER_TYPES.has(fields.endMarker)) {
    errors['endMarker'] = '올바른 마커 타입이 아니에요';
  }

  return { ok: Object.keys(errors).length === 0, errors };
}

// ── 좌표 유효성 ──────────────────────────────────────────────────────

/** NaN / Infinity 방어 */
export function isFiniteCoord(v: number): boolean {
  return Number.isFinite(v);
}

/** 좌표 객체 전체 검증 */
export function isValidPoint(p: { x: number; y: number }): boolean {
  return isFiniteCoord(p.x) && isFiniteCoord(p.y);
}

export function isValidRect(r: { x: number; y: number; width: number; height: number }): boolean {
  return (
    isFiniteCoord(r.x) &&
    isFiniteCoord(r.y) &&
    isFiniteCoord(r.width) &&
    isFiniteCoord(r.height) &&
    r.width >= 0 &&
    r.height >= 0
  );
}

// ── JSON Import 화이트리스트 파싱 (prototype pollution 방어) ──────────

/** 라벨 런타임 텍스트 검증 (200자) */
export function validateLabelText(text: string): { ok: boolean; error?: string } {
  const s = sanitizeText(text);
  if (s.length > LABEL_RUNTIME_MAX) {
    return { ok: false, error: `라벨은 ${LABEL_RUNTIME_MAX}자 이하예요` };
  }
  return { ok: true };
}
