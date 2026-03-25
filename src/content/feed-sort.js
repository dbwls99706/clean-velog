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

  var SEARCH_FETCH_LIMIT = 10000;
  var cachedSearchPosts = null;
  var cachedSearchKeyword = null;

  async function fetchAllSearchPosts(keyword) {
    if (cachedSearchPosts && cachedSearchKeyword === keyword) return cachedSearchPosts;

    var allPosts = [];
    var statusText = document.getElementById('cv-native-search-status');

    try {
      var query = 'query SearchPosts($keyword: String!, $offset: Int) { searchPosts(keyword: $keyword, offset: $offset) { count posts { id title short_description thumbnail url_slug released_at created_at comments_count likes user { username profile { thumbnail } } tags } } }';
      
      if (statusText) statusText.textContent = '데이터 초기 분석 중...';
      var res0 = await fetch('https://v2.velog.io/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operationName: 'SearchPosts', query: query, variables: { keyword: keyword, offset: 0 } })
      });
      var json0 = await res0.json();
      var firstPosts = json0.data && json0.data.searchPosts && json0.data.searchPosts.posts;
      if (!firstPosts || firstPosts.length === 0) return [];
      
      allPosts = allPosts.concat(firstPosts);
      var total = json0.data.searchPosts.count || 0;
      var limit = Math.min(total, SEARCH_FETCH_LIMIT);

      var offsets = [];
      for (var o = 20; o < limit; o += 20) offsets.push(o);

      var BATCH_SIZE = 15;
      for (var i = 0; i < offsets.length; i += BATCH_SIZE) {
         var batch = offsets.slice(i, i + BATCH_SIZE);
         if (statusText) statusText.textContent = '심층 수집 중... (' + allPosts.length + ' / ' + limit + ')';
         
         var promises = batch.map(function(off) {
            return fetch('https://v2.velog.io/graphql', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ operationName: 'SearchPosts', query: query, variables: { keyword: keyword, offset: off } })
            }).then(function(r) { return r.json(); }).catch(function() { return null; });
         });
         
         var jsonResults = await Promise.all(promises);
         jsonResults.forEach(function(json) {
            var posts = json && json.data && json.data.searchPosts && json.data.searchPosts.posts;
            if (posts) allPosts = allPosts.concat(posts);
         });
      }
    } catch (e) {
       console.error('[Clean Velog] fetch error:', e);
    }
    
    cachedSearchKeyword = keyword;
    cachedSearchPosts = allPosts;
    return allPosts;
  }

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
        '<a href="' + userUrl + '">' + thumbHtml + '<b>' + post.user.username + '</b></a>' +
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

  async function applyFullFetchSort(type) {
    var keywordMatch = location.search.match(/[?&]q=([^&]+)/);
    if (!keywordMatch) return;
    var keyword = decodeURIComponent(keywordMatch[1]);
    
    var customContainer = document.getElementById('cv-native-search-results');
    var listContainer = customContainer ? customContainer.previousElementSibling : null;
    
    if (!listContainer) {
        var cards = getPostCards();
        listContainer = cards.length > 0 ? cards[0].parentElement : null;
    }
    
    if (!listContainer) return;
    
    var customContainer = document.getElementById('cv-native-search-results');
    if (!customContainer) {
       customContainer = document.createElement('div');
       customContainer.id = 'cv-native-search-results';
       customContainer.className = 'cv-native-search-results';
       listContainer.parentElement.insertBefore(customContainer, listContainer.nextSibling);
    }
    
    if (type === 'default') {
        listContainer.style.display = '';
        customContainer.style.display = 'none';
        return;
    }
    
    listContainer.style.display = 'none';
    customContainer.style.display = 'flex';
    customContainer.innerHTML = '<div class="cv-native-search-loading"><svg viewBox="0 0 50 50"><circle cx="25" cy="25" r="20" fill="none" stroke-width="4"></circle></svg><span id="cv-native-search-status">게시글 수집 중...</span><br><small style="color:#adb5bd; font-size:13px; margin-top:12px; font-weight:normal;">(화면에 보이지 않는 과거 게시물까지 최대 200개를 심층 탐색하여 정렬합니다)</small></div>';
    
    var allPosts = await fetchAllSearchPosts(keyword);
    
    if (type === 'date-desc') {
        allPosts.sort(function(a, b) { return new Date(b.released_at || b.created_at).getTime() - new Date(a.released_at || a.created_at).getTime(); });
    } else if (type === 'date-asc') {
        allPosts.sort(function(a, b) { return new Date(a.released_at || a.created_at).getTime() - new Date(b.released_at || b.created_at).getTime(); });
    } else if (type === 'popularity') {
        allPosts.sort(function(a, b) { return b.likes - a.likes || new Date(b.released_at || b.created_at).getTime() - new Date(a.released_at || a.created_at).getTime(); });
    }
    
    if (allPosts.length === 0) {
        customContainer.innerHTML = '<div class="cv-native-empty">검색 결과가 없습니다.</div>';
        return;
    }
    
    var PAGE_SIZE = 50;
    var currentRenderLimit = PAGE_SIZE;

    function renderChunk() {
        var renderPosts = allPosts.slice(0, currentRenderLimit);
        var html = renderPosts.map(function(post) { return renderNativeSearchCard(post); }).join('');
        
        var watermark = '<div style="text-align:center; padding: 32px 0; color: #868e96; font-size: 14px; font-weight:500;">✔ Clean Velog (심층 탐색 ' + allPosts.length + '개 중 상위 ' + renderPosts.length + '개 표시됨) <span style="opacity: 0.5; font-size: 11px; margin-left: 12px; font-weight: normal; color: #adb5bd;">Authored by dbwls99706</span></div>';
        
        if (currentRenderLimit < allPosts.length) {
            html += watermark;
            html += '<div id="cv-load-more" style="text-align:center; padding: 16px 0 48px; cursor:pointer; color:#20c997; font-weight:bold; font-size:16px;">더 보기 (' + renderPosts.length + ' / ' + allPosts.length + ')</div>';
        } else {
            html += '<div style="text-align:center; padding: 32px 0; color: #868e96; font-size: 14px; font-weight:500;">✔ Clean Velog (심층 탐색 ' + allPosts.length + '개 정렬 완료) <span style="opacity: 0.5; font-size: 11px; margin-left: 12px; font-weight: normal; color: #adb5bd;">Authored by dbwls99706</span></div>';
        }
        
        customContainer.innerHTML = html;
        var loadBtn = document.getElementById('cv-load-more');
        if (loadBtn) {
            loadBtn.onclick = function() {
                currentRenderLimit += PAGE_SIZE;
                renderChunk();
            };
        }
    }
    
    renderChunk();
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
    
    // 키워드가 바뀌었다면, 화면의 가상 DOM을 숨기고 기본 React DOM으로 복귀시킴
    if (newKeyword !== cachedSearchKeyword) {
       cachedSearchPosts = null;
       var s = document.getElementById('cv-search-sorter');
       if (s) {
           var btns = s.querySelectorAll('button');
           for (var x = 0; x < btns.length; x++) {
               btns[x].classList.remove('active');
               if (btns[x].dataset.sort === 'default') btns[x].classList.add('active');
           }
       }
       var c = document.getElementById('cv-native-search-results');
       if (c) c.style.display = 'none';

       // Recover Original List
       var cards = getPostCards();
       if (cards.length > 0 && cards[0].parentElement) {
           cards[0].parentElement.style.display = '';
       }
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
