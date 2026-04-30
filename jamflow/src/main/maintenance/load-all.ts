/**
 * maintenance/load-all.ts
 *
 * 전체 페이지 로드 + currentPage 전체 스캔이 필요한 maintenance-only 작업에서만 사용.
 *
 * ⛔ normal flow (plugin open / selection / seed paste / connect / close)에서 import 금지.
 *   - figma.loadAllPagesAsync() → 대형 파일에서 20~30초 freeze 원인
 *   - currentPage.findOne() tree-walk → normal flow에서 O(n) scan 금지
 *
 * ✅ 허용 사용처: stale-controller (고아 라인 스캔), realign (전체 페이지 재정렬)
 */

let _allPagesLoaded = false;
let _allPagesLoadPromise: Promise<void> | null = null;

/** 모든 페이지를 한 번만 로드한다 (중복 호출 안전). maintenance 전용. */
export async function ensureAllPagesLoaded(): Promise<void> {
  if (_allPagesLoaded) return;
  if (!_allPagesLoadPromise) {
    _allPagesLoadPromise = figma.loadAllPagesAsync()
      .then(() => {
        _allPagesLoaded = true;
      })
      .catch((error) => {
        _allPagesLoadPromise = null;
        throw error;
      });
  }
  await _allPagesLoadPromise;
}

/**
 * currentPage에서 nodeId로 노드를 찾는다. maintenance 전용.
 *
 * dynamic-page 모드에서 sync figma.getNodeById 는 throw한다.
 * currentPage는 항상 로드되어 있으므로 findOne tree-walk으로 안전하게 조회.
 *
 * ⛔ normal flow에서 O(n) scan이므로 사용 금지. getNodeByIdSafe 사용.
 */
export function findNodeInCurrentPage(nodeId: string): BaseNode | null {
  if (nodeId === figma.currentPage.id) return figma.currentPage;
  const found = figma.currentPage.findOne((n) => n.id === nodeId);
  if (!found || found.removed) return null;
  return found;
}
