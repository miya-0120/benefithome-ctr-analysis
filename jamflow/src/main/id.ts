/**
 * Spike B — crypto.randomUUID() with fallback
 * PRD Phase 0 Spike B: Figma 샌드박스에서 crypto.randomUUID() 호환 검증
 */

/**
 * UUID v4 생성.
 * crypto.randomUUID()가 사용 가능하면 그것을 사용.
 * 없으면 Math.random() + Date.now() 기반 fallback.
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback: PRD Spike B Fail 대응 (Math.random + Date.now)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16 + Date.now()) % 16 | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const hasCryptoRandomUUID =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function';
