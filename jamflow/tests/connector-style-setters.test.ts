/**
 * connector-style-setters — PR-3a smoke tests
 *
 * T-D2: stroke color setter smoke test
 * T-D3: marker setter smoke test
 * T-D4: dashPattern setter smoke test
 *
 * 모두 behavior-preserving 확인용. 원본 connect-controller.ts에서 이동된
 * 함수 시그니처·반환값·동작이 동일한지 검증.
 */

import { describe, expect, it, vi } from 'vitest';
import { setConnectorStrokeHex, setConnectorMarkerAndDash } from '../src/main/connector-style-setters';

// ── connector stub helpers ────────────────────────────────────────────

type WritableConnector = {
  strokes: unknown[];
  connectorStartStrokeCap?: string;
  connectorEndStrokeCap?: string;
  dashPattern?: number[];
};

function makeConnectorStub(): ConnectorNode & WritableConnector {
  return {
    strokes: [],
    connectorStartStrokeCap: undefined,
    connectorEndStrokeCap: undefined,
    dashPattern: undefined,
  } as unknown as ConnectorNode & WritableConnector;
}

// ── T-D2: stroke color setter ─────────────────────────────────────────

describe('T-D2: setConnectorStrokeHex', () => {
  it('valid #RRGGBB를 SOLID stroke로 적용하고 true를 반환한다', () => {
    const connector = makeConnectorStub();
    const result = setConnectorStrokeHex(connector, '#ff8800', 'test');

    expect(result).toBe(true);
    expect(connector.strokes).toHaveLength(1);
    const stroke = connector.strokes[0] as { type: string; color: { r: number; g: number; b: number }; opacity: number };
    expect(stroke.type).toBe('SOLID');
    expect(stroke.color.r).toBeCloseTo(1.0, 2);
    expect(stroke.color.g).toBeCloseTo(0.533, 2);
    expect(stroke.color.b).toBeCloseTo(0.0, 2);
    expect(stroke.opacity).toBe(1);
  });

  it('#000000 적용 시 r/g/b 모두 0', () => {
    const connector = makeConnectorStub();
    const result = setConnectorStrokeHex(connector, '#000000', 'test');

    expect(result).toBe(true);
    const stroke = connector.strokes[0] as { color: { r: number; g: number; b: number } };
    expect(stroke.color.r).toBe(0);
    expect(stroke.color.g).toBe(0);
    expect(stroke.color.b).toBe(0);
  });

  it('#ffffff 적용 시 r/g/b 모두 1에 근접', () => {
    const connector = makeConnectorStub();
    const result = setConnectorStrokeHex(connector, '#ffffff', 'test');

    expect(result).toBe(true);
    const stroke = connector.strokes[0] as { color: { r: number; g: number; b: number } };
    expect(stroke.color.r).toBeCloseTo(1, 5);
    expect(stroke.color.g).toBeCloseTo(1, 5);
    expect(stroke.color.b).toBeCloseTo(1, 5);
  });

  it('strokes setter가 throw하면 false를 반환한다', () => {
    const connector = makeConnectorStub();
    Object.defineProperty(connector, 'strokes', {
      set() { throw new Error('Figma API error'); },
      get() { return []; },
      configurable: true,
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = setConnectorStrokeHex(connector, '#888888', 'test');

    expect(result).toBe(false);
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});

// ── T-D3: marker setter smoke test ───────────────────────────────────

describe('T-D3: setConnectorMarkerAndDash — marker', () => {
  it('startMarker: "none"이면 connectorStartStrokeCap = "NONE"', () => {
    const connector = makeConnectorStub();
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: 'none', endMarker: undefined, dashPattern: undefined },
      'test',
    );

    expect(result).toBe(true);
    expect((connector as WritableConnector).connectorStartStrokeCap).toBe('NONE');
  });

  it('endMarker: "arrow"이면 connectorEndStrokeCap = "ARROW_LINES"', () => {
    const connector = makeConnectorStub();
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: undefined, endMarker: 'arrow', dashPattern: undefined },
      'test',
    );

    expect(result).toBe(true);
    expect((connector as WritableConnector).connectorEndStrokeCap).toBe('ARROW_LINES');
  });

  it('startMarker/endMarker 모두 undefined이면 cap 변경 없이 true 반환', () => {
    const connector = makeConnectorStub();
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: undefined, endMarker: undefined, dashPattern: undefined },
      'test',
    );

    expect(result).toBe(true);
    expect((connector as WritableConnector).connectorStartStrokeCap).toBeUndefined();
    expect((connector as WritableConnector).connectorEndStrokeCap).toBeUndefined();
  });

  it('marker setter가 throw하면 ok=false를 반환한다', () => {
    const connector = makeConnectorStub();
    const writable = connector as unknown as WritableConnector;
    Object.defineProperty(writable, 'connectorStartStrokeCap', {
      set() { throw new Error('Figma API error'); },
      get() { return undefined; },
      configurable: true,
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: 'none', endMarker: undefined, dashPattern: undefined },
      'test',
    );

    expect(result).toBe(false);
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});

// ── T-D4: dashPattern setter smoke test ──────────────────────────────

describe('T-D4: setConnectorMarkerAndDash — dashPattern', () => {
  it('dashPattern: "dashed"이면 [8, 8] 적용', () => {
    const connector = makeConnectorStub();
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: undefined, endMarker: undefined, dashPattern: 'dashed' },
      'test',
    );

    expect(result).toBe(true);
    expect((connector as WritableConnector).dashPattern).toEqual([8, 8]);
  });

  it('dashPattern: "solid"이면 [] 적용', () => {
    const connector = makeConnectorStub();
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: undefined, endMarker: undefined, dashPattern: 'solid' },
      'test',
    );

    expect(result).toBe(true);
    expect((connector as WritableConnector).dashPattern).toEqual([]);
  });

  it('dashPattern: undefined이면 dashPattern 변경 없이 true 반환', () => {
    const connector = makeConnectorStub();
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: undefined, endMarker: undefined, dashPattern: undefined },
      'test',
    );

    expect(result).toBe(true);
    expect((connector as WritableConnector).dashPattern).toBeUndefined();
  });

  it('dashPattern setter가 throw하면 ok=false를 반환한다', () => {
    const connector = makeConnectorStub();
    const writable = connector as unknown as WritableConnector;
    Object.defineProperty(writable, 'dashPattern', {
      set() { throw new Error('Figma API error'); },
      get() { return undefined; },
      configurable: true,
    });

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = setConnectorMarkerAndDash(
      connector,
      { startMarker: undefined, endMarker: undefined, dashPattern: 'dashed' },
      'test',
    );

    expect(result).toBe(false);
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
