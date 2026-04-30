/**
 * LineStyleService — PR 4 (Phase 2)
 *
 * Connector에 LineStyle 전체를 적용하고 결과를 field-level로 보고.
 * 기존 boolean 반환 setter들을 통합하되, "어떤 필드가 실패했는가"를 호출자가 알 수 있게 만듦.
 *
 * 가이드 §7.2 SSOT.
 */

import type { LineStyle } from '@shared/types';
import { setConnectorLabelColors, setConnectorLabelText } from './label';
import { setConnectorMarkerAndDash, setConnectorStrokeHex } from './connector-style-setters';

export type StyleField = 'hex' | 'startMarker' | 'endMarker' | 'dashPattern' | 'label' | 'labelColor';

export interface ApplyStyleError {
  field: StyleField;
  message: string;
  cause?: unknown;
}

export interface ApplyStyleResult {
  ok: boolean;
  applied: Partial<Record<StyleField, boolean>>;
  errors: ApplyStyleError[];
}

/**
 * Connector에 전체 LineStyle 적용. 각 setter 실패는 ApplyStyleResult로 추적.
 * 호출자는 result.ok로 전체 성공 여부, result.errors로 실패 필드 확인.
 */
export async function applyLineStyleToConnector(
  connector: ConnectorNode,
  style: LineStyle,
): Promise<ApplyStyleResult> {
  const result: ApplyStyleResult = { ok: true, applied: {}, errors: [] };

  const fail = (field: StyleField, message: string, cause?: unknown) => {
    result.ok = false;
    result.applied[field] = false;
    result.errors.push({ field, message, cause });
  };

  // hex (stroke color)
  try {
    if (setConnectorStrokeHex(connector, style.hex, 'LineStyleService')) {
      result.applied.hex = true;
    } else {
      fail('hex', 'stroke color setter returned false');
    }
  } catch (e) {
    fail('hex', 'stroke color setter threw', e);
  }

  // marker + dash (1 setter가 3 필드 처리)
  try {
    const markerOk = setConnectorMarkerAndDash(
      connector,
      {
        startMarker: style.startMarker,
        endMarker: style.endMarker,
        dashPattern: style.dashPattern,
      },
      'LineStyleService',
    );
    if (markerOk) {
      result.applied.startMarker = true;
      result.applied.endMarker = true;
      result.applied.dashPattern = true;
    } else {
      fail('startMarker', 'marker/dash setter returned false');
      fail('endMarker', 'marker/dash setter returned false');
      fail('dashPattern', 'marker/dash setter returned false');
    }
  } catch (e) {
    fail('startMarker', 'marker/dash setter threw', e);
    fail('endMarker', 'marker/dash setter threw', e);
    fail('dashPattern', 'marker/dash setter threw', e);
  }

  // label text (async — 폰트 로드 포함)
  try {
    const labelOk = await setConnectorLabelText(connector, style.label);
    if (labelOk) {
      result.applied.label = true;
    } else {
      fail('label', 'label text setter returned false');
    }
  } catch (e) {
    fail('label', 'label text setter threw', e);
  }

  // label colors
  try {
    setConnectorLabelColors(connector, style.hex);
    result.applied.labelColor = true;
  } catch (e) {
    fail('labelColor', 'label color setter threw', e);
  }

  return result;
}
