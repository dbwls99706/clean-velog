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

  function isPostPage() {
    var segs = location.pathname.replace(/^\//, '').replace(/\/+$/, '').split('/');
    return segs.length >= 2 && segs[0].charAt(0) === '@';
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

  // 이벤트 위임 — 카드 바인딩 불필요, DOM 재생성에 영향받지 않음
  var selectorStr = KNOWN_SELECTORS.join(',');

  function findCardFromTarget(el) {
    var node = el;
    // 1차: KNOWN_SELECTORS로 매칭
    for (var depth = 0; depth < 15 && node && node !== document.body; depth++) {
      try { if (node.matches && node.matches(selectorStr)) return node; } catch(_) {}
      node = node.parentElement;
    }
    // 2차: 포스트 링크(a[href^="/@"])를 포함하는 가장 작은 컨테이너
    node = el;
    for (var d2 = 0; d2 < 15 && node && node !== document.body; d2++) {
      if (node.nodeType === 1 && node.querySelector && node.querySelector('a[href^="/@"]')) {
        // 포스트 링크가 있고, 카드처럼 생긴 크기인지 확인
        if (node.offsetHeight > 50 && node.offsetHeight < 800 && node.offsetWidth > 100) {
          return node;
        }
      }
      node = node.parentElement;
    }
    return null;
  }

  var delegated = false;
  function setupDelegation() {
    if (delegated) return;
    delegated = true;

    document.body.addEventListener('mouseover', function(e) {
      if (isPostPage()) return;
      var card = findCardFromTarget(e.target);
      if (!card || card === currentCard) return;

      if (hoverTimer) clearTimeout(hoverTimer);
      hoverTimer = setTimeout(function() { showPopover(card); }, HOVER_DELAY);
    });

    document.body.addEventListener('mouseout', function(e) {
      var card = findCardFromTarget(e.target);
      if (!card && e.target !== popover && !(popover && popover.contains(e.target))) return;

      var related = e.relatedTarget;
      // 같은 카드 내 이동이면 무시
      if (card && related && card.contains(related)) return;
      // 팝오버로 이동이면 무시
      if (related && popover && (related === popover || popover.contains(related))) return;
      // 팝오버에서 카드로 이동이면 무시
      if (currentCard && related && currentCard.contains(related)) return;

      if (hoverTimer) clearTimeout(hoverTimer);
      hidePopover();
    });
  }

  function init() {
    if (isPostPage()) return;
    setupDelegation();
  }

  var lastUrl = location.href;
  var navObs = new MutationObserver(function () {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      hidePopover();
    }
  });

  if (document.body) {
    navObs.observe(document.body, { childList: true, subtree: true });
  }

  init();
})();
