/**
 * Clean Velog — Background Service Worker
 *
 * - 배지 업데이트
 * - 설치/업데이트 시 기본값 병합
 * - 팔로우 새 글 알림 (주기적 체크)
 */

var DEFAULTS = {
  enabled: true,
  blockedCount: 0,
  customKeywords: [],
  followCheckEnabled: false,
  followCheckInterval: 30, // 분
  followUsers: [],         // 팔로우 유저 목록
  lastChecked: {},         // { username: lastSeenPostTimestamp }
  cvTheme: 'default',
};

// ═══════════════════════════════════════════════
//  배지 업데이트
// ═══════════════════════════════════════════════

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  if (!message) return;

  if (message.type === 'UPDATE_BADGE') {
    var count = typeof message.count === 'number' ? message.count : 0;
    var text = count > 0 ? String(count) : '';
    var tabId = sender && sender.tab ? sender.tab.id : undefined;

    var opts = { text: text };
    if (tabId !== undefined) opts.tabId = tabId;

    try {
      chrome.action.setBadgeText(opts);
      chrome.action.setBadgeBackgroundColor({
        color: '#e74c3c',
        tabId: tabId,
      });
    } catch (_) {}
    return;
  }

});

// ═══════════════════════════════════════════════
//  설치/업데이트 시 기본값 병합
// ═══════════════════════════════════════════════

chrome.runtime.onInstalled.addListener(function (details) {
  chrome.storage.sync.get(DEFAULTS, function (existing) {
    if (chrome.runtime.lastError) {
      chrome.storage.sync.set(DEFAULTS);
      return;
    }

    var merged = {};
    var needsUpdate = false;
    for (var key in DEFAULTS) {
      if (existing[key] === undefined || existing[key] === null) {
        merged[key] = DEFAULTS[key];
        needsUpdate = true;
      }
    }

    if (needsUpdate) {
      chrome.storage.sync.set(merged);
    }
  });
});
