// 당첨번호 데이터와 회차·날짜 계산. 시각은 모두 한국 시간(UTC+9) 기준이다.

const DAY = 86400000;
const KST = 9 * 3600000;
const FIRST_DAY = Date.UTC(2002, 11, 7) / DAY; // 1회 추첨일. 이후 매주 토요일에 한 번도 거르지 않았다.

export const drawDay = (round) => FIRST_DAY + 7 * (round - 1);

export function drawDate(round) {
  return new Date(drawDay(round) * DAY).toISOString().slice(0, 10);
}

/** '2026-12-26' → '12월 26일' */
export function shortDate(iso) {
  return `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
}

/** 그 시각에 사면 몇 회차인지. 토요일 20시에 판매가 끝나므로 그 뒤는 다음 회차다. */
export function purchaseRound(now = Date.now()) {
  const day = Math.floor((now + KST + 4 * 3600000) / DAY);
  return Math.ceil((day - FIRST_DAY) / 7) + 1;
}

/** 저장 시각 표시용 '2026-12-25 09:02' */
export function kstStamp(now = Date.now()) {
  return new Date(now + KST).toISOString().slice(0, 16).replace('T', ' ');
}

/** 다음 회차가 사이트에 올라와 있을 시각: 토요일 21:10 자동 갱신이 끝난 뒤 */
export function nextResultAt(draws) {
  return drawDay(draws.length + 1) * DAY - KST + (21 * 60 + 15) * 60000;
}

/** 2·3등 당첨자는 늘 있으므로, 금액이 0이면 아직 집계 전이다. */
export const prizesReady = (d) => d.prizes[1] > 0 && d.prizes[2] > 0;

/**
 * lotto_data.json의 한 회차: [회차, 번호 6개, 보너스, 1~5등 1인당 당첨금]
 * 잘못된 데이터가 섞이면 채점이 틀어지므로 읽을 때마다 전부 확인한다.
 */
export function parseData(json) {
  if (!json || !Array.isArray(json.draws) || json.draws.length === 0) throw new Error('당첨번호 데이터 형식이 달라요.');
  return json.draws.map((r, i) => {
    const nums = r.slice(1, 7);
    const bonus = r[7];
    const all = [...nums, bonus];
    const ok = r.length === 13 && r[0] === i + 1
      && all.every((n) => Number.isInteger(n) && n >= 1 && n <= 45) && new Set(all).size === 7
      && nums.every((n, k) => k === 0 || n > nums[k - 1])
      && r.slice(8).every((p) => Number.isSafeInteger(p) && p >= 0);
    if (!ok) throw new Error(`${i + 1}회 데이터가 올바르지 않아요.`);
    return { no: r[0], nums, bonus, prizes: r.slice(8) };
  });
}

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
