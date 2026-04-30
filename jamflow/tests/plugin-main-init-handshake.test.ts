import { afterEach, describe, expect, it, vi } from 'vitest';
import { SEED_PRESETS } from '../src/shared/types';
import type { MainToUI } from '../src/shared/types';

async function loadPlugin() {
  vi.resetModules();

  const postMessage = vi.fn();
  const savePresets = vi.fn(async () => ({ ok: true, value: undefined }));

  vi.doMock('../src/main/storage', () => ({
    loadPresets: vi.fn(async () => ({ ok: true, value: [] })),
    savePresets,
    loadActivePresetId: vi.fn(async () => ({ ok: true, value: null })),
    saveActivePresetId: vi.fn(async () => ({ ok: true, value: undefined })),
    loadSettings: vi.fn(async () => ({ ok: true, value: { onboardingDismissed: false } })),
    saveSettings: vi.fn(async () => ({ ok: true, value: undefined })),
  }));
  vi.doMock('../src/main/connect-controller', () => ({
    broadcastSeedState: vi.fn(),
  }));
  vi.doMock('../src/main/selection-controller', () => ({
    sendSelectionState: vi.fn(),
    validateSelectionForConnect: vi.fn(),
  }));
  vi.doMock('../src/main/stale-controller', () => ({
    handleCleanOrphans: vi.fn(),
    handleDismissOnboarding: vi.fn(),
    handleDocumentChangeForLabel: vi.fn(),
    handleToggleLabel: vi.fn(),
    scanAndNotifyStale: vi.fn(),
  }));
  vi.doMock('../src/main/seed-manager', () => ({
    registerPasteListener: vi.fn(),
    unregisterPasteListener: vi.fn(),
  }));
  vi.doMock('../src/main/sessionIndex', () => ({
    indexClear: vi.fn(),
  }));
  vi.doMock('../src/main/preset-controller', () => ({
    handleDeletePreset: vi.fn(),
    handleReorderPresets: vi.fn(),
    handleResetToSeeds: vi.fn(),
    handleSavePreset: vi.fn(),
    handleSetActivePreset: vi.fn(),
    handleUpdatePreset: vi.fn(),
  }));

  vi.stubGlobal('figma', {
    ui: { postMessage },
    currentPage: { selection: [] },
    on: vi.fn(),
    closePlugin: vi.fn(),
    getNodeById: vi.fn(() => null),
  });

  const plugin = await import('../src/main/plugin-main');
  return { plugin, postMessage, savePresets };
}

function initMessages(postMessage: ReturnType<typeof vi.fn>): MainToUI[] {
  return postMessage.mock.calls
    .map(([msg]) => msg as MainToUI)
    .filter((msg) => msg.type === 'init');
}

describe('plugin-main init handshake', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('does not send init before the UI is ready', async () => {
    const { plugin, postMessage } = await loadPlugin();

    await plugin.initPlugin();

    expect(postMessage).not.toHaveBeenCalled();
  });

  it('sends init exactly once after init completes and the UI becomes ready', async () => {
    const { plugin, postMessage } = await loadPlugin();

    await plugin.initPlugin();
    await plugin.handleUIMessage({ type: 'ui-ready' });

    const messages = initMessages(postMessage);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      type: 'init',
      activePresetId: 'default',
      onboardingDismissed: false,
    } satisfies Partial<MainToUI>);
  });

  it('sends init exactly once when the UI is ready before init completes', async () => {
    const { plugin, postMessage } = await loadPlugin();

    await plugin.handleUIMessage({ type: 'ui-ready' });
    await plugin.initPlugin();

    const messages = initMessages(postMessage);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      type: 'init',
      activePresetId: 'default',
      onboardingDismissed: false,
    } satisfies Partial<MainToUI>);
  });

  it('seeds the init payload with the three built-in presets on clean storage', async () => {
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.initPlugin();
    await plugin.handleUIMessage({ type: 'ui-ready' });

    const [message] = initMessages(postMessage);
    expect(message).toMatchObject({
      type: 'init',
      presets: SEED_PRESETS,
      activePresetId: 'default',
    } satisfies Partial<MainToUI>);
    expect(message.type === 'init' ? message.presets : []).toHaveLength(3);
    expect(savePresets).toHaveBeenCalledWith(SEED_PRESETS);
  });
});
