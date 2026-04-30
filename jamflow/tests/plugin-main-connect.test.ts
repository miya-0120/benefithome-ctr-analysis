import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeStubNode } from './__mocks__/figma';
import { SEED_PRESETS } from '../src/shared/types';
import type { MainToUI, Preset } from '../src/shared/types';

const BASE_PRESETS: Preset[] = SEED_PRESETS.map((preset) => ({ ...preset }));

function frameNode(id: string): FrameNode {
  const node = makeStubNode('FRAME', id, `frame-${id}`);
  Object.assign(node, {
    absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 100 },
  });
  return node as unknown as FrameNode;
}

function successResult(connectorId: string) {
  return {
    ok: true,
    lineData: {
      pluginId: 'jamflow',
      version: '1.1.0',
      _complete: true,
      presetId: 'default',
      fromNodeId: 'frame-a',
      toNodeId: 'frame-b',
      label: { enabled: false, text: '', nodeId: null },
      nodeIds: { connector: connectorId, label: null },
    },
    connectorId,
  };
}

async function loadPlugin() {
  vi.resetModules();

  const postMessage = vi.fn();
  const createLineFromSeed = vi.fn();
  const currentPage = {
    selection: [] as SceneNode[],
    findAll: vi.fn(() => []),
  };

  vi.doMock('../src/main/storage', () => ({
    loadPresets: vi.fn(async () => ({ ok: true, value: BASE_PRESETS.map((preset) => ({ ...preset })) })),
    savePresets: vi.fn(async () => ({ ok: true, value: undefined })),
    loadActivePresetId: vi.fn(async () => ({ ok: true, value: 'default' })),
    saveActivePresetId: vi.fn(async () => ({ ok: true, value: undefined })),
    loadSettings: vi.fn(async () => ({ ok: true, value: { onboardingDismissed: false } })),
    saveSettings: vi.fn(async () => ({ ok: true, value: undefined })),
  }));
  vi.doMock('../src/main/realign', () => ({
    scanStaleLines: vi.fn(async () => []),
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
  vi.doMock('../src/main/line-creator', () => ({
    createLineFromSeed,
  }));
  vi.doMock('../src/main/label', () => ({
    PLUGIN_DATA_LABEL_KEY: 'jamflow-label',
    readConnectorLabelText: vi.fn(() => ''),
    isLegacyLabelNode: vi.fn(() => false),
    repositionLabel: vi.fn(),
  }));
  vi.doMock('../src/main/sessionIndex', () => ({
    indexClear: vi.fn(),
  }));

  vi.stubGlobal('figma', {
    ui: { postMessage },
    currentPage,
    on: vi.fn(),
    closePlugin: vi.fn(),
    getNodeById: vi.fn(() => null),
  });

  const plugin = await import('../src/main/plugin-main');
  await plugin.initPlugin();
  postMessage.mockClear();

  const from = frameNode('frame-a');
  const to = frameNode('frame-b');
  currentPage.selection = [from, to] as unknown as SceneNode[];

  return { plugin, postMessage, createLineFromSeed };
}

describe('plugin-main connect in-flight lock', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('rejects a second connect request while the first one is still pending', async () => {
    const { plugin, postMessage, createLineFromSeed } = await loadPlugin();
    let resolveCreate!: (value: ReturnType<typeof successResult>) => void;
    const pendingCreate = new Promise<ReturnType<typeof successResult>>((resolve) => {
      resolveCreate = resolve;
    });
    createLineFromSeed.mockReturnValueOnce(pendingCreate);

    const first = plugin.handleUIMessage({ type: 'connect-frames', requestId: 'first' });
    await plugin.handleUIMessage({ type: 'connect-frames', requestId: 'second' });

    expect(createLineFromSeed).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'connect-frames-result',
      ok: false,
      requestId: 'second',
      reason: 'busy',
    } satisfies MainToUI);

    resolveCreate(successResult('connector-1'));
    await first;

    expect(postMessage).toHaveBeenCalledWith({
      type: 'connect-frames-result',
      ok: true,
      requestId: 'first',
    } satisfies MainToUI);
  });

  it('allows another connect request after the in-flight request completes', async () => {
    const { plugin, postMessage, createLineFromSeed } = await loadPlugin();
    createLineFromSeed
      .mockResolvedValueOnce(successResult('connector-1'))
      .mockResolvedValueOnce(successResult('connector-2'));

    await plugin.handleUIMessage({ type: 'connect-frames', requestId: 'first' });
    await plugin.handleUIMessage({ type: 'connect-frames', requestId: 'second' });

    expect(createLineFromSeed).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'connect-frames-result',
      ok: true,
      requestId: 'first',
    } satisfies MainToUI);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'connect-frames-result',
      ok: true,
      requestId: 'second',
    } satisfies MainToUI);
  });
});
