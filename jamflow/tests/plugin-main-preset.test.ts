import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MainToUI, Preset } from '../src/shared/types';

const BASE_PRESETS: Preset[] = [
  {
    id: 'default',
    name: 'default',
    hex: '#888888',
    startMarker: 'circle',
    endMarker: 'line-arrow',
    defaultLabel: '',
    labelOnByDefault: false,
    builtin: true,
    order: 0,
    dashPattern: 'solid',
  },
  {
    id: 'preset-alpha',
    name: 'Alpha',
    hex: '#111111',
    startMarker: 'none',
    endMarker: 'line-arrow',
    defaultLabel: '',
    labelOnByDefault: false,
    builtin: false,
    order: 1,
    dashPattern: 'solid',
  },
  {
    id: 'preset-beta',
    name: 'Beta',
    hex: '#222222',
    startMarker: 'circle',
    endMarker: 'triangle',
    defaultLabel: 'Next',
    labelOnByDefault: true,
    builtin: false,
    order: 2,
    dashPattern: 'solid',
  },
];

function clonePresets(presets: Preset[]): Preset[] {
  return presets.map((preset) => ({ ...preset }));
}

async function loadPlugin(presets: Preset[] = BASE_PRESETS) {
  vi.resetModules();

  const savePresets = vi.fn(async () => ({ ok: true, value: undefined }));
  const postMessage = vi.fn();

  vi.doMock('../src/main/storage', () => ({
    loadPresets: vi.fn(async () => ({ ok: true, value: clonePresets(presets) })),
    savePresets,
    loadActivePresetId: vi.fn(async () => ({ ok: true, value: 'preset-alpha' })),
    saveActivePresetId: vi.fn(async () => ({ ok: true, value: undefined })),
    loadSettings: vi.fn(async () => ({ ok: true, value: { onboardingDismissed: false } })),
    saveSettings: vi.fn(async () => ({ ok: true, value: undefined })),
  }));
  vi.doMock('../src/main/realign', () => ({
    scanStaleLines: vi.fn(async () => []),
  }));
  vi.doMock('../src/main/seed-manager', () => ({
    getSeedState: vi.fn(() => 'missing'),
    prepareSeedPageAccess: vi.fn(async () => undefined),
    registerPasteListener: vi.fn(),
    unregisterPasteListener: vi.fn(),
    removeSeed: vi.fn(() => false),
    revealSeedPage: vi.fn(),
    getCurrentSeedFrame: vi.fn(() => null),
    ensureConnectorOnPage: vi.fn(),
  }));
  vi.doMock('../src/main/line-creator', () => ({
    createLineFromSeed: vi.fn(),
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
  });

  const plugin = await import('../src/main/plugin-main');
  await plugin.initPlugin();
  postMessage.mockClear();
  savePresets.mockClear();

  return { plugin, postMessage, savePresets };
}

function expectErrorToast(postMessage: ReturnType<typeof vi.fn>, message: string): void {
  expect(postMessage).toHaveBeenCalledWith({
    type: 'toast',
    message,
    isError: true,
  } satisfies MainToUI);
}

function expectNoPresetsUpdate(postMessage: ReturnType<typeof vi.fn>): void {
  expect(postMessage).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'presets-updated' }),
  );
}

describe('plugin-main preset updates', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ['name', { name: '   ' }, '이름을 입력해주세요'],
    ['hex', { hex: 'not-a-color' }, '유효한 색상 코드를 입력해주세요 (예: #FF0000)'],
    ['startMarker', { startMarker: 'square' }, '올바른 마커 타입이 아니에요'],
    ['endMarker', { endMarker: 'arrow' }, '올바른 마커 타입이 아니에요'],
  ])('rejects invalid %s updates without saving', async (_field, overrides, message) => {
    const { plugin, postMessage, savePresets } = await loadPlugin();
    const updated = {
      ...BASE_PRESETS[1],
      ...overrides,
    } as Preset;

    await plugin.handleUIMessage({ type: 'update-preset', preset: updated });

    expect(savePresets).not.toHaveBeenCalled();
    expectErrorToast(postMessage, message);
  });

  it('allows duplicate names when updating (id is the unique identifier)', async () => {
    const { plugin, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'update-preset',
      preset: { ...BASE_PRESETS[2], name: 'Alpha' },
    });

    expect(savePresets).toHaveBeenCalledTimes(1);
  });

  it('allows duplicate names when saving a new preset', async () => {
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'save-preset',
      preset: {
        name: 'Alpha',
        hex: '#00AA00',
        startMarker: 'none',
        endMarker: 'line-arrow',
        defaultLabel: 'Again',
        labelOnByDefault: false,
        builtin: false,
        dashPattern: 'solid',
      },
    });

    expect(savePresets).toHaveBeenCalledTimes(1);
    const savedPresets = savePresets.mock.calls[0]?.[0] as Preset[];
    expect(savedPresets).toHaveLength(BASE_PRESETS.length + 1);
    const createdPreset = savedPresets[savedPresets.length - 1];
    expect(createdPreset.name).toBe('Alpha');
    expect(createdPreset.id).not.toBe(BASE_PRESETS[1].id);
    expect(createdPreset.order).toBe(BASE_PRESETS.length);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'presets-updated',
      presets: savedPresets,
      activePresetId: createdPreset.id,
    } satisfies MainToUI);
  });

  it('rejects updates for missing preset ids', async () => {
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'update-preset',
      preset: { ...BASE_PRESETS[1], id: 'missing-preset' },
    });

    expect(savePresets).not.toHaveBeenCalled();
    expectErrorToast(postMessage, '프리셋을 찾을 수 없어요');
  });

  it('blocks builtin preset updates and shows an error toast', async () => {
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'update-preset',
      preset: {
        ...BASE_PRESETS[0],
        startMarker: 'none',
        endMarker: 'triangle',
      },
    });

    expect(savePresets).not.toHaveBeenCalled();
    expectErrorToast(postMessage, '기본 프리셋은 수정할 수 없어요');
    expectNoPresetsUpdate(postMessage);
  });

  it('blocks builtin preset deletion and shows an error toast', async () => {
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'delete-preset',
      presetId: BASE_PRESETS[0].id,
    });

    expect(savePresets).not.toHaveBeenCalled();
    expectErrorToast(postMessage, '기본 프리셋은 삭제할 수 없어요');
    expectNoPresetsUpdate(postMessage);
  });

  it('allows self-name updates and persists sanitized normalized fields', async () => {
    const { plugin, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'update-preset',
      preset: {
        ...BASE_PRESETS[2],
        name: '  Beta  ',
        hex: '#abc',
        defaultLabel: '  Done  ',
        builtin: true,
        order: 99,
      },
    });

    expect(savePresets).toHaveBeenCalledTimes(1);
    expect(savePresets).toHaveBeenCalledWith([
      BASE_PRESETS[0],
      BASE_PRESETS[1],
      {
        ...BASE_PRESETS[2],
        name: 'Beta',
        hex: '#AABBCC',
        defaultLabel: 'Done',
        builtin: false,
        order: 2,
      },
    ]);
  });

  it('rejects reorder when orderedIds omits an existing preset', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'reorder-presets',
      orderedIds: ['default', 'preset-alpha'],
    });

    expect(savePresets).not.toHaveBeenCalled();
    expectErrorToast(postMessage, '프리셋 순서를 저장할 수 없어요. 다시 시도해주세요');
    expectNoPresetsUpdate(postMessage);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Rejected preset reorder'),
      expect.objectContaining({
        missingIds: ['preset-beta'],
        unknownIds: [],
        duplicateIds: [],
      }),
    );
  });

  it('rejects reorder when orderedIds includes an unknown preset id', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'reorder-presets',
      orderedIds: ['default', 'preset-alpha', 'preset-beta', 'missing-preset'],
    });

    expect(savePresets).not.toHaveBeenCalled();
    expectErrorToast(postMessage, '프리셋 순서를 저장할 수 없어요. 다시 시도해주세요');
    expectNoPresetsUpdate(postMessage);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Rejected preset reorder'),
      expect.objectContaining({
        missingIds: [],
        unknownIds: ['missing-preset'],
        duplicateIds: [],
      }),
    );
  });

  it.each([
    ['empty', []],
    ['duplicate', ['default', 'preset-alpha', 'preset-alpha']],
  ])('rejects %s reorder orderedIds', async (_case, orderedIds) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({ type: 'reorder-presets', orderedIds });

    expect(savePresets).not.toHaveBeenCalled();
    expectErrorToast(postMessage, '프리셋 순서를 저장할 수 없어요. 다시 시도해주세요');
    expectNoPresetsUpdate(postMessage);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Rejected preset reorder'),
      expect.objectContaining({
        orderedIds,
      }),
    );
  });

  it('persists valid preset reorder and updates order fields', async () => {
    const { plugin, postMessage, savePresets } = await loadPlugin();

    await plugin.handleUIMessage({
      type: 'reorder-presets',
      orderedIds: ['preset-beta', 'default', 'preset-alpha'],
    });

    const expectedPresets = [
      { ...BASE_PRESETS[2], order: 0 },
      { ...BASE_PRESETS[0], order: 1 },
      { ...BASE_PRESETS[1], order: 2 },
    ];

    expect(savePresets).toHaveBeenCalledTimes(1);
    expect(savePresets).toHaveBeenCalledWith(expectedPresets);
    expect(postMessage).toHaveBeenCalledWith({
      type: 'presets-updated',
      presets: expectedPresets,
      activePresetId: 'preset-alpha',
    } satisfies MainToUI);
  });
});
