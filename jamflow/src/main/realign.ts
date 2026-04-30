/**
 * JamFlow — Stale Line Scanner (v1.1.0)
 *
 * PRD 6.6.1 — 고아 선/라벨 감지만 담당. 재계산 로직은 Connector 네이티브 magnet이 처리하므로 폐기.
 *
 * 두 종류 고아를 감지:
 * 1. orphan-connector: CONNECTOR 는 남아있으나 fromNode/toNode 가 사라진 경우 (드묾 — Figma 가 보통 자동 삭제)
 * 2. orphan-label: Connector 가 삭제되고 라벨 Frame 만 남은 경우 (주 타겟)
 *
 * P0-6 변경사항:
 * - 기본 스캔 범위: current-page (변경 전: 문서 전체 페이지)
 * - page.findAll() 완전 제거 → capped DFS로 대체 (SCAN_MAX_VISITED_NODES / SCAN_MAX_CONNECTORS 한도)
 * - all-pages 경로: maintenance/all-pages-stale.ts에서만 진입 (normal flow에서 호출 금지)
 */

import type { LineDataV2 } from '@shared/types';
import { PLUGIN_DATA_LINE_V2_KEY } from '@shared/types';
import { SCAN_MAX_CONNECTORS, SCAN_MAX_VISITED_NODES, SEED_PAGE_NAME } from './constants';
import { PLUGIN_DATA_LABEL_KEY, isLegacyLabelNode } from './label';
import { parseLineData } from './migrate';
import { getNodeByIdSafe } from './node-access';

export { PLUGIN_DATA_LABEL_KEY };

export interface StaleLine {
  lineData: LineDataV2 | null;
  reason: 'orphan-connector' | 'orphan-label';
  node: SceneNode;
  labelNodeId: string | null;
}

export type StaleLineScanScope = 'current-page' | 'all-pages';

export interface ScanStaleLinesOptions {
  scope?: StaleLineScanScope;
  includeLegacyLabels?: boolean;
  maxVisitedNodes?: number;
  maxConnectors?: number;
}

function isScannablePage(page: PageNode): boolean {
  return page.name !== SEED_PAGE_NAME;
}

/**
 * 스캔 대상 페이지 목록.
 *
 * P0-6: 기본값 = current-page.
 * all-pages 경로는 maintenance/all-pages-stale.ts에서 ensureAllPagesLoaded() 호출 후
 * 이 함수에 scope: 'all-pages'를 명시적으로 전달해야만 활성화됨.
 * normal flow에서는 scope를 생략하거나 'current-page'를 전달할 것.
 */
function scannablePages(scope: StaleLineScanScope): PageNode[] {
  if (scope === 'current-page') {
    const page = figma.currentPage;
    return isScannablePage(page) ? [page] : [];
  }

  // all-pages: 호출자(maintenance/all-pages-stale.ts)가 ensureAllPagesLoaded() 완료 후 호출해야 함.
  // 여기서는 figma.root.children을 그대로 사용 (이미 로드된 상태임을 전제).
  const pages: PageNode[] = [];
  for (const page of figma.root.children) {
    if (page.type !== 'PAGE') continue;
    if (!isScannablePage(page)) continue;
    pages.push(page);
  }
  return pages;
}

async function getLiveRemovableNode(nodeId: string | null): Promise<SceneNode | null> {
  if (!nodeId) return null;

  const nodeResult = await getNodeByIdSafe(nodeId);
  if ('error' in nodeResult) return null;
  const node = nodeResult.found;
  if (node.removed || node.type === 'DOCUMENT' || node.type === 'PAGE') return null;
  return node as SceneNode;
}

function pushLiveStale(stale: StaleLine[], seenNodeIds: Set<string>, item: StaleLine): void {
  if (item.node.removed || seenNodeIds.has(item.node.id)) return;
  seenNodeIds.add(item.node.id);
  stale.push(item);
}

/**
 * capped DFS: page.findAll() 완전 배제.
 *
 * page.children부터 시작하는 반복적 DFS.
 * maxVisitedNodes / maxConnectors 한도 초과 시 즉시 중단하고 truncated: true 반환.
 *
 * P0-6 핵심: 어떤 환경(Figma sandbox / test / dynamic-page)에서도
 * findAll을 호출하지 않으므로 O(n) full-scan 금지 규칙 충족.
 */
function collectScanCandidates(
  pages: PageNode[],
  options: {
    includeLegacyLabels: boolean;
    maxVisitedNodes: number;
    maxConnectors: number;
  },
): {
  connectors: ConnectorNode[];
  labels: SceneNode[];
  truncated: boolean;
} {
  const connectors: ConnectorNode[] = [];
  const labels: SceneNode[] = [];
  let visitedNodes = 0;

  for (const page of pages) {
    // capped DFS — stack 기반 반복 순회 (재귀 스택 오버플로 없음)
    const stack: SceneNode[] = [...page.children];

    while (stack.length > 0) {
      const node = stack.pop() as SceneNode;
      visitedNodes++;

      if (visitedNodes > options.maxVisitedNodes) {
        return { connectors, labels, truncated: true };
      }

      if (node.type === 'CONNECTOR') {
        connectors.push(node);
        if (connectors.length > options.maxConnectors) {
          return { connectors, labels, truncated: true };
        }
      } else {
        if (options.includeLegacyLabels && (node.type === 'FRAME' || node.type === 'TEXT')) {
          labels.push(node);
        }
        // 자식 노드 DFS 확장 (CONNECTOR는 자식 없음이므로 else 분기에서만 push)
        if ('children' in node && node.children.length > 0) {
          for (let i = node.children.length - 1; i >= 0; i--) {
            stack.push(node.children[i]);
          }
        }
      }
    }
  }

  return { connectors, labels, truncated: false };
}

/**
 * 지정 범위(씨앗 페이지 제외)에서 고아 Connector + 고아 라벨 Frame 스캔.
 *
 * P0-6: 기본 scope = 'current-page' (변경 전: 'all-pages').
 * all-pages maintenance는 maintenance/all-pages-stale.ts의 scanStaleLinesAllPagesMaintenance()를 사용할 것.
 *
 * 두 패스:
 * A) CONNECTOR 훑어서 fromNode/toNode 유효성 검증 + 유효 Connector 의 라벨 ID 수집
 * B) 라벨 pluginData 보유 노드(TEXT/legacy FRAME)를 훑어서
 *    A 단계에서 수집된 유효 집합에 없으면 고아
 */
export async function scanStaleLines(options: ScanStaleLinesOptions = {}): Promise<StaleLine[]> {
  const stale: StaleLine[] = [];
  const staleNodeIds = new Set<string>();
  const validLabelIds = new Set<string>();
  const orphanConnectorLabelIds = new Set<string>();

  // P0-6: 기본값 'current-page' (변경 핵심)
  const scope = options.scope ?? 'current-page';
  const pages = scannablePages(scope);
  const includeLegacyLabels = options.includeLegacyLabels ?? true;
  const maxVisitedNodes = options.maxVisitedNodes ?? SCAN_MAX_VISITED_NODES;
  const maxConnectors = options.maxConnectors ?? SCAN_MAX_CONNECTORS;

  const { connectors, labels, truncated } = collectScanCandidates(pages, {
    includeLegacyLabels,
    maxVisitedNodes,
    maxConnectors,
  });

  if (truncated) {
    console.warn('[JamFlow] scanStaleLines: scan truncated by safety limit', {
      scope,
      visitedLimit: maxVisitedNodes,
      connectorLimit: maxConnectors,
    });
  }

  // Pass A — Connector 고아 감지 + 유효 라벨 ID 수집
  for (const node of connectors) {
    try {
      if (node.removed) continue;

      const raw = node.getPluginData(PLUGIN_DATA_LINE_V2_KEY);
      if (!raw) continue;

      const parsed = parseLineData(raw);
      if (!parsed) continue;

      const { lineData } = parsed;
      const fromNodeResult = await getNodeByIdSafe(lineData.fromNodeId);
      const toNodeResult = await getNodeByIdSafe(lineData.toNodeId);
      const fromNode = 'found' in fromNodeResult ? fromNodeResult.found as SceneNode : null;
      const toNode = 'found' in toNodeResult ? toNodeResult.found as SceneNode : null;
      const labelNodeId = lineData.nodeIds.label ?? lineData.label.nodeId ?? null;

      if (!fromNode || fromNode.removed || !toNode || toNode.removed) {
        if (labelNodeId) orphanConnectorLabelIds.add(labelNodeId);
        const labelNode = await getLiveRemovableNode(labelNodeId);

        pushLiveStale(stale, staleNodeIds, {
          lineData,
          reason: 'orphan-connector',
          node,
          labelNodeId: null,
        });
        if (labelNode) {
          pushLiveStale(stale, staleNodeIds, {
            lineData: null,
            reason: 'orphan-label',
            node: labelNode,
            labelNodeId: null,
          });
        }
      } else if (labelNodeId) {
        validLabelIds.add(labelNodeId);
      }
    } catch (e) {
      console.warn('[JamFlow] scanStaleLines connector error:', e);
    }
  }

  // Pass B — 고아 라벨(TextNode + legacy Frame) 감지
  if (includeLegacyLabels) {
    for (const node of labels) {
      try {
        if (node.removed) continue;

        if (!isLegacyLabelNode(node)) continue;
        if (!validLabelIds.has(node.id) && !orphanConnectorLabelIds.has(node.id)) {
          pushLiveStale(stale, staleNodeIds, {
            lineData: null,
            reason: 'orphan-label',
            node,
            labelNodeId: null,
          });
        }
      } catch (e) {
        console.warn('[JamFlow] scanStaleLines label error:', e);
      }
    }
  }

  return stale;
}

