/**
 * Type-safe exhaustiveness assertion — PR 6 (가이드 §9.3).
 *
 * 사용 예:
 *   switch (kind) {
 *     case 'a': ...
 *     case 'b': ...
 *     default: assertNever(kind, 'Unexpected kind');
 *   }
 *
 * TypeScript는 `never` 타입을 통해 모든 case가 처리되지 않으면 컴파일 에러를 낸다.
 * 런타임에서 정의되지 않은 값이 들어오면 throw해서 잘못된 흐름을 즉시 드러낸다.
 */
export function assertNever(value: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}
