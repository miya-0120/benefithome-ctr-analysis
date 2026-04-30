import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachChild, createFigmaStub, emitCurrentPageEvent, makeStubNode } from './__mocks__/figma';
import { PLUGIN_DATA_LINE_V2_KEY, SEED_PRESETS } from '../src/shared/types';

async function loadPluginForNodeChangeTest() {
  vi.resetModules();

  const stub = createFigmaStub();
  const connector = makeStubNode('CONNECTOR', 'connector-1', 'connector-1');
  connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify({ pluginId: 'jamflow' }));
  attachChild(stub.currentPage, connector);

  Object.assign(stub.currentPage, {
    selection: [connector],
  });

  const pluginListeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const postMessage = vi.fn();

  const figmaOn = vi.fn((eventName: string, callback: (...args: unknown[]) => void) => {
    const listeners = pluginListeners.get(eventName) ?? new Set<(...args: unknown[]) => void>();
    listeners.add(callback);
    pluginListeners.set(eventName, listeners);
  });
  const figmaOff = vi.fn((eventName: string, callback: (...args: unknown[]) => void) => {
    const listeners = pluginListeners.get(eventName);
    if (!listeners) return;
    listeners.delete(callback);
    if (listeners.size === 0) pluginListeners.delete(eventName);
  });

  const handleConnectorPropertyChangeForLabel = vi.fn(() => false);
  const forgetConnectorTextFontReady = vi.fn();

  vi.doMock('../src/main/storage', () => ({
    loadPresets: vi.fn(async () => ({ ok: true, value: SEED_PRESETS.map((preset) => ({ ...preset })) })),
    savePresets: vi.fn(async () => ({ ok: true, value: undefined })),
    loadActivePresetId: vi.fn(async () => ({ ok: true, value: 'default' })),
    saveActivePresetId: vi.fn(async () => ({ ok: true, value: undefined })),
    loadSettings: vi.fn(async () => ({ ok: true, value: { onboardingDismissed: false } })),
    saveSettings: vi.fn(async () => ({ ok: true, value: undefined })),
  }));

  const sendSelectionState = vi.fn();
  vi.doMock('../src/main/selection-controller', () => ({
    recordSelectionOrder: vi.fn(),
    sendSelectionState,
    validateSelectionForConnect: vi.fn(),
  }));

  vi.doMock('../src/main/connect-controller', () => ({
    broadcastSeedState: vi.fn(async () => undefined),
  }));

  vi.doMock('../src/main/seed-manager', () => ({
    registerPasteListener: vi.fn(),
    unregisterPasteListener: vi.fn(async () => undefined),
    syncSeedPasteWatchState: vi.fn(),
    enqueueDetectedConnectorsForSeed: vi.fn(),
    // P0-4: getSeedState mock — 테스트는 seed 상태 무관하게 nodechange 동작 검증
    // selection에 JamFlow connector가 있으므로 label sync 경로는 항상 열려 있어야 함
    getSeedState: vi.fn(() => 'ready' as const),
  }));

  vi.doMock('../src/main/stale-controller', () => ({
    handleConnectorPropertyChangeForLabel,
  }));

  vi.doMock('../src/main/message-router', () => ({
    routeUIMessage: vi.fn(async () => undefined),
  }));

  vi.doMock('../src/main/label', () => ({
    clearConnectorTextFontReady: vi.fn(),
    forgetConnectorTextFontReady,
  }));

  vi.stubGlobal('figma', {
    ...stub,
    ui: { postMessage },
    on: figmaOn,
    off: figmaOff,
    closePlugin: vi.fn(),
  });

  const plugin = await import('../src/main/plugin-main');
  await plugin.initPlugin();

  return {
    plugin,
    stub,
    connector,
    postMessage,
    handleConnectorPropertyChangeForLabel,
    forgetConnectorTextFontReady,
    sendSelectionState,
    emitPluginEvent(eventName: string, ...args: unknown[]) {
      const listeners = pluginListeners.get(eventName);
      if (!listeners) return;
      for (const callback of listeners) callback(...args);
    },
  };
}

function propertyChangeEvent(connector: ReturnType<typeof makeStubNode>): NodeChangeEvent {
  return {
    nodeChanges: [
      {
        type: 'PROPERTY_CHANGE',
        node: connector,
        properties: ['characters'],
      },
    ],
  } as unknown as NodeChangeEvent;
}

describe('plugin-main nodechange label sync guard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('handles PROPERTY_CHANGE within ttl and keeps handling after 600ms when selection is unchanged', async () => {
    vi.setSystemTime(0);
    const { stub, connector, handleConnectorPropertyChangeForLabel } = await loadPluginForNodeChangeTest();

    vi.setSystemTime(300);
    emitCurrentPageEvent(stub.currentPage, 'nodechange', propertyChangeEvent(connector));

    vi.setSystemTime(600);
    emitCurrentPageEvent(stub.currentPage, 'nodechange', propertyChangeEvent(connector));

    expect(handleConnectorPropertyChangeForLabel).toHaveBeenCalledTimes(2);
    expect(handleConnectorPropertyChangeForLabel).toHaveBeenNthCalledWith(1, connector, ['characters']);
    expect(handleConnectorPropertyChangeForLabel).toHaveBeenNthCalledWith(2, connector, ['characters']);
  });

  it('skips PROPERTY_CHANGE after selection changed away and ttl expired', async () => {
    vi.setSystemTime(0);
    const { stub, connector, handleConnectorPropertyChangeForLabel } = await loadPluginForNodeChangeTest();

    vi.setSystemTime(300);
    emitCurrentPageEvent(stub.currentPage, 'nodechange', propertyChangeEvent(connector));
    expect(handleConnectorPropertyChangeForLabel).toHaveBeenCalledTimes(1);

    Object.assign(stub.currentPage, { selection: [] });
    vi.setSystemTime(1400);
    emitCurrentPageEvent(stub.currentPage, 'nodechange', propertyChangeEvent(connector));

    expect(handleConnectorPropertyChangeForLabel).toHaveBeenCalledTimes(1);
  });

  it('processes oversized nodechange payloads (PR 7b — 200+ hard return 제거)', async () => {
    // PR 7b (가이드 §10.3): 대량 nodeChanges에서도 connector PROPERTY_CHANGE는 처리.
    // 기존 200+ skip 정책 → planNodeChanges 분류 후 핵심 이벤트만 처리하는 정책으로 변경.
    // paste detection·label sync 누락 방지.
    vi.setSystemTime(0);
    const { stub, connector, handleConnectorPropertyChangeForLabel } = await loadPluginForNodeChangeTest();

    const nodeChanges = Array.from({ length: 201 }, () => ({
      type: 'PROPERTY_CHANGE',
      node: connector,
      properties: ['characters'],
    }));

    emitCurrentPageEvent(stub.currentPage, 'nodechange', { nodeChanges } as unknown as NodeChangeEvent);

    expect(handleConnectorPropertyChangeForLabel).toHaveBeenCalled();
  });

  it('forgets connector font cache on DELETE nodechange', async () => {
    vi.setSystemTime(0);
    const { stub, connector, forgetConnectorTextFontReady } = await loadPluginForNodeChangeTest();

    emitCurrentPageEvent(stub.currentPage, 'nodechange', {
      nodeChanges: [{ type: 'DELETE', node: connector }],
    } as unknown as NodeChangeEvent);

    expect(forgetConnectorTextFontReady).toHaveBeenCalledWith(connector.id);
  });
});
