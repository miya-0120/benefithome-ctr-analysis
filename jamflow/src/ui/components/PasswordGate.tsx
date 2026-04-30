/**
 * Password Gate
 *
 * unlocked === false 상태에서만 노출. password 입력 → SHA-256 해시 비교 → onUnlock().
 *
 * Figma plugin sandbox는 `crypto.subtle` 미지원이라 순수 JS SHA-256 사용 (`@shared/sha256`).
 * 한글 IME 이슈 회피 위해 영숫자 비밀번호만 권장 (uncontrolled input 패턴).
 *
 * source에는 SHA-256 해시만 박힘 (평문 X). 빌드 시점 env var 불필요 — 어느 PC에서든
 * `npm run build` 로 동일 빌드. 비번 알면 입력해서 통과, 모르면 잠김 (gentleman's lock).
 * dist 분석으로 무차별 대입 가능하므로 강력한 보안 아님.
 *
 * uncontrolled input 패턴 (CLAUDE.md 컨벤션 5번): defaultValue + ref.
 */

import { useRef, useState } from 'preact/hooks';
import { COPY } from '@shared/copy';
import { sha256 } from '@shared/sha256';

// SHA-256("921127"). 비밀번호 변경 시: `echo -n "<새비번>" | shasum -a 256` 결과 64자 hex로 교체.
const EXPECTED_HASH = '806ff54c144616eb8d2eeec4f5f1d7ddd93aa07d4141b6a35c244f577f557d08';

interface PasswordGateProps {
  onUnlock: () => void;
}

export function PasswordGate({ onUnlock }: PasswordGateProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  function handleSubmit(e: Event) {
    e.preventDefault();
    const value = inputRef.current?.value ?? '';
    if (!value) return;
    const hash = sha256(value);
    if (hash === EXPECTED_HASH) {
      onUnlock();
    } else {
      setError(COPY.passwordGateError);
      if (inputRef.current) inputRef.current.value = '';
      inputRef.current?.focus();
    }
  }

  function handleInput() {
    if (error) setError('');
  }

  return (
    <div class="password-gate">
      <div class="password-gate-title">{COPY.passwordGateTitle}</div>
      <div class="password-gate-desc">{COPY.passwordGateDesc}</div>
      <form class="password-gate-form" onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          type="password"
          class="password-gate-input"
          placeholder={COPY.passwordGatePlaceholder}
          autoFocus
          onInput={handleInput}
        />
        {error && <div class="password-gate-error">{error}</div>}
        <button type="submit" class="password-gate-submit">
          {COPY.passwordGateSubmit}
        </button>
      </form>
    </div>
  );
}
