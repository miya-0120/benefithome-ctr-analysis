/**
 * maintenance/mirror-cleanup.ts
 *
 * P2-9: legacy __jamflow_seed_mirror__ frame 제거 action.
 *
 * ## 배경
 * P0-3에서 mirror 개념이 제거됨. 그러나 P0-3 이전에 생성된 문서에는
 * `__jamflow_seed_mirror__` 접두 이름을 가진 legacy Frame이 남아있을 수 있음.
 *
 * ## 식별 기준
 * - Frame 이름이 `__jamflow_seed_mirror__`로 시작하는 경우
 * - pluginData 키 `PLUGIN_DATA_INTERNAL_SEED_MIRROR_KEY`('jamflow-seed-mirror') 보유
 *
 * ## 식별 정확도 한계
 * P0-3에서 키 자체가 소스에서 삭제됐으므로 setPluginData는 이후 호출되지 않음.
 * 그러나 기존에 setPluginData로 저장된 값은 Figma 문서에 남아있을 수 있음.
 * 이름 패턴만으로도 식별 가능하나 false positive 위험이 있음.
 * dryRun: true로 먼저 확인 후 제거 권장 (P2-9에서는 항상 실제 제거).
 *
 * ⛔ normal flow에서 import 금지.
 */

import { makeResult } from './action-runner';
import { ensureAllPagesLoaded } from './load-all';
import type { MaintenanceResult } from '@shared/types';
import { SCAN_MAX_VISITED_NODES } from '../constants';

const MIRROR_FRAME_NAME_PREFIX = '__jamflow_seed_mirror__' as const;
const MIRROR_PLUGIN_DATA_KEY = 'jamflow-seed-mirror' as const;

/** 노드가 legacy mirror frame인지 식별. */
function isLegacySeedMirrorFrame(node: SceneNode): boolean {
  if (node.type !== 'FRAME') return false;
  if (node.name.startsWith(MIRROR_FRAME_NAME_PREFIX)) return true;
  // pluginData 키 보유 여부도 검사 (이름이 변경된 경우 대비)
  const data = node.getPluginData(MIRROR_PLUGIN_DATA_KEY);
  return data.length > 0;
}

/**
 * 단일 PageNode에서 legacy mirror frame을 찾아 제거.
 * capped DFS (top-level children만 — mirror frame은 페이지 직하 FRAME).
 */
function cleanMirrorFramesInPage(
  page: PageNode,
  warnings: string[],
  progressUpdates: string[],
): { removed: number; truncated: boolean } {
  let removed = 0;
  let visited = 0;
  let truncated = false;

  // mirror frame은 페이지 직계 자식 FRAME이므로 top-level만 순회
  for (const node of [...page.children]) {
    visited++;
    if (visited > SCAN_MAX_VISITED_NODES) {
      truncated = true;
      warnings.push(`${page.name} 페이지에서 노드 한도(${SCAN_MAX_VISITED_NODES})에 도달했어요.`);
      break;
    }
    if (isLegacySeedMirrorFrame(node as SceneNode)) {
      try {
        node.remove();
        removed++;
      } catch (e) {
        warnings.push(
          `mirror frame 제거 실패 (${page.name}/${node.id}): ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
  }

  if (removed > 0) {
    progressUpdates.push(`${page.name}: mirror frame ${removed}개 제거`);
  }
  return { removed, truncated };
}

/** current-page에서만 mirror cleanup 수행. */
export async function runCurrentMirrorCleanup(): Promise<MaintenanceResult> {
  const result = makeResult('current-mirror-cleanup', 'current-page');
  const page = figma.currentPage;

  const { removed, truncated } = cleanMirrorFramesInPage(page, result.warnings, result.progressUpdates);
  if (truncated) {
    result.truncated = true;
    result.capExceeded = true;
  }

  result.removedCount = removed;
  result.summary =
    removed === 0
      ? '현재 페이지에 legacy mirror frame이 없어요.'
      : `현재 페이지: legacy mirror frame ${removed}개 제거 완료.`;

  return result;
}

/** 전체 페이지에서 mirror cleanup 수행 — ack 필수. */
export async function runAllPagesMirrorCleanup(): Promise<MaintenanceResult> {
  const result = makeResult('all-pages-mirror-cleanup', 'all-pages');

  await ensureAllPagesLoaded();

  let totalRemoved = 0;

  for (let i = 0; i < figma.root.children.length; i++) {
    const page = figma.root.children[i];
    if (page.type !== 'PAGE') continue;

    result.progressUpdates.push(`페이지 ${i + 1}/${figma.root.children.length}: ${page.name} 처리 중`);

    const { removed, truncated } = cleanMirrorFramesInPage(
      page as PageNode,
      result.warnings,
      result.progressUpdates,
    );
    totalRemoved += removed;

    if (truncated) {
      result.truncated = true;
      result.capExceeded = true;
    }
  }

  result.removedCount = totalRemoved;
  result.summary =
    totalRemoved === 0
      ? '전체 페이지에 legacy mirror frame이 없어요.'
      : `전체 페이지: legacy mirror frame ${totalRemoved}개 제거 완료.`;

  return result;
}
