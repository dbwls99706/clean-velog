/**
 * Clean Velog — Spam Filter (Content Script)
 *
 * 스팸 게시글을 감지하여 숨긴다.
 * 키워드 + 정규식 패턴 + 반복도 3단계 필터.
 */
(function () {
  'use strict';

  // ═══════════════════════════════════════════════
  //  상수
  // ═══════════════════════════════════════════════

  const BUILTIN_KEYWORDS = Object.freeze([
    // 출장 관련
    '출장안마', '출장만남', '출장샵', '출장마사지', '출장오피',
    '출장홈타이', '출장업소', '출장대행',
    '애인대행', '여대생출장', '일본여대생출장',
    // 도박
    '카지노', '바카라', '슬롯머신', '토토사이트', '먹튀검증',
    '배팅사이트', '온라인카지노', '라이브카지노',
    // 대출
    '무직자대출', '당일대출', '무서류대출',
    // 의약품
    '비아그라', '시알리스', '정품구매',
    // 유흥업소
    '가라오케', '하이퍼블릭', '룸싸롱', '호빠', '호스트바',
    '풀싸롱', '셔츠룸', '노래방도우미', '텐카페', '텐프로',
    '주대', '최저가주대',
    // 소액결제 현금화 / 불법 대행
    '소액결제현금화', '결제현금화', '소액결제대행',
    '정보이용료현금화', '콘텐츠이용료현금화',
    '문화상품권현금화', '문상현금화',
    // 코인 / 리딩방
    '리딩방', '무료리딩', '코인리딩', '코인커뮤니티추천', '종목추천방',
  ]);

  const SPAM_PATTERNS = Object.freeze([
    /(?:[가-힣]+ㅣ){3,}/,
    /[가-힣]{2,4}출장(?:안마|만남|샵|마사지|오피|홈타이)/,
    /[ㄱ-ㅎ]{2,}\d{3,}[ㄱ-ㅎ]*/,
    // 전화번호 (순수 숫자)
    /(?<!\d)\d{3}[-.]?\d{4}[-.]?\d{4}(?!\d)/,
    // 전화번호 (O/0 치환: O1O, 0l0 등)
    /[O0o]\s*[1l]\s*[O0o][-.\s]*\d{4}[-.\s]*\d{4}/i,
    /(?:텔레그램|카톡|카카오톡|상담톡|라인|LINE)\s*(?:아이디|ID)?\s*[:\-]?\s*\w{4,}/i,
    // 유흥업소 홍보 패턴: 지역명 + 업소 키워드
    /(?:강남|역삼|선릉|논현|압구정|청담|이태원|홍대|신림|건대)\s*(?:가라오케|하이퍼블릭|룸싸롱|풀싸롱|셔츠룸|호빠|텐카페|텐프로|노래방|유흥|달토|엘리트|사라있네)/,
    // 유흥 홍보 URL 패턴
    /(?:gangnam|강남|karaoke|room|jumo)\w*\.(?:cloud|site|xyz|top|click|link)/i
  ]);

  const FILTER_DEBOUNCE_MS = 50;
  const SAVE_DEBOUNCE_MS = 2000;
  const NAV_SETTLE_MS = 400;
  const KNOWN_SELECTORS = Object.freeze([
    '[class*="FlatPostCard"]',
    '[class*="PostCard"]',
    '[class*="flat-post-card"]',
    '[class*="post-card"]',
    '[class*="PostItem"]',
    '[class*="post-item"]',
    '[data-testid*="post"]',
  ]);

  // ═══════════════════════════════════════════════
  //  상태
  // ═══════════════════════════════════════════════

  const SPAM_AUTHOR_THRESHOLD = 2;

  const state = {
    enabled: true,
    blockedCount: 0,
    sessionBlocked: 0,
    customKeywords: /** @type {string[]} */ ([]),
  };

  let mergedKeywords = [...BUILTIN_KEYWORDS];
  let isFiltering = false;
  let lastUrl = location.href;
  let observer = null;
  let noticeTimer = null;

  // 계정 기반 차단: 스팸 2개 이상 감지된 작성자
  var spamAuthors = new Set();
  var authorSpamCount = {};

  function rebuildMergedKeywords() {
    mergedKeywords = [...BUILTIN_KEYWORDS, ...state.customKeywords];
  }

  /**
   * 포스트 카드에서 작성자 username을 추출한다.
   * a[href^="/@username/..."] 형식의 링크에서 username 부분을 반환.
   */
  function extractAuthor(card) {
    var links = card.querySelectorAll('a[href^="/@"]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href');
      if (!href) continue;
      var match = href.match(/^\/@([^/?#/]+)/);
      if (match) return match[1];
    }
    return null;
  }

  // ═══════════════════════════════════════════════
  //  유틸리티
  // ═══════════════════════════════════════════════

  function storageGet(defaults) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.storage.sync.get(defaults, function (result) {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(result);
          }
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  function storageSet(data) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.storage.sync.set(data, function () {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve();
          }
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  /**
   * debounce with optional maxWait (throttle hybrid).
   * maxWait이 설정되면 연속 호출 시에도 최대 maxWait ms 이내에 반드시 한 번 실행.
   */
  function debounce(fn, ms, maxWait) {
    var timer = null;
    var maxTimer = null;
    var lastArgs = null;
    var lastSelf = null;

    function invoke() {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (maxTimer !== null) { clearTimeout(maxTimer); maxTimer = null; }
      var args = lastArgs;
      var self = lastSelf;
      lastArgs = null;
      lastSelf = null;
      fn.apply(self, args);
    }

    function debounced() {
      lastArgs = arguments;
      lastSelf = this;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        if (maxTimer !== null) { clearTimeout(maxTimer); maxTimer = null; }
        var args = lastArgs;
        var self = lastSelf;
        lastArgs = null;
        lastSelf = null;
        fn.apply(self, args);
      }, ms);

      // maxWait: 첫 호출부터 최대 대기 시간 보장
      if (maxWait && maxTimer === null) {
        maxTimer = setTimeout(invoke, maxWait);
      }
    }
    debounced.cancel = function () {
      if (timer !== null) { clearTimeout(timer); timer = null; }
      if (maxTimer !== null) { clearTimeout(maxTimer); maxTimer = null; }
      lastArgs = null;
      lastSelf = null;
    };
    return debounced;
  }

  function safeSendMessage(msg) {
    try {
      chrome.runtime.sendMessage(msg, function () {
        void chrome.runtime.lastError;
      });
    } catch (_) { /* context invalidated */ }
  }

  // ═══════════════════════════════════════════════
  //  설정 로드 / 저장
  // ═══════════════════════════════════════════════

  function loadSettings() {
    return storageGet({
      enabled: true,
      blockedCount: 0,
      customKeywords: [],
    }).then(function (result) {
      state.enabled = result.enabled !== false;
      state.blockedCount = typeof result.blockedCount === 'number' ? result.blockedCount : 0;
      state.customKeywords = Array.isArray(result.customKeywords) ? result.customKeywords : [];
      rebuildMergedKeywords();
    });
  }

  // 다중 탭 동시성: 현재 저장된 값을 읽고 세션 증가분만 더하는 방식
  var lastSavedSessionBlocked = 0;
  var debouncedSaveCount = debounce(function () {
    var increment = state.sessionBlocked - lastSavedSessionBlocked;
    if (increment <= 0) return;
    storageGet({ blockedCount: 0 }).then(function (result) {
      var current = typeof result.blockedCount === 'number' ? result.blockedCount : 0;
      var updated = current + increment;
      lastSavedSessionBlocked = state.sessionBlocked;
      state.blockedCount = updated;
      return storageSet({ blockedCount: updated });
    }).catch(function () {});
  }, 500, 1000);

  // ═══════════════════════════════════════════════
  //  스팸 감지
  // ═══════════════════════════════════════════════

  function isSpam(text) {
    if (!text || typeof text !== 'string') return false;

    // 제로 폭 공백/비가시 문자 제거 (스패머의 키워드 분할 회피 대응)
    var cleaned = text.replace(/[\u200B\u200C\u200D\uFEFF\u00AD]/g, '');
    var normalized = cleaned.toLowerCase().replace(/\s+/g, '');

    for (var i = 0; i < mergedKeywords.length; i++) {
      if (normalized.indexOf(mergedKeywords[i]) !== -1) {
        return true;
      }
    }

    for (var j = 0; j < SPAM_PATTERNS.length; j++) {
      if (SPAM_PATTERNS[j].test(cleaned)) {
        return true;
      }
    }

    // 3. 반복도 분석 — ㅣ 구분자가 있는 텍스트에서 고유 단어 비율 < 30%
    if (cleaned.indexOf('\u3163') !== -1) {
      var words = cleaned.split(/[ㅣ|,\s]+/).filter(function (w) { return w.length > 1; });
      if (words.length >= 5) {
        var unique = new Set(words);
        if (unique.size / words.length < 0.3) {
          return true;
        }
      }
    }

    // 4. 긴 문장(15자 이상)이 3회 이상 반복되는 도배 검사 (공백 및 특수기호 마크다운 제외 후 최소 10글자 이상일 때만)
    var repeatMatch = cleaned.match(/(.{15,})\s*\1\s*\1/);
    if (repeatMatch && repeatMatch[1].replace(/[\s\-=~_*+#]/g, '').length >= 10) {
        return true;
    }

    return false;
  }

  // ═══════════════════════════════════════════════
  //  포스트 카드 탐색
  // ═══════════════════════════════════════════════

  function getPostCards() {
    var rawFound = [];
    for (var i = 0; i < KNOWN_SELECTORS.length; i++) {
      try {
        var found = document.querySelectorAll(KNOWN_SELECTORS[i]);
        if (found.length > 0) { rawFound = Array.prototype.slice.call(found); break; }
      } catch (_) { /* invalid selector */ }
    }

    var validCards = [];
    for (var j = 0; j < rawFound.length; j++) {
      var node = rawFound[j];
      var postUrls = new Set();
      var links = node.querySelectorAll('a[href^="/@"]');
      for (var k = 0; k < links.length; k++) {
        var href = links[k].getAttribute('href');
        var clean = href.split(/[?#]/)[0].replace(/^https?:\/\/velog\.io/, '').replace(/^\//, '').replace(/\/+$/, '');
        var segments = clean.split('/');
        if (segments.length >= 2) {
          postUrls.add(clean);
        }
      }
      if (postUrls.size <= 1) {
        validCards.push(node);
      }
    }

    if (validCards.length > 0) {
      var results = [];
      for (var r = 0; r < validCards.length; r++) {
        var node2 = validCards[r], isChild = false, p = node2.parentElement;
        while (p && p !== document.body) {
          if (validCards.indexOf(p) !== -1) { isChild = true; break; }
          p = p.parentElement;
        }
        if (!isChild) results.push(node2);
      }
      return results;
    }
    return findPostCardsByStructure();
  }

  function findPostCardsByStructure() {
    var results = [];
    var added = new WeakSet();
    var postLinks = document.querySelectorAll('a[href^="/@"]');

    for (var i = 0; i < postLinks.length; i++) {
      var href = postLinks[i].getAttribute('href');
      if (!href) continue;

      var clean = href.split(/[?#]/)[0].replace(/^\//, '').replace(/\/+$/, '');
      var segments = clean.split('/');
      if (segments.length < 2) continue;

      var candidate = postLinks[i];
      for (var depth = 0; depth < 8; depth++) {
        var parent = candidate.parentElement;
        if (!parent || parent === document.body) break;
        candidate = parent;
        if (added.has(candidate)) break;

        var text = candidate.textContent || '';
        if (!/\bby\s+\S+/.test(text)) continue;
        if (!/(?:\d+분\s*전|방금\s*전|약?\s*\d+시간\s*전|일\s*전)/.test(text)) continue;

        var grandParent = candidate.parentElement;
        if (grandParent) {
          var hasSiblingPost = false;
          for (var s = 0; s < grandParent.children.length; s++) {
            if (grandParent.children[s] !== candidate
                && /\bby\s+\S+/.test(grandParent.children[s].textContent || '')) {
              hasSiblingPost = true;
              break;
            }
          }
          if (hasSiblingPost) {
            added.add(candidate);
            results.push(candidate);
            break;
          }
        }

        if (candidate.offsetHeight > 50 && candidate.offsetHeight < 800) {
          added.add(candidate);
          results.push(candidate);
          break;
        }
      }
    }

    return results;
  }

  // ═══════════════════════════════════════════════
  //  필터 실행
  // ═══════════════════════════════════════════════

  function revealPage() {
    if (document.body && !document.body.classList.contains('cv-ready')) {
      document.body.classList.add('cv-ready');
    }
  }

  function blockCard(card, reason) {
    card.classList.add('cv-hidden');
    card.dataset.cvBlocked = '1';
    if (reason) card.dataset.cvBlockReason = reason;
  }

  function filterPosts() {
    if (!state.enabled || isFiltering) {
      revealPage();
      return;
    }
    isFiltering = true;
    try {
      var cards = getPostCards();
      var newlyBlocked = 0;
      var newSpamAuthors = false;

      // 1차: 스팸 감지 + 이미 차단된 작성자 처리
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        if (card.dataset.cvChecked === '1') continue;
        card.dataset.cvChecked = '1';

        if (!card.isConnected) continue;

        var author = extractAuthor(card);

        // 이미 스팸 작성자로 판정된 계정이면 즉시 차단
        if (author && spamAuthors.has(author)) {
          blockCard(card, 'author');
          newlyBlocked++;
          state.blockedCount++;
          state.sessionBlocked++;
          continue;
        }

        if (isSpam(card.textContent || '')) {
          blockCard(card, 'content');
          newlyBlocked++;
          state.blockedCount++;
          state.sessionBlocked++;

          if (author) {
            authorSpamCount[author] = (authorSpamCount[author] || 0) + 1;
            if (authorSpamCount[author] >= SPAM_AUTHOR_THRESHOLD && !spamAuthors.has(author)) {
              spamAuthors.add(author);
              newSpamAuthors = true;
            }
          }
        }
      }

      // 2차: 새로 발견된 스팸 작성자가 있으면 해당 작성자의 나머지 글도 차단
      if (newSpamAuthors) {
        for (var j = 0; j < cards.length; j++) {
          var card2 = cards[j];
          if (card2.dataset.cvBlocked === '1') continue;
          var author2 = extractAuthor(card2);
          if (author2 && spamAuthors.has(author2)) {
            blockCard(card2, 'author');
            newlyBlocked++;
            state.blockedCount++;
            state.sessionBlocked++;
          }
        }
      }

      if (newlyBlocked > 0) {
        debouncedSaveCount();
        updateBadge();
        showFilterNotice(newlyBlocked);
      }
    } finally {
      isFiltering = false;
      revealPage();
    }
  }

  // maxWait 1000ms: 연속 스크롤 중에도 최소 1초마다 필터 실행 (Flash of Spam 방지)
  var FILTER_MAX_WAIT_MS = 1000;
  var debouncedFilter = debounce(filterPosts, FILTER_DEBOUNCE_MS, FILTER_MAX_WAIT_MS);

  // ═══════════════════════════════════════════════
  //  UI 피드백
  // ═══════════════════════════════════════════════

  function updateBadge() {
    safeSendMessage({ type: 'UPDATE_BADGE', count: state.sessionBlocked });
  }

  function showFilterNotice(count) {
    if (typeof count !== 'number' || count <= 0) return;

    var notice = document.getElementById('cv-notice');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'cv-notice';
      notice.setAttribute('role', 'status');
      notice.setAttribute('aria-live', 'polite');
      document.body.appendChild(notice);
    }

    notice.textContent = '\uD83E\uDDF9 Clean Velog: \uC2A4\uD338 ' + count + '\uAC1C \uCC28\uB2E8';
    notice.classList.add('cv-notice-show');

    if (noticeTimer !== null) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () {
      notice.classList.remove('cv-notice-show');
      noticeTimer = null;
    }, 3000);
  }

  // ═══════════════════════════════════════════════
  //  DOM 감시 — 단일 MutationObserver
  // ═══════════════════════════════════════════════

  function onMutation() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      // SPA 네비게이션: 즉시 동기화 필터링 수행으로 BFCache Flash 원천 차단
      if (document.body) document.body.classList.remove('cv-ready');
      clearAllMarks();
      filterPosts(); 
      debouncedFilter();
      return;
    }
    debouncedFilter();
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(onMutation);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  // ═══════════════════════════════════════════════
  //  상태 초기화
  // ═══════════════════════════════════════════════

  function clearAllMarks() {
    // SPA 이동 시 이미 차단 처리된 카드 수를 세서 sessionBlocked에서 차감
    // → 재검사 시 중복 합산(뻥튀기) 방지
    var previouslyBlocked = document.querySelectorAll('[data-cv-blocked]');
    state.sessionBlocked = Math.max(0, state.sessionBlocked - previouslyBlocked.length);

    var marked = document.querySelectorAll('[data-cv-checked]');
    for (var i = 0; i < marked.length; i++) {
      delete marked[i].dataset.cvChecked;
      delete marked[i].dataset.cvBlocked;
      delete marked[i].dataset.cvBlockReason;
      marked[i].classList.remove('cv-hidden', 'cv-dimmed');
    }
    // spamAuthors, authorSpamCount는 세션 내 유지 (SPA 이동에도 스팸 작성자 기억)
  }

  function resetAndRefilter() {
    clearAllMarks();
    // 설정 변경 시 스팸 작성자 목록도 초기화 (키워드 변경에 대응)
    spamAuthors = new Set();
    authorSpamCount = {};
    state.sessionBlocked = 0;
    updateBadge();
    filterPosts();
  }

  function showBlocked() {
    var items = document.querySelectorAll('.cv-hidden');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.remove('cv-hidden');
      items[i].classList.add('cv-dimmed');
    }
  }

  function hideBlocked() {
    var items = document.querySelectorAll('.cv-dimmed');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.remove('cv-dimmed');
      items[i].classList.add('cv-hidden');
    }
  }

  // ═══════════════════════════════════════════════
  //  메시지 핸들러
  // ═══════════════════════════════════════════════

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || typeof message.type !== 'string') return;

    switch (message.type) {
      case 'TOGGLE_FILTER':
        state.enabled = Boolean(message.enabled);
        if (state.enabled) {
          filterPosts();
        } else {
          var blocked = document.querySelectorAll('.cv-hidden, .cv-dimmed');
          for (var i = 0; i < blocked.length; i++) {
            blocked[i].classList.remove('cv-hidden', 'cv-dimmed');
            delete blocked[i].dataset.cvBlocked;
          }
        }
        break;

      case 'GET_STATS':
        sendResponse({
          sessionBlocked: state.sessionBlocked,
          totalBlocked: state.blockedCount,
        });
        return true;

      case 'SHOW_BLOCKED':
        showBlocked();
        break;

      case 'HIDE_BLOCKED':
        hideBlocked();
        break;

      case 'UPDATE_KEYWORDS':
        if (Array.isArray(message.keywords)) {
          state.customKeywords = message.keywords;
          rebuildMergedKeywords();
          resetAndRefilter();
        }
        break;

    }
  });

  chrome.storage.onChanged.addListener(function (changes, area) {
    if (area !== 'sync') return;

    var needsRefilter = false;

    if (changes.enabled !== undefined) {
      state.enabled = changes.enabled.newValue !== false;
      if (state.enabled) {
        needsRefilter = true;
      } else {
        // 필터 OFF: 차단된 카드를 즉시 복원 (비활성 탭에서도 DOM 반영)
        var blocked = document.querySelectorAll('.cv-hidden, .cv-dimmed');
        for (var i = 0; i < blocked.length; i++) {
          blocked[i].classList.remove('cv-hidden', 'cv-dimmed');
          delete blocked[i].dataset.cvBlocked;
        }
      }
    }

    if (changes.customKeywords !== undefined) {
      state.customKeywords = Array.isArray(changes.customKeywords.newValue)
        ? changes.customKeywords.newValue : [];
      rebuildMergedKeywords();
      needsRefilter = true;
    }

    if (needsRefilter) resetAndRefilter();
  });

  // ═══════════════════════════════════════════════
  //  초기화 — run_at: document_idle이므로 DOM 준비 완료
  // ═══════════════════════════════════════════════

  window.addEventListener('pageshow', function (e) {
    if (e.persisted) {
        clearAllMarks();
        filterPosts();
    }
  });

  loadSettings()
    .catch(function (e) {
      console.warn('[Clean Velog] Settings load failed:', e.message);
    })
    .then(function () {
      filterPosts();
      startObserver();
    });
})();
