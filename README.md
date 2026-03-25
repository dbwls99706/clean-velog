# Clean Velog

Velog 피드의 스팸 게시글을 자동으로 필터링하고, 검색 정렬/리더 모드/북마크/팔로우 알림 등 읽기 경험을 개선하는 크롬 확장 프로그램.

## 기능

### 스팸 필터
- **스팸 게시글 자동 차단** — 출장/도박/불법 서비스 등 스팸 게시글을 피드에서 숨김
- **키워드 + 패턴 + 반복도 3단계 필터** — 변형 스팸도 감지
- **실시간 필터링** — 무한 스크롤, SPA 네비게이션 대응
- **커스텀 키워드** — 사용자가 추가 차단 키워드 설정 가능
- **Flash of Spam 방지** — `document_start` CSS 주입으로 스팸이 순간적으로 보이는 현상 제거

### 검색 고급 필터
- **완전한 검색 정렬** — `/search` 페이지에서 숨겨진 과거 데이터까지 심층 탐색(Deep Fetch)하여 최신순/인기순/오래된순 완벽 정렬.

### 읽기 경험 개선
- **키보드 단축키** — `j`/`k` 다음/이전 포스트, `s` 북마크, `/` 검색 포커스, `?` 도움말
- **플로팅 북마크** — 화면 우측 상단 고정으로 기존 UI를 방해하지 않는 깔끔한 북마크 버튼

### 생산성 + 연동
- **팔로우 피드 동기화** — 피드 탭 상단에 내가 팔로우한 사용자의 최신 글을 직관적인 배너 UI로 제공
- **미리보기 강화** — 카드 hover 시 잘림 없는 본문 전체 미리보기 팝오버 제공

## 설치

1. 이 저장소를 클론하거나 ZIP 다운로드
2. `chrome://extensions` 접속
3. **개발자 모드** 활성화
4. **압축해제된 확장 프로그램을 로드합니다** → `clean-velog` 폴더 선택

## 빌드 (선택)

```bash
npm install
npm run build    # Vite + CRXJS → dist/
npm run zip      # ZIP 패키징
```

빌드 없이도 소스 폴더를 직접 로드하여 사용 가능합니다.

## 테스트

```bash
node test/spam-filter.test.js
```

## 프로젝트 구조

```
clean-velog/
├── manifest.json              # Chrome Extension Manifest V3
├── src/
│   ├── background.js          # Service Worker (배지, 팔로우 알림)
│   └── content/
│       ├── early-hide.css     # Flash of Spam 방지 (document_start)
│       ├── spam-filter.js/css # 스팸 필터 핵심 로직
│       ├── feed-sort.js/css   # 검색 정렬 + 고급 필터
│       ├── keyboard-shortcuts.js/css # 키보드 단축키
│       ├── bookmarks.js/css   # 북마크 시스템
│       └── preview-enhance.js/css # 미리보기 + 읽기 시간
├── popup/                     # 팝업 UI (필터/북마크/팔로우/설정 탭)
├── icons/                     # 확장 프로그램 아이콘
├── test/                      # 스팸 필터 테스트 (63건)
├── scripts/zip.js             # ZIP 패키징 스크립트
└── .github/workflows/         # GitHub Actions CI/CD
```

## 기술 스택

- Chrome Extension Manifest V3
- Vanilla JS (빌드 도구 없이 동작, 선택적 Vite + CRXJS)
- chrome.storage API (sync + local)
- chrome.alarms + chrome.notifications API
- Velog GraphQL API (`v2.velog.io/graphql`)
- 단일 MutationObserver per script (무한 스크롤 + SPA 대응)

## 라이선스

MIT

---
*Authored by [dbwls99706](https://github.com/dbwls99706)*
