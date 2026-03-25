/**
 * Clean Velog — Bookmark System (Content Script)
 *
 * 포스트에 북마크 버튼 주입, chrome.storage.local에 저장.
 * Popup에서 목록 관리/태그 분류.
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'cv_bookmarks';
  var MAX_BOOKMARKS = 500;
  var bookmarks = {}; // { url: { title, author, savedAt, tags, thumbnail } }

  // ═══════════════════════════════════════════════
  //  스토리지
  // ═══════════════════════════════════════════════

  function loadBookmarks() {
    return new Promise(function (resolve) {
      try {
        chrome.storage.local.get({ cv_bookmarks: {} }, function (result) {
          if (chrome.runtime.lastError) { resolve({}); return; }
          resolve(result.cv_bookmarks || {});
        });
      } catch (_) { resolve({}); }
    });
  }

  function saveBookmarks() {
    return new Promise(function (resolve) {
      try {
        var data = {};
        data[STORAGE_KEY] = bookmarks;
        chrome.storage.local.set(data, function () {
          void chrome.runtime.lastError;
          resolve();
        });
      } catch (_) { resolve(); }
    });
  }

  // ═══════════════════════════════════════════════
  //  포스트 페이지 감지
  // ═══════════════════════════════════════════════

  function isPostPage() {
    var path = location.pathname;
    var segments = path.replace(/^\//, '').replace(/\/+$/, '').split('/');
    return segments.length >= 2 && segments[0].charAt(0) === '@';
  }

  function getPostInfo() {
    var title = '';
    var h1 = document.querySelector('h1');
    if (h1) title = h1.textContent.trim();
    if (!title) title = document.title || '';

    // display_name 우선, 없으면 username(ID) fallback
    var author = '';
    // Velog 포스트 페이지의 유저 프로필 영역에서 이름 추출
    var userLink = document.querySelector('a[href^="/@"] [class*="username"], a[href^="/@"] [class*="UserName"], a[href^="/@"] [class*="user-name"]');
    if (userLink) author = userLink.textContent.trim();
    if (!author) {
      // fallback: 프로필 영역의 링크 텍스트
      var profileLinks = document.querySelectorAll('a[href^="/@"]');
      for (var i = 0; i < profileLinks.length; i++) {
        var href = profileLinks[i].getAttribute('href') || '';
        if (/^\/@[^/]+$/.test(href)) {
          var txt = profileLinks[i].textContent.trim();
          if (txt && txt.length < 50 && txt.indexOf('\n') === -1) {
            author = txt;
            break;
          }
        }
      }
    }
    if (!author) {
      var pathMatch = location.pathname.match(/^\/@([^/]+)/);
      if (pathMatch) author = decodeURIComponent(pathMatch[1]);
    }

    var thumbnail = '';
    var ogImg = document.querySelector('meta[property="og:image"]');
    if (ogImg) thumbnail = ogImg.getAttribute('content') || '';

    return {
      url: location.pathname,
      title: title,
      author: author,
      thumbnail: thumbnail,
    };
  }

  // ═══════════════════════════════════════════════
  //  북마크 버튼 — 포스트 페이지
  // ═══════════════════════════════════════════════

  function createBookmarkButton() {
    if (document.getElementById('cv-bookmark-btn')) return;
    if (!isPostPage()) return;

    var btn = document.createElement('button');
    btn.id = 'cv-bookmark-btn';
    btn.type = 'button';
    btn.setAttribute('aria-label', '북마크');
    btn.title = '북마크';

    updateBookmarkButton(btn);

    btn.addEventListener('click', function () {
      toggleBookmark();
    });

    btn.className = 'cv-bookmark-btn cv-bookmark-floating';
    document.body.appendChild(btn);
  }

  function updateBookmarkButton(btn) {
    if (!btn) btn = document.getElementById('cv-bookmark-btn');
    if (!btn) return;

    var url = location.pathname;
    var isBookmarked = bookmarks.hasOwnProperty(url);
    btn.classList.toggle('cv-bookmarked', isBookmarked);
    btn.innerHTML = isBookmarked
      ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="#20c997" stroke="#20c997" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>'
      : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';
  }

  function toggleBookmark() {
    var url = location.pathname;

    if (bookmarks.hasOwnProperty(url)) {
      delete bookmarks[url];
    } else {
      if (Object.keys(bookmarks).length >= MAX_BOOKMARKS) {
        showToast('북마크 한도 초과 (' + MAX_BOOKMARKS + '개)');
        return;
      }
      var info = getPostInfo();
      bookmarks[url] = {
        title: info.title,
        author: info.author,
        thumbnail: info.thumbnail,
        savedAt: Date.now(),
        tags: [],
      };
    }

    saveBookmarks();
    updateBookmarkButton(null);

    // 키보드 단축키 연동
    document.dispatchEvent(new CustomEvent('cv-bookmark-changed', {
      detail: { url: url, bookmarked: bookmarks.hasOwnProperty(url) }
    }));

    showToast(bookmarks.hasOwnProperty(url) ? '북마크에 추가됨' : '북마크에서 제거됨');
  }

  // ═══════════════════════════════════════════════
  //  피드 카드 북마크 아이콘
  // ═══════════════════════════════════════════════

  function injectFeedBookmarks() {
    if (isPostPage()) return;

    var SELECTORS = [
      '[class*="FlatPostCard"]',
      '[class*="PostCard"]',
      '[class*="flat-post-card"]',
      '[class*="post-card"]',
      '[class*="PostItem"]',
      '[class*="post-item"]',
      '[data-testid*="post"]',
    ];

    var rawCards = [];
    for (var s = 0; s < SELECTORS.length; s++) {
      try {
        var found = document.querySelectorAll(SELECTORS[s]);
        if (found.length > 0) { rawCards = Array.prototype.slice.call(found); break; }
      } catch (_) {}
    }

    var validCards = [];
    for (var j = 0; j < rawCards.length; j++) {
      var node = rawCards[j];
      var postUrls = new Set();
      var links = node.querySelectorAll('a[href^="/@"]');
      for (var k = 0; k < links.length; k++) {
        var href = links[k].getAttribute('href');
        var clean = href.split(/[?#]/)[0].replace(/^https?:\/\/velog\.io/, '').replace(/^\//, '').replace(/\/+$/, '');
        if (clean.split('/').length >= 2) {
          postUrls.add(clean);
        }
      }
      if (postUrls.size <= 1) {
        validCards.push(node);
      }
    }

    var cards = [];
    for (var r = 0; r < validCards.length; r++) {
      var node2 = validCards[r], isChild = false, p = node2.parentElement;
      while (p && p !== document.body) {
        if (validCards.indexOf(p) !== -1) { isChild = true; break; }
        p = p.parentElement;
      }
      if (!isChild) cards.push(node2);
    }

    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (card.querySelector('.cv-card-bookmark')) continue;

      // 카드에서 포스트 URL 추출
      var postLink = null;
      var links = card.querySelectorAll('a[href^="/@"]');
      for (var j = 0; j < links.length; j++) {
        var href = (links[j].getAttribute('href') || '').split(/[?#]/)[0];
        var clean = href.replace(/^\//, '').replace(/\/+$/, '');
        if (clean.split('/').length >= 2) {
          postLink = '/' + clean;
          break;
        }
      }

      if (!postLink) continue;

      var btn = document.createElement('button');
      btn.className = 'cv-card-bookmark';
      btn.type = 'button';
      btn.dataset.url = postLink;
      btn.setAttribute('aria-label', '북마크');

      var isBookmarked = bookmarks.hasOwnProperty(postLink);
      btn.classList.toggle('cv-bookmarked', isBookmarked);
      btn.innerHTML = isBookmarked
        ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="#20c997" stroke="#20c997" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>'
        : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';

      btn.addEventListener('click', (function (url, button, parentCard) {
        return function (e) {
          e.preventDefault();
          e.stopPropagation();

          if (bookmarks.hasOwnProperty(url)) {
            delete bookmarks[url];
          } else {
            if (Object.keys(bookmarks).length >= MAX_BOOKMARKS) return;
            // 카드에서 정보 추출 — parentCard를 직접 참조
            var title = '';
            var h = parentCard.querySelector('h2, h3, h4');
            if (h) title = h.textContent.trim();
            // display_name 추출: 카드 내 유저 링크 텍스트
            var author = '';
            var userLinks = parentCard.querySelectorAll('a[href^="/@"]');
            for (var ul = 0; ul < userLinks.length; ul++) {
              var uHref = userLinks[ul].getAttribute('href') || '';
              if (/^\/@[^/]+$/.test(uHref)) {
                var uTxt = userLinks[ul].textContent.trim();
                if (uTxt && uTxt.length < 50) { author = uTxt; break; }
              }
            }
            if (!author) {
              var authorMatch = url.match(/^\/@([^/]+)/);
              if (authorMatch) author = decodeURIComponent(authorMatch[1]);
            }
            bookmarks[url] = {
              title: title || url,
              author: author,
              thumbnail: '',
              savedAt: Date.now(),
              tags: [],
            };
          }

          var isNowBookmarked = bookmarks.hasOwnProperty(url);
          button.classList.toggle('cv-bookmarked', isNowBookmarked);
          button.innerHTML = isNowBookmarked
            ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="#20c997" stroke="#20c997" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>'
            : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>';

          saveBookmarks();
          showToast(isNowBookmarked ? '북마크에 추가됨' : '북마크에서 제거됨');
        };
      })(postLink, btn, card));

      // 카드에 상대 위치 설정 후 버튼 삽입
      if (getComputedStyle(card).position === 'static') {
        card.style.position = 'relative';
      }
      card.appendChild(btn);
    }
  }

  // ═══════════════════════════════════════════════
  //  토스트
  // ═══════════════════════════════════════════════

  function showToast(msg) {
    var toast = document.getElementById('cv-bookmark-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'cv-bookmark-toast';
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add('cv-toast-show');
    setTimeout(function () { toast.classList.remove('cv-toast-show'); }, 2000);
  }

  // ═══════════════════════════════════════════════
  //  메시지 핸들러 (Popup 연동)
  // ═══════════════════════════════════════════════

  chrome.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
    if (!msg) return;

    if (msg.type === 'GET_BOOKMARKS') {
      sendResponse({ bookmarks: bookmarks });
      return true;
    }

    if (msg.type === 'REMOVE_BOOKMARK' && msg.url) {
      delete bookmarks[msg.url];
      saveBookmarks();
      updateBookmarkButton(null);
      return;
    }

    if (msg.type === 'TAG_BOOKMARK' && msg.url && Array.isArray(msg.tags)) {
      if (bookmarks[msg.url]) {
        bookmarks[msg.url].tags = msg.tags;
        saveBookmarks();
      }
      return;
    }
  });

  // 키보드 단축키 이벤트 연동
  document.addEventListener('cv-bookmark-toggle', function (e) {
    if (isPostPage()) {
      toggleBookmark();
    } else if (e.detail && e.detail.url) {
      // 피드에서 포커스된 카드의 URL
      var url = e.detail.url;
      if (bookmarks.hasOwnProperty(url)) {
        delete bookmarks[url];
      } else {
        bookmarks[url] = {
          title: e.detail.title || url,
          author: e.detail.author || '',
          thumbnail: '',
          savedAt: Date.now(),
          tags: [],
        };
      }
      saveBookmarks();
      injectFeedBookmarks();
      showToast(bookmarks.hasOwnProperty(url) ? '북마크에 추가됨' : '북마크에서 제거됨');
    }
  });

  // ═══════════════════════════════════════════════
  //  초기화
  // ═══════════════════════════════════════════════

  function init() {
    loadBookmarks().then(function (data) {
      bookmarks = data || {};

      if (isPostPage()) {
        // 포스트 페이지: h1이 로드될 때까지 대기
        var wait = 0;
        var interval = setInterval(function () {
          wait++;
          if (wait > 20) { clearInterval(interval); return; }
          if (document.querySelector('h1')) {
            clearInterval(interval);
            createBookmarkButton();
          }
        }, 250);
      }

      injectFeedBookmarks();
    });
  }

  // SPA 대응
  var lastUrl = location.href;
  var obs = new MutationObserver(function () {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(function () {
        var oldBtn = document.getElementById('cv-bookmark-btn');
        if (oldBtn) oldBtn.remove();
        if (isPostPage()) createBookmarkButton();
        injectFeedBookmarks();
      }, 500);
    } else {
      // 무한 스크롤 시 새 카드에 북마크 버튼 추가
      injectFeedBookmarks();
    }
  });

  if (document.body) {
    obs.observe(document.body, { childList: true, subtree: true });
  }

  init();
})();
