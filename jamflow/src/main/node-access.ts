/**
 * node-access.ts — normal flow용 노드 조회 유틸리티
 *
 * getNodeByIdSafe() 만 export한다.
 * figma.loadAllPagesAsync / currentPage.findAll / findOne 은 호출하지 않는다.
 *
 * maintenance 전용 API(ensureAllPagesLoaded, findNodeInCurrentPage)는
 * src/main/maintenance/load-all.ts 에 있다.
 */

export type NodeLookupResult =
  | { found: BaseNode }
  | { error: 'unloaded' | 'not_found' };

/**
 * nodeId에 해당하는 노드를 async로 조회한다.
 *
 * - figma.getNodeByIdAsync 1회만 시도.
 * - 성공하면 { found } 반환.
 * - API가 throw하면 { error: 'unloaded' } (dynamic-page에서 미로드 페이지 노드).
 * - null 반환이면 { error: 'not_found' }.
 *
 * ⛔ loadAllPagesAsync / findAll / findOne 호출 금지.
 */
export async function getNodeByIdSafe(nodeId: string): Promise<NodeLookupResult> {
  try {
    const node = await figma.getNodeByIdAsync(nodeId);
    if (node && !node.removed) return { found: node };
    return { error: 'not_found' };
  } catch {
    // dynamic-page 모드에서 미로드 페이지의 노드는 throw할 수 있다.
    return { error: 'unloaded' };
  }
}
