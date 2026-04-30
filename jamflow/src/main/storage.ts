/**
 * JamFlow — Storage Layer (Phase 1 Day 3)
 *
 * clientStorage 추상화 레이어.
 * - 직접 clientStorage를 호출하는 곳은 이 파일뿐.
 * - 모든 함수는 `StorageResult<T>` 를 반환 (throw 금지).
 * - 순수 함수 분리 (serialize / deserialize / validate) → 단위 테스트 가능.
 *
 * 제약:
 * - E-03: VectorNetwork read 금지. LineData는 논리 좌표만 저장.
 * - 용량 초과 시 QUOTA_EXCEEDED 에러 반환.
 * - JSON 파싱 실패 시 JSON_PARSE_FAILED 에러 반환.
 *
 * code-reviewer 반영 (v1.1):
 * - LINE_KEY_PREFIX 상수화 (DRY — 'jamflow.line.' 중복 제거)
 * - loadAllLines silent skip → console.warn 추가 (스토리지 오염 감지)
 *
 * v4.1: dashPattern 마이그레이션 — 기존 저장 Preset에 없으면 'solid'로 채움
 */

import { MARKER_TO_STROKE_CAP, STORAGE_KEYS } from '@shared/types';
import type {
  Preset,
  StorageResult,
  StorageError,
  StorageSettings,
} from '@shared/types';
import { SEED_PRESETS } from '@shared/types';

// ── 내부 유틸 ────────────────────────────────────────────────────────

function wrapError(code: StorageError['code'], message: string, cause?: unknown): StorageError {
  return { code, message, cause };
}

function ok<T>(value: T): StorageResult<T> {
  return { ok: true, value };
}

function fail<T>(error: StorageError): StorageResult<T> {
  return { ok: false, error };
}

// ── JSON 직렬화 / 역직렬화 (순수 함수 — 테스트 가능) ─────────────────

export function serializeJson<T>(value: T): StorageResult<string> {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) {
      return fail(wrapError('UNKNOWN', 'JSON.stringify returned undefined'));
    }
    return ok(serialized);
  } catch (e) {
    return fail(wrapError('UNKNOWN', 'JSON serialization failed', e));
  }
}

export function deserializeJson<T>(raw: string | undefined | null): StorageResult<T> {
  if (raw === undefined || raw === null || raw === '') {
    return fail(wrapError('KEY_NOT_FOUND', 'No data found'));
  }
  try {
    const value = JSON.parse(raw) as T;
    return ok(value);
  } catch (e) {
    return fail(wrapError('JSON_PARSE_FAILED', 'JSON.parse failed', e));
  }
}

// ── Preset 검증 (순수 함수 — 테스트 가능) ──────────────────────────

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_MARKERS = new Set(Object.keys(MARKER_TO_STROKE_CAP));
const LEGACY_MARKER_ALIASES: Record<string, Preset['startMarker']> = {
  arrow: 'line-arrow',
};

/**
 * defaultLabel undefined 허용 (레거시 호환).
 * dashPattern undefined 허용 (v4.1 이전 저장 데이터 호환 — normalizePreset에서 'solid'로 채움).
 */
type StoredMarkerType = Preset['startMarker'] | 'arrow';

type StoredPreset = Omit<Preset, 'startMarker' | 'endMarker' | 'defaultLabel' | 'dashPattern'> & {
  startMarker: StoredMarkerType;
  endMarker: StoredMarkerType;
  defaultLabel?: string;
  dashPattern?: string;
};

function seedPresets(): Preset[] {
  return SEED_PRESETS.map((preset) => ({ ...preset }));
}

function createMigratedPresetId(baseId: string, takenIds: Set<string>): string {
  const trimmedBase = baseId.trim().length > 0 ? baseId.trim() : 'preset';
  let candidate = `${trimmedBase}-migrated`;
  let suffix = 1;
  while (takenIds.has(candidate)) {
    candidate = `${trimmedBase}-migrated-${suffix}`;
    suffix += 1;
  }
  takenIds.add(candidate);
  return candidate;
}

function syncSeedPresets(presets: Preset[]): Preset[] {
  const seedIds = new Set(SEED_PRESETS.map((preset) => preset.id));
  const takenIds = new Set(SEED_PRESETS.map((preset) => preset.id));
  const userPresets: Array<{ preset: Preset; index: number }> = [];

  for (let index = 0; index < presets.length; index += 1) {
    const preset = presets[index];

    if (seedIds.has(preset.id)) {
      if (preset.builtin === false) {
        const migratedId = createMigratedPresetId(preset.id, takenIds);
        userPresets.push({ preset: { ...preset, id: migratedId }, index });
        console.warn('[JamFlow] Migrated user preset id colliding with seed preset id', {
          fromId: preset.id,
          toId: migratedId,
        });
      }
      continue;
    }

    if (takenIds.has(preset.id)) {
      const migratedId = createMigratedPresetId(preset.id, takenIds);
      userPresets.push({ preset: { ...preset, id: migratedId }, index });
      console.warn('[JamFlow] Migrated duplicate preset id from storage', {
        fromId: preset.id,
        toId: migratedId,
      });
      continue;
    }

    takenIds.add(preset.id);
    userPresets.push({ preset, index });
  }

  userPresets.sort((a, b) => {
    if (a.preset.order !== b.preset.order) return a.preset.order - b.preset.order;
    return a.index - b.index;
  });

  const syncedSeeds = SEED_PRESETS.map((preset, index) => ({ ...preset, order: index }));
  const syncedUsers = userPresets.map(({ preset }, index) => ({
    ...preset,
    order: syncedSeeds.length + index,
  }));

  return [...syncedSeeds, ...syncedUsers];
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * 마커 타입 정규화.
 * - legacy 'arrow'를 'line-arrow'로 마이그레이션
 * - preset/lineData.overrides 공통으로 재사용
 */
export function normalizeMarkerType(value: unknown): Preset['startMarker'] | null {
  if (typeof value !== 'string') return null;
  if (value in LEGACY_MARKER_ALIASES) {
    return LEGACY_MARKER_ALIASES[value];
  }
  if (VALID_MARKERS.has(value)) {
    return value as Preset['startMarker'];
  }
  return null;
}

function isValidMarker(value: unknown): value is StoredMarkerType {
  return normalizeMarkerType(value) !== null;
}

function warnInvalidPreset(fields: string[], value: unknown): void {
  console.warn(`[JamFlow] Invalid preset fields: ${fields.join(', ')}`, { preset: value });
}

export function isValidPreset(value: unknown): value is StoredPreset {
  if (typeof value !== 'object' || value === null) {
    console.warn('[JamFlow] Invalid preset: expected object', { preset: value });
    return false;
  }

  const obj = value as Record<string, unknown>;
  const failedFields: string[] = [];

  if (!isNonEmptyString(obj['id'])) failedFields.push('id');
  if (!isNonEmptyString(obj['name'])) failedFields.push('name');
  if (typeof obj['hex'] !== 'string' || !HEX_COLOR_RE.test(obj['hex'])) failedFields.push('hex');
  if (
    typeof obj['order'] !== 'number' ||
    !Number.isFinite(obj['order']) ||
    !Number.isInteger(obj['order']) ||
    obj['order'] < 0
  ) {
    failedFields.push('order');
  }
  if (!isValidMarker(obj['startMarker'])) failedFields.push('startMarker');
  if (!isValidMarker(obj['endMarker'])) failedFields.push('endMarker');
  if (typeof obj['labelOnByDefault'] !== 'boolean') failedFields.push('labelOnByDefault');
  if (typeof obj['builtin'] !== 'boolean') failedFields.push('builtin');
  if (obj['defaultLabel'] !== undefined && typeof obj['defaultLabel'] !== 'string') {
    failedFields.push('defaultLabel');
  }
  // dashPattern: undefined (구버전 데이터)도 허용. 값이 있으면 'solid' | 'dashed'만.
  if (
    obj['dashPattern'] !== undefined &&
    obj['dashPattern'] !== 'solid' &&
    obj['dashPattern'] !== 'dashed'
  ) {
    failedFields.push('dashPattern');
  }

  if (failedFields.length > 0) {
    warnInvalidPreset(failedFields, value);
    return false;
  }

  return true;
}

/**
 * v4.1 마이그레이션 포함 normalizePreset.
 * - startMarker/endMarker legacy 'arrow' → 'line-arrow'
 * - defaultLabel undefined → ''
 * - dashPattern undefined → 'solid' (기존 사용자 데이터 호환)
 */
function normalizePreset(preset: StoredPreset): Preset {
  const normalizedStartMarker = normalizeMarkerType(preset.startMarker) ?? 'none';
  const normalizedEndMarker = normalizeMarkerType(preset.endMarker) ?? 'line-arrow';
  return {
    ...preset,
    startMarker: normalizedStartMarker,
    endMarker: normalizedEndMarker,
    defaultLabel: preset.defaultLabel ?? '',
    dashPattern: (preset.dashPattern === 'solid' || preset.dashPattern === 'dashed')
      ? preset.dashPattern
      : 'solid',
  };
}

// ── clientStorage 래퍼 (비동기) ──────────────────────────────────────

async function storageSet(key: string, value: unknown): Promise<StorageResult<void>> {
  const serialized = serializeJson(value);
  if (!serialized.ok) return fail(serialized.error);

  try {
    await figma.clientStorage.setAsync(key, serialized.value);
    return ok(undefined);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const isQuota = msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('storage');
    const code: StorageError['code'] = isQuota ? 'QUOTA_EXCEEDED' : 'UNKNOWN';
    return fail(wrapError(code, `clientStorage.setAsync failed: ${msg}`, e));
  }
}

async function storageGet<T>(key: string): Promise<StorageResult<T>> {
  try {
    const raw: unknown = await figma.clientStorage.getAsync(key);
    if (raw === undefined || raw === null) {
      return fail(wrapError('KEY_NOT_FOUND', `Key not found: ${key}`));
    }
    if (typeof raw === 'string') {
      return deserializeJson<T>(raw);
    }
    return ok(raw as T);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return fail(wrapError('UNKNOWN', `clientStorage.getAsync failed: ${msg}`, e));
  }
}

// ── Preset CRUD ──────────────────────────────────────────────────────

export async function savePresets(presets: Preset[]): Promise<StorageResult<void>> {
  return storageSet(STORAGE_KEYS.PRESETS, presets);
}

export async function loadPresets(): Promise<StorageResult<Preset[]>> {
  const result = await storageGet<unknown>(STORAGE_KEYS.PRESETS);

  if (!result.ok) {
    if (result.error.code === 'KEY_NOT_FOUND' || result.error.code === 'JSON_PARSE_FAILED') {
      if (result.error.code === 'JSON_PARSE_FAILED') {
        console.warn('[JamFlow] Failed to parse stored presets; falling back to seed presets', result.error);
      }
      return ok(seedPresets());
    }
    return fail(result.error);
  }

  if (!Array.isArray(result.value)) {
    console.warn('[JamFlow] Stored presets are not an array; falling back to seed presets', {
      presets: result.value,
    });
    return ok(seedPresets());
  }

  if (result.value.length === 0) {
    console.warn('[JamFlow] Stored presets are empty; falling back to seed presets');
    return ok(seedPresets());
  }

  const validPresets = (result.value as unknown[]).filter(isValidPreset);
  if (validPresets.length !== result.value.length) {
    console.warn('[JamFlow] Stored presets failed validation; falling back to seed presets');
    return ok(seedPresets());
  }

  const normalizedPresets = validPresets.map(normalizePreset);
  return ok(syncSeedPresets(normalizedPresets));
}

export async function saveActivePresetId(presetId: string): Promise<StorageResult<void>> {
  return storageSet(STORAGE_KEYS.ACTIVE_PRESET_ID, presetId);
}

export async function loadActivePresetId(): Promise<StorageResult<string>> {
  const result = await storageGet<string>(STORAGE_KEYS.ACTIVE_PRESET_ID);
  if (!result.ok) {
    if (result.error.code === 'KEY_NOT_FOUND') {
      return ok('default');
    }
    return fail(result.error);
  }
  if (typeof result.value !== 'string') {
    return ok('default');
  }
  return ok(result.value);
}

// ── Settings ─────────────────────────────────────────────────────────

export async function saveSettings(settings: StorageSettings): Promise<StorageResult<void>> {
  return storageSet(STORAGE_KEYS.SETTINGS, settings);
}

export async function loadSettings(): Promise<StorageResult<StorageSettings>> {
  const result = await storageGet<StorageSettings>(STORAGE_KEYS.SETTINGS);
  if (!result.ok) {
    if (result.error.code === 'KEY_NOT_FOUND') {
      return ok({ onboardingDismissed: false, unlocked: false });
    }
    return fail(result.error);
  }
  return ok(result.value);
}

// ── 버전 관리 ─────────────────────────────────────────────────────────

export async function loadStorageVersion(): Promise<StorageResult<string>> {
  const result = await storageGet<string>(STORAGE_KEYS.VERSION);
  if (!result.ok) {
    if (result.error.code === 'KEY_NOT_FOUND') {
      return ok('0.0.0');
    }
    return fail(result.error);
  }
  return ok(typeof result.value === 'string' ? result.value : '0.0.0');
}

export async function saveStorageVersion(version: string): Promise<StorageResult<void>> {
  return storageSet(STORAGE_KEYS.VERSION, version);
}
