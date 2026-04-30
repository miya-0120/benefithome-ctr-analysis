/**
 * ConnectorStyleSetters — PR-3a
 *
 * connect-controller ↔ line-style-service 직접 circular import 제거를 위해
 * 두 setter 함수와 ConnectorStyleWritable 타입을 분리 추출.
 *
 * 의존: @shared/types (MARKER_TO_STROKE_CAP), Figma API만. 모듈 상태 없음.
 */

import type { LineData } from '@shared/types';
import { MARKER_TO_STROKE_CAP } from '@shared/types';

type ConnectorStyleWritable = {
  connectorStartStrokeCap?: string;
  connectorEndStrokeCap?: string;
  dashPattern?: number[];
};

export function setConnectorStrokeHex(connector: ConnectorNode, hex: string, scope: string): boolean {
  try {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    connector.strokes = [{ type: 'SOLID', color: { r, g, b }, opacity: 1 }];
    return true;
  } catch (e) {
    console.error(`[JamFlow] ${scope}: stroke color setter failed`, e);
    return false;
  }
}

export function setConnectorMarkerAndDash(
  connector: ConnectorNode,
  style: Pick<NonNullable<LineData['overrides']>, 'startMarker' | 'endMarker' | 'dashPattern'>,
  scope: string,
): boolean {
  let ok = true;
  const writable = connector as unknown as ConnectorStyleWritable;

  if (style.startMarker !== undefined) {
    try {
      writable.connectorStartStrokeCap = MARKER_TO_STROKE_CAP[style.startMarker] ?? 'NONE';
    } catch (e) {
      ok = false;
      console.error(`[JamFlow] ${scope}: connectorStartStrokeCap failed`, e);
    }
  }
  if (style.endMarker !== undefined) {
    try {
      writable.connectorEndStrokeCap = MARKER_TO_STROKE_CAP[style.endMarker] ?? 'ARROW_LINES';
    } catch (e) {
      ok = false;
      console.error(`[JamFlow] ${scope}: connectorEndStrokeCap failed`, e);
    }
  }
  if (style.dashPattern !== undefined) {
    try {
      writable.dashPattern = style.dashPattern === 'dashed' ? [8, 8] : [];
    } catch (e) {
      ok = false;
      console.error(`[JamFlow] ${scope}: dashPattern setter failed`, e);
    }
  }

  return ok;
}
