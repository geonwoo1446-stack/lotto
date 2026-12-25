// 조작 분석: 실제 기록의 치우침을, 완전히 공정한 추첨을 수천 번 흉내 낸 결과와 비교한다(몬테카를로 검정).
import { combinations, TOTAL } from './core.js';

export const SUSPICIOUS = 0.01; // 다섯 가지를 한꺼번에 보므로 기준을 0.05/5로 낮춘다(본페로니 보정).
const HOT_WINDOW = 50;

/** 최근 window회에서 가장 적게 나온 take개. 횟수가 같으면 더 오래 안 나온 번호가 먼저다. */
export function lowNumbers(draws, window, take) {
  const freq = new Array(46).fill(0);
  const last = new Array(46).fill(0);
  draws.slice(-window).forEach((d) => d.nums.forEach((n) => freq[n]++));
  draws.forEach((d) => d.nums.forEach((n) => (last[n] = d.no)));
  return Array.from({ length: 45 }, (_, i) => i + 1)
    .sort((a, b) => freq[a] - freq[b] || last[a] - last[b] || a - b)
    .slice(0, take)
    .sort((a, b) => a - b);
}

export function frequency(draws) {
  const freq = new Array(46).fill(0);
  draws.forEach((d) => d.nums.forEach((n) => freq[n]++));
  return freq;
}

// 45개 중 표시된 marked개가 6개 안에 k개 들어올 확률. 마지막 칸은 top개 이상을 모두 합친다.
function hyper(marked, top) {
  const p = new Array(top + 1).fill(0);
  for (let k = 0; k <= 6; k++) p[Math.min(k, top)] += (combinations(marked, k) * combinations(45 - marked, 6 - k)) / TOTAL;
  return p;
}
const P_OVERLAP = hyper(6, 3);
const P_ODD = hyper(23, 6);
const P_RUN = 1 - combinations(40, 6) / TOTAL;

function gof(seen, p, n) {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += (seen[i] - n * p[i]) ** 2 / (n * p[i]);
  return s;
}

// 시드를 고정해 볼 때마다 같은 값이 나오게 한다.
function seeded(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 회차 n번을 훑어 통계량을 낸다. pick(i, seen)은 i번째 회차의 번호 6개를 row에 채운다.
function measure(n, targets, pick) {
  const freq = new Int32Array(47);
  const seen = new Int32Array(47).fill(-9); // 그 번호가 마지막으로 나온 회차
  const row = new Int32Array(6);
  const over = [0, 0, 0, 0];
  const odd = [0, 0, 0, 0, 0, 0, 0];
  let runs = 0, overlapSum = 0, oddSum = 0, blind = 0;
  for (let i = 0; i < n; i++) {
    let same = 0, odds = 0, low = 0, run = false;
    pick(i, row);
    for (let k = 0; k < 6; k++) {
      const v = row[k];
      if (seen[v] === i - 1) same++;
      seen[v] = i;
      freq[v]++;
      odds += v & 1;
      if (v <= 6) low++;
    }
    for (let k = 0; k < 6; k++) if (seen[row[k] + 1] === i) run = true;
    if (i > 0) { over[Math.min(same, 3)]++; overlapSum += same; }
    if (run) runs++;
    odd[odds]++;
    oddSum += odds;
    if (i < targets) blind += low; // 공정한 추첨이라면 어떤 6개를 골라도 적중 분포가 같다(1~6으로 대신).
  }
  const exp = (n * 6) / 45;
  let chi = 0;
  for (let v = 1; v <= 45; v++) chi += (freq[v] - exp) ** 2 / exp;
  return { chi, overlap: gof(over, P_OVERLAP, n - 1), runGap: Math.abs(runs - n * P_RUN), oddEven: gof(odd, P_ODD, n), runs, overlapSum, oddSum, blind, freq };
}

/** recent가 0이면 전체 회차를 본다. */
export function analyze(draws, recent, sims, seed = 645) {
  const start = recent === 0 ? 0 : Math.max(0, draws.length - recent);
  const n = draws.length - start;

  // 직전 50회에 가장 많이 나온 6개로 다음 회차를 맞혀 본다.
  const f = new Array(46).fill(0);
  let hits = 0, targets = 0;
  draws.forEach((d, i) => {
    if (i >= HOT_WINDOW) {
      if (i >= start) {
        const hot = Array.from({ length: 45 }, (_, k) => k + 1).sort((a, b) => f[b] - f[a] || a - b).slice(0, 6);
        hits += d.nums.filter((v) => hot.includes(v)).length;
        targets++;
      }
      draws[i - HOT_WINDOW].nums.forEach((v) => f[v]--);
    }
    d.nums.forEach((v) => f[v]++);
  });

  const real = measure(n, 0, (i, row) => { for (let k = 0; k < 6; k++) row[k] = draws[start + i].nums[k]; });
  const hotGap = Math.abs(hits - targets * 0.8);

  const rnd = seeded(seed);
  const drawn = new Int32Array(46);
  let stamp = 0;
  const fair = (i, row) => {
    stamp++;
    for (let k = 0; k < 6; ) {
      const v = 1 + Math.floor(rnd() * 45);
      if (drawn[v] !== stamp) { drawn[v] = stamp; row[k++] = v; }
    }
  };
  const ge = [0, 0, 0, 0, 0];
  const eps = 1e-9;
  for (let s = 0; s < sims; s++) {
    const m = measure(n, targets, fair);
    if (m.chi >= real.chi - eps) ge[0]++;
    if (m.overlap >= real.overlap - eps) ge[1]++;
    if (m.runGap >= real.runGap - eps) ge[2]++;
    if (m.oddEven >= real.oddEven - eps) ge[3]++;
    if (Math.abs(m.blind - targets * 0.8) >= hotGap - eps) ge[4]++;
  }

  const freq = Array.from(real.freq).slice(0, 46);
  const order = Array.from({ length: 45 }, (_, k) => k + 1).sort((a, b) => freq[b] - freq[a] || a - b);
  const [hi, lo] = [order[0], order[44]];
  const texts = [
    ['번호마다 고르게 나왔나?', `최다 ${hi}번 ${freq[hi]}회, 최소 ${lo}번 ${freq[lo]}회`],
    ['직전 회차 번호가 되풀이되나?', `회차마다 평균 ${(real.overlapSum / (n - 1)).toFixed(2)}개 겹침 (공정하면 0.80개)`],
    ['연속된 번호가 이상하게 많거나 적나?', `${((100 * real.runs) / n).toFixed(1)}%의 회차에서 나옴 (공정하면 ${(100 * P_RUN).toFixed(1)}%)`],
    ['홀수나 짝수로 치우치나?', `홀수가 평균 ${(real.oddSum / n).toFixed(2)}개 (공정하면 3.07개)`],
    ['자주 나온 번호를 고르면 더 맞나?', `최근 50회 인기 번호 6개로 평균 ${(hits / targets).toFixed(2)}개 적중 (아무거나 고르면 0.80개)`],
  ];
  const findings = texts.map(([question, detail], i) => ({ question, detail, p: (ge[i] + 1) / (sims + 1) }));
  return { draws: n, freq, findings, suspicious: findings.some((x) => x.p < SUSPICIOUS) };
}
