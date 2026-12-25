import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../site/js/core.js';
import * as data from '../site/js/data.js';
import * as analysis from '../site/js/analysis.js';
import { fromOfficial, fromMirror, merge, expectedRound } from '../scripts/update-data.mjs';

const memory = new Map();
globalThis.localStorage = {
  getItem: (k) => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: (k) => memory.delete(k),
};
const store = await import('../site/js/store.js');

const json = JSON.parse(readFileSync(new URL('../site/lotto_data.json', import.meta.url), 'utf8'));
const draws = data.parseData(json);
const upTo1255 = draws.slice(0, 1255);
const low = analysis.lowNumbers(upTo1255, 50, 10);
const past = new Set(draws.map((d) => core.ticketKey(d.nums)));
const MINE = [2, 13, 24, 28, 35, 44];
const base = { games: 5, overlap: 'none', mine: [], fixed: [], excluded: [], low, past, noExtreme: true, noPopular: true };
const rand = (n) => core.randomInt(n);
const randomTicket = () => {
  const s = new Set();
  while (s.size < 6) s.add(1 + rand(45));
  return [...s].sort((a, b) => a - b);
};

// 앱의 판정 함수를 쓰지 않고, 조건의 뜻대로 따로 확인한다.
const slowExtreme = (t) => {
  const odd = t.filter((n) => n % 2 === 1).length;
  const sum = t[0] + t[1] + t[2] + t[3] + t[4] + t[5];
  return odd === 6 || odd === 0 || sum < 100 || sum > 175 || t.some((n) => t.includes(n + 1) && t.includes(n + 2));
};
const slowPopular = (t) => {
  if (t.every((n) => n <= 31)) return true;
  for (let i = 0; i < 3; i++) if (t[i + 1] - t[i] === t[i + 2] - t[i + 1] && t[i + 2] - t[i + 1] === t[i + 3] - t[i + 2]) return true;
  return false;
};

function assertValid(o, tickets) {
  assert.equal(tickets.length, o.games);
  tickets.forEach((t, i) => {
    assert.equal(new Set(t).size, 6);
    assert.ok(t.every((n, k) => n >= 1 && n <= 45 && (k === 0 || n > t[k - 1])));
    if (i < o.mine.length) { assert.deepEqual(t, o.mine[i]); return; }
    assert.ok(o.fixed.every((n) => t.includes(n)), '고정');
    assert.ok(!t.some((n) => o.excluded.includes(n)), '제외');
    if (o.low) { const c = t.filter((n) => o.low.includes(n)).length; assert.ok(c === 1 || c === 2, '저출현'); }
    if (o.past) assert.ok(!o.past.has(t.join(',')), '역대 1등');
    if (o.noExtreme) assert.ok(!slowExtreme(t), '쏠림');
    if (o.noPopular) assert.ok(!slowPopular(t), '인기');
    const free = t.filter((n) => !o.fixed.includes(n));
    const against = o.overlap === 'none' ? tickets.filter((_, k) => k !== i) : o.overlap === 'mine' ? o.mine : [];
    assert.ok(!against.flat().some((n) => free.includes(n)), '겹침');
  });
  assert.equal(new Set(tickets.map(String)).size, tickets.length, '같은 게임');
}

test('데이터: 1회와 1255회가 실제 결과와 같다', () => {
  assert.deepEqual([draws[0].nums, draws[0].bonus], [[10, 23, 29, 33, 37, 40], 16]);
  assert.deepEqual([draws[1254].nums, draws[1254].bonus, draws[1254].prizes[1]], [[4, 14, 16, 23, 31, 45], 27, 65162676]);
  assert.equal(data.drawDate(1255), '2026-12-19');
});

test('회차: 토요일 20시에 다음 회차로 넘어간다', () => {
  assert.equal(data.purchaseRound(Date.parse('2026-12-25T12:00:00+09:00')), 1256);
  assert.equal(data.purchaseRound(Date.parse('2026-12-26T19:59:59+09:00')), 1256);
  assert.equal(data.purchaseRound(Date.parse('2026-12-26T20:00:00+09:00')), 1257);
  assert.equal(data.kstStamp(Date.parse('2026-12-31T23:30:00Z')), '2027-01-01 08:30');
  assert.equal(data.nextResultAt(upTo1255), Date.parse('2026-12-26T21:15:00+09:00'));
  assert.equal(expectedRound(Date.parse('2026-12-26T20:44:00+09:00')), 1255);
  assert.equal(expectedRound(Date.parse('2026-12-26T20:46:00+09:00')), 1256);
});

test('필터 판정이 조건의 뜻과 같다 (무작위 20만 조합)', () => {
  for (let i = 0; i < 200000; i++) {
    const t = randomTicket();
    assert.equal(core.isExtreme(t), slowExtreme(t), t);
    assert.equal(core.isPopular(t), slowPopular(t), t);
  }
});

test('추첨: 여러 설정을 섞어도 조건을 모두 지킨다', () => {
  let made = 0;
  for (let i = 0; i < 3000; i++) {
    const mine = Array.from({ length: rand(3) }, randomTicket).filter((t, k, a) => a.findIndex((x) => String(x) === String(t)) === k);
    const fixed = randomTicket().slice(0, rand(3));
    const o = {
      games: Math.max(1 + rand(5), mine.length), overlap: ['none', 'mine', 'random'][rand(3)], mine, fixed,
      excluded: randomTicket().slice(0, rand(6)).filter((n) => !fixed.includes(n)),
      low: rand(2) ? low : null, past: rand(2) ? past : null, noExtreme: !!rand(2), noPopular: !!rand(2),
    };
    let tickets;
    try { tickets = core.draw(o); } catch (e) { assert.ok(e instanceof core.DrawError, e.stack); continue; }
    assertValid(o, tickets);
    made++;
    const k = mine.length + rand(o.games - mine.length || 1);
    if (k >= o.games) continue;
    try {
      const next = core.reroll(o, tickets, k);
      assertValid(o, next);
      next.forEach((t, j) => (j === k ? assert.notDeepEqual(t, tickets[j]) : assert.deepEqual(t, tickets[j])));
    } catch (e) { assert.ok(e instanceof core.DrawError, e.stack); }
  }
  assert.ok(made > 2000, `성공 ${made}`);
});

test('추첨이 고르다: 옵션을 끄면 번호마다 나오는 횟수가 같다', () => {
  const o = { ...base, games: 1, overlap: 'random', low: null, past: null, noExtreme: false, noPopular: false };
  const f = new Array(46).fill(0);
  const n = 60000;
  for (let i = 0; i < n; i++) core.draw(o)[0].forEach((v) => f[v]++);
  const exp = (n * 6) / 45;
  const chi = f.slice(1).reduce((s, v) => s + (v - exp) ** 2 / exp, 0);
  assert.ok(chi < 90, `카이제곱 ${chi}`); // 공정할 때 이 값을 넘을 확률은 1만분의 1보다 작다.
});

test('기본 설정으로는 늘 뽑힌다', () => {
  for (const mine of [[], [MINE]]) for (let i = 0; i < 500; i++) assertValid({ ...base, mine }, core.draw({ ...base, mine }));
});

test('조건 충돌: 금방 멈추고, 제안한 방법은 실제로 통한다', () => {
  const some = (n, from = 1) => Array.from({ length: n }, (_, i) => from + i);
  const hard = [
    { ...base, mine: [MINE], excluded: some(16) }, // 번호가 모자람
    { ...base, excluded: low }, // 섞을 저출현 번호가 없음
    { ...base, fixed: low.slice(0, 3) }, // 고정 번호가 이미 저출현 3개
    { ...base, fixed: [1, 2, 3] }, // 3연번을 고정하고 쏠림을 제외
    { ...base, excluded: some(14, 32) }, // 31 이하만 남기고 인기 패턴을 피함
    { ...base, fixed: MINE, games: 2 },
    { ...base, excluded: some(40) },
    { ...base, fixed: [1, 2, 3], excluded: [...some(14, 32), ...low.filter((n) => n > 3 && n < 32)] }, // 여러 조건이 한꺼번에 막힘
  ];
  for (const o of hard) {
    const start = performance.now();
    assert.throws(() => core.draw(o), core.DrawError);
    const ways = core.relaxations(o, core.draw);
    const ms = performance.now() - start;
    assert.ok(ways.length > 0);
    for (const w of ways) assertValid(w.apply(o), core.draw(w.apply(o)));
    assert.ok(ms < 1500, `${ms}ms`);
  }
});

test('확률: 전수 계산과 같다', () => {
  const brute = (tickets) => {
    const mask = tickets.map((t) => t.reduce((s, n) => s + 2 ** (n - 1), 0));
    const lo = mask.map((m) => m % 2 ** 23), hi = mask.map((m) => Math.floor(m / 2 ** 23));
    const bits = new Uint8Array(1 << 23);
    for (let i = 1; i < bits.length; i++) bits[i] = bits[i >> 1] + (i & 1);
    let win = 0;
    for (let a = 0; a < 45; a++) for (let b = a + 1; b < 45; b++) for (let c = b + 1; c < 45; c++)
      for (let d = c + 1; d < 45; d++) for (let e = d + 1; e < 45; e++) for (let f = e + 1; f < 45; f++) {
        let l = 0, h = 0;
        for (const n of [a, b, c, d, e, f]) if (n < 23) l |= 1 << n; else h |= 1 << (n - 23);
        for (let g = 0; g < lo.length; g++) if (bits[lo[g] & l] + bits[hi[g] & h] >= 3) { win++; break; }
      }
    return win;
  };
  assert.equal(core.countAnyPrize([MINE]), 194130);
  const overlapping = [[1, 2, 3, 10, 20, 30], [1, 2, 4, 11, 21, 31], [3, 4, 5, 10, 21, 40], [1, 5, 20, 31, 40, 45]];
  assert.equal(core.countAnyPrize(overlapping), brute(overlapping));
  for (let g = 1; g <= 5; g++) {
    const t = core.draw({ ...base, games: g });
    assert.ok(Math.abs((100 * core.countAnyPrize(t)) / core.TOTAL - core.disjointPercent(g)) < 1e-9);
  }
  assert.equal(core.disjointPercent(5).toFixed(2), '11.87');
});

test('등수', () => {
  const win = [1, 2, 3, 4, 5, 6];
  const cases = [[win, 1], [[1, 2, 3, 4, 5, 7], 2], [[1, 2, 3, 4, 5, 8], 3], [[1, 2, 3, 4, 7, 8], 4], [[1, 2, 3, 7, 8, 9], 5], [[1, 2, 7, 8, 9, 10], 0]];
  for (const [t, r] of cases) assert.equal(core.rankOf(t, win, 7), r);
});

test('한 줄 요약', () => {
  const s = core.summarize([3, 12, 23, 28, 37, 39], low);
  assert.deepEqual([s.sum, s.odd, s.even, s.low], [142, 4, 2, [3, 12, 37]]);
});

test('분석: PC 프로그램과 같은 결론', () => {
  assert.deepEqual(low, [3, 5, 7, 12, 17, 21, 26, 30, 37, 40]);
  const expected = { 0: [0.887, 0.322, 0.404, 0.314, 0.870], 100: [0.943, 0.582, 0.472, 0.144, 0.849] };
  for (const [recent, ps] of Object.entries(expected)) {
    const r = analysis.analyze(upTo1255, Number(recent), 4000);
    r.findings.forEach((f, i) => assert.ok(Math.abs(f.p - ps[i]) < 0.04, `${recent} ${f.question} ${f.p} / ${ps[i]}`));
    assert.equal(r.suspicious, false);
  }
  const rigged = upTo1255.map((d, i) => (i % 5 ? d : { ...d, nums: [7, ...d.nums.filter((n) => n !== 7)].slice(0, 6).sort((a, b) => a - b) }));
  assert.equal(analysis.analyze(rigged, 0, 1000).suspicious, true);
});

test('저장: 처음에는 내 번호가 없고, 망가진 값은 걸러 낸다', () => {
  memory.clear();
  assert.deepEqual(store.loadSettings().myLines, []);
  store.saveSettings({ ...store.defaultSettings(), myLines: [MINE], games: 3 });
  assert.deepEqual([store.loadSettings().myLines, store.loadSettings().games], [[MINE], 3]);
  memory.set(store.KEYS.SETTINGS, JSON.stringify({ games: 99, myLines: [[1, 1, 2, 3, 4, 5], MINE, 'x'], fixed: [50], overlap: 'mine' }));
  const s = store.loadSettings();
  assert.deepEqual([s.games, s.myLines, s.fixed, s.overlap], [5, [MINE], [], 'mine']);
  memory.set(store.KEYS.SETTINGS, '{깨짐');
  assert.deepEqual(store.loadSettings(), store.defaultSettings());
  memory.set(store.KEYS.RECORDS, '[{"round":1}]');
  assert.deepEqual(store.loadRecords(), { records: [], broken: true });
  assert.ok([...memory.keys()].some((k) => k.includes('.broken-')), '원래 내용을 남겨 둔다');
});

test('가계부', () => {
  const [a, b, c] = draws[1254].nums;
  const fifth = [a, b, c, 5, 6, 7];
  const rec = (round, bought, tickets) => ({ id: `${round}${bought}`, round, savedAt: '2026-12-19 10:00', bought, tickets });
  const l = store.ledger([rec(1255, true, [fifth, [1, 2, 3, 5, 6, 7]]), rec(1255, false, [draws[1254].nums]), rec(9999, true, [fifth])], draws);
  assert.deepEqual([l.games, l.settled, l.won, l.spent, l.rate, l.ranks[5], l.ranks[1]], [3, 2, 5000, 3000, 250, 1, 0]);
});

test('갱신: 새 회차를 붙이고, 기존 번호와 다르면 멈춘다', () => {
  const rows = json.draws.slice(0, 1255);
  const official = (no, nums, prizes, ymd) => ({ data: { list: [{ ltEpsd: no, ltRflYmd: ymd, ...Object.fromEntries(nums.map((n, i) => [`tm${i + 1}WnNo`, n])), bnsWnNo: 9, ...Object.fromEntries(prizes.map((p, i) => [`rnk${i + 1}WnAmt`, p])) }] } });
  const first = merge(rows, fromOfficial(official(1256, [6, 5, 4, 3, 2, 1], [0, 0, 0, 0, 0], '20261226')));
  assert.deepEqual(first[1255], [1256, 1, 2, 3, 4, 5, 6, 9, 0, 0, 0, 0, 0]);
  const filled = merge(first, fromOfficial(official(1256, [1, 2, 3, 4, 5, 6], [9, 8, 7, 50000, 5000], '20261226')));
  assert.deepEqual(filled[1255].slice(8), [9, 8, 7, 50000, 5000]);
  assert.throws(() => merge(first, fromOfficial(official(1256, [1, 2, 3, 4, 5, 7], [9, 8, 7, 1, 1], '20261226'))), /달라요/);
  assert.throws(() => merge(rows, fromOfficial(official(1257, [1, 2, 3, 4, 5, 6], [9, 8, 7, 1, 1], '20270102'))));
  assert.throws(() => merge(rows, fromOfficial(official(1256, [1, 2, 3, 4, 5, 46], [9, 8, 7, 1, 1], '20261226'))));
  const mirror = [{ draw_no: 1256, numbers: [1, 2, 3, 4, 5, 6], bonus_no: 9, date: '2026-12-26T00:00:00Z', divisions: [{}, { prize: 8 }] }];
  assert.deepEqual(merge(rows, fromMirror(mirror))[1255].slice(7), [9, 0, 8, 0, 0, 0]);
});
