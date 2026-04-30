/**
 * JamFlow — Line Creator (네이티브 Connector 씨앗 클론 방식)
 *
 * PRD 6.2 — 씨앗 Frame.clone() → 안의 Connector 추출 + 재바인딩 + 프리셋 setter.
 * Vector 직접 그리기·자동 앵커·경로 계산·마커 렌더링은 모두 폐기됨(S9).
 *
 * 동기 블록 보장:
 * - loadFontAsync는 sync block 이전 완료.
 * - Connector + 라벨 Frame + pluginData를 단일 sync block에서 함께 처리 → Cmd+Z 원자성.
 *
 * alreadyConnected 감지 2단계 (page scan 없음):
 *   1) endpoint-local pluginData index (__jamflow_ep_links__) — async getNodeByIdAsync 검증
 *   2) attachedConnectors (Figma API)
 *   둘 다 miss → null 반환 → 신규 생성.
 */

import type { LineDataV2, Preset, Rect } from '@shared/types';
import { PLUGIN_DATA_LINE_V2_KEY } from '@shared/types';
import { ensureConnectorTextFontLoaded, readConnectorLabelText, setConnectorLabelColors, setConnectorLabelText } from './label';
import { generateId } from './id';
import { cloneFromSeed, getCurrentSeedFrame, getSeedState, prepareSeedPageAccess } from './seed-manager';
import type { ConnectableNode } from './selection-controller';
import { parseLineData } from './migrate';
import { sanitizeText } from './validate';

// ── 입력 / 결과 타입 ─────────────────────────────────────────────────

export interface CreateLineInput {
  fromNode: ConnectableNode;
  toNode: ConnectableNode;
  preset: Preset;
}

export type CreateLineFromSeedResult =
  | { ok: true; lineData: LineDataV2; connectorId: string }
  | {
      ok: false;
      reason:
        | 'already_connected'
        | 'invalid_node'
        | 'seed_missing'
        | 'seed_corrupt'
        | 'rebind_failed'
        | 'page_changed'
        | 'font_failed'
        | 'unknown';
      message: string;
    };

// ── 바운딩 박스 검증 헬퍼 ────────────────────────────────────────────

function requireValidBoundingBox(
  bb: Rect | null,
  nodeId: string,
): Rect {
  if (!bb || bb.width <= 0 || bb.height <= 0) {
    throw new Error(`invalid bounding box for ${nodeId}`);
  }
  return bb;
}

// ── pluginData endpoint link index ───────────────────────────────────

/**
 * endpoint node의 pluginData에 연결된 connector id 목록을 저장하는 키.
 * P0-5: 2단계 감지용.
 */
const EP_LINKS_KEY = '__jamflow_ep_links__';

function readEndpointLinks(node: ConnectableNode): string[] {
  const raw = (node as unknown as { getPluginData(key: string): string }).getPluginData(EP_LINKS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as unknown[]).filter((v): v is string => typeof v === 'string');
  } catch {
    return [];
  }
}

function writeEndpointLinks(node: ConnectableNode, links: string[]): void {
  (node as unknown as { setPluginData(key: string, value: string): void })
    .setPluginData(EP_LINKS_KEY, JSON.stringify(links));
}

/**
 * endpoint node의 pluginData link index에 connector id 추가.
 * 중복 방지.
 */
function addToEndpointIndex(node: ConnectableNode, connectorId: string): void {
  const existing = readEndpointLinks(node);
  if (existing.includes(connectorId)) return;
  writeEndpointLinks(node, [...existing, connectorId]);
}

// ── 중복 연결 검증 ───────────────────────────────────────────────────

function isSameFramePair(data: LineDataV2, fromId: string, toId: string): boolean {
  return (
    (data.fromNodeId === fromId && data.toNodeId === toId)
    || (data.fromNodeId === toId && data.toNodeId === fromId)
  );
}

function getEndpointNodeId(endpoint: ConnectorEndpoint): string | null {
  if (!('endpointNodeId' in endpoint)) return null;
  return endpoint.endpointNodeId ?? null;
}

function getJamFlowData(connector: ConnectorNode): LineDataV2 | null {
  const raw = connector.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
  if (!raw) return null;
  return parseLineData(raw)?.lineData ?? null;
}

/** PR 5: 양방향 union을 위한 unique helper. */
function uniqueIds(ids: readonly string[]): string[] {
  return Array.from(new Set(ids));
}

/** PR 5: connector id로 안전하게 ConnectorNode를 조회. removed/non-connector면 null. */
async function getConnectorByIdAsync(connectorId: string): Promise<ConnectorNode | null> {
  try {
    const node = await figma.getNodeByIdAsync(connectorId);
    if (!node || node.type !== 'CONNECTOR') return null;
    if ('removed' in node && (node as { removed?: boolean }).removed) return null;
    return node as ConnectorNode;
  } catch {
    return null;
  }
}

/** PR 5: connector가 from/to pair를 양방향으로 잇는지 + JamFlow 데이터인지 검사. */
function isConnectorForPair(
  connector: ConnectorNode,
  fromNodeId: string,
  toNodeId: string,
): boolean {
  // 1차: pluginData(LineData)의 fromNodeId/toNodeId 매칭이 SSOT.
  const lineData = getJamFlowData(connector);
  if (!lineData) return false;
  if (!isSameFramePair(lineData, fromNodeId, toNodeId)) return false;

  // 2차: connector endpoint도 같은 pair인지 추가 검증 (실제 Figma 환경에서).
  // mock/stale connector(endpoint 미정의)면 lineData 매칭으로 통과 — 데이터 신뢰.
  if (!connector.connectorStart || !connector.connectorEnd) return true;
  const startNodeId = getEndpointNodeId(connector.connectorStart);
  const endNodeId = getEndpointNodeId(connector.connectorEnd);
  return (
    (startNodeId === fromNodeId && endNodeId === toNodeId)
    || (startNodeId === toNodeId && endNodeId === fromNodeId)
  );
}

/**
 * 2단계: endpoint node의 pluginData link index에서 connector 검색.
 * PR 5 (가이드 §8.2): fromNode + toNode 양쪽 endpoint index union.
 *   - 한쪽 index만 살아있어도 connector 감지 가능.
 *   - undo/redo·과거 버그로 한쪽만 stale인 케이스 방어.
 *
 * stale id(실제 노드 없음)는 fromLinks/toLinks 각각 정리.
 * page scan 없음 — getNodeByIdAsync만 사용.
 *
 * @returns 매칭된 ConnectorNode 또는 null
 */
async function findExistingConnectorByPluginDataIndex(
  fromNode: ConnectableNode,
  toNode: ConnectableNode,
): Promise<ConnectorNode | null> {
  const fromLinks = readEndpointLinks(fromNode);
  const toLinks = readEndpointLinks(toNode);
  const candidateIds = uniqueIds([...fromLinks, ...toLinks]);

  if (candidateIds.length === 0) return null;

  const liveFromLinks: string[] = [];
  const liveToLinks: string[] = [];
  let found: ConnectorNode | null = null;

  for (const connectorId of candidateIds) {
    const node = await getConnectorByIdAsync(connectorId);
    if (!node) continue;

    if (fromLinks.includes(connectorId)) liveFromLinks.push(connectorId);
    if (toLinks.includes(connectorId)) liveToLinks.push(connectorId);

    if (found) continue;
    if (isConnectorForPair(node, fromNode.id, toNode.id)) {
      found = node;
    }
  }

  // stale 정리 — fromNode/toNode 각각 갱신 (한쪽만 stale인 경우도 양쪽 별도 처리)
  if (liveFromLinks.length !== fromLinks.length) {
    writeEndpointLinks(fromNode, liveFromLinks);
  }
  if (liveToLinks.length !== toLinks.length) {
    writeEndpointLinks(toNode, liveToLinks);
  }

  return found;
}

/**
 * PR 5 (가이드 §8.3): connector 생성 후 양쪽 endpoint index에 id 보장.
 * connection 생성·maintenance·reapply 등에서 재사용.
 */
export function ensureEndpointIndexForLine(
  lineData: LineDataV2,
  connectorId: string,
  fromNode: ConnectableNode,
  toNode: ConnectableNode,
): void {
  const expectedIds = new Set([lineData.fromNodeId, lineData.toNodeId]);
  if (!expectedIds.has(fromNode.id) || !expectedIds.has(toNode.id)) {
    return;
  }
  addToEndpointIndex(fromNode, connectorId);
  addToEndpointIndex(toNode, connectorId);
}

/**
 * 3단계: attachedConnectors API 기반 감지.
 * PR-5: 한쪽 노드의 attachedConnectors만 있어도 fallback 수행.
 * 양쪽 모두 없으면 null 반환 — page scan fallback 금지.
 *
 * 관대화 범위: fallback 진입 조건만 (한쪽만 있어도 진입).
 * 후보 검증은 isConnectorForPair로 그대로 엄격 — 오탐 방지.
 */
function findExistingConnectorByAttachedConnectors(
  fromNode: ConnectableNode,
  toNode: ConnectableNode,
): ConnectorNode | null {
  const fromAttached = (fromNode as unknown as { attachedConnectors?: readonly ConnectorNode[] })
    .attachedConnectors;
  const toAttached = (toNode as unknown as { attachedConnectors?: readonly ConnectorNode[] })
    .attachedConnectors;

  const hasFrom = Array.isArray(fromAttached);
  const hasTo = Array.isArray(toAttached);

  // 양쪽 모두 없으면 page scan fallback 금지 → null 반환
  if (!hasFrom && !hasTo) return null;

  // 있는 쪽 배열의 union을 후보로 사용. 중복 제거는 connector id 기준 Set으로.
  // 한쪽만 있는 경우는 그 쪽 배열만 순회.
  const seen = new Set<string>();
  const candidates: ConnectorNode[] = [];
  const addCandidates = (arr: readonly ConnectorNode[]) => {
    for (const c of arr) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        candidates.push(c);
      }
    }
  };
  if (hasFrom) addCandidates(fromAttached!);
  if (hasTo) addCandidates(toAttached!);

  for (const connector of candidates) {
    if (isConnectorForPair(connector, fromNode.id, toNode.id)) return connector;
  }
  return null;
}

/**
 * alreadyConnected 감지 — 2단계 순서 (page scan 없음):
 *   1) endpoint pluginData index
 *   2) attachedConnectors
 */
async function findExistingConnectorForPair(
  fromNode: ConnectableNode,
  toNode: ConnectableNode,
): Promise<ConnectorNode | null> {
  // 1) pluginData index (async — dynamic-page 호환)
  const byIndex = await findExistingConnectorByPluginDataIndex(fromNode, toNode);
  if (byIndex) return byIndex;

  // 2) attachedConnectors
  return findExistingConnectorByAttachedConnectors(fromNode, toNode);
}

// ── 메인 생성 함수 ────────────────────────────────────────────────────

/**
 * Seed 경로 선 생성.
 *
 * 플로우:
 * 1. 중복 연결 체크 (endpoint pluginData index → attachedConnectors, page scan 없음)
 * 2. 바운딩 박스 검증
 * 3. 씨앗 상태 확인 (ready 아니면 실패)
 * 4. Seed clone 후 connector.text sublayer에 라벨 적용
 * 5. Sync block: seed Frame.clone() → Connector 추출 → 재바인딩 + 프리셋 setter
 *    + LineDataV2 pluginData 저장
 * 6. 양쪽 endpoint node에 connector id 저장 (pluginData index)
 */
export async function createLineFromSeed(
  input: CreateLineInput,
): Promise<CreateLineFromSeedResult> {
  const { fromNode, toNode, preset } = input;
  const expectedPageId = figma.currentPage.id;

  // 중복 연결 체크: endpoint pluginData index → attachedConnectors. page scan 없음.
  const existingConnector = await findExistingConnectorForPair(fromNode, toNode);
  if (existingConnector) {
    return { ok: false, reason: 'already_connected', message: '이미 연결된 프레임이에요' };
  }

  try {
    requireValidBoundingBox(fromNode.absoluteBoundingBox, fromNode.id);
    requireValidBoundingBox(toNode.absoluteBoundingBox, toNode.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, reason: 'invalid_node', message: msg };
  }

  await prepareSeedPageAccess();
  const seedState = getSeedState();
  if (seedState === 'missing') {
    return {
      ok: false,
      reason: 'seed_missing',
      message: '씨앗이 없어요 — 피그잼 화살표를 먼저 붙여넣어주세요',
    };
  }
  if (seedState === 'corrupt') {
    return {
      ok: false,
      reason: 'seed_corrupt',
      message: '씨앗이 손상됐어요 — 다시 붙여넣어주세요',
    };
  }

  // S14 픽스: seed connector의 폰트를 미리 load.
  // _createLineFromSeed의 sync block 안에서 cloned connector에 sync setter 호출 가능 → undo 원자성.
  const seedFrame = getCurrentSeedFrame();
  if (seedFrame) {
    for (const child of seedFrame.children) {
      if (child.type === 'CONNECTOR') {
        try {
          await ensureConnectorTextFontLoaded(child as ConnectorNode);
        } catch {
          // 폰트 load 실패해도 fallback 경로(_createLineFromSeed 안 catch)가 처리.
        }
        break;
      }
    }
  }

  try {
    return await _createLineFromSeed(fromNode, toNode, preset, expectedPageId);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const stack = e instanceof Error ? e.stack : undefined;
    console.error(`[JamFlow] createLineFromSeed failed: ${msg}\n${stack ?? '(no stack)'}`);
    if (msg === 'PAGE_CHANGED') {
      return { ok: false, reason: 'page_changed', message: '페이지가 바뀌어 선 생성을 취소했어요. 다시 시도해 주세요' };
    }
    if (msg === 'REBIND_FAILED' || msg === 'UNSUPPORTED_ENDPOINT_TYPE') {
      return { ok: false, reason: 'rebind_failed', message: '선 연결에 실패했어요' };
    }
    return { ok: false, reason: 'unknown', message: msg };
  }
}

async function _createLineFromSeed(
  fromNode: ConnectableNode,
  toNode: ConnectableNode,
  preset: Preset,
  expectedPageId: string,
): Promise<CreateLineFromSeedResult> {
  const lineId = generateId();

  const { connector } = cloneFromSeed(preset, fromNode, toNode, expectedPageId);
  connector.name = `jamflow-connector-${lineId.slice(0, 8)}`;

  const requestedLabelText = preset.labelOnByDefault ? preset.defaultLabel : '';

  // S14 픽스: seed 폰트는 createLineFromSeed 진입에서 미리 load됨.
  // sync setter 직접 호출 → 이 함수 전체가 한 sync block(microtask 경계 없음)으로 묶여 undo 원자성 보장.
  // 폰트 unmatched 등 예외만 async fallback (이 경로는 undo 분리 가능 — 드문 케이스).
  let labelSetOk = false;
  try {
    connector.text.characters = sanitizeText(requestedLabelText);
    labelSetOk = true;
  } catch (e) {
    console.warn('[JamFlow] _createLineFromSeed: sync label setter failed, falling back to async', e);
    labelSetOk = await setConnectorLabelText(connector, requestedLabelText);
  }
  if (!labelSetOk) {
    console.warn('[JamFlow] createLineFromSeed: connector.text set failed');
  }
  setConnectorLabelColors(connector, preset.hex);

  const appliedLabelText = labelSetOk
    ? sanitizeText(requestedLabelText)
    : sanitizeText(readConnectorLabelText(connector));
  const labelEnabled = appliedLabelText.length > 0;

  const lineData: LineDataV2 = {
    pluginId: 'jamflow',
    version: '1.1.0',
    _complete: true,
    presetId: preset.id,
    fromNodeId: fromNode.id,
    toNodeId: toNode.id,
    label: {
      enabled: labelEnabled,
      text: appliedLabelText,
      nodeId: null,
    },
    nodeIds: {
      connector: connector.id,
    },
  };

  connector.setPluginData(PLUGIN_DATA_LINE_V2_KEY, JSON.stringify(lineData));

  // 양쪽 endpoint node의 pluginData link index에 connector id 저장.
  // pluginData index가 single source of truth (connector 삭제 시 lazy stale 정리).
  addToEndpointIndex(fromNode, connector.id);
  addToEndpointIndex(toNode, connector.id);

  // 우측 패널 "JamFlow" 버튼은 figma.root 한 곳에만 박힘 (plugin-main.ts).
  // connector 단위로는 박지 않음 — connector 선택 시 root 버튼과 중복 노출되는 문제 차단.

  return { ok: true, lineData, connectorId: connector.id };
}
