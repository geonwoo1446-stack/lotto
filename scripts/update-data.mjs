// 새 회차 당첨번호를 받아 site/lotto_data.json에 더한다. GitHub Actions가 매주 토요일 밤에 실행한다.
// 이미 있는 회차의 번호는 절대 바꾸지 않는다. 받은 내용이 기존 기록과 다르면 저장하지 않고 멈춘다.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseData, prizesReady, drawDay } from '../site/js/data.js';

const FILE = new URL('../site/lotto_data.json', import.meta.url);
const OFFICIAL = 'https://www.dhlottery.co.kr/lt645/selectPstLt645Info.do?srchLtEpsd=all';
const MIRROR = 'https://smok95.github.io/lotto/results/all.json'; // 동행복권 접속이 안 될 때만 쓰는 예비 출처
const DAY = 86400000;
const HOUR = 3600000;

const amount = (v) => Number(v) || 0;
const byNumber = (a, b) => a - b;

/** 동행복권 응답 → [회차, 번호 6개, 보너스, 1~5등 당첨금] */
export function fromOfficial(json) {
  return json.data.list.map((r) => ({
    day: `${r.ltRflYmd}`.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3'),
    row: [Number(r.ltEpsd),
      ...[1, 2, 3, 4, 5, 6].map((i) => Number(r[`tm${i}WnNo`])).sort(byNumber),
      Number(r.bnsWnNo),
      ...[1, 2, 3, 4, 5].map((i) => amount(r[`rnk${i}WnAmt`]))],
  }));
}

export function fromMirror(json) {
  return json.map((r) => ({
    day: r.date.slice(0, 10),
    row: [r.draw_no, ...[...r.numbers].sort(byNumber), r.bonus_no,
      ...[0, 1, 2, 3, 4].map((i) => amount(r.divisions?.[i]?.prize))],
  }));
}

/** 기존 기록 뒤에 새 회차를 붙이고, 비어 있던 당첨금을 채운다. */
export function merge(rows, received) {
  const out = rows.map((r) => [...r]);
  for (const { day, row } of [...received].sort((a, b) => a.row[0] - b.row[0])) {
    const no = row[0];
    if (new Date(drawDay(no) * DAY).toISOString().slice(0, 10) !== day) throw new Error(`${no}회 추첨일이 달라요: ${day}`);
    const old = out[no - 1];
    if (!old) { out.push(row); continue; }
    if (old.slice(0, 8).join() !== row.slice(0, 8).join()) throw new Error(`${no}회 번호가 기존 기록과 달라요.`);
    if (!prizesReady({ prizes: old.slice(8) }) && prizesReady({ prizes: row.slice(8) })) out[no - 1] = row;
  }
  parseData({ draws: out }); // 회차가 빠지거나 번호가 이상하면 여기서 멈춘다.
  return out;
}

/** 지금쯤 결과가 나와 있어야 하는 마지막 회차 (추첨일 20:45 한국 시간 이후) */
export function expectedRound(now) {
  const day = Math.floor((now + 9 * HOUR - 20.75 * HOUR) / DAY);
  return Math.floor((day - drawDay(1)) / 7) + 1;
}

export const format = (rows) => `{"draws":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`;

const isDone = (rows, now) => rows.length >= expectedRound(now) && prizesReady({ prizes: rows[rows.length - 1].slice(8) });

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`응답 ${res.status}`);
  return res.json();
}

async function main() {
  const now = Date.now();
  const text = await readFile(FILE, 'utf8');
  const before = JSON.parse(text).draws;
  let rows = before;
  if (isDone(rows, now)) { console.log(`이미 최신이에요: ${rows.length}회`); return; }

  for (const [name, url, read] of [['동행복권', OFFICIAL, fromOfficial], ['예비 출처', MIRROR, fromMirror]]) {
    try {
      rows = merge(rows, read(await get(url)));
      console.log(`${name}: ${rows.length}회까지 확인`);
    } catch (e) {
      console.log(`::warning::${name}에서 받지 못했어요: ${e.message}`);
    }
    if (isDone(rows, now)) break;
  }

  const next = format(rows);
  if (next !== format(before)) {
    await writeFile(FILE, next);
    console.log(`저장: ${before.length}회 → ${rows.length}회`);
  }
  // 추첨하고 12시간이 지나도 새 회차가 없으면 실패로 끝내, GitHub가 메일로 알리게 한다.
  const due = expectedRound(now);
  if (rows.length < due && now - (drawDay(due) * DAY - 9 * HOUR + 20.75 * HOUR) > 12 * HOUR) {
    console.log(`::error::${due}회 당첨번호를 아직 받지 못했어요.`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
