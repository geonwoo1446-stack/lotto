// 화면. 계산은 core·analysis, 저장은 store, 회차는 data가 맡는다.
import {
  PICK, TOTAL, DrawError, draw, reroll, relaxations, summarize, countAnyPrize, disjointPercent, rankOf, ticketKey,
} from './core.js';
import { SUSPICIOUS, lowNumbers, frequency } from './analysis.js';
import { parseData, purchaseRound, drawDate, shortDate, kstStamp, nextResultAt, prizesReady } from './data.js';
import * as store from './store.js';

const LOW_WINDOW = 50;
const LOW_COUNT = 10;
const SAMPLES = 200; // 평균 확률을 낼 때 뽑아 보는 횟수
const SIMULATIONS = 2000; // 조작 분석에서 흉내 내는 공정한 추첨 횟수
const CHECK_EVERY = 5 * 60000;
const SEEN = 'lotto.seen.v1'; // 결과를 알려 준 마지막 회차

const RELOAD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.3M20 4v5.3h-5.3"/></svg>';

const $ = (id) => document.getElementById(id);
const letter = (i) => 'ABCDE'[i];
const won = (n) => `${n.toLocaleString('ko-KR')}원`;
const percent = (p, digits) => `${p.toFixed(digits)}%`;

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'style') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

// ---- 상태

let settings = store.loadSettings();
let records = [];
let draws = [];
let low = [];
let past = new Set();
let result = null; // { tickets, mine: 앞쪽 내 번호 개수, saved: 저장된 기록 id }
let checking = null; // ‘맞춰 보기’로 고른 회차
let page = 'draw';

// ---- 알림

let toastTimer;
function toast(text) {
  const t = $('toast');
  (document.querySelector('dialog[open]') || document.body).append(t); // 팝업이 열려 있으면 그 위에 보이게 한다.
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

function keep(action) {
  try {
    action();
    return true;
  } catch {
    toast('이 폰에 저장하지 못했어요. 사생활 보호(시크릿) 모드인지, 저장 공간이 남아 있는지 확인해 주세요.');
    return false;
  }
}

// ---- 계산 전용 작업자

const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const waiting = new Map();
let jobId = 0;
worker.onmessage = ({ data }) => {
  const job = waiting.get(data.id);
  waiting.delete(data.id);
  if (data.error) job.reject(new Error(data.error));
  else job.resolve(data.result);
};
worker.onerror = () => {
  waiting.forEach((job) => job.reject(new Error('이 브라우저에서는 계산할 수 없어요. 브라우저를 최신 버전으로 업데이트해 주세요.')));
  waiting.clear();
};
function compute(job, input) {
  return new Promise((resolve, reject) => {
    const id = ++jobId;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, job, input });
  });
}

// ---- 설정

function change(patch) {
  settings = { ...settings, ...patch };
  keep(() => store.saveSettings(settings));
  showSettings();
  showEstimate();
}

const activeMine = () => (settings.includeMine ? settings.myLines : []);

function options() {
  const mine = activeMine();
  return {
    games: Math.max(settings.games, mine.length), // 내 번호는 빠뜨리지 않는다.
    overlap: settings.overlap,
    mine,
    fixed: settings.fixed,
    excluded: settings.excluded,
    low: settings.useLow ? low : null,
    past: settings.skipPast ? past : null,
    noExtreme: settings.noExtreme,
    noPopular: settings.noPopular,
  };
}

function cycle(n) {
  let { fixed, excluded } = settings;
  if (fixed.includes(n)) {
    fixed = fixed.filter((x) => x !== n);
    excluded = [...excluded, n];
  } else if (excluded.includes(n)) excluded = excluded.filter((x) => x !== n);
  else if (fixed.length >= PICK) {
    excluded = [...excluded, n];
    toast(`고정은 6개까지라서 ${n}번은 제외로 바꿨어요.`);
  } else fixed = [...fixed, n];
  const up = (a, b) => a - b;
  change({ fixed: [...fixed].sort(up), excluded: [...excluded].sort(up) });
}

const pickState = (n) => (settings.fixed.includes(n) ? 'fix' : settings.excluded.includes(n) ? 'out' : '');
const pickWord = { fix: ' 고정', out: ' 제외', '': '' };
const pickSummary = () => `고정 ${settings.fixed.join(' ') || '없음'} · 제외 ${settings.excluded.join(' ') || '없음'}`;

function showSettings() {
  const mine = activeMine();
  document.querySelector(`input[name=games][value="${settings.games}"]`).checked = true;
  document.querySelector(`input[name=overlap][value="${settings.overlap}"]`).checked = true;
  for (const id of ['useLow', 'skipPast', 'noExtreme', 'noPopular', 'includeMine']) $(id).checked = settings[id];

  $('overlapNote').textContent = {
    none: `${settings.fixed.length ? '고정 번호를 뺀 나머지 번호가' : '모든 게임의 번호가'} 서로 달라요. 5등 이상이 하나라도 될 확률이 가장 높은 방식이에요.`,
    mine: mine.length ? '내 번호만 피하고, 새로 뽑는 게임끼리는 겹칠 수 있어요.' : '지금은 내 번호를 넣지 않아서 완전 랜덤과 같아요.',
    random: '겹침을 따지지 않고 게임마다 따로 뽑아요.',
  }[settings.overlap];
  $('lowNote').textContent = low.length ? `적게 나온 ${LOW_COUNT}개(${low.join(' ')}) 중 1~2개를 게임마다 섞어요.` : '';
  const on = ['skipPast', 'noExtreme', 'noPopular'].filter((k) => settings[k]).length;
  $('filterSummary').textContent = `고급 필터 · ${on ? `${on}개 켜짐` : '모두 꺼짐'}`;
  $('filters').open = settings.filtersOpen;

  $('mineNote').textContent = settings.myLines.length ? '등록한 번호가 A게임부터 그대로 들어가요.' : '늘 사는 번호를 등록해 두면 A게임에 자동으로 들어가요.';
  $('mineRows').className = settings.includeMine ? '' : 'off';
  $('mineRows').replaceChildren(...settings.myLines.map((line) => h('div', { className: 'mine-row' },
    h('div', { className: 'balls small-balls' }, line.map((n) => ball(n))),
    h('div', { className: 'row-buttons' },
      h('button', { type: 'button', className: 'btn small', onclick: () => openLine(line), 'aria-label': `${line.join(' ')} 수정` }, '수정'),
      h('button', { type: 'button', className: 'btn small', onclick: () => change({ myLines: settings.myLines.filter((x) => x !== line) }), 'aria-label': `${line.join(' ')} 빼기` }, '빼기')))));
  $('addMine').hidden = settings.myLines.length >= store.MAX_LINES;
  $('addMine').textContent = settings.myLines.length ? '내 번호 더 등록' : '내 번호 등록';

  document.querySelectorAll('#pickGrid button').forEach((b, i) => {
    b.className = pickState(i + 1);
    b.setAttribute('aria-label', `${i + 1}${pickWord[pickState(i + 1)]}`);
  });
  $('pickNote').textContent = pickSummary();
  showPicksOnChart();
}

// ---- 내 번호 등록 창

let editing = null;
let picked = [];

function openLine(line) {
  editing = line;
  picked = line ? [...line] : [];
  $('lineTitle').textContent = line ? '내 번호 수정' : '내 번호 등록';
  showLine();
  $('lineDialog').showModal();
}

function showLine() {
  document.querySelectorAll('#linePad button').forEach((b, i) => {
    b.className = picked.includes(i + 1) ? 'on' : '';
    b.setAttribute('aria-pressed', picked.includes(i + 1));
  });
  $('lineCount').textContent = picked.length ? `${picked.join(' ')} · ${picked.length}/6개` : '번호 6개를 골라 주세요.';
  $('lineSave').disabled = picked.length !== PICK;
}

function pickForLine(n) {
  if (picked.includes(n)) picked = picked.filter((x) => x !== n);
  else if (picked.length < PICK) picked = [...picked, n].sort((a, b) => a - b);
  else toast('6개를 다 골랐어요. 바꾸려면 고른 번호를 먼저 눌러 빼 주세요.');
  showLine();
}

function saveLine() {
  const same = settings.myLines.some((l) => l !== editing && ticketKey(l) === ticketKey(picked));
  if (same) { toast('이미 등록한 번호예요.'); return; }
  const myLines = editing ? settings.myLines.map((l) => (l === editing ? picked : l)) : [...settings.myLines, picked];
  $('lineDialog').close();
  change({ myLines, includeMine: true, games: Math.max(settings.games, myLines.length) });
  navigator.storage?.persist?.(); // 폰이 공간을 정리할 때 내 번호를 지우지 않게 부탁한다.
  toast('이 폰에 내 번호를 저장했어요.');
}

// ---- 공과 결과

const ball = (n, dim, i) => h('span', { className: `ball b${Math.floor((n - 1) / 10)}${dim ? ' dim' : ''}`, style: i === undefined ? null : `--i:${i}` }, String(n));

const drawOf = (round) => draws[round - 1];
const savedRecord = () => records.find((r) => r.id === result?.saved);

function summaryText(t) {
  const s = summarize(t, low);
  return `합 ${s.sum} · 홀${s.odd}짝${s.even} · 저출현 ${s.low.join(', ') || '없음'}`;
}

const missed = (n, rank, d) => !d.nums.includes(n) && !(rank === 2 && n === d.bonus);
const rankText = (rank) => (rank ? `${rank}등` : '낙첨');

function rankSummary(ranks) {
  const hits = ranks.filter((r) => r > 0).sort();
  return [...new Set(hits)].map((r) => `${r}등 ${hits.filter((x) => x === r).length}게임`).join(', ') || '당첨 없음';
}

/** fresh: 새로 나온 게임 번호(애니메이션). 전부면 'all' */
function showResult(fresh) {
  const has = !!result;
  $('resultEmpty').hidden = has;
  $('resultButtons').hidden = !has;
  const rec = savedRecord();
  const d = checking || (rec && drawOf(rec.round)) || null;
  $('resultHead').textContent = !has ? '뽑은 번호'
    : checking ? `${checking.no}회와 맞춰 본 결과`
    : rec ? `저장한 번호 · ${rec.round}회${d ? ' 결과' : ''}` : '뽑은 번호';
  $('games').replaceChildren(...(has ? result.tickets.map((t, i) => {
    const rank = d && rankOf(t, d.nums, d.bonus);
    const mine = i < result.mine;
    return h('li', { className: fresh === 'all' || fresh === i ? 'fresh' : '' },
      h('span', { className: 'letter' }, letter(i)),
      h('div', { className: 'balls' }, t.map((n, k) => ball(n, d && missed(n, rank, d), k + (fresh === 'all' ? i * 2 : 0)))),
      d ? h('span', { className: `rank${rank ? ' hit' : ''}` }, rankText(rank))
        : mine ? h('span')
        : h('button', { type: 'button', className: 'reroll', 'aria-label': `${letter(i)}게임만 다시 뽑기`, onclick: () => rerollGame(i), innerHTML: RELOAD }),
      h('p', { className: 'sum' }, `${mine ? '내 번호 · ' : ''}${summaryText(t)}`));
  }) : []));
  // 지난 회차에 저장한 번호는 이번 회차 기록으로 다시 저장할 수 있다.
  $('saveButton').disabled = !!rec && rec.round === purchaseRound();
  $('saveButton').textContent = $('saveButton').disabled ? '저장됨' : '저장';
  $('checkButton').disabled = !has;
  $('uncheck').hidden = !checking;
}

function setResult(next, fresh) {
  result = next;
  checking = null;
  keep(() => store.saveDraft(next && !next.saved ? { tickets: next.tickets, mine: next.mine } : null));
  showResult(fresh);
  showActual();
}

function drawAll() {
  const o = options();
  try {
    const tickets = draw(o);
    if (o.games !== settings.games) change({ games: o.games });
    setResult({ tickets, mine: o.mine.length, saved: null }, 'all');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (o.games === o.mine.length) toast(`내 번호만으로 ${o.games}게임이 찼어요. 새로 뽑으려면 게임 수를 늘려 주세요.`);
  } catch (e) {
    if (!(e instanceof DrawError)) throw e;
    askRelax(e, o, draw, drawAll);
  }
}

function rerollGame(i) {
  const o = options();
  const { tickets, mine } = result;
  try {
    setResult({ tickets: reroll(o, tickets, i), mine, saved: null }, i);
  } catch (e) {
    if (!(e instanceof DrawError)) throw e;
    askRelax(e, o, (x) => reroll(x, tickets, i), () => rerollGame(i));
  }
}

// ---- 조건 충돌 안내: 실제로 해결되는 방법만 버튼으로 보여 준다.

const RELAX_SETTINGS = {
  low: { useLow: false }, extreme: { noExtreme: false }, popular: { noPopular: false }, past: { skipPast: false },
  overlapMine: { overlap: 'mine' }, overlapRandom: { overlap: 'random' }, excluded: { excluded: [] }, fixed: { fixed: [] },
  all: { useLow: false, noExtreme: false, noPopular: false, skipPast: false, overlap: 'random', excluded: [], fixed: [] },
};

function askRelax(error, o, attempt, again) {
  $('relaxWhy').textContent = error.message;
  $('relaxList').replaceChildren(...relaxations(o, attempt).map((r) => h('button', {
    type: 'button', className: 'btn solid', onclick: () => { $('relaxDialog').close(); change(RELAX_SETTINGS[r.id]); again(); },
  }, r.label)));
  $('relaxDialog').showModal();
}

// ---- 확률

let oddsTurn = 0;
let estimateTimer;
const estimates = new Map(); // 같은 설정이면 늘 같은 값을 보여 준다.

function showOdds(games, any, note, bad) {
  $('jackpot').textContent = `1 / ${Math.round(TOTAL / games).toLocaleString('ko-KR')}`;
  $('anyPrize').textContent = any;
  $('oddsNote').className = bad ? 'note bad' : 'note';
  $('oddsNote').textContent = bad ? note : `${note} 1등 확률은 어떤 번호나 옵션을 골라도 같고, 게임 수에만 비례해요.`;
}

/** 화면에 있는 번호를 정확히 계산한다. */
function showActual() {
  oddsTurn++;
  clearTimeout(estimateTimer);
  if (!result) { showEstimate(); return; }
  const { tickets } = result;
  const p = (100 * countAnyPrize(tickets)) / TOTAL;
  const apart = new Set(tickets.flat()).size === tickets.length * PICK;
  showOdds(tickets.length, percent(p, 2), `위에 나온 ${tickets.length}게임을 정확히 계산한 값이에요.${
    tickets.length === 1 ? '' : apart ? ' 게임끼리 겹치는 번호가 없어요.' : ` 겹치는 번호가 있어서 완전 비겹침(${percent(disjointPercent(tickets.length), 2)})보다 낮아요.`}`);
}

/** 설정을 바꾸면, 그 설정으로 뽑을 때의 확률을 보여 준다. */
function showEstimate() {
  const turn = ++oddsTurn;
  const o = options();
  const key = JSON.stringify([o, o.past !== null, draws.length]);
  const name = { none: '완전 비겹침', mine: 'A게임과만 비겹침', random: '완전 랜덤' }[o.overlap];
  const show = ({ percent: p, exact }) => showOdds(o.games, exact ? percent(p, 2) : `약 ${percent(p, 1)}`,
    `지금 설정(${o.games === 1 ? '' : `${name}, `}${o.games}게임)으로 뽑을 때의 ${exact ? '확률' : '평균'}이에요.`);
  clearTimeout(estimateTimer);
  if (estimates.has(key)) { show(estimates.get(key)); return; }
  showOdds(o.games, '계산 중…', '계산하고 있어요.');
  estimateTimer = setTimeout(async () => {
    try {
      const e = await compute('estimate', { options: o, samples: SAMPLES });
      estimates.set(key, e);
      if (turn === oddsTurn) show(e);
    } catch (e) {
      if (turn === oddsTurn) showOdds(o.games, '–', `지금 설정으로는 뽑을 수 없어요. ${e.message}`, true);
    }
  }, 200);
}

// ---- 저장, 공유, 용지

function saveResult() {
  const round = purchaseRound();
  const rec = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, round, savedAt: kstStamp(), bought: true, tickets: result.tickets };
  const next = [...records, rec];
  if (!keep(() => store.saveRecords(next))) return;
  records = next;
  setResult({ ...result, saved: rec.id });
  showRecords();
  navigator.storage?.persist?.();
  toast(`${round}회(${shortDate(drawDate(round))} 추첨) 기록으로 저장했어요. 추첨이 끝나면 ‘내 기록’에서 자동으로 채점해요.`);
}

async function shareResult() {
  const text = result.tickets.map((t, i) => `${letter(i)}  ${t.join(' ')}`).join('\n');
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast('번호를 복사했어요.'); }
  } catch (e) {
    if (e.name !== 'AbortError') toast('번호를 내보내지 못했어요.');
  }
}

let slipView = 'all';
function openSlip() {
  slipView = 'all';
  showSlip();
  $('slipDialog').showModal();
}
function showSlip() {
  const { tickets } = result;
  $('slipTabs').replaceChildren(...['all', ...tickets.keys()].map((v) => h('label', {},
    h('input', { type: 'radio', name: 'slip', value: String(v), checked: v === slipView, onchange: () => { slipView = v; showSlip(); } }),
    h('span', {}, v === 'all' ? '전체' : letter(v)))));
  $('slipTabs').querySelector(':checked').focus({ preventScroll: true });
  const shown = slipView === 'all' ? [...tickets.keys()] : [slipView];
  $('slipBody').className = slipView === 'all' ? 'slips' : 'slips one';
  $('slipBody').replaceChildren(...shown.map((i) => h('div', { className: 'slip', role: 'img', 'aria-label': `${letter(i)}게임 ${tickets[i].join(' ')}` },
    h('h3', {}, slipView === 'all' ? `${letter(i)}게임` : `${letter(i)}게임 · ${tickets[i].join(' ')}`),
    h('div', { className: 'cells' }, Array.from({ length: 45 }, (_, k) => h('span', { className: tickets[i].includes(k + 1) ? 'on' : '' }, String(k + 1)))))));
}

// ---- 조작 분석

let range = 100;
let analysisTurn = 0;
let report = null;
let asTable = false;
let recentShown = 10;
const reports = new Map();

async function showAnalysis() {
  const turn = ++analysisTurn;
  const key = `${range}|${draws.length}`;
  const slice = range ? draws.slice(-range) : draws;
  report = { freq: frequency(slice), draws: slice.length };
  showChart();
  if (!reports.has(key)) {
    $('verdict').textContent = '공정한 추첨과 비교하는 중…';
    $('verdictNote').textContent = '';
    $('findings').replaceChildren();
    try {
      reports.set(key, await compute('analyze', { draws, recent: range, sims: SIMULATIONS }));
    } catch (e) {
      if (turn === analysisTurn) $('verdict').textContent = `분석하지 못했어요. ${e.message}`;
      return;
    }
  }
  if (turn !== analysisTurn) return;
  const r = reports.get(key);
  $('verdict').textContent = r.suspicious ? '우연으로는 드문 치우침이 있어요.' : '조작을 의심할 만한 치우침은 없어요.';
  $('verdictNote').textContent = r.suspicious
    ? '아래에서 1% 미만인 항목이에요. 공정한 추첨에서도 가끔은 이런 결과가 나오므로, 이것만으로 조작이라고 할 수는 없어요.'
    : '공정한 추첨에서도 흔히 나오는 정도예요. 다만 번호에 흔적이 남지 않는 방식까지 없다고 증명하는 건 아니에요.';
  $('findings').replaceChildren(...r.findings.map((f) => h('li', {},
    h('div', {}, f.question, h('small', {}, f.detail)),
    h('strong', { className: f.p < SUSPICIOUS ? 'hit' : '' }, f.p < 0.001 ? '0.1% 미만' : percent(100 * f.p, f.p < 0.1 ? 1 : 0)))));
}

const PLOT = 92; // 막대가 그려지는 높이(px). 아래 20px은 번호.
function showChart() {
  const { freq, draws: n } = report;
  const mean = (n * 6) / 45;
  const sd = Math.sqrt(n * (6 / 45) * (39 / 45));
  const [lo, hi] = [Math.max(0, mean - 1.96 * sd), mean + 1.96 * sd];
  const max = Math.max(...freq.slice(1), hi) * 1.04;
  const y = (v) => (PLOT * v) / max;
  $('chartHead').textContent = `번호별 나온 횟수 (${n.toLocaleString('ko-KR')}회)`;
  $('chartNote').textContent = `점선은 평균 ${mean.toFixed(1)}회, 회색 띠는 공정한 추첨에서 번호 대부분(약 95%)이 들어오는 범위예요. 45개 중 두어 개는 벗어나는 게 정상이에요.`;
  $('chart').replaceChildren(...[0, 15, 30].map((from) => h('div', { className: 'chart-row' },
    h('div', { className: 'band', style: `bottom:${20 + y(lo)}px;height:${y(hi) - y(lo)}px` }),
    h('div', { className: 'base' }),
    Array.from({ length: 15 }, (_, k) => {
      const v = from + k + 1;
      return h('button', { type: 'button', 'data-n': v, onclick: () => { cycle(v); tellPick(v); } },
        h('i', { style: `height:${y(freq[v])}px` }), h('b', {}, String(v)));
    }),
    h('div', { className: 'mean', style: `bottom:${20 + y(mean)}px` }))));
  $('chart').hidden = asTable;
  $('chartTable').hidden = !asTable;
  $('tableButton').textContent = asTable ? '그래프로 보기' : '표로 보기';
  showPicksOnChart();
}

function tellPick(v) {
  const state = pickWord[pickState(v)] || ' 해제';
  $('chartPick').textContent = `${v}번(${report.freq[v]}회)${state} · ${pickSummary()}`;
}

function showPicksOnChart() {
  $('chartPick').textContent = pickSummary();
  if (!report) return;
  document.querySelectorAll('#chart button').forEach((b) => {
    const n = Number(b.dataset.n);
    b.className = pickState(n);
    b.setAttribute('aria-label', `${n}번 ${report.freq[n]}회${pickWord[pickState(n)]}`);
  });
  $('chartTable').replaceChildren(...Array.from({ length: 45 }, (_, i) => h('span', {}, `${i + 1}번 ${report.freq[i + 1]}회${pickWord[pickState(i + 1)]}`)));
}

function showRecent() {
  $('recent').replaceChildren(...draws.slice(-recentShown).reverse().map((d) => h('li', {},
    h('span', { className: 'no' }, `${d.no}회`),
    h('div', { className: 'balls' }, d.nums.map((n) => ball(n)), h('span', { className: 'plus' }, '+'), ball(d.bonus)))));
  $('moreRecent').hidden = recentShown >= draws.length;
}

// ---- 내 기록

let roundsShown = 10;

function showRecords() {
  const l = store.ledger(records, draws);
  $('rate').textContent = l.rate === null ? '–' : `${l.rate.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  const pairs = [['구매한 게임', `${l.games.toLocaleString('ko-KR')}게임`], ['총 투자금', won(l.spent)], ['누적 당첨금 (세전)', won(l.won)]];
  if (l.settled) pairs.push(['손익 (추첨 끝난 게임)', `${l.won > l.settledSpent ? '+' : ''}${won(l.won - l.settledSpent)}`]);
  $('ledger').replaceChildren(...pairs.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
  $('ranks').replaceChildren(...[1, 2, 3, 4, 5].map((r) => h('li', {}, `${r}등`, h('strong', {}, String(l.ranks[r])))));
  $('ledgerNote').textContent = [
    l.games > l.settled && `추첨 전인 ${l.games - l.settled}게임은 회수율에 넣지 않았어요.`,
    l.waiting && '아직 집계 중인 당첨금이 있어요.',
    '‘구매함’을 켠 기록만 세요. 로또는 판매액의 절반만 당첨금으로 나가서, 1등이 없으면 회수율은 보통 그보다 훨씬 낮아요.',
    '기록은 이 폰에만 저장돼요.',
  ].filter(Boolean).join(' ');

  const rounds = [...new Set(records.map((r) => r.round))].sort((a, b) => b - a);
  $('records').replaceChildren(...(rounds.length ? rounds.slice(0, roundsShown).map(roundCard)
    : [h('p', { className: 'card' }, '아직 기록이 없어요. ‘번호 뽑기’에서 번호를 뽑고 ‘저장’을 누르면 여기에 쌓여요.')]));
  $('moreRecords').hidden = rounds.length <= roundsShown;
}

function roundCard(round) {
  const d = drawOf(round);
  const sets = records.filter((r) => r.round === round).reverse();
  const ranks = d ? sets.flatMap((s) => s.tickets.map((t) => rankOf(t, d.nums, d.bonus))) : [];
  return h('article', { className: 'card' },
    h('div', { className: 'head' },
      h('div', {}, h('h2', {}, `${round}회`), h('p', { className: 'note' }, `${drawDate(round)} 추첨`)),
      h('span', { className: `rank${ranks.some((r) => r > 0) ? ' hit' : ''}` }, d ? rankSummary(ranks) : '추첨 전')),
    d && h('div', { className: 'win small-balls' }, h('div', { className: 'balls' }, d.nums.map((n) => ball(n)), h('span', { className: 'plus' }, '+'), ball(d.bonus))),
    sets.map((s) => savedBlock(s, d)));
}

function savedBlock(s, d) {
  return h('div', { className: `saved${s.bought ? '' : ' unbought'}` },
    h('div', { className: 'bar' },
      h('span', { className: 'note' }, `${s.savedAt} 저장`),
      h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: s.bought, onchange: (e) => setRecords(records.map((r) => (r.id === s.id ? { ...r, bought: e.target.checked } : r))) }), h('span', {}, '구매함')),
      h('button', { type: 'button', className: 'btn small', 'aria-label': `${s.round}회 ${s.savedAt} 기록 지우기`, onclick: () => askDelete(s) }, '지우기')),
    h('ol', {}, s.tickets.map((t, i) => {
      const rank = d ? rankOf(t, d.nums, d.bonus) : 0;
      const prize = rank ? d.prizes[rank - 1] : 0;
      return h('li', {},
        h('span', { className: 'letter' }, letter(i)),
        h('div', { className: 'balls small-balls' }, t.map((n) => ball(n, d && missed(n, rank, d)))),
        d && h('span', { className: `rank${rank ? ' hit' : ''}` }, rankText(rank)),
        rank > 0 && h('span', { className: 'prize' }, prize ? won(prize) : '당첨금 집계 중'));
    })));
}

function setRecords(next) {
  if (!keep(() => store.saveRecords(next))) { showRecords(); return; }
  records = next;
  showRecords();
}

function askDelete(s) {
  $('confirmText').textContent = `${s.round}회 기록 ${s.tickets.length}게임(${s.savedAt} 저장)을 지울까요? 되돌릴 수 없어요.`;
  $('confirmYes').onclick = () => {
    $('confirmDialog').close();
    setRecords(records.filter((r) => r.id !== s.id));
    if (result?.saved === s.id) setResult(null);
  };
  $('confirmDialog').showModal();
}

// ---- 당첨번호 데이터

function useData(next) {
  draws = next;
  low = lowNumbers(draws, LOW_WINDOW, LOW_COUNT);
  past = new Set(draws.map((d) => ticketKey(d.nums)));
  const last = draws[draws.length - 1];
  $('dataNote').textContent = `${last.no}회(${shortDate(drawDate(last.no))})까지 있어요. 토요일 밤에 자동으로 갱신돼요. 출처: 동행복권`;
  const chosen = Number($('checkRound').value);
  $('checkRound').replaceChildren(...draws.map((d) => h('option', { value: d.no }, `${d.no}회 (${drawDate(d.no)})`)).reverse());
  if (chosen) $('checkRound').value = chosen;
  showSettings();
  showRecent();
  showRecords();
  if (page === 'analysis') showAnalysis();
  else report = null;
  tellScore();
}

/** 저장해 둔 회차의 결과가 새로 나왔으면 한 번만 알려 준다. */
function tellScore() {
  const seen = Number(localStorage.getItem(SEEN)) || draws.length;
  const sets = records.filter((r) => r.round > seen && r.round <= draws.length);
  keep(() => localStorage.setItem(SEEN, draws.length));
  if (!sets.length) return;
  const ranks = sets.flatMap((r) => r.tickets.map((t) => rankOf(t, drawOf(r.round).nums, drawOf(r.round).bonus)));
  $('noticeText').textContent = `${draws.length}회 당첨번호로 저장한 ${ranks.length}게임을 채점했어요: ${rankSummary(ranks)}`;
  $('notice').hidden = false;
}

const due = () => Date.now() >= nextResultAt(draws) || !prizesReady(draws[draws.length - 1]);

let lastCheck = 0;
async function refresh(manual) {
  if (!manual && Date.now() - lastCheck < CHECK_EVERY) return;
  lastCheck = Date.now();
  try {
    const res = await fetch('./lotto_data.json?latest', { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const next = parseData(await res.json());
    const changed = next.length > draws.length || (next.length === draws.length && !prizesReady(draws[draws.length - 1]) && prizesReady(next[next.length - 1]));
    if (changed) {
      useData(next);
      showResult();
      showEstimateIfIdle();
      if (manual) toast(`${next.length}회까지 새로 받았어요.`);
    } else if (manual) toast(due() ? '새 회차를 아직 준비하고 있어요. 조금 뒤에 다시 확인해 주세요.' : '이미 최신이에요.');
  } catch {
    if (manual) toast('인터넷에 연결되지 않아서 저장된 당첨번호를 보여 주고 있어요.');
  }
}
const showEstimateIfIdle = () => (result ? showActual() : showEstimate());

// ---- 홈 화면에 추가 안내

let installPrompt = null;
function showInstall() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ua = navigator.userAgent;
  const kakao = /KAKAOTALK/i.test(ua);
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let text = '';
  if (kakao) text = '카카오톡 안에서 열면 번호가 따로 저장돼요. 아래 버튼으로 다른 브라우저에서 열어 홈 화면에 추가한 뒤 써 주세요.';
  else if (ios) text = '사파리 아래쪽 공유 버튼을 누르고 ‘홈 화면에 추가’를 고르면 앱처럼 쓸 수 있어요. 내 번호는 홈 화면에 추가한 앱을 열어서 등록해 주세요.';
  else if (installPrompt) text = '홈 화면에 추가하면 앱처럼 전체 화면으로 열려요.';
  $('installText').textContent = text;
  $('installLink').hidden = !kakao;
  $('installLink').href = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`;
  $('installButton').hidden = kakao || !installPrompt;
  $('install').hidden = standalone || !text || (settings.hideInstall && !kakao);
}
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; showInstall(); });
addEventListener('appinstalled', () => { $('install').hidden = true; });

// ---- 화면 전환

const scrolls = {};
function go(next) {
  scrolls[page] = scrollY;
  page = next;
  for (const p of ['draw', 'analysis', 'records']) $(`page-${p}`).hidden = p !== next;
  document.querySelectorAll('nav button').forEach((b) => (b.dataset.page === next ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
  $('drawButton').hidden = next !== 'draw';
  document.body.classList.toggle('no-draw', next !== 'draw');
  if (next === 'analysis' && draws.length) showAnalysis();
  scrollTo(0, scrolls[next] || 0);
}

// ---- 시작

function wire() {
  const pad = (id, tap) => $(id).append(...Array.from({ length: 45 }, (_, i) => h('button', { type: 'button', onclick: () => tap(i + 1) }, String(i + 1))));
  pad('pickGrid', cycle);
  pad('linePad', pickForLine);

  document.querySelectorAll('input[name=games]').forEach((r) => r.addEventListener('change', () => change({ games: Number(r.value) })));
  document.querySelectorAll('input[name=overlap]').forEach((r) => r.addEventListener('change', () => change({ overlap: r.value })));
  for (const id of ['useLow', 'skipPast', 'noExtreme', 'noPopular', 'includeMine']) $(id).addEventListener('change', (e) => change({ [id]: e.target.checked }));
  $('filters').addEventListener('toggle', () => {
    if ($('filters').open === settings.filtersOpen) return;
    settings.filtersOpen = $('filters').open;
    keep(() => store.saveSettings(settings));
  });
  $('resetPicks').onclick = () => change({ fixed: [], excluded: [] });
  $('addMine').onclick = () => openLine(null);
  $('lineSave').onclick = saveLine;
  $('drawButton').onclick = drawAll;
  $('saveButton').onclick = saveResult;
  $('slipButton').onclick = openSlip;
  $('shareButton').onclick = shareResult;
  $('shareButton').textContent = navigator.share ? '공유' : '복사';
  $('uncheck').onclick = () => { checking = null; showResult(); };
  $('checkButton').onclick = () => { checking = drawOf(Number($('checkRound').value)); showResult(); scrollTo({ top: 0, behavior: 'smooth' }); };

  document.querySelectorAll('input[name=range]').forEach((r) => r.addEventListener('change', () => { range = Number(r.value); showAnalysis(); }));
  $('tableButton').onclick = () => { asTable = !asTable; showChart(); };
  $('refreshButton').onclick = () => refresh(true);
  $('moreRecent').onclick = () => { recentShown += 20; showRecent(); };
  $('moreRecords').onclick = () => { roundsShown += 10; showRecords(); };

  $('noticeOpen').onclick = () => { $('notice').hidden = true; go('records'); };
  $('noticeClose').onclick = () => { $('notice').hidden = true; };
  $('installClose').onclick = () => { settings.hideInstall = true; keep(() => store.saveSettings(settings)); $('install').hidden = true; };
  $('installButton').onclick = () => installPrompt.prompt();
  document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => go(b.dataset.page)));
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => {
    if (e.target === d || e.target.closest('[data-close]')) d.close(); // 바깥을 눌러도 닫힌다.
  }));

  document.addEventListener('visibilitychange', () => { if (!document.hidden && draws.length) { refresh(); showResult(); } });
  setInterval(() => { if (!document.hidden && draws.length && due()) refresh(); }, CHECK_EVERY + 1000);
}

function offline() {
  if (!('serviceWorker' in navigator)) return;
  const hadOne = !!navigator.serviceWorker.controller;
  let asked = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked) location.reload(); });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offer = (sw) => {
      if (!sw || !hadOne) return;
      const ready = () => {
        if (sw.state !== 'installed') return;
        $('updateBar').hidden = false;
        $('updateButton').onclick = () => { asked = true; sw.postMessage('activate-now'); };
      };
      ready();
      sw.addEventListener('statechange', ready);
    };
    offer(reg.waiting);
    reg.addEventListener('updatefound', () => offer(reg.installing));
  }).catch(() => {}); // 오프라인 기능만 빠지고 나머지는 그대로 쓸 수 있다.
}

async function start() {
  wire();
  showSettings();
  showInstall();
  let broken = false;
  try { ({ records, broken } = store.loadRecords()); } catch { /* 저장소를 못 쓰는 브라우저: 저장할 때 안내한다. */ }
  if (broken) toast('이전 기록을 읽지 못해 새로 시작했어요. 원래 내용은 이 폰에 따로 남겨 뒀어요.');
  try {
    const res = await fetch('./lotto_data.json');
    if (!res.ok) throw new Error(`오류 ${res.status}`);
    useData(parseData(await res.json()));
  } catch (e) {
    $('fatal').textContent = `당첨번호를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요. (${e.message})`;
    $('fatal').hidden = false;

    return;
  }
  $('drawButton').disabled = false;
  const draft = store.loadDraft();
  const last = records[records.length - 1];
  if (draft) result = { ...draft, saved: null };
  else if (last) result = { tickets: last.tickets, mine: 0, saved: last.id };
  showResult();
  showEstimateIfIdle();
  offline();
  refresh();
}

start();
