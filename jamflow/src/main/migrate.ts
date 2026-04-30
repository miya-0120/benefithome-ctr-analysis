/**
 * JamFlow — Line Data Parser (v1.0.3)
 *
 * v0 / v1.0.0 마이그레이션 경로는 폐기됨 (CEO 결정 2026-04-24).
 * 이 파일은 pluginData JSON을 v1.1.0 `LineData`로 파싱하는 단일 책임.
 * 순수 함수. Figma API 의존 없음.
 */

import type { LineData, MarkerType } from '@shared/types';
import { normalizeHex } from '@shared/hex';

export interface ParsedLineData {
  lineData: LineData;
  migrated: boolean;
  legacyLabelNodeId: string | null;
}

const VALID_MARKERS: ReadonlySet<MarkerType> = new Set([
  'none',
  'line-arrow',
  'triangle-arrow',
  'triangle',
  'diamond',
  'circle',
]);

const VALID_DASH_PATTERNS: ReadonlySet<string> = new Set(['solid', 'dashed']);

function normalizeOverrideMarker(value: unknown): MarkerType | undefined {
  if (value === 'arrow') return 'line-arrow';
  if (typeof value === 'string' && VALID_MARKERS.has(value as MarkerType)) {
    return value as MarkerType;
  }
  return undefined;
}

/**
 * overrides 객체의 각 필드를 방어적으로 정규화한다.
 * - hex: normalizeHex 기준 #RRGGBB만 허용, 아니면 delete
 * - dashPattern: 'solid'|'dashed'만 허용, 아니면 delete
 * - label: string이면 그대로 유지, 아니면 delete
 * - startMarker/endMarker: normalizeOverrideMarker 통과 (legacy 'arrow' → 'line-arrow' 포함)
 * - overrides root가 non-object/null/array: overrides 제거 → undefined 반환
 * - 모든 필드 제거 후 empty overrides: undefined 반환
 */
export function normalizeLineDataOverrides(lineData: LineData): LineData {
  // PR-6: overrides root가 null / non-object / array면 제거
  if (
    !lineData.overrides
    || typeof lineData.overrides !== 'object'
    || Array.isArray(lineData.overrides)
  ) {
    if (lineData.overrides === undefined) return lineData;
    return { ...lineData, overrides: undefined };
  }

  const nextOverrides: NonNullable<LineData['overrides']> = { ...lineData.overrides };
  let changed = false;

  // startMarker / endMarker (legacy 'arrow' migration 보존)
  if ('startMarker' in nextOverrides) {
    const migrated = normalizeOverrideMarker(nextOverrides.startMarker);
    if (migrated === undefined) {
      delete nextOverrides.startMarker;
      changed = true;
    } else if (migrated !== nextOverrides.startMarker) {
      nextOverrides.startMarker = migrated;
      changed = true;
    }
  }

  if ('endMarker' in nextOverrides) {
    const migrated = normalizeOverrideMarker(nextOverrides.endMarker);
    if (migrated === undefined) {
      delete nextOverrides.endMarker;
      changed = true;
    } else if (migrated !== nextOverrides.endMarker) {
      nextOverrides.endMarker = migrated;
      changed = true;
    }
  }

  // PR-6: hex — normalizeHex 기준 valid #RRGGBB만 허용
  if ('hex' in nextOverrides) {
    const rawHex = nextOverrides.hex;
    if (typeof rawHex !== 'string') {
      delete nextOverrides.hex;
      changed = true;
    } else {
      const normalized = normalizeHex(rawHex);
      if (normalized === null) {
        delete nextOverrides.hex;
        changed = true;
      } else if (normalized !== rawHex) {
        nextOverrides.hex = normalized;
        changed = true;
      }
    }
  }

  // PR-6: dashPattern — 'solid' | 'dashed'만 허용
  if ('dashPattern' in nextOverrides) {
    if (!VALID_DASH_PATTERNS.has(nextOverrides.dashPattern as string)) {
      delete nextOverrides.dashPattern;
      changed = true;
    }
  }

  // PR-6: label — string이면 그대로 유지, 아니면 delete
  // (sanitizeText 적용은 migrateLegacyLineDataIfNeeded / handleConnectorPropertyChangeForLabel에서 담당)
  if ('label' in nextOverrides) {
    if (typeof nextOverrides.label !== 'string') {
      delete nextOverrides.label;
      changed = true;
    }
  }

  if (!changed) return lineData;

  // PR-6: 모든 known 필드가 제거되고 unknown 필드도 없으면 undefined로 collapse
  // (unknown 필드는 T-F8 계약: 그대로 통과)
  const hasAnyKey = Object.keys(nextOverrides).length > 0;
  return { ...lineData, overrides: hasAnyKey ? nextOverrides : undefined };
}

function normalizeLegacyLabelStorage(lineData: LineData): ParsedLineData {
  const legacyFromNodeIds = typeof lineData.nodeIds.label === 'string' && lineData.nodeIds.label.length > 0
    ? lineData.nodeIds.label
    : null;
  const legacyFromLabel = typeof lineData.label.nodeId === 'string' && lineData.label.nodeId.length > 0
    ? lineData.label.nodeId
    : null;
  const legacyLabelNodeId = legacyFromNodeIds ?? legacyFromLabel;

  const needsMigration = (
    legacyLabelNodeId !== null
    || lineData.label.nodeId !== null
    || lineData.nodeIds.label !== undefined
  );

  if (!needsMigration) {
    return { lineData, migrated: false, legacyLabelNodeId: null };
  }

  const migratedLineData: LineData = {
    ...lineData,
    nodeIds: { connector: lineData.nodeIds.connector },
    label: {
      ...lineData.label,
      nodeId: null,
    },
  };
  return {
    lineData: migratedLineData,
    migrated: true,
    legacyLabelNodeId,
  };
}

/** raw 데이터가 v1.1.0 LineData 스키마인지 확인. */
export function isV11LineData(raw: unknown): raw is LineData {
  if (typeof raw !== 'object' || raw === null) return false;
  const obj = raw as Record<string, unknown>;
  if (obj['pluginId'] !== 'jamflow') return false;
  if (obj['version'] !== '1.1.0') return false;
  if (obj['_complete'] !== true) return false;
  if (typeof obj['fromNodeId'] !== 'string') return false;
  if (typeof obj['toNodeId'] !== 'string') return false;

  const nodeIds = obj['nodeIds'];
  if (typeof nodeIds !== 'object' || nodeIds === null) return false;
  const ni = nodeIds as Record<string, unknown>;
  if (typeof ni['connector'] !== 'string') return false;

  // PR-6: presetId typeof string 검증
  if (typeof obj['presetId'] !== 'string') return false;

  // PR-6: label object 최소 검증
  const label = obj['label'];
  if (typeof label !== 'object' || label === null) return false;
  const lb = label as Record<string, unknown>;
  if (typeof lb['enabled'] !== 'boolean') return false;
  if (typeof lb['text'] !== 'string') return false;
  // label.nodeId는 strict null 강제 금지 — legacy migration 보호

  return true;
}

/**
 * pluginData JSON → LineData.
 * v1.1.0 스키마만 인식. 실패 시 null (호출부에서 무시).
 */
export function parseLineData(raw: string): ParsedLineData | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (isV11LineData(parsed)) {
    return normalizeLegacyLabelStorage(normalizeLineDataOverrides(parsed));
  }
  return null;
}
