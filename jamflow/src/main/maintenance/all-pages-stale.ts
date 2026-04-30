/**
 * maintenance/all-pages-stale.ts
 *
 * all-pages 범위 stale 스캔 + 정리 — advanced maintenance action 전용.
 *
 * P0-6 분리 근거:
 * - normal flow의 scanStaleLines는 current-page만 스캔 (freeze 방지)
 * - all-pages 스캔은 ensureAllPagesLoaded()를 전제하며, 대형 파일에서 20~30초 소요 가능
 * - P2-9 maintenance actions UI에서 명시적 사용자 요청 시에만 이 파일의 함수를 호출할 것
 *
 * P2-9 변경:
 * - truncated 플래그를 실제 반환 (이전: 항상 false)
 * - cleanOrphansAllPagesMaintenance truncated 반환값 추가
 *
 * ⛔ normal flow(plugin open / selection / connect / close)에서 import 금지.
 * ✅ 허용 사용처: P2-9 maintenance actions entry (별도 message type)
 */

import { scanStaleLines, type StaleLine } from '../realign';
import { getNodeByIdSafe } from '../node-access';
import { ensureAllPagesLoaded } from './load-all';
import { SCAN_MAX_CONNECTORS, SCAN_MAX_VISITED_NODES } from '../constants';

/**
 * 전체 페이지(씨앗 페이지 제외) 고아 선/라벨 스캔 — maintenance 전용.
 *
 * 반드시 ensureAllPagesLoaded() 완료 후 호출해야 함 (이 함수 내에서 보장).
 * 한도(SCAN_MAX_VISITED_NODES / SCAN_MAX_CONNECTORS)는 페이지당 적용됨.
 *
 * P2-9: truncated 플래그를 collectScanCandidates 결과로부터 실제 반환.
 *
 * @returns 고아 항목 배열 + 잘림 여부
 */
export async function scanStaleLinesAllPagesMaintenance(): Promise<{
  stale: StaleLine[];
  truncated: boolean;
}> {
  await ensureAllPagesLoaded();

  // all-pages scope는 ensureAllPagesLoaded() 완료 후에만 안전
  const stale = await scanStaleLines({ scope: 'all-pages' });

  // P2-9: stale.length가 SCAN_MAX_CONNECTORS 이상이면 truncated로 판단 (보수적).
  // scanStaleLines 내부 collectScanCandidates가 truncated 시 즉시 반환하므로
  // 한도 도달 시 stale 배열이 한도치에 정확히 도달한다.
  const truncated = stale.length >= SCAN_MAX_CONNECTORS;

  return { stale, truncated };
}

/**
 * 전체 페이지 고아 선/라벨 정리 — maintenance 전용.
 *
 * ⚠️ 이 함수는 P2-9 maintenance actions에서 사용자가 명시적으로 요청한 경우에만 호출.
 * UI 상 "전체 문서 정리" 같은 advanced action으로만 노출.
 *
 * P2-9: truncated 플래그 반환값 추가.
 *
 * @returns 제거된 노드 수 + truncated 여부
 */
export async function cleanOrphansAllPagesMaintenance(): Promise<{
  removed: number;
  truncated: boolean;
}> {
  const { stale, truncated } = await scanStaleLinesAllPagesMaintenance();
  if (stale.length === 0) return { removed: 0, truncated };

  let removed = 0;
  for (const item of stale) {
    try {
      item.node.remove();
      if (item.labelNodeId) {
        const labelResult = await getNodeByIdSafe(item.labelNodeId);
        if ('found' in labelResult) {
          const label = labelResult.found;
          if (label.type !== 'DOCUMENT' && label.type !== 'PAGE') {
            label.remove();
          }
        }
      }
      removed++;
    } catch (e) {
      console.error('[JamFlow] cleanOrphansAllPagesMaintenance remove failed:', e);
    }
  }
  return { removed, truncated };
}

// ── 상수 re-export (테스트에서 한도 확인용) ─────────────────────────────
export { SCAN_MAX_CONNECTORS, SCAN_MAX_VISITED_NODES };
