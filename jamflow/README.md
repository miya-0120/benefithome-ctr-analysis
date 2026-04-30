# JamFlow v0.1.4

> Figma Design 파일에서 사용자 플로우 화살표를 빠르게 그리는 Figma Plugin.
> 개인 도구 (Personal). 비공개. **무단 배포·재사용 금지.**

Figma Design은 자체 화살표 도구가 없어요. FigJam의 Connector를 한 번 복사해두면,
이후엔 프레임 두 개만 골라서 자동 연결할 수 있어요.

---

## TL;DR

```bash
gh repo clone jaechi-factory/jamflow
cd jamflow
npm install && npm run build
# Figma 데스크톱 → Plugins → Development → Import plugin from manifest...
# → jamflow/manifest.json 선택
```

요구사항: Node 18+, Figma 데스크톱 앱.

---

## 설치

### 1. 저장소 clone

```bash
gh repo clone jaechi-factory/jamflow
cd jamflow
```

또는 https로:

```bash
git clone https://github.com/jaechi-factory/jamflow.git
cd jamflow
```

> private repo예요. 초대받은 GitHub 계정으로 인증돼야 clone 가능합니다.

### 2. 의존성 설치 + 빌드

```bash
npm install
npm run build
```

→ `dist/main.js`, `dist/ui.html` 생성.

### 3. Figma 데스크톱에 플러그인 등록

1. Figma 데스크톱 앱 실행 (웹 X)
2. 메뉴 `Plugins → Development → Import plugin from manifest...`
3. clone한 `jamflow/manifest.json` 선택
4. 메뉴 `Plugins → Development → JamFlow 열기`

### 4. 코드 수정 후 재실행

```bash
npm run build
```

Figma 플러그인 창 닫고 다시 메뉴에서 `JamFlow 열기`. **manifest.json 수정 시에만** Figma에서 재import 필요.

---

## 사용법

### 첫 진입 — 화살표 씨앗 등록 (Figma 파일마다 1회)

JamFlow은 FigJam의 Connector를 "씨앗"으로 빌려와 Figma Design에 옮기는 구조입니다.

1. 플러그인 열기 → **"플러그인 사용이 처음이신가요?"** 안내 배너가 떠요
2. 별도 탭에서 FigJam 파일 열기
3. FigJam에서 Connector 하나 그림 → `⌘C`
4. Figma Design 파일로 돌아와서 `⌘V`
5. 자동으로 `__jamflow_seeds` 페이지 생성 + "씨앗을 등록했어요" 토스트

### 선 연결

1. 패널에서 프리셋 클릭 (예: `Yes`, `No`, `default`)
2. Figma 캔버스에서 프레임 두 개를 Shift+클릭
3. 패널의 **연결** 버튼 (또는 패널 포커스 시 `⌘⇧F`)

### 프리셋 단축키

패널에 포커스 있을 때 `1`~`9` 키로 프리셋 활성화.

### 프리셋 추가

패널 프리셋 영역의 `[추가]` 버튼 → 색·마커·라벨 입력 → `[선택 완료]`.

### 프리셋 수정 / 삭제

- **커스텀 프리셋**: chip 클릭하면 바로 편집 가능. 변경 시 `[수정 완료]` 버튼이 나타나요. `[삭제]` 버튼은 항상 표시.
- **기본 프리셋** (default / Yes / No): 라벨만 수정 가능. 색·마커는 보호.

### 라벨 편집

- 패널의 "라벨 입력(선택)" 인풋에 입력 → 다음 연결부터 자동 적용
- 이미 그려진 선 → 라벨 더블클릭 → Figma 네이티브 텍스트 편집. 길이가 바뀌면 플러그인이 자동 재배치.

### 선 방향 조정

선 하나 클릭 → 패널에 "시작/끝 방향" 버튼 → 자동/위/아래/왼쪽/오른쪽 중 선택.

### 프레임 이동·삭제

- 이동: Connector가 네이티브 magnet으로 자동 추적
- 삭제: Figma가 Connector 자동 제거. 라벨이 남으면 플러그인 재오픈 시 "정리" 배너로 일괄 삭제.

---

## 트러블슈팅

### 변경사항이 반영 안 돼요

- 빌드 후에도 옛 화면이 보이면: Figma → Plugins → Development → **Import plugin from manifest...** 다시 선택해서 강제 reload
- 그래도 안 되면 Figma 데스크톱 앱 재시작

### "이미 연결된 프레임이에요" 오탐

- 직전 연결을 삭제했는데도 다시 연결할 때 이 메시지가 뜨면 v0.1.4 hotfix로 해결됨. main 최신으로 pull 후 재빌드.

### 한글 입력이 중복으로 들어가요 ("키리키리" → "키리키리리")

- v0.1.4 hotfix로 해결. main 최신 + manifest 재import 필요.

### Connector 생성 실패 (`connect-frames failed`)

- Figma의 dynamic-page 모드 sync API 차단 이슈. v0.1.4에서 async API로 전환 완료. main 최신으로 pull 후 재빌드.

### 대형 파일에서 freeze

- 수만~수십만 노드 파일에서 plugin open / selection / connect / close 시 20~30초 freeze는 v0.1.4 P0-P2 작업으로 제거됨.

---

## 기술 스택

- TypeScript 5 / esbuild / Preact 10 / Vitest 3
- Figma Plugin API 1.0.0 (`documentAccess: dynamic-page`)
- Path alias: `@shared`, `@main`, `@ui`

## 명령 요약

```bash
npx tsc --noEmit         # 타입체크
npm run build            # 빌드
npm test -- --run        # 테스트 (171 케이스)
```

## 파일 구조

```
src/
├── main/          # Figma 샌드박스 (line-creator, seed-manager, plugin-main 등)
├── shared/        # 공유 타입·카피
├── ui/            # Preact UI 컴포넌트
└── ui/ui.html     # 인라인 CSS·진입점
tests/             # vitest 단위 + perf guard
dist/              # 빌드 산출물 (gitignored)
```

---

## 라이선스

**Private. All Rights Reserved.**

이 저장소와 산출물은 **개인 도구 (Personal Tool)**예요. 작성자(@jaechi-factory)의 명시 허락 없이 다음 행위를 금합니다:

- 제3자에게 코드·산출물·바이너리 재배포
- 공개 저장소(public repo) 또는 패키지 매니저(npm 등)에 게시
- 상업적 이용 또는 파생 저작물 공개
- 소스코드 일부·전체를 다른 프로젝트에 통합

초대받은 사용자는 본인 사용 한정으로 clone·빌드·실행할 수 있어요. 무단 배포·재사용 발견 시 즉시 contact 부탁드립니다.

이 도구는 어떤 회사·조직과도 무관한 작성자 개인의 작업물입니다.
