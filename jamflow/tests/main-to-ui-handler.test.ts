/**
 * PR-4 v2: UI MainToUI message handler 행동 검증
 *
 * T-C1: unknown message 수신 시 console.warn 발화
 * T-C2: known message 처리 시 console.warn 오탐 없음
 * T-C3: line-data: null 수신 시 기존 cache 삭제 경로 호출
 * T-C4: line-data: valid LineData 수신 시 cache 저장 경로 호출
 * T-C5: intentionally ignored message (error) → 'ignored' 반환 + warn 없음
 * T-C6: intentionally ignored message (maintenance-result) → 'ignored' 반환
 * T-C7: intentionally ignored message (maintenance-error) → 'ignored' 반환
 * T-C8: intentionally ignored message (selection-detail) → 'ignored' 반환
 *
 * index.tsx가 applyMainToUIMessage를 실제로 import·호출하므로
 * 이 테스트 = 실제 runtime 경로 검증.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineData, MainToUI } from '../src/shared/types';
import {
  applyMainToUIMessage,
  type LineDataCache,
  type MainToUIContext,
} from '../src/ui/message-handler';

// ── 테스트 픽스처 ──────────────────────────────────────────────────────

const SAMPLE_LINE_DATA: LineData = {
  pluginId: 'jamflow',
  version: '1.1.0',
  _complete: true,
  presetId: 'default',
  fromNodeId: 'node-a',
  toNodeId: 'node-b',
  label: { enabled: false, text: '', nodeId: null },
  nodeIds: { connector: 'connector-1' },
};

function makeCtx(overrides: Partial<MainToUIContext> = {}): MainToUIContext {
  return {
    postMsg: vi.fn(),
    setPresets: vi.fn(),
    setActivePresetId: vi.fn(),
    setOnboardingDismissed: vi.fn(),
    setSelectionState: vi.fn(),
    setPresetEditMode: vi.fn(),
    setIsNewPreset: vi.fn(),
    setLineDataByConnector: vi.fn(),
    setOrphanCount: vi.fn(),
    setSeedState: vi.fn(),
    showToast: vi.fn(),
    resetConnecting: vi.fn(),
    handleDismissOnboarding: vi.fn(),
    ...overrides,
  };
}

// ── 테스트 ─────────────────────────────────────────────────────────────

describe('MainToUI message handler (applyMainToUIMessage)', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  // T-C1: unknown message 수신 시 console.warn 발화
  it('T-C1: unknown message type 수신 시 console.warn을 발화하고 "unknown"을 반환한다', () => {
    const ctx = makeCtx();
    const unknownMsg = { type: 'unknown-future-message', data: 123 } as unknown as MainToUI;

    const result = applyMainToUIMessage(unknownMsg, ctx);

    expect(result).toBe('unknown');
    expect(warnSpy).toHaveBeenCalledOnce();
    const [firstArg] = warnSpy.mock.calls[0];
    expect(firstArg).toContain('unknown-future-message');
  });

  // T-C2: known message 처리 시 console.warn 오탐 없음
  it('T-C2: known message type(toast) 처리 시 console.warn을 발화하지 않는다', () => {
    const ctx = makeCtx();
    const knownMsg: MainToUI = { type: 'toast', message: 'hello', isError: false };

    const result = applyMainToUIMessage(knownMsg, ctx);

    expect(result).toBe('handled');
    expect(warnSpy).not.toHaveBeenCalled();
    expect(ctx.showToast).toHaveBeenCalledWith('hello', false);
  });

  // T-C3: line-data: null 수신 시 cache 삭제 updater 호출
  it('T-C3: line-data msg.lineData가 null이면 setLineDataByConnector에 삭제 updater를 전달한다', () => {
    const initialCache: LineDataCache = { 'connector-1': SAMPLE_LINE_DATA };
    let capturedUpdater: ((prev: Record<string, LineData>) => Record<string, LineData>) | undefined;

    const ctx = makeCtx({
      setLineDataByConnector: vi.fn((updater) => {
        capturedUpdater = updater;
      }),
    });

    const msg: MainToUI = { type: 'line-data', connectorId: 'connector-1', lineData: null };
    const result = applyMainToUIMessage(msg, ctx);

    expect(result).toBe('handled');
    expect(ctx.setLineDataByConnector).toHaveBeenCalledOnce();
    expect(capturedUpdater).toBeDefined();

    // updater를 실제로 실행해서 삭제 동작 검증
    const nextCache = capturedUpdater!(initialCache);
    expect(nextCache['connector-1']).toBeUndefined();
  });

  // T-C4: line-data: valid LineData 수신 시 cache 저장 updater 호출
  it('T-C4: line-data msg.lineData가 유효한 LineData이면 setLineDataByConnector에 저장 updater를 전달한다', () => {
    let capturedUpdater: ((prev: Record<string, LineData>) => Record<string, LineData>) | undefined;

    const ctx = makeCtx({
      setLineDataByConnector: vi.fn((updater) => {
        capturedUpdater = updater;
      }),
    });

    const msg: MainToUI = {
      type: 'line-data',
      connectorId: 'connector-1',
      lineData: SAMPLE_LINE_DATA,
    };
    const result = applyMainToUIMessage(msg, ctx);

    expect(result).toBe('handled');
    expect(ctx.setLineDataByConnector).toHaveBeenCalledOnce();

    const nextCache = capturedUpdater!({});
    expect(nextCache['connector-1']).toEqual(SAMPLE_LINE_DATA);
  });

  // T-C5: error → 'ignored' 반환 (Codex P2 수정: 'handled' → 'ignored')
  it('T-C5: error message는 "ignored"를 반환하고 warn을 발화하지 않는다', () => {
    const ctx = makeCtx();
    const msg: MainToUI = { type: 'error', message: 'something went wrong' };

    const result = applyMainToUIMessage(msg, ctx);

    expect(result).toBe('ignored');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // T-C6: maintenance-result → 'ignored'
  it('T-C6: maintenance-result message는 "ignored"를 반환한다', () => {
    const ctx = makeCtx();
    const msg: MainToUI = {
      type: 'maintenance-result',
      result: {
        kind: 'current-repair',
        scope: 'current-page',
        summary: 'ok',
        warnings: [],
        truncated: false,
        capExceeded: false,
        progressUpdates: [],
      },
    };

    const result = applyMainToUIMessage(msg, ctx);

    expect(result).toBe('ignored');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // T-C7: maintenance-error → 'ignored'
  it('T-C7: maintenance-error message는 "ignored"를 반환한다', () => {
    const ctx = makeCtx();
    const msg: MainToUI = {
      type: 'maintenance-error',
      kind: 'current-repair',
      reason: 'busy',
      message: 'already running',
    };

    const result = applyMainToUIMessage(msg, ctx);

    expect(result).toBe('ignored');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  // T-C8: selection-detail → 'ignored'
  it('T-C8: selection-detail message는 "ignored"를 반환한다 (P1-7 의도적 무시)', () => {
    const ctx = makeCtx();
    const msg: MainToUI = {
      type: 'selection-detail',
      selectionSeq: 1,
      selectionState: { kind: 'empty' },
    };

    const result = applyMainToUIMessage(msg, ctx);

    expect(result).toBe('ignored');
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
