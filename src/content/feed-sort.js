/**
 * Clean Velog — Feed Search & Follow Sync (Content Script)
 *
 * - 검색 페이지(/search) 전용 CSS order 정렬 대신
 *   GraphQL 기반 백그라운드 재탐색(Full-Fetch) Sorter로 완벽한 깊은 정렬 구현.
 * - 피드 누락 문제를 보완하기 위한 팔로우 새 글 동기화 배너 통신 (GraphQL Native)
 */
(function () {
  'use strict';

  var KNOWN_SELECTORS = [
    '[class*="FlatPostCard"]',
    '[class*="PostCard"]',
    '[class*="flat-post-card"]',
    '[class*="post-card"]',
    '[class*="PostItem"]',
    '[class*="post-item"]',
    '[data-testid*="post"]',
  ];

  var lastUrl = location.href;
  var syncBannerAdded = false;

  function isFeedPage() {
    var p = location.pathname;
    return p === '/' || p === '/recent' || p === '/trending' || p === '/curated' || /^\/search/.test(p);
  }

  function getPostCards() {
    var rawFound = [];
    for (var i = 0; i < KNOWN_SELECTORS.length; i++) {
      try {
        var found = document.querySelectorAll(KNOWN_SELECTORS[i]);
        if (found.length > 0) { rawFound = Array.prototype.slice.call(found); break; }
      } catch (_) {}
    }

    var validCards = [];
    for (var j = 0; j < rawFound.length; j++) {
      var node = rawFound[j];
      var postUrls = new Set();
      var links = node.querySelectorAll('a[href^="/@"]');
      for (var k = 0; k < links.length; k++) {
        var href = links[k].getAttribute('href');
        var clean = href.split(/[?#]/)[0].replace(/^https?:\/\/velog\.io/, '').replace(/^\//, '').replace(/\/+$/, '');
        if (clean.split('/').length >= 2) postUrls.add(clean);
      }
      if (postUrls.size === 1) validCards.push(node);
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
    try {
      var added = new WeakSet();
      var postLinks = document.querySelectorAll('a[href^="/@"]');
      for (var i = 0; i < postLinks.length; i++) {
        var href = postLinks[i].getAttribute('href');
        if (!href) continue;
        var clean = href.split(/[?#]/)[0].replace(/^\//, '').replace(/\/+$/, '');
        if (clean.split('/').length < 2) continue;
        
        var candidate = postLinks[i];
        for (var depth = 0; depth < 8; depth++) {
          var parent = candidate.parentElement;
          if (!parent || parent === document.body) break;
          candidate = parent;
          if (added.has(candidate)) break;
          
          if (candidate.offsetHeight > 50 && candidate.offsetHeight < 800) {
            var cLinks = candidate.querySelectorAll('a[href^="/@"]');
            var cUrls = new Set();
            for (var c = 0; c < cLinks.length; c++) {
              var cH = cLinks[c].getAttribute('href').split(/[?#]/)[0].replace(/^\//, '').replace(/\/+$/, '');
              if (cH.split('/').length >= 2) cUrls.add(cH);
            }
            if (cUrls.size === 1) {
              added.add(candidate);
              results.push(candidate);
              break;
            }
          }
        }
      }
    } catch (_) {}
    return results;
  }

  // ═══════════════════════════════════════════════
  //  Deep Context Search Sorter (Full Fetch)
  // ═══════════════════════════════════════════════

  var cachedSearchPosts = null;
  var cachedSearchKeyword = null;
  var fetchAbortController = null;

  var GQL_QUERY = 'query SearchPosts($keyword: String!, $offset: Int) { searchPosts(keyword: $keyword, offset: $offset) { count posts { id title short_description thumbnail url_slug released_at created_at comments_count likes user { username profile { display_name thumbnail } } tags } } }';

  function gqlFetch(keyword, offset, signal) {
    return fetch('https://v2.velog.io/graphql', {
      method: 'POST', signal: signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationName: 'SearchPosts', query: GQL_QUERY, variables: { keyword: keyword, offset: offset } })
    }).then(function(r) { return r.json(); }).catch(function() { return null; });
  }

  /**
   * 스마트 Fetch — 정렬 유형에 따라 필요한 만큼만 가져옴.
   *
   * - date-desc (최신순): Velog API가 이미 최신순에 가깝게 반환.
   *   처음 200개만 받아서 정렬하면 충분. 스크롤하면 추가 로드.
   * - date-asc (오래된순): 총 count를 알면 끝에서부터 역순으로 가져옴.
   *   offset = total-20, total-40, ... 으로 빠르게 역순 수집.
   * - popularity (인기순): likes 비교해야 하므로 전부 받아야 하지만,
   *   상위 인기글은 500개면 충분. 나머지는 스크롤 시 백그라운드 로드.
   */
  var FULL_LIMIT = 10000; // 전체 최대
  var BATCH_SIZE = 100;   // 동시 요청 수

  function formatRelativeTime(ms) {
    var diff = Date.now() - ms;
    var minutes = Math.floor(diff / 60000);
    var hours = Math.floor(minutes / 60);
    var days = Math.floor(hours / 24);

    if (days >= 7) {
        var d = new Date(ms);
        return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
    }
    if (days > 0) return days + '일 전';
    if (hours > 0) return hours + '시간 전';
    if (minutes > 0) return minutes + '분 전';
    return '방금 전';
  }

  function renderNativeSearchCard(post) {
    var userUrl = '/' + '@' + post.user.username;
    var postUrl = userUrl + '/' + (post.url_slug || '');
    var displayName = (post.user.profile && post.user.profile.display_name) || post.user.username;
    var thumbnail = post.user.profile && post.user.profile.thumbnail;
    var thumbHtml = thumbnail ? '<img src="' + thumbnail + '" alt="profile_img" />' : '';

    var dateText = formatRelativeTime(new Date(post.released_at || post.created_at).getTime());
    var tagsHtml = '';
    if (post.tags && post.tags.length > 0) {
        post.tags.forEach(function(t) {
            tagsHtml += '<a href="/tags/' + encodeURIComponent(t) + '" class="cv-native-tag">' + t + '</a>';
        });
        tagsHtml = '<div class="cv-native-tags-wrapper">' + tagsHtml + '</div>';
    }

    var desc = post.short_description || '';
    if (desc.length > 150) desc = desc.substring(0, 150) + '...';

    var postThumbUrl = post.thumbnail || '';
    var postThumbHtml = postThumbUrl ? '<a href="' + postUrl + '" class="cv-native-search-thumb" target="_blank"><img src="' + postThumbUrl + '" alt="post_thumbnail" /></a>' : '';

    return '<div class="cv-native-search-card">' +
      '<div class="cv-native-search-user">' +
        '<a href="' + userUrl + '">' + thumbHtml + '<b>' + displayName + '</b></a>' +
      '</div>' +
      postThumbHtml +
      '<div class="cv-native-search-body">' +
        '<div class="cv-native-search-main">' +
          '<a href="' + postUrl + '" class="cv-native-search-content" target="_blank">' +
            '<h2>' + (post.title || '') + '</h2>' +
            '<p>' + desc + '</p>' +
          '</a>' +
          tagsHtml +
          '<div class="cv-native-subinfo">' +
            '<span>' + dateText + '</span>' +
            '<div class="cv-native-stats">' +
              (post.comments_count > 0 ? '<span>댓글 ' + post.comments_count + '</span>' : '') +
              (post.likes > 0 ? '<span>❤ ' + post.likes + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  var activeSortType = 'default';
  var activeSortVersion = 0; // 정렬 변경 시 이전 스트리밍 무효화

  function sortPosts(posts, type) {
    var sorted = posts.slice();
    if (type === 'date-desc') {
      sorted.sort(function(a, b) { return new Date(b.released_at || b.created_at).getTime() - new Date(a.released_at || a.created_at).getTime(); });
    } else if (type === 'date-asc') {
      sorted.sort(function(a, b) { return new Date(a.released_at || a.created_at).getTime() - new Date(b.released_at || b.created_at).getTime(); });
    } else if (type === 'popularity') {
      sorted.sort(function(a, b) { return b.likes - a.likes || new Date(b.released_at || b.created_at).getTime() - new Date(a.released_at || a.created_at).getTime(); });
    }
    return sorted;
  }

  // ── 스트리밍 렌더러 ──
  // 받는 즉시 화면에 보여주고, 완료 후 정렬 적용
  var RENDER_PAGE = 30;

  function setupInfiniteScroll(container, cardArea, sentinel, getPostsFn) {
    var rendered = 0;

    function appendChunk() {
      var posts = getPostsFn();
      if (rendered >= posts.length) return;
      var frag = document.createDocumentFragment();
      var end = Math.min(rendered + RENDER_PAGE, posts.length);
      for (var i = rendered; i < end; i++) {
        var wrapper = document.createElement('div');
        wrapper.innerHTML = renderNativeSearchCard(posts[i]);
        frag.appendChild(wrapper.firstChild);
      }
      cardArea.appendChild(frag);
      rendered = end;
    }

    appendChunk();

    var io = new IntersectionObserver(function(entries) {
      if (entries[0].isIntersecting) appendChunk();
    }, { rootMargin: '600px' });
    io.observe(sentinel);

    container._cvCleanup = function() { io.disconnect(); };
    return { appendMore: appendChunk, resetRendered: function() { rendered = 0; } };
  }

  // listContainer 참조를 보존 (한 번 찾으면 재사용)
  var savedListContainer = null;

  function getOrCreateContainers() {
    var customContainer = document.getElementById('cv-native-search-results');

    if (!savedListContainer) {
      if (customContainer && customContainer.previousElementSibling) {
        savedListContainer = customContainer.previousElementSibling;
      } else {
        var cards = getPostCards();
        savedListContainer = cards.length > 0 ? cards[0].parentElement : null;
      }
    }

    if (!savedListContainer) return null;

    if (!customContainer) {
      customContainer = document.createElement('div');
      customContainer.id = 'cv-native-search-results';
      customContainer.className = 'cv-native-search-results';
      savedListContainer.parentElement.insertBefore(customContainer, savedListContainer.nextSibling);
    }

    return { list: savedListContainer, custom: customContainer };
  }

  function renderSorted(container, posts) {
    container.innerHTML = '';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';

    if (posts.length === 0) {
      container.innerHTML = '<div class="cv-native-empty">\uAC80\uC0C9 \uACB0\uACFC\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.</div>';
      return;
    }

    var cardArea = document.createElement('div');
    cardArea.style.cssText = 'display:flex; flex-direction:column; gap:40px; width:100%;';
    container.appendChild(cardArea);

    var wmEl = document.createElement('div');
    wmEl.style.cssText = 'text-align:center; padding:32px 0; color:#868e96; font-size:14px; font-weight:500;';
    wmEl.textContent = '\u2714 ' + posts.length + '\uAC1C \uC815\uB82C \uC644\uB8CC';
    container.appendChild(wmEl);

    var sentinel = document.createElement('div');
    sentinel.style.height = '1px';
    container.appendChild(sentinel);

    if (container._cvCleanup) { container._cvCleanup(); container._cvCleanup = null; }
    setupInfiniteScroll(container, cardArea, sentinel, function() { return posts; });
  }

  // ═══════════════════════════════════════════════
  //  백그라운드 수집 엔진 (정렬과 완전 분리)
  // ═══════════════════════════════════════════════
  //
  // 검색 페이지 진입 즉시 수집 시작.
  // 키워드가 바뀌면 이전 수집 취소 + 새 수집.
  // 정렬 탭은 수집 결과를 소비만 함.

  var fetchPromise = null;
  var fetchKeyword = null;
  var fetchProgressFill = null;
  var fetchStatusEl = null;

  function startBackgroundFetch(keyword) {
    // 이미 같은 키워드 캐시 있음
    if (cachedSearchPosts && cachedSearchKeyword === keyword) return;
    // 이미 같은 키워드 수집 중
    if (fetchPromise && fetchKeyword === keyword) return;

    // 다른 키워드 수집 중이면 취소
    if (fetchAbortController) { try { fetchAbortController.abort(); } catch(_){} }
    fetchAbortController = new AbortController();
    var signal = fetchAbortController.signal;
    fetchKeyword = keyword;
    cachedSearchPosts = null;
    cachedSearchKeyword = null;

    fetchPromise = (async function() {
      try {
        var json0 = await gqlFetch(keyword, 0, signal);
        if (signal.aborted) return null;
        var data0 = json0 && json0.data && json0.data.searchPosts;
        if (!data0 || !data0.posts || data0.posts.length === 0) return null;

        var allPosts = data0.posts.slice();
        var total = data0.count || allPosts.length;
        var limit = Math.min(total, FULL_LIMIT);
        var fetched = allPosts.length;

        var offsets = [];
        for (var o = 20; o < limit; o += 20) offsets.push(o);

        function updateProgress() {
          var pct = Math.min(99, Math.round(fetched / limit * 100));
          if (fetchProgressFill) fetchProgressFill.style.width = pct + '%';
          if (fetchStatusEl) fetchStatusEl.textContent = '\uC218\uC9D1 \uC911... ' + fetched + ' / ' + limit + ' (' + pct + '%)';
        }
        updateProgress();

        for (var i = 0; i < offsets.length; i += BATCH_SIZE) {
          if (signal.aborted) return null;
          var batch = offsets.slice(i, i + BATCH_SIZE);
          var promises = batch.map(function(off) { return gqlFetch(keyword, off, signal); });
          var jsons = await Promise.all(promises);
          jsons.forEach(function(json) {
            var posts = json && json.data && json.data.searchPosts && json.data.searchPosts.posts;
            if (posts) { allPosts = allPosts.concat(posts); fetched += posts.length; }
          });
          updateProgress();
          await new Promise(function(r) { requestAnimationFrame(r); });
        }

        if (signal.aborted) return null;

        cachedSearchKeyword = keyword;
        cachedSearchPosts = allPosts;
        fetchAbortController = null;
        return allPosts;

      } catch(e) {
        if (e.name !== 'AbortError') console.error('[Clean Velog] fetch error:', e);
        return null;
      } finally {
        if (fetchKeyword === keyword) {
          fetchPromise = null;
          fetchKeyword = null;
        }
      }
    })();
  }

  // 수집 완료 대기 (이미 완료면 즉시 반환)
  async function awaitFetched(keyword) {
    if (cachedSearchPosts && cachedSearchKeyword === keyword) return cachedSearchPosts;
    if (fetchPromise && fetchKeyword === keyword) return await fetchPromise;
    return null;
  }

  /**
   * 정렬 버튼 클릭 핸들러.
   * 수집 완료 → 즉시 정렬.
   * 수집 중 → 로딩 UI 표시, 수집 계속 진행, 완료 후 렌더.
   */
  async function applyFullFetchSort(type) {
    activeSortType = type;
    activeSortVersion++;

    var keywordMatch = location.search.match(/[?&]q=([^&]+)/);
    if (!keywordMatch) return;
    var keyword = decodeURIComponent(keywordMatch[1]);

    var c = getOrCreateContainers();
    if (!c) return;
    var listContainer = c.list;
    var customContainer = c.custom;

    if (customContainer._cvCleanup) { customContainer._cvCleanup(); customContainer._cvCleanup = null; }

    if (type === 'default') {
      listContainer.style.display = '';
      customContainer.style.display = 'none';
      return;
    }

    listContainer.style.display = 'none';

    // 캐시 히트: 즉시 정렬 + 렌더
    if (cachedSearchPosts && cachedSearchKeyword === keyword) {
      renderSorted(customContainer, sortPosts(cachedSearchPosts, type));
      return;
    }

    // 수집 중 — 로딩 UI 표시 + 진행바 연결
    customContainer.innerHTML = '';
    customContainer.style.display = 'flex';
    customContainer.style.flexDirection = 'column';
    customContainer.style.alignItems = 'center';

    var progressBar = document.createElement('div');
    progressBar.className = 'cv-fetch-progress-bar';
    var pFill = document.createElement('div');
    pFill.className = 'cv-fetch-progress-fill';
    progressBar.appendChild(pFill);

    var sEl = document.createElement('span');
    sEl.style.cssText = 'color:#20c997; font-weight:bold; margin-top:8px;';
    sEl.textContent = '\uC218\uC9D1 \uC911...';

    var wrap = document.createElement('div');
    wrap.className = 'cv-native-search-loading';
    wrap.style.cssText = 'display:flex; flex-direction:column; align-items:center; justify-content:center; padding:80px 0;';
    wrap.appendChild(progressBar);
    wrap.appendChild(sEl);
    customContainer.appendChild(wrap);

    // 진행바를 수집 엔진에 연결
    fetchProgressFill = pFill;
    fetchStatusEl = sEl;

    // 수집이 아직 시작 안 됐으면 시작
    startBackgroundFetch(keyword);

    // 수집 완료 대기
    var allPosts = await awaitFetched(keyword);

    if (!allPosts || allPosts.length === 0) {
      customContainer.innerHTML = '<div class="cv-native-empty">\uAC80\uC0C9 \uACB0\uACFC\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4.</div>';
      return;
    }

    // 수집 완료 — 현재 활성 정렬로 렌더
    renderSorted(customContainer, sortPosts(allPosts, activeSortType));
  }

  function createSearchSorter() {
    if (document.getElementById('cv-search-sorter')) return;
    if (!location.pathname.startsWith('/search')) return;

    var cards = getPostCards();
    if (cards.length === 0) return;

    var listContainer = cards[0].parentElement;
    if (!listContainer) return;
    var target = listContainer.parentElement;
    if (!target) return;

    var bar = document.createElement('div');
    bar.id = 'cv-search-sorter';
    bar.className = 'cv-search-sorter';
    bar.innerHTML = '<span class="cv-sort-label">정렬:</span>' +
      '<button data-sort="default" class="active">기본 (정확도/관련성순)</button>' +
      '<button data-sort="date-desc">최신순</button>' +
      '<button data-sort="date-asc">오래된순</button>' +
      '<button data-sort="popularity">인기순</button>';

    target.insertBefore(bar, listContainer);

    var btns = bar.querySelectorAll('button');
    for (var b = 0; b < btns.length; b++) {
       btns[b].addEventListener('click', function() {
           for (var x = 0; x < btns.length; x++) btns[x].classList.remove('active');
           this.classList.add('active');
           applyFullFetchSort(this.dataset.sort);
       });
    }

    // 검색 페이지 진입 즉시 백그라운드 수집 시작
    var kw = location.search.match(/[?&]q=([^&]+)/);
    if (kw) startBackgroundFetch(decodeURIComponent(kw[1]));
  }

  // ═══════════════════════════════════════════════
  //  Follow Sync (GraphQL Native)
  // ═══════════════════════════════════════════════

  async function getNativeFollowings() {
    try {
      var res = await fetch('https://v2.velog.io/graphql', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          operationName: 'CurrentUser',
          query: 'query CurrentUser { currentUser { id username } }'
        })
      });
      var data = await res.json();
      var username = data.data && data.data.currentUser && data.data.currentUser.username;
      if (!username) return [];

      var res2 = await fetch('https://v2.velog.io/graphql', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          operationName: 'Followings',
          query: 'query Followings($username: String!) { user(username: $username) { followings { username } } }',
          variables: { username: username }
        })
      });
      var data2 = await res2.json();
      var followings = data2.data && data2.data.user && data2.data.user.followings;
      if (followings) return followings.map(function(f) { return f.username; });
    } catch(e) {}
    return [];
  }

  async function fetchFollowedPosts() {
    var users = await getNativeFollowings();
    if (!users || users.length === 0) return [];

    var posts = [];
    var now = Date.now();
    var isFollowTab = location.pathname === '/feed';
    var daysAgo = isFollowTab ? 14 : 3;
    var limit = isFollowTab ? 10 : 3;
    var cutoff = now - daysAgo * 24 * 60 * 60 * 1000;

    var promises = users.map(async function(username) {
      try {
        var q = {
          operationName: 'Posts',
          query: 'query Posts($username: String!, $limit: Int) { posts(username: $username, limit: ' + limit + ') { title url_slug released_at created_at comments_count short_description } }',
          variables: { username: username, limit: limit }
        };
        var res = await fetch('https://v2.velog.io/graphql', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(q)
        });
        var json = await res.json();
        var userPosts = json.data && json.data.posts;
        if (userPosts) {
          userPosts.forEach(function(p) {
            var pt = new Date(p.released_at || p.created_at).getTime();
            if (pt > cutoff) {
              posts.push({
                username: username,
                title: p.title || '새 게시글',
                short_description: p.short_description || '',
                comments_count: p.comments_count || 0,
                url: 'https://velog.io/@' + username + '/' + (p.url_slug || ''),
                time: pt
              });
            }
          });
        }
      } catch(e) {}
    });

    await Promise.all(promises);
    posts.sort(function(a, b) { return b.time - a.time; });
    return posts;
  }

  async function injectFollowSyncBanner() {
    if (syncBannerAdded || !isFeedPage()) return;
    syncBannerAdded = true; 

    var isFollowTab = location.pathname === '/feed';
    var recentPosts = await fetchFollowedPosts();
    if (recentPosts.length === 0) return;

    var cards = getPostCards();
    var parent = null;
    if (cards.length > 0) {
      parent = cards[0].parentElement;
    } else {
      var main = document.querySelector('main');
      if (main) {
        var firstDiv = main.querySelector('div');
        parent = firstDiv || main;
      } else {
        parent = document.body;
      }
    }
    if (!parent) return;

    var targetPosts = recentPosts;

    if (!isFollowTab) {
      var existingLinks = new Set();
      document.querySelectorAll('a[href]').forEach(function(a) {
        var href = a.getAttribute('href') || '';
        var clean = href.replace(/^https?:\/\/velog\.io/, '').split(/[?#]/)[0];
        if (clean && clean.indexOf('/@') !== -1) {
          existingLinks.add(clean);
        }
      });

      targetPosts = recentPosts.filter(function(p) {
        var cleanUrl = p.url.replace(/^https?:\/\/velog\.io/, '').split(/[?#]/)[0];
        return !existingLinks.has(cleanUrl);
      });
    }

    if (targetPosts.length === 0) return;

    var banner = document.createElement('div');
    banner.className = 'cv-follow-sync-banner' + (isFollowTab ? ' cv-full-feed' : '');
    
    var header = document.createElement('div');
    header.className = 'cv-follow-sync-header';
    if (isFollowTab) {
      header.innerHTML = '✨ Clean Velog: 내 팔로우 피드 완벽 복원 (' + targetPosts.length + '건)';
    } else {
      header.innerHTML = '✨ Clean Velog: 놓친 팔로우 새 글 (' + targetPosts.length + '건)';
    }
    banner.appendChild(header);

    var list = document.createElement('div');
    list.className = 'cv-follow-sync-list';

    targetPosts.forEach(function(post) {
      var a = document.createElement('a');
      a.className = 'cv-follow-sync-item' + (isFollowTab ? ' cv-follow-sync-card' : '');
      a.href = post.url;
      a.target = '_blank';
      
      var authorSpan = document.createElement('span');
      authorSpan.className = 'cv-follow-sync-author';
      authorSpan.textContent = '@' + post.username;

      var titleSpan = document.createElement('span');
      titleSpan.className = 'cv-follow-sync-title';
      titleSpan.textContent = post.title;

      var metaSpan = document.createElement('span');
      metaSpan.className = 'cv-follow-sync-meta';
      metaSpan.textContent = formatRelativeTime(post.time) + (post.comments_count > 0 ? ' · 댓글 ' + post.comments_count : '');

      if (isFollowTab) {
         var infoCol = document.createElement('div');
         infoCol.className = 'cv-follow-col';
         infoCol.appendChild(authorSpan);
         infoCol.appendChild(titleSpan);

         var desc = document.createElement('p');
         desc.className = 'cv-follow-desc';
         desc.textContent = post.short_description;
         infoCol.appendChild(desc);

         a.appendChild(infoCol);
         a.appendChild(metaSpan);
      } else {
         a.appendChild(authorSpan);
         a.appendChild(titleSpan);
         a.appendChild(metaSpan);
      }
      
      list.appendChild(a);
    });

    banner.appendChild(list);

    if (isFollowTab && cards.length === 0) parent.appendChild(banner);
    else parent.insertBefore(banner, parent.firstChild);
  }

  // ═══════════════════════════════════════════════
  //  SPA 감지 & 초기화
  // ═══════════════════════════════════════════════


  function onUrlChange() {
    var keywordMatch = location.search.match(/[?&]q=([^&]+)/);
    var newKeyword = keywordMatch ? decodeURIComponent(keywordMatch[1]) : null;
    
    // 키워드가 바뀌었다면, 커스텀 UI를 숨기고 기본 React DOM으로 복귀
    if (newKeyword !== cachedSearchKeyword) {
       // 1. 먼저 기존 원본 리스트 복원
       if (savedListContainer) savedListContainer.style.display = '';

       // 2. 커스텀 결과 숨기기
       var c = document.getElementById('cv-native-search-results');
       if (c) c.style.display = 'none';

       // 3. 정렬 버튼 기본으로 리셋
       var s = document.getElementById('cv-search-sorter');
       if (s) {
           var btns = s.querySelectorAll('button');
           for (var x = 0; x < btns.length; x++) {
               btns[x].classList.remove('active');
               if (btns[x].dataset.sort === 'default') btns[x].classList.add('active');
           }
       }

       // 4. 상태 리셋 (복원 이후에)
       cachedSearchPosts = null;
       activeSortType = 'default';
       savedListContainer = null;
       fetchProgressFill = null;
       fetchStatusEl = null;

       // 5. 새 키워드로 백그라운드 수집 (UI 변경 없음)
       if (newKeyword) startBackgroundFetch(newKeyword);
    }

    if (!isFeedPage() && !location.pathname.startsWith('/search')) {
      var s2 = document.getElementById('cv-search-sorter');
      if (s2) s2.remove();
      var c2 = document.getElementById('cv-native-search-results');
      if (c2) c2.remove();
      var b = document.querySelector('.cv-follow-sync-banner');
      if (b) b.remove();
      syncBannerAdded = false;
      return;
    }

    setTimeout(function () {
      init();
    }, 500);
  }

  function init() {
    var isSearch = location.pathname.startsWith('/search');
    if (!isFeedPage() && !isSearch) return;

    var waitCount = 0;
    var interval = setInterval(function () {
      waitCount++;
      if (waitCount > 30) { clearInterval(interval); return; }
      var cards = getPostCards();
      
      if (cards.length > 0) {
        clearInterval(interval);
        createSearchSorter();
        injectFollowSyncBanner();
      }
    }, 250);
  }

  var navObserver = new MutationObserver(function () {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      onUrlChange();
    }
  });

  if (document.body) navObserver.observe(document.body, { childList: true, subtree: true });

  init();
})();
