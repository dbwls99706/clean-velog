/**
 * Clean Velog — Custom Theme System (Content Script)
 *
 * Velog 기본 다크/라이트 테마 위에 CSS 변수 오버라이드를 적용하는
 * 커스텀 테마 시스템.
 *
 * 프리셋:
 *   - "기본"     : 오버라이드 없음 (Velog 기본 테마 유지)
 *   - "세피아"   : 따뜻한 세피아 톤
 *   - "미드나이트" : 깊은 AMOLED 다크
 *   - "포레스트"  : 그린 틴트 다크
 */
(function () {
  'use strict';

  // ═══════════════════════════════════════════════
  //  상수
  // ═══════════════════════════════════════════════

  var STORAGE_KEY = 'cv-custom-theme';
  var ATTR_NAME = 'data-cv-theme';
  var STYLE_ID = 'cv-custom-theme-style';

  var THEME_PRESETS = {
    '기본': null,
    '세피아': {
      '--bg-page1': '#f4ecd8',
      '--bg-page2': '#efe6cf',
      '--bg-element1': '#e8dfc8',
      '--bg-element2': '#e0d5ba',
      '--bg-element3': '#d8ccae',
      '--bg-element4': '#f0e8d2',
      '--text1': '#5b4636',
      '--text2': '#7a6352',
      '--text3': '#9a8878',
      '--text4': '#bba894',
      '--border1': '#d4c4a8',
      '--border2': '#c9b696',
      '--border3': '#bda884',
      '--border4': '#b09a72',
      '--primary1': '#d4a574',
      '--primary2': '#c4905e',
      '--destructive1': '#c0392b',
      '--destructive2': '#a93226',
      '--button-text': '#fff',
    },
    '미드나이트': {
      '--bg-page1': '#0d1117',
      '--bg-page2': '#0d1117',
      '--bg-element1': '#161b22',
      '--bg-element2': '#1c2129',
      '--bg-element3': '#21262d',
      '--bg-element4': '#282e36',
      '--text1': '#c9d1d9',
      '--text2': '#a8b2bc',
      '--text3': '#8b949e',
      '--text4': '#6e7681',
      '--border1': '#21262d',
      '--border2': '#30363d',
      '--border3': '#3b424a',
      '--border4': '#484f58',
      '--primary1': '#58a6ff',
      '--primary2': '#388bfd',
      '--destructive1': '#f85149',
      '--destructive2': '#da3633',
      '--button-text': '#fff',
    },
    '포레스트': {
      '--bg-page1': '#1a2e1a',
      '--bg-page2': '#1a2e1a',
      '--bg-element1': '#223522',
      '--bg-element2': '#2a3d2a',
      '--bg-element3': '#324532',
      '--bg-element4': '#3a4d3a',
      '--text1': '#b8d4b8',
      '--text2': '#98be98',
      '--text3': '#78a878',
      '--text4': '#5a8a5a',
      '--border1': '#2a3d2a',
      '--border2': '#3a5a3a',
      '--border3': '#4a6a4a',
      '--border4': '#5a7a5a',
      '--primary1': '#4caf50',
      '--primary2': '#388e3c',
      '--destructive1': '#ef5350',
      '--destructive2': '#d32f2f',
      '--button-text': '#fff',
    },
  };

  // ═══════════════════════════════════════════════
  //  스타일 주입 / 제거
  // ═══════════════════════════════════════════════

  /**
   * 현재 주입된 테마 스타일 엘리먼트를 제거한다.
   */
  function removeThemeStyle() {
    var el = document.getElementById(STYLE_ID);
    if (el) {
      el.parentNode.removeChild(el);
    }
    document.body.removeAttribute(ATTR_NAME);
  }

  /**
   * CSS 변수 오버라이드를 담은 <style> 엘리먼트를 주입한다.
   * @param {string} themeName - 프리셋 이름
   * @param {Object} vars - CSS 변수 맵
   */
  function injectThemeStyle(themeName, vars) {
    removeThemeStyle();

    if (!vars) return;

    // body 속성 설정 (CSS 선택자 매칭용)
    document.body.setAttribute(ATTR_NAME, themeName);

    // CSS 변수 오버라이드 문자열 생성
    var cssLines = [];
    var keys = Object.keys(vars);
    for (var i = 0; i < keys.length; i++) {
      cssLines.push('  ' + keys[i] + ': ' + vars[keys[i]] + ' !important;');
    }

    var css =
      'body[' + ATTR_NAME + '="' + themeName + '"] {\n' +
      cssLines.join('\n') + '\n' +
      '}\n';

    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ═══════════════════════════════════════════════
  //  테마 적용
  // ═══════════════════════════════════════════════

  /**
   * 주어진 이름의 테마를 적용한다.
   * @param {string} name - 프리셋 이름 ("기본", "세피아", "미드나이트", "포레스트")
   */
  function applyTheme(name) {
    if (!name || name === '기본') {
      removeThemeStyle();
      return;
    }

    var vars = THEME_PRESETS[name];
    if (!vars) {
      removeThemeStyle();
      return;
    }

    injectThemeStyle(name, vars);
  }

  /**
   * 테마를 적용하고 chrome.storage.sync에 저장한다.
   * @param {string} name
   */
  function setTheme(name) {
    applyTheme(name);

    var data = {};
    data[STORAGE_KEY] = name;
    chrome.storage.sync.set(data);
  }

  // ═══════════════════════════════════════════════
  //  초기화
  // ═══════════════════════════════════════════════

  /**
   * 저장된 테마를 불러와 적용한다.
   */
  function init() {
    chrome.storage.sync.get(STORAGE_KEY, function (result) {
      var saved = result[STORAGE_KEY];
      if (saved && THEME_PRESETS.hasOwnProperty(saved)) {
        applyTheme(saved);
      }
    });
  }

  // ═══════════════════════════════════════════════
  //  메시지 리스너 (팝업 ↔ 콘텐츠)
  // ═══════════════════════════════════════════════

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (message.type === 'cv-set-theme') {
      setTheme(message.theme);
      sendResponse({ success: true, theme: message.theme });
      return true;
    }

    if (message.type === 'cv-get-theme') {
      chrome.storage.sync.get(STORAGE_KEY, function (result) {
        var current = result[STORAGE_KEY] || '기본';
        sendResponse({
          success: true,
          theme: current,
          presets: Object.keys(THEME_PRESETS),
        });
      });
      return true; // 비동기 sendResponse
    }
  });

  // ═══════════════════════════════════════════════
  //  실행
  // ═══════════════════════════════════════════════

  if (document.body) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init);
  }
})();
