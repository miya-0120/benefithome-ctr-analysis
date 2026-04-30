import { describe, expect, it } from 'vitest';
import type { SelectionState } from '../src/shared/types';
import { resolvePresetClickAction } from '../src/ui/hooks';

// ── 헬퍼: SelectionState 팩토리 ─────────────────────────────────────────

function singleLine(connectorId: string): SelectionState {
  return {
    kind: 'single-line',
    line: { connectorId, presetId: 'default', labelEnabled: false, labelLen: 0 },
    fromName: 'A',
    toName: 'B',
    startMagnet: 'AUTO',
    endMagnet: 'AUTO',
  };
}

function twoFramesConnected(
  fromId: string,
  toId: string,
  existingConnectorId: string,
): SelectionState {
  return {
    kind: 'two-frames',
    fromId,
    toId,
    fromName: fromId,
    toName: toId,
    alreadyConnected: true,
    existingConnectorId,
    existingPresetId: 'default',
  };
}

function twoFramesNotConnected(fromId: string, toId: string): SelectionState {
  return {
    kind: 'two-frames',
    fromId,
    toId,
    fromName: fromId,
    toName: toId,
    alreadyConnected: false,
  };
}

// ── T-A1: single-line → reapply-preset-to-line (기존 회귀 방지) ──────────

describe('resolvePresetClickAction — single-line selection', () => {
  it('T-A1: returns reapply-preset-to-line when selectionState is single-line', () => {
    const result = resolvePresetClickAction(singleLine('connector-1'), 'preset-alpha');

    expect(result).toEqual({
      type: 'reapply-preset-to-line',
      connectorId: 'connector-1',
      presetId: 'preset-alpha',
    });
  });

  it('returns null when single-line has no connectorId', () => {
    const state: SelectionState = {
      kind: 'single-line',
      line: { connectorId: '', presetId: 'default', labelEnabled: false, labelLen: 0 },
      fromName: 'A',
      toName: 'B',
      startMagnet: 'AUTO',
      endMagnet: 'AUTO',
    };
    const result = resolvePresetClickAction(state, 'preset-alpha');

    expect(result).toBeNull();
  });
});

// ── T-A2: two-frames + alreadyConnected → reapply-preset-to-line (신규) ──

describe('resolvePresetClickAction — two-frames + alreadyConnected', () => {
  it('T-A2: returns reapply-preset-to-line when two-frames and alreadyConnected is true', () => {
    const result = resolvePresetClickAction(
      twoFramesConnected('frame-a', 'frame-b', 'connector-42'),
      'preset-alpha',
    );

    expect(result).toEqual({
      type: 'reapply-preset-to-line',
      connectorId: 'connector-42',
      presetId: 'preset-alpha',
    });
  });

  it('T-A2: does NOT return set-active-preset when two-frames + alreadyConnected', () => {
    const result = resolvePresetClickAction(
      twoFramesConnected('frame-a', 'frame-b', 'connector-42'),
      'preset-alpha',
    );

    expect(result?.type).not.toBe('set-active-preset');
  });
});

// ── T-A3: two-frames + alreadyConnected=false → set-active-preset (회귀 방지) ──

describe('resolvePresetClickAction — two-frames + not connected', () => {
  it('T-A3: returns set-active-preset when two-frames and alreadyConnected is false', () => {
    const result = resolvePresetClickAction(
      twoFramesNotConnected('frame-a', 'frame-b'),
      'preset-beta',
    );

    expect(result).toEqual({
      type: 'set-active-preset',
      presetId: 'preset-beta',
    });
  });
});

// ── T-A4: empty / single-frame → set-active-preset ───────────────────────

describe('resolvePresetClickAction — empty or single-frame selection', () => {
  it('returns set-active-preset for empty selection', () => {
    const result = resolvePresetClickAction({ kind: 'empty' }, 'preset-beta');
    expect(result).toEqual({ type: 'set-active-preset', presetId: 'preset-beta' });
  });

  it('T-A4: returns set-active-preset for single-frame selection', () => {
    const result = resolvePresetClickAction(
      { kind: 'single-frame', nodeId: 'frame-x', nodeName: 'X' },
      'preset-gamma',
    );
    expect(result).toEqual({ type: 'set-active-preset', presetId: 'preset-gamma' });
  });

  it('returns set-active-preset for multi-frames selection', () => {
    const result = resolvePresetClickAction({ kind: 'multi-frames', count: 3 }, 'preset-alpha');
    expect(result).toEqual({ type: 'set-active-preset', presetId: 'preset-alpha' });
  });
});
