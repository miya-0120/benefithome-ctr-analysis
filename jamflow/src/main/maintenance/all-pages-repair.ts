/**
 * maintenance/all-pages-repair.ts
 *
 * all-pages repair + stale-cleanup advanced maintenance actions.
 * - all-pages-repair: ensureAllPagesLoaded 후 전체 stale scan + 제거
 * - all-pages-stale-cleanup: scanStaleLinesAllPagesMaintenance로 발견 목록만 보고
 *
 * ⛔ normal flow에서 import 금지.
 * ✅ 허용: message-router.ts (maintenance case 한정)
 */

import { makeResult } from './action-runner';
import { ensureAllPagesLoaded } from './load-all';
import { scanStaleLines } from '../realign';
import { getNodeByIdSafe } from '../node-access';
import type { MaintenanceResult } from '@shared/types';
import { SCAN_MAX_CONNECTORS } from '../constants';

/**
 * all-pages repair — ensureAllPagesLoaded 후 전체 스캔 + 제거.
 * scanStaleLines scope='all-pages'를 한 번 호출 (ensureAllPagesLoaded 완료 후).
 */
export async function runAllPagesRepair(): Promise<MaintenanceResult> {
  const result = makeResult('all-pages-repair', 'all-pages');

  result.progressUpdates.push('전체 페이지 로드 중...');
  await ensureAllPagesLoaded();
  result.progressUpdates.push('전체 페이지 로드 완료. stale 스캔 시작...');

  const stale = await scanStaleLines({ scope: 'all-pages' });

  const scanTruncated = stale.length >= SCAN_MAX_CONNECTORS;
  if (scanTruncated) {
    result.truncated = true;
    result.capExceeded = true;
    result.warnings.push(
      `스캔이 connector 한도(${SCAN_MAX_CONNECTORS})에 도달했어요. 결과가 부분적일 수 있어요.`,
    );
  }

  result.progressUpdates.push(`stale 항목 ${stale.length}개 발견. 제거 시작...`);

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
          if (label.type !== 'DOCUMENT' && label.type !== 'PAGE' && !(label as SceneNode).removed) {
            (label as SceneNode).remove();
            removed++;
          }
        }
      }
    } catch (e) {
      result.warnings.push(`노드 제거 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  result.removedCount = removed;
  result.progressUpdates.push(`제거 완료: ${removed}개`);
  result.summary =
    stale.length === 0
      ? '전체 페이지에 정리할 stale 항목이 없어요.'
      : `전체 페이지: stale ${stale.length}개 발견, ${removed}개 제거 완료.`;

  return result;
}

/**
 * all-pages stale-cleanup — scanStaleLinesAllPagesMaintenance를 maintenance entry에 일원화.
 * 실제 제거는 하지 않고 발견 목록만 반환 (report용).
 * 제거까지 원하면 all-pages-repair를 사용.
 */
export async function runAllPagesStaleCleanup(): Promise<MaintenanceResult> {
  const result = makeResult('all-pages-stale-cleanup', 'all-pages');

  result.progressUpdates.push('전체 페이지 로드 중...');
  await ensureAllPagesLoaded();
  result.progressUpdates.push('전체 페이지 로드 완료. stale 스캔 시작...');

  const { scanStaleLinesAllPagesMaintenance } = await import('./all-pages-stale');
  const { stale, truncated } = await scanStaleLinesAllPagesMaintenance();

  if (truncated) {
    result.truncated = true;
    result.capExceeded = true;
    result.warnings.push('스캔이 한도에 도달해 결과가 부분적일 수 있어요.');
  }

  result.staleCount = stale.length;
  result.progressUpdates.push(`stale 항목 ${stale.length}개 발견`);
  result.summary =
    stale.length === 0
      ? '전체 페이지에 stale 항목이 없어요.'
      : `전체 페이지: stale ${stale.length}개 발견. 제거하려면 "전체 문서 repair" 액션을 사용하세요.`;

  return result;
}
