/**
 * Line override semantics — PR-2 invalid hex guard + 기존 replace 모델 회귀 방지
 *
 * T-B1: valid #RRGGBB는 정상 처리
 * T-B2: invalid hex 수신 시 기존 overrides.hex가 삭제되지 않음
 * T-B3: invalid hex 수신 시 connector style apply가 호출되지 않음
 * T-B4: invalid hex 수신 시 새로운 pluginData가 저장되지 않음
 * T-B5: empty overrides replace 시 overrides가 undefined로 저장
 * T-B6: onLineOverride 타입 변경 후 typecheck 통과 (tsc 레벨 검증)
 *
 * 기존 it.todo 케이스 (replace semantics):
 * - "parent preset 값으로 되돌리면 overrides의 해당 key가 제거된다"
 *   → PresetListView에서 deriveLineOverrides를 거쳐 empty overrides를 전송하는 흐름으로 검증.
 *   handleLineOverride 자체는 raw overrides를 받아 저장. key 제거는 파생 로직(deriveLineOverrides)의 책임.
 * - "empty overrides면 lineData.overrides가 undefined로 저장된다" → T-B5로 커버
 * - "reapply preset 성공 시 overrides가 undefined" → handleReapplyPresetToLine 별도 describe
 * - "reapply preset 일부 실패 시 presetId 변경 없음" → handleReapplyPresetToLine 별도 describe
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LineData, Preset } from '../src/shared/types';
import { PLUGIN_DATA_LINE_V2_KEY, SEED_PRESETS } from '../src/shared/types';

// ── 공통 픽스처 ────────────────────────────────────────────────────────

const BASE_PRESET: Preset = { ...SEED_PRESETS[0] }; // id: 'default', hex: '#888888'

function makeLineData(overrides?: LineData['overrides']): LineData {
  return {
    pluginId: 'jamflow',
    version: '1.1.0',
    _complete: true,
    presetId: 'default',
    fromNodeId: 'frame-a',
    toNodeId: 'frame-b',
    label: { enabled: false, text: '', nodeId: null },
    nodeIds: { connector: 'connector-1' },
    ...(overrides !== undefined ? { overrides } : {}),
  };
}

/** connector stub — pluginData + strokes setter를 추적 */
function makeConnectorStub(initialLineData?: LineData) {
  const store = new Map<string, string>();
  if (initialLineData) {
    store.set(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify(initialLineData));
  }
  const setPluginDataSpy = vi.fn((key: string, value: string) => {
    store.set(key, value);
  });
  return {
    id: 'connector-1',
    type: 'CONNECTOR',
    removed: false,
    strokes: [] as unknown[],
    getPluginData: (key: string) => store.get(key) ?? '',
    setPluginData: setPluginDataSpy,
    connectorStart: { endpointNodeId: 'frame-a' },
    connectorEnd: { endpointNodeId: 'frame-b' },
    _store: store,
  };
}

// ── handleLineOverride 직접 테스트를 위한 모듈 로더 ─────────────────────

async function loadHandleLineOverride() {
  vi.resetModules();

  const postMessage = vi.fn();
  const applyLineStyleToConnector = vi.fn(async () => ({ ok: true, applied: {}, errors: [] }));
  const sendSelectionState = vi.fn();

  vi.doMock('../src/main/line-style-service', () => ({
    applyLineStyleToConnector,
  }));
  vi.doMock('../src/main/selection-controller', () => ({
    sendSelectionState,
    validateSelectionForConnect: vi.fn(),
  }));
  vi.doMock('../src/main/state', () => ({
    getPresets: vi.fn(() => [BASE_PRESET]),
    getActivePreset: vi.fn(() => BASE_PRESET),
    getIsConnecting: vi.fn(() => false),
    setIsConnecting: vi.fn(),
  }));
  vi.doMock('../src/main/seed-manager', () => ({
    getSeedState: vi.fn(() => 'ready'),
    prepareSeedPageAccess: vi.fn(async () => undefined),
    registerPasteListener: vi.fn(),
    unregisterPasteListener: vi.fn(),
    removeSeed: vi.fn(() => false),
    revealSeedPage: vi.fn(),
    getCurrentSeedFrame: vi.fn(() => null),
    ensureConnectorOnPage: vi.fn(),
    invalidateSeedCache: vi.fn(),
    refreshSeedCache: vi.fn(async () => undefined),
  }));
  vi.doMock('../src/main/seed-cache', () => ({
    invalidateSeedCache: vi.fn(),
    refreshSeedCache: vi.fn(async () => undefined),
  }));
  vi.doMock('../src/main/label', () => ({
    PLUGIN_DATA_LABEL_KEY: 'jamflow-label',
    readConnectorLabelText: vi.fn(() => ''),
    isLegacyLabelNode: vi.fn(() => false),
    repositionLabel: vi.fn(),
  }));

  vi.stubGlobal('figma', {
    ui: { postMessage },
    currentPage: { selection: [] },
    on: vi.fn(),
    closePlugin: vi.fn(),
    getNodeById: vi.fn(() => null),
    getNodeByIdAsync: vi.fn(async () => null),
  });

  const { handleLineOverride } = await import('../src/main/connect-controller');
  return { handleLineOverride, postMessage, applyLineStyleToConnector, sendSelectionState };
}

async function loadHandleReapply() {
  vi.resetModules();

  const postMessage = vi.fn();
  const applyLineStyleToConnector = vi.fn(async () => ({ ok: true, applied: {}, errors: [] }));
  const sendSelectionState = vi.fn();

  vi.doMock('../src/main/line-style-service', () => ({ applyLineStyleToConnector }));
  vi.doMock('../src/main/selection-controller', () => ({
    sendSelectionState,
    validateSelectionForConnect: vi.fn(),
  }));
  vi.doMock('../src/main/state', () => ({
    getPresets: vi.fn(() => [BASE_PRESET, { ...SEED_PRESETS[1] }]),
    getActivePreset: vi.fn(() => BASE_PRESET),
    getIsConnecting: vi.fn(() => false),
    setIsConnecting: vi.fn(),
  }));
  vi.doMock('../src/main/seed-manager', () => ({
    getSeedState: vi.fn(() => 'ready'),
    prepareSeedPageAccess: vi.fn(async () => undefined),
    registerPasteListener: vi.fn(),
    unregisterPasteListener: vi.fn(),
    removeSeed: vi.fn(() => false),
    revealSeedPage: vi.fn(),
    getCurrentSeedFrame: vi.fn(() => null),
    ensureConnectorOnPage: vi.fn(),
  }));
  vi.doMock('../src/main/seed-cache', () => ({
    invalidateSeedCache: vi.fn(),
    refreshSeedCache: vi.fn(async () => undefined),
  }));
  vi.doMock('../src/main/label', () => ({
    PLUGIN_DATA_LABEL_KEY: 'jamflow-label',
    readConnectorLabelText: vi.fn(() => ''),
    isLegacyLabelNode: vi.fn(() => false),
    repositionLabel: vi.fn(),
  }));
  vi.stubGlobal('figma', {
    ui: { postMessage },
    currentPage: { selection: [] },
    on: vi.fn(),
    closePlugin: vi.fn(),
    getNodeById: vi.fn(() => null),
    getNodeByIdAsync: vi.fn(async () => null),
  });

  const { handleReapplyPresetToLine } = await import('../src/main/connect-controller');
  return { handleReapplyPresetToLine, postMessage, applyLineStyleToConnector, sendSelectionState };
}

// ── replace semantics 회귀 방지 ──────────────────────────────────────────

describe('Line override semantics — Phase 1 회귀 방지', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('empty overrides를 전송하면 overrides가 undefined로 저장된다 (T-B5 연결)', async () => {
    // deriveLineOverrides가 parent와 동일한 값을 감지하면 empty {} 반환 → undefined 저장
    const { handleLineOverride } = await loadHandleLineOverride();
    const lineData = makeLineData({ hex: '#FF0000' }); // 기존 override 있음
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    // parent와 동일한 override만 담은 empty derived overrides 전송
    await handleLineOverride('connector-1', {});

    const savedRaw = connector._store.get(PLUGIN_DATA_LINE_V2_KEY);
    const saved = JSON.parse(savedRaw!) as LineData;
    // overrides 없으면 undefined
    expect(saved.overrides).toBeUndefined();
  });

  it('reapply preset 성공 시 overrides가 undefined가 되고 presetId가 변경된다', async () => {
    const { handleReapplyPresetToLine, applyLineStyleToConnector } = await loadHandleReapply();
    const lineData = makeLineData({ hex: '#FF0000' }); // override 있는 상태
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    await handleReapplyPresetToLine('connector-1', 'yes'); // 다른 프리셋으로 reapply

    expect(applyLineStyleToConnector).toHaveBeenCalledTimes(1);
    const savedRaw = connector._store.get(PLUGIN_DATA_LINE_V2_KEY);
    const saved = JSON.parse(savedRaw!) as LineData;
    expect(saved.presetId).toBe('yes');
    expect(saved.overrides).toBeUndefined();
  });

  it('reapply preset style 적용 일부 실패 시 새 pluginData가 저장되지 않는다', async () => {
    vi.resetModules();

    const postMessage = vi.fn();
    const applyLineStyleToConnector = vi.fn(async () => ({
      ok: false,
      applied: {},
      errors: [{ field: 'hex', message: 'failed' }],
    }));

    vi.doMock('../src/main/line-style-service', () => ({ applyLineStyleToConnector }));
    vi.doMock('../src/main/selection-controller', () => ({
      sendSelectionState: vi.fn(),
      validateSelectionForConnect: vi.fn(),
    }));
    vi.doMock('../src/main/state', () => ({
      getPresets: vi.fn(() => [BASE_PRESET, { ...SEED_PRESETS[1] }]),
      getActivePreset: vi.fn(() => BASE_PRESET),
      getIsConnecting: vi.fn(() => false),
      setIsConnecting: vi.fn(),
    }));
    vi.doMock('../src/main/seed-manager', () => ({
      getSeedState: vi.fn(() => 'ready'),
      prepareSeedPageAccess: vi.fn(async () => undefined),
      registerPasteListener: vi.fn(),
      unregisterPasteListener: vi.fn(),
      removeSeed: vi.fn(() => false),
      revealSeedPage: vi.fn(),
      getCurrentSeedFrame: vi.fn(() => null),
      ensureConnectorOnPage: vi.fn(),
    }));
    vi.doMock('../src/main/seed-cache', () => ({
      invalidateSeedCache: vi.fn(),
      refreshSeedCache: vi.fn(async () => undefined),
    }));
    vi.doMock('../src/main/label', () => ({
      PLUGIN_DATA_LABEL_KEY: 'jamflow-label',
      readConnectorLabelText: vi.fn(() => ''),
      isLegacyLabelNode: vi.fn(() => false),
      repositionLabel: vi.fn(),
    }));
    vi.stubGlobal('figma', {
      ui: { postMessage },
      currentPage: { selection: [] },
      on: vi.fn(),
      closePlugin: vi.fn(),
      getNodeById: vi.fn(() => null),
      getNodeByIdAsync: vi.fn(async () => null),
    });

    const { handleReapplyPresetToLine } = await import('../src/main/connect-controller');

    const lineData = makeLineData(); // presetId: 'default'
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    await handleReapplyPresetToLine('connector-1', 'yes');

    // style apply 실패 시 presetId가 'yes'로 변경되지 않아야 함
    const savedRaw = connector._store.get(PLUGIN_DATA_LINE_V2_KEY);
    if (savedRaw) {
      const saved = JSON.parse(savedRaw) as LineData;
      expect(saved.presetId).toBe('default');
    }
    // toast error가 발생해야 함
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'toast', isError: true }),
    );
  });
});

// ── T-B1 ~ T-B5: invalid hex guard ─────────────────────────────────────

describe('handleLineOverride — invalid hex guard (PR-2)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('T-B1: valid #RRGGBB hex는 정상 처리되어 applyStyle이 호출되고 pluginData가 업데이트된다', async () => {
    const { handleLineOverride, applyLineStyleToConnector, sendSelectionState } =
      await loadHandleLineOverride();
    const lineData = makeLineData();
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    await handleLineOverride('connector-1', { hex: '#FF0000' });

    expect(applyLineStyleToConnector).toHaveBeenCalledTimes(1);
    // setPluginData가 1회 이상 호출됨 (migrate path 포함 가능)
    expect(connector.setPluginData).toHaveBeenCalled();
    expect(sendSelectionState).toHaveBeenCalledWith({ force: true });

    // 마지막 저장된 데이터에 hex override가 있어야 함
    const savedRaw = connector._store.get(PLUGIN_DATA_LINE_V2_KEY);
    const saved = JSON.parse(savedRaw!) as LineData;
    expect(saved.overrides?.hex).toBe('#FF0000');
  });

  it('T-B2: invalid hex 수신 시 기존 overrides.hex가 삭제되지 않는다', async () => {
    const { handleLineOverride, applyLineStyleToConnector } = await loadHandleLineOverride();
    // 기존에 hex override가 있는 상태
    const lineData = makeLineData({ hex: '#FF0000' });
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    // invalid hex 전송
    await handleLineOverride('connector-1', { hex: 'not-a-color' });

    // style apply가 호출되지 않아야 함 (즉시 return)
    expect(applyLineStyleToConnector).not.toHaveBeenCalled();

    // 마지막 저장된 pluginData의 hex가 기존 값 유지
    const savedRaw = connector._store.get(PLUGIN_DATA_LINE_V2_KEY);
    const saved = JSON.parse(savedRaw!) as LineData;
    expect(saved.overrides?.hex).toBe('#FF0000');
  });

  it('T-B3: invalid hex 수신 시 connector style apply가 호출되지 않는다', async () => {
    const { handleLineOverride, applyLineStyleToConnector } = await loadHandleLineOverride();
    const lineData = makeLineData();
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    await handleLineOverride('connector-1', { hex: 'ZZZZZZ' });

    expect(applyLineStyleToConnector).not.toHaveBeenCalled();
  });

  it('T-B4: invalid hex 수신 시 overrides가 포함된 새 pluginData가 저장되지 않는다', async () => {
    const { handleLineOverride } = await loadHandleLineOverride();
    const lineData = makeLineData();
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    await handleLineOverride('connector-1', { hex: '##GGGG' });

    // 저장된 데이터가 초기값과 동일해야 함 (hex 포함 새 overrides 저장 없음)
    const savedRaw = connector._store.get(PLUGIN_DATA_LINE_V2_KEY);
    if (savedRaw) {
      const saved = JSON.parse(savedRaw) as LineData;
      // invalid hex가 overrides에 저장되지 않아야 함
      expect(saved.overrides?.hex).toBeUndefined();
    }
  });

  it('T-B5: empty overrides replace 시 overrides가 undefined로 저장된다', async () => {
    const { handleLineOverride } = await loadHandleLineOverride();
    const lineData = makeLineData(); // override 없는 상태
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    // 빈 overrides 전송 → isEmptyLineOverrides({}) = true → undefined 저장
    await handleLineOverride('connector-1', {});

    const savedRaw = connector._store.get(PLUGIN_DATA_LINE_V2_KEY);
    expect(savedRaw).toBeDefined();
    const saved = JSON.parse(savedRaw!) as LineData;
    expect(saved.overrides).toBeUndefined();
  });

  it('T-B2 보완: invalid hex 전송 후 toast가 발송되고 sendSelectionState가 호출된다', async () => {
    const { handleLineOverride, postMessage, sendSelectionState } = await loadHandleLineOverride();
    const lineData = makeLineData({ hex: '#AABBCC' });
    const connector = makeConnectorStub(lineData);
    vi.spyOn(figma, 'getNodeByIdAsync').mockResolvedValueOnce(connector as unknown as BaseNode);

    await handleLineOverride('connector-1', { hex: 'INVALID' });

    // toast 발송 확인
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'toast', isError: true }),
    );
    // sendSelectionState 호출 확인 (UI diverge 방지)
    expect(sendSelectionState).toHaveBeenCalledWith({ force: true });
  });
});
