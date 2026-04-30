/**
 * JamFlow — Main Constants
 * Phase 0 기존 상수 + Phase 1 Day 2 확장
 *
 * code-reviewer 반영 (v1.1):
 * - FONT_CANDIDATES: satisfies 어노테이션 추가 (Figma FontName 구조 검증)
 */

import { version as PACKAGE_VERSION } from '../../package.json';

declare const __PLUGIN_VERSION__: string;

export const PLUGIN_VERSION =
  typeof __PLUGIN_VERSION__ === 'undefined' ? PACKAGE_VERSION : __PLUGIN_VERSION__;
export const PLUGIN_DATA_KEY = 'jamflow';
export const PLUGIN_ID = 'jamflow';

// Line defaults (PRD 6.2.4)
export const LINE_STROKE_WIDTH = 3;
export const LINE_CORNER_RADIUS = 8;

// Label defaults (PRD 6.4.1)
export const LABEL_FONT_SIZE = 19;
// PRD 6.4.1: 상하(top/bottom) 10px, 좌우(left/right) 12px
export const LABEL_PADDING_TB = 10;  // top/bottom
export const LABEL_PADDING_LR = 12;  // left/right
// backlog: 이전 이름 호환 alias (Phase 3에서 제거 예정)
export const LABEL_PADDING_H = 10;
export const LABEL_PADDING_V = 12;
export const LABEL_CORNER_RADIUS = 8;
export const LABEL_COLOR = '#FFFFFF';
export const LABEL_MAX_LENGTH = 200;

// Handle styles (PRD 7.4)
export const HANDLE_ANCHOR_SIZE = 12;
export const HANDLE_MID_W = 4;
export const HANDLE_MID_H = 12;
export const HANDLE_BLUE = '#0D99FF';
export const HANDLE_WHITE = '#FFFFFF';

// Marker sizes (PRD 6.3.1)
export const MARKER_SIZE = 12;

// Debounce (PRD 6.7.2)
export const SELECTION_DEBOUNCE_MS = 150;

// pluginData limits (PRD 8.4)
export const PLUGIN_DATA_WARN_KB = 90;
export const WAYPOINT_MAX = 50;

// ── 색상 팔레트 (PRD Part 9.1 시드 + 추가 확장) ─────────────────────

/**
 * JamFlow 내장 색상 팔레트.
 * UI 컬러피커에서 기본 선택지로 노출.
 * hex는 모두 대문자 #RRGGBB.
 */
export const COLOR_PALETTE = {
  /** 기본 (회색) — builtin:default */
  GRAY:        '#888888',
  /** 긍정/Yes (초록) — builtin:yes */
  GREEN:       '#079171',
  /** 부정/No (빨강) — builtin:no */
  RED:         '#FA342C',
  /** 정보/링크 (파랑) */
  BLUE:        '#0D99FF',
  /** 경고 (주황) */
  ORANGE:      '#FF6B00',
  /** 보조 (보라) */
  PURPLE:      '#8B5CF6',
  /** 밝은 회색 (비활성) */
  LIGHT_GRAY:  '#BBBBBB',
  /** 어두운 회색 (구분선) */
  DARK_GRAY:   '#555555',
} as const;

export type ColorPaletteKey = keyof typeof COLOR_PALETTE;

// ── 마커 프리셋 정의 (PRD 6.3.1) ────────────────────────────────────

/**
 * 마커 4종 기본 선택지 (PRD 6.3.1 기준).
 * label: UI 표시용, value: MarkerType.
 *
 * 마지막 2개 (both/end 복합)는 UI 편의용이며
 * Phase 2에서 startMarker/endMarker 분리 설계로 정리 예정.
 */
export const MARKER_PRESETS = [
  { label: '없음', value: 'none' },
  { label: '라인 화살표', value: 'line-arrow' },
  { label: '삼각 화살표', value: 'triangle-arrow' },
  { label: '삼각형', value: 'triangle' },
  { label: '다이아', value: 'diamond' },
  { label: '원', value: 'circle' },
  /** 양 끝 line-arrow 조합 — 편의용 */
  { label: '← →', value: 'line-arrow', both: true },
  /** 시작 circle + 끝 line-arrow 조합 — 편의용 */
  { label: '○ →', value: 'circle', end: 'line-arrow' },
] as const;

// ── Stroke weight 프리셋 ─────────────────────────────────────────────

/** 선택 가능한 선 두께 (px). PRD 기본값 = 3. */
export const STROKE_WEIGHT_PRESETS = [1, 2, 3, 4] as const;

export type StrokeWeightPreset = typeof STROKE_WEIGHT_PRESETS[number];

/** Phase 1 기본 선 두께 */
export const DEFAULT_STROKE_WEIGHT: StrokeWeightPreset = 3;

// ── 마커 크기 (선 두께별 대응) ───────────────────────────────────────

/**
 * 마커 크기 룩업 테이블.
 * 선 두께 3px 기준 12px — PRD 6.3.1.
 * v1.0 단순화: 모든 weight에서 동일 크기(12px) 사용.
 * Phase 2에서 비례 크기로 변경 예정.
 */
export const MARKER_SIZE_BY_WEIGHT: Record<StrokeWeightPreset, number> = {
  1: 12,
  2: 12,
  3: 12,
  4: 12,
} as const;

// ── 라벨 오프셋 (PRD 6.4.1) ─────────────────────────────────────────

/** 가로선 기준 라벨 오프셋 (px) */
export const LABEL_OFFSET_HORIZONTAL = 80;
/** 세로선 기준 라벨 오프셋 (px) */
export const LABEL_OFFSET_VERTICAL = 40;

// ── 폰트 Fallback 체인 (PRD 17.4) ───────────────────────────────────

/**
 * Apple SD Gothic Neo → SF Pro Display → Inter (Figma 내장)
 * PRD 17.4 / Q-06
 *
 * `satisfies` 어노테이션: Figma FontName 구조({family, style})와
 * 일치하는지 컴파일 타임 검증. as const와 함께 사용 가능 (TS 4.9+).
 */
export const FONT_CANDIDATES = [
  { family: 'Apple SD Gothic Neo', style: 'Bold' },
  { family: 'SF Pro Display',      style: 'Bold' },
  { family: 'Inter',               style: 'Bold' },
] as const satisfies readonly { family: string; style: string }[];

// ── Plugin 식별자 (storage.ts / marker.ts 공통) ──────────────────────

/** clientStorage 키 접두사 */
export const STORAGE_PREFIX = 'jamflow' as const;

/** pluginData 마커 식별 값 (MarkerKind 구분용) */
export const MARKER_PLUGIN_DATA_START = 'start' as const;
export const MARKER_PLUGIN_DATA_END   = 'end'   as const;

// ── v1.0.3 Seed System (PRD 6.2 재작성) ──────────────────────────────

/**
 * Seed Connector 보관용 전용 페이지 이름.
 * 언더스코어 2개 접두 = 사용자가 자가 설명으로 인식할 수 있는 방어 표식.
 */
export const SEED_PAGE_NAME = '__jamflow_seeds' as const;

/**
 * Seed + Frame Clone 방식 활성 스위치.
 *
 * - `false`: 기존 Vector 직접 그리기 경로 사용 (plugin-main의 `_handleConnectFrames` 구버전)
 * - `true`: v1.0.3 Seed+Clone 경로 사용 (createLineFromSeed)
 *
 * 2026-04-24: Phase C S7 E2E 검증 위해 `true`로 활성화.
 * 검증 실패 시 `false`로 롤백.
 *
 * 주의: 이 flag 자체는 영구 유지 (Figma가 향후 Frame clone 우회를
 * 차단할 경우 롤백 스위치로 사용).
 */
export const JAMFLOW_USE_SEED_CLONE = true;

// ── 피그잼 Connector 실측값 (Seed 경로 전용) ─────────────────────────
// PRD v1.0.3 "선 CSS 피그잼 기본 승계" 결정 반영.
// 기존 LINE_STROKE_WIDTH(3) / LINE_CORNER_RADIUS(8) 상수는 Vector 경로 전용.
// Seed 경로에서 사용하는 값은 아래 SEED_* 상수.

/** Seed 경로: 선 두께 (피그잼 실측 4px) */
export const SEED_LINE_STROKE_WIDTH = 4;
/** Seed 경로: 꺾임 둥글기 (피그잼 실측 24px) */
export const SEED_LINE_CORNER_RADIUS = 24;
/** Seed 경로: strokeJoin (피그잼 실측 BEVEL) */
export const SEED_LINE_STROKE_JOIN = 'BEVEL' as const;
/** Seed 경로: strokeAlign (피그잼 실측 CENTER) */
export const SEED_LINE_STROKE_ALIGN = 'CENTER' as const;
/** Seed 경로: 라벨 폰트 크기 (CEO 결정 18px) */
export const SEED_LABEL_FONT_SIZE = 18;
/** Seed 경로: 기본 default 프리셋 색 (피그잼 실측 #757575) */
export const SEED_DEFAULT_PRESET_COLOR = '#757575' as const;

/**
 * `documentchange` 이벤트에서 paste 감지 debounce (ms).
 * paste 순간 대량 노드 생성되므로 짧은 debounce 후 한 번만 처리.
 */
export const SEED_PASTE_DETECT_DEBOUNCE_MS = 200;

// ── P0-6: Stale scan 한도 (capped DFS) ──────────────────────────────────────

/**
 * 스테일 스캔 시 방문할 최대 노드 수.
 *
 * 근거:
 * - Figma 대형 파일 평균 노드 수 ~5만 (내부 기준)
 * - JS single-thread에서 2만 노드 순회 ≈ 20~40ms (동기 루프)
 * - 20,000으로 설정하면 대부분 문서를 커버하면서 freeze 위험 없음
 * - all-pages maintenance 경로는 이 한도를 페이지당 적용 (별도 관리)
 *
 * 한도 초과 시 scanStaleLines는 truncated: true + console.warn 발생.
 * UI에는 'stale-lines-truncated' 메시지로 알림.
 */
export const SCAN_MAX_VISITED_NODES = 20_000;

/**
 * 스테일 스캔 시 처리할 최대 connector 수.
 *
 * 근거:
 * - connector 2,000개 초과 시 Pass A(async getNodeByIdSafe) 호출도 많아짐
 * - 2,000 × async 조회 = 최대 수 초 소요 가능 → UI freeze
 * - 실용 상한으로 2,000 설정. 실제 JamFlow 사용 패턴에서 초과 사례 없음
 */
export const SCAN_MAX_CONNECTORS = 2_000;
