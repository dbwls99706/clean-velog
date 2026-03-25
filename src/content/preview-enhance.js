/**
 * Clean Velog — Preview Enhancement (Content Script)
 *
 * 피드에서 카드 hover 시 잘리지 않은(untruncated) 본문 팝업 제공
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
    '.cv-native-search-card'
  ];

  var popover = null;
  var hoverTimer = null;
  var currentCard = null;
  var HOVER_DELAY = 150; // 더 빠른 반응성

  function isFeedPage() {
    var p = location.pathname;
    return p === '/' || p === '/recent' || p === '/trending' || p === '/curated' || /^\/search/.test(p);
  }
  function isPostPage() {
    var segs = location.pathname.replace(/^\//, '').replace(/\/+$/, '').split('/');
    return segs.length >= 2 && segs[0].charAt(0) === '@';
  }

  function getPostCards() {
    var rawFound = [];
    try {
        var found = document.querySelectorAll(KNOWN_SELECTORS.join(','));
        rawFound = Array.prototype.slice.call(found);
    } catch (_) {}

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
        var segments = clean.split('/');
        if (segments.length < 2) continue; // NOT a post url
        
        var candidate = postLinks[i];
        for (var depth = 0; depth < 8; depth++) {
          var parent = candidate.parentElement;
          if (!parent || parent === document.body) break;
          candidate = parent;
          if (added.has(candidate)) break;
          
          var text = candidate.textContent || '';
          if (!/\bby\s+\S+/.test(text)) continue;
          if (!/(?:\d+분\s*전|방금\s*전|약?\s*\d+시간\s*전|일\s*전|\d{4}년\s*\d{1,2}월\s*\d{1,2}일)/.test(text)) continue;
          
          if (candidate.offsetHeight > 50 && candidate.offsetHeight < 800) {
            added.add(candidate);
            results.push(candidate);
            break;
          }
        }
      }
    } catch (_) {}
    return results;
  }

  function createPopover() {
    if (popover) return;
    popover = document.createElement('div');
    popover.id = 'cv-preview-popover';
    popover.setAttribute('role', 'tooltip');
    document.body.appendChild(popover);

    popover.addEventListener('mouseenter', function() {
      if (hoverTimer) clearTimeout(hoverTimer);
    });
    popover.addEventListener('mouseleave', function(e) {
      var related = e.relatedTarget;
      if (currentCard && currentCard.contains(related)) return;
      hidePopover();
    });
  }

  function showPopover(card) {
    createPopover();
    
    var desc = '';
    var title = '';
    var h = card.querySelector('h2, h3, h4');
    if (h) title = h.textContent.trim();

    var paragraphs = card.querySelectorAll('p, [class*="description"], [class*="Description"]');
    for (var i = 0; i < paragraphs.length; i++) {
      var t = paragraphs[i].textContent.trim();
      if (t.length > desc.length) desc = t;
    }

    // fallback: 본문에 p 태그가 없거나 너무 짧은 경우(검색 결과 등)
    if (!desc || desc.length < 5) {
      var allText = card.textContent || '';
      var fallbackDesc = allText.replace(title, '');
      fallbackDesc = fallbackDesc
        .replace(/\d{4}년\s*\d{1,2}월\s*\d{1,2}일/g, '')
        .replace(/\d+(분|시간|일|주|개월|년)\s*전/g, '')
        .replace(/\d+개의\s*댓글/g, '')
        .replace(/by\s+\S+/g, '')
        .replace(/방금\s*전/g, '')
        .replace(/어제/g, '')
        .replace(/\d+분\s*읽기/g, '')
        .trim();
      
      if (fallbackDesc.length > desc.length) {
         desc = fallbackDesc;
      }
    }

    if (!desc || desc.length < 5) return;

    popover.textContent = desc;

    var rect = card.getBoundingClientRect();
    var popW = 320;
    popover.style.left = Math.min(rect.right + 8, window.innerWidth - popW - 16) + 'px';
    popover.style.top = Math.max(8, rect.top) + 'px';
    popover.style.width = popW + 'px';
    
    popover.classList.add('cv-popover-show');
    currentCard = card;
  }

  function hidePopover() {
    if (popover) popover.classList.remove('cv-popover-show');
    currentCard = null;
  }

  function attachHoverToCards() {
    var cards = getPostCards();
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (card.dataset.cvHoverBound === '1') continue;
      card.dataset.cvHoverBound = '1';

      card.addEventListener('mouseenter', function(e) {
        var self = this;
        if (hoverTimer) clearTimeout(hoverTimer);
        hoverTimer = setTimeout(function () { showPopover(self); }, HOVER_DELAY);
      });

      card.addEventListener('mouseleave', function(e) {
        if (hoverTimer) clearTimeout(hoverTimer);
        var related = e.relatedTarget;
        if (related && popover && (related === popover || popover.contains(related))) {
            return;
        }
        hidePopover();
      });
    }
  }

  function init() {
    if (isPostPage()) return;
    
    // 초기 바인딩
    if (isFeedPage()) attachHoverToCards();
  }

  var lastUrl = location.href;
  var hoverBindTimer = null;
  var navObs = new MutationObserver(function () {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      hidePopover();
    }
    if (hoverBindTimer) clearTimeout(hoverBindTimer);
    hoverBindTimer = setTimeout(function () {
        if (isFeedPage()) attachHoverToCards();
    }, 150);
  });

  if (document.body) {
    navObs.observe(document.body, { childList: true, subtree: true });
  }

  init();
})();
