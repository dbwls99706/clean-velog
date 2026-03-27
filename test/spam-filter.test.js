/**
 * Clean Velog — Spam Filter Test Suite
 *
 * 실행: node test/spam-filter.test.js
 *
 * 테스트 범위:
 *   - 실제 velog /recent 피드에서 캡처한 스팸 15건
 *   - 실제 velog /recent 피드에서 캡처한 정상 글 25건
 *   - 엣지케이스: null, undefined, 빈 문자열, 초장문, 유니코드
 *   - 오탐 방지: "출장" 등의 단어가 정상 맥락에서 사용되는 경우
 */

// ── isSpam 로직 추출 (content script에서 동일) ──

var BUILTIN_KEYWORDS = [
  '출장안마', '출장만남', '출장샵', '출장마사지', '출장오피',
  '출장홈타이', '출장업소', '출장대행',
  '애인대행', '여대생출장', '일본여대생출장',
  '카지노', '바카라', '슬롯머신', '토토사이트', '먹튀검증',
  '배팅사이트', '온라인카지노', '라이브카지노',
  '무직자대출', '당일대출', '무서류대출',
  '비아그라', '시알리스', '정품구매',
  '가라오케', '하이퍼블릭', '룸싸롱', '호빠', '호스트바',
  '풀싸롱', '셔츠룸', '노래방도우미', '텐카페', '텐프로',
  '주대', '최저가주대',
  '소액결제현금화', '결제현금화', '소액결제대행',
  '정보이용료현금화', '콘텐츠이용료현금화',
  '문화상품권현금화', '문상현금화',
];

var SPAM_PATTERNS = [
  /(?:[가-힣]+ㅣ){3,}/,
  /[가-힣]{2,4}출장(?:안마|만남|샵|마사지|오피|홈타이)/,
  /[ㄱ-ㅎ]{2,}\d{3,}[ㄱ-ㅎ]*/,
  /(?<!\d)\d{3}[-.]?\d{4}[-.]?\d{4}(?!\d)/,
  /[O0o]\s*[1l]\s*[O0o][-.\s]*\d{4}[-.\s]*\d{4}/i,
  /(?:텔레그램|카톡|카카오톡|상담톡|라인|LINE)\s*(?:아이디|ID)?\s*[:\-]?\s*\w{4,}/i,
  /(?:강남|역삼|선릉|논현|압구정|청담|이태원|홍대|신림|건대)\s*(?:가라오케|하이퍼블릭|룸싸롱|풀싸롱|셔츠룸|호빠|텐카페|텐프로|노래방|유흥|달토|엘리트|사라있네)/,
  /(?:gangnam|강남|karaoke|room|jumo)\w*\.(?:cloud|site|xyz|top|click|link)/i,
];

var mergedKeywords = BUILTIN_KEYWORDS.slice();

function isSpam(text) {
  if (!text || typeof text !== 'string') return false;
  var cleaned = text.replace(/[\u200B\u200C\u200D\uFEFF\u00AD]/g, '');
  var normalized = cleaned.toLowerCase().replace(/\s+/g, '');

  for (var i = 0; i < mergedKeywords.length; i++) {
    if (normalized.indexOf(mergedKeywords[i]) !== -1) return true;
  }

  for (var j = 0; j < SPAM_PATTERNS.length; j++) {
    if (SPAM_PATTERNS[j].test(cleaned)) return true;
  }

  if (cleaned.indexOf('\u3163') !== -1) {
    var words = cleaned.split(/[ㅣ|,\s]+/).filter(function (w) { return w.length > 1; });
    if (words.length >= 5) {
      var unique = new Set(words);
      if (unique.size / words.length < 0.3) return true;
    }
  }

  return false;
}

// ═══════════════════════════════════════
//  테스트 프레임워크
// ═══════════════════════════════════════

var passed = 0;
var failed = 0;
var total = 0;

function test(desc, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log('  \x1b[32m✓\x1b[0m ' + desc);
  } catch (e) {
    failed++;
    console.log('  \x1b[31m✗\x1b[0m ' + desc);
    console.log('    → ' + e.message);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

function section(title) {
  console.log('\n\x1b[1m' + title + '\x1b[0m');
}

// ═══════════════════════════════════════
//  테스트 데이터
// ═══════════════════════════════════════

var SPAM = [
  '일산출장안마ㅣ일산출장만남ㅣ일산출장샵ㅣ일산출장마사지업소ㅣ일산애인대행ㅣ일산출장오피ㅣ일산일본여대생출장만남ㅣ일산출장마사지ㅣ일산출장홈타이ㅣ일산출장오피ㅣ일산일본여대생출장안마ㅣㄴㅁㅇ0156',
  '인천출장안마ㅣ인천출장만남ㅣ인천출장샵ㅣ인천출장마사지업소ㅣ인천애인대행ㅣ인천출장오피',
  '익산출장안마ㅣ익산출장만남ㅣ익산출장샵ㅣ익산출장마사지업소ㅣ익산애인대행ㅣ익산출장오피ㅣ익산일본여대생출장만남ㅣ익산출장마사지ㅣ익산출장홈타이ㅣ익산출장오피ㅣ익산일본여대생출장안마ㅣㄴㅁㅇ021402',
  '경주출장안마ㅣ경주출장만남ㅣ경주출장샵ㅣ경주출장마사지업소ㅣ경주애인대행ㅣ경주출장오피ㅣ경주일본여대생출장만남ㅣ경주출장마사지ㅣ경주출장홈타이ㅣ경주출장오피ㅣ경주일본여대생출장안마ㅣㅁㅇ3215',
  '화성출장안마ㅣ화성출장만남ㅣ화성출장샵ㅣ화성출장마사지업소ㅣ화성애인대행ㅣ화성출장오피ㅣ화성일본여대생출장만남ㅣ화성출장마사지ㅣ화성출장홈타이ㅣ화성출장오피ㅣ화성일본여대생출장안마ㅣㄴㅁㅇ02147',
  '안성출장안마ㅣ안성출장만남ㅣ안성출장샵ㅣ안성출장마사지업소ㅣ안성애인대행ㅣ안성출장오피ㅣ안성일본여대생출장만남ㅣ안성출장마사지ㅣ안성출장홈타이ㅣ안성출장오피ㅣ안성일본여대생출장안마ㅣ',
  '경산출장안마ㅣ경산출장만남ㅣ경산출장샵ㅣ경산출장마사지업소ㅣㅣ경산애인대행ㅣ경산출장오피ㅣ경산일본여대생출장만남ㅣ경산출장마사지ㅣ경산출장홈타이ㅣ 경산출장오피ㅣ경산일본여대생출장안마ㅣ',
  '밀양출장안마ㅣ밀양출장만남ㅣ밀양출장샵ㅣ밀양출장마사지업소ㅣ밀양애인대행ㅣ밀양출장오피ㅣ밀양일본여대생출장만남ㅣ밀양출장마사지ㅣ밀양출장홈타이ㅣ밀양출장오피ㅣ밀양일본여대생출장안마ㅣㅎㅎ555',
  '여주출장안마ㅣ여주출장만남ㅣ여주출장샵ㅣ여주출장마사지업소ㅣ여주애인대행ㅣ여주출장오피ㅣ여주일본여대생출장만남ㅣ여주출장마사지ㅣ여주출장홈타이ㅣ여주출장오피ㅣ여주일본여대생출장안마ㅣ호호44',
  // 후기 위장형 (제목만으로도 잡혀야 함)
  '삼척 출장마사지 실제 후기 <article class="review-item"> <h3>삼척 출장마사지 실제 후기</h3>',
  '동해 출장마사지 실제 후기 <article class="review-item">',
  // HTML 삽입형
  '세종출장안마ㅣ세종출장만남ㅣ세종출장샵ㅣ세종출장마사지업소 <!DOCTYPE html> <html lang="ko">',
  // 카지노 스팸
  '★ 최고의 온라인카지노 바카라 사이트 추천 ★',
  // 토토 스팸
  '안전한 토토사이트 먹튀검증 완료 배팅사이트 추천',
  // 대출 스팸
  '무직자대출 당일대출 무서류대출 가능한 곳 안내',
  // 유흥업소 스팸
  '강남 사라있네 🔥 대성부장 O1O-5793-7516 📞 강남 최저가 주대 보장!',
  '강남 엘리트 가라오케 강남 하이퍼블릭 유흥업체를 소개합니다 gangnamjumooh.cloud',
  '강남 달토 하이퍼블릭 시스템으로 운영하고 있는 룸싸롱입니다',
  '강남사라있네 강남엘리트 필주대표 OlO 8593 1753',
  // 소액결제 현금화 스팸
  '핸드폰 소액결제현금화 휴대폰 결제 한도를 현금으로 전환',
  '소액 결제 미납 통신사 소액결제대행 문의',
  '무직자대출 상담톡아이디:mkop8080 라인 eocnf8282',
  '소액\u200B결제현\u200B금화 빠른현금티켓 O1O-6553-1612',
];

var LEGIT = [
  '[Cloud Sec] 클라우드 연결 최적화: SD-WAN 작성중',
  '7453: 합이 0인 네 정수',
  '코알누 스터디 3일차 useEffect 앱시작',
  '[5주차/문제] 백준 11437번: LCA (최소 공통 조상/C++)',
  'UXUI 부트캠프 58일차',
  '[Python] Leetcode 2. Add Two Numbers',
  '[OS] 생산자-소비자 문제(Producer-Consumer Problem)',
  '[Codex] Concepts(2) - SandBoxing',
  '[AI] LLM OWASP: #01 2025 프롬프트 인젝션',
  'Vue3 템플릿',
  '[WSL2] vmmemWSL 디스크 점유율 해결 및 64GB RAM 최적화 가이드',
  '[Webhacking.kr] old-15',
  'SOLID를 외웠지만, 면접관은 왜 필요하냐고 물었다.',
  '피보나치 수',
  '[260325] RAID Implementation / Hardware and Software RAID',
  '[프로그래머스 Lv. 1] 이상한 문자 만들기',
  'CNN & Auto Encoder',
  '계산기 과제 트러블슈팅',
  'Linux Cli Commands',
  '[AWS클라우드] Auto Scaling과 ALB를 이용한 Web Application 확장 실습',
  '[팀 프로젝트] React + MapLibre GPS 실시간 트래킹 백엔드 연동기',
  '개인정보 보호와 데이터 정합성을 고려한 시스템 설계',
  '1. 인디고게임 (Indiego Games)',
  '명령어를 기억하는 대신, 의도를 말하는 CLI pls',
  '[쉬운주차장] 구글 서치콘솔 가져올 수 없음 트러블슈팅',
  // 정상적인 "출장" 사용 — 오탐 방어
  '출장 보고서 작성 가이드 — 효율적인 문서화 방법',
  '해외 출장 시 유용한 개발 환경 세팅 팁',
  'Docker 안마당에서 Kubernetes 배우기 — 컨테이너 입문',
  '마사지 의자 IoT 프로젝트 — ESP32 + BLE 연동',
  'Casino 패턴 매칭 알고리즘 구현 (문자열 처리)',
  // 자음+짧은 숫자 — 오탐 방어
  '리액트 상태관리 개어렵네 ㅠㅠ2시간 날림',
  '취업했습니다 ㅋㅋ1순위 지망하던 곳으로요',
  '코드 리뷰 감사합니다 ㅎㅎ3일 내로 수정할게요',
];

// ═══════════════════════════════════════
//  테스트 실행
// ═══════════════════════════════════════

console.log('\n🧹 Clean Velog — Spam Filter Test Suite\n');

section('📛 스팸 감지 (true positive)');
SPAM.forEach(function (text, i) {
  test('SPAM #' + (i + 1) + ': ' + text.slice(0, 45) + '...', function () {
    assert(isSpam(text), '스팸 미감지: ' + text.slice(0, 50));
  });
});

section('✅ 정상 글 보호 (true negative)');
LEGIT.forEach(function (text, i) {
  test('LEGIT #' + (i + 1) + ': ' + text.slice(0, 55), function () {
    assert(!isSpam(text), '오탐: ' + text);
  });
});

section('🧪 엣지 케이스');

test('null 입력 → false', function () {
  assert(isSpam(null) === false);
});

test('undefined 입력 → false', function () {
  assert(isSpam(undefined) === false);
});

test('빈 문자열 → false', function () {
  assert(isSpam('') === false);
});

test('공백만 있는 문자열 → false', function () {
  assert(isSpam('   \n\t  ') === false);
});

test('숫자만 → false', function () {
  assert(isSpam('12345678901234567890') === false);
});

test('영문만 → false', function () {
  assert(isSpam('Hello World this is a normal blog post about programming') === false);
});

test('매우 긴 정상 텍스트 (10000자) → false', function () {
  var longText = '';
  for (var i = 0; i < 500; i++) longText += '이것은 정상적인 프로그래밍 블로그 포스트입니다. ';
  assert(!isSpam(longText));
});

test('스팸 키워드가 다른 단어의 일부인 경우 감지됨 (의도적)', function () {
  // "출장안마"가 포함된 이상 어떤 맥락이든 스팸으로 처리
  assert(isSpam('서울출장안마 후기'));
});

test('type이 number인 경우 → false (타입 가드)', function () {
  assert(isSpam(12345) === false);
});

test('type이 object인 경우 → false (타입 가드)', function () {
  assert(isSpam({}) === false);
});

test('ㅣ 구분자 반복 패턴 단독 감지', function () {
  assert(isSpam('서울ㅣ부산ㅣ대전ㅣ대구ㅣ광주ㅣ인천'));
});

test('전화번호 패턴 감지', function () {
  assert(isSpam('문의 010-1234-5678 연락주세요'));
});

test('자음+숫자 패턴 감지', function () {
  assert(isSpam('ㄴㅁㅇ0214'));
});

test('텔레그램 ID 패턴 감지', function () {
  assert(isSpam('텔레그램: spam_bot 문의'));
});

// ═══════════════════════════════════════
//  계정 기반 차단 로직 테스트
// ═══════════════════════════════════════

var SPAM_AUTHOR_THRESHOLD = 2;

/**
 * 계정 기반 차단 시뮬레이션: 포스트 목록에서 스팸 작성자 판별 후
 * 해당 작성자의 모든 글을 차단하는 로직 검증.
 * (DOM 없이 순수 로직만 테스트)
 */
function simulateAccountBlocking(posts) {
  var spamAuthors = new Set();
  var authorSpamCount = {};
  var blocked = new Set();

  // 1차: 스팸 감지 + 작성자별 카운트
  for (var i = 0; i < posts.length; i++) {
    var p = posts[i];
    if (isSpam(p.text)) {
      blocked.add(i);
      if (p.author) {
        authorSpamCount[p.author] = (authorSpamCount[p.author] || 0) + 1;
        if (authorSpamCount[p.author] >= SPAM_AUTHOR_THRESHOLD) {
          spamAuthors.add(p.author);
        }
      }
    }
  }

  // 2차: 스팸 작성자의 나머지 글 차단
  for (var j = 0; j < posts.length; j++) {
    if (blocked.has(j)) continue;
    if (posts[j].author && spamAuthors.has(posts[j].author)) {
      blocked.add(j);
    }
  }

  return { blocked: blocked, spamAuthors: spamAuthors };
}

section('🚫 계정 기반 차단 (스팸 2개 이상 → 전체 차단)');

test('스팸 2개 이상인 작성자의 모든 글이 차단됨', function () {
  var posts = [
    { author: 'spammer1', text: '제천 출장안마 추천 후기' },
    { author: 'spammer1', text: '제천 출장샵 이용 후기' },
    { author: 'spammer1', text: '처음 이용이라 걱정했는데 상담부터 친절해서 안심됐어요' },
    { author: 'legit_user', text: '[AWS] EC2 IAM Role 기반 실습' },
  ];
  var result = simulateAccountBlocking(posts);
  assert(result.blocked.has(0), '스팸 글 #0 차단');
  assert(result.blocked.has(1), '스팸 글 #1 차단');
  assert(result.blocked.has(2), '스팸 작성자의 정상 글 #2도 차단');
  assert(!result.blocked.has(3), '다른 작성자의 정상 글은 통과');
  assert(result.spamAuthors.has('spammer1'), 'spammer1이 스팸 작성자로 등록');
});

test('스팸 1개만 감지된 작성자는 차단하지 않음', function () {
  var posts = [
    { author: 'user_a', text: '제천 출장안마 추천 후기' },
    { author: 'user_a', text: '처음 이용이라 걱정했는데 상담부터 친절해서 안심됐어요' },
    { author: 'user_b', text: '[React] 상태관리 가이드' },
  ];
  var result = simulateAccountBlocking(posts);
  assert(result.blocked.has(0), '스팸 글은 차단');
  assert(!result.blocked.has(1), '스팸 1개뿐이라 정상 글은 통과');
  assert(!result.blocked.has(2), '다른 작성자 정상 글 통과');
  assert(!result.spamAuthors.has('user_a'), '스팸 1개로는 스팸 작성자 아님');
});

test('작성자 없는 글은 계정 차단에 영향 없음', function () {
  var posts = [
    { author: null, text: '제천 출장안마 추천 후기' },
    { author: null, text: '제주시 출장샵 이용 후기' },
    { author: 'clean_user', text: '정상 블로그 포스트' },
  ];
  var result = simulateAccountBlocking(posts);
  assert(result.blocked.has(0), '스팸 글 차단');
  assert(result.blocked.has(1), '스팸 글 차단');
  assert(!result.blocked.has(2), '정상 글 통과');
  assert(result.spamAuthors.size === 0, '작성자 없으면 계정 차단 없음');
});

test('실제 시나리오: 김수진 계정 — 키워드 우회 글도 함께 차단', function () {
  // 실제 velog에서 관찰된 패턴 재현
  var posts = [
    { author: 'kimsoojin', text: '고양 출장샵 실제 이용 후기' },
    { author: 'kimsoojin', text: '집에서 받는 출장 마사지라서 큰 기대는 안 했는데 생각보다 꽤 괜찮았어요.' },
    { author: 'kimsoojin', text: '처음 이용이라 걱정했는데 상담부터 친절해서 안심됐어요' },  // 키워드 우회
    { author: 'kimsoojin', text: '집에서 받는 출장 관리라 가볍게 받아보자는 생각이었는데' },  // 키워드 우회
    { author: 'dev_user', text: 'Gemini API 사용 방법' },
  ];
  var result = simulateAccountBlocking(posts);
  assert(result.spamAuthors.has('kimsoojin'), '김수진 스팸 작성자로 등록');
  assert(result.blocked.has(2), '키워드 우회 글 #2도 계정 차단으로 잡힘');
  assert(result.blocked.has(3), '키워드 우회 글 #3도 계정 차단으로 잡힘');
  assert(!result.blocked.has(4), '정상 작성자 통과');
});

test('여러 스팸 작성자 동시 차단', function () {
  var posts = [
    { author: 'spam_a', text: '제천 출장안마 추천' },
    { author: 'spam_a', text: '제천 출장샵 이용' },
    { author: 'spam_b', text: '제주시 출장안마 추천' },
    { author: 'spam_b', text: '제주시 출장샵 이용' },
    { author: 'spam_a', text: '숙소에서 편하게 받았습니다' },  // 우회
    { author: 'spam_b', text: '다음에도 이용할게요' },  // 우회
    { author: 'normal', text: 'Docker 컨테이너 입문' },
  ];
  var result = simulateAccountBlocking(posts);
  assert(result.blocked.size === 6, '스팸 작성자 2명의 글 6개 모두 차단');
  assert(!result.blocked.has(6), '정상 작성자 통과');
});

// ── 결과 ──

console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('📊 결과: ' + passed + '/' + total + ' 통과 (' + failed + ' 실패)');

var spamDetected = SPAM.filter(function (t) { return isSpam(t); }).length;
var falsePos = LEGIT.filter(function (t) { return isSpam(t); }).length;

console.log('\n   스팸 감지율: ' + spamDetected + '/' + SPAM.length + ' (' + (spamDetected / SPAM.length * 100).toFixed(1) + '%)');
console.log('   오탐률:     ' + falsePos + '/' + LEGIT.length + ' (' + (falsePos / LEGIT.length * 100).toFixed(1) + '%)');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

process.exit(failed > 0 ? 1 : 0);
