import type { MainToUI, Preset } from '@shared/types';
import { SEED_PRESETS } from '@shared/types';
import { COPY } from '@shared/copy';
import { generateId } from './id';
import { saveActivePresetId, savePresets } from './storage';
import { normalizeHex, sanitizeText, validatePresetFields } from './validate';
import {
  getActivePresetId,
  getPresets,
  setActivePresetId,
  setPresets,
} from './state';

const PRESET_SAVE_FAILED_MESSAGE = '프리셋 저장에 실패했어요. 다시 시도해주세요';

function postToUI(msg: MainToUI): void {
  try {
    figma.ui.postMessage(msg);
  } catch (e) {
    console.error('[JamFlow] postToUI failed:', e);
  }
}

function postPresetSaveFailedToast(): void {
  postToUI({ type: 'toast', message: PRESET_SAVE_FAILED_MESSAGE, isError: true });
}

export function broadcastPresetsUpdate(): void {
  postToUI({
    type: 'presets-updated',
    presets: getPresets(),
    activePresetId: getActivePresetId(),
  });
}

export async function handleSetActivePreset(presetId: string): Promise<void> {
  // PR 6 (가이드 §13.1): 존재하지 않는 presetId는 storage에 저장하지 않음.
  // 잘못된 id로 인한 "활성 프리셋 없음" 상태를 방어.
  const presetExists = getPresets().some((preset) => preset.id === presetId);
  if (!presetExists) {
    postToUI({ type: 'toast', message: '존재하지 않는 프리셋이에요', isError: true });
    broadcastPresetsUpdate();
    return;
  }

  const prevActivePresetId = getActivePresetId();
  setActivePresetId(presetId);
  const saveActiveResult = await saveActivePresetId(presetId);
  if (!saveActiveResult.ok) {
    setActivePresetId(prevActivePresetId);
    postPresetSaveFailedToast();
    return;
  }
  broadcastPresetsUpdate();
}

export async function handleResetToSeeds(): Promise<void> {
  const prevPresets = getPresets();
  const prevActivePresetId = getActivePresetId();
  const nextPresets = SEED_PRESETS.map((preset) => ({ ...preset }));
  const nextActivePresetId = nextPresets[0]?.id ?? null;

  setPresets(nextPresets);
  setActivePresetId(nextActivePresetId);

  const savePresetsResult = await savePresets(getPresets());
  if (!savePresetsResult.ok) {
    setPresets(prevPresets);
    setActivePresetId(prevActivePresetId);
    postPresetSaveFailedToast();
    return;
  }
  const saveActiveResult = await saveActivePresetId(getActivePresetId() ?? '');
  if (!saveActiveResult.ok) {
    setPresets(prevPresets);
    setActivePresetId(prevActivePresetId);
    postPresetSaveFailedToast();
    return;
  }
  broadcastPresetsUpdate();
}

export async function handleSavePreset(fields: Omit<Preset, 'id' | 'order'>): Promise<void> {
  const validation = validatePresetFields({
    name: fields.name,
    hex: fields.hex,
    defaultLabel: fields.defaultLabel,
    startMarker: fields.startMarker,
    endMarker: fields.endMarker,
  });

  if (!validation.ok) {
    const firstError = Object.values(validation.errors)[0] ?? '입력 오류예요';
    postToUI({ type: 'toast', message: firstError, isError: true });
    return;
  }

  const presets = getPresets();

  const newPreset: Preset = {
    id: generateId(),
    name: sanitizeText(fields.name),
    hex: normalizeHex(fields.hex) ?? '#888888',
    startMarker: fields.startMarker,
    endMarker: fields.endMarker,
    defaultLabel: sanitizeText(fields.defaultLabel),
    labelOnByDefault: fields.labelOnByDefault,
    builtin: false,
    order: presets.length,
    dashPattern: fields.dashPattern ?? 'solid',
  };

  const prevActivePresetId = getActivePresetId();
  const nextPresets = [...presets, newPreset];
  setPresets(nextPresets);
  setActivePresetId(newPreset.id);
  const savePresetsResult = await savePresets(getPresets());
  if (!savePresetsResult.ok) {
    setPresets(presets);
    setActivePresetId(prevActivePresetId);
    postPresetSaveFailedToast();
    return;
  }
  const saveActiveResult = await saveActivePresetId(newPreset.id);
  if (!saveActiveResult.ok) {
    setPresets(presets);
    setActivePresetId(prevActivePresetId);
    postPresetSaveFailedToast();
    return;
  }
  broadcastPresetsUpdate();
}

export async function handleUpdatePreset(updated: Preset): Promise<void> {
  const presets = getPresets();
  const idx = presets.findIndex((preset) => preset.id === updated.id);
  if (idx === -1) {
    postToUI({ type: 'toast', message: '프리셋을 찾을 수 없어요', isError: true });
    return;
  }

  const existing = presets[idx];
  if (existing.builtin) {
    // builtin 프리셋은 라벨만 변경 허용. 색·마커·dash·이름은 거부.
    const labelChanged =
      updated.defaultLabel !== existing.defaultLabel
      || updated.labelOnByDefault !== existing.labelOnByDefault;
    const visualChanged =
      updated.hex !== existing.hex
      || updated.startMarker !== existing.startMarker
      || updated.endMarker !== existing.endMarker
      || updated.dashPattern !== existing.dashPattern
      || updated.name !== existing.name;
    if (visualChanged) {
      postToUI({ type: 'toast', message: COPY.errBuiltinUpdate, isError: true });
      return;
    }
    if (!labelChanged) return;
    const merged: Preset = {
      ...existing,
      defaultLabel: sanitizeText(updated.defaultLabel),
      labelOnByDefault: updated.labelOnByDefault,
    };
    const nextPresets = presets.map((preset, i) => i === idx ? merged : preset);
    setPresets(nextPresets);
    const savePresetsResult = await savePresets(getPresets());
    if (!savePresetsResult.ok) {
      setPresets(presets);
      postPresetSaveFailedToast();
      return;
    }
    broadcastPresetsUpdate();
    return;
  }

  const validation = validatePresetFields({
    name: updated.name,
    hex: updated.hex,
    defaultLabel: updated.defaultLabel,
    startMarker: updated.startMarker,
    endMarker: updated.endMarker,
  });

  if (!validation.ok) {
    const firstError = Object.values(validation.errors)[0] ?? '입력 오류예요';
    postToUI({ type: 'toast', message: firstError, isError: true });
    return;
  }

  // 이름 중복 허용 (id로 구분, ben 결정)
  const merged: Preset = {
    ...updated,
    builtin: existing.builtin,
    id: existing.id,
    order: existing.order,
    name: sanitizeText(updated.name),
    hex: normalizeHex(updated.hex) ?? existing.hex,
    defaultLabel: sanitizeText(updated.defaultLabel),
  };

  const nextPresets = presets.map((preset, i) => i === idx ? merged : preset);
  setPresets(nextPresets);
  const savePresetsResult = await savePresets(getPresets());
  if (!savePresetsResult.ok) {
    setPresets(presets);
    postPresetSaveFailedToast();
    return;
  }
  broadcastPresetsUpdate();
}

export async function handleDeletePreset(presetId: string): Promise<void> {
  const presets = getPresets();
  const preset = presets.find((item) => item.id === presetId);
  if (!preset) return;
  if (preset.builtin) {
    postToUI({ type: 'toast', message: COPY.errBuiltinDelete, isError: true });
    return;
  }

  const prevActivePresetId = getActivePresetId();
  const nextPresets = presets.filter((item) => item.id !== presetId).map((item, i) => ({ ...item, order: i }));
  setPresets(nextPresets);
  if (getActivePresetId() === presetId) {
    setActivePresetId(getPresets()[0]?.id ?? null);
    const saveActiveResult = await saveActivePresetId(getActivePresetId() ?? '');
    if (!saveActiveResult.ok) {
      setPresets(presets);
      setActivePresetId(prevActivePresetId);
      postPresetSaveFailedToast();
      return;
    }
  }
  const savePresetsResult = await savePresets(getPresets());
  if (!savePresetsResult.ok) {
    setPresets(presets);
    setActivePresetId(prevActivePresetId);
    postPresetSaveFailedToast();
    return;
  }
  broadcastPresetsUpdate();
}

export async function handleReorderPresets(orderedIds: string[]): Promise<void> {
  const presets = getPresets();
  const existingIds = new Set(presets.map((preset) => preset.id));
  const seenIds = new Set<string>();
  const duplicateIds = new Set<string>();
  const unknownIds = new Set<string>();

  for (const id of orderedIds) {
    if (seenIds.has(id)) {
      duplicateIds.add(id);
      continue;
    }
    seenIds.add(id);

    if (!existingIds.has(id)) {
      unknownIds.add(id);
    }
  }

  const missingIds = presets
    .map((preset) => preset.id)
    .filter((id) => !seenIds.has(id));

  if (
    orderedIds.length === 0 ||
    duplicateIds.size > 0 ||
    unknownIds.size > 0 ||
    missingIds.length > 0 ||
    orderedIds.length !== presets.length
  ) {
    console.warn('[JamFlow] Rejected preset reorder: orderedIds mismatch', {
      orderedIds,
      existingIds: Array.from(existingIds),
      missingIds,
      unknownIds: Array.from(unknownIds),
      duplicateIds: Array.from(duplicateIds),
    });
    postToUI({ type: 'toast', message: '프리셋 순서를 저장할 수 없어요. 다시 시도해주세요', isError: true });
    return;
  }

  const presetsById = new Map(presets.map((preset) => [preset.id, preset]));
  const nextPresets = orderedIds.map((id, i) => ({ ...presetsById.get(id)!, order: i }));
  setPresets(nextPresets);
  const savePresetsResult = await savePresets(getPresets());
  if (!savePresetsResult.ok) {
    setPresets(presets);
    postPresetSaveFailedToast();
    return;
  }
  broadcastPresetsUpdate();
}
