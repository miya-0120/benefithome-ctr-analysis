import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isValidPreset, loadPresets } from '../src/main/storage';
import { SEED_PRESETS, STORAGE_KEYS } from '../src/shared/types';
import type { Preset } from '../src/shared/types';

const VALID_PRESET: Preset = {
  id: 'preset-1',
  name: 'Preset 1',
  hex: '#A1B2C3',
  startMarker: 'none',
  endMarker: 'line-arrow',
  defaultLabel: 'Go',
  labelOnByDefault: true,
  builtin: false,
  order: 0,
  dashPattern: 'solid',
};

function preset(overrides: Partial<Record<keyof Preset, unknown>> = {}): unknown {
  return {
    ...VALID_PRESET,
    ...overrides,
  };
}

function stubClientStorage(value: unknown): void {
  vi.stubGlobal('figma', {
    clientStorage: {
      getAsync: vi.fn(async (key: string) => (key === STORAGE_KEYS.PRESETS ? value : null)),
      setAsync: vi.fn(async () => undefined),
      deleteAsync: vi.fn(async () => undefined),
    },
  });
}

function withSyncedSeeds(users: Preset[] = []): Preset[] {
  return [
    ...SEED_PRESETS.map((seed, index) => ({ ...seed, order: index })),
    ...users.map((user, index) => ({ ...user, order: SEED_PRESETS.length + index })),
  ];
}

describe('isValidPreset', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('accepts a complete preset schema', () => {
    expect(isValidPreset(VALID_PRESET)).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('accepts undefined defaultLabel for legacy payloads', () => {
    expect(isValidPreset(preset({ defaultLabel: undefined }))).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('accepts undefined dashPattern for legacy payloads (pre-v4.1)', () => {
    expect(isValidPreset(preset({ dashPattern: undefined }))).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('accepts dashed dashPattern', () => {
    expect(isValidPreset(preset({ dashPattern: 'dashed' }))).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('accepts legacy arrow marker for migration payloads', () => {
    expect(isValidPreset(preset({ endMarker: 'arrow' }))).toBe(true);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['id', { id: '' }],
    ['name', { name: '' }],
    ['hex', { hex: '#12FF0Z' }],
    ['order', { order: Number.POSITIVE_INFINITY }],
    ['order', { order: 1.5 }],
    ['order', { order: -1 }],
    ['startMarker', { startMarker: 'square' }],
    ['endMarker', { endMarker: 'square' }],
    ['labelOnByDefault', { labelOnByDefault: 'true' }],
    ['builtin', { builtin: 1 }],
    ['defaultLabel', { defaultLabel: 10 }],
    ['dashPattern', { dashPattern: 'dotted' }],
  ])('rejects invalid %s', (field, overrides) => {
    expect(isValidPreset(preset(overrides))).toBe(false);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining(field), expect.any(Object));
  });
});

describe('loadPresets', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('falls back to seed presets when the storage key is missing', async () => {
    stubClientStorage(null);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: SEED_PRESETS,
    });
  });

  it('falls back to seed presets when stored presets are not an array', async () => {
    stubClientStorage({ presets: [VALID_PRESET] });

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: SEED_PRESETS,
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('not an array'),
      expect.any(Object),
    );
  });

  it('falls back to seed presets when stored JSON is malformed', async () => {
    stubClientStorage('{not-json');

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: SEED_PRESETS,
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to parse stored presets'),
      expect.any(Object),
    );
  });

  it('falls back to seed presets when any stored preset fails validation', async () => {
    stubClientStorage([VALID_PRESET, preset({ endMarker: 'square' })]);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: SEED_PRESETS,
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('endMarker'),
      expect.any(Object),
    );
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('failed validation'),
    );
  });

  it('normalizes legacy undefined defaultLabel to an empty string', async () => {
    stubClientStorage([preset({ defaultLabel: undefined })]);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: withSyncedSeeds([{ ...VALID_PRESET, defaultLabel: '', dashPattern: 'solid' }]),
    });
  });

  it('normalizes legacy undefined dashPattern to solid (pre-v4.1 migration)', async () => {
    stubClientStorage([preset({ dashPattern: undefined })]);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: withSyncedSeeds([{ ...VALID_PRESET, dashPattern: 'solid' }]),
    });
  });

  it('preserves explicit dashed dashPattern as-is', async () => {
    stubClientStorage([preset({ dashPattern: 'dashed' })]);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: withSyncedSeeds([{ ...VALID_PRESET, dashPattern: 'dashed' }]),
    });
  });

  it('migrates legacy arrow marker to line-arrow', async () => {
    stubClientStorage([preset({ endMarker: 'arrow' })]);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: withSyncedSeeds([{ ...VALID_PRESET, endMarker: 'line-arrow' }]),
    });
  });

  it('forces default/yes/no seeds from canonical definitions and reorders users after seeds', async () => {
    stubClientStorage([
      preset({
        id: 'default',
        name: 'Changed Default',
        hex: '#000000',
        startMarker: 'none',
        endMarker: 'triangle',
        defaultLabel: 'Changed',
        labelOnByDefault: true,
        builtin: true,
        order: 9,
        dashPattern: 'dashed',
      }),
      preset({
        id: 'yes',
        name: 'Changed Yes',
        hex: '#FA342C',
        defaultLabel: 'Y',
        builtin: true,
        order: 10,
      }),
      preset({
        id: 'user-custom',
        name: 'Custom',
        hex: '#123456',
        startMarker: 'circle',
        endMarker: 'triangle',
        defaultLabel: 'Custom',
        labelOnByDefault: true,
        builtin: false,
        order: 0,
        dashPattern: 'dashed',
      }),
    ]);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: withSyncedSeeds([
        {
          id: 'user-custom',
          name: 'Custom',
          hex: '#123456',
          startMarker: 'circle',
          endMarker: 'triangle',
          defaultLabel: 'Custom',
          labelOnByDefault: true,
          builtin: false,
          order: 0,
          dashPattern: 'dashed',
        },
      ]),
    });
  });

  it('migrates user presets that collide with seed ids', async () => {
    stubClientStorage([
      preset({
        id: 'yes',
        name: 'My Yes',
        builtin: false,
        order: 5,
      }),
    ]);

    await expect(loadPresets()).resolves.toEqual({
      ok: true,
      value: withSyncedSeeds([
        {
          ...VALID_PRESET,
          id: 'yes-migrated',
          name: 'My Yes',
          builtin: false,
          order: 5,
        },
      ]),
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('colliding with seed preset id'),
      expect.objectContaining({ fromId: 'yes', toId: 'yes-migrated' }),
    );
  });
});
