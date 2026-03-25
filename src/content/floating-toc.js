/**
 * Clean Velog — Floating Table of Contents (Content Script)
 *
 * Post 페이지(/@username/slug)에서 h1~h3 헤딩을 수집하여
 * 우측에 플로팅 TOC 사이드바를 표시한다.
 *
 * - IntersectionObserver로 현재 섹션 하이라이트
 * - 클릭 시 부드러운 스크롤 이동
 * - 접기/펼치기 토글
 * - reader-mode.js와 충돌하지 않음 (독립 IIFE, 고유 cv-toc- 접두어)
 */
(function () {
  'use strict';

  // ═══════════════════════════════════════════════
  //  상수
  // ═══════════════════════════════════════════════

  var PANEL_ID = 'cv-toc-panel';
  var HEADING_SELECTOR = 'h1, h2, h3';
  var CONTENT_SELECTORS = [
    '.atom-one',
    '.atom-one-dark',
    '.atom-one-light',
    '[class*="PostContent"]',
    '[class*="post-content"]',
    '[class*="MarkdownRender"]',
    '[class*="markdown-render"]',
    'article',
    '.post-body',
  ];
  var STORAGE_KEY = 'cvTocCollapsed';
  var OBSERVER_THRESHOLD = 0;
  var OBSERVER_ROOT_MARGIN = '0px 0px -70% 0px';
  var REBUILD_DEBOUNCE_MS = 500;
  var NAV_CHECK_INTERVAL_MS = 800;

  // ═══════════════════════════════════════════════
  //  상태
  // ═══════════════════════════════════════════════

  var panel = null;
  var tocList = null;
  var headingElements = [];
  var linkElements = [];
  var intersectionObserver = null;
  var activeIndex = -1;
  var isCollapsed = false;
  var lastUrl = location.href;
  var rebuildTimer = null;
  var navCheckTimer = null;
  var mutationObserver = null;

  // ═══════════════════════════════════════════════
  //  URL 판별 — /@username/post-slug 패턴
  // ═══════════════════════════════════════════════

  function isPostPage() {
    var path = location.pathname;
    if (!path.startsWith('/@')) return false;
    // /@username/slug — 최소 2 세그먼트 필요
    var segments = path.replace(/^\//, '').replace(/\/+$/, '').split('/');
    return segments.length >= 2;
  }

  // ═══════════════════════════════════════════════
  //  콘텐츠 영역 탐색
  // ═══════════════════════════════════════════════

  function findContentArea() {
    for (var i = 0; i < CONTENT_SELECTORS.length; i++) {
      try {
        var el = document.querySelector(CONTENT_SELECTORS[i]);
        if (el) return el;
      } catch (_) { /* invalid selector */ }
    }
    return null;
  }

  // ═══════════════════════════════════════════════
  //  헤딩 수집
  // ═══════════════════════════════════════════════

  function collectHeadings(contentArea) {
    if (!contentArea) return [];
    var raw = contentArea.querySelectorAll(HEADING_SELECTOR);
    var result = [];
    for (var i = 0; i < raw.length; i++) {
      var h = raw[i];
      var text = (h.textContent || '').trim();
      if (!text) continue;
      // 헤딩에 id가 없으면 부여
      if (!h.id) {
        h.id = 'cv-toc-heading-' + i;
      }
      result.push({
        el: h,
        id: h.id,
        text: text,
        level: parseInt(h.tagName.charAt(1), 10),
      });
    }
    return result;
  }

  // ═══════════════════════════════════════════════
  //  패널 생성
  // ═══════════════════════════════════════════════

  function createPanel() {
    if (document.getElementById(PANEL_ID)) {
      panel = document.getElementById(PANEL_ID);
      tocList = panel.querySelector('#cv-toc-list');
      return;
    }

    panel = document.createElement('div');
    panel.id = PANEL_ID;

    // Header
    var header = document.createElement('div');
    header.id = 'cv-toc-header';

    var title = document.createElement('span');
    title.id = 'cv-toc-title';
    title.textContent = 'Table of Contents';

    var toggle = document.createElement('button');
    toggle.id = 'cv-toc-toggle';
    toggle.setAttribute('aria-label', 'Toggle table of contents');
    toggle.title = 'Toggle TOC';
    toggle.innerHTML = '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg">'
      + '<path d="M2 3h12v1.5H2V3zm0 4h12v1.5H2V7zm0 4h8v1.5H2V11z"/>'
      + '</svg>';
    toggle.addEventListener('click', handleToggle);

    header.appendChild(title);
    header.appendChild(toggle);

    // List
    tocList = document.createElement('ul');
    tocList.id = 'cv-toc-list';

    panel.appendChild(header);
    panel.appendChild(tocList);
    document.body.appendChild(panel);

    // 저장된 접힘 상태 복원
    restoreCollapseState();
  }

  // ═══════════════════════════════════════════════
  //  TOC 목록 렌더링
  // ═══════════════════════════════════════════════

  function renderToc(headings) {
    if (!tocList) return;
    tocList.innerHTML = '';
    linkElements = [];

    if (headings.length === 0) {
      var empty = document.createElement('li');
      empty.id = 'cv-toc-empty';
      empty.textContent = 'No headings found';
      tocList.appendChild(empty);
      return;
    }

    for (var i = 0; i < headings.length; i++) {
      var h = headings[i];
      var li = document.createElement('li');
      li.className = 'cv-toc-item cv-toc-h' + h.level;

      var a = document.createElement('a');
      a.className = 'cv-toc-link';
      a.textContent = h.text;
      a.setAttribute('data-cv-toc-index', String(i));
      a.setAttribute('title', h.text);
      a.addEventListener('click', handleLinkClick);

      li.appendChild(a);
      tocList.appendChild(li);
      linkElements.push(a);
    }
  }

  // ═══════════════════════════════════════════════
  //  클릭 핸들러 — 부드러운 스크롤
  // ═══════════════════════════════════════════════

  function handleLinkClick(e) {
    e.preventDefault();
    var idx = parseInt(this.getAttribute('data-cv-toc-index'), 10);
    if (isNaN(idx) || idx < 0 || idx >= headingElements.length) return;

    var heading = headingElements[idx];
    if (!heading || !heading.el) return;

    heading.el.scrollIntoView({ behavior: 'smooth', block: 'start' });

    // 즉시 활성 상태 업데이트
    setActive(idx);
  }

  // ═══════════════════════════════════════════════
  //  접기/펼치기
  // ═══════════════════════════════════════════════

  function handleToggle() {
    isCollapsed = !isCollapsed;
    applyCollapseState();
    saveCollapseState();
  }

  function applyCollapseState() {
    if (!panel) return;
    if (isCollapsed) {
      panel.classList.add('cv-toc-collapsed');
    } else {
      panel.classList.remove('cv-toc-collapsed');
    }
  }

  function saveCollapseState() {
    try {
      chrome.storage.local.set({ cvTocCollapsed: isCollapsed });
    } catch (_) {
      // storage unavailable
    }
  }

  function restoreCollapseState() {
    try {
      chrome.storage.local.get({ cvTocCollapsed: false }, function (result) {
        if (chrome.runtime.lastError) return;
        isCollapsed = Boolean(result.cvTocCollapsed);
        applyCollapseState();
      });
    } catch (_) {
      // storage unavailable
    }
  }

  // ═══════════════════════════════════════════════
  //  IntersectionObserver — 현재 섹션 추적
  // ═══════════════════════════════════════════════

  function setupObserver() {
    destroyObserver();

    if (headingElements.length === 0) return;

    intersectionObserver = new IntersectionObserver(
      handleIntersection,
      {
        root: null,
        rootMargin: OBSERVER_ROOT_MARGIN,
        threshold: OBSERVER_THRESHOLD,
      }
    );

    for (var i = 0; i < headingElements.length; i++) {
      if (headingElements[i].el) {
        intersectionObserver.observe(headingElements[i].el);
      }
    }
  }

  function destroyObserver() {
    if (intersectionObserver) {
      intersectionObserver.disconnect();
      intersectionObserver = null;
    }
  }

  function handleIntersection(entries) {
    // 가장 위쪽에 보이는 헤딩을 활성으로 설정
    var topEntry = null;
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].isIntersecting) {
        if (!topEntry || entries[i].boundingClientRect.top < topEntry.boundingClientRect.top) {
          topEntry = entries[i];
        }
      }
    }

    if (topEntry) {
      var idx = findHeadingIndex(topEntry.target);
      if (idx !== -1) {
        setActive(idx);
      }
    }
  }

  function findHeadingIndex(el) {
    for (var i = 0; i < headingElements.length; i++) {
      if (headingElements[i].el === el) return i;
    }
    return -1;
  }

  function setActive(idx) {
    if (idx === activeIndex) return;
    activeIndex = idx;

    for (var i = 0; i < linkElements.length; i++) {
      if (i === idx) {
        linkElements[i].classList.add('cv-toc-active');
        // 활성 항목이 보이도록 스크롤
        scrollLinkIntoView(linkElements[i]);
      } else {
        linkElements[i].classList.remove('cv-toc-active');
      }
    }
  }

  function scrollLinkIntoView(linkEl) {
    if (!tocList || !linkEl) return;
    var listRect = tocList.getBoundingClientRect();
    var linkRect = linkEl.getBoundingClientRect();

    if (linkRect.top < listRect.top || linkRect.bottom > listRect.bottom) {
      linkEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  // ═══════════════════════════════════════════════
  //  TOC 빌드 / 리빌드
  // ═══════════════════════════════════════════════

  function buildToc() {
    if (!isPostPage()) {
      destroy();
      return;
    }

    var contentArea = findContentArea();
    var headings = collectHeadings(contentArea);

    if (headings.length === 0) {
      // 콘텐츠가 아직 로드되지 않았을 수 있으므로 패널은 유지
      if (!panel) {
        createPanel();
        renderToc([]);
      }
      return;
    }

    headingElements = headings;
    createPanel();
    renderToc(headings);
    setupObserver();
    activeIndex = -1;
  }

  function scheduleBuild() {
    if (rebuildTimer) clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(function () {
      rebuildTimer = null;
      buildToc();
    }, REBUILD_DEBOUNCE_MS);
  }

  // ═══════════════════════════════════════════════
  //  정리
  // ═══════════════════════════════════════════════

  function destroy() {
    destroyObserver();
    headingElements = [];
    linkElements = [];
    activeIndex = -1;

    if (panel && panel.parentNode) {
      panel.parentNode.removeChild(panel);
    }
    panel = null;
    tocList = null;
  }

  // ═══════════════════════════════════════════════
  //  SPA 내비게이션 감지
  // ═══════════════════════════════════════════════

  function checkNavigation() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      destroy();
      // SPA 전환 후 DOM이 안정될 때까지 대기
      setTimeout(function () {
        buildToc();
      }, 600);
    }
  }

  // ═══════════════════════════════════════════════
  //  DOM 변경 감지 — 콘텐츠 로딩 후 TOC 재구성
  // ═══════════════════════════════════════════════

  function startMutationObserver() {
    if (mutationObserver) return;

    mutationObserver = new MutationObserver(function () {
      checkNavigation();
      // Post 페이지에서 콘텐츠 변경 시 TOC 재구성
      if (isPostPage()) {
        scheduleBuild();
      }
    });

    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  // ═══════════════════════════════════════════════
  //  주기적 내비게이션 체크 (popstate 보완)
  // ═══════════════════════════════════════════════

  function startNavCheck() {
    if (navCheckTimer) return;
    navCheckTimer = setInterval(checkNavigation, NAV_CHECK_INTERVAL_MS);
  }

  // popstate 이벤트 (뒤로/앞으로 버튼)
  window.addEventListener('popstate', function () {
    setTimeout(function () {
      checkNavigation();
    }, 100);
  });

  // ═══════════════════════════════════════════════
  //  초기화 — run_at: document_idle이므로 DOM 준비 완료
  // ═══════════════════════════════════════════════

  function init() {
    buildToc();
    startMutationObserver();
    startNavCheck();
  }

  // 페이지 준비 확인
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
