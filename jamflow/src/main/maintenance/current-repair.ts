/**
 * maintenance/current-repair.ts
 *
 * P2-9: current-page repair action.
 *
 * 수행 내용:
 * 1. current-page에서 stale connector/label 스캔 (scanStaleLines scope='current-page')
 * 2. stale 노드 제거 (handleCleanOrphans 동일 로직 — but 결과를 MaintenanceResult로 반환)
 * 3. endpoint pluginData index(__jamflow_ep_links__) stale connector id 정리
 *    — current-page의 모든 FRAME/COMPONENT 노드를 capped DFS로 순회
 *    — 각 노드의 __jamflow_ep_links__ 에서 실제 없는 connector id 제거
 *
 * ⛔ normal flow에서 import 금지.
 */

import { scanStaleLines } from '../realign';
import { getNodeByIdSafe } from '../node-access';
import { makeResult } from './action-runner';
import type { MaintenanceResult } from '@shared/types';
import { SCAN_MAX_VISITED_NODES, SCAN_MAX_CONNECTORS } from '../constants';

const EP_INDEX_KEY = '__jamflow_ep_links__' as const;

/**
 * current-page에서 endpoint pluginData index stale 정리.
 * capped DFS로 FRAME/COMPONENT 순회 — 각 노드의 __jamflow_ep_links__ 중
 * 실제 없는 connector id 제거.
 */
async function cleanEndpointIndex(warnings: string[], progressUpdates: string[]): Promise<number> {
  const page = figma.currentPage;
  const stack: SceneNode[] = [...page.children];
  let visited = 0;
  let cleaned = 0;
  let truncated = false;

  while (stack.length > 0 && !truncated) {
    const node = stack.pop() as SceneNode;
    visited++;

    if (visited > SCAN_MAX_VISITED_NODES) {
      truncated = true;
      warnings.push(`endpoint index 스캔이 노드 한도(${SCAN_MAX_VISITED_NODES})에 도달해 부분 정리됐어요.`);
      break;
    }

    if (node.type === 'FRAME' || node.type === 'COMPONENT' || node.type === 'INSTANCE') {
      const raw = node.getPluginData(EP_INDEX_KEY);
      if (raw) {
        let ids: string[];
        try { ids = JSON.parse(raw) as string[]; } catch { ids = []; }
        const valid: string[] = [];
        for (const id of ids) {
          const r = await getNodeByIdSafe(id);
          if ('found' in r) {
            valid.push(id);
          } else {
            cleaned++;
          }
        }
        if (valid.length !== ids.length) {
          node.setPluginData(EP_INDEX_KEY, JSON.stringify(valid));
        }
      }
      if ('children' in node && node.children.length > 0) {
        for (let i = node.children.length - 1; i >= 0; i--) {
          stack.push(node.children[i]);
        }
      }
    }
  }

  if (cleaned > 0) {
    progressUpdates.push(`endpoint index: stale id ${cleaned}개 제거`);
  }
  return cleaned;
}

/** current-page repair — maintenance entry. */
export async function runCurrentRepair(): Promise<MaintenanceResult> {
  const result = makeResult('current-repair', 'current-page');

  // 1. stale connector/label 스캔
  const { stale, truncated: scanTruncated } = await (async () => {
    const s = await scanStaleLines({ scope: 'current-page' });
    // scanStaleLines는 내부에서 truncated를 console.warn만 함 (반환값 없음)
    // SCAN_MAX_* 한도 여부는 length로 추론 (보수적 플래그)
    return { stale: s, truncated: s.length >= SCAN_MAX_CONNECTORS };
  })();

  if (scanTruncated) {
    result.truncated = true;
    result.capExceeded = true;
    result.warnings.push(`스캔이 connector 한도(${SCAN_MAX_CONNECTORS})에 도달했어요. 결과가 부분적일 수 있어요.`);
  }

  // 2. stale 노드 제거
  let removed = 0;
  for (const item of stale) {
    try {
      if (!item.node.removed) {
        item.node.remove();
        removed++;
      }
      if (item.labelNodeId) {
        const labelResult = await getNodeByIdSafe(item.labelNodeId);
        if ('found' in labelResult) {
          const label = labelResult.found;
          if (label.type !== 'DOCUMENT' && label.type !== 'PAGE' && !label.removed) {
            (label as SceneNode).remove();
            removed++;
          }
        }
      }
    } catch (e) {
      result.warnings.push(`노드 제거 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  result.progressUpdates.push(`stale 스캔: ${stale.length}개 발견, ${removed}개 제거`);

  // 3. endpoint index stale 정리
  const epCleaned = await cleanEndpointIndex(result.warnings, result.progressUpdates);

  result.removedCount = removed + epCleaned;
  result.summary =
    stale.length === 0 && epCleaned === 0
      ? '현재 페이지에 정리할 항목이 없어요.'
      : `현재 페이지: ${removed}개 고아 선/라벨 제거, endpoint index ${epCleaned}개 정리 완료.`;

  return result;
}
