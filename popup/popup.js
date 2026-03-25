/**
 * Clean Velog — Popup Script v2.0
 *
 * 탭 UI: 필터 / 북마크 / 팔로우 / 설정
 * XSS 방지: innerHTML 미사용 (DOM API만). 단, 정적 아이콘은 예외.
 */

document.addEventListener('DOMContentLoaded', function () {
  var MAX_KEYWORDS = 50;
  var MAX_KEYWORD_LEN = 50;

  // ── 탭 시스템 ──

  var tabBtns = document.querySelectorAll('.tab-btn');
  var tabPanels = document.querySelectorAll('.tab-panel');

  for (var t = 0; t < tabBtns.length; t++) {
    tabBtns[t].addEventListener('click', function () {
      for (var i = 0; i < tabBtns.length; i++) tabBtns[i].classList.remove('active');
      for (var j = 0; j < tabPanels.length; j++) tabPanels[j].classList.remove('active');
      this.classList.add('active');
      var panel = document.getElementById('tab-' + this.dataset.tab);
      if (panel) panel.classList.add('active');

      // 북마크 탭 활성화 시 목록 로드
      if (this.dataset.tab === 'bookmarks') loadBookmarks();
    });
  }

  // ── 기존 필터 기능 ──

  var toggleFilter = document.getElementById('toggle-filter');
  var sessionCount = document.getElementById('session-count');
  var totalCount = document.getElementById('total-count');
  var btnShowBlocked = document.getElementById('btn-show-blocked');
  var btnHideBlocked = document.getElementById('btn-hide-blocked');
  var keywordInput = document.getElementById('keyword-input');
  var btnAddKeyword = document.getElementById('btn-add-keyword');
  var keywordTags = document.getElementById('keyword-tags');

  function sendToActiveTab(message, callback) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      if (chrome.runtime.lastError || !tabs || !tabs[0]) { if (callback) callback(null); return; }
      var url = tabs[0].url || '';
      if (!url.includes('velog.io')) { if (callback) callback(null); return; }
      chrome.tabs.sendMessage(tabs[0].id, message, function (response) {
        if (chrome.runtime.lastError) { if (callback) callback(null); return; }
        if (callback) callback(response);
      });
    });
  }

  function sanitizeString(str) {
    if (typeof str !== 'string') return '';
    return str.trim();
  }

  // 설정 로드
  chrome.storage.sync.get(
    { enabled: true, blockedCount: 0, customKeywords: [], cvTheme: 'default',
      followCheckEnabled: false, followCheckInterval: 30, followUsers: [] },
    function (result) {
      if (chrome.runtime.lastError) return;

      toggleFilter.checked = result.enabled !== false;
      if (totalCount.textContent === '0' || !totalCount.dataset.live) {
        totalCount.textContent = String(result.blockedCount || 0);
      }
      renderKeywords(Array.isArray(result.customKeywords) ? result.customKeywords : []);
    }
  );

  // 통계
  sendToActiveTab({ type: 'GET_STATS' }, function (response) {
    if (!response) return;
    sessionCount.textContent = String(response.sessionBlocked || 0);
    totalCount.textContent = String(response.totalBlocked || 0);
    totalCount.dataset.live = '1';
  });

  toggleFilter.addEventListener('change', function () {
    var enabled = toggleFilter.checked;
    chrome.storage.sync.set({ enabled: enabled });
    sendToActiveTab({ type: 'TOGGLE_FILTER', enabled: enabled });
  });

  btnShowBlocked.addEventListener('click', function () {
    btnShowBlocked.hidden = true; btnHideBlocked.hidden = false;
    sendToActiveTab({ type: 'SHOW_BLOCKED' });
  });
  btnHideBlocked.addEventListener('click', function () {
    btnHideBlocked.hidden = true; btnShowBlocked.hidden = false;
    sendToActiveTab({ type: 'HIDE_BLOCKED' });
  });

  // 키워드 관리
  function addKeyword() {
    var keyword = sanitizeString(keywordInput.value);
    if (!keyword) return;
    if (keyword.length > MAX_KEYWORD_LEN) keyword = keyword.slice(0, MAX_KEYWORD_LEN);
    chrome.storage.sync.get({ customKeywords: [] }, function (result) {
      if (chrome.runtime.lastError) return;
      var keywords = Array.isArray(result.customKeywords) ? result.customKeywords : [];
      if (keywords.indexOf(keyword) !== -1) { keywordInput.value = ''; return; }
      if (keywords.length >= MAX_KEYWORDS) return;
      keywords.push(keyword);
      chrome.storage.sync.set({ customKeywords: keywords }, function () {
        if (chrome.runtime.lastError) return;
        keywordInput.value = '';
        renderKeywords(keywords);
        sendToActiveTab({ type: 'UPDATE_KEYWORDS', keywords: keywords });
      });
    });
  }

  function removeKeyword(keyword) {
    chrome.storage.sync.get({ customKeywords: [] }, function (result) {
      if (chrome.runtime.lastError) return;
      var keywords = (Array.isArray(result.customKeywords) ? result.customKeywords : [])
        .filter(function (k) { return k !== keyword; });
      chrome.storage.sync.set({ customKeywords: keywords }, function () {
        if (chrome.runtime.lastError) return;
        renderKeywords(keywords);
        sendToActiveTab({ type: 'UPDATE_KEYWORDS', keywords: keywords });
      });
    });
  }

  function renderKeywords(keywords) {
    while (keywordTags.firstChild) keywordTags.removeChild(keywordTags.firstChild);
    for (var i = 0; i < keywords.length; i++) {
      var kw = keywords[i];
      var tag = document.createElement('span');
      tag.className = 'keyword-tag';
      tag.setAttribute('role', 'listitem');
      tag.appendChild(document.createTextNode(kw));
      var removeBtn = document.createElement('button');
      removeBtn.className = 'remove';
      removeBtn.type = 'button';
      removeBtn.textContent = '\u00D7';
      removeBtn.title = kw + ' 삭제';
      removeBtn.dataset.keyword = kw;
      removeBtn.addEventListener('click', (function (k) {
        return function () { removeKeyword(k); };
      })(kw));
      tag.appendChild(removeBtn);
      keywordTags.appendChild(tag);
    }
  }

  btnAddKeyword.addEventListener('click', addKeyword);
  keywordInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); addKeyword(); }
  });

  // ═══════════════════════════════════════════════
  //  북마크 탭
  // ═══════════════════════════════════════════════

  var bookmarkList = document.getElementById('bookmark-list');
  var bookmarkSearch = document.getElementById('bookmark-search');
  var allBookmarks = {};

  function loadBookmarks() {
    chrome.storage.local.get({ cv_bookmarks: {} }, function (result) {
      if (chrome.runtime.lastError) return;
      allBookmarks = result.cv_bookmarks || {};
      renderBookmarks(allBookmarks);
    });
  }

  function renderBookmarks(bms) {
    while (bookmarkList.firstChild) bookmarkList.removeChild(bookmarkList.firstChild);

    var entries = Object.keys(bms).map(function (url) {
      return { url: url, data: bms[url] };
    }).sort(function (a, b) { return (b.data.savedAt || 0) - (a.data.savedAt || 0); });

    var filter = (bookmarkSearch.value || '').toLowerCase();
    if (filter) {
      entries = entries.filter(function (e) {
        return (e.data.title || '').toLowerCase().indexOf(filter) !== -1
          || (e.data.author || '').toLowerCase().indexOf(filter) !== -1;
      });
    }

    if (entries.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'empty-state';
      empty.textContent = filter ? '검색 결과가 없습니다' : '저장된 북마크가 없습니다';
      bookmarkList.appendChild(empty);
      return;
    }

    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var item = document.createElement('div');
      item.className = 'bookmark-item';

      var link = document.createElement('a');
      link.href = 'https://velog.io' + entry.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'bookmark-link';

      var titleEl = document.createElement('div');
      titleEl.className = 'bookmark-title';
      titleEl.textContent = entry.data.title || entry.url;
      link.appendChild(titleEl);

      var metaEl = document.createElement('div');
      metaEl.className = 'bookmark-meta';
      metaEl.textContent = '@' + (entry.data.author || '?');
      if (entry.data.savedAt) {
        metaEl.textContent += ' · ' + new Date(entry.data.savedAt).toLocaleDateString('ko-KR');
      }
      link.appendChild(metaEl);

      item.appendChild(link);

      var delBtn = document.createElement('button');
      delBtn.className = 'bookmark-delete';
      delBtn.type = 'button';
      delBtn.textContent = '\u00D7';
      delBtn.dataset.url = entry.url;
      delBtn.addEventListener('click', (function (url) {
        return function (e) {
          e.stopPropagation();
          delete allBookmarks[url];
          chrome.storage.local.set({ cv_bookmarks: allBookmarks });
          sendToActiveTab({ type: 'REMOVE_BOOKMARK', url: url });
          renderBookmarks(allBookmarks);
        };
      })(entry.url));

      item.appendChild(delBtn);
      bookmarkList.appendChild(item);
    }
  }

  if (bookmarkSearch) {
    bookmarkSearch.addEventListener('input', function () {
      renderBookmarks(allBookmarks);
    });
  }


});
