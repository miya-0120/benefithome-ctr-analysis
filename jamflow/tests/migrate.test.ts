import { describe, expect, it } from 'vitest';
import { parseLineData, isV11LineData, normalizeLineDataOverrides } from '../src/main/migrate';
import type { LineData } from '../src/shared/types';

function baseLineData(): LineData {
  return {
    pluginId: 'jamflow',
    version: '1.1.0',
    _complete: true,
    presetId: 'default',
    fromNodeId: 'from-1',
    toNodeId: 'to-1',
    label: {
      enabled: false,
      text: '',
      nodeId: null,
    },
    nodeIds: {
      connector: 'connector-1',
      label: null,
    },
  };
}

// ── T-F1: malformed JSON ─────────────────────────────────────────────
describe('T-F1: malformed JSON returns null', () => {
  it('returns null for malformed JSON', () => {
    expect(parseLineData('{')).toBeNull();
    expect(parseLineData('')).toBeNull();
    expect(parseLineData('null')).toBeNull();
    expect(parseLineData('"string"')).toBeNull();
  });
});

// ── T-F2: presetId / label 구조 검증 ──────────────────────────────────
describe('T-F2: presetId and label structure validation', () => {
  it('rejects missing presetId', () => {
    const { presetId: _unused, ...rest } = baseLineData();
    const raw = JSON.stringify(rest);
    expect(parseLineData(raw)).toBeNull();
  });

  it('rejects non-string presetId (number)', () => {
    const raw = JSON.stringify({ ...baseLineData(), presetId: 42 });
    expect(parseLineData(raw)).toBeNull();
  });

  it('rejects non-string presetId (null)', () => {
    const raw = JSON.stringify({ ...baseLineData(), presetId: null });
    expect(parseLineData(raw)).toBeNull();
  });

  it('rejects missing label field', () => {
    const { label: _unused, ...rest } = baseLineData();
    const raw = JSON.stringify(rest);
    expect(parseLineData(raw)).toBeNull();
  });

  it('rejects label.enabled being non-boolean (string)', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      label: { enabled: 'yes', text: '', nodeId: null },
    });
    expect(parseLineData(raw)).toBeNull();
  });

  it('rejects label.text being non-string (number)', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      label: { enabled: false, text: 123, nodeId: null },
    });
    expect(parseLineData(raw)).toBeNull();
  });

  it('accepts valid label structure', () => {
    const raw = JSON.stringify(baseLineData());
    expect(parseLineData(raw)).not.toBeNull();
  });

  // label.nodeId는 legacy migration 보호 — strict null 강제 금지
  it('accepts label.nodeId as a non-null string (legacy)', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      label: { enabled: false, text: '', nodeId: 'legacy-node-id' },
    });
    expect(parseLineData(raw)).not.toBeNull();
  });
});

// ── T-F3: invalid marker delete (기존 회귀) ───────────────────────────
describe('T-F3: invalid marker delete', () => {
  it('drops invalid override marker values', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: {
        startMarker: 'invalid-marker',
        endMarker: 'diamond',
      },
    });

    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.startMarker).toBeUndefined();
    expect(parsed?.lineData.overrides?.endMarker).toBe('diamond');
  });
});

// ── T-F4: invalid dashPattern delete ─────────────────────────────────
describe('T-F4: invalid dashPattern delete', () => {
  it('deletes invalid dashPattern value', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { dashPattern: 'dotted' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.dashPattern).toBeUndefined();
  });

  it('retains valid dashPattern: solid', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { dashPattern: 'solid' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.dashPattern).toBe('solid');
  });

  it('retains valid dashPattern: dashed', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { dashPattern: 'dashed' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.dashPattern).toBe('dashed');
  });
});

// ── T-F5: invalid hex delete / valid hex normalize ────────────────────
describe('T-F5: hex validation in overrides', () => {
  it('deletes invalid hex from overrides', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { hex: 'not-a-color' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBeUndefined();
  });

  it('deletes partial hex (only 3 raw chars without #)', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { hex: 'GGGGGG' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBeUndefined();
  });

  it('retains valid #RRGGBB hex unchanged', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { hex: '#FF0000' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBe('#FF0000');
  });

  it('normalizes lowercase hex to uppercase #RRGGBB', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { hex: '#ff0000' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBe('#FF0000');
  });

  it('normalizes 3-digit shorthand #RGB to #RRGGBB', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { hex: '#F0A' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBe('#FF00AA');
  });

  it('deletes non-string hex (number)', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: { hex: 0xff0000 },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBeUndefined();
  });
});

// ── T-F6: legacy 회귀 — arrow marker + label.nodeId ──────────────────
describe('T-F6: legacy migration preserved', () => {
  it('migrates legacy arrow override marker to line-arrow', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: {
        startMarker: 'arrow',
        endMarker: 'arrow',
      },
    });

    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.startMarker).toBe('line-arrow');
    expect(parsed?.lineData.overrides?.endMarker).toBe('line-arrow');
  });

  it('preserves label.nodeId legacy storage for migration (not forced null)', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      label: { enabled: false, text: 'hello', nodeId: 'legacy-label-node' },
      nodeIds: { connector: 'connector-1' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    // normalizeLegacyLabelStorage should detect and set migrated = true
    expect(parsed?.migrated).toBe(true);
    expect(parsed?.legacyLabelNodeId).toBe('legacy-label-node');
    // lineData.label.nodeId should be null after migration
    expect(parsed?.lineData.label.nodeId).toBeNull();
  });

  it('preserves nodeIds.label legacy storage for migration', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      nodeIds: { connector: 'connector-1', label: 'legacy-label-node-2' },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.migrated).toBe(true);
    expect(parsed?.legacyLabelNodeId).toBe('legacy-label-node-2');
  });
});

// ── T-F7: valid v1.1.0 normal parse ──────────────────────────────────
describe('T-F7: valid v1.1.0 data parses correctly', () => {
  it('parses clean base line data', () => {
    const raw = JSON.stringify(baseLineData());
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.presetId).toBe('default');
    // nodeIds.label: null in baseLineData triggers legacy migration path (existing behavior)
    expect(parsed?.migrated).toBe(true);
  });

  it('parses line data with valid overrides', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: {
        hex: '#00FF00',
        startMarker: 'line-arrow',
        endMarker: 'none',
        dashPattern: 'dashed',
        label: 'my label',
      },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBe('#00FF00');
    expect(parsed?.lineData.overrides?.startMarker).toBe('line-arrow');
    expect(parsed?.lineData.overrides?.endMarker).toBe('none');
    expect(parsed?.lineData.overrides?.dashPattern).toBe('dashed');
    expect(parsed?.lineData.overrides?.label).toBe('my label');
  });
});

// ── T-F8: extra unknown fields — crash 없음 ───────────────────────────
describe('T-F8: extra unknown fields in overrides do not crash', () => {
  it('retains known fields and ignores unknown overrides fields', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: {
        hex: '#AABBCC',
        dashPattern: 'solid',
        unknownField: 'should-survive',
        anotherUnknown: 42,
      },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides?.hex).toBe('#AABBCC');
    expect(parsed?.lineData.overrides?.dashPattern).toBe('solid');
    // unknown fields pass through (we only normalize known fields)
    expect((parsed?.lineData.overrides as Record<string, unknown>)?.['unknownField']).toBe('should-survive');
  });

  it('does not crash with deeply unexpected overrides structure', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: {
        hex: '#123456',
        nested: { deeply: { weird: true } },
      },
    });
    expect(() => parseLineData(raw)).not.toThrow();
  });
});

// ── T-F9: overrides null / array / string 제거 ────────────────────────
describe('T-F9: non-object overrides root removal', () => {
  it('removes overrides when null', () => {
    const raw = JSON.stringify({ ...baseLineData(), overrides: null });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides).toBeUndefined();
  });

  it('removes overrides when array', () => {
    const raw = JSON.stringify({ ...baseLineData(), overrides: ['hex', '#FF0000'] });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides).toBeUndefined();
  });

  it('removes overrides when string', () => {
    const raw = JSON.stringify({ ...baseLineData(), overrides: '#FF0000' });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides).toBeUndefined();
  });

  it('removes overrides when number', () => {
    const raw = JSON.stringify({ ...baseLineData(), overrides: 123 });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.lineData.overrides).toBeUndefined();
  });
});

// ── T-F10: empty overrides collapse to undefined ──────────────────────
describe('T-F10: empty overrides collapse', () => {
  it('collapses overrides to undefined when all fields are invalid', () => {
    const raw = JSON.stringify({
      ...baseLineData(),
      overrides: {
        hex: 'not-valid',
        dashPattern: 'dotted',
        startMarker: 'bad-marker',
        endMarker: 'bad-marker',
      },
    });
    const parsed = parseLineData(raw);
    expect(parsed).not.toBeNull();
    // all invalid fields removed → overrides should be undefined or empty
    const ov = parsed?.lineData.overrides;
    if (ov !== undefined) {
      expect(ov.hex).toBeUndefined();
      expect(ov.dashPattern).toBeUndefined();
      expect(ov.startMarker).toBeUndefined();
      expect(ov.endMarker).toBeUndefined();
    }
  });
});

// ── normalizeLineDataOverrides direct unit tests ──────────────────────
describe('normalizeLineDataOverrides direct', () => {
  it('is exported', () => {
    expect(typeof normalizeLineDataOverrides).toBe('function');
  });

  it('removes overrides array root', () => {
    const lineData = {
      ...baseLineData(),
      overrides: ['x', 'y'] as unknown as LineData['overrides'],
    };
    const result = normalizeLineDataOverrides(lineData);
    expect(result.overrides).toBeUndefined();
  });

  it('normalizes hex in overrides', () => {
    const lineData = {
      ...baseLineData(),
      overrides: { hex: '#abc' },
    };
    const result = normalizeLineDataOverrides(lineData);
    expect(result.overrides?.hex).toBe('#AABBCC');
  });
});

// ── isV11LineData direct unit tests ──────────────────────────────────
describe('isV11LineData direct', () => {
  it('is exported', () => {
    expect(typeof isV11LineData).toBe('function');
  });

  it('rejects non-string presetId', () => {
    expect(isV11LineData({ ...baseLineData(), presetId: 99 })).toBe(false);
  });

  it('rejects missing label', () => {
    const { label: _unused, ...rest } = baseLineData();
    expect(isV11LineData(rest)).toBe(false);
  });

  it('rejects label.enabled non-boolean', () => {
    expect(isV11LineData({
      ...baseLineData(),
      label: { enabled: 'yes', text: '', nodeId: null },
    })).toBe(false);
  });

  it('rejects label.text non-string', () => {
    expect(isV11LineData({
      ...baseLineData(),
      label: { enabled: false, text: 0, nodeId: null },
    })).toBe(false);
  });

  it('accepts valid data', () => {
    expect(isV11LineData(baseLineData())).toBe(true);
  });
});
