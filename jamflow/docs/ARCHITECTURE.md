# JamFlow — Architecture Overview

이 문서는 코드 설명서가 아니라 **설계 결정 기록**입니다. 무엇을 어떻게 구현했는지는 코드와 테스트가 SSOT이고, 이 파일은 "왜 이렇게 결정했는가"의 맥락만 보존합니다. 새로 보거나 오랜만에 다시 보는 사람이 의도와 제약을 빠르게 잡도록 돕는 게 목적이에요.

## 1. Plugin shape

JamFlow는 세 영역으로 나뉘어요.

- **main thread (Figma sandbox)** — Figma Plugin API 호출과 모든 도큐먼트 변경의 단일 진입.
- **UI thread (Preact iframe)** — 패널 UI. main과는 메시지로만 통신.
- **shared** — 두 thread가 공유하는 타입과 카피.

manifest의 `documentAccess: dynamic-page`는 의도된 선택이에요. 대형 파일에서 페이지를 부분 로드해 freeze를 피하려고요. 이 결정 하나가 본 문서의 다수 가드를 강제합니다.

## 2. Why FigJam Connector seed clone

Figma Design 에디터는 자체 화살표(Connector) 도구가 없어요. 한때 가능했던 `figma.createConnector()`와 `Connector.clone()`은 모두 플랫폼이 차단했습니다(2025-08 추가 제약).

우회로는 검증된 한 가지뿐:

> **Frame으로 감싼 Connector를 `Frame.clone()`하면 안의 Connector도 함께 복제된다.**

JamFlow는 이 동작에 의존해 동작합니다. 사용자가 FigJam에서 Connector를 한 번만 복사해 Design 파일에 붙여넣으면, 플러그인이 그것을 "씨앗"으로 보존하고 이후 모든 연결을 그 씨앗의 클론으로 만듭니다. 마커, stroke, corner radius, join 등 FigJam Connector의 시각 스타일이 그대로 상속돼요.

플랫폼이 향후 이 우회로마저 차단하면 JamFlow의 핵심 가정이 깨집니다. 그래서 클론 경로 자체를 토글할 수 있는 스위치가 코드에 남아 있어요.

## 3. Seed page / seed frame / paste detection

씨앗은 `__jamflow_seeds`라는 전용 페이지에 lock된 Frame으로 보관합니다. 페이지·프레임 모두 pluginData로 식별 가능하고, 사용자가 임의로 풀거나 옮기지 못하게 잠가둡니다.

paste 감지 흐름:

1. 현재 페이지의 `nodechange` 이벤트에서 CREATE 변경만 추출.
2. 짧은 디바운스로 묶음 처리 (paste 한 번에 여러 이벤트 발생).
3. 후보 Connector를 검증 — 씨앗 페이지 내부 변경, JamFlow가 막 만든 connector, 이미 LineData가 박힌 connector는 제외.
4. 통과하면 Frame으로 감싸 씨앗 페이지로 이동시키고 잠금.

씨앗 상태는 `ready / missing / corrupt / unknown` 네 상태이고, 이 상태는 별도 캐시 레이어를 통해서만 조회합니다(§6 참고).

## 4. alreadyConnected 감지: 2단계 (page scan 없음)

같은 두 프레임을 다시 선택했을 때 "이미 연결됐다"고 판정하는 로직은 다음 두 단계로만 결정합니다.

1. **endpoint pluginData index** — 양쪽 endpoint 노드의 pluginData(`__jamflow_ep_links__`)에 자기 자신을 가리키는 connector id가 저장돼 있습니다. 이게 single source of truth.
2. **`attachedConnectors` API fallback** — index에 miss가 나면 두 노드의 `attachedConnectors`에서 endpoint id로 매칭한 후 LineData를 검증.

원래 sessionIndex라는 1단계가 더 있었지만 stale로 인한 오탐이 잦아 v0.1.4에서 폐기했습니다. **3단계 page scan은 의도적으로 도입하지 않습니다.** dynamic-page 모드에서 page.findAll은 절대 허용 안 됩니다.

`attachedConnectors`가 환경에 따라 없을 수도 있는데, 이 경우에도 page scan으로 fallback하지 않고 그냥 null을 반환합니다. 오탐보다 미감지가 안전한 선택이에요.

stale endpoint id는 lazy 방식으로 정리합니다. lookup 시 dead id를 발견하면 그 자리에서 index에서 제거.

## 5. dynamic-page 제약과 full page scan 금지

`documentAccess: dynamic-page`가 강제하는 룰들이에요. **normal flow에서 금지되는 호출:**

- `figma.loadAllPagesAsync()` (대형 파일 freeze 주범)
- `figma.root` / `figma.currentPage` / `page` 의 `findAll` / `findOne`
- 페이지 루프 + `page.loadAsync` (씨앗 페이지 단일 호출은 예외)
- `documentchange` 리스너 등록
- plugin close 시점의 mirror cleanup
- `attachedConnectors`가 비었을 때의 page scan fallback

대신 노드 조회는 항상 `figma.getNodeByIdAsync`만 사용합니다.

normal flow에서 위 호출들이 필요한 시점은 거의 없어요. 정말 필요할 때(예: 전체 페이지 cleanup)는 `src/main/maintenance/` 모듈에서, 그것도 사용자가 명시 트리거한 maintenance action 안에서만 호출합니다. maintenance 모듈은 normal flow 모듈에서 import 금지입니다.

이 가드를 어기면 v0.1.4에서 잡았던 대형 파일 freeze가 재발해요.

## 6. plugin-main vs message-router 책임 경계

두 모듈은 책임이 다릅니다.

- **plugin-main**: Figma 이벤트 등록(`selectionchange`, `currentpagechange`, `close`, `nodechange`), plugin 내부 상태(예: `_uiReady`, label sync TTL, node-change listener attach 여부), 초기화·종료 라이프사이클.
- **message-router**: UI에서 main으로 들어오는 외부 메시지(`connect-frames`, `save-preset`, `update-line`, …)의 dispatch만 담당.

PR-7 이후 두 모듈은 단방향 의존입니다(plugin-main → message-router). 이전엔 router가 `markUIReady`를 import해 직접 cycle이 형성됐는데, `ui-ready`가 plugin-main의 내부 상태(`_uiReady`) 토글에 불과해서 router를 거칠 의미가 없었어요.

**계약 (PR-7 이후)**: `handleUIMessage`는 진입부에서 `ui-ready`를 직접 처리하고 return하며, 그 외 모든 메시지만 `routeUIMessage`에 위임합니다. router는 외부 UI 메시지의 dispatch에만 집중합니다. UIToMain 타입에서 `ui-ready`를 제거하지 않는 이유는 UI가 여전히 같은 메시지를 보내기 때문이에요.

## 7. Preset / LineData / overrides 계약

세 개의 데이터 모델이 핵심이에요.

- **Preset** — 사용자 단위의 스타일 정의. id, 이름, hex 색, start/end marker, dashPattern, defaultLabel, builtin 여부 등.
- **LineData (v1.1.0)** — 한 connector에 박히는 pluginData. 어떤 preset에서 파생됐는지(`presetId`), 양쪽 endpoint id, 라벨 텍스트, 그리고 선택적인 `overrides`.
- **overrides** — 그 선만의 개별 스타일 오버라이드. `hex`, `startMarker`, `endMarker`, `dashPattern`, `label` 중 일부 또는 전부. 없으면 preset 그대로 따라갑니다.

**Builtin preset (default / yes / no)**은 라벨만 수정 허용입니다. 색·마커·dash·이름은 보호. 이유: 신규 사용자에게 항상 일관된 기본 선택지를 제공하고, 사용자가 의도치 않게 디폴트를 망가뜨리는 사고를 막기 위해서. 사용자 커스텀 preset은 모든 필드 자유입니다.

선 편집 모드에서 override를 비교할 때는 **parent preset이 아니라 "지금 표시 중인 값"과 비교**합니다. parent와 비교하면 사용자가 parent 값으로 되돌릴 때 override 갱신이 안 일어나 잔류 override가 남는 버그가 생겨요.

## 8. Corrupted pluginData 방어 — parseLineData SSOT

플러그인은 외부에서 들어오는 손상된 pluginData를 가정합니다. 다른 도구가 connector에 임의 데이터를 박았거나, 사용자가 직접 편집했거나, 옛 버전 잔재가 남아있을 수 있어요.

방어선은 **`migrate.ts`의 `parseLineData`를 단일 정규화 게이트로** 두는 것입니다.

- 스키마가 깨졌으면 reject (`null` 반환).
- `overrides`가 객체가 아니면 제거.
- `hex`가 정상 #RRGGBB가 아니면 그 키만 제거.
- `dashPattern`이 enum 밖이면 그 키만 제거.
- `label`이 string이 아니면 그 키만 제거.
- `marker` 종류는 enum 검증 + legacy alias 마이그레이션.
- 비어버린 `overrides`는 collapse(undefined로).

이후 호출부는 "parseLineData가 반환한 LineData의 overrides는 이미 normalized 됐다"는 계약을 신뢰합니다. spread할 때마다 재검증하지 않고요. 대신 하나의 추가 안전망으로, UI에 hex를 전달하는 single point에서 한 번 더 `normalizeHex`를 통과시킵니다(defense-in-depth).

이 설계 덕분에 외부 corrupted pluginData가 UI / 스타일 setter / 라벨 sync 경로에 invalid 값을 주입하지 못해요.

## 9. Legacy migration 보존

read 시점에 자동으로 마이그레이션되는 두 종류가 있어요.

- **`'arrow'` marker → `'line-arrow'`**: 옛 버전이 사용하던 alias. 사용자가 그린 기존 선들이 깨지지 않도록 read 시점에 자동 변환.
- **`label.nodeId` / `nodeIds.label`**: 옛날엔 라벨을 별도 Frame/Text 노드로 분리해 connector 옆에 붙였습니다. v1.1.0에서 connector의 native text sublayer로 이전. 옛 데이터를 만나면 label nodeId를 null로 정리하고, 텍스트는 sublayer에서 다시 읽어요.

이 마이그레이션을 보존하는 이유는 **기존 사용자가 그린 선이 그냥 동작해야** 하기 때문입니다. 마이그레이션을 빼면 v1.0.x에서 만든 파일이 v0.1.4에서 라벨 표시가 깨져요. read 자동 + 다음 write 시점에 새 형식으로 저장이라는 패턴은 외부 도구 없이도 자연스럽게 형식이 수렴합니다.

## 10. UX safety: 한글 IME 보호

모든 텍스트 input(프리셋 이름, 라벨, hex 인풋)은 uncontrolled 패턴입니다.

- `defaultValue` + `ref`로 초기값만 박고, `value` prop은 사용하지 않음.
- 변경 사항은 `onInput`/`onBlur` 이벤트에서 ref로 읽어 처리.

이유는 한글 IME composition입니다. controlled input은 매 키 입력마다 Preact가 re-render하면서 IME 조합 중인 텍스트가 깨져요. 사용자가 "키리키리"를 치면 "키리키리리"가 나오는 식의 중복 입력 사고가 v0.1.4 이전에 잡힌 적 있고, 그 회귀를 막기 위해 input은 모두 uncontrolled로 통일했습니다.

추가로 connector 자동 뒤집기도 UX 안전망 중 하나예요. 사용자가 a→b 의도로 두 프레임을 클릭했는데 기존 connector가 b→a 방향이면, 연결 시점에 endpoint를 자동으로 swap합니다.

## 11. Capped DFS (대형 파일 freeze 방지)

normal flow에서 stale 스캔이 필요한 경우(예: 고아 라벨 정리)는 capped DFS만 허용합니다.

- 한도: 방문 노드 약 2만 / connector 약 2천.
- 초과하면 즉시 중단하고 truncated 플래그를 반환.
- UI는 truncated를 받으면 "결과가 부분적일 수 있어요" 알림을 띄워요.

이 한도는 보통 Figma 파일을 충분히 커버하면서 single-thread freeze 위험은 회피하는 절충점입니다. 정말 전체 페이지를 다 봐야 할 때는 maintenance action으로 사용자 동의를 받고 진행합니다.

## 12. Future follow-ups

본 문서 시점에서 의도적으로 미해결로 둔 트랙들이에요.

- **Race condition** — 같은 connector에 대한 다중 동시 요청 reordering, paste 감지와 connect의 충돌 시점 등. 실사용 신호가 들어오면 트랙 진입.
- **복수 connector edge case** — 한 endpoint에 여러 JamFlow line이 동시에 묶이는 시나리오. alreadyConnected 감지가 첫 번째 매칭만 보는 부분 등 보강 여지가 있음.
- **PR-3b** — caller 활용이 명확해질 때 재개할 follow-up. 현재는 호출부 부재로 보류.
- **SPEC_v1.x 정리** — 동일 docs/ 폴더의 SPEC_v1.0 / v1.1 / v1.2가 누적되어 SSOT가 분기 가능 상태. ARCHITECTURE.md 정착 후 별도 트랙으로 정리 예정.

이 follow-up들은 v0.1.4 안정 동작을 깨지 않으므로 즉시 처리 대상은 아니에요.

---

문서가 코드와 어긋나면 **코드가 맞고 이 문서가 틀린 것**입니다. 어긋난 게 발견되면 코드를 따라 본 문서를 갱신하거나 해당 섹션을 삭제해 주세요.
