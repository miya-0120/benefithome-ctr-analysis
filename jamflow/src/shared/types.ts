/**
 * JamFlow — Shared Types (PRD Part 9, v1.0.3)
 * 순수 타입만. Figma API / Preact 의존성 없음.
 *
 * v1.0.3 전환으로 다음은 전부 폐기됨:
 * - LineData v1.0.0 (anchors/pathTemplate/waypoints 기반 Vector 스키마)
 * - LineGroup / Handle / HandleKind / Waypoint / AnchorSide / MarkerStyle
 * - PLUGIN_DATA_MARKER_KEY / PLUGIN_DATA_HANDLE_KEY
 * - Realign 메시지, Spike 호환 메시지
 *
 * v4.1: dashPattern 필드 추가 (Preset)
 * v5: LineData.overrides 추가 (선 편집 모드 개별 오버라이드)
 */

// ── Preset ──────────────────────────────────────────────────────────

export type MarkerType = 'none' | 'line-arrow' | 'triangle-arrow' | 'triangle' | 'diamond' | 'circle';

/** 선 패턴. 기본값 'solid'. */
export type DashPattern = 'solid' | 'dashed';

export interface Preset {
  id: string;                  // uuid v4 (builtin: 'default' | 'yes' | 'no')
  name: string;                // 1~20자
  hex: string;                 // "#RRGGBB" 대문자 정규화
  startMarker: MarkerType;
  endMarker: MarkerType;
  defaultLabel: string;        // 0~50자
  labelOnByDefault: boolean;
  builtin: boolean;            // legacy flag; 동작 제어에는 사용하지 않음
  order: number;               // 정렬 순서 (0-based)
  dashPattern: DashPattern;    // v4.1 추가. 기본값 'solid'
}

// ── LineData v1.1.0 (Seed+Clone 경로) ───────────────────────────────

/**
 * v1.0.3 Seed+Clone 경로의 단일 LineData 스키마.
 *
 * v1.0.0 대비 삭제된 필드:
 * - `anchors`: Connector의 `magnet: 'AUTO'`가 자동 처리
 * - `pathTemplate`: `connectorLineType`이 자동 처리
 * - `waypoints`: Figma 네이티브 Connector 핸들이 자동 관리
 * - `nodeIds.line` → `nodeIds.connector`로 변경
 * - `nodeIds.startMarker` / `endMarker`: Connector strokeCap setter로 대체
 */
export interface LineData {
  pluginId: 'jamflow';
  version: '1.1.0';
  _complete: true;
  presetId: string;
  fromNodeId: string;
  toNodeId: string;
  label: {
    enabled: boolean;
    text: string;
    nodeId: string | null;
  };
  nodeIds: {
    connector: string;
    label?: string | null;
  };
  /**
   * v5: 선 편집 모드에서 이 선만의 스타일 오버라이드.
   * undefined → 프리셋 정의 그대로 표시.
   * 마이그레이션 불필요 (옵셔널, 기존 LineData는 undefined로 처리).
   */
  overrides?: {
    hex?: string;
    startMarker?: MarkerType;
    endMarker?: MarkerType;
    dashPattern?: DashPattern;
    label?: string;
  };
}

export interface LineSummary {
  connectorId: string;
  presetId: string;
  labelEnabled: boolean;
  labelLen: number;
  overrideHex?: string;
}

/**
 * 호환 별칭. `line-creator.ts` 내부 타입 가독성용.
 * 신규 코드는 `LineData` 직접 사용 권장.
 */
export type LineDataV2 = LineData;

/** LineData 저장용 pluginData 키 (v1.0.0 key `jamflow-line`과 격리) */
export const PLUGIN_DATA_LINE_KEY = 'jamflow-line-v2' as const;

/** 호환 별칭 — 기존 호출부가 전부 교체되면 제거 */
export const PLUGIN_DATA_LINE_V2_KEY = PLUGIN_DATA_LINE_KEY;

// ── UI ↔ Main 메시지 ─────────────────────────────────────────────────

export type MainToUI =
  | { type: 'init'; presets: Preset[]; activePresetId: string | null; onboardingDismissed: boolean; unlocked: boolean }
  | { type: 'presets-updated'; presets: Preset[]; activePresetId: string | null }
  | { type: 'selection-changed'; selectionState: SelectionState }
  | { type: 'line-data'; connectorId: string; lineData: LineData | null }
  | {
      type: 'connect-frames-result';
      ok: boolean;
      requestId?: string;
      reason?: 'busy' | 'validation-failed' | 'missing-preset' | 'create-failed' | 'unexpected-error';
    }
  | { type: 'stale-lines-found'; count: number; orphanCount: number }
  | { type: 'error'; message: string }
  | { type: 'toast'; message: string; isError?: boolean }
  // v1.0.3 Seed 시스템
  | { type: 'seed-state'; state: SeedState; seedFrameId: string | null }
  | { type: 'seed-injected'; seedFrameId: string }
  | { type: 'seed-injection-failed'; reason: string }
  // P1-7: on-demand selection detail (race-safe — selectionSeq echoing)
  | { type: 'selection-detail'; selectionSeq: number; selectionState: SelectionState }
  // P2-9: maintenance action result
  | { type: 'maintenance-result'; result: MaintenanceResult }
  | { type: 'maintenance-error'; kind: MaintenanceKind; reason: 'busy' | 'needs-ack' | 'unexpected-error'; message: string };

export type UIToMain =
  | { type: 'ui-ready' }
  | { type: 'close' }
  | { type: 'resize'; width: number; height: number }
  | { type: 'connect-frames'; requestId?: string }
  | { type: 'set-active-preset'; presetId: string }
  | { type: 'save-preset'; preset: Omit<Preset, 'id' | 'order'> }
  | { type: 'update-preset'; preset: Preset }
  | { type: 'delete-preset'; presetId: string }
  | { type: 'reorder-presets'; orderedIds: string[] }
  | { type: 'clean-orphans' }
  | { type: 'dismiss-onboarding' }
  | { type: 'toggle-label'; enabled: boolean }
  | { type: 'reset-to-seeds' }
  | { type: 'set-connector-magnet'; connectorId: string; endpoint: 'start' | 'end'; magnet: ConnectorMagnet }
  // v1.0.3 Seed 시스템
  | { type: 'request-seed-status' }
  | { type: 'remove-seed' }
  | { type: 'reveal-seed-page' }
  | { type: 'reapply-preset-to-line'; connectorId: string; presetId: string }
  | { type: 'request-line-data'; connectorId: string }
  // v5: 선 편집 모드 — 개별 선 오버라이드 (PR 3: replace 모델 도입, mode 필수)
  | { type: 'update-line'; connectorId: string; overrides: NonNullable<LineData['overrides']>; mode: 'replace' }
  // P1-7: on-demand selection detail 요청
  | { type: 'request-selection-detail'; selectionSeq: number }
  // password gate — UI에서 SHA-256 검증 성공 시 main에 통보 → clientStorage 영속
  | { type: 'set-unlocked'; unlocked: boolean };

// ── SelectionState ───────────────────────────────────────────────────

/** Figma ConnectorEndpoint.magnet 값 (Design 에서 지원되는 5개만 노출) */
export type ConnectorMagnet = 'AUTO' | 'TOP' | 'BOTTOM' | 'LEFT' | 'RIGHT' | 'CENTER';

export type SelectionState =
  | { kind: 'empty' }
  | { kind: 'single-frame'; nodeId: string; nodeName: string }
  | {
      kind: 'two-frames';
      fromId: string;
      toId: string;
      fromName: string;
      toName: string;
      alreadyConnected: boolean;
      existingConnectorId?: string;
      existingPresetId?: string;
      existingLine?: LineSummary;
      startMagnet?: ConnectorMagnet;
      endMagnet?: ConnectorMagnet;
    }
  | { kind: 'multi-frames'; count: number }
  | {
      kind: 'single-line';
      line: LineSummary;
      fromName: string;
      toName: string;
      startMagnet: ConnectorMagnet;
      endMagnet: ConnectorMagnet;
    }
  | { kind: 'multi-lines'; count: number }
  | { kind: 'editing-label' }
  | { kind: 'mixed' }
  | { kind: 'unsupported' };

// ── clientStorage keys ───────────────────────────────────────────────

export const STORAGE_KEYS = {
  PRESETS: 'jamflow.presets',
  ACTIVE_PRESET_ID: 'jamflow.activePresetId',
  SETTINGS: 'jamflow.settings',
  VERSION: 'jamflow.version',
} as const;

// ── Seed presets (PRD 6.1.1) ────────────────────────────────────────

export const SEED_PRESETS: Preset[] = [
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
    id: 'yes',
    name: 'Yes',
    hex: '#079171',
    startMarker: 'circle',
    endMarker: 'line-arrow',
    defaultLabel: '',
    labelOnByDefault: false,
    builtin: true,
    order: 1,
    dashPattern: 'solid',
  },
  {
    id: 'no',
    name: 'No',
    hex: '#FA342C',
    startMarker: 'circle',
    endMarker: 'line-arrow',
    defaultLabel: '',
    labelOnByDefault: false,
    builtin: true,
    order: 2,
    dashPattern: 'solid',
  },
];

// ── Point / Rect (좌표 기본 타입) ────────────────────────────────────

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ── StorageSettings (clientStorage 설정 객체) ────────────────────────

export interface StorageSettings {
  onboardingDismissed: boolean;
  /** password gate 통과 여부. true면 PasswordGate skip하고 본 panel 진입. */
  unlocked?: boolean;
  [key: string]: unknown;
}

// ── StorageError / StorageResult ─────────────────────────────────────

export type StorageErrorCode =
  | 'QUOTA_EXCEEDED'
  | 'JSON_PARSE_FAILED'
  | 'KEY_NOT_FOUND'
  | 'UNKNOWN';

export interface StorageError {
  code: StorageErrorCode;
  message: string;
  cause?: unknown;
}

export type StorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StorageError };

// ── v1.0.3 Seed System (PRD 6.2 재작성) ──────────────────────────────

export type SeedState = 'ready' | 'missing' | 'corrupt' | 'unknown';

export interface SeedPageData {
  pluginId: 'jamflow';
  seedVersion: '1.0.0';
  createdAt: string;
  seedFrameIds: string[];
}

export interface SeedData {
  pluginId: 'jamflow';
  seedVersion: '1.0.0';
  kind: 'connector-seed';
  injectedAt: string;
  sourceHint: 'pasted-from-figjam' | 'manual-inject';
  connectorNodeId: string;
}

export const PLUGIN_DATA_SEED_PAGE_KEY = 'jamflow-seed-page' as const;
export const PLUGIN_DATA_SEED_FRAME_KEY = 'jamflow-seed-frame' as const;

// ── Preset → Figma Connector strokeCap 매핑 ─────────────────────────

/**
 * 프리셋 MarkerType → Connector strokeCap 값 변환 매핑.
 * `connectorStartStrokeCap` / `connectorEndStrokeCap` setter에 적용.
 */
export const MARKER_TO_STROKE_CAP: Record<MarkerType, ConnectorStrokeCap> = {
  none: 'NONE',
  'line-arrow': 'ARROW_LINES',
  'triangle-arrow': 'ARROW_EQUILATERAL',
  // Figma의 TRIANGLE_FILLED은 apex가 라인 안쪽으로 향해 흐름 방향 표현 불가.
  // ARROW_EQUILATERAL이 흐름 방향으로 향하는 삼각형 화살표를 그려준다.
  triangle: 'ARROW_EQUILATERAL',
  diamond: 'DIAMOND_FILLED',
  circle: 'CIRCLE_FILLED',
} as const;

// ── P1-7: SelectionStateLite / SelectionDetail ───────────────────────
//
// selectionchange 이벤트에서는 Lite (가벼운 정보, page scan 0회)만 계산.
// UI가 패널을 표시·조작할 시점에 request-selection-detail 을 보내면
// main 이 Detail (endpoint name, magnet 등)을 계산해서 selection-detail 로 응답.
//
// 현재(P1-7) 시점: 타입 정의만. 실제 메시지 wire-up은 추후 phase에서 적용.
// 기존 selection-changed / SelectionState 는 하위 호환 유지.

/**
 * selectionchange 즉시 계산 가능한 경량 선택 정보.
 * page scan 0회. 선택된 노드 ref에서 직접 읽을 수 있는 것만 포함.
 */
export type SelectionStateLite =
  | { kind: 'empty' }
  | { kind: 'single-frame'; nodeId: string; nodeName: string }
  | {
      kind: 'two-frames';
      fromId: string;
      toId: string;
      fromName: string;
      toName: string;
      /** attachedConnectors 기반 — O(1) endpoint id 매칭만 수행 */
      alreadyConnected: boolean;
      existingConnectorId?: string;
      existingPresetId?: string;
      existingLine?: LineSummary;
    }
  | { kind: 'multi-frames'; count: number }
  | { kind: 'single-line'; line: LineSummary }
  | { kind: 'multi-lines'; count: number }
  | { kind: 'editing-label' }
  | { kind: 'mixed' }
  | { kind: 'unsupported' };

/**
 * UI 패널 표시 시점에 on-demand로 계산되는 상세 선택 정보.
 * getNodeByIdSync(O(1)) 사용. page scan 0회.
 * endpoint name, magnet 등 node ref 접근이 필요한 정보만 포함.
 */
export type SelectionDetail =
  | { kind: 'two-frames'; fromName: string; toName: string; startMagnet?: ConnectorMagnet; endMagnet?: ConnectorMagnet }
  | { kind: 'single-line'; fromName: string; toName: string; startMagnet: ConnectorMagnet; endMagnet: ConnectorMagnet };

/**
 * Detail 요청에 사용할 selection 식별자.
 * race condition 방어: UI가 요청 시 보낸 selectionKey를 main이 그대로 echoing.
 * UI는 selectionKey가 현재 selection과 일치할 때만 Detail을 적용.
 */
export type SelectionDetailRequest = {
  /** selection-changed 시 부여된 단조 증가 카운터 */
  selectionSeq: number;
};

// ── P2-9: Maintenance Actions ─────────────────────────────────────────

/**
 * maintenance action 종류.
 * current-* : current-page 범위 (경량, ack 불필요)
 * all-pages-* : 전체 페이지 범위 (무거운 작업, ack 필요)
 */
export type MaintenanceKind =
  | 'current-repair'
  | 'current-mirror-cleanup'
  | 'all-pages-repair'
  | 'all-pages-mirror-cleanup'
  | 'all-pages-stale-cleanup'
  | 'refresh-seed-cache';

/**
 * maintenance action 결과.
 * warnings : 한도 도달, 일부 페이지 unload 등 경고 메시지 배열
 * truncated : 결과가 부분적임 (스캔 한도 도달)
 * capExceeded : SCAN_MAX_* 한도에 도달했음을 명시
 * progressUpdates : 페이지 단위 진행 로그 (all-pages 한정)
 */
export interface MaintenanceResult {
  kind: MaintenanceKind;
  scope: 'current-page' | 'all-pages';
  summary: string;
  warnings: string[];
  truncated: boolean;
  capExceeded: boolean;
  progressUpdates: string[];
  /** 제거된 노드 수 (repair / mirror-cleanup) */
  removedCount?: number;
  /** 발견된 stale 항목 수 (stale-cleanup) */
  staleCount?: number;
}


// ── P2-9: UIToMain maintenance messages ──────────────────────────────
// (위 UIToMain union에 직접 추가할 수 없으므로, 별도 타입으로 선언 후
//  message-router.ts에서 cast + narrowing으로 처리)

export type UIToMainMaintenance =
  | { type: 'request-maintenance-current-repair' }
  | { type: 'request-maintenance-current-mirror-cleanup' }
  | {
      type: 'request-maintenance-all-pages-repair';
      /** 무거운 작업임을 사용자가 명시 동의 — 없거나 false면 busy 오류 반환 */
      ack: true;
    }
  | {
      type: 'request-maintenance-all-pages-mirror-cleanup';
      ack: true;
    }
  | {
      type: 'request-maintenance-all-pages-stale-cleanup';
      ack: true;
    }
  | { type: 'request-maintenance-refresh-seed-cache' };

// ── PR 3: line-style domain re-export ────────────────────────────────
// 새 코드는 직접 `@shared/domain/line-style`을 import해도 OK.
// 외부 사용처가 많은 경우를 대비해 barrel로도 노출.

export type { LineStyle, LineOverrides } from './domain/line-style';
export {
  presetToLineStyle,
  resolveLineStyle,
  deriveLineOverrides,
  isEmptyLineOverrides,
  hasVisualStyleOverrides,
  hasLabelOverride,
} from './domain/line-style';

