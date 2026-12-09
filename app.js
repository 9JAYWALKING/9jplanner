/* 9J 플래너 — 계획(plan-data.js) + 내 기록(localStorage)으로 "지금 무엇을 할지"를 보여 준다. */
(() => {
'use strict';
const DATA = window.PLAN_DATA;
const KEY = 'nj-planner-v1';
const LEC = DATA.lectures;

/* ---------- 시계 (테스트: ?now=2026-12-09T15:20) ---------- */
const qsNow = new URLSearchParams(location.search).get('now');
const clockBase = qsNow ? new Date(qsNow).getTime() - Date.now() : 0;
const now = () => new Date(Date.now() + clockBase);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const fromMin = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const dObj = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = dObj(s); d.setDate(d.getDate() + n); return ymd(d); };
const md = s => { const d = dObj(s); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const wd = s => WD[dObj(s).getDay()];
const durTxt = m => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}` : `${m}분`;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- 상태 ---------- */
const blank = () => ({ status: {}, edits: {}, added: [], deleted: {}, rev: {}, logs: {}, ui: {} });
let S;
try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { S = blank(); }
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
let undoStack = null;
const snapshot = () => JSON.stringify(S);

/* ---------- 블록 ---------- */
const KIND = {
  P: { label: '1회독', c: 'P', act: true, study: true }, R1: { label: '복습 R1', c: 'R', act: true, study: true },
  R2: { label: '주제 회독', c: 'R', act: true, study: true }, R3: { label: '최종 회독', c: 'R', act: true, study: true },
  S: { label: '훑기·정리', c: 'R', act: true, study: true }, F: { label: '최종 확인', c: 'R', act: true, study: true },
  E: { label: '역학', c: 'E', act: true, study: true }, C: { label: '수업', c: 'C' }, M: { label: '식사·휴식', c: 'M', light: true },
  N: { label: '마감 체크', c: 'N', act: true }, B: { label: '버퍼', c: 'B' }, X: { label: '시험', c: 'X' },
  T: { label: '정리·준비', c: 'C', act: true }, U: { label: '할 일', c: 'E', act: true, study: true },
};
const kc = k => `var(--k-${(KIND[k] || KIND.U).c})`;
function allBlocks() {
  const base = DATA.blocks.filter(b => !S.deleted[b.id]).map(b => Object.assign({}, b, S.edits[b.id] || {}));
  const add = S.added.filter(b => !S.deleted[b.id]).map(b => Object.assign({}, b, S.edits[b.id] || {}));
  return base.concat(add).sort((a, b) => a.date.localeCompare(b.date) || toMin(a.start) - toMin(b.start) || (b.kind === 'B') - (a.kind === 'B'));
}
const dayBlocks = date => allBlocks().filter(b => b.date === date);
const endAt = b => { const d = dObj(b.date); d.setMinutes(toMin(b.end)); return d; };
const startAt = b => { const d = dObj(b.date); d.setMinutes(toMin(b.start)); return d; };
const mins = b => toMin(b.end) - toMin(b.start);
/** 실제 상태: done/part/skip/drop(사용자가 정함), missed(시간이 지났는데 표시 없음), now, todo */
function st(b) {
  const s = S.status[b.id]?.s;
  if (s) return s;
  if (b.done) return 'done';
  const t = now();
  if (KIND[b.kind]?.act && b.kind !== 'N' && endAt(b) <= t) return 'missed';
  if (startAt(b) <= t && t < endAt(b)) return 'now';
  return 'todo';
}
const BACKLOG_KINDS = new Set(['P', 'R1', 'R2', 'R3', 'S', 'E', 'U', 'F']);
/** 밀린 것: 1회독(P)이 먼저, 그다음 오래된 순. 복습보다 밀린 것을 먼저 한다. */
const backlog = () => allBlocks().filter(b => BACKLOG_KINDS.has(b.kind) && ['missed', 'part', 'skip'].includes(st(b)))
  .sort((a, b) => (b.kind === 'P') - (a.kind === 'P') || a.date.localeCompare(b.date) || toMin(a.start) - toMin(b.start));
const YIELD_KINDS = new Set(['R1', 'S', 'R2', 'R3']);
/** 복습 블록 시간에 밀린 것 맨 앞을 넣는다. 복습 블록은 '양보'로 닫고(R1 강의는 다음 R1로 넘어간다). */
function yieldTo(id) {
  const b = allBlocks().find(x => x.id === id); if (!b) return;
  const target = backlog().find(x => x.id !== id); if (!target) return;
  undoStack = snapshot();
  const t = now();
  let start = toMin(b.start);
  if (b.date === ymd(t)) start = Math.max(start, Math.ceil(toMin(hm(t)) / 5) * 5);
  const end = Math.min(start + mins(target), Math.max(toMin(b.end), start + 15));
  S.edits[target.id] = Object.assign({}, S.edits[target.id], { date: b.date, start: fromMin(start), end: fromMin(end), movedFrom: target.movedFrom || ` ${target.start}`, movedToBuffer: undefined });
  delete S.status[target.id];
  S.status[id] = { s: 'drop', at: t.toISOString(), yielded: target.id };
  save(); closeSheet(); render(); toast({ text: `밀린 ${title(target)}부터`, undo: true });
}

function title(b) {
  const L = b.lec && LEC[b.lec];
  if (b.title) return b.title;
  switch (b.kind) {
    case 'P': return `${b.lec}강 ${L ? L.title : ''}`;
    case 'C': return b.classes === 'PBL' ? 'PBL' : `수업 ${b.classes || ''}${b.classes && b.classes !== 'PBL' ? '강' : ''}`;
    case 'R1': return 'R1 · 어제 본 강의 복습';
    case 'R2': return '주제 회독';
    case 'B': return '버퍼 · 밀린 것 처리';
    case 'N': return '마감 체크';
    case 'E': return b.text.startsWith('역학 3시간') ? '역학 3시간' : '역학';
    default: return (b.text || KIND[b.kind]?.label || '').split(' — ')[0].replace(/^R3-\d+\s*/, '');
  }
}
function subtitle(b) {
  const t = b.text || '';
  if (b.kind === 'P') return t.replace(/^\[[^\]]+\]\s*/, '').replace(/^\d+\s+/, '');
  if (b.kind === 'C') return t.replace(/^수업\s*(—\s*)?/, '');
  if (b.kind === 'R1' && b.date > ymd(now())) { const pl = Object.keys(LEC).filter(x => LEC[x].p1 === addDays(b.date, -1) && !LEC[x].light); return pl.length ? `예정: ${pl.map(x => x + '강').join(' · ')} — 전날 1회독한 강의` : '전날 1회독한 강의를 복습'; }
  if (b.kind === 'R1') { const l = r1Due(b); return l.length ? `${l.map(x => x + '강').join(' · ')} — 틀린 것 다시 풀기 → JBL` : '복습할 강의 없음 — 오답 복습 10분'; }
  if (b.kind === 'R2') return t;
  if (b.kind === 'B') { const n = backlog().length; return n ? `밀린 것 ${n}개 먼저 — 1회독부터, 다 끝나면 오늘 복습` : '밀린 것 없음 — 오늘 본 강의 JBL 10장 또는 일찍 마감'; }
  if (b.kind === 'N') return '회독 기록 · 틀린 문항 수 · 내일 확인';
  const i = t.indexOf(' — ');
  return i >= 0 ? t.slice(i + 3) : (title(b) === t ? '' : t);
}

/* ---------- 강의 진도 ---------- */
function p1Info(l) {
  const L = LEC[l];
  const r = S.rev[l] || {};
  if (r.p1) return { done: true, date: r.p1 };
  if (r.p1off) return { done: false };
  if (L.done) return { done: true, date: '2026-12-07' };
  const ps = allBlocks().filter(b => b.kind === 'P' && b.lec == l && b.phase !== 'memo');
  if (!ps.length) return { done: false };
  if (ps.every(b => b.done || S.status[b.id]?.s === 'done')) {
    const dt = ps.map(b => S.status[b.id] ? S.status[b.id].at.slice(0, 10) : b.date).sort().pop();
    return { done: true, date: dt };
  }
  return { done: false, partial: ps.some(b => b.done || S.status[b.id]?.s === 'done') };
}
function stage(l) {
  const p = p1Info(l); if (!p.done) return 0;
  const r = S.rev[l] || {};
  if (r.r3) return 4; if (r.r2) return 3; if (r.r1 || (LEC[l].done && !r.p1off)) return 2; return 1;
}
function r1Due(b) {
  const out = [];
  for (const l of Object.keys(LEC)) {
    const p = p1Info(l);
    if (p.done && !LEC[l].done && !LEC[l].light && p.date < b.date && !(S.rev[l] || {}).r1) out.push(+l);
  }
  // 계획된 R1이면, 실제 1회독 날짜와 관계없이 그 전날까지 끝낸 강의만
  return out.sort((a, c) => (p1Info(a).date || '').localeCompare(p1Info(c).date || '') || a - c);
}
function r3Range(b) { const m = /(\d+)–(\d+)강 카드/.exec(b.text || ''); return m ? [+m[1], +m[2]] : null; }
function markReviews(b, on) {
  const at = ymd(now());
  const set = (l, k) => { S.rev[l] = S.rev[l] || {}; if (on) S.rev[l][k] = S.rev[l][k] || at; else delete S.rev[l][k]; };
  if (b.kind === 'R1') { const ls = on ? r1Due(b) : (S.status[b.id]?.lecs || []); ls.forEach(l => set(l, 'r1')); return ls; }
  if (b.kind === 'R2') { const ls = (b.lecs || []).filter(l => p1Info(l).done); ls.forEach(l => set(l, 'r2')); return ls; }
  if (b.kind === 'R3' && b.lecs && b.lecs.length) { const ls = b.lecs.filter(l => p1Info(l).done); ls.forEach(l => set(l, 'r3')); return ls; }
  if (b.kind === 'R3') { const r = r3Range(b); if (r) { const ls = []; for (let l = r[0]; l <= r[1]; l++) if (p1Info(l).done) { set(l, 'r3'); ls.push(l); } return ls; } }
  return [];
}

/* ---------- 상태 바꾸기 ---------- */
function setStatus(id, s, quiet) {
  const b = allBlocks().find(x => x.id === id); if (!b) return;
  undoStack = snapshot();
  const prev = S.status[id]?.s;
  if (prev === 'done') { markReviews(b, false); }
  if (!s) delete S.status[id];
  else {
    S.status[id] = { s, at: now().toISOString() };
    if (s === 'done') { const ls = markReviews(b, true); if (ls.length) S.status[id].lecs = ls; }
  }
  save(); render();
  if (!quiet) toast({ done: '완료', part: '일부만 — 밀린 것에 남김', skip: '미룸 — 밀린 것에 남김', drop: '버림' }[s] || '되돌림', true);
}
function nextBuffer(minDur) {
  const t = now();
  const bufs = allBlocks().filter(b => b.kind === 'B' && endAt(b) > t);
  for (const bf of bufs) {
    const inside = allBlocks().filter(x => x.date === bf.date && x.kind !== 'B' && x.movedToBuffer === bf.id);
    let cur = Math.max(toMin(bf.start), bf.date === ymd(t) ? toMin(hm(t)) : 0);
    inside.forEach(x => { cur = Math.max(cur, toMin(x.end)); });
    if (cur + Math.min(minDur, 30) <= toMin(bf.end) + 30) return { bf, start: cur };
  }
  return null;
}
function moveToBuffer(id) {
  const b = allBlocks().find(x => x.id === id); if (!b) return;
  const dur = Math.min(mins(b), 60);
  const nb = nextBuffer(dur);
  if (!nb) { toast({ text: '남은 버퍼가 없어요. 시간을 직접 정해 주세요.' }); openEdit(id); return; }
  undoStack = snapshot();
  const start = nb.start, end = Math.min(start + dur, 24 * 60 - 1);
  S.edits[id] = Object.assign({}, S.edits[id], { date: nb.bf.date, start: fromMin(start), end: fromMin(end), movedToBuffer: nb.bf.id, movedFrom: b.movedFrom || `${b.date} ${b.start}` });
  delete S.status[id];
  save(); render(); closeSheet(); toast({ text: `${md(nb.bf.date)} ${fromMin(start)} 버퍼로 옮김`, undo: true });
}

/* ---------- 토스트 ---------- */
let toastTimer;
function toast(o, undo) {
  if (typeof o === 'string') o = { text: o, undo };
  const el = document.getElementById('toast');
  el.innerHTML = `<span>${esc(o.text)}</span>${o.undo ? '<button type="button" data-undo>되돌리기</button>' : ''}`;
  el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}

/* ---------- 레시피(지금 카드의 단계) ---------- */
const RECIPE = {
  '킹족': [['J 전 문항 풀기 — 선지마다 맞다/틀리다', 40], ['해설 — 틀린 것·△는 선지별까지, "이렇게 바뀌면"', 35], ['JBL 카드 — 표제 보고 말하기', 15], ['Wiki — J가 가리키는 소문단만', 10]],
  '반족': [['Wiki 지도로 범주 보기', 5], ['예습 문제 — J 5문항 먼저', 5], ['Wiki — 족보 붙은 소문단 정독', 45], ['J 나머지 + 해설', 35], ['JBL 카드', 10]],
  '참공': [['Wiki 지도', 3], ['Wiki 정독 — 표·흐름도는 가리고 다시 그리기, 백지복습', 57], ['J — 틀린 선지는 바른 문장으로', 30], ['JBL 카드', 10]],
  '킹찝': [['수업 메모 → Wiki에 형광펜', 10], ['Wiki — 강조 문단과 주변 정독', 50], ['J', 30], ['JBL 카드', 10]],
  '탈족': [['지도 + 수업 메모', 5], ['Wiki 전체 정독 — 빠짐없이', 65], ['J — 개념 확인', 20], ['JBL 카드', 10]],
};
RECIPE['반찝'] = RECIPE['킹찝']; RECIPE['첫 담당'] = RECIPE['탈족'];
const R1STEPS = [['틀린 문항만 보기로 X·△ 다시 풀기', 55], ['JBL 표제만 보고 말하기', 35], ['막힌 카드만 Wiki 1분', 10]];
function steps(b) {
  let rec = null;
  if (b.kind === 'P' && b.lec && !b.phase && LEC[b.lec].parts === 1 && !S.edits[b.id]?.text) rec = RECIPE[LEC[b.lec].tier];
  if (b.kind === 'R1' && r1Due(b).length) rec = R1STEPS;
  if (!rec) return null;
  const total = mins(b); let acc = 0;
  return rec.map(([t, p]) => { const m = Math.max(3, Math.round(total * p / 100)); const s = acc; acc += m; return { t, m, s }; });
}

/* ---------- 화면: 지금 ---------- */
function examChips(today) {
  return DATA.exams.filter(e => !e.minor).map(e => {
    const diff = Math.round((dObj(e.date) - dObj(today)) / 864e5);
    const txt = diff > 0 ? `D-${diff}` : diff === 0 ? 'D-day' : '끝';
    return `<span class="chip ${e.main ? 'main' : ''} ${diff < 0 ? 'done' : ''}">${esc(e.name)} <b>${txt}</b></span>`;
  }).join('');
}
function nowCard(b, t) {
  const k = KIND[b.kind] || KIND.U;
  const total = mins(b), el = Math.max(0, Math.min(total, toMin(hm(t)) - toMin(b.start)));
  const left = total - el;
  const sp = steps(b);
  let stepsHtml = '';
  if (sp) stepsHtml = `<ol class="steps">${sp.map((s, i) => { const cur = el >= s.s && el < s.s + s.m || (i === sp.length - 1 && el >= s.s); const past = el >= s.s + s.m && !cur; return `<li class="${cur ? 'cur' : ''} ${past ? 'past' : ''}"><span class="n"><span>${i + 1}</span></span><span>${esc(s.t)}</span><span class="t">${s.m}분</span></li>`; }).join('')}</ol>`;
  let extra = '';
  if (b.kind === 'R2' && b.lecs) extra = `<div class="lecs">${b.lecs.map(l => `<span class="${(S.rev[l] || {}).r2 ? 'done' : ''}">${l}강</span>`).join('')}</div>`;
  if (b.kind === 'B') extra = bufferList();
  if (b.kind === 'N') extra += '<button type="button" class="btn soft" style="width:100%;margin-top:12px" data-tab="log">오늘 기록 쓰기</button>';
  const top = YIELD_KINDS.has(b.kind) && !S.status[b.id] ? backlog().find(x => x.id !== b.id) : null;
  if (top) extra += `<div class="yield"><div><b>밀린 것이 먼저예요</b><span>${esc(title(top))} · ${durTxt(mins(top))}${backlog().length > 1 ? ' 외 ' + (backlog().length - 1) + '개' : ''}</span></div><button type="button" class="btn small primary" data-yield="${b.id}">밀린 것 먼저</button></div>`;
  const actionable = k.act;
  const s = S.status[b.id]?.s;
  return `<section class="card now" style="--kc:${kc(b.kind)}">
    <div class="now-top"><span class="kind">${b.phase === 'light' ? '가볍게 읽기' : b.phase === 'memo' ? '암기 회독' : esc(k.label) + (b.kind === 'P' && b.lec ? ' · ' + esc(LEC[b.lec].tier) : '')}</span><span>${b.start}–${b.end}</span></div>
    <h2 class="now-title">${esc(title(b))}</h2>
    ${subtitle(b) ? `<p class="now-text">${esc(subtitle(b))}</p>` : ''}
    <div class="bar"><i style="width:${total ? el / total * 100 : 0}%"></i></div>
    <div class="bar-meta"><span>${durTxt(el)} 지남</span><span>${durTxt(left)} 남음</span></div>
    ${stepsHtml}${extra}
    ${actionable ? `<div class="actions">
      <button type="button" class="btn primary" data-set="${b.id}" data-s="${s === 'done' ? '' : 'done'}">${s === 'done' ? '완료 취소' : '완료'}</button>
      <button type="button" class="btn soft" data-set="${b.id}" data-s="part">일부만</button>
      <button type="button" class="btn soft" data-set="${b.id}" data-s="skip">미루기</button></div>
    ${toMin(b.end) > 1430 ? '' : `<button type="button" class="more10" data-more="${b.id}">10분 더 하기 · 끝 ${b.end} → ${fromMin(Math.min(toMin(b.end) + 10, 1439))}</button>`}` : ''}
  </section>`;
}
function bufferList() {
  const bl = backlog();
  if (!bl.length) return '';
  return `<div style="margin-top:12px">${bl.slice(0, 6).map(x => `<div class="blitem"><div class="ti">${esc(title(x))}</div><div class="tx">${md(x.date)} ${x.start}–${x.end} · ${flagTxt(st(x))}</div><div class="acts"><button class="btn small primary" data-set="${x.id}" data-s="done">끝냈다</button><button class="btn small soft" data-open="${x.id}">자세히</button></div></div>`).join('')}${bl.length > 6 ? `<button class="btn small soft" data-backlog style="margin-top:8px">밀린 것 ${bl.length}개 모두 보기</button>` : ''}</div>`;
}
const flagTxt = s => ({ missed: '체크 안 함', part: '일부만 함', skip: '미룸' }[s] || '');
function renderNow() {
  const t = now(), today = ymd(t);
  const blocks = dayBlocks(today);
  const live = blocks.filter(b => startAt(b) <= t && t < endAt(b) && S.status[b.id]?.s !== 'drop');
  const cur = live.filter(b => b.kind !== 'B').sort((a, b) => toMin(b.start) - toMin(a.start))[0] || live[0];
  const upcoming = blocks.filter(b => startAt(b) > t && S.status[b.id]?.s !== 'drop');
  const recent = backlog().filter(b => st(b) === 'missed' && b.date === today && (t - endAt(b)) < 3 * 3600e3).pop();
  const bl = backlog().filter(b => !(cur && b.id === cur.id) && !(recent && b.id === recent.id));
  const study = blocks.filter(b => KIND[b.kind]?.study);
  const doneM = study.reduce((a, b) => a + (st(b) === 'done' ? mins(b) : st(b) === 'part' ? mins(b) / 2 : 0), 0);
  const planM = study.reduce((a, b) => a + mins(b), 0);
  let h = `<header class="head"><div><div class="sub">${md(today)} ${wd(today)}요일</div><h1>${greet(t, blocks)}</h1></div><time class="clock" data-clock>${hm(t)}</time></header>
    <div class="chips">${examChips(today)}</div>`;
  if (recent) h += `<section class="card ask" style="--kc:${kc(recent.kind)}"><div class="ask-q"><span class="muted small">방금 끝남 · ${recent.start}–${recent.end}</span><b>${esc(title(recent))}</b><span>했나요?</span></div>
    <div class="ask-a"><button type="button" class="btn small primary" data-set="${recent.id}" data-s="done">했다</button><button type="button" class="btn small soft" data-set="${recent.id}" data-s="part">일부</button><button type="button" class="btn small soft" data-set="${recent.id}" data-s="skip">못 함</button></div></section>`;
  if (cur) h += nowCard(cur, t);
  else if (!blocks.length) h += `<section class="card"><p class="empty">오늘은 계획이 없어요.<br>일정 탭에서 할 일을 추가할 수 있어요.</p></section>`;
  else if (upcoming.length && toMin(hm(t)) < toMin(blocks[0].start)) h += idleCard('오늘 첫 일정', upcoming[0], t);
  else if (upcoming.length) h += idleCard('곧 시작', upcoming[0], t);
  else h += endCard(today, study);
  if (bl.length) h += `<button type="button" class="banner" data-backlog><span><b>밀린 것 ${bl.length}개</b><br><span class="small">${bufferHint()}</span></span><span class="go">›</span></button>`;
  const nexts = cur ? upcoming.slice(0, 3) : upcoming.slice(1, 4);
  if (nexts.length) h += `<div class="section-title"><span>다음</span><button type="button" data-tab="plan">오늘 전체 ›</button></div><div class="list">${nexts.map(rowHtml).join('')}</div>`;
  if (planM) h += `<div class="section-title"><span>오늘 공부</span></div><section class="card"><div class="big"><b>${Math.round(doneM / planM * 100)}%</b><span>${durTxt(Math.round(doneM))} / ${durTxt(planM)}</span></div><div class="bar" style="--kc:var(--ok)"><i style="width:${doneM / planM * 100}%"></i></div></section>`;
  return h;
}
function greet(t, blocks) {
  const h = t.getHours();
  if (!blocks.length) return '쉬는 날';
  if (h < 7) return '좋은 아침';
  const ex = DATA.exams.find(e => e.date === ymd(t));
  if (ex) return `${ex.name} 시험 날`;
  return '지금 할 일';
}
function bufferHint() {
  const nb = nextBuffer(30);
  return nb ? `${nb.bf.date === ymd(now()) ? '오늘' : md(nb.bf.date)} ${nb.bf.start} 버퍼에서 처리 · 눌러서 정리` : '눌러서 정리';
}
function idleCard(label, b, t) {
  const left = Math.round((startAt(b) - t) / 6e4);
  return `<section class="card now" style="--kc:${kc(b.kind)}"><div class="now-top"><span class="kind">${label}</span><span>${left > 0 ? durTxt(left) + ' 뒤' : ''}</span></div>
    <h2 class="now-title">${esc(title(b))}</h2><p class="now-text">${b.start}–${b.end}${subtitle(b) ? ' · ' + esc(subtitle(b)) : ''}</p></section>`;
}
function endCard(today, study) {
  const log = S.logs[today];
  const done = study.filter(b => st(b) === 'done').length;
  return `<section class="card now"><div class="now-top"><span class="kind">오늘 마감</span></div><h2 class="now-title">수고했어요</h2>
    <p class="now-text">공부 블록 ${done}/${study.length} 완료${log ? ' · 기록 저장됨' : ''}</p>
    <div class="actions" style="grid-template-columns:1fr 1fr"><button class="btn primary" data-tab="log">${log ? '기록 보기' : '마감 기록 쓰기'}</button><button class="btn soft" data-goday="${addDays(today, 1)}">내일 보기</button></div></section>`;
}

/* ---------- 화면: 일정 ---------- */
function rowHtml(b) {
  const k = KIND[b.kind] || KIND.U, s = st(b);
  const light = k.light || b.kind === 'C' || b.kind === 'X';
  const chk = k.act ? `<button type="button" class="check ${s === 'done' ? 'on' : s === 'part' ? 'half' : ''}" data-toggle="${b.id}" aria-label="${esc(title(b))} ${s === 'done' ? '완료 취소' : '완료'}"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>` : '<span></span>';
  return `<div class="row ${light ? 'light' : ''} st-${s} ${s === 'now' ? 'is-now' : ''}" data-flag="${flagTxt(s)}" style="--kc:${kc(b.kind)}">
    <div class="tm">${b.start}<small>${durTxt(mins(b))}</small></div>
    <button type="button" class="bd" data-open="${b.id}"><div class="ti">${esc(title(b))}</div>${light ? '' : `<div class="tx">${flagTxt(s) ? `<span class="flag">${flagTxt(s)}</span>` : b.movedFrom ? `<span class="flag moved">옮겨 옴</span>` : ''}${esc(subtitle(b))}</div>`}</button>${chk}</div>`;
}
function planDates() {
  const set = new Set(allBlocks().map(b => b.date));
  return [...set].sort();
}
function renderPlan() {
  const today = ymd(now());
  const dates = planDates();
  let sel = S.ui.day && dates.includes(S.ui.day) ? S.ui.day : (dates.includes(today) ? today : dates[0]);
  const mode = S.ui.planMode || 'day';
  let h = `<header class="head"><div><div class="sub">${mode === 'day' ? md(sel) + ' ' + wd(sel) + '요일' : '시험까지 전체'}</div><h1>일정</h1></div>
    <div class="head-tools">${mode === 'day' && sel !== today && dates.includes(today) ? `<button type="button" class="today-btn" data-day="${today}">오늘</button>` : ''}<div class="seg" role="group" aria-label="보기"><button type="button" data-mode="day" aria-pressed="${mode === 'day'}">하루</button><button type="button" data-mode="week" aria-pressed="${mode === 'week'}">전체</button></div></div></header>`;
  if (mode === 'week') return h + renderWeek(dates, today);
  const examDates = new Set(DATA.exams.map(e => e.date));
  h += `<div class="days" id="days">${dates.map(d => `<button type="button" class="day ${d === today ? 'today' : ''} ${examDates.has(d) ? 'exam' : ''}" data-day="${d}" aria-pressed="${d === sel}"><span>${wd(d)}</span><b>${dObj(d).getDate()}</b><i></i></button>`).join('')}</div>`;
  const bs = dayBlocks(sel);
  const study = bs.filter(b => KIND[b.kind]?.study);
  const dn = study.filter(b => st(b) === 'done').length;
  const lecs = [...new Set(bs.filter(b => b.kind === 'P').map(b => b.lec))];
  h += `<div class="daysum"><span>공부 <b>${durTxt(study.reduce((a, b) => a + mins(b), 0))}</b></span><span>완료 <b>${dn}/${study.length}</b></span>${lecs.length ? `<span>1회독 <b>${lecs.join('·')}강</b></span>` : ''}</div>`;
  h += bs.length ? `<div class="list">${bs.map(rowHtml).join('')}</div>` : '<div class="card empty">이날은 계획이 없어요.</div>';
  h += `<button type="button" class="fab" data-add="${sel}" aria-label="이날 할 일 추가">+</button>`;
  S.ui.day = sel;
  return h;
}
function renderWeek(dates, today) {
  const exams = Object.fromEntries(DATA.exams.map(e => [e.date, e]));
  return `<div class="week">${dates.map(d => {
    const bs = dayBlocks(d), study = bs.filter(b => KIND[b.kind]?.study);
    const dn = study.filter(b => st(b) === 'done').length;
    const lecs = [...new Set(bs.filter(b => b.kind === 'P').map(b => b.lec))];
    const cls = [...new Set(bs.filter(b => b.kind === 'C' && b.classes && b.classes !== 'PBL').map(b => b.classes))];
    const p = study.length ? Math.round(dn / study.length * 100) : 0;
    const main = exams[d] ? `${exams[d].name} 시험` : lecs.length ? `1회독 ${lecs.join('·')}강` : bs.some(b => b.kind === 'R3') ? '최종 회독' : '복습';
    const sub = [cls.length ? `수업 ${cls.join('·')}강` : '', `공부 ${durTxt(study.reduce((a, b) => a + mins(b), 0))}`].filter(Boolean).join(' · ');
    return `<button type="button" class="wday ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}" data-goday="${d}"><div class="d">${wd(d)}<b>${dObj(d).getDate()}</b></div><div class="c"><div class="l">${esc(main)}</div><div class="m">${esc(sub)}</div></div><div class="r">${study.length ? `<div class="ring" style="--p:${p}" data-v="${p}%"></div>` : ''}</div></button>`;
  }).join('')}</div>`;
}

/* ---------- 화면: 진도 ---------- */
function renderProgress() {
  const today = ymd(now());
  const ids = Object.keys(LEC).map(Number);
  const doneN = ids.filter(l => p1Info(l).done).length;
  const planN = ids.filter(l => LEC[l].done || (LEC[l].p1 && LEC[l].p1 < today)).length;   // 어제까지 계획
  const planTodayN = ids.filter(l => LEC[l].done || (LEC[l].p1 && LEC[l].p1 <= today)).length;
  const diff = doneN - planN;
  const pace = diff > 0 ? ['ahead', `계획보다 ${diff}강 앞서 있어요`] : diff < 0 ? ['behind', `계획보다 ${-diff}강 뒤처졌어요 — 밀린 것부터`] : ['even', '계획대로 가고 있어요'];
  const st2 = ids.filter(l => stage(l) >= 2).length, st3 = ids.filter(l => stage(l) >= 3).length, st4 = ids.filter(l => stage(l) >= 4).length;
  const main = DATA.exams.find(e => e.main);
  const dday = Math.round((dObj(main.date) - dObj(today)) / 864e5);
  let h = `<header class="head"><div><div class="sub">${esc(main.name)} ${dday > 0 ? 'D-' + dday : dday === 0 ? 'D-day' : '끝'}</div><h1>진도</h1></div></header>
  <section class="card"><h2>1회독</h2><div class="big"><b>${doneN}</b><span>/ 60강 · 오늘 목표 ${planTodayN}강</span></div>
    <div class="bar" style="--kc:var(--brand)"><i style="width:${doneN / 60 * 100}%"></i></div>
    <div class="pace ${pace[0]}">${pace[1]}</div>
    <div class="stats"><div class="stat"><b>${st2}</b><span>R1 복습</span></div><div class="stat"><b>${st3}</b><span>주제 회독</span></div><div class="stat"><b>${st4}</b><span>최종 회독</span></div></div></section>
  <section class="card"><h2>강의별 단계 <span class="small muted">— 눌러서 고치기</span></h2><div class="grid60">${ids.map(l => { const late = !p1Info(l).done && LEC[l].p1 && LEC[l].p1 < today; return `<button type="button" class="cell ${late ? 'late' : ''}" data-s="${stage(l)}" data-lec="${l}" aria-label="${l}강 ${esc(LEC[l].title)}">${l}</button>`; }).join('')}</div>
    <div class="legend"><span><i></i>미학습</span><span><i style="background:color-mix(in srgb,var(--brand) 18%,var(--card))"></i>1회독</span><span><i style="background:color-mix(in srgb,var(--brand) 38%,var(--card))"></i>R1</span><span><i style="background:color-mix(in srgb,var(--brand) 62%,var(--card))"></i>주제 회독</span><span><i style="background:var(--brand)"></i>최종</span><span><i style="background:var(--bad);border-radius:50%;width:8px;height:8px"></i>계획일 지남</span></div></section>`;
  const dates = planDates();
  const per = dates.map(d => { const s = dayBlocks(d).filter(b => KIND[b.kind]?.study); return { d, plan: s.reduce((a, b) => a + mins(b), 0), done: s.reduce((a, b) => a + (st(b) === 'done' ? mins(b) : st(b) === 'part' ? mins(b) / 2 : 0), 0) }; });
  const max = Math.max(...per.map(x => x.plan), 60);
  h += `<section class="card"><h2>날짜별 공부 시간 <span class="small muted">— 회색 계획 · 색 완료</span></h2><div class="bars" style="grid-template-columns:repeat(${per.length},1fr)">${per.map(x => `<div class="${x.d === today ? 'today' : ''}"><div class="pl" style="height:${x.plan / max * 92}%"><i style="height:${x.plan ? x.done / x.plan * 100 : 0}%"></i></div><small>${dObj(x.d).getDate()}</small></div>`).join('')}</div></section>`;
  const weak = Object.entries(S.logs).length ? '' : '';
  return h + weak;
}

/* ---------- 화면: 기록 ---------- */
function renderLog() {
  const today = ymd(now());
  const d = S.ui.logDay || today;
  const L = S.logs[d] || {};
  const v = (k, def) => L[k] ?? def;
  let h = `<header class="head"><div><div class="sub">${md(d)} ${wd(d)}요일</div><h1>기록</h1></div></header>
  <section class="card"><h2>오늘 마감</h2>
    <div class="two"><div class="field"><span class="lb">틀린 문항 X</span><div class="stepper"><button type="button" data-step="x" data-d="-1">−</button><output>${v('x', 0)}</output><button type="button" data-step="x" data-d="1">+</button></div></div>
    <div class="field"><span class="lb">찍은 문항 △</span><div class="stepper"><button type="button" data-step="tri" data-d="-1">−</button><output>${v('tri', 0)}</output><button type="button" data-step="tri" data-d="1">+</button></div></div></div>
    <div class="field"><span class="lb">컨디션</span><div class="dots">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-cond="${n}" aria-pressed="${v('cond') === n}">${['지침', '별로', '보통', '좋음', '최고'][n - 1]}</button>`).join('')}</div></div>
    <div class="two"><div class="field"><label for="lg-sleep">잠 (시간)</label><input id="lg-sleep" inputmode="decimal" type="number" step="0.5" min="0" max="14" value="${esc(v('sleep', ''))}" placeholder="예: 6.5"></div>
    <div class="field"><label for="lg-weak">많이 틀린 강의</label><input id="lg-weak" value="${esc(v('weak', ''))}" placeholder="예: 19, 22"></div></div>
    <div class="field"><label for="lg-memo">메모 · 내일 바꿀 것</label><textarea id="lg-memo" placeholder="한 줄이면 충분해요">${esc(v('memo', ''))}</textarea></div>
    <button type="button" class="btn primary" style="width:100%" data-savelog="${d}">저장</button></section>`;
  const past = Object.keys(S.logs).sort().reverse().filter(x => x !== d);
  if (past.length) h += `<div class="section-title"><span>지난 기록</span></div><div class="loglist">${past.map(x => { const l = S.logs[x]; return `<button type="button" class="logitem" data-logday="${x}" style="border:0;text-align:left;width:100%"><b>${md(x)}</b>X ${l.x || 0} · △ ${l.tri || 0}${l.cond ? ' · ' + ['지침', '별로', '보통', '좋음', '최고'][l.cond - 1] : ''}${l.sleep ? ' · 잠 ' + l.sleep + '시간' : ''}${l.memo ? `<div class="muted small">${esc(l.memo)}</div>` : ''}</button>`; }).join('')}</div>`;
  h += `<div class="section-title"><span>설정</span></div><section class="card">
    <p class="small muted" style="margin-top:0">기록은 이 폰에만 저장돼요. 폰을 바꾸거나 사파리 데이터를 지우기 전에 백업해 두세요. <b>${S.ui.lastBackup ? '마지막 백업 ' + md(S.ui.lastBackup.slice(0, 10)) : '아직 백업 안 함'}</b></p>
    <div class="grid-actions" style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><button class="btn soft" data-export>백업 내보내기</button><button class="btn soft" data-import>백업 불러오기</button>
    <button class="btn soft" data-install style="grid-column:1/-1">홈 화면에 앱으로 추가하는 법</button>
    <button class="btn soft danger" data-reset style="grid-column:1/-1">기록 모두 지우기</button></div></section>
    <p class="small muted" style="text-align:center;margin-top:14px">9J 플래너 · 계획 ${esc(DATA.version)}</p>`;
  return h;
}

/* ---------- 시트 ---------- */
function openSheet(html) { document.getElementById('sheet-body').innerHTML = html; document.getElementById('sheet').hidden = false; document.body.style.overflow = 'hidden'; }
function closeSheet() { document.getElementById('sheet').hidden = true; document.body.style.overflow = ''; }
function openBlock(id) {
  const b = allBlocks().find(x => x.id === id); if (!b) return;
  const k = KIND[b.kind] || KIND.U, s = st(b), L = b.lec && LEC[b.lec];
  let h = `<div class="kind" style="--kc:${kc(b.kind)};color:${kc(b.kind)}">${esc(k.label)}${s !== 'todo' && s !== 'now' ? ' · ' + ({ done: '완료', part: '일부만', skip: '미룸', missed: '체크 안 함', drop: '버림' }[s]) : ''}</div>
    <h3>${esc(title(b))}</h3><div class="meta">${md(b.date)} ${wd(b.date)} · ${b.start}–${b.end} (${durTxt(mins(b))})${b.movedFrom ? ` · 원래 ${esc(b.movedFrom)}` : ''}</div>`;
  const body = ['R1', 'P', 'C', 'B'].includes(b.kind) ? subtitle(b) : (b.text || '');
  if (body) h += `<p class="body">${esc(body)}</p>`;
  if (b.kind === 'R2' && b.lecs) h += `<div class="lecs" style="margin-bottom:14px">${b.lecs.map(l => `<span class="${(S.rev[l] || {}).r2 ? 'done' : ''}">${l}강</span>`).join('')}</div>`;
  if (L) h += `<dl class="info"><dt>유형</dt><dd>${esc(L.tier)}</dd><dt>최근 출제</dt><dd>${esc(L.recent)} <span class="muted small">(21·22·23·25년)</span></dd><dt>초점</dt><dd>${esc(L.focus)}</dd></dl>`;
  if (b.kind === 'B') h += bufferList() || '<p class="muted">밀린 것이 없어요.</p>';
  if (k.act) h += `<div class="grid-actions">
    <button class="btn primary wide" data-set="${b.id}" data-s="${s === 'done' ? '' : 'done'}">${s === 'done' ? '완료 취소' : '완료'}</button>
    <button class="btn soft" data-set="${b.id}" data-s="part">일부만</button><button class="btn soft" data-set="${b.id}" data-s="skip">미루기</button>
    ${['missed', 'part', 'skip'].includes(s) ? `<button class="btn soft wide" data-buffer="${b.id}">버퍼로 옮기기</button>` : ''}
    ${S.status[b.id] && s !== 'done' ? `<button class="btn soft wide" data-set="${b.id}" data-s="">표시 지우기</button>` : ''}</div>`;
  h += `<div class="grid-actions" style="margin-top:14px"><button class="btn soft" data-edit="${b.id}">고치기 · 옮기기</button><button class="btn soft danger" data-del="${b.id}">삭제</button></div>`;
  openSheet(h);
}
function openBacklog() {
  const bl = backlog();
  let h = `<h3>밀린 것 ${bl.length}개</h3><div class="meta">끝냈으면 "끝냈다", 나중에 할 거면 "버퍼로", 안 할 거면 "버림". ${esc(bufferHint())}</div>`;
  h += bl.length ? bl.map(x => `<div class="blitem"><div class="ti">${esc(title(x))}</div><div class="tx">${md(x.date)} ${x.start}–${x.end} · ${durTxt(mins(x))} · ${flagTxt(st(x))}</div>
    <div class="acts"><button class="btn small primary" data-set="${x.id}" data-s="done">끝냈다</button><button class="btn small soft" data-buffer="${x.id}">버퍼로</button><button class="btn small soft" data-edit="${x.id}">시간 정하기</button><button class="btn small soft danger" data-set="${x.id}" data-s="drop">버림</button></div></div>`).join('') : '<p class="empty">밀린 것이 없어요. 잘하고 있어요.</p>';
  openSheet(h);
}
function openEdit(id, newDate) {
  const b = id ? allBlocks().find(x => x.id === id) : { id: '', date: newDate, start: suggestStart(newDate), end: '', kind: 'U', text: '' };
  if (!b.end) b.end = fromMin(Math.min(toMin(b.start) + 60, 23 * 60 + 59));
  const dates = planDates(); if (!dates.includes(b.date)) dates.push(b.date);
  const kinds = ['U', 'P', 'R1', 'R2', 'R3', 'S', 'E', 'C', 'M', 'T', 'X'];
  openSheet(`<h3>${id ? '고치기 · 옮기기' : '할 일 추가'}</h3><div class="meta">${id ? '날짜·시간을 바꾸면 그대로 옮겨져요.' : '계획에 없던 공부·약속·일정을 넣어요.'}</div>
    <form id="editform" data-id="${esc(id)}">
    <div class="field"><label for="ef-title">제목</label><input id="ef-title" value="${esc(id ? title(b) : '')}" placeholder="예: 19강 오답 다시 보기" ${id && !S.edits[id]?.title && !b.title ? 'data-auto="1"' : ''}></div>
    <div class="field"><label for="ef-date">날짜</label><select id="ef-date">${dates.sort().map(d => `<option value="${d}" ${d === b.date ? 'selected' : ''}>${md(d)} ${wd(d)}</option>`).join('')}</select></div>
    <div class="two"><div class="field"><label for="ef-start">시작</label><input id="ef-start" type="time" value="${b.start}" step="300"></div><div class="field"><label for="ef-end">끝</label><input id="ef-end" type="time" value="${b.end}" step="300"></div></div>
    <div class="two"><div class="field"><label for="ef-kind">종류</label><select id="ef-kind">${kinds.map(k => `<option value="${k}" ${k === b.kind ? 'selected' : ''}>${KIND[k].label}</option>`).join('')}</select></div>
    <div class="field"><label for="ef-lec">강의(선택)</label><input id="ef-lec" type="number" inputmode="numeric" min="1" max="60" value="${b.lec || ''}"></div></div>
    <div class="field"><label for="ef-text">내용</label><textarea id="ef-text">${esc(b.text || '')}</textarea></div>
    <button type="submit" class="btn primary" style="width:100%">저장</button></form>`);
}
function suggestStart(date) {
  const bs = dayBlocks(date);
  const t = now();
  if (date === ymd(t)) return fromMin(Math.ceil(toMin(hm(t)) / 10) * 10);
  const buf = bs.find(b => b.kind === 'B');
  return buf ? buf.start : '20:00';
}
function openLecture(l) {
  const L = LEC[l], r = S.rev[l] || {}, p = p1Info(l);
  const T = (k, label, on, date) => `<button type="button" class="toggle" data-rev="${l}" data-k="${k}" aria-pressed="${on}">${label}<small>${on ? (date ? md(date) : '완료') : '아직'}</small></button>`;
  openSheet(`<div class="kind" style="color:var(--brand)">${esc(L.tier)} · ${esc(L.prof)}</div><h3>${l}강 ${esc(L.title)}</h3>
    <div class="meta">${L.p1 ? `1회독 계획 ${md(L.p1)} · ${durTxt(L.min)}` : '이미 1회독 완료'}${L.classDate ? ` · 수업 ${md(L.classDate)}` : ''}</div>
    <dl class="info"><dt>최근 출제</dt><dd>${esc(L.recent)} <span class="muted small">(21·22·23·25년)</span></dd><dt>J 문항</dt><dd>${L.jn}개</dd><dt>초점</dt><dd>${esc(L.focus || '—')}</dd></dl>
    <div class="toggles">${T('p1', '1회독', p.done, p.date)}${T('r1', 'R1 복습', !!r.r1 || L.done, r.r1)}${T('r2', '주제 회독', !!r.r2, r.r2)}${T('r3', '최종 회독', !!r.r3, r.r3)}</div>
    <p class="small muted">블록을 완료하면 자동으로 켜져요. 실제와 다르면 여기서 눌러 고치세요.</p>`);
}

function syncLog(L) { const g = id => document.getElementById(id); if (g('lg-sleep')) { L.sleep = g('lg-sleep').value; L.weak = g('lg-weak').value; L.memo = g('lg-memo').value; } }
/* ---------- 렌더 ---------- */
let tab = 'now';   // 열 때는 늘 '지금'부터
function render() {
  const v = document.getElementById('view');
  v.innerHTML = { now: renderNow, plan: renderPlan, progress: renderProgress, log: renderLog }[tab]();
  document.querySelectorAll('.tabbar button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  if (tab === 'plan') { const el = document.querySelector('.day[aria-pressed="true"]'); if (el) el.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  if (!document.getElementById('sheet').hidden) refreshSheet();
}
let sheetCtx = null;
function refreshSheet() { if (sheetCtx) sheetCtx(); }
function go(t) { tab = t; S.ui.tab = t; save(); closeSheet(); sheetCtx = null; render(); window.scrollTo(0, 0); }

document.addEventListener('click', e => {
  const t = e.target.closest('button,[data-close]'); if (!t) return;
  const d = t.dataset;
  if (d.close !== undefined) { closeSheet(); sheetCtx = null; return; }
  if (d.tab) return go(d.tab);
  if (d.undo !== undefined) { if (undoStack) { S = JSON.parse(undoStack); undoStack = null; save(); render(); toast('되돌렸어요'); } return; }
  if (d.set !== undefined) { setStatus(d.set, d.s || null); return; }
  if (d.toggle) { const b = allBlocks().find(x => x.id === d.toggle); setStatus(d.toggle, st(b) === 'done' ? null : 'done'); return; }
  if (d.open) { sheetCtx = () => openBlock(d.open); return openBlock(d.open); }
  if (d.backlog !== undefined) { sheetCtx = openBacklog; return openBacklog(); }
  if (d.buffer) return moveToBuffer(d.buffer);
  if (d.yield) return yieldTo(d.yield);
  if (d.more) { const b = allBlocks().find(x => x.id === d.more); if (!b) return; undoStack = snapshot(); S.edits[b.id] = Object.assign({}, S.edits[b.id], { end: fromMin(Math.min(toMin(b.end) + 10, 1439)) }); save(); render(); toast({ text: `${b.end} → ${fromMin(Math.min(toMin(b.end) + 10, 1439))}까지`, undo: true }); return; }
  if (d.edit) { sheetCtx = null; return openEdit(d.edit); }
  if (d.add) { sheetCtx = null; return openEdit('', d.add); }
  if (d.del) {
    if (!confirm('이 블록을 삭제할까요?')) return;
    undoStack = snapshot(); S.deleted[d.del] = true; delete S.status[d.del]; save(); closeSheet(); sheetCtx = null; render(); toast({ text: '삭제했어요', undo: true }); return;
  }
  if (d.day) { S.ui.day = d.day; save(); render(); return; }
  if (d.goday) { S.ui.day = d.goday; S.ui.planMode = 'day'; return go('plan'); }
  if (d.mode) { S.ui.planMode = d.mode; save(); render(); return; }
  if (d.lec) { sheetCtx = () => openLecture(+d.lec); return openLecture(+d.lec); }
  if (d.rev) {
    const l = +d.rev, k = d.k; undoStack = snapshot();
    S.rev[l] = S.rev[l] || {};
    const on = t.getAttribute('aria-pressed') === 'true';
    if (k === 'p1') { if (on) { delete S.rev[l].p1; S.rev[l].p1off = true; allBlocks().filter(b => b.kind === 'P' && b.lec == l).forEach(b => delete S.status[b.id]); } else { S.rev[l].p1 = ymd(now()); delete S.rev[l].p1off; } }
    else if (on) delete S.rev[l][k]; else S.rev[l][k] = ymd(now());
    save(); render(); return;
  }
  if (d.step) { const day = S.ui.logDay || ymd(now()); const L = S.logs[day] = S.logs[day] || {}; syncLog(L); L[d.step] = Math.max(0, (L[d.step] || 0) + +d.d); save(); render(); return; }
  if (d.cond) { const day = S.ui.logDay || ymd(now()); const L = S.logs[day] = S.logs[day] || {}; syncLog(L); L.cond = +d.cond; save(); render(); return; }
  if (d.savelog) {
    const L = S.logs[d.savelog] = S.logs[d.savelog] || {};
    L.sleep = document.getElementById('lg-sleep').value; L.weak = document.getElementById('lg-weak').value; L.memo = document.getElementById('lg-memo').value;
    L.saved = now().toISOString(); S.ui.logDay = null; save(); render(); toast('저장했어요'); return;
  }
  if (d.logday) { S.ui.logDay = d.logday; save(); render(); window.scrollTo(0, 0); return; }
  if (d.export !== undefined) {
    const blob = new Blob([JSON.stringify({ app: '9j-planner', v: 1, at: now().toISOString(), state: S }, null, 1)], { type: 'application/json' });
    const name = `9j-planner-backup-${ymd(now())}.json`;
    S.ui.lastBackup = now().toISOString(); save();
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: '9J 플래너 백업' }).catch(() => {}); render(); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); render(); return;
  }
  if (d.import !== undefined) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = async () => { try { const o = JSON.parse(await inp.files[0].text()); if (!o.state) throw 0; undoStack = snapshot(); S = Object.assign(blank(), o.state); save(); render(); toast({ text: '불러왔어요', undo: true }); } catch { toast('백업 파일이 아니에요'); } };
    inp.click(); return;
  }
  if (d.install !== undefined) { openSheet(`<h3>홈 화면에 추가</h3><p class="body">1. 사파리에서 이 주소를 연다.\n2. 아래 가운데 공유 버튼(네모에 위 화살표)을 누른다.\n3. "홈 화면에 추가"를 누른다.\n4. 홈 화면의 9J 아이콘으로 열면 앱처럼 전체 화면으로 열려요.</p>`); return; }
  if (d.reset !== undefined) { if (confirm('완료 표시·기록·수정한 일정을 모두 지울까요? 되돌릴 수 없어요.')) { S = blank(); save(); render(); toast('모두 지웠어요'); } return; }
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'editform') return;
  e.preventDefault();
  const id = e.target.dataset.id;
  const g = x => document.getElementById(x).value;
  const start = g('ef-start'), end = g('ef-end');
  if (!start || !end || toMin(end) <= toMin(start)) { toast('끝 시간이 시작보다 늦어야 해요'); return; }
  const tInp = document.getElementById('ef-title');
  const rec = { date: g('ef-date'), start, end, kind: g('ef-kind'), text: g('ef-text') };
  const lec = parseInt(g('ef-lec'), 10); rec.lec = lec >= 1 && lec <= 60 ? lec : undefined;
  undoStack = snapshot();
  if (id) {
    const orig = allBlocks().find(x => x.id === id);
    if (!(tInp.dataset.auto && tInp.value === title(orig))) rec.title = tInp.value || undefined;
    if (orig.date !== rec.date || orig.start !== rec.start) { rec.movedFrom = orig.movedFrom || `${orig.date.slice(5)} ${orig.start}`; rec.movedToBuffer = undefined; if (['missed', 'skip', 'part'].includes(st(orig))) delete S.status[id]; }
    S.edits[id] = Object.assign({}, S.edits[id], rec);
  } else {
    rec.id = 'u-' + Date.now().toString(36); rec.title = tInp.value || '할 일';
    S.added.push(rec);
  }
  save(); closeSheet(); sheetCtx = null; S.ui.day = rec.date; render(); toast({ text: id ? '고쳤어요' : '추가했어요', undo: true });
});

render();
setInterval(() => { document.querySelectorAll('[data-clock]').forEach(el => { el.textContent = hm(now()); }); }, 5000);
setInterval(() => { if (document.getElementById('sheet').hidden && !document.activeElement?.matches('input,textarea,select')) render(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
// 일정(하루)에서 좌우로 밀면 앞뒤 날짜
let touch0 = null;
document.getElementById('view').addEventListener('touchstart', e => { if (tab === 'plan' && (S.ui.planMode || 'day') === 'day' && !e.target.closest('.days')) touch0 = { x: e.touches[0].clientX, y: e.touches[0].clientY }; else touch0 = null; }, { passive: true });
document.getElementById('view').addEventListener('touchend', e => {
  if (!touch0) return;
  const dx = e.changedTouches[0].clientX - touch0.x, dy = e.changedTouches[0].clientY - touch0.y; touch0 = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
  const ds = planDates(), i = ds.indexOf(S.ui.day); const j = i + (dx < 0 ? 1 : -1);
  if (i < 0 || j < 0 || j >= ds.length) return;
  S.ui.day = ds[j]; save(); render();
}, { passive: true });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js');
})();
