/**
 * Shared hex helpers.
 * Pure functions only: no DOM/Figma dependency.
 */

/**
 * free-form 입력값을 hex body(6자리 이하, 대문자)로 정리한다.
 * 예: "#f0 z9" -> "F09"
 */
export function sanitizeHexBodyInput(raw: string): string {
  return raw.replace(/#/g, '').replace(/[^0-9a-fA-F]/g, '').slice(0, 6).toUpperCase();
}

/**
 * free-form 입력값을 "#XXXXXX" 형태의 부분 입력으로 정리한다.
 * 예: "ab12" -> "#AB12"
 */
export function sanitizeHexInput(raw: string): string {
  return `#${sanitizeHexBodyInput(raw)}`;
}

/**
 * hex 색상 정규화.
 * - 3자리 -> 6자리 자동 변환 (#RGB -> #RRGGBB)
 * - `#` 자동 추가
 * - 대문자 정규화
 * - 유효하지 않으면 null
 */
export function normalizeHex(raw: string): string | null {
  let s = raw.trim();
  if (!s.startsWith('#')) s = '#' + s;
  s = s.toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(s)) {
    s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  }
  if (/^#[0-9A-F]{6}$/.test(s)) return s;
  return null;
}
