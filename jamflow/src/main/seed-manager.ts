/**
 * JamFlow — Seed Manager (v1.0.4 Phase B S3 P0-3)
 *
 * 피그잼 Connector를 "씨앗(Seed)"으로 재사용하는 시스템.
 *
 * ## 배경
 * Figma Design 에디터에서 `figma.createConnector()` / `Connector.clone()`
 * 이 모두 차단되었으나(2025-08 추가 제약), **Frame으로 감싼 Connector를
 * `Frame.clone()`으로 복제하면 안의 Connector도 함께 복제됨**이
 * 2026-04-24 `dev-tools/wrap-clone-test`로 검증됨.
 *
 * ## P0-3 변경 (2026-04-27)
 * mirror 개념 제거. `seedFrame.clone()`은 기본적으로 `figma.currentPage`에
 * 복제본을 생성하므로(Figma Plugin API 공식 문서), 중간 mirror 프레임 없이
 * seedFrame에서 직접 clone 가능.
 * - `getOrCreateSeedMirrorFrame` 제거
 * - `resolveCachedMirrorNode` 제거
 * - `_seedMirrorFrameIdByPageId` Map 제거
 * - `removeSeedMirrorFrames` 제거 (dead code)
 * - 관련 helpers 전부 제거
 *
 * ## 책임
 * - 사용자 paste 감지 → Connector를 Frame에 래핑 + `__jamflow_seeds`
 *   페이지로 이동 + locked + pluginData 태깅
 * - 씨앗 상태 조회 (ready / missing / corrupt)
 * - 프리셋 적용된 Connector 복제 (Frame.clone → 추출 → 재바인딩 + setter)
 * - 씨앗 제거 (재주입 플로우)
 */

import type { SeedState, SeedPageData, SeedData, Preset } from '@shared/types';
import type { ConnectableNode } from './selection-controller';
import {
  PLUGIN_DATA_LINE_V2_KEY,
  PLUGIN_DATA_SEED_PAGE_KEY,
  PLUGIN_DATA_SEED_FRAME_KEY,
  MARKER_TO_STROKE_CAP,
} from '@shared/types';
import {
  SEED_PAGE_NAME,
  SEED_LINE_STROKE_WIDTH,
  SEED_LINE_CORNER_RADIUS,
  SEED_LINE_STROKE_JOIN,
  SEED_LINE_STROKE_ALIGN,
  SEED_PASTE_DETECT_DEBOUNCE_MS,
} from './constants';

// ── Paste 감지 상태 ──────────────────────────────────────────────────

let _pasteDetectTimer: ReturnType<typeof setTimeout> | null = null;
let _pendingDetectedConnectors = new Set<ConnectorNode>();
const _recentPluginCreatedConnectorIds = new Set<string>();
let _seedPasteWatchActive = true;
const PLUGIN_DATA_INTERNAL_CONNECTOR_KEY = 'jamflow-internal-connector' as const;
const RECENT_PLUGIN_CREATED_TTL_MS = 2_000;

type SeedInjectionCallback = (frameId: string) => void;
type SeedInjectionFailCallback = (reason: string) => void;
let _onInjected: SeedInjectionCallback | null = null;
let _onInjectionFailed: SeedInjectionFailCallback | null = null;

// ── 페이지 관리 ─────────────────────────────────────────────────────

/** 현재 문서에서 `__jamflow_seeds` 페이지를 찾아 반환 (없으면 null). */
export function findSeedPage(): PageNode | null {
  for (const page of figma.root.children) {
    if (page.type !== 'PAGE') continue;
    if (page.name === SEED_PAGE_NAME) return page;
  }
  return null;
}

export async function prepareSeedPageAccess(): Promise<void> {
  const page = findSeedPage();
  if (!page) return;
  if (page.id === figma.currentPage.id) return;
  try {
    await page.loadAsync();
  } catch (e) {
    console.warn('[JamFlow] prepareSeedPageAccess failed:', e);
  }
}

/** 씨앗 페이지를 보장한다 (없으면 생성 + pluginData 초기화). */
export function ensureSeedPage(): PageNode {
  const existing = findSeedPage();
  if (existing) return existing;

  const newPage = figma.createPage();
  newPage.name = SEED_PAGE_NAME;
  const pageData: SeedPageData = {
    pluginId: 'jamflow',
    seedVersion: '1.0.0',
    createdAt: new Date().toISOString(),
    seedFrameIds: [],
  };
  newPage.setPluginData(PLUGIN_DATA_SEED_PAGE_KEY, JSON.stringify(pageData));
  return newPage;
}

// ── 씨앗 조회 ────────────────────────────────────────────────────────

/** 씨앗 페이지 내 첫 번째 씨앗 Frame을 반환 (없으면 null). */
export function getCurrentSeedFrame(): FrameNode | null {
  const page = findSeedPage();
  if (!page) return null;
  for (const child of page.children) {
    if (child.type !== 'FRAME') continue;
    const raw = child.getPluginData(PLUGIN_DATA_SEED_FRAME_KEY);
    if (!raw) continue;
    try {
      const data = JSON.parse(raw) as SeedData;
      if (data.pluginId === 'jamflow' && data.kind === 'connector-seed') {
        return child;
      }
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * 씨앗 상태 판정.
 * - `missing`: 씨앗 페이지 또는 씨앗 Frame 없음
 * - `corrupt`: Frame은 있으나 안의 CONNECTOR가 사라짐 (부분 삭제)
 * - `ready`: 정상 사용 가능
 */
export function getSeedState(): SeedState {
  const page = findSeedPage();
  if (!page) return 'missing';
  const frame = getCurrentSeedFrame();
  if (!frame) return 'missing';
  const hasConnector = frame.children.some((c) => c.type === 'CONNECTOR');
  if (!hasConnector) return 'corrupt';
  return 'ready';
}

function setSeedPasteWatchActive(next: boolean): void {
  _seedPasteWatchActive = next;
  if (!next) {
    if (_pasteDetectTimer) {
      clearTimeout(_pasteDetectTimer);
      _pasteDetectTimer = null;
    }
    _pendingDetectedConnectors = new Set<ConnectorNode>();
  }
}

/**
 * paste 감지 watch 상태를 갱신한다.
 *
 * @param cachedState - 이미 조회된 상태가 있으면 전달 (deep scan 생략).
 *   없으면 getSeedState()를 직접 호출 (nodechange 경로에서 사용).
 *   selectionchange 경로에서는 반드시 cachedState를 전달해야 한다.
 */
export function syncSeedPasteWatchState(cachedState?: import('@shared/types').SeedState): void {
  const state = cachedState ?? getSeedState();
  setSeedPasteWatchActive(state !== 'ready');
}

/**
 * Figma가 endpoint/magnet setter 뒤 Connector를 endpoint Frame 자식으로
 * 재배치하는 경우가 있어 JamFlow Connector는 페이지 직속으로 되돌린다.
 * 씨앗 페이지에 있는 Connector는 seed wrapper 구조를 보존해야 하므로 건드리지 않는다.
 */
export function ensureConnectorOnPage(
  connector: ConnectorNode,
  page: PageNode = figma.currentPage,
): void {
  const containingPage = getContainingPage(connector);
  if (containingPage?.name === SEED_PAGE_NAME) return;
  if (connector.parent === page) return;
  page.appendChild(connector);
}

// ── 씨앗 승격 (Connector → Seed Frame) ──────────────────────────────

/**
 * 임의 Connector를 Frame으로 감싸 씨앗 페이지로 이동시킨다.
 * 이미 씨앗이 존재하면 에러를 던진다(중복 주입 방지, PRD 엣지 E3).
 *
 * @param connector paste로 생긴 원본 Connector
 * @param source 출처 힌트 (기본: pasted-from-figjam)
 * @returns 생성된 씨앗 Frame
 */
export function promoteConnectorToSeed(
  connector: ConnectorNode,
  source: 'pasted-from-figjam' | 'manual-inject' = 'pasted-from-figjam',
): FrameNode {
  if (getCurrentSeedFrame() != null) {
    throw new Error('SEED_ALREADY_EXISTS');
  }

  const seedPage = ensureSeedPage();

  // Frame 래핑 — Connector의 absoluteBoundingBox를 기준으로 여유 padding
  const frame = figma.createFrame();
  frame.name = '__jamflow_seed_frame__';
  frame.fills = [];
  frame.strokes = [];
  const bounds = connector.absoluteBoundingBox;
  const w = bounds ? Math.max(bounds.width + 40, 40) : 200;
  const h = bounds ? Math.max(bounds.height + 40, 40) : 100;
  frame.resize(w, h);

  // Connector를 Frame 자식으로 이동
  frame.appendChild(connector);

  // 씨앗 페이지로 이동
  seedPage.appendChild(frame);
  frame.x = 0;
  frame.y = 0;

  // pluginData 태깅
  const seedData: SeedData = {
    pluginId: 'jamflow',
    seedVersion: '1.0.0',
    kind: 'connector-seed',
    injectedAt: new Date().toISOString(),
    sourceHint: source,
    connectorNodeId: connector.id,
  };
  frame.setPluginData(PLUGIN_DATA_SEED_FRAME_KEY, JSON.stringify(seedData));

  // 페이지 pluginData 업데이트
  try {
    const rawPageData = seedPage.getPluginData(PLUGIN_DATA_SEED_PAGE_KEY);
    const pageData = (rawPageData ? JSON.parse(rawPageData) : {
      pluginId: 'jamflow',
      seedVersion: '1.0.0',
      createdAt: new Date().toISOString(),
      seedFrameIds: [],
    }) as SeedPageData;
    pageData.seedFrameIds = [frame.id];
    seedPage.setPluginData(PLUGIN_DATA_SEED_PAGE_KEY, JSON.stringify(pageData));
  } catch (e) {
    console.error('[JamFlow] Failed to update seed page pluginData:', e);
  }

  // Lock (사용자 실수 방지)
  frame.locked = true;
  return frame;
}

// ── 헬퍼: hex → RGB (0~1) ───────────────────────────────────────────

function hexToRGB(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace(/^#/, '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
  };
}

// ── 프리셋 스타일 덮어쓰기 ──────────────────────────────────────────

/**
 * 복제된 Connector에 프리셋을 적용한다.
 * setter 실패 시 개별 try-catch로 부분 적용을 허용한다
 * (Figma API 필드 writability가 환경별로 다를 수 있음).
 */
export function applyPresetToConnector(connector: ConnectorNode, preset: Preset): void {
  // 색
  try {
    connector.strokes = [{ type: 'SOLID', color: hexToRGB(preset.hex) }];
  } catch (e) {
    console.error('[JamFlow] applyPreset: strokes setter failed', e);
  }

  // 두께
  try {
    connector.strokeWeight = SEED_LINE_STROKE_WIDTH;
  } catch (e) {
    console.error('[JamFlow] applyPreset: strokeWeight setter failed', e);
  }

  // strokeJoin / strokeAlign / cornerRadius는 ConnectorNode 타입 정의에
  // 명시되지 않을 수 있어 unknown cast 경유.
  const c = connector as unknown as {
    strokeJoin?: string;
    strokeAlign?: string;
    cornerRadius?: number;
    connectorStartStrokeCap?: string;
    connectorEndStrokeCap?: string;
    connectorLineType?: string;
  };

  try { c.strokeJoin = SEED_LINE_STROKE_JOIN; } catch (e) { console.error('[JamFlow] strokeJoin setter failed', e); }
  try { c.strokeAlign = SEED_LINE_STROKE_ALIGN; } catch (e) { console.error('[JamFlow] strokeAlign setter failed', e); }
  try { c.cornerRadius = SEED_LINE_CORNER_RADIUS; } catch (e) { console.error('[JamFlow] cornerRadius setter failed', e); }

  // 마커 strokeCap
  try { c.connectorStartStrokeCap = MARKER_TO_STROKE_CAP[preset.startMarker] ?? 'NONE'; } catch (e) { console.error('[JamFlow] connectorStartStrokeCap setter failed', e); }
  try { c.connectorEndStrokeCap = MARKER_TO_STROKE_CAP[preset.endMarker] ?? 'ARROW_LINES'; } catch (e) { console.error('[JamFlow] connectorEndStrokeCap setter failed', e); }

  // 경로 타입: 항상 ELBOWED (L자, 피그잼 기본)
  try { c.connectorLineType = 'ELBOWED'; } catch (e) { console.error('[JamFlow] connectorLineType setter failed', e); }

  // v4.1: dashPattern — 점선 여부 (Figma strokeDashes 기반)
  // dashPattern 없는 구버전 Preset은 normalizePreset에서 'solid'로 채워짐
  const dashPat = preset.dashPattern ?? 'solid';
  try {
    (connector as unknown as { dashPattern?: number[] }).dashPattern =
      dashPat === 'dashed' ? [8, 8] : [];
  } catch (e) {
    console.error('[JamFlow] dashPattern setter failed', e);
  }
}

// ── Clone from Seed ─────────────────────────────────────────────────

export interface CloneFromSeedResult {
  connector: ConnectorNode;
}

/**
 * 씨앗을 복제해 새 Connector를 현재 페이지에 생성한다.
 *
 * P0-3 단순화: mirror 개념 제거.
 * `FrameNode.clone()`은 기본적으로 `figma.currentPage`에 복제본을 배치하므로
 * seedFrame에서 직접 clone()을 호출한다. seed page가 다른 page여도 동작한다.
 * (선행 조건: prepareSeedPageAccess()로 seed page가 이미 loadAsync됨)
 *
 * 플로우:
 * 1. seedFrame.clone() — currentPage에 자동 배치
 * 2. Connector를 clonedFrame에서 꺼내 현재 페이지 직속으로 재부모
 * 3. 빈 Frame 제거
 * 4. Connector에 재바인딩 + 프리셋 스타일 setter
 */
export function cloneFromSeed(
  preset: Preset,
  fromFrame: ConnectableNode,
  toFrame: ConnectableNode,
  expectedPageId?: string,
): CloneFromSeedResult {
  const targetPage = figma.currentPage;
  const pageId = expectedPageId ?? targetPage.id;
  if (targetPage.id !== pageId) throw new Error('PAGE_CHANGED');

  const seedFrame = getCurrentSeedFrame();
  if (!seedFrame) throw new Error('SEED_MISSING');

  const seedConnector = seedFrame.children.find((c) => c.type === 'CONNECTOR');
  if (!seedConnector) throw new Error('SEED_CORRUPT');

  // P0-3: seedFrame에서 직접 clone — currentPage에 자동 배치
  const clonedFrame = seedFrame.clone();

  if (figma.currentPage.id !== pageId) {
    try {
      clonedFrame.remove();
    } catch {
      // ignore
    }
    throw new Error('PAGE_CHANGED');
  }

  const clonedConnector = clonedFrame.children.find((c) => c.type === 'CONNECTOR') as
    | ConnectorNode
    | undefined;
  if (!clonedConnector) {
    clonedFrame.remove();
    throw new Error('CLONE_NO_CONNECTOR');
  }
  markConnectorAsPluginCreated(clonedConnector);

  // Connector를 Frame 밖으로 꺼내 현재 페이지 직속으로 이동
  targetPage.appendChild(clonedConnector);

  // 빈 Frame 제거
  try {
    clonedFrame.remove();
  } catch (e) {
    console.error('[JamFlow] cloneFromSeed: remove empty wrapper failed', e);
  }

  // 복제본은 잠금 해제 (씨앗은 locked지만 사용 인스턴스는 편집 가능해야)
  try { clonedConnector.locked = false; } catch { /* ignore */ }
  if (figma.currentPage.id !== pageId) {
    try {
      clonedConnector.remove();
    } catch {
      // ignore
    }
    throw new Error('PAGE_CHANGED');
  }

  // 재바인딩 (magnet AUTO로 피그잼 기본 동작 재현)
  try {
    clonedConnector.connectorStart = { endpointNodeId: fromFrame.id, magnet: 'AUTO' };
    clonedConnector.connectorEnd = { endpointNodeId: toFrame.id, magnet: 'AUTO' };

    // endpoint setter 과정에서 실제 reparent가 발생한 경우에만 페이지 직속 복구 1회 수행
    try {
      if (clonedConnector.parent !== targetPage) {
        ensureConnectorOnPage(clonedConnector, targetPage);
      }
    } catch (parentCheckError) {
      console.warn('[JamFlow] cloneFromSeed: parent re-check failed', parentCheckError);
      ensureConnectorOnPage(clonedConnector, targetPage);
    }
    if (figma.currentPage.id !== pageId) {
      throw new Error('PAGE_CHANGED');
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (message === 'PAGE_CHANGED') {
      try {
        clonedConnector.remove();
      } catch {
        // ignore
      }
      throw e;
    }
    const msg = e instanceof Error ? e.message : String(e);
    const stack = e instanceof Error ? e.stack : undefined;
    console.error(
      '[JamFlow] cloneFromSeed: rebind failed — message:', msg,
      'fromType:', fromFrame.type, 'fromName:', fromFrame.name,
      'toType:', toFrame.type, 'toName:', toFrame.name,
      'stack:', stack,
    );
    // 모든 rebind 실패에서 stray cloned connector 정리 — 다음 시도가 깨끗한 상태에서 시작하도록.
    // 안 하면 누적된 떠다니는 선이 후속 attempt까지 오염시킴 (사용자: "다 지워야 다시 됨").
    try { clonedConnector.remove(); } catch { /* ignore */ }
    throw new Error('REBIND_FAILED');
  }

  // 프리셋 적용
  applyPresetToConnector(clonedConnector, preset);
  if (figma.currentPage.id !== pageId) {
    try {
      clonedConnector.remove();
    } catch {
      // ignore
    }
    throw new Error('PAGE_CHANGED');
  }

  return { connector: clonedConnector };
}

// ── Paste 감지 리스너 ───────────────────────────────────────────────

/**
 * nodechange CREATE 이벤트에서 추출된 ConnectorNode ref 배열을 받아
 * 씨앗 주입 후보로 등록한다.
 *
 * P0-2 변경: id Set → ConnectorNode ref Set.
 * figma.on('documentchange') 경로는 제거됐고, 이 함수는
 * plugin-main 의 currentPage.on('nodechange') 에서만 호출된다.
 */
export function enqueueDetectedConnectorsForSeed(connectors: readonly ConnectorNode[]): void {
  syncSeedPasteWatchState();
  if (!_seedPasteWatchActive) return;
  if (connectors.length === 0) return;
  if (getSeedState() === 'ready') {
    setSeedPasteWatchActive(false);
    return;
  }

  let queued = false;
  for (const connector of connectors) {
    if (connector.removed) continue;
    if (_recentPluginCreatedConnectorIds.has(connector.id)) continue;
    if (!isEligibleSeedInjectionConnector(connector)) continue;

    _pendingDetectedConnectors.add(connector);
    queued = true;
  }
  if (!queued) return;

  // Debounce — paste 순간 여러 이벤트 발생 가능
  if (_pasteDetectTimer) clearTimeout(_pasteDetectTimer);
  _pasteDetectTimer = setTimeout(() => {
    _pasteDetectTimer = null;
    const pending = [..._pendingDetectedConnectors];
    _pendingDetectedConnectors = new Set<ConnectorNode>();
    tryInjectFromDetectedConnector(pending);
  }, SEED_PASTE_DETECT_DEBOUNCE_MS);
}

function tryInjectFromDetectedConnector(connectors: readonly ConnectorNode[] = []): void {
  syncSeedPasteWatchState();
  if (!_seedPasteWatchActive) return;

  // 씨앗 페이지 자체에서의 이벤트는 무시
  if (figma.currentPage.name === SEED_PAGE_NAME) return;

  for (const connector of connectors) {
    if (connector.removed) continue;
    if (!isEligibleSeedInjectionConnector(connector)) continue;

    try {
      const frame = promoteConnectorToSeed(connector, 'pasted-from-figjam');
      syncSeedPasteWatchState();
      _onInjected?.(frame.id);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      _onInjectionFailed?.(reason);
    }
    return;
  }
}

function isEligibleSeedInjectionConnector(connector: ConnectorNode): boolean {
  const page = getContainingPage(connector);
  if (page?.name === SEED_PAGE_NAME) return false;

  // JamFlow 이 seed clone 경로로 만든 Connector 는 nodechange 에 잡혀도
  // 씨앗 후보가 아니다. line pluginData 는 이후 붙지만, 최근 id와 내부 flag로
  // 이벤트 순서 차이를 막는다.
  if (isJamFlowCreatedConnector(connector)) return false;

  // selection 은 paste 후 debounce 동안 비거나 다른 노드로 바뀔 수 있다.
  // 후보 출처는 nodechange CREATE ConnectorNode ref 목록으로 제한한다.
  return true;
}

function getContainingPage(node: BaseNode): PageNode | null {
  let cursor: BaseNode | null = node;
  while (cursor) {
    if (cursor.type === 'PAGE') return cursor as PageNode;
    cursor = cursor.parent ?? null;
  }
  return null;
}

function isJamFlowCreatedConnector(connector: ConnectorNode): boolean {
  if (_recentPluginCreatedConnectorIds.has(connector.id)) return true;
  return hasPluginData(connector, PLUGIN_DATA_INTERNAL_CONNECTOR_KEY)
    || hasPluginData(connector, PLUGIN_DATA_LINE_V2_KEY);
}

function hasPluginData(node: BaseNode, key: string): boolean {
  try {
    return Boolean(node.getPluginData(key));
  } catch {
    return false;
  }
}

function markConnectorAsPluginCreated(connector: ConnectorNode): void {
  _recentPluginCreatedConnectorIds.add(connector.id);
  try {
    connector.setPluginData(PLUGIN_DATA_INTERNAL_CONNECTOR_KEY, 'seed-clone');
  } catch { /* ignore */ }

  setTimeout(() => {
    _recentPluginCreatedConnectorIds.delete(connector.id);
  }, RECENT_PLUGIN_CREATED_TTL_MS);
}

/** paste 감지 콜백 등록.
 * P0-2: figma.on('documentchange') 제거.
 * paste 감지는 plugin-main 의 currentPage.on('nodechange') 단일 경로.
 */
export function registerPasteListener(opts: {
  onInjected?: SeedInjectionCallback;
  onInjectionFailed?: SeedInjectionFailCallback;
  initialCachedState?: import('@shared/types').SeedState;
} = {}): void {
  _onInjected = opts.onInjected ?? null;
  _onInjectionFailed = opts.onInjectionFailed ?? null;
  // dynamic-page 모드에서 init 시점 deep scan 회피.
  // cachedState가 없으면 'unknown' 보수적 (watch active 유지) — 이후 refreshSeedCache 완료 후 정확한 상태로 갱신.
  syncSeedPasteWatchState(opts.initialCachedState ?? 'unknown');
}

/** paste 감지 cleanup (플러그인 종료 시).
 * P0-2: mirror cleanup 제거 (normal flow에서 all-pages scan 금지).
 * P0-3: _seedMirrorFrameIdByPageId Map 제거로 Map.clear() 호출도 제거.
 */
export async function unregisterPasteListener(): Promise<void> {
  if (_pasteDetectTimer) {
    clearTimeout(_pasteDetectTimer);
    _pasteDetectTimer = null;
  }
  _pendingDetectedConnectors = new Set<ConnectorNode>();
  _seedPasteWatchActive = true;
  _onInjected = null;
  _onInjectionFailed = null;
}

// ── 씨앗 제거 / 노출 ────────────────────────────────────────────────

/** 씨앗을 삭제한다 (재주입 플로우 또는 디버그 용도). */
export async function removeSeed(): Promise<boolean> {
  const frame = getCurrentSeedFrame();
  if (!frame) return false;
  try {
    frame.locked = false;
    frame.remove();
    // 페이지 자체는 보존 (다음 주입 시 재사용). pluginData만 리셋
    const page = findSeedPage();
    if (page) {
      const pageData: SeedPageData = {
        pluginId: 'jamflow',
        seedVersion: '1.0.0',
        createdAt: new Date().toISOString(),
        seedFrameIds: [],
      };
      page.setPluginData(PLUGIN_DATA_SEED_PAGE_KEY, JSON.stringify(pageData));
    }
    setSeedPasteWatchActive(true);
    return true;
  } catch (e) {
    console.error('[JamFlow] removeSeed failed:', e);
    return false;
  }
}

/** 씨앗 페이지로 viewport 이동 (디버그 / CEO 확인 버튼용). */
export async function revealSeedPage(): Promise<void> {
  const page = findSeedPage();
  if (!page) return;
  try {
    await figma.setCurrentPageAsync(page);
  } catch (e) {
    console.error('[JamFlow] revealSeedPage failed:', e);
  }
}
