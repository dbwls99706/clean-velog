/**
 * Clean Velog — Keyboard Shortcuts (Content Script)
 *
 * Shortcuts:
 *   j / k     Navigate to next / previous post card
 *   s         Toggle bookmark on focused post (dispatches 'cv-bookmark-toggle')
 *   /         Focus search input
 *   Escape    Close any open panel (help overlay, reader mode, TOC, etc.)
 *   ?         Show keyboard shortcut help overlay
 *
 * Only active when the user is NOT typing in an input, textarea, or
 * contenteditable element.
 */
(function () {
  'use strict';

  // ═══════════════════════════════════════════════
  //  Post card selectors (shared with feed-sort.js)
  // ═══════════════════════════════════════════════

  var KNOWN_SELECTORS = [
    '[class*="FlatPostCard"]',
    '[class*="PostCard"]',
    '[class*="flat-post-card"]',
    '[class*="post-card"]',
    '[class*="PostItem"]',
    '[class*="post-item"]',
    '[data-testid*="post"]',
  ];

  var FOCUS_CLASS = 'cv-kbd-focus';
  var focusIndex = -1;

  // ═══════════════════════════════════════════════
  //  Utilities
  // ═══════════════════════════════════════════════

  function getVisibleCards() {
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
        if (clean.split('/').length >= 2) {
          postUrls.add(clean);
        }
      }
      if (postUrls.size <= 1) {
        validCards.push(node);
      }
    }

    var visible = [];
    for (var r = 0; r < validCards.length; r++) {
      var card = validCards[r], isChild = false, p = card.parentElement;
      while (p && p !== document.body) {
        if (validCards.indexOf(p) !== -1) { isChild = true; break; }
        p = p.parentElement;
      }
      if (!isChild && card.offsetParent !== null &&
          !card.classList.contains('cv-sort-hidden') &&
          card.dataset.cvBlocked !== '1') {
        visible.push(card);
      }
    }
    return visible;
  }

  function isEditing() {
    var el = document.activeElement;
    if (!el) return false;
    var tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function extractPostUrl(card) {
    var link = card.querySelector('a[href]');
    if (link) return link.href;
    // Fallback: the card itself may be a link
    if (card.tagName === 'A' && card.href) return card.href;
    return null;
  }

  // ═══════════════════════════════════════════════
  //  Card focus management
  // ═══════════════════════════════════════════════

  function clearFocus() {
    var prev = document.querySelectorAll('.' + FOCUS_CLASS);
    for (var i = 0; i < prev.length; i++) {
      prev[i].classList.remove(FOCUS_CLASS);
    }
  }

  function focusCard(index) {
    var cards = getVisibleCards();
    if (cards.length === 0) return;

    // Clamp index
    if (index < 0) index = 0;
    if (index >= cards.length) index = cards.length - 1;

    clearFocus();
    focusIndex = index;
    cards[focusIndex].classList.add(FOCUS_CLASS);

    // Scroll into view smoothly
    cards[focusIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function getFocusedCard() {
    var cards = getVisibleCards();
    if (focusIndex >= 0 && focusIndex < cards.length) {
      return cards[focusIndex];
    }
    return null;
  }

  // ═══════════════════════════════════════════════
  //  Help overlay
  // ═══════════════════════════════════════════════

  var helpOverlay = null;

  var SHORTCUTS = [
    { key: 'j', desc: 'Next post' },
    { key: 'k', desc: 'Previous post' },
    { key: 's', desc: 'Toggle bookmark on focused post' },
    { key: '/', desc: 'Focus search input' },
    { key: 'Esc', desc: 'Close panel / overlay' },
    { key: '?', desc: 'Show this help' },
  ];

  function createHelpOverlay() {
    if (helpOverlay) return helpOverlay;

    helpOverlay = document.createElement('div');
    helpOverlay.className = 'cv-kbd-overlay';
    helpOverlay.setAttribute('role', 'dialog');
    helpOverlay.setAttribute('aria-label', 'Keyboard shortcuts');

    var modal = document.createElement('div');
    modal.className = 'cv-kbd-modal';

    var title = document.createElement('h2');
    title.className = 'cv-kbd-modal-title';
    title.textContent = 'Keyboard Shortcuts';
    modal.appendChild(title);

    var list = document.createElement('ul');
    list.className = 'cv-kbd-modal-list';

    for (var i = 0; i < SHORTCUTS.length; i++) {
      var li = document.createElement('li');

      var keySpan = document.createElement('span');
      keySpan.className = 'cv-kbd-key';
      keySpan.textContent = SHORTCUTS[i].key;

      var descSpan = document.createElement('span');
      descSpan.className = 'cv-kbd-desc';
      descSpan.textContent = SHORTCUTS[i].desc;

      li.appendChild(keySpan);
      li.appendChild(descSpan);
      list.appendChild(li);
    }

    modal.appendChild(list);

    var hint = document.createElement('div');
    hint.className = 'cv-kbd-modal-hint';
    hint.textContent = 'Press Esc or ? to close';
    modal.appendChild(hint);

    helpOverlay.appendChild(modal);
    document.body.appendChild(helpOverlay);

    // Close when clicking backdrop
    helpOverlay.addEventListener('click', function (e) {
      if (e.target === helpOverlay) {
        hideHelp();
      }
    });

    return helpOverlay;
  }

  function showHelp() {
    var overlay = createHelpOverlay();
    // Force reflow before adding visible class for transition
    void overlay.offsetHeight;
    overlay.classList.add('cv-kbd-overlay-visible');
  }

  function hideHelp() {
    if (helpOverlay) {
      helpOverlay.classList.remove('cv-kbd-overlay-visible');
    }
  }

  function isHelpVisible() {
    return helpOverlay && helpOverlay.classList.contains('cv-kbd-overlay-visible');
  }

  // ═══════════════════════════════════════════════
  //  Close open panels (generic)
  // ═══════════════════════════════════════════════

  function closeOpenPanels() {
    // 1. Help overlay
    if (isHelpVisible()) {
      hideHelp();
      return true;
    }

    // 2. Any Clean Velog panel with known close patterns
    var closeable = [
      '.cv-reader-overlay',        // reader mode overlay
      '.cv-toc-panel',             // TOC panel
      '[class*="cv-panel"]',       // generic cv panels
    ];

    for (var i = 0; i < closeable.length; i++) {
      var panels = document.querySelectorAll(closeable[i]);
      for (var j = 0; j < panels.length; j++) {
        var panel = panels[j];
        if (panel.offsetParent !== null || getComputedStyle(panel).display !== 'none') {
          // Try clicking a close button inside, or hide the panel
          var closeBtn = panel.querySelector('[class*="close"], [aria-label="close"], [aria-label="Close"]');
          if (closeBtn) {
            closeBtn.click();
          } else {
            panel.style.display = 'none';
          }
          return true;
        }
      }
    }

    // 3. Clear card focus
    if (focusIndex >= 0) {
      clearFocus();
      focusIndex = -1;
      return true;
    }

    return false;
  }

  // ═══════════════════════════════════════════════
  //  Search focus
  // ═══════════════════════════════════════════════

  function focusSearch() {
    // Prefer Clean Velog's own search input
    var cvSearch = document.getElementById('cv-search');
    if (cvSearch) {
      cvSearch.focus();
      cvSearch.select();
      return true;
    }

    // Fall back to Velog's native search input
    var selectors = [
      'input[class*="search" i]',
      'input[placeholder*="search" i]',
      'input[placeholder*="\uAC80\uC0C9"]',
      'input[type="search"]',
    ];

    for (var i = 0; i < selectors.length; i++) {
      try {
        var el = document.querySelector(selectors[i]);
        if (el) {
          el.focus();
          el.select();
          return true;
        }
      } catch (_) {}
    }

    return false;
  }

  // ═══════════════════════════════════════════════
  //  Bookmark toggle
  // ═══════════════════════════════════════════════

  function toggleBookmark() {
    var card = getFocusedCard();
    if (!card) return;

    var url = extractPostUrl(card);
    if (!url) return;

    var event = new CustomEvent('cv-bookmark-toggle', {
      bubbles: true,
      detail: { url: url },
    });
    card.dispatchEvent(event);
  }

  // ═══════════════════════════════════════════════
  //  Keydown handler
  // ═══════════════════════════════════════════════

  function onKeyDown(e) {
    // Never intercept when typing in form fields
    if (isEditing()) return;

    // Ignore if modifier keys are held (except Shift for ? and /)
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    var key = e.key;

    switch (key) {
      case 'j':
        e.preventDefault();
        focusCard(focusIndex + 1);
        break;

      case 'k':
        e.preventDefault();
        focusCard(focusIndex - 1);
        break;

      case 's':
        e.preventDefault();
        toggleBookmark();
        break;

      case '/':
        e.preventDefault();
        focusSearch();
        break;

      case 'Escape':
        e.preventDefault();
        closeOpenPanels();
        break;

      case '?':
        e.preventDefault();
        if (isHelpVisible()) {
          hideHelp();
        } else {
          showHelp();
        }
        break;

      default:
        break;
    }
  }

  // ═══════════════════════════════════════════════
  //  Reset on SPA navigation
  // ═══════════════════════════════════════════════

  var lastUrl = location.href;

  function onNavigation() {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      clearFocus();
      focusIndex = -1;
      hideHelp();
    }
  }

  // ═══════════════════════════════════════════════
  //  Init
  // ═══════════════════════════════════════════════

  document.addEventListener('keydown', onKeyDown);

  if (document.body) {
    var navObserver = new MutationObserver(onNavigation);
    navObserver.observe(document.body, { childList: true, subtree: true });
  }
})();
