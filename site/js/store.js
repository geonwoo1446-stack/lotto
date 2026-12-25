// 내 번호, 기록, 설정을 이 폰의 브라우저(localStorage)에만 저장한다. 서버로는 아무것도 보내지 않는다.
import { PICK, rankOf } from './core.js';

const SETTINGS = 'lotto.settings.v1';
const RECORDS = 'lotto.records.v1';
const DRAFT = 'lotto.draft.v1';
export const KEYS = { SETTINGS, RECORDS, DRAFT };
export const MAX_LINES = 5;
export const PRICE = 1000;

export const defaultSettings = () => ({
  games: 5,
  overlap: 'none',
  fixed: [],
  excluded: [],
  myLines: [], // 처음에는 비어 있다. 각자 자기 번호를 등록한다.
  includeMine: true,
  useLow: true,
  skipPast: true,
  noExtreme: true,
  noPopular: true,
  filtersOpen: false,
  hideInstall: false,
});

const isNumbers = (a) => Array.isArray(a) && new Set(a).size === a.length && a.every((n) => Number.isInteger(n) && n >= 1 && n <= 45);
export const isTicket = (t) => isNumbers(t) && t.length === PICK;
const sorted = (t) => [...t].sort((a, b) => a - b);

function read(key) {
  const text = localStorage.getItem(key);
  return text === null ? null : JSON.parse(text);
}

export function loadSettings() {
  const base = defaultSettings();
  let s;
  try { s = read(SETTINGS); } catch { return base; }
  if (!s || typeof s !== 'object') return base;
  // 값마다 따로 확인해서, 하나가 잘못돼도 나머지 설정은 살린다.
  const out = { ...base };
  if ([1, 2, 3, 4, 5].includes(s.games)) out.games = s.games;
  if (['none', 'mine', 'random'].includes(s.overlap)) out.overlap = s.overlap;
  if (isNumbers(s.fixed) && s.fixed.length <= PICK) out.fixed = s.fixed;
  if (isNumbers(s.excluded)) out.excluded = s.excluded.filter((n) => !out.fixed.includes(n));
  if (Array.isArray(s.myLines)) out.myLines = s.myLines.filter(isTicket).slice(0, MAX_LINES).map(sorted);
  for (const k of ['includeMine', 'useLow', 'skipPast', 'noExtreme', 'noPopular', 'filtersOpen', 'hideInstall']) {
    if (typeof s[k] === 'boolean') out[k] = s[k];
  }
  return out;
}

export const saveSettings = (s) => localStorage.setItem(SETTINGS, JSON.stringify(s));

const isTickets = (a) => Array.isArray(a) && a.length >= 1 && a.length <= 5 && a.every(isTicket);
const isRecord = (r) => r && Number.isInteger(r.round) && r.round >= 1 && typeof r.savedAt === 'string'
  && typeof r.bought === 'boolean' && typeof r.id === 'string' && isTickets(r.tickets);

/** 기록을 읽는다. 읽을 수 없으면 덮어써서 잃지 않도록 다른 이름으로 옮겨 두고 빈 목록에서 시작한다. */
export function loadRecords() {
  const text = localStorage.getItem(RECORDS);
  if (text === null) return { records: [], broken: false };
  try {
    const list = JSON.parse(text);
    if (!Array.isArray(list) || !list.every(isRecord)) throw new Error('형식이 달라요.');
    return { records: list, broken: false };
  } catch {
    localStorage.setItem(`${RECORDS}.broken-${Date.now()}`, text);
    localStorage.removeItem(RECORDS);
    return { records: [], broken: true };
  }
}

export const saveRecords = (list) => localStorage.setItem(RECORDS, JSON.stringify(list));

/** 아직 저장하지 않은 번호. 폰이 앱을 닫았다 다시 열어도 화면에 남아 있게 한다. */
export function loadDraft() {
  try {
    const d = read(DRAFT);
    return d && isTickets(d.tickets) && Number.isInteger(d.mine) && d.mine >= 0 && d.mine <= d.tickets.length ? d : null;
  } catch { return null; }
}
export const saveDraft = (d) => (d ? localStorage.setItem(DRAFT, JSON.stringify(d)) : localStorage.removeItem(DRAFT));

/** 구매한 기록의 투자금과 당첨금 합계. 회수율은 추첨이 끝난 게임만으로 계산한다. */
export function ledger(records, draws) {
  const l = { games: 0, settled: 0, won: 0, ranks: [0, 0, 0, 0, 0, 0], waiting: false };
  for (const r of records) {
    if (!r.bought) continue;
    l.games += r.tickets.length;
    const d = draws[r.round - 1];
    if (!d) continue;
    l.settled += r.tickets.length;
    for (const t of r.tickets) {
      const rank = rankOf(t, d.nums, d.bonus);
      if (!rank) continue;
      l.ranks[rank]++;
      l.won += d.prizes[rank - 1];
      if (!d.prizes[rank - 1]) l.waiting = true;
    }
  }
  l.spent = l.games * PRICE;
  l.settledSpent = l.settled * PRICE;
  l.rate = l.settled ? (100 * l.won) / l.settledSpent : null;
  return l;
}
