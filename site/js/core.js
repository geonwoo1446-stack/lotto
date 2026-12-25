// 번호 추첨, 조합 필터, 확률 계산. 화면과 무관한 순수 로직이다.

export const MAX = 45;
export const PICK = 6;
export const TOTAL = 8145060; // 45개 중 6개를 고르는 경우의 수
export const MAX_TRIES = 20000; // 이만큼 뽑아도 조건에 맞지 않으면 멈추고 알려 준다.
const TRIES_PER_GAME = 500; // 앞 게임 때문에 막혔을 수 있으니, 이만큼 실패하면 세트를 처음부터 다시 뽑는다.

// ---- 난수: 브라우저의 암호학적 난수. 나머지 연산 편향이 없도록 범위를 벗어난 값은 버린다.

const pool32 = new Uint32Array(1024);
let used32 = pool32.length;

export function randomInt(max) {
  const limit = 4294967296 - (4294967296 % max);
  for (;;) {
    if (used32 === pool32.length) {
      crypto.getRandomValues(pool32);
      used32 = 0;
    }
    const v = pool32[used32++];
    if (v < limit) return v % max;
  }
}

// 목록에서 서로 다른 count개를 고르게 뽑는다. 목록의 순서는 바뀐다.
function take(list, count) {
  for (let i = 0; i < count; i++) {
    const j = i + randomInt(list.length - i);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list.slice(0, count);
}

const ascending = (a, b) => a - b;
export const ticketKey = (t) => t.join(',');

// ---- 조합 필터 (t는 오름차순)

// 이웃한 번호의 간격이 일정하게 이어지는 가장 긴 길이. gap을 주면 그 간격만 본다.
function sameGapRun(t, gap) {
  let best = 1;
  let run = 1;
  for (let i = 1; i < t.length; i++) {
    const d = t[i] - t[i - 1];
    if (gap) run = d === gap ? run + 1 : 1;
    else run = i > 1 && d === t[i - 1] - t[i - 2] ? run + 1 : 2;
    best = Math.max(best, run);
  }
  return best;
}

/** 홀짝 6:0·0:6, 총합 100~175 밖, 3연번 이상 */
export function isExtreme(t) {
  const odd = t.filter((n) => n % 2).length;
  const sum = t.reduce((a, b) => a + b, 0);
  return odd === 0 || odd === t.length || sum < 100 || sum > 175 || sameGapRun(t, 1) >= 3;
}

/** 6개 모두 31 이하(생일 숫자)이거나, 같은 간격으로 이어지는 번호가 4개 이상 */
export function isPopular(t) {
  return t[t.length - 1] <= 31 || sameGapRun(t) >= 4;
}

/** 한 줄 요약에 쓰는 값: 합, 홀짝, 저출현 번호 */
export function summarize(t, low) {
  const odd = t.filter((n) => n % 2).length;
  return { sum: t.reduce((a, b) => a + b, 0), odd, even: t.length - odd, low: t.filter((n) => low.includes(n)) };
}

// ---- 추첨

/**
 * 추첨 옵션
 *  games      전체 게임 수(1~5). 내 번호도 여기에 포함된다.
 *  overlap    'none' 모든 게임이 서로 다르게 | 'mine' 내 번호와만 다르게 | 'random' 따지지 않음
 *  mine       그대로 들어가는 내 번호들. 필터를 적용하지 않는다.
 *  fixed, excluded  고정·제외 번호
 *  low        저출현 번호 목록. 있으면 게임마다 1~2개를 섞는다.
 *  past       역대 1등 조합의 ticketKey Set. 있으면 똑같은 조합을 뺀다.
 *  noExtreme, noPopular  필터
 */
export class DrawError extends Error {}

const REASONS = ['서로 다른 조합', '저출현 번호 섞기', '역대 1등 번호 제외', '극단적 쏠림 제외', '인기 패턴 피하기'];

function blockedBy(o, others, t) {
  const key = ticketKey(t);
  if (others.some((x) => ticketKey(x) === key)) return 0;
  if (o.low) {
    const c = t.filter((n) => o.low.includes(n)).length;
    if (c < 1 || c > 2) return 1;
  }
  if (o.past && o.past.has(key)) return 2;
  if (o.noExtreme && isExtreme(t)) return 3;
  if (o.noPopular && isPopular(t)) return 4;
  return -1;
}

function gaveUp(blocked) {
  const worst = REASONS[blocked.indexOf(Math.max(...blocked))];
  return new DrawError(`${MAX_TRIES.toLocaleString('ko-KR')}번을 뽑아도 조건에 맞는 조합을 찾지 못해 멈췄어요. ‘${worst}’ 조건에 가장 많이 걸렸어요.`);
}

// 뽑아 보지 않아도 불가능한 것이 분명한 경우를 먼저 가려, 이유를 정확히 알려 준다.
// avoid: 겹치면 안 되는 번호, games: 새로 뽑을 게임 수, apart: 그 게임들끼리도 달라야 하는지
function checkPossible(o, pool, need, avoid, games, apart) {
  if (o.fixed.length > PICK) throw new DrawError('고정 번호는 6개까지만 고를 수 있어요.');
  if (pool.length < need) throw new DrawError('제외한 번호가 너무 많아서 6개를 채울 수 없어요.');
  if (need === 0 && games > 1) throw new DrawError('번호 6개를 모두 고정하면 게임마다 번호가 똑같아져요.');
  const free = pool.filter((n) => !avoid.has(n));
  const wanted = apart ? need * games : need;
  if (free.length < wanted) {
    throw new DrawError(`번호가 겹치지 않게 ${games}게임을 새로 뽑으려면 번호 ${wanted}개가 필요한데, 지금은 ${free.length}개만 남았어요.`);
  }
  if (o.low) {
    const fixedLow = o.fixed.filter((n) => o.low.includes(n)).length;
    if (fixedLow > 2) throw new DrawError('고정 번호에 저출현 번호가 3개 이상 들어 있어서, 게임마다 1~2개만 섞는 조건을 지킬 수 없어요.');
    const freeLow = free.filter((n) => o.low.includes(n)).length;
    const wantedLow = fixedLow > 0 ? 0 : apart ? games : 1;
    if (freeLow < wantedLow) {
      throw new DrawError(`게임마다 저출현 번호를 1개 이상 섞으려면 ${wantedLow}개가 필요한데, 지금은 ${freeLow}개만 남았어요.`);
    }
  }
}

const poolOf = (o) => {
  const out = [];
  for (let n = 1; n <= MAX; n++) if (!o.fixed.includes(n) && !o.excluded.includes(n)) out.push(n);
  return out;
};

/** 내 번호를 앞에 두고 나머지 게임을 새로 뽑는다. 불가능하면 DrawError. */
export function draw(o) {
  const games = o.games - o.mine.length;
  if (games < 0) throw new DrawError('내 번호가 게임 수보다 많아요.');
  if (games === 0) return o.mine.map((t) => [...t]);

  const pool = poolOf(o);
  const need = PICK - o.fixed.length;
  const mineNums = new Set(o.overlap === 'random' ? [] : o.mine.flat());
  checkPossible(o, pool, need, mineNums, games, o.overlap === 'none');

  const blocked = REASONS.map(() => 0);
  let tries = 0;
  while (tries < MAX_TRIES) {
    const set = o.mine.map((t) => [...t]);
    const avoid = new Set(mineNums);
    while (set.length < o.games) {
      const free = pool.filter((n) => !avoid.has(n));
      let ticket = null;
      for (let i = 0; i < TRIES_PER_GAME && tries < MAX_TRIES && !ticket; i++) {
        tries++;
        const t = [...o.fixed, ...take(free, need)].sort(ascending);
        const why = blockedBy(o, set, t);
        if (why < 0) ticket = t;
        else blocked[why]++;
      }
      if (!ticket) break;
      set.push(ticket);
      if (o.overlap === 'none') ticket.forEach((n) => avoid.add(n));
    }
    if (set.length === o.games) return set;
  }
  throw gaveUp(blocked);
}

/** 한 게임만 다시 뽑는다. 나머지 게임과 지금 설정(겹침, 저출현, 필터)은 그대로 지킨다. */
export function reroll(o, tickets, index) {
  const others = tickets.filter((_, i) => i !== index);
  const pool = poolOf(o);
  const need = PICK - o.fixed.length;
  const avoid = new Set(o.overlap === 'none' ? others.flat() : o.overlap === 'mine' ? o.mine.flat() : []);
  checkPossible(o, pool, need, avoid, 1, false);

  const free = pool.filter((n) => !avoid.has(n));
  const blocked = REASONS.map(() => 0);
  for (let i = 0; i < MAX_TRIES; i++) {
    const t = [...o.fixed, ...take(free, need)].sort(ascending);
    const why = blockedBy(o, tickets, t); // 지금 번호와도 달라야 한다.
    if (why < 0) return tickets.map((x, k) => (k === index ? t : x));
    blocked[why]++;
  }
  throw gaveUp(blocked);
}

// ---- 조건 완화: 하나만 풀었을 때 실제로 뽑히는 것만 골라 제안한다.

const RELAX = [
  { id: 'low', label: '저출현 번호 섞기 끄기', when: (o) => o.low, apply: (o) => ({ ...o, low: null }) },
  { id: 'extreme', label: '극단적 쏠림 제외 끄기', when: (o) => o.noExtreme, apply: (o) => ({ ...o, noExtreme: false }) },
  { id: 'popular', label: '인기 패턴 피하기 끄기', when: (o) => o.noPopular, apply: (o) => ({ ...o, noPopular: false }) },
  { id: 'past', label: '역대 1등 번호 제외 끄기', when: (o) => o.past, apply: (o) => ({ ...o, past: null }) },
  { id: 'overlapMine', label: 'A게임(내 번호)과만 겹치지 않게 바꾸기', when: (o) => o.overlap === 'none' && o.mine.length > 0, apply: (o) => ({ ...o, overlap: 'mine' }) },
  { id: 'overlapRandom', label: '게임끼리 번호 겹침 허용하기', when: (o) => o.overlap !== 'random', apply: (o) => ({ ...o, overlap: 'random' }) },
  { id: 'excluded', label: '제외 번호 모두 풀기', when: (o) => o.excluded.length > 0, apply: (o) => ({ ...o, excluded: [] }) },
  { id: 'fixed', label: '고정 번호 모두 풀기', when: (o) => o.fixed.length > 0, apply: (o) => ({ ...o, fixed: [] }) },
];
const RELAX_ALL = {
  id: 'all',
  label: '고정·제외 번호와 조건 모두 풀기',
  apply: (o) => ({ ...o, low: null, past: null, noExtreme: false, noPopular: false, overlap: 'random', excluded: [], fixed: [] }),
};

export function relaxations(o, attempt) {
  const works = RELAX.filter((r) => {
    if (!r.when(o)) return false;
    try {
      attempt(r.apply(o));
      return true;
    } catch (e) {
      if (e instanceof DrawError) return false;
      throw e;
    }
  });
  return works.length ? works : [RELAX_ALL];
}

// ---- 확률

export function combinations(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return Math.round(r);
}

/**
 * 한 게임이라도 5등 이상(3개 이상 일치)인 추첨 결과가 814만 가지 중 몇 가지인지 정확히 센다.
 * 번호를 하나씩 보면서 "지금까지 뽑힌 개수 × 게임별 맞은 개수(3에서 멈춤)"마다 경우의 수를 쌓는다.
 */
export function countAnyPrize(tickets) {
  const g = tickets.length;
  const states = 4 ** g;
  const dp = Array.from({ length: PICK + 1 }, () => new Float64Array(states));
  dp[0][0] = 1;
  const numbers = [...new Set(tickets.flat())];
  for (const n of numbers) {
    const inGame = tickets.map((t) => t.includes(n));
    for (let p = PICK - 1; p >= 0; p--) {
      const from = dp[p];
      const to = dp[p + 1];
      for (let s = 0; s < states; s++) {
        if (from[s] === 0) continue;
        let next = s;
        for (let i = 0; i < g; i++) if (inGame[i] && ((s >> (2 * i)) & 3) < 3) next += 1 << (2 * i);
        to[next] += from[s];
      }
    }
  }
  const outside = MAX - numbers.length;
  let total = 0;
  for (let p = 0; p <= PICK; p++) {
    const fill = combinations(outside, PICK - p);
    if (!fill) continue;
    for (let s = 0; s < states; s++) {
      if (dp[p][s] === 0) continue;
      let win = false;
      for (let i = 0; i < g; i++) if (((s >> (2 * i)) & 3) === 3) win = true;
      if (win) total += dp[p][s] * fill;
    }
  }
  return total;
}

/** 겹치는 번호가 하나도 없는 games게임에서 한 게임이라도 5등 이상일 확률(%) */
export function disjointPercent(games) {
  return (100 * (games * 194130 - ((games * (games - 1)) / 2) * 400)) / TOTAL;
}

/** 이 설정으로 뽑을 때의 평균 확률(%). 비겹침은 어떤 번호가 나와도 같으므로 한 번이면 된다. */
export function estimatePercent(o, samples) {
  const n = o.overlap === 'none' || o.games === 1 || o.games === o.mine.length ? 1 : samples;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += countAnyPrize(draw(o));
  return { percent: (100 * sum) / n / TOTAL, exact: n === 1 };
}

/** 1~5등. 낙첨이면 0. */
export function rankOf(ticket, win, bonus) {
  const hit = ticket.filter((n) => win.includes(n)).length;
  if (hit === 6) return 1;
  if (hit === 5) return ticket.includes(bonus) ? 2 : 3;
  if (hit === 4) return 4;
  if (hit === 3) return 5;
  return 0;
}
