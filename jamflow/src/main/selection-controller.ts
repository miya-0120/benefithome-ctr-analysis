import type { ConnectorMagnet, LineSummary, MainToUI, SelectionState } from '@shared/types';
import { COPY } from '@shared/copy';
import { PLUGIN_DATA_LINE_V2_KEY } from '@shared/types';
import { PLUGIN_DATA_LABEL_KEY, isLegacyLabelNode } from './label';
import { parseLineData } from './migrate';
import { sanitizeText } from './validate';
import { normalizeHex } from '@shared/hex';

function postToUI(msg: MainToUI): void {
  try {
    figma.ui.postMessage(msg);
  } catch (e) {
    console.error('[JamFlow] postToUI failed:', e);
  }
}

/**
 * currentPage 상의 노드를 동기 O(1) id lookup으로 조회한다.
 *
 * figma.getNodeById(동기)는 dynamic-page 모드에서 일부 케이스에 throw하므로
 * try/catch로 방어 — 실패 시 null 반환.
 * findNodeInCurrentPage(O(n) tree walk) 대체용.
 *
 * ⛔ maintenance 전용 findNodeInCurrentPage 사용 금지 (page.findOne O(n) scan).
 */
function getNodeByIdSync(nodeId: string): BaseNode | null {
  if (!nodeId) return null;
  try {
    const figmaAny = figma as unknown as { getNodeById?(id: string): BaseNode | null };
    if (typeof figmaAny.getNodeById !== 'function') return null;
    const node = figmaAny.getNodeById(nodeId);
    if (!node || ('removed' in node && (node as { removed: boolean }).removed)) return null;
    return node;
  } catch {
    return null;
  }
}

// Connector 끝점으로 묶을 수 있는 노드 종류.
// Figma API 자체는 어떤 노드 id 든 받지만 의미 있는 대상만 허용한다.
export type ConnectableNode =
  | FrameNode | ComponentNode | InstanceNode | SectionNode | GroupNode
  | RectangleNode | EllipseNode | PolygonNode | StarNode | LineNode
  | VectorNode | BooleanOperationNode | TextNode;

const CONNECTABLE_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  'FRAME', 'COMPONENT', 'INSTANCE', 'SECTION', 'GROUP',
  'RECTANGLE', 'ELLIPSE', 'POLYGON', 'STAR', 'LINE',
  'VECTOR', 'BOOLEAN_OPERATION', 'TEXT',
]);

export function isConnectableType(type: NodeType): boolean {
  return CONNECTABLE_TYPES.has(type);
}

// Figma의 currentPage.selection 은 클릭 순서가 아닌 레이어 순서로 반환되어
// 두 프레임 연결 시 from/to 가 의도와 반대가 되는 문제가 있다.
// selectionchange 이벤트마다 현재 selection 의 클릭 순서를 추적해 둔다.
let _selectionOrder: string[] = [];

export function recordSelectionOrder(): void {
  const currentIds = figma.currentPage.selection.map((node) => node.id);
  const currentSet = new Set(currentIds);

  _selectionOrder = _selectionOrder.filter((id) => currentSet.has(id));

  for (const id of currentIds) {
    if (!_selectionOrder.includes(id)) {
      _selectionOrder.push(id);
    }
  }
}

function orderSelectionByClick<T extends BaseNode>(nodes: readonly T[]): T[] {
  const map = new Map(nodes.map((node) => [node.id, node]));
  const ordered: T[] = [];
  for (const id of _selectionOrder) {
    const node = map.get(id);
    if (node) {
      ordered.push(node);
      map.delete(id);
    }
  }
  for (const node of map.values()) ordered.push(node);
  return ordered;
}

function inferMagnetsFromBoundingBoxes(
  fromBox: Rect | null | undefined,
  toBox: Rect | null | undefined,
): { from: ConnectorMagnet; to: ConnectorMagnet } | undefined {
  if (!fromBox || !toBox) return undefined;

  const fromCenterX = fromBox.x + (fromBox.width / 2);
  const fromCenterY = fromBox.y + (fromBox.height / 2);
  const toCenterX = toBox.x + (toBox.width / 2);
  const toCenterY = toBox.y + (toBox.height / 2);

  const dx = toCenterX - fromCenterX;
  const dy = toCenterY - fromCenterY;

  // 두 박스 정확히 동일 위치만 추론 불가. 그 외엔 항상 우열 결정 (대각선은 가로 우선).
  if (dx === 0 && dy === 0) return undefined;

  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0
      ? { from: 'RIGHT', to: 'LEFT' }
      : { from: 'LEFT', to: 'RIGHT' };
  }

  return dy > 0
    ? { from: 'BOTTOM', to: 'TOP' }
    : { from: 'TOP', to: 'BOTTOM' };
}

// dynamic-page 모드에서 sync getNodeById가 차단되어 single-line 선택 시
// endpoint 노드의 bbox/이름을 즉시 못 가져오는 경우를 대비한 캐시.
// async refinement가 채우고, analyzeSelection이 재실행될 때 사용.
const _endpointInfoCache = new Map<string, { box: Rect | null; name: string }>();

function getEndpointBoundingBox(endpoint: ConnectorEndpoint): Rect | null | undefined {
  if (!('endpointNodeId' in endpoint) || !endpoint.endpointNodeId) return undefined;
  const cached = _endpointInfoCache.get(endpoint.endpointNodeId);
  if (cached) return cached.box ?? undefined;
  const endpointNode = getNodeByIdSync(endpoint.endpointNodeId);
  if (!endpointNode || !('absoluteBoundingBox' in endpointNode)) return undefined;
  return endpointNode.absoluteBoundingBox;
}

function getEndpointNodeId(endpoint: ConnectorEndpoint): string | null {
  if (!('endpointNodeId' in endpoint)) return null;
  return endpoint.endpointNodeId ?? null;
}

function resolveMagnet(rawMagnet: ConnectorMagnet, inferredMagnet: ConnectorMagnet | undefined): ConnectorMagnet {
  if ((rawMagnet === 'AUTO' || rawMagnet === 'CENTER') && inferredMagnet) {
    return inferredMagnet;
  }
  return rawMagnet;
}

export function analyzeSelection(): SelectionState {
  const sel = figma.currentPage.selection;

  const getEndpointName = (endpoint: ConnectorEndpoint): string => {
    if (!('endpointNodeId' in endpoint) || !endpoint.endpointNodeId) return 'Frame';
    const cached = _endpointInfoCache.get(endpoint.endpointNodeId);
    if (cached) return cached.name;
    const endpointNode = getNodeByIdSync(endpoint.endpointNodeId);
    if (!endpointNode || !('name' in endpointNode)) return 'Frame';
    const endpointName = typeof endpointNode.name === 'string' ? endpointNode.name.trim() : '';
    return endpointName || 'Frame';
  };

  if (sel.length === 0) return { kind: 'empty' };

  if (sel.length === 1) {
    const node = sel[0];
    const lineRaw = node.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
    if (lineRaw) {
      const parsed = parseLineData(lineRaw);
      if (parsed && node.type === 'CONNECTOR') {
        const connector = node as ConnectorNode;
        const syncedLabelText = sanitizeText(
          parsed.lineData.overrides?.label ?? parsed.lineData.label.text,
        );
        const line = {
          connectorId: parsed.lineData.nodeIds.connector,
          presetId: parsed.lineData.presetId,
          labelEnabled: syncedLabelText.length > 0,
          labelLen: syncedLabelText.length,
          overrideHex: parsed.lineData.overrides?.hex !== undefined
            ? normalizeHex(parsed.lineData.overrides.hex) ?? undefined
            : undefined,
        };
        const fromName = getEndpointName(connector.connectorStart);
        const toName = getEndpointName(connector.connectorEnd);
        const rawStartMagnet: ConnectorMagnet = 'magnet' in connector.connectorStart
          ? (connector.connectorStart.magnet as ConnectorMagnet)
          : 'AUTO';
        const rawEndMagnet: ConnectorMagnet = 'magnet' in connector.connectorEnd
          ? (connector.connectorEnd.magnet as ConnectorMagnet)
          : 'AUTO';
        const inferredMagnets = inferMagnetsFromBoundingBoxes(
          getEndpointBoundingBox(connector.connectorStart),
          getEndpointBoundingBox(connector.connectorEnd),
        );
        const startMagnet = resolveMagnet(rawStartMagnet, inferredMagnets?.from);
        const endMagnet = resolveMagnet(rawEndMagnet, inferredMagnets?.to);
        return { kind: 'single-line', line, fromName, toName, startMagnet, endMagnet };
      }
    }

    if (node.type === 'TEXT') {
      if (node.getPluginData(PLUGIN_DATA_LABEL_KEY) || isLegacyLabelNode(node)) {
        return { kind: 'editing-label' };
      }
      if (node.parent?.type === 'FRAME') {
        const parentFrame = node.parent as FrameNode;
        if (isLegacyLabelNode(parentFrame)) {
          return { kind: 'editing-label' };
        }
      }
    }

    if (node.type === 'FRAME' && isLegacyLabelNode(node)) {
      return { kind: 'editing-label' };
    }

    if (isConnectableType(node.type)) {
      return { kind: 'single-frame', nodeId: node.id, nodeName: node.name };
    }
    return { kind: 'unsupported' };
  }

  const lineNodes = sel.filter((node) => Boolean(node.getPluginData(PLUGIN_DATA_LINE_V2_KEY)));
  if (lineNodes.length === sel.length && lineNodes.length > 1) {
    return { kind: 'multi-lines', count: lineNodes.length };
  }

  // Figma의 currentPage.selection은 레이어 순서로 반환되므로, 클릭 순서로 재정렬.
  // [a, b] = 클릭 순서 (a 먼저). 사용자 의도(a→b)와 connector 방향 비교에 사용.
  const frames = orderSelectionByClick(sel.filter((node) => isConnectableType(node.type)) as ConnectableNode[]);
  if (frames.length === 2 && sel.length === 2) {
    const [a, b] = frames;
    const fromName = a.name.trim() || 'Frame';
    const toName = b.name.trim() || 'Frame';
    let alreadyConnected = false;
    let existingConnectorId: string | undefined;
    let existingPresetId: string | undefined;
    let existingLine: LineSummary | undefined;
    let startMagnet: ConnectorMagnet | undefined;
    let endMagnet: ConnectorMagnet | undefined;
    try {
      // 두 프레임의 attachedConnectors 중 더 작은 쪽만 순회해 candidate 수를 최소화한다.
      // endpoint id 선필터 후 매칭된 connector에만 pluginData parse를 수행한다.
      const primary = a.attachedConnectors.length <= b.attachedConnectors.length
        ? a.attachedConnectors
        : b.attachedConnectors;

      for (const line of primary) {
        const startNodeId = getEndpointNodeId(line.connectorStart);
        const endNodeId = getEndpointNodeId(line.connectorEnd);
        const isMatchingPair = (
          (startNodeId === a.id && endNodeId === b.id)
          || (startNodeId === b.id && endNodeId === a.id)
        );
        if (!isMatchingPair) continue;

        const raw = line.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
        if (!raw) continue;

        const parsed = parseLineData(raw);
        if (!parsed) continue;

        alreadyConnected = true;
        existingConnectorId = line.id;
        existingPresetId = parsed.lineData.presetId;
        const connector = line as ConnectorNode;

        // 클릭 순서 vs connector 방향 비교 — 불일치 시 자동 뒤집기.
        // [a, b] = 클릭 순서 (a 먼저). 사용자가 a→b 의도로 다시 선택했으면 connector도 그 방향이 돼야 함.
        if (startNodeId === b.id && endNodeId === a.id) {
          try {
            const oldStart = connector.connectorStart;
            const oldEnd = connector.connectorEnd;
            connector.connectorStart = oldEnd;
            connector.connectorEnd = oldStart;
          } catch (e) {
            console.warn('[JamFlow] connector reverse failed:', e instanceof Error ? e.message : String(e));
          }
        }
        const syncedLabelText = sanitizeText(
          parsed.lineData.overrides?.label ?? parsed.lineData.label.text,
        );
        existingLine = {
          connectorId: parsed.lineData.nodeIds.connector,
          presetId: parsed.lineData.presetId,
          labelEnabled: syncedLabelText.length > 0,
          labelLen: syncedLabelText.length,
          overrideHex: parsed.lineData.overrides?.hex !== undefined
            ? normalizeHex(parsed.lineData.overrides.hex) ?? undefined
            : undefined,
        };
        const rawStartMagnet: ConnectorMagnet = 'magnet' in connector.connectorStart
          ? (connector.connectorStart.magnet as ConnectorMagnet)
          : 'AUTO';
        const rawEndMagnet: ConnectorMagnet = 'magnet' in connector.connectorEnd
          ? (connector.connectorEnd.magnet as ConnectorMagnet)
          : 'AUTO';
        const inferredMagnets = inferMagnetsFromBoundingBoxes(a.absoluteBoundingBox, b.absoluteBoundingBox);
        startMagnet = resolveMagnet(rawStartMagnet, inferredMagnets?.from);
        endMagnet = resolveMagnet(rawEndMagnet, inferredMagnets?.to);
        break;
      }
    } catch {
      // Ignore selection analysis failures from transient document state.
    }
    return {
      kind: 'two-frames',
      fromId: a.id,
      toId: b.id,
      fromName,
      toName,
      alreadyConnected,
      existingConnectorId,
      existingPresetId,
      existingLine,
      startMagnet,
      endMagnet,
    };
  }

  if (frames.length > 2) {
    return { kind: 'multi-frames', count: frames.length };
  }

  return { kind: 'mixed' };
}

function selectionSignature(): string {
  const ids = figma.currentPage.selection.map((node) => node.id).sort();
  return `${figma.currentPage.id}:${ids.join(',')}`;
}

function selectionStateFingerprint(state: SelectionState): string {
  let ids: string[] = [];
  let labelLen = 0;
  let connectorId = '';
  let hex = '';

  switch (state.kind) {
    case 'single-frame':
      ids = [state.nodeId];
      break;
    case 'two-frames':
      ids = [state.fromId, state.toId];
      connectorId = state.existingConnectorId ?? '';
      labelLen = state.existingLine?.labelLen ?? 0;
      hex = state.existingLine?.overrideHex ?? '';
      break;
    case 'single-line':
      ids = [state.line.connectorId];
      connectorId = state.line.connectorId;
      labelLen = state.line.labelLen;
      hex = state.line.overrideHex ?? '';
      break;
    case 'multi-frames':
    case 'multi-lines':
      ids = [String(state.count)];
      break;
    default:
      break;
  }

  ids.sort();
  return `${state.kind}|${ids.join(',')}|${labelLen}|${connectorId}|${hex}`;
}

let _lastSelectionSignature: string | null = null;
let _lastSelectionStateSignature: string | null = null;
let _refinementInFlight = false;
let _lastRefinementConnectorId: string | null = null;

/**
 * dynamic-page 모드에서 sync getNodeById 차단으로 single-line 선택의 endpoint
 * bbox/이름을 못 가져오는 경우, async getNodeByIdAsync로 채워 캐시한 뒤
 * sendSelectionState({force:true})를 다시 호출해 정확한 magnet/이름으로 갱신.
 */
async function refineSingleLineEndpointsAsync(connectorId: string): Promise<void> {
  if (_refinementInFlight) return;
  _refinementInFlight = true;
  _lastRefinementConnectorId = connectorId;
  try {
    const connectorNode = await figma.getNodeByIdAsync(connectorId);
    if (!connectorNode || connectorNode.type !== 'CONNECTOR') return;
    if (_lastRefinementConnectorId !== connectorId) return;

    const connector = connectorNode as ConnectorNode;
    const startId = getEndpointNodeId(connector.connectorStart);
    const endId = getEndpointNodeId(connector.connectorEnd);

    const ids = [startId, endId].filter((id): id is string => Boolean(id));
    const fetched = await Promise.all(ids.map((id) => figma.getNodeByIdAsync(id)));
    if (_lastRefinementConnectorId !== connectorId) return;

    let cachedAny = false;
    fetched.forEach((node, i) => {
      if (!node) return;
      const id = ids[i];
      const box = ('absoluteBoundingBox' in node) ? node.absoluteBoundingBox : null;
      const name = ('name' in node && typeof node.name === 'string')
        ? (node.name.trim() || 'Frame')
        : 'Frame';
      _endpointInfoCache.set(id, { box, name });
      cachedAny = true;
    });

    if (!cachedAny) return;

    // 선택이 여전히 동일한 connector이면 갱신된 데이터로 재전송
    const currentSel = figma.currentPage.selection;
    if (currentSel.length === 1 && currentSel[0].id === connectorId) {
      sendSelectionState({ force: true });
    }
  } catch (e) {
    console.warn(
      '[JamFlow] refineSingleLineEndpointsAsync failed:',
      e instanceof Error ? e.message : String(e),
    );
  } finally {
    _refinementInFlight = false;
  }
}

export function sendSelectionState(options: { force?: boolean } = {}): void {
  const force = options.force ?? false;
  const signature = selectionSignature();
  if (!force && signature === _lastSelectionSignature) return;

  const state = analyzeSelection();
  const stateSignature = selectionStateFingerprint(state);
  if (!force && stateSignature === _lastSelectionStateSignature) {
    _lastSelectionSignature = signature;
    return;
  }

  _lastSelectionSignature = signature;
  _lastSelectionStateSignature = stateSignature;
  postToUI({ type: 'selection-changed', selectionState: state });

  // single-line일 때 endpoint 정보가 캐시에 없으면 async refinement 트리거.
  if (state.kind === 'single-line') {
    const connectorId = state.line.connectorId;
    if (connectorId && _lastRefinementConnectorId !== connectorId) {
      void refineSingleLineEndpointsAsync(connectorId);
    }
  }
}

export function validateSelectionForConnect(): {
  ok: true;
  from: ConnectableNode;
  to: ConnectableNode;
} | {
  ok: false;
  message: string;
} {
  const sel = figma.currentPage.selection;

  if (sel.length === 0) {
    return { ok: false, message: COPY.errNeedOneMoreFrame };
  }

  const nonConnectable = sel.filter((node) => !isConnectableType(node.type));
  if (nonConnectable.length > 0) {
    return { ok: false, message: COPY.errUnsupportedNode };
  }

  const frames = orderSelectionByClick(sel as ConnectableNode[]);

  if (frames.length < 2) {
    return { ok: false, message: COPY.errNeedOneMoreFrame };
  }
  if (frames.length > 2) {
    return { ok: false, message: COPY.errOnlyTwoFrames };
  }

  const [from, to] = frames;

  if (from.id === to.id) {
    return { ok: false, message: COPY.errSameFrame };
  }

  if (!from.absoluteBoundingBox || !to.absoluteBoundingBox) {
    return { ok: false, message: COPY.errUnsupportedMaskedOrRotatedFrame };
  }

  return { ok: true, from, to };
}

// ── P1-7: Selection Detail on-demand ─────────────────────────────────
//
// selectionchange 에서는 full SelectionState (기존 analyzeSelection())만 사용.
// getNodeByIdSync(O(1)) 기반으로 findNodeInCurrentPage 제거 완료.
//
// 이 함수는 UI가 'request-selection-detail' 메시지를 보낼 때 호출 예정.
// 현재(P1-7) 시점: 함수 정의만. message-router 연결은 wire-up phase에서 수행.
// 추가 page scan 없음 — analyzeSelection()이 이미 getNodeByIdSync 기반.

/**
 * request-selection-detail 수신 시 현재 selection을 다시 계산해서
 * selection-detail 메시지로 응답한다.
 *
 * race 방어: selectionSeq를 echoing. UI 측에서 seq 일치 확인 후 적용.
 * page scan 0회 보장 (getNodeByIdSync 전용).
 *
 * @param selectionSeq - UI가 요청 시 함께 보낸 단조 증가 카운터
 */
export function handleSelectionDetailRequest(selectionSeq: number): void {
  const state = analyzeSelection();
  postToUI({ type: 'selection-detail', selectionSeq, selectionState: state });
}
