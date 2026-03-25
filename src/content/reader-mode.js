/**
 * Clean Velog — Reader Mode (Content Script)
 *
 * 포스트 페이지(/@username/post-slug)에서 활성화되는 리더 모드.
 * - 사이드바, 추천 글, 광고, 공유 버튼 등 불필요한 UI 숨김
 * - 글꼴 크기, 줄 높이, 최대 너비, 코드 블록 테마 조절
 * - 설정은 chrome.storage.sync에 저장
 */
(function () {
  'use strict';

  // ═══════════════════════════════════════════════
  //  상수 & 기본 설정
  // ═══════════════════════════════════════════════

  var STORAGE_KEY = 'cvReaderPrefs';

  var DEFAULTS = {
    fontSize: 18,
    lineHeight: 18,   // 내부 값: 14→1.4, 16→1.6, 18→1.8, 20→2.0, 22→2.2
    maxWidth: 800,
    codeTheme: 'dark'  // 'dark' | 'light'
  };

  var CLASS_PREFIX_FS = 'cv-reader-fs-';
  var CLASS_PREFIX_LH = 'cv-reader-lh-';
  var CLASS_PREFIX_MW = 'cv-reader-mw-';
  var CLASS_PREFIX_CODE = 'cv-reader-code-';

  // ═══════════════════════════════════════════════
  //  상태
  // ═══════════════════════════════════════════════

  var prefs = {};
  var isActive = false;
  var toggleBtn = null;
  var panel = null;
  var lastUrl = location.href;

  // ═══════════════════════════════════════════════
  //  유틸리티
  // ═══════════════════════════════════════════════

  function isPostPage() {
    // /@username/slug 형태 — 최소 2개 세그먼트, 첫 번째가 @로 시작
    var path = location.pathname;
    var segments = path.replace(/^\/+/, '').split('/');
    return segments.length >= 2
      && segments[0].charAt(0) === '@'
      && segments[1].length > 0;
  }

  function copyDefaults(dest, src) {
    for (var key in src) {
      if (src.hasOwnProperty(key) && !dest.hasOwnProperty(key)) {
        dest[key] = src[key];
      }
    }
    return dest;
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  // ═══════════════════════════════════════════════
  //  스토리지
  // ═══════════════════════════════════════════════

  function loadPrefs(callback) {
    try {
      chrome.storage.sync.get(STORAGE_KEY, function (result) {
        var saved = (result && result[STORAGE_KEY]) || {};
        prefs = copyDefaults(saved, DEFAULTS);
        if (callback) callback();
      });
    } catch (_) {
      prefs = copyDefaults({}, DEFAULTS);
      if (callback) callback();
    }
  }

  var saveTimer = null;
  function savePrefs() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        var obj = {};
        obj[STORAGE_KEY] = prefs;
        chrome.storage.sync.set(obj);
      } catch (_) { /* 저장 실패 무시 */ }
    }, 500);
  }

  // ═══════════════════════════════════════════════
  //  CSS 클래스 관리
  // ═══════════════════════════════════════════════

  function removeClassesWithPrefix(prefix) {
    var body = document.body;
    var toRemove = [];
    for (var i = 0; i < body.classList.length; i++) {
      if (body.classList[i].indexOf(prefix) === 0) {
        toRemove.push(body.classList[i]);
      }
    }
    for (var j = 0; j < toRemove.length; j++) {
      body.classList.remove(toRemove[j]);
    }
  }

  function applyPrefsClasses() {
    if (!isActive) return;

    var body = document.body;

    // 글꼴 크기
    removeClassesWithPrefix(CLASS_PREFIX_FS);
    var fs = clamp(Math.round(prefs.fontSize), 14, 24);
    body.classList.add(CLASS_PREFIX_FS + fs);

    // 줄 높이 — 슬라이더 값(14~22, step 2)을 클래스로 매핑
    removeClassesWithPrefix(CLASS_PREFIX_LH);
    var lh = clamp(Math.round(prefs.lineHeight), 14, 22);
    // 짝수로 맞춤
    if (lh % 2 !== 0) lh = lh - 1;
    body.classList.add(CLASS_PREFIX_LH + lh);

    // 최대 너비
    removeClassesWithPrefix(CLASS_PREFIX_MW);
    var mw = clamp(Math.round(prefs.maxWidth / 50) * 50, 600, 1000);
    body.classList.add(CLASS_PREFIX_MW + mw);

    // 코드 테마
    removeClassesWithPrefix(CLASS_PREFIX_CODE);
    var theme = prefs.codeTheme === 'light' ? 'light' : 'dark';
    body.classList.add(CLASS_PREFIX_CODE + theme);
  }

  function removeAllReaderClasses() {
    var body = document.body;
    body.classList.remove('cv-reader-mode');
    removeClassesWithPrefix(CLASS_PREFIX_FS);
    removeClassesWithPrefix(CLASS_PREFIX_LH);
    removeClassesWithPrefix(CLASS_PREFIX_MW);
    removeClassesWithPrefix(CLASS_PREFIX_CODE);
  }

  // ═══════════════════════════════════════════════
  //  리더 모드 토글
  // ═══════════════════════════════════════════════

  function activateReaderMode() {
    isActive = true;
    document.body.classList.add('cv-reader-mode');
    applyPrefsClasses();
    if (toggleBtn) toggleBtn.classList.add('cv-reader-active');
  }

  function deactivateReaderMode() {
    isActive = false;
    removeAllReaderClasses();
    if (toggleBtn) toggleBtn.classList.remove('cv-reader-active');
    hidePanel();
  }

  function toggleReaderMode() {
    if (isActive) {
      deactivateReaderMode();
    } else {
      activateReaderMode();
    }
  }

  // ═══════════════════════════════════════════════
  //  UI: 플로팅 토글 버튼
  // ═══════════════════════════════════════════════

  function createToggleButton() {
    if (toggleBtn && toggleBtn.isConnected) return;

    toggleBtn = document.createElement('button');
    toggleBtn.className = 'cv-reader-toggle';
    toggleBtn.setAttribute('type', 'button');
    toggleBtn.setAttribute('aria-label', '리더 모드 토글');
    toggleBtn.setAttribute('title', '리더 모드');
    // 책 아이콘 (유니코드)
    toggleBtn.textContent = '\uD83D\uDCD6';

    toggleBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggleReaderMode();
    });

    document.body.appendChild(toggleBtn);
  }

  function removeToggleButton() {
    if (toggleBtn && toggleBtn.isConnected) {
      toggleBtn.remove();
    }
    toggleBtn = null;
  }

  // ═══════════════════════════════════════════════
  //  UI: 설정 패널
  // ═══════════════════════════════════════════════

  function showPanel() {
    if (!panel) createPanel();
    panel.classList.add('cv-reader-panel-visible');
  }

  function hidePanel() {
    if (panel) panel.classList.remove('cv-reader-panel-visible');
  }

  function togglePanel() {
    if (!panel) {
      createPanel();
      panel.classList.add('cv-reader-panel-visible');
      return;
    }
    panel.classList.toggle('cv-reader-panel-visible');
  }

  function lineHeightDisplayValue(internal) {
    // 14→1.4, 16→1.6, etc.
    return (internal / 10).toFixed(1);
  }

  function createPanel() {
    if (panel && panel.isConnected) return;

    panel = document.createElement('div');
    panel.className = 'cv-reader-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', '리더 모드 설정');

    // 정적 HTML 템플릿 — 사용자 데이터 없음, XSS 안전
    panel.innerHTML = [
      '<div class="cv-reader-panel-title">',
      '  <span>\uB9AC\uB354 \uBAA8\uB4DC \uC124\uC815</span>',
      '  <button type="button" class="cv-reader-panel-close" aria-label="\uB2EB\uAE30">\u00D7</button>',
      '</div>',
      '<div class="cv-reader-control">',
      '  <div class="cv-reader-control-label">',
      '    <span>\uAE00\uAF34 \uD06C\uAE30</span>',
      '    <span class="cv-reader-control-value" id="cv-reader-fs-val"></span>',
      '  </div>',
      '  <input type="range" class="cv-reader-slider" id="cv-reader-fs"',
      '         min="14" max="24" step="1">',
      '</div>',
      '<div class="cv-reader-control">',
      '  <div class="cv-reader-control-label">',
      '    <span>\uC904 \uB192\uC774</span>',
      '    <span class="cv-reader-control-value" id="cv-reader-lh-val"></span>',
      '  </div>',
      '  <input type="range" class="cv-reader-slider" id="cv-reader-lh"',
      '         min="14" max="22" step="2">',
      '</div>',
      '<div class="cv-reader-control">',
      '  <div class="cv-reader-control-label">',
      '    <span>\uCD5C\uB300 \uB108\uBE44</span>',
      '    <span class="cv-reader-control-value" id="cv-reader-mw-val"></span>',
      '  </div>',
      '  <input type="range" class="cv-reader-slider" id="cv-reader-mw"',
      '         min="600" max="1000" step="50">',
      '</div>',
      '<div class="cv-reader-control">',
      '  <div class="cv-reader-control-label">',
      '    <span>\uCF54\uB4DC \uBE14\uB85D \uD14C\uB9C8</span>',
      '  </div>',
      '  <select class="cv-reader-select" id="cv-reader-code">',
      '    <option value="dark">\uB2E4\uD06C</option>',
      '    <option value="light">\uB77C\uC774\uD2B8</option>',
      '  </select>',
      '</div>',
    ].join('\n');

    document.body.appendChild(panel);
    syncPanelValues();
    bindPanelEvents();
  }

  function syncPanelValues() {
    if (!panel) return;

    var fsSlider = panel.querySelector('#cv-reader-fs');
    var lhSlider = panel.querySelector('#cv-reader-lh');
    var mwSlider = panel.querySelector('#cv-reader-mw');
    var codeSelect = panel.querySelector('#cv-reader-code');

    if (fsSlider) fsSlider.value = String(prefs.fontSize);
    if (lhSlider) lhSlider.value = String(prefs.lineHeight);
    if (mwSlider) mwSlider.value = String(prefs.maxWidth);
    if (codeSelect) codeSelect.value = prefs.codeTheme;

    updateValueDisplays();
  }

  function updateValueDisplays() {
    if (!panel) return;

    var fsVal = panel.querySelector('#cv-reader-fs-val');
    var lhVal = panel.querySelector('#cv-reader-lh-val');
    var mwVal = panel.querySelector('#cv-reader-mw-val');

    if (fsVal) fsVal.textContent = prefs.fontSize + 'px';
    if (lhVal) lhVal.textContent = lineHeightDisplayValue(prefs.lineHeight);
    if (mwVal) mwVal.textContent = prefs.maxWidth + 'px';
  }

  function bindPanelEvents() {
    if (!panel) return;

    // 닫기 버튼
    var closeBtn = panel.querySelector('.cv-reader-panel-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        hidePanel();
      });
    }

    // 글꼴 크기 슬라이더
    var fsSlider = panel.querySelector('#cv-reader-fs');
    if (fsSlider) {
      fsSlider.addEventListener('input', function () {
        prefs.fontSize = parseInt(this.value, 10);
        updateValueDisplays();
        applyPrefsClasses();
        savePrefs();
      });
    }

    // 줄 높이 슬라이더
    var lhSlider = panel.querySelector('#cv-reader-lh');
    if (lhSlider) {
      lhSlider.addEventListener('input', function () {
        prefs.lineHeight = parseInt(this.value, 10);
        updateValueDisplays();
        applyPrefsClasses();
        savePrefs();
      });
    }

    // 최대 너비 슬라이더
    var mwSlider = panel.querySelector('#cv-reader-mw');
    if (mwSlider) {
      mwSlider.addEventListener('input', function () {
        prefs.maxWidth = parseInt(this.value, 10);
        updateValueDisplays();
        applyPrefsClasses();
        savePrefs();
      });
    }

    // 코드 블록 테마
    var codeSelect = panel.querySelector('#cv-reader-code');
    if (codeSelect) {
      codeSelect.addEventListener('change', function () {
        prefs.codeTheme = this.value;
        applyPrefsClasses();
        savePrefs();
      });
    }

    // 패널 클릭이 토글 버튼으로 전파되지 않도록
    panel.addEventListener('click', function (e) {
      e.stopPropagation();
    });
  }

  // ═══════════════════════════════════════════════
  //  토글 버튼 우클릭 → 설정 패널 열기
  // ═══════════════════════════════════════════════

  function attachToggleContextMenu() {
    if (!toggleBtn) return;
    toggleBtn.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      if (isActive) {
        togglePanel();
      }
    });

    // 더블클릭으로도 설정 패널 토글
    toggleBtn.addEventListener('dblclick', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (isActive) {
        togglePanel();
      }
    });
  }

  // 패널 외부 클릭 시 닫기
  function handleDocumentClick(e) {
    if (!panel || !panel.classList.contains('cv-reader-panel-visible')) return;
    if (panel.contains(e.target)) return;
    if (toggleBtn && toggleBtn.contains(e.target)) return;
    hidePanel();
  }

  // ═══════════════════════════════════════════════
  //  SPA 네비게이션 감지
  // ═══════════════════════════════════════════════

  function onUrlChange() {
    if (isPostPage()) {
      createToggleButton();
      attachToggleContextMenu();
    } else {
      deactivateReaderMode();
      removeToggleButton();
      removePanel();
    }
  }

  function removePanel() {
    if (panel && panel.isConnected) panel.remove();
    panel = null;
  }

  // ═══════════════════════════════════════════════
  //  초기화
  // ═══════════════════════════════════════════════

  function init() {
    loadPrefs(function () {
      if (!isPostPage()) return;
      createToggleButton();
      attachToggleContextMenu();
    });

    // SPA 라우팅 감시
    var navObserver = new MutationObserver(function () {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        onUrlChange();
      }
    });

    if (document.body) {
      navObserver.observe(document.body, { childList: true, subtree: true });
    }

    // 패널 외부 클릭 감지
    document.addEventListener('click', handleDocumentClick, true);
  }

  init();
})();
