'use strict';
/* global api, Terminal, FitAddon, SearchAddon, I18N */
const { tr } = I18N;

// ---------- helpers ----------
// 대화상자는 앱 밖의 별도 창으로 옮겨 띄우므로(아래 "대화상자"), id 로 찾을 때는 그 창들도 본다.
const popouts = new Map(); // 대화상자 id -> 그 대화상자를 띄운 창
const docOf = (w) => {
  try {
    return w.closed ? null : w.document;
  } catch {
    return null;
  }
};
const docs = () => [document, ...[...popouts.values()].map(docOf).filter(Boolean)];
const $ = (sel, root) => (root ? root.querySelector(sel) : docs().reduce((hit, d) => hit || d.querySelector(sel), null));
const $$ = (sel) => docs().flatMap((d) => [...d.querySelectorAll(sel)]);

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

// 작은 선 아이콘 (16x16, 직접 그린 경로). 외부 아이콘 묶음은 쓰지 않는다.
const ICONS = {
  plus: 'M8 3v10M3 8h10',
  grip: 'M3.5 5h9M3.5 8h9M3.5 11h9',
  chevDown: 'M4 6l4 4 4-4',
  chevRight: 'M6 4l4 4-4 4',
  foldAll: 'M4 2.5l4 4 4-4M4 13.5l4-4 4 4',
  unfoldAll: 'M4 6l4-4 4 4M4 10l4 4 4-4',
  folder: 'M2 4.5h4l1.5 1.5H14v6.5H2z',
  newFolder: 'M2 4.5h4l1.5 1.5H14v6.5H2zM8 8v3M6.5 9.5h3',
  terminal: 'M2 3h12v10H2zM4.5 6l2 2-2 2M8 10.5h3',
  sideLeft: 'M2 3h12v10H2zM6 3v10M3.5 5.5h1M3.5 7.5h1',
  sideRight: 'M2 3h12v10H2zM10 3v10M11.5 5.5h1M11.5 7.5h1',
  splitRow: 'M2 3h12v10H2zM8 3v10',
  splitCol: 'M2 3h12v10H2zM2 8h12',
  broadcast: 'M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4.8 11.2a4.5 4.5 0 0 1 0-6.4M11.2 4.8a4.5 4.5 0 0 1 0 6.4M2.7 13.3a7.5 7.5 0 0 1 0-10.6M13.3 2.7a7.5 7.5 0 0 1 0 10.6',
  files: 'M4 2h5l3 3v9H4zM9 2v3h3',
  upload: 'M8 11V3M4.5 6.5L8 3l3.5 3.5M3 13h10',
  download: 'M8 3v8M4.5 7.5L8 11l3.5-3.5M3 13h10',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3',
  up: 'M8 13V3M4 7l4-4 4 4',
  down: 'M8 3v10M4 9l4 4 4-4',
  list: 'M3 4h10M3 8h10M3 12h6',
  follow: 'M8 2v3M8 11v3M2 8h3M11 8h3M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  trash: 'M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.5 8.5h6l.5-8.5',
  edit: 'M3 13l.5-3L10.5 3l2.5 2.5L6 12.5zM9 4.5L11.5 7',
  copy: 'M5.5 5.5h7.5v7.5H5.5zM3 10.5V3h7.5',
  play: 'M5 3l8 5-8 5z',
  archive: 'M2 3h12v3H2zM3 6v7h10V6M6.5 8.5h3',
  restore: 'M3 9v4h10V9M8 10.5V3M5 6l3-3 3 3',
  task: 'M2 3h12v10H2zM6.5 5.5l4 2.5-4 2.5z',
  close: 'M4 4l8 8M12 4l-8 8',
  bolt: 'M9 2L4 9h4l-1 5 5-7H8z',
  search: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.5 10.5L14 14',
  select: 'M3 3h2M7 3h2M11 3h2M3 13h2M7 13h2M11 13h2M3 6.5v3M13 6.5v3',
  clear: 'M3 13h10M5 10l5-7 3 2-5 7H5z',
  prev: 'M10 3L5 8l5 5',
  next: 'M6 3l5 5-5 5',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.append(p);
  return svg;
}
// index.html 의 버튼 앞에 아이콘을 붙인다. 글자는 .lbl 안에 둬서 나중에 글자만 바꿀 수 있게 한다.
function decorate(id, name) {
  const b = $(`#${id}`);
  const lbl = h('span', { class: 'lbl' }, b.textContent);
  b.replaceChildren(icon(name), lbl);
}

// 언어를 바꿨을 때 다시 그릴 것들
const relabel = [];

const errMsg = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');

let toastTimer = 0;
function toast(text, isError = false) {
  const t = $('#toast');
  t.textContent = text;
  t.className = isError ? 'error' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : 3500);
}
const fail = (e) => toast(errMsg(e), true);

// 자동 복사 알림. 다른 알림(오류 등)을 덮지 않게 따로 띄운다. 글자 수에 줄바꿈은 세지 않는다.
let copiedTimer = 0;
function showCopied(text) {
  const el = $('#copied');
  el.textContent = tr`${[...text.replace(/[\r\n]/g, '')].length.toLocaleString()}자를 복사했습니다`;
  el.hidden = false;
  clearTimeout(copiedTimer);
  copiedTimer = setTimeout(() => { el.hidden = true; }, 1500);
}

// ---------- 툴팁 ----------
// 기본 툴팁(title)은 뜨는 데 1.5초쯤 걸리고 조절할 수 없어서 직접 띄운다.
// 마우스를 올린 요소의 title 은 data-tip 으로 옮겨, 기본 툴팁이 뒤늦게 겹쳐 뜨지 않게 한다.
const TIP_DELAY = 350;
const tipEl = h('div', { id: 'tip', hidden: true });
document.body.append(tipEl);
let tipTimer = 0;
let tipFor = null;
function hideTip() {
  clearTimeout(tipTimer);
  tipFor = null;
  tipEl.hidden = true;
}
function onTipOver(e) {
  const el = e.target.closest?.('[title], [data-tip]');
  if (el?.hasAttribute('title')) {
    el.dataset.tip = el.getAttribute('title');
    el.removeAttribute('title');
  }
  if (el === tipFor) return;
  hideTip();
  if (!el?.dataset.tip) return;
  tipFor = el;
  tipTimer = setTimeout(() => {
    if (!el.isConnected || tipFor !== el) return;
    // 대화상자는 다른 것 위에 따로 그려지므로, 그 안의 요소라면 툴팁도 대화상자 안에 넣어야 보인다.
    (el.closest('dialog') || el.ownerDocument.body).append(tipEl);
    tipEl.textContent = el.dataset.tip;
    tipEl.hidden = false;
    const view = el.ownerDocument.defaultView;
    const r = el.getBoundingClientRect();
    const t = tipEl.getBoundingClientRect();
    const top = r.bottom + 8 + t.height > view.innerHeight - 6 ? r.top - t.height - 8 : r.bottom + 8;
    tipEl.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - t.width / 2, view.innerWidth - t.width - 6))}px`;
    tipEl.style.top = `${Math.max(6, top)}px`;
  }, TIP_DELAY);
}
function watchTips(doc) {
  doc.addEventListener('mouseover', onTipOver);
  for (const type of ['mousedown', 'keydown', 'wheel', 'dragstart']) doc.addEventListener(type, hideTip, true);
  doc.addEventListener('mouseleave', hideTip);
}
watchTips(document);
window.addEventListener('blur', hideTip);

let idSeq = 0;
const newId = () => `${Date.now().toString(36)}-${(idSeq++).toString(36)}`;

// 화면 설정(패널 열림 여부 등)은 이 Mac 에만 기억한다. 비밀값이나 세션 정보는 여기에 두지 않는다.
const pref = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(`pref:${key}`)) ?? fallback; } catch { return fallback; }
};
const setPref = (key, value) => {
  try { localStorage.setItem(`pref:${key}`, JSON.stringify(value)); } catch {}
};

// ---------- state ----------
const S = {
  sessions: [], folders: [], snippets: [], deploys: [], tabs: [], activeTab: null, panes: new Map(),
  collapsed: new Set(), order: {}, taskTree: { root: [], folders: [] }, taskCollapsed: new Set(), archiveOpen: false, taskArchiveOpen: false, filter: '', sftpOpen: false, sideOpen: true, follow: pref('follow', true) !== false,
  fontSize: 13,
};
const FONT_SIZE = { min: 9, max: 24, base: 13 };
const clampFont = (n) => Math.min(FONT_SIZE.max, Math.max(FONT_SIZE.min, Math.round(Number(n) || FONT_SIZE.base)));
S.fontSize = clampFont(pref('fontSize', FONT_SIZE.base));
const sessionById = (id) => S.sessions.find((s) => s.id === id);
const tabById = (id) => S.tabs.find((t) => t.id === id);
const curTab = () => tabById(S.activeTab);
const activePane = () => S.panes.get(curTab()?.active);

function paneIds(node, out = []) {
  if (!node) return out;
  if (node.type === 'pane') out.push(node.id);
  else { paneIds(node.a, out); paneIds(node.b, out); }
  return out;
}
const tabPanes = (tab) => paneIds(tab?.root).map((id) => S.panes.get(id)).filter(Boolean);

function applyState(state) {
  S.sessions = state.sessions;
  S.folders = state.folders;
  S.order = state.order || {};
  syncEnv();
  S.snippets = state.snippets || [];
  S.deploys = state.deploys || [];
  S.taskTree = state.taskTree || { root: S.deploys.map((dp) => `t:${dp.id}`), folders: [] };
  if (state.lang && state.lang !== I18N.getLang()) return setLang(state.lang);
  renderTree();
  renderSnippets();
  renderDeploys();
}

// ---------- context menu ----------
// 열려 있는 메뉴: { items: [{ it, el }], cur }. 메뉴가 떠 있는 동안에는 키보드로도 고를 수 있다.
let openMenu = null;
function closeMenu() {
  openMenu = null;
  document.querySelectorAll('.ctx').forEach((m) => m.remove());
}
const HOT_LABEL = { Enter: '↵', Backspace: '⌫' };
const hotMatch = (hot, e) => (hot === 'Enter' ? e.key === 'Enter' : hot === 'Backspace' ? e.key === 'Backspace' || e.key === 'Delete'
  : e.code === `${/\d/.test(hot) ? 'Digit' : 'Key'}${hot}`);
// 메뉴가 떠 있을 때의 키: 위/아래로 옮기고 Enter 로 실행, Esc 로 닫기, 항목 옆에 적힌 글자 키로 바로 실행.
// 한글 입력 상태에서도 되도록 글자는 자판 위치(code)로 본다. Cmd 조합은 메뉴를 닫고 평소 단축키로 넘긴다.
window.addEventListener('keydown', (e) => {
  if (!openMenu) return;
  if (e.metaKey || e.ctrlKey) { closeMenu(); return; }
  e.preventDefault();
  e.stopPropagation();
  const { items } = openMenu;
  // keepFocus: 그 항목이 포커스를 직접 옮긴다 (찾기는 찾기 칸으로). 이때는 터미널로 되돌리지 않는다.
  const pick = (entry) => { closeMenu(); entry.it.run(); if (!entry.it.keepFocus) focusActive(); };
  if (e.key === 'Escape') { closeMenu(); focusActive(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const n = items.length;
    openMenu.cur = openMenu.cur < 0 ? (e.key === 'ArrowDown' ? 0 : n - 1) : (openMenu.cur + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    items.forEach((x, i) => x.el.classList.toggle('cur', i === openMenu.cur));
    return;
  }
  if (e.key === 'Enter' && openMenu.cur >= 0) return pick(items[openMenu.cur]);
  const hit = items.find((x) => x.it.hot && hotMatch(x.it.hot, e));
  if (hit) pick(hit);
}, true);
function menu(e, items) {
  e.preventDefault();
  e.stopPropagation();
  closeMenu();
  // it: { label, run, icon (선택), danger, key (선택: 같은 동작의 전역 단축키 표시), hot (선택: 메뉴가 떠 있을 때만 듣는 키) }
  const entries = [];
  const m = h('div', { class: 'ctx' }, items.filter(Boolean).map((it) => {
    if (it === '-') return h('div', { class: 'sep' });
    const hint = it.key || (it.hot && (HOT_LABEL[it.hot] || it.hot));
    const el = h('div', { class: `item${it.danger ? ' danger' : ''}`, onclick: () => { closeMenu(); it.run(); } },
      it.icon ? icon(it.icon) : h('span', { class: 'ic' }), h('span', { class: 'ml' }, it.label), hint && h('span', { class: 'mk' }, hint));
    entries.push({ it, el });
    return el;
  }));
  document.body.append(m);
  openMenu = { items: entries, cur: -1 };
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(4, Math.min(e.clientX, innerWidth - r.width - 4))}px`;
  m.style.top = `${Math.max(4, Math.min(e.clientY, innerHeight - r.height - 4))}px`;
}
document.addEventListener('mousedown', (e) => { if (!e.target.closest?.('.ctx')) closeMenu(); }, true);
window.addEventListener('blur', closeMenu);

// ---------- 대화상자 ----------
// 대화상자는 앱 창 밖으로도 옮길 수 있게 별도의 작은 창(window.open 의 빈 창)으로 옮겨 띄운다.
// 그 창에는 앱 API 가 없다. 내용과 동작은 모두 이 화면의 코드가 그대로 맡으므로 저장과 비밀값 처리 경로는 같다.
// 창은 앱 본체처럼 신호등 버튼만 있고, 맨 위 제목 띠를 잡아 옮긴다. 빨간 버튼, Esc, Cmd+W 로 닫는다.
// 창을 열 수 없으면 앱 창 안에 띄우고(오른쪽 위 닫기 버튼), 제목 줄을 끌어 옮긴다.
const POP_PREFIX = 'soldeck-dlg-';
let popSeq = 0;
const popStop = new Map(); // 대화상자 id -> 꺼낸 창에 걸어 둔 감시를 끄는 함수
const dlgPos = new Map(); // 대화상자 id -> 마지막으로 둔 화면 위치. 앱을 켜 둔 동안 다시 열면 그 자리에 뜬다.
// 창을 열기 전에 내용 크기를 재서, 처음부터 맞는 크기와 자리로 연다 (작게 떴다가 커지며 튀지 않게).
// 너비는 앱 안에 띄울 때의 너비 그대로, 높이는 꺼낸 창 모양(popped)으로 잰다. popped 는 붙인 채로 돌려준다.
function measureDlg(dlg) {
  dlg.classList.add('measure');
  const width = Math.ceil(dlg.getBoundingClientRect().width);
  dlg.style.width = `${width}px`;
  dlg.classList.add('popped');
  const height = Math.ceil(dlg.getBoundingClientRect().height);
  dlg.style.width = '';
  dlg.classList.remove('measure');
  return { width, height };
}
function popOut(dlg) {
  const size = measureDlg(dlg);
  const width = Math.min(size.width, screen.availWidth - 40);
  const height = Math.min(size.height, screen.availHeight - 40);
  const at = dlgPos.get(dlg.id);
  const left = Math.round(at ? at.x : screenX + (outerWidth - width) / 2);
  const top = Math.round(at ? at.y : screenY + Math.max(40, (outerHeight - height) / 3));
  let w = null;
  try {
    // 이름을 매번 새로 지어, 막 닫히는 중인 같은 이름의 창을 다시 집지 않게 한다.
    w = window.open('', `${POP_PREFIX}${dlg.id}-${++popSeq}`, `width=${width},height=${height},left=${left},top=${top}`);
    if (!w?.document?.body) throw new Error('no window');
    // 빈 창의 문서는 옛 호환 모드라 높이 계산이 앱 화면과 조금 다르다. 표준 모드 문서로 다시 써서 같은 모양으로 그린다.
    // 이 문서는 스크립트를 싣지 않는다 (동작은 모두 앱 화면의 코드가 맡는다).
    w.document.open();
    w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"></head><body></body></html>`);
    w.document.close();
  } catch {
    w?.close();
    dlg.classList.remove('popped');
    return null;
  }
  const doc = w.document;
  doc.title = $('h3', dlg)?.textContent || 'SolDeck';
  doc.documentElement.lang = document.documentElement.lang;
  // 스타일이 적용되기 전의 맨 모습이 잠깐 보이지 않게 가려 둔다 (입력 칸에 포커스는 줄 수 있어야 해서 투명도로 가린다).
  doc.body.style.opacity = '0';
  const css = doc.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('style.css', location.href).href;
  const reveal = () => { doc.body.style.opacity = ''; };
  css.onload = reveal;
  css.onerror = reveal;
  doc.head.append(css);
  doc.body.className = 'popout';
  doc.body.append(dlg);
  popouts.set(dlg.id, w);
  watchTips(doc);
  // 단계를 더하거나 입력 칸이 늘어 내용이 창보다 길어지면, 화면 아래쪽 여유만큼 창을 늘린다 (줄이는 것은 사용자에게 맡긴다).
  // 창 크기는 조금 늦게 바뀌므로, 늘린 뒤 모자란 만큼을 몇 번 더 확인한다.
  const fit = (tries = 3) => {
    if (w.closed || popouts.get(dlg.id) !== w) return;
    const body = $('.dlg-body', dlg);
    const extra = Math.max(dlg.scrollHeight - dlg.clientHeight, body ? body.scrollHeight - body.clientHeight : 0);
    const room = w.screen.availTop + w.screen.availHeight - (w.screenY + w.outerHeight) - 8;
    if (extra <= 0 || room <= 0) return;
    w.resizeBy(0, Math.min(extra, room));
    if (tries > 1) setTimeout(() => fit(tries - 1), 80);
  };
  const grow = new MutationObserver(() => w.requestAnimationFrame(() => fit()));
  grow.observe(dlg, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });
  popStop.set(dlg.id, () => grow.disconnect());
  // 창을 직접 닫으면(빨간 버튼, Cmd+W) 대화상자를 앱 화면으로 되돌리고 닫힘을 알린다.
  // 앞서 닫은 창의 늦은 알림이 새로 연 창을 닫지 않도록, 자기 창일 때만 되돌린다.
  w.addEventListener('pagehide', () => restoreDlg(dlg, w));
  const watch = setInterval(() => {
    if (!w.closed) return;
    clearInterval(watch);
    restoreDlg(dlg, w);
  }, 500);
  return w;
}
function restoreDlg(dlg, from = null) {
  const w = popouts.get(dlg.id);
  if (!w || (from && from !== w)) return;
  popouts.delete(dlg.id);
  popStop.get(dlg.id)?.();
  popStop.delete(dlg.id);
  try {
    if (!w.closed && w.outerWidth > 0) dlgPos.set(dlg.id, { x: w.screenX, y: w.screenY });
  } catch {}
  dlg.classList.remove('popped');
  document.body.append(dlg);
  if (dlg.open) dlg.close();
  if (!w.closed) w.close();
}
let dlgZ = 50;
const raiseDlg = (dlg) => { dlg.style.zIndex = String(++dlgZ); };
function placeDlg(dlg, left, top) {
  const r = dlg.getBoundingClientRect();
  dlg.style.left = `${Math.round(Math.max(8 - r.width + 80, Math.min(left, innerWidth - 80)))}px`;
  dlg.style.top = `${Math.round(Math.max(0, Math.min(top, innerHeight - 40)))}px`;
}
function openDlg(dlg) {
  const w = popouts.get(dlg.id);
  if (w && !w.closed) {
    // 이미 떠 있으면 내용만 바뀐 것이다 (다른 작업을 눌렀을 때 등). 창 이름을 맞추고 앞으로 가져온다.
    w.document.title = $('h3', dlg)?.textContent || 'SolDeck';
    w.focus();
    return;
  }
  if (dlg.open) { raiseDlg(dlg); return; }
  if (popOut(dlg)) { dlg.show(); return; }
  if (dlg.id === 'promptDlg') dlg.showModal();
  else dlg.show();
  raiseDlg(dlg);
  const r = dlg.getBoundingClientRect();
  placeDlg(dlg, (innerWidth - r.width) / 2, Math.max(36, (innerHeight - r.height) / 3));
}
for (const dlg of document.querySelectorAll('dialog')) {
  const head = $('h3', dlg);
  // 처음 한 번 만드는 버튼이라 tr 대신 한국어를 그대로 두고, 아래 staticTexts 가 언어를 바꿀 때 고쳐 쓴다.
  dlg.prepend(h('button', { type: 'button', class: 'dlg-x', title: '닫기 (Esc)', onclick: () => dlg.close() }, icon('close')));
  // 다른 close 처리보다 먼저 등록해, 대화상자를 앱 화면으로 되돌린 뒤 포커스를 옮기게 한다.
  dlg.addEventListener('close', () => restoreDlg(dlg));
  dlg.addEventListener('mousedown', () => raiseDlg(dlg));
  dlg.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    e.preventDefault();
    dlg.close();
  });
  head?.classList.add('dlg-handle');
  head?.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || popouts.has(dlg.id)) return;
    e.preventDefault();
    const r = dlg.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    const move = (ev) => placeDlg(dlg, ev.clientX - dx, ev.clientY - dy);
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
}
addEventListener('resize', () => {
  for (const dlg of document.querySelectorAll('dialog[open]')) placeDlg(dlg, parseFloat(dlg.style.left) || 0, parseFloat(dlg.style.top) || 0);
});
// 대화상자를 쓰는 중이면(그 창이 앞에 있거나 포커스가 그 안에 있으면) 터미널로 포커스를 빼앗지 않고, 단축키도 그 입력에 맡긴다.
const inDialog = () => !!document.activeElement?.closest?.('dialog[open]') || [...popouts.values()].some((w) => !!docOf(w)?.hasFocus());
const promptOpen = () => !!$('#promptDlg')?.open;

// ---------- text prompt dialog (로컬 입력과 메인 프로세스 요청이 함께 쓴다) ----------
let promptChain = Promise.resolve();
function askText({ title, value = '', secret = false }) {
  const run = () => new Promise((resolve) => {
    const dlg = $('#promptDlg');
    const input = $('#promptInput');
    let result = null;
    $('#promptTitle').textContent = title;
    input.type = secret ? 'password' : 'text';
    input.value = value;
    $('#promptForm').onsubmit = (e) => { e.preventDefault(); result = input.value; dlg.close(); };
    $('#promptCancel').onclick = () => dlg.close();
    dlg.onclose = () => { input.value = ''; resolve(result); focusActive(); };
    openDlg(dlg);
    input.select();
  });
  const p = promptChain.then(run);
  promptChain = p.catch(() => {});
  return p;
}
api.on('ui:error', (text) => toast(text, true));
api.on('ui:fullscreen', (on) => document.body.classList.toggle('fullscreen', !!on));
api.on('ui:prompt', async ({ id, text, secret }) => {
  api.promptReply(id, await askText({ title: text, secret }));
});

// ---------- session tree ----------
const parentOf = (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '');
const sessionsIn = (folder) => S.sessions.filter((s) => !s.archived && ((s.folder || '') === folder || (s.folder || '').startsWith(`${folder}/`)));

// ---------- 모두 접기, 모두 펴기 ----------
// 제목 줄의 버튼 하나로 오간다: 펴진 폴더가 하나라도 있으면 모두 접고, 모두 접혀 있으면 모두 편다. 폴더가 없으면 버튼을 숨긴다.
const FOLDS = {
  tree: { btn: '#btnFoldTree', names: () => S.folders, set: () => S.collapsed, draw: () => renderTree(), off: () => !!S.filter.trim() },
  tasks: { btn: '#btnFoldTasks', names: () => S.taskTree.folders.map((f) => f.name), set: () => S.taskCollapsed, draw: () => renderDeploys(), off: () => false },
};
const anyOpen = (list) => list.names().some((f) => !list.set().has(f));
function foldAll(list, fold) {
  list.set().clear();
  if (fold) for (const f of list.names()) list.set().add(f);
  list.draw();
}
function renderFoldBtn(list) {
  const b = $(list.btn);
  const open = anyOpen(list);
  b.hidden = !list.names().length || list.off(); // 검색 중에는 늘 펴서 보여 주므로 쓸 일이 없다
  b.dataset.tip = open ? tr`폴더 모두 접기` : tr`폴더 모두 펴기`;
  b.replaceChildren(icon(open ? 'foldAll' : 'unfoldAll'));
}
for (const list of Object.values(FOLDS)) $(list.btn).onclick = () => foldAll(list, anyOpen(list));
const foldItems = (list) => (list.names().length ? [
  { label: tr`폴더 모두 접기`, icon: 'foldAll', hot: 'C', run: () => foldAll(list, true) },
  { label: tr`폴더 모두 펴기`, icon: 'unfoldAll', hot: 'O', run: () => foldAll(list, false) },
] : []);

// ---------- 보관함 ----------
// 보관한 세션과 작업은 각 목록 맨 아래의 "보관함"에 모아 보인다 (평소에는 접혀 있고, 하나도 없으면 나오지 않는다).
const archiveHead = (count, open, toggle) => h('div', { class: 'node archive-head', onclick: toggle },
  h('span', { class: 'caret' }, icon(open ? 'chevDown' : 'chevRight')), icon('archive'), h('span', { class: 'label' }, tr`보관함`), h('span', { class: 'sub' }, String(count)));
const restoreBtn = (run) => h('button', { class: 'restore', title: tr`보관함에서 꺼내기`, onclick: (e) => { e.stopPropagation(); run(); }, ondblclick: (e) => e.stopPropagation() }, icon('restore'));
const archiveSession = (s, on) => api.store.archiveSession(s.id, on).then(applyState, fail);
const archiveDeploy = (dp, on) => api.store.archiveDeploy(dp.id, on).then(applyState, fail);

// ---------- 환경 (개발, QA, 운영) ----------
// 세션에 정해 둔 환경을 목록, 탭, 터미널 창에 색으로 보여 준다. 운영 세션은 되돌리기 어려운 동작(작업 실행, 동시 입력 켜기,
// 여러 줄 붙여넣기) 전에 한 번 더 확인받는다. 환경을 정하지 않은 세션은 전과 똑같이 동작한다.
const ENV_NAMES = { dev: () => tr`개발`, qa: () => 'QA', prod: () => tr`운영` };
const envOf = (sessionId) => { const env = sessionById(sessionId)?.env; return Object.hasOwn(ENV_NAMES, env) ? env : ''; };
const envBadge = (env) => (env ? h('span', { class: `env env-${env}` }, ENV_NAMES[env]()) : null);
const isProd = (pane) => envOf(pane?.sessionId) === 'prod';
// 열려 있는 터미널 창의 표시를 지금의 세션 설정에 맞춘다 (세션을 고친 뒤에도 바로 반영되게).
function syncEnv() {
  for (const pane of S.panes.values()) {
    const env = envOf(pane.sessionId);
    pane.el.classList.remove('env-dev', 'env-qa', 'env-prod');
    if (env) pane.el.classList.add(`env-${env}`);
    $('.pane-env', pane.el).replaceChildren(...[envBadge(env)].filter(Boolean));
  }
  renderTabs();
}

// 세션과 폴더 줄을 끌어 자리를 바꾼다. 폴더와 세션은 한 단계 안에서 자유롭게 섞어 놓을 수 있다.
// - 줄의 위쪽이나 아래쪽에 놓으면 그 줄의 앞이나 뒤로 간다 (다른 폴더의 줄이면 그 폴더로 옮겨진다).
// - 폴더 줄의 가운데에 놓으면 그 폴더 안으로 들어간다. 목록의 빈 곳에 놓으면 맨 위 단계의 끝으로 간다.
// 놓을 자리는 선(앞, 뒤)이나 테두리(안으로)로 보여 준다. 검색 중에는 끌 수 없다 (보이는 순서가 전체 순서가 아니므로).
// 줄의 열쇠: 세션은 's:<id>', 폴더는 'f:<경로>'. S.order[폴더 경로] 가 그 폴더 바로 아래 줄들의 순서다.
let dragKey = null;
let dropAt = null; // { parent, beforeKey }
// 폴더 이름이 곧 열쇠라서 __proto__ 같은 이름도 올 수 있다. 자기 것으로 적힌 값만 읽는다.
const orderOf = (folder) => (Object.hasOwn(S.order, folder) && Array.isArray(S.order[folder]) ? S.order[folder] : []);
function markDrop(el, cls) {
  for (const n of $$('#tree .drop-before, #tree .drop-after, #tree .drop-into')) n.classList.remove('drop-before', 'drop-after', 'drop-into');
  if (el) el.classList.add(cls);
}
// 끄는 것이 폴더일 때, 자기 자신이나 자기 하위로는 옮길 수 없다.
const canDropIn = (parent) => {
  if (!dragKey?.startsWith('f:')) return true;
  const f = dragKey.slice(2);
  return parent !== f && !parent.startsWith(`${f}/`);
};
function dragOverRow(e, key, parent, intoFolder) {
  if (!dragKey || key === dragKey) return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const y = (e.clientY - r.top) / r.height;
  // 폴더 줄은 가운데(안으로)와 위아래 가장자리(앞, 뒤)로 나눈다. 세션 줄은 위아래 반씩이다.
  const zone = intoFolder != null && y > 0.3 && y < 0.7 ? 'into' : y < 0.5 ? 'before' : 'after';
  let at;
  if (zone === 'into') {
    at = { parent: intoFolder, beforeKey: null };
  } else {
    const keys = orderOf(parent).filter((k) => k !== dragKey);
    const next = keys[keys.indexOf(key) + 1] || null;
    at = { parent, beforeKey: zone === 'before' ? key : next };
  }
  if (!canDropIn(at.parent)) return;
  e.preventDefault();
  e.stopPropagation();
  e.dataTransfer.dropEffect = 'move';
  dropAt = at;
  markDrop(el, `drop-${zone}`);
}
const rowDrag = (key) => ({
  draggable: 'true',
  ondragstart: (e) => {
    dragKey = key;
    dropAt = null;
    e.currentTarget.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
  },
  ondragend: (e) => {
    e.currentTarget.classList.remove('dragging');
    dragKey = null;
    dropAt = null;
    markDrop(null);
  },
});
// 줄마다의 처리보다 먼저 놓을 자리를 비운다. 놓을 수 없는 줄 위로 옮겨 가면 앞서 표시한 자리가 남지 않아야 한다
// (남아 있으면 거기서 손을 뗐을 때 엉뚱한 자리로 옮겨진다).
$('#tree').addEventListener('dragover', () => {
  if (!dragKey) return;
  dropAt = null;
  markDrop(null);
}, true);
$('#tree').addEventListener('dragover', (e) => {
  if (!dragKey || e.target !== e.currentTarget) return;
  e.preventDefault();
  e.stopPropagation();
  dropAt = { parent: '', beforeKey: null };
});
$('#tree').addEventListener('drop', (e) => {
  if (!dragKey) return;
  e.preventDefault();
  e.stopPropagation();
  const key = dragKey;
  const at = dropAt;
  dragKey = null;
  dropAt = null;
  markDrop(null);
  if (!at) return;
  api.store.moveItem(key, at.parent, at.beforeKey).then((r) => {
    // 폴더가 다른 폴더 안으로 들어가면 경로가 바뀐다. 접어 둔 상태도 새 경로로 옮긴다.
    if (r.moved) S.collapsed = new Set([...S.collapsed].map((x) => (x === r.moved.from ? r.moved.to : x.startsWith(`${r.moved.from}/`) ? r.moved.to + x.slice(r.moved.from.length) : x)));
    applyState(r.state);
  }, fail);
});

function renderTree() {
  renderFoldBtn(FOLDS.tree);
  const q = S.filter.trim().toLowerCase();
  const match = (s) => !q || s.name.toLowerCase().includes(q) || s.host.toLowerCase().includes(q);
  const live = new Set([...S.panes.values()].filter((p) => p.state === 'ready').map((p) => p.sessionId));
  const pad = (depth) => `padding-left:${8 + depth * 14}px`;
  const grip = (title) => !q && h('span', { class: 'tree-grip', title }, icon('grip'));

  const folderRow = (f, depth, open) => h('div', {
    class: 'node folder', style: pad(depth), 'data-path': f,
    onclick: () => { if (S.collapsed.has(f)) S.collapsed.delete(f); else S.collapsed.add(f); renderTree(); },
    oncontextmenu: (e) => folderMenu(e, f),
    ...(q ? {} : rowDrag(`f:${f}`)),
    ondragover: (e) => dragOverRow(e, `f:${f}`, parentOf(f), f),
  }, grip(tr`끌어서 순서를 바꾸거나 다른 폴더로 옮기기`), h('span', { class: 'caret' }, icon(open ? 'chevDown' : 'chevRight')), h('span', { class: 'label' }, f.split('/').pop()));

  const sessionRow = (s, depth) => h('div', {
    class: `node session${live.has(s.id) ? ' live' : ''}`, style: pad(depth), 'data-id': s.id,
    title: `${s.user}@${s.host}:${s.port}${s.jumpId ? tr`  (점프: ${sessionById(s.jumpId)?.name || '?'})` : ''}${s.steps?.length ? tr`  (자동 입력 ${s.steps.length}단계)` : ''}`,
    ondblclick: () => openTab([s.id]),
    oncontextmenu: (e) => sessionMenu(e, s),
    ...(q ? {} : rowDrag(`s:${s.id}`)),
    ondragover: (e) => dragOverRow(e, `s:${s.id}`, s.folder || '', null),
  }, grip(tr`끌어서 순서를 바꾸거나 폴더로 옮기기`),
  h('span', { class: 'dot' }), h('span', { class: 'label' }, s.name), envBadge(envOf(s.id)), s.name !== s.host && h('span', { class: 'sub' }, s.host));

  // 한 폴더 바로 아래의 줄들을 정해 둔 순서대로 그린다. 검색 중에는 맞는 세션이 있는 폴더만 남긴다.
  const build = (folder, depth) => {
    const out = [];
    for (const key of orderOf(folder)) {
      if (key.startsWith('f:')) {
        const f = key.slice(2);
        const kids = build(f, depth + 1);
        if (q && !kids.length) continue;
        const open = q || !S.collapsed.has(f);
        out.push(folderRow(f, depth, open));
        if (open) out.push(...kids);
      } else {
        const s = sessionById(key.slice(2));
        if (s && !s.archived && match(s)) out.push(sessionRow(s, depth));
      }
    }
    return out;
  };

  const nodes = build('', 0);
  $('#tree').replaceChildren(...(nodes.length ? nodes : [h('div', { class: 'tree-empty' },
    q ? tr`검색 결과가 없습니다.` : tr`세션이 없습니다. 위의 "+ 세션"으로 추가하거나 아래에서 ~/.ssh/config 를 가져오세요.`)]));

  // 검색 중에는 보관한 세션도 찾아서 펼쳐 보여 준다.
  const kept = S.sessions.filter((s) => s.archived && match(s));
  if (!kept.length) return;
  const open = !!q || S.archiveOpen;
  if (q && !nodes.length) $('#tree').replaceChildren();
  $('#tree').append(archiveHead(kept.length, open, () => { S.archiveOpen = !S.archiveOpen; renderTree(); }));
  if (open) $('#tree').append(...kept.map((s) => h('div', {
    class: `node session archived${live.has(s.id) ? ' live' : ''}`, 'data-id': s.id, title: `${s.folder ? `${s.folder}/` : ''}${s.name}\n${s.user}@${s.host}:${s.port}`,
    ondblclick: () => openTab([s.id]),
    oncontextmenu: (e) => sessionMenu(e, s),
  }, h('span', { class: 'dot' }), h('span', { class: 'label' }, s.name), envBadge(envOf(s.id)), restoreBtn(() => archiveSession(s, false)))));
}

function sessionMenu(e, s) {
  menu(e, [
    { label: tr`새 탭에서 열기`, icon: 'terminal', hot: 'Enter', run: () => openTab([s.id]) },
    { label: tr`오른쪽에 분할로 열기`, icon: 'splitRow', hot: 'R', run: () => splitPane('row', s.id) },
    { label: tr`아래에 분할로 열기`, icon: 'splitCol', hot: 'B', run: () => splitPane('col', s.id) },
    '-',
    { label: tr`편집`, icon: 'edit', hot: 'E', run: () => editSession(s) },
    { label: tr`복제`, icon: 'copy', hot: 'C', run: () => api.store.duplicateSession(s.id).then(applyState, fail) },
    s.archived ? { label: tr`보관함에서 꺼내기`, icon: 'restore', hot: 'A', run: () => archiveSession(s, false) }
      : { label: tr`보관`, icon: 'archive', hot: 'A', run: () => archiveSession(s, true) },
    { label: tr`삭제`, icon: 'trash', hot: 'Backspace', danger: true, run: () => api.store.deleteSession(s.id).then(applyState, fail) },
  ]);
}

function folderMenu(e, f) {
  const inside = sessionsIn(f);
  menu(e, [
    inside.length > 0 && { label: tr`전체를 한 탭에 분할로 열기 (${inside.length}개)`, icon: 'terminal', hot: 'Enter', run: () => openTab(inside.map((s) => s.id)) },
    inside.length > 0 && '-',
    { label: tr`여기에 새 세션`, icon: 'plus', hot: 'N', run: () => editSession(null, { folder: f }) },
    { label: tr`하위 폴더 만들기`, icon: 'newFolder', hot: 'F', run: () => newFolder(f) },
    { label: tr`이름 바꾸기`, icon: 'edit', hot: 'E', run: () => renameFolder(f) },
    '-',
    ...foldItems(FOLDS.tree),
    '-',
    { label: tr`폴더 삭제`, icon: 'trash', hot: 'Backspace', danger: true, run: () => api.store.deleteFolder(f).then(applyState, fail) },
  ]);
}

// 폴더 이름 바꾸기. 하위 폴더와 그 안의 세션도 따라가고, 접어 둔 상태도 새 이름으로 옮긴다.
async function renameFolder(f) {
  const cur = f.split('/').pop();
  const name = await askText({ title: tr`폴더 "${cur}"의 새 이름`, value: cur });
  if (name == null || name.trim() === cur) return;
  try {
    const r = await api.store.renameFolder(f, name);
    S.collapsed = new Set([...S.collapsed].map((x) => (x === f ? r.path : x.startsWith(`${f}/`) ? r.path + x.slice(f.length) : x)));
    applyState(r.state);
  } catch (e) {
    fail(e);
  }
}

async function newFolder(parent = '') {
  const name = await askText({ title: parent ? tr`"${parent}" 아래 새 폴더 이름` : tr`새 폴더 이름` });
  if (!name?.trim()) return;
  api.store.addFolder(parent ? `${parent}/${name}` : name).then(applyState, fail);
}

// ---------- 자주 쓰는 명령 ----------
// 명령은 터미널 창의 "명령" 버튼에서 고른다. 고치거나 지우는 일은 "명령 관리" 창에서 한다.
function renderSnippets() {
  const rows = S.snippets.map((sn) => h('div', { class: 'snip-row', title: sn.command },
    h('div', { class: 'snip-text' }, h('span', { class: 'label' }, sn.name), h('span', { class: 'snip-cmd' }, sn.command)),
    h('button', { type: 'button', class: 'x', title: tr`편집`, onclick: () => editSnippet(sn) }, icon('edit')),
    h('button', { type: 'button', class: 'x', title: tr`삭제`, onclick: () => api.store.deleteSnippet(sn.id).then(applyState, fail) }, icon('trash'))));
  $('#snippets').replaceChildren(...(rows.length ? rows : [h('div', { class: 'snip-empty' }, tr`"+ 명령"으로 자주 쓰는 명령을 저장하세요.`)]));
}
$('#snippetsClose').onclick = () => $('#snippetsDlg').close();
$('#snippetsDlg').addEventListener('close', () => focusActive());

const shellQuote = (p) => (/^[\w./@:+-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`);

// 서버가 준 파일 이름에 제어 문자(Ctrl+C, 줄바꿈 등)가 있으면 터미널에 넣는 순간 따옴표를 벗어나 명령으로 실행될 수 있다.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

// 현재 터미널에 명령을 넣는다. 실행(Enter)은 사용자가 직접 한다.
function runSnippet(sn) {
  const pane = activePane();
  if (pane?.state !== 'ready') return toast(tr`연결된 터미널이 없습니다`, true);
  const here = S.sftpOpen && F.paneId === pane.id;
  let cmd = sn.command;
  if (cmd.includes('{file}')) {
    const names = here ? [...F.sel] : [];
    if (!names.length) return toast(tr`SFTP 패널에서 파일을 먼저 선택하세요 ({file} 자리에 들어갑니다)`, true);
    if (names.some((n) => CONTROL_CHARS.test(n))) return toast(tr`고른 파일 이름에 제어 문자가 들어 있어 명령에 넣지 않았습니다`, true);
    cmd = cmd.replaceAll('{file}', names.map((n) => shellQuote(joinRemote(F.path, n))).join(' '));
  }
  if (cmd.includes('{dir}')) {
    const dir = (here && F.path) || pane.termCwd;
    if (!dir) return toast(tr`SFTP 패널을 열어 폴더를 정하세요 ({dir} 자리에 들어갑니다)`, true);
    if (CONTROL_CHARS.test(dir)) return toast(tr`폴더 경로에 제어 문자가 들어 있어 명령에 넣지 않았습니다`, true);
    cmd = cmd.replaceAll('{dir}', shellQuote(dir));
  }
  if (CONTROL_CHARS.test(cmd)) return toast(tr`명령에 제어 문자가 들어 있어 넣지 않았습니다`, true);
  pane.term.paste(cmd);
  focusActive();
}

let editingSnippet = null;
function editSnippet(sn) {
  editingSnippet = sn?.id || null;
  const form = $('#snippetForm');
  $('#snippetDlgTitle').textContent = sn ? tr`명령 편집: ${sn.name}` : tr`새 명령`;
  $('#snippetErr').textContent = '';
  form.reset();
  form.elements.name.value = sn?.name || '';
  form.elements.command.value = sn?.command || '';
  openDlg($('#snippetDlg'));
  form.elements[sn ? 'command' : 'name'].focus();
}
$('#btnNewSnippet').onclick = () => editSnippet(null);
$('#snippetCancel').onclick = () => $('#snippetDlg').close();
$('#snippetDlg').addEventListener('close', () => focusActive());
$('#snippetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    applyState(await api.store.saveSnippet({ id: editingSnippet, name: f.name.value, command: f.command.value }));
    $('#snippetDlg').close();
  } catch (err) {
    $('#snippetErr').textContent = errMsg(err);
  }
});

// ---------- 작업 (파일 올리고 명령 실행) ----------
// 작업 목록: 맨 위 단계에 작업과 폴더가 섞여 놓이고, 폴더(한 단계) 안에 작업을 넣을 수 있다.
// 줄을 끌어 자리를 바꾼다: 줄의 위쪽이나 아래쪽에 놓으면 그 앞이나 뒤로, 폴더 줄의 가운데에 놓으면 그 폴더 안으로 들어간다.
// 줄의 열쇠: 작업은 't:<id>', 폴더는 'g:<이름>'. S.taskTree 가 순서다 ({ root: [열쇠], folders: [{ name, ids }] }).
let taskDragKey = null;
let taskDropAt = null; // { folder, beforeKey }
const taskKeys = (folder) => (folder ? (S.taskTree.folders.find((f) => f.name === folder)?.ids || []).map((id) => `t:${id}`) : S.taskTree.root);
function markTaskDrop(el, cls) {
  for (const n of $$('#deploys .drop-before, #deploys .drop-after, #deploys .drop-into')) n.classList.remove('drop-before', 'drop-after', 'drop-into');
  if (el) el.classList.add(cls);
}
function taskDragOver(e, key, parent, intoFolder) {
  if (!taskDragKey || key === taskDragKey) return;
  const draggingFolder = taskDragKey.startsWith('g:');
  if (draggingFolder && parent) return; // 폴더는 맨 위 단계에만 둔다
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const y = (e.clientY - r.top) / r.height;
  const zone = intoFolder != null && !draggingFolder && y > 0.3 && y < 0.7 ? 'into' : y < 0.5 ? 'before' : 'after';
  let at;
  if (zone === 'into') {
    at = { folder: intoFolder, beforeKey: null };
  } else {
    const keys = taskKeys(parent).filter((k) => k !== taskDragKey);
    at = { folder: parent, beforeKey: zone === 'before' ? key : keys[keys.indexOf(key) + 1] || null };
  }
  e.preventDefault();
  e.stopPropagation();
  e.dataTransfer.dropEffect = 'move';
  taskDropAt = at;
  markTaskDrop(el, `drop-${zone}`);
}
const taskRowDrag = (key) => ({
  draggable: 'true',
  ondragstart: (e) => {
    taskDragKey = key;
    taskDropAt = null;
    e.currentTarget.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
  },
  ondragend: (e) => {
    e.currentTarget.classList.remove('dragging');
    taskDragKey = null;
    taskDropAt = null;
    markTaskDrop(null);
  },
});
// 줄마다의 처리보다 먼저 놓을 자리를 비운다 (놓을 수 없는 줄 위에서 손을 떼면 앞서 표시한 자리로 가지 않게).
$('#deploys').addEventListener('dragover', () => {
  if (!taskDragKey) return;
  taskDropAt = null;
  markTaskDrop(null);
}, true);
$('#deploys').addEventListener('dragover', (e) => {
  if (!taskDragKey || e.target !== e.currentTarget) return;
  e.preventDefault();
  e.stopPropagation();
  taskDropAt = { folder: '', beforeKey: null };
});
$('#deploys').addEventListener('drop', (e) => {
  if (!taskDragKey) return;
  e.preventDefault();
  e.stopPropagation();
  const key = taskDragKey;
  const at = taskDropAt;
  taskDragKey = null;
  taskDropAt = null;
  markTaskDrop(null);
  if (at) api.store.moveTask(key, at.folder, at.beforeKey).then(applyState, fail);
});

async function newTaskFolder() {
  const name = await askText({ title: tr`새 작업 폴더 이름` });
  if (!name?.trim()) return;
  try {
    applyState(await api.store.addTaskFolder(name));
    if ($('#deploys').hidden) $('#taskTitle').click(); // 접혀 있으면 펴서 만든 폴더를 보여 준다
  } catch (e) {
    fail(e);
  }
}
$('#btnNewTaskFolder').onclick = newTaskFolder;
async function renameTaskFolder(name) {
  const next = await askText({ title: tr`폴더 "${name}"의 새 이름`, value: name });
  if (next == null || next.trim() === name) return;
  try {
    const r = await api.store.renameTaskFolder(name, next);
    if (S.taskCollapsed.delete(name)) S.taskCollapsed.add(r.name);
    applyState(r.state);
  } catch (e) {
    fail(e);
  }
}

function renderDeploys() {
  renderFoldBtn(FOLDS.tasks);
  // 줄에는 이름만 보인다 (사용자 의견). 어디서 무엇에 대해 도는지는 마우스를 올리면 나오는 설명에 둔다. 실행은 오른쪽 버튼으로만 한다 (줄을 누르면 편집).
  // 보관함 안의 줄은 끌 수 없고, 실행 버튼 자리에 꺼내기 버튼을 둔다.
  const taskRow = (dp, parent) => {
    const session = sessionById(dp.sessionId);
    return h('div', {
      class: `node task${dp.archived ? ' archived' : parent ? ' in-folder' : ''}`, 'data-id': dp.id,
      ...(dp.archived ? {} : { ...taskRowDrag(`t:${dp.id}`), ondragover: (e) => taskDragOver(e, `t:${dp.id}`, parent, null) }),
      title: `${dp.name}\n${session ? tr`세션: ${session.name}\n` : tr`세션: 지금 선택된 터미널\n`}${dp.hosts.length ? tr`반복할 서버: ${dp.hosts.join(', ')}\n` : ''}${dp.steps.map((st) => (st.expect ? tr`(출력 확인: ${st.wait})` : st.masked ? tr`(비밀값)` : st.send)).join('\n')}`,
      onclick: () => editDeploy(dp),
      oncontextmenu: (e) => menu(e, [
        !dp.archived && { label: tr`실행`, icon: 'play', hot: 'Enter', run: () => runDeploy(dp) },
        !dp.archived && '-',
        { label: tr`편집`, icon: 'edit', hot: 'E', run: () => editDeploy(dp) },
        { label: tr`복제`, icon: 'copy', hot: 'C', run: () => duplicateDeploy(dp) },
        { label: tr`실행 기록`, icon: 'list', hot: 'L', run: () => showRuns(dp) },
        { label: tr`내보내기...`, icon: 'upload', hot: 'X', run: () => exportDeploys([dp.id]) },
        dp.archived ? { label: tr`보관함에서 꺼내기`, icon: 'restore', hot: 'A', run: () => archiveDeploy(dp, false) }
          : { label: tr`보관`, icon: 'archive', hot: 'A', run: () => archiveDeploy(dp, true) },
        { label: tr`삭제`, icon: 'trash', hot: 'Backspace', danger: true, run: () => api.store.deleteDeploy(dp.id).then(applyState, fail) },
      ]),
    },
    // 손잡이: 순서를 바꿀 수 있다는 것을 보여 준다 (가로 세 줄). 줄의 다른 곳을 잡고 끌어도 된다.
    !dp.archived && h('span', { class: 'task-grip', title: tr`끌어서 순서를 바꾸거나 폴더로 옮기기` }, icon('grip')),
    h('div', { class: 'task-text' }, h('span', { class: 'label' }, dp.name)),
    dp.archived ? restoreBtn(() => archiveDeploy(dp, false)) : h('button', { class: 'task-run', title: tr`실행`, onclick: (e) => { e.stopPropagation(); runDeploy(dp); } }, icon('play')));
  };
  const folderRow = (name, count, open) => h('div', {
    class: 'node folder task-folder', 'data-folder': name, ...taskRowDrag(`g:${name}`),
    ondragover: (e) => taskDragOver(e, `g:${name}`, '', name),
    onclick: () => { if (S.taskCollapsed.has(name)) S.taskCollapsed.delete(name); else S.taskCollapsed.add(name); renderDeploys(); },
    oncontextmenu: (e) => menu(e, [
      { label: tr`여기에 새 작업`, icon: 'plus', hot: 'N', run: () => editDeploy(null, name) },
      { label: tr`이름 바꾸기`, icon: 'edit', hot: 'E', run: () => renameTaskFolder(name) },
      '-',
      ...foldItems(FOLDS.tasks),
      '-',
      { label: tr`폴더 삭제`, icon: 'trash', hot: 'Backspace', danger: true, run: () => api.store.deleteTaskFolder(name).then(applyState, fail) },
    ]),
  }, h('span', { class: 'task-grip', title: tr`끌어서 순서 바꾸기` }, icon('grip')),
  h('span', { class: 'caret' }, icon(open ? 'chevDown' : 'chevRight')), h('span', { class: 'label' }, name), h('span', { class: 'sub' }, String(count)));

  const byId = new Map(S.deploys.filter((dp) => !dp.archived).map((dp) => [dp.id, dp]));
  const nodes = [];
  for (const key of S.taskTree.root) {
    if (key.startsWith('g:')) {
      const name = key.slice(2);
      const ids = (S.taskTree.folders.find((f) => f.name === name)?.ids || []).filter((id) => byId.has(id));
      const open = !S.taskCollapsed.has(name);
      nodes.push(folderRow(name, ids.length, open));
      if (open) nodes.push(...ids.map((id) => byId.get(id)).map((dp) => taskRow(dp, name)));
    } else if (byId.has(key.slice(2))) {
      nodes.push(taskRow(byId.get(key.slice(2)), ''));
    }
  }
  $('#deploys').replaceChildren(...(nodes.length ? nodes : [h('div', { class: 'snip-empty' }, tr`"+ 작업"으로 파일 올리기부터 명령 실행까지 한 번에 할 작업을 만드세요. (예: jar 배포)`)]));
  const kept = S.deploys.filter((dp) => dp.archived);
  if (!kept.length) return;
  $('#deploys').append(archiveHead(kept.length, S.taskArchiveOpen, () => { S.taskArchiveOpen = !S.taskArchiveOpen; renderDeploys(); }));
  if (S.taskArchiveOpen) $('#deploys').append(...kept.map((dp) => taskRow(dp, '')));
}
// 작업 목록의 빈 곳을 우클릭했을 때
$('#deploys').addEventListener('contextmenu', (e) => {
  if (e.target.closest('.node')) return;
  menu(e, [
    { label: tr`새 작업...`, icon: 'plus', hot: 'N', run: () => editDeploy(null) },
    { label: tr`새 폴더...`, icon: 'newFolder', hot: 'F', run: newTaskFolder },
    ...foldItems(FOLDS.tasks),
  ]);
});

// 복제본은 원본 바로 아래에 생기고, 이름을 바로 고칠 수 있게 편집 창을 연다. 저장된 비밀값은 메인 프로세스에서 이어받는다.
async function duplicateDeploy(dp) {
  try {
    applyState(await api.store.duplicateDeploy(dp.id));
    const copy = S.deploys[S.deploys.findIndex((x) => x.id === dp.id) + 1];
    if (copy) editDeploy(copy);
  } catch (e) {
    fail(e);
  }
}

// 내보내기, 가져오기: 파일을 고르고 읽고 쓰는 일, 암호와 비밀값을 묻는 일은 모두 메인 프로세스가 한다.
async function exportDeploys(ids) {
  try {
    const r = await api.deploy.exportTasks(ids);
    if (r) toast(r.encrypted ? tr`작업 ${r.count}개를 암호를 걸어 내보냈습니다` : tr`작업 ${r.count}개를 평문으로 내보냈습니다`);
  } catch (e) {
    fail(e);
  }
}
async function importDeploys() {
  try {
    const r = await api.deploy.importTasks();
    if (!r) return;
    applyState(r.state);
    if (r.skipped.length) toast(tr`작업 ${r.count}개를 가져왔습니다. 가져오지 못한 작업:\n${r.skipped.join('\n')}`, true);
    else toast(tr`작업 ${r.count}개를 가져왔습니다`);
  } catch (e) {
    fail(e);
  }
}
$('#btnTaskFile').onclick = (e) => menu(e, [
  { label: tr`가져오기...`, icon: 'download', hot: 'I', run: importDeploys },
  S.deploys.length > 0 && { label: tr`전체 내보내기... (${S.deploys.length}개)`, icon: 'upload', hot: 'E', run: () => exportDeploys(null) },
]);

// 운영 세션에서 작업을 돌리기 전에 한 번 더 확인받는다 (이어서 나오는 내용 확인 창과는 별개다).
const confirmProdRun = (dp, sessionName) => api.confirm(tr`운영 세션에서 작업 "${dp.name}"을(를) 실행할까요?`,
  tr`세션 "${sessionName}"은(는) 운영으로 표시돼 있습니다. 계속하면 입력할 내용을 한 번 더 보여 줍니다.`, tr`계속`);

// 파일 선택, 확인, 업로드, 단계 입력은 모두 메인 프로세스가 한다. 비밀값은 화면으로 오지 않는다.
// 세션을 지정한 작업은 실행할 때마다 그 세션을 새 탭으로 열어 거기서 돌린다. 지정하지 않은 작업은 지금 선택된 터미널에서 돌린다.
async function runDeploy(dp) {
  let pane = activePane();
  if (dp.sessionId) {
    const s = sessionById(dp.sessionId);
    if (!s) return toast(tr`작업에 지정한 세션을 찾을 수 없습니다`, true);
    if (s.steps?.length) return toast(tr`"접속 후 자동 입력"이 있는 세션은 작업에 지정할 수 없습니다. 터미널이 다른 서버로 넘어가면 파일과 명령이 어긋납니다`, true);
    if (s.env === 'prod' && !await confirmProdRun(dp, s.name)) return;
    // 실행할 때마다 새 탭으로 연다 (사용자 의견). 쓰던 터미널에 명령이 섞이지 않고, 실행마다 화면이 따로 남는다.
    openTab([s.id], dp.name);
    pane = activePane();
    // 접속에 실패하면 이유가 그 터미널에 찍힌다.
    if (!await paneReady(pane)) return;
  } else if (pane?.state !== 'ready') {
    return toast(tr`연결된 터미널이 없습니다. 파일을 올릴 서버(베스천) 세션을 먼저 여세요`, true);
  } else if (isProd(pane) && !await confirmProdRun(dp, pane.name)) {
    return;
  }
  api.deploy.run(pane.id, dp.id).then(focusActive, fail);
}

let editingDeploy = null;
let newDeployFolder = ''; // 폴더 메뉴의 "여기에 새 작업"으로 열었을 때 넣을 폴더
function editDeploy(dp, folder = '') {
  editingDeploy = dp?.id || null;
  newDeployFolder = dp ? '' : folder;
  const form = $('#deployForm');
  $('#deployDlgTitle').textContent = dp ? tr`작업 편집: ${dp.name}` : tr`새 작업`;
  $('#deployErr').textContent = '';
  form.reset();
  form.elements.name.value = dp?.name || '';
  form.elements.sessionId.replaceChildren(
    h('option', { value: '' }, tr`지정 안 함 (지금 선택된 터미널에서 실행)`),
    ...S.sessions.filter((x) => (!x.archived && !x.steps?.length) || x.id === dp?.sessionId).map((x) => h('option', { value: x.id }, `${x.folder ? `${x.folder}/` : ''}${x.name}  (${x.host})`)),
  );
  form.elements.sessionId.value = dp?.sessionId || '';
  form.elements.upload.checked = dp?.upload !== false;
  syncUpload();
  form.elements.remoteDir.value = dp?.remoteDir || '';
  form.elements.hosts.value = (dp?.hosts || []).join(', ');
  // 새 작업은 흔한 흐름을 예시로 채워 둔다 (파일 복사 -> 대상 서버 접속 -> 배포 스크립트 -> 돌아오기).
  const steps = dp ? dp.steps : [
    { send: 'sudo scp {file} {host}:/app/' },
    { wait: '[sudo]', masked: true, ask: true },
    { send: 'sudo ssh {host}' },
    { send: 'sh /app/deploy.sh', hold: true },
    { send: 'exit' },
  ];
  $('#deployStepList').replaceChildren(...steps.map((st) => stepRow(st, true)));
  openDlg($('#deployDlg'));
  form.elements.name.focus();
}
$('#btnNewDeploy').onclick = () => editDeploy(null);
// 파일을 올리지 않는 작업은 올릴 폴더와 {file}, {name} 을 쓸 수 없다.
function syncUpload() {
  const on = $('#deployForm').elements.upload.checked;
  $('#deployDirRow').hidden = !on;
  for (const b of document.querySelectorAll('#deployDlg .tok')) b.disabled = !on && b.dataset.tok !== '{host}';
}
$('#deployForm').elements.upload.addEventListener('change', syncUpload);
// {file} 같은 조각 버튼: 마지막으로 고른 줄의 "보낼 내용"에서 커서 자리에 넣는다.
let lastSend = null;
$('#deployStepList').addEventListener('focusin', (e) => { if (e.target.classList.contains('step-send')) lastSend = e.target; });
for (const b of document.querySelectorAll('#deployDlg .tok')) {
  b.addEventListener('click', () => {
    const target = lastSend?.isConnected && !lastSend.disabled && lastSend.type === 'text'
      ? lastSend : $$('#deployStepList .step-send').find((x) => x.type === 'text' && !x.disabled);
    if (!target) return;
    const at = target.selectionStart ?? target.value.length;
    target.setRangeText(b.dataset.tok, at, target.selectionEnd ?? at, 'end');
    target.focus();
  });
}
$('#deployCancel').onclick = () => $('#deployDlg').close();
$('#deployDlg').addEventListener('close', () => focusActive());
$('#deployStepAdd').onclick = () => {
  const row = stepRow({}, true);
  $('#deployStepList').append(row);
  $('.step-send', row).focus();
};
$('#deployForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  try {
    applyState(await api.store.saveDeploy({ id: editingDeploy, folder: newDeployFolder, name: f.name.value, sessionId: f.sessionId.value, upload: f.upload.checked, remoteDir: f.remoteDir.value, hosts: f.hosts.value, steps: readSteps('#deployStepList') }));
    $('#deployDlg').close();
  } catch (err) {
    $('#deployErr').textContent = errMsg(err);
  }
});

// 터미널 창 머리줄의 "명령" 버튼: 사이드바를 펴지 않고도 자주 쓰는 명령과 작업을 그 터미널에서 고른다.
function paneMenu(e) {
  // 앞의 아홉 개는 숫자 키로 고른다.
  const items = S.snippets.map((sn, i) => ({ label: sn.name, icon: 'bolt', hot: i < 9 ? String(i + 1) : null, run: () => runSnippet(sn) }));
  const tasks = S.deploys.filter((dp) => !dp.archived);
  if (items.length && tasks.length) items.push('-');
  items.push(...tasks.map((dp) => ({ label: tr`작업: ${dp.name}`, icon: 'task', run: () => runDeploy(dp) })));
  if (items.length) items.push('-');
  items.push({ label: tr`명령 관리...`, icon: 'edit', hot: 'G', run: () => openDlg($('#snippetsDlg')) }, { label: tr`새 명령...`, icon: 'plus', hot: 'N', run: () => editSnippet(null) }, { label: tr`새 작업...`, icon: 'plus', hot: 'T', run: () => editDeploy(null) });
  menu(e, items);
}

// 사이드바의 목록은 제목을 눌러 접고 편다. 처음에는 접어 둔다 (터미널 창의 "명령" 버튼으로 쓸 수 있으므로).
function foldable(title, body, key) {
  const label = title.textContent;
  let open = pref(key, false) === true;
  const apply = () => {
    body.hidden = !open;
    title.textContent = `${open ? '▾' : '▸'} ${tr(label)}`;
  };
  relabel.push(apply);
  title.addEventListener('click', () => { open = !open; setPref(key, open); apply(); });
  apply();
}
foldable($('#taskTitle'), $('#deploys'), 'taskOpen');

// ---------- session dialog ----------
let editingId = null;
let editingSession = null;
function editSession(s, defaults = {}) {
  editingSession = s;
  const form = $('#sessionForm');
  const v = s || { port: 22, auth: 'password', ...defaults };
  editingId = s?.id || null;
  $('#sessionDlgTitle').textContent = s ? tr`세션 편집: ${s.name}` : tr`새 세션`;
  $('#sessionErr').textContent = '';
  form.reset();
  for (const k of ['name', 'folder', 'host', 'port', 'user', 'auth', 'keyPath', 'env']) form.elements[k].value = v[k] ?? '';
  form.elements.password.placeholder = s?.hasPassword ? tr`저장됨 (바꿀 때만 입력)` : '';
  form.elements.passphrase.placeholder = s?.hasPassphrase ? tr`저장됨 (바꿀 때만 입력)` : '';
  $('#folderList').replaceChildren(...S.folders.map((f) => h('option', { value: f })));
  form.elements.jumpId.replaceChildren(
    h('option', { value: '' }, tr`없음 (직접 접속)`),
    ...S.sessions.filter((x) => x.id !== editingId && (!x.archived || x.id === v.jumpId)).map((x) => h('option', { value: x.id }, `${x.folder ? `${x.folder}/` : ''}${x.name}  (${x.host})`)),
  );
  form.elements.jumpId.value = v.jumpId || '';
  form.elements.legacy.checked = !!v.legacy;
  $('#stepList').replaceChildren(...(v.steps || []).map((st) => stepRow(st)));
  syncAuthFields();
  openDlg($('#sessionDlg'));
  form.elements[s ? 'name' : 'host'].focus();
}
// 자동 입력 단계 한 줄. 저장된 비밀값은 화면으로 오지 않으므로, 비워 두면 기존 값을 유지한다.
let draggingStep = null;
// 자동 입력 단계 한 줄. 저장된 비밀값은 화면으로 오지 않으므로, 비워 두면 기존 값을 유지한다.
// 종류: cmd(명령), hold(명령, Enter 는 직접), secret(비밀값 저장), ask(비밀값 매번 묻기). hold 와 ask 는 작업에서만 쓴다.
function stepRow(step = {}, forTask = false) {
  const wait = h('input', { class: 'step-wait', placeholder: tr`기다릴 문구 (선택)`, spellcheck: 'false', title: tr`적으면 화면 마지막 줄에 이 문구가 나올 때만 보냅니다. 비우면 알아서 때를 맞춥니다.` });
  const send = h('input', { class: 'step-send', spellcheck: 'false' });
  const kind = h('select', { class: 'step-kind', title: tr`명령은 그대로 입력하고 Enter 를 누릅니다. 비밀값은 암호화해 저장하고 서버가 물을 때만 보냅니다.` },
    h('option', { value: 'cmd' }, tr`명령`),
    forTask && h('option', { value: 'hold' }, tr`명령 (Enter 는 직접)`),
    h('option', { value: 'secret' }, forTask ? tr`비밀값 (저장)` : tr`비밀값`),
    forTask && h('option', { value: 'ask' }, tr`비밀값 (매번 묻기)`),
    forTask && h('option', { value: 'expect' }, tr`출력 확인 (보내지 않음)`));
  kind.value = step.expect && forTask ? 'expect' : step.masked ? (step.ask && forTask ? 'ask' : 'secret') : (step.hold && forTask ? 'hold' : 'cmd');
  const isSecret = () => kind.value === 'secret' || kind.value === 'ask';
  const saved = () => !!(step.masked && step.hasValue);
  // 복사: 지금 칸에 적힌 내용 그대로 바로 아래에 한 줄을 더 만든다. 저장된 비밀값은 원본의 것을 이어받는다 (data-copy-of).
  const copy = () => {
    const keep = kind.value === 'secret' && !send.value && saved();
    const dup = stepRow({ wait: wait.value, send: send.value, masked: isSecret(), hold: kind.value === 'hold', ask: kind.value === 'ask', expect: kind.value === 'expect', hasValue: keep }, forTask);
    if (keep) dup.dataset.copyOf = step.id || row.dataset.copyOf || '';
    if (kind.value === 'secret') $('.step-send', dup).value = send.value;
    row.after(dup);
  };
  // 끌어서 순서 바꾸기: 왼쪽 손잡이를 잡고 끌면, 지나가는 줄의 위나 아래로 바로 옮겨진다.
  const grip = h('span', { class: 'step-grip', draggable: 'true', title: tr`끌어서 순서 바꾸기` }, '⋮⋮');
  grip.addEventListener('dragstart', (e) => {
    draggingStep = row;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
    e.dataTransfer.setDragImage(row, 12, 12);
  });
  grip.addEventListener('dragend', () => { draggingStep = null; row.classList.remove('dragging'); });
  const row = h('div', { class: 'step', 'data-id': step.id },
    grip, h('span', { class: 'step-num' }), send, wait, kind,
    h('button', { type: 'button', class: 'x step-copy', title: tr`단계 복사`, onclick: copy }, icon('copy')),
    h('button', { type: 'button', class: 'x', title: tr`단계 삭제`, onclick: () => row.remove() }, '×'));
  row.addEventListener('dragover', (e) => {
    if (!draggingStep || draggingStep.parentElement !== row.parentElement) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (draggingStep === row) return;
    const r = row.getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) row.before(draggingStep);
    else row.after(draggingStep);
  });
  const sync = () => {
    send.type = isSecret() ? 'password' : 'text';
    // 출력 확인은 보내는 것이 없다. 앞 명령의 출력에서 문구만 찾는다.
    const expect = kind.value === 'expect';
    send.disabled = kind.value === 'ask' || expect;
    if (send.disabled) send.value = '';
    wait.placeholder = expect ? tr`찾을 문구 (예: 기동 완료)` : tr`기다릴 문구 (선택)`;
    row.classList.toggle('expect', expect);
    send.placeholder = expect ? tr`보내지 않음 (앞 명령의 출력에서 문구를 찾습니다)` : kind.value === 'ask' ? tr`저장하지 않음 (실행할 때 묻습니다)`
      : kind.value === 'secret' ? (saved() ? tr`저장됨 (바꿀 때만 입력)` : tr`비밀번호`) : tr`보낼 내용 (예: sudo su -)`;
    row.classList.toggle('secret', isSecret());
  };
  wait.value = step.wait || '';
  send.value = step.masked ? '' : step.send || '';
  kind.addEventListener('change', sync);
  sync();
  return row;
}
const readSteps = (list) => $$(`${list} .step`).map((row) => {
  const kind = $('.step-kind', row).value;
  return {
    id: row.dataset.id,
    copyOf: row.dataset.copyOf,
    wait: $('.step-wait', row).value,
    send: $('.step-send', row).value,
    masked: kind === 'secret' || kind === 'ask',
    hold: kind === 'hold',
    ask: kind === 'ask',
    expect: kind === 'expect',
  };
});
$('#stepAdd').onclick = () => {
  const row = stepRow();
  $('#stepList').append(row);
  $('.step-send', row).focus();
};

function syncAuthFields() {
  const auth = $('#sessionForm').elements.auth.value;
  $$('#sessionForm [data-auth]').forEach((el) => {
    el.hidden = el.dataset.auth !== auth || (!!el.dataset.need && !editingSession?.[el.dataset.need]);
  });
}
$('#sessionForm').elements.auth.addEventListener('change', syncAuthFields);
$('#sessionCancel').onclick = () => $('#sessionDlg').close();
$('#pickKey').onclick = async () => {
  const p = await api.store.pickKey();
  if (p) $('#sessionForm').elements.keyPath.value = p;
};
$('#sessionForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const input = { id: editingId };
  for (const k of ['name', 'folder', 'host', 'port', 'user', 'auth', 'keyPath', 'password', 'passphrase', 'jumpId', 'env']) input[k] = f[k].value;
  input.legacy = f.legacy.checked;
  input.clearPassword = f.clearPassword.checked;
  input.clearPassphrase = f.clearPassphrase.checked;
  input.steps = readSteps('#stepList');
  try {
    applyState(await api.store.saveSession(input));
    $('#sessionDlg').close();
  } catch (err) {
    $('#sessionErr').textContent = errMsg(err);
  }
});

// macOS 식 줄 편집 단축키를 셸(readline, zsh)이 알아듣는 키로 바꾼다.
// xterm 은 Cmd 조합을 서버로 보내지 않으므로, 여기서 바꿔 주지 않으면 아무 일도 일어나지 않는다.
const EDIT_KEYS = {
  'meta+ArrowLeft': '\x01', // 줄 맨 앞 (Ctrl+A)
  'meta+ArrowRight': '\x05', // 줄 맨 끝 (Ctrl+E)
  'meta+Backspace': '\x15', // 커서 앞 전부 지우기 (Ctrl+U)
  'meta+Delete': '\x0b', // 커서 뒤 전부 지우기 (Ctrl+K)
  'alt+ArrowLeft': '\x1bb', // 한 단어 앞으로
  'alt+ArrowRight': '\x1bf', // 한 단어 뒤로
  'alt+Backspace': '\x1b\x7f', // 앞 단어 지우기
  'alt+Delete': '\x1bd', // 뒤 단어 지우기
};
function editKey(e) {
  if (e.ctrlKey || e.shiftKey || e.metaKey === e.altKey) return null;
  return EDIT_KEYS[`${e.metaKey ? 'meta' : 'alt'}+${e.key}`] || null;
}

// ---------- panes ----------
function createPane(sessionId) {
  const s = sessionById(sessionId);
  const id = newId();
  const termEl = h('div', { class: 'term', oncontextmenu: (e) => termMenu(e) });
  const stateEl = h('span', { class: 'pane-state' });
  // 자동 입력이나 작업이 도는 동안: 몇 번째 단계인지와 중단 버튼
  const autoEl = h('span', { class: 'pane-auto', hidden: true },
    h('span', { class: 'pane-auto-text' }),
    h('button', { class: 'pane-auto-stop', title: tr`남은 단계를 중단합니다`, onmousedown: (e) => e.stopPropagation(), onclick: () => { api.ssh.autoStop(id); focusActive(); } }, tr`중단`));
  // 터미널 우클릭 메뉴. 같은 동작의 단축키를 옆에 보여 준다.
  const termMenu = (e) => {
    setActivePane(id);
    menu(e, [
      cmdItem(tr`전체 선택`, 'selectAll', '⌘A', 'select'),
      cmdItem(tr`화면 지우기`, 'clear', '⌘K', 'clear'),
      { ...cmdItem(tr`찾기...`, 'find', '⌘F', 'search'), keepFocus: true },
      '-',
      cmdItem(tr`좌우 분할`, 'splitRow', '⌘D', 'splitRow'),
      cmdItem(tr`상하 분할`, 'splitCol', '⇧⌘D', 'splitCol'),
      cmdItem(tr`동시 입력 켜기/끄기`, 'broadcast', '⇧⌘I', 'broadcast'),
      cmdItem(tr`SFTP 패널`, 'sftp', '⌘B', 'files'),
      '-',
      { label: tr`자주 쓰는 명령과 작업...`, icon: 'bolt', hot: 'M', run: () => paneMenu(e) },
      '-',
      cmdItem(tr`분할 창 닫기`, 'closePane', '⌘W', 'close'),
      cmdItem(tr`탭 닫기`, 'closeTab', '⇧⌘W', 'close'),
    ]);
  };
  const el = h('div', { class: `pane${envOf(s.id) ? ` env-${envOf(s.id)}` : ''}`, onmousedown: () => setActivePane(id) },
    h('div', { class: 'pane-head' },
      h('span', { class: 'pane-env' }, envBadge(envOf(s.id))),
      h('span', { class: 'pane-title' }, `${s.name}  -  ${s.user}@${s.host}`),
      autoEl,
      stateEl,
      h('button', { class: 'pane-cmd', title: tr`자주 쓰는 명령과 작업을 이 터미널에 넣습니다`, onmousedown: (e) => e.stopPropagation(), onclick: (e) => { setActivePane(id); paneMenu(e); } }, icon('bolt'), h('span', { class: 'lbl' }, tr`명령`)),
      h('button', { class: 'x', title: tr`닫기 (Cmd+W)`, onmousedown: (e) => e.stopPropagation(), onclick: () => closePane(id) }, '×')),
    termEl);
  const term = new Terminal({
    fontFamily: 'Menlo, Monaco, "Apple SD Gothic Neo", monospace',
    fontSize: S.fontSize,
    cursorBlink: true,
    scrollback: 10000,
    macOptionIsMeta: true,
    rightClickSelectsWord: false, // 우클릭은 메뉴를 띄운다 (낱말이 선택되어 자동 복사되지 않게)
    // 찾기에서 일치하는 곳을 모두 칠하는 기능(decoration)이 xterm 에서 아직 "제안 단계" API 라 켜 둔다.
    allowProposedApi: true,
    theme: { background: '#1b1c1f', foreground: '#d7d9de', cursor: '#d7d9de', selectionBackground: '#3b5b96' },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  const pane = { id, sessionId, name: s.name, el, termEl, stateEl, autoEl, term, fit, search: null, find: null, state: 'new', opened: false, cwd: '', termCwd: '', cwdTimer: 0, copyTimer: 0, log: [], tab: null, raf: 0, waiters: [] };
  pane.find = findBar(pane);
  el.append(pane.find.el);
  attachSearch(pane);
  term.attachCustomKeyEventHandler((e) => {
    const seq = editKey(e);
    if (!seq) return true;
    if (e.type === 'keydown') { e.preventDefault(); onInput(pane, seq); }
    return false;
  });
  term.onData((d) => onInput(pane, d));
  term.onBinary((d) => onInput(pane, d, true));
  // 범위를 선택하면 바로 클립보드에 복사한다. 끌어서 고르는 동안에는 여러 번 바뀌므로 멈춘 뒤 한 번만 복사한다.
  // 찾기가 찾은 곳을 선택해 보여 주는 것은 사용자가 고른 것이 아니므로 복사하지 않는다 (클립보드를 덮어쓰지 않게).
  term.onSelectionChange(() => {
    clearTimeout(pane.copyTimer);
    pane.copyTimer = setTimeout(() => {
      const text = S.panes.has(id) && term.hasSelection() && !isFindSel(pane) ? term.getSelection() : '';
      if (text) api.clip.write(text).then((ok) => { if (ok) showCopied(text); }, fail);
    }, 150);
  });
  term.onResize(({ cols, rows }) => { if (pane.state === 'ready') api.ssh.resize(id, cols, rows); });
  // 동시 입력 중 줄바꿈이 든 내용을 붙여넣으면 모든 창에서 바로 실행되므로 먼저 확인받는다.
  // 운영 세션에는 창이 하나여도 여러 줄 붙여넣기를 확인받는다.
  termEl.addEventListener('paste', async (e) => {
    const tab = tabById(pane.tab);
    const targets = tab?.broadcast ? tabPanes(tab).filter((p) => p.state === 'ready') : [pane];
    const count = targets.length;
    const prod = targets.filter(isProd).length;
    const text = e.clipboardData?.getData('text/plain') || '';
    if ((count < 2 && !prod) || !/[\r\n]/.test(text)) return;
    e.preventDefault();
    e.stopPropagation();
    const lines = text.split(/\r\n|\r|\n/).filter((l) => l.length).length;
    const ok = await api.confirm(count < 2 ? tr`운영 세션에 ${lines}줄을 붙여넣을까요?`
      : prod ? tr`동시 입력이 켜져 있습니다. 운영 세션 ${prod}개를 포함한 ${count}개 창에 ${lines}줄을 붙여넣을까요?`
        : tr`동시 입력이 켜져 있습니다. ${count}개 창에 ${lines}줄을 붙여넣을까요?`,
    count < 2 ? tr`줄바꿈이 들어 있어, 셸 설정에 따라 붙여넣는 즉시 실행될 수 있습니다.`
      : tr`줄바꿈이 들어 있어, 셸 설정에 따라 붙여넣는 즉시 모든 창에서 실행될 수 있습니다.`, tr`붙여넣기`);
    if (ok && S.panes.has(pane.id)) pane.term.paste(text);
    focusActive();
  }, true);
  // 터미널 글자 영역을 왼쪽 버튼으로 누르면(직접 고르기 시작) 찾기가 고른 곳은 잊는다. 찾았던 바로 그 자리를 다시 골라도 평소처럼 복사되게 한다.
  // 찾기 칸이 열려 있으면 칠하기와 다시 세기도 멈춘다. 그대로 두면 출력이 올 때마다 애드온이 직접 고른 범위를 근처의 찾은 곳으로 바꾼다.
  // 우클릭(메뉴)과 스크롤 막대는 고르기가 아니므로 건드리지 않는다.
  termEl.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !e.target.closest?.('.xterm-screen')) return;
    if (!pane.find.el.hidden && pane.find.res) {
      stopSearch(pane);
      pane.find.res = null;
      renderFind(pane);
    }
    pane.find.sel = null;
  }, true);
  pane.ro = new ResizeObserver(() => scheduleFit(pane));
  pane.ro.observe(termEl);
  S.panes.set(id, pane);
  return pane;
}

// 터미널은 화면에 보일 때 처음 열고, 그때 접속을 시작한다 (크기를 알아야 하므로).
function scheduleFit(pane) {
  if (pane.raf) return;
  pane.raf = requestAnimationFrame(() => {
    pane.raf = 0;
    if (!S.panes.has(pane.id) || !pane.termEl.offsetParent) return;
    if (!pane.opened) {
      pane.opened = true;
      pane.term.open(pane.termEl);
      pane.term.textarea?.addEventListener('focus', () => setActivePane(pane.id));
      pane.fit.fit();
      connect(pane);
      if (activePane() === pane) pane.term.focus();
    } else {
      pane.fit.fit();
    }
  });
}

const stateText = (state) => ({ connecting: tr`연결 중`, closed: tr`연결 끊김` }[state] ?? '');
function setPaneState(pane, state) {
  pane.state = state;
  pane.stateEl.className = `pane-state ${state}`;
  pane.stateEl.textContent = stateText(state);
  if (state === 'closed') pane.autoEl.hidden = true;
  if (state === 'ready' || state === 'closed') for (const done of pane.waiters.splice(0)) done(state === 'ready');
  renderTree();
  if (activePane() === pane) sftpSync(true);
}

async function connect(pane) {
  setPaneState(pane, 'connecting');
  try {
    await api.ssh.connect({ paneId: pane.id, sessionId: pane.sessionId, cols: pane.term.cols, rows: pane.term.rows });
    if (!S.panes.has(pane.id)) return;
    setPaneState(pane, 'ready');
    // 접속하는 동안 창 크기가 바뀌었을 수 있으므로 현재 크기를 다시 알린다.
    api.ssh.resize(pane.id, pane.term.cols, pane.term.rows);
  } catch (e) {
    if (!S.panes.has(pane.id)) return;
    pane.term.writeln(tr`\r\n\x1b[31m[연결 실패] ${errMsg(e)}\x1b[0m`);
    pane.term.writeln(tr`\x1b[90mEnter 키를 누르면 다시 접속합니다.\x1b[0m`);
    setPaneState(pane, 'closed');
  }
}

function onInput(pane, data, binary = false) {
  if (pane.state === 'closed') {
    if (data === '\r') { pane.term.reset(); connect(pane); }
    return;
  }
  const tab = tabById(pane.tab);
  const targets = tab?.broadcast ? tabPanes(tab) : [pane];
  for (const t of targets) {
    if (t.state !== 'ready') continue;
    api.ssh.input(t.id, data, binary);
    if (!binary && data.includes('\r')) askTermCwd(t, 400);
  }
}

api.on('term:data', (paneId, data) => S.panes.get(paneId)?.term.write(data));
api.on('term:status', (paneId, text) => S.panes.get(paneId)?.term.writeln(`\x1b[90m${text}\x1b[0m`));
// 자동 입력, 작업의 진행 상황 (끝나면 null 이 온다)
api.on('auto:progress', (paneId, p) => {
  const pane = S.panes.get(paneId);
  if (!pane) return;
  pane.autoEl.hidden = !p;
  if (!p) return;
  const extra = p.state === 'hold' ? tr` · Enter 를 눌러 실행` : p.state === 'ask' ? tr` · 비밀값 입력 대기` : p.state === 'expect' ? tr` · 출력 확인 중` : '';
  $('.pane-auto-text', pane.autoEl).textContent = `${p.name} ${p.step}/${p.total}${p.host ? ` · ${p.host}` : ''}${extra}`;
  pane.autoEl.classList.toggle('hold', p.state === 'hold');
});
api.on('term:closed', (paneId) => {
  const pane = S.panes.get(paneId);
  if (!pane) return;
  pane.term.writeln(tr`\r\n\x1b[33m[연결 종료]\x1b[0m \x1b[90mEnter 키를 누르면 다시 접속합니다.\x1b[0m`);
  setPaneState(pane, 'closed');
});

// 접속이 끝날 때까지 기다린다. 접속되면 true, 실패하거나 창을 닫으면 false.
const paneReady = (pane) => new Promise((resolve) => {
  if (pane.state === 'ready') resolve(true);
  else pane.waiters.push(resolve);
});

function setActivePane(id) {
  const pane = S.panes.get(id);
  const tab = tabById(pane?.tab);
  if (!tab || tab.active === id) return;
  tab.active = id;
  markActive();
  sftpSync();
}
function markActive() {
  const tab = curTab();
  for (const p of S.panes.values()) p.el.classList.toggle('active', !!tab && p.tab === tab.id && tab.active === p.id && paneIds(tab.root).length > 1);
}
function focusActive() {
  const p = activePane();
  if (p?.opened && !inDialog() && !promptOpen()) p.term.focus();
}

// ---------- 터미널 찾기 ----------
// 분할 창마다 터미널 오른쪽 위에 찾기 칸을 띄운다. 화면 밖으로 스크롤된 내용(터미널이 기억하는 최근 10000줄)까지 찾는다.
// 터미널은 최근 출력이 아래에 쌓이므로 맨 아래(최근)부터 위로 찾는다: Enter, Cmd+G 는 위로, Shift+Enter, Cmd+Shift+G 는 아래로.
// 일치하는 곳을 모두 칠하고 몇 번째인지 보여 준다. 출력이 이어지면 잠시 뒤 다시 센다.
// 찾은 곳은 선택해서 보여 주지만, 사용자가 고른 것이 아니므로 클립보드에 자동 복사하지 않는다 (Cmd+C 로는 복사된다).
const FIND_LIMIT = 1000; // 칠하고 세는 최대 개수. 넘으면 개수 뒤에 + 를 붙인다.
// 색은 #RRGGBB 로만 적는다 (xterm 이 다른 형식의 배경색을 받지 않는다).
const FIND_DECO = {
  matchBackground: '#4b3c12', matchBorder: '#8a6d1f', matchOverviewRuler: '#d29922',
  activeMatchBackground: '#9a6a12', activeMatchBorder: '#ffd479', activeMatchColorOverviewRuler: '#ffd479',
};
// 찾기 방식(대소문자 구분, 정규식)은 모든 창이 같이 쓰고, 다음 실행 때도 유지한다.
// 단어 단위 찾기는 두지 않는다. 검색 애드온이 한 줄에서 첫 번째로 나온 곳만 단어인지 보므로,
// 같은 줄 앞에 단어가 아닌 곳(fx-2X)이 있으면 그 뒤의 단어(fx-2)는 세기만 하고 옮겨 갈 수 없다.
const FIND_KEYS = ['caseSensitive', 'regex'];
const findOpts = (() => {
  const saved = pref('findOpts', {});
  return Object.fromEntries(FIND_KEYS.map((k) => [k, saved?.[k] === true]));
})();
const samePos = (a, b) => !!a && !!b && a.start.x === b.start.x && a.start.y === b.start.y && a.end.x === b.end.x && a.end.y === b.end.y;
// 지금 선택된 범위가 찾기가 고른 곳인지
const isFindSel = (pane) => !!pane.find && samePos(pane.term.getSelectionPosition(), pane.find.sel);

function findBar(pane) {
  const input = h('input', { class: 'find-input', spellcheck: 'false' });
  const count = h('span', { class: 'find-count' });
  // 버튼을 눌러도 입력 칸의 포커스를 잃지 않게 한다 (눌러 가며 바로 이어서 칠 수 있게).
  const keep = (e) => e.preventDefault();
  const opt = (key, text) => h('button', { type: 'button', class: 'find-opt', onmousedown: keep, onclick: () => toggleFindOpt(key) }, text);
  const opts = { caseSensitive: opt('caseSensitive', 'Aa'), regex: opt('regex', '.*') };
  const up = h('button', { type: 'button', class: 'find-btn', onmousedown: keep, onclick: () => findRun(pane, 'up') }, icon('up'));
  const down = h('button', { type: 'button', class: 'find-btn', onmousedown: keep, onclick: () => findRun(pane, 'down') }, icon('down'));
  const close = h('button', { type: 'button', class: 'find-btn', onmousedown: keep, onclick: () => closeFind(pane) }, icon('close'));
  const el = h('div', { class: 'find', hidden: true }, input, count, Object.values(opts), up, down, close);
  // 글자를 칠 때마다 바로 찾는다. 한글을 조합하는 중에도 찾는다.
  input.addEventListener('input', () => findRun(pane, 'type'));
  input.addEventListener('keydown', (e) => {
    // 한글 조합을 끝내는 Enter 는 찾기로 보지 않는다.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      findRun(pane, e.shiftKey ? 'down' : 'up');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeFind(pane);
    }
  });
  // sel: 찾기가 마지막으로 선택한 범위, res: 마지막 결과 { index, count }, err: 정규식 오류 내용
  const f = { el, input, count, opts, up, down, close, sel: null, res: null, err: '' };
  pane.find = f;
  labelFind(pane);
  return f;
}

// 창마다 검색 애드온을 붙인다. 애드온은 줄 내용을 잠시(최대 15초) 기억해 두고 새 줄, 커서 이동, 크기 변경 때만 버리는데,
// 화면 지우기(Cmd+K)는 그 어느 것도 아니어서 지운 줄을 계속 찾는다. 그래서 화면을 지우면 새 애드온으로 바꿔 단다.
// keepSel: 찾기가 고른 곳을 계속 기억한다 (화면을 지운 경우가 아니면 그 위치가 그대로 맞다).
function attachSearch(pane, keepSel = false) {
  pane.search?.dispose();
  // 지운 줄의 위치는 이제 다른 줄을 가리키므로 잊는다.
  if (!keepSel) pane.find.sel = null;
  const search = new SearchAddon.SearchAddon({ highlightLimit: FIND_LIMIT });
  pane.term.loadAddon(search);
  search.onDidChangeResults(({ resultIndex, resultCount }) => {
    if (pane.search !== search) return;
    pane.find.res = { index: resultIndex, count: resultCount };
    pane.find.sel = pane.term.getSelectionPosition() || null;
    renderFind(pane);
  });
  pane.search = search;
}

// 칠한 것을 지우고, 출력이 올 때 다시 세는 것도 멈춘다.
// 애드온의 clearDecorations 는 출력 뒤 200ms 에 예약된 다시 찾기를 취소하지 않아서, 그 예약이 빈 글자로 돌며
// 남겨 둔 선택을 지우고 결과를 0으로 바꾼다. 애드온을 새로 달면 예약까지 함께 없어진다.
function stopSearch(pane) {
  attachSearch(pane, true);
}

// 언어를 바꿀 때도 부른다.
function labelFind(pane) {
  const f = pane.find;
  f.input.placeholder = tr`터미널에서 찾기`;
  f.opts.caseSensitive.title = tr`대소문자 구분`;
  f.opts.regex.title = tr`정규식`;
  f.up.title = tr`위로 찾기 (Enter, Cmd+G)`;
  f.down.title = tr`아래로 찾기 (Shift+Enter, Cmd+Shift+G)`;
  f.close.title = tr`닫기 (Esc)`;
  if (f.err) f.err = badRegex(f.input.value);
  renderFind(pane);
}

function renderFind(pane) {
  const f = pane.find;
  const r = f.res;
  const more = r && r.count >= FIND_LIMIT ? '+' : '';
  let text = '';
  if (f.err) text = tr`정규식 오류`;
  else if (f.input.value && r) text = !r.count ? tr`결과 없음` : r.index >= 0 ? `${r.index + 1}/${r.count}${more}` : `${r.count}${more}`;
  f.count.textContent = text;
  // 오류는 내용을 툴팁으로 보여 준다. 기본 툴팁(title)이 늦게 겹쳐 뜨지 않게 앱 툴팁 자리(data-tip)에 바로 넣는다.
  f.count.removeAttribute('title');
  if (f.err) f.count.dataset.tip = f.err;
  else delete f.count.dataset.tip;
  const bad = !!f.err || (!!f.input.value && r?.count === 0);
  f.input.classList.toggle('bad', bad);
  f.count.classList.toggle('bad', bad);
  for (const k of FIND_KEYS) f.opts[k].classList.toggle('on', findOpts[k]);
}

// 정규식으로 찾을 때 쓸 수 없는 식이면 그 이유를 돌려준다.
// 빈 글자와도 맞는 식(a* 등)은 찾은 곳이 0글자가 되어 선택도, 칠하기도 할 수 없으므로 받지 않는다.
function badRegex(text) {
  try {
    if (new RegExp(text, findOpts.caseSensitive ? '' : 'i').test('')) return tr`빈 글자와도 맞는 식은 쓸 수 없습니다`;
    return '';
  } catch (e) {
    return e.message;
  }
}

// dir: type(글자를 고침), up(위로), down(아래로), again(방식이 바뀌었거나 화면이 지워져 다시 셈, 다시 열었을 때)
// 위로 찾을 때 글자가 바뀌었으면, 지금 찾은 곳이 여전히 맞으면 그 자리에 머문다.
function findRun(pane, dir) {
  const f = pane.find;
  const text = f.input.value;
  f.err = text && findOpts.regex ? badRegex(text) : '';
  if (!text || f.err) {
    stopSearch(pane);
    if (!text && isFindSel(pane)) pane.term.clearSelection();
    f.res = null;
    renderFind(pane);
    return;
  }
  // 같은 글자를 다시 찾으면 다음 곳으로 넘어가므로, 다시 셀 때는 기억해 둔 글자를 지우고 지금 자리부터 찾는다.
  if (dir === 'again') pane.search.clearDecorations();
  const opts = { ...findOpts, decorations: FIND_DECO };
  if (dir === 'down') pane.search.findNext(text, opts);
  else pane.search.findPrevious(text, opts);
}

// 찾기 칸을 연다. 이미 열려 있으면 글자를 모두 골라 바로 새로 칠 수 있게 한다.
// 터미널에서 한 줄 이내의 글자를 골라 둔 채로 열면 그 글자로 찾는다.
function openFind() {
  const pane = activePane();
  if (!pane) return toast(tr`열린 세션이 없습니다`, true);
  const f = pane.find;
  const opening = f.el.hidden;
  f.el.hidden = false;
  const picked = opening && pane.term.hasSelection() && !isFindSel(pane) ? pane.term.getSelection() : '';
  // 정규식으로 찾는 중이면 고른 글자 그대로 찾도록 특수문자를 이스케이프해 넣는다.
  if (picked.trim() && picked.length <= 200 && !/[\r\n]/.test(picked)) f.input.value = findOpts.regex ? picked.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : picked;
  f.input.focus();
  f.input.select();
  if (opening && f.input.value) findRun(pane, 'again');
  else renderFind(pane);
}

// Cmd+G, Cmd+Shift+G: 찾기 칸이 닫혀 있어도 마지막으로 찾던 글자로 찾는다 (포커스는 옮기지 않는다).
function findStep(dir) {
  const pane = activePane();
  if (!pane) return;
  const f = pane.find;
  if (!f.input.value) { openFind(); return; }
  if (f.el.hidden) {
    // 닫을 때 지운 칠하기를 되살린다. 마지막으로 찾은 곳이 아직 선택되어 있으면 거기서 한 칸 더 간다.
    const fromLast = isFindSel(pane);
    f.el.hidden = false;
    findRun(pane, 'again');
    if (!fromLast || f.err) return;
  }
  findRun(pane, dir);
}

// 닫으면 칠한 것을 지운다. 찾은 곳의 선택과 찾던 글자는 남겨 둔다 (Cmd+C 로 복사, Cmd+G 로 이어 찾기).
function closeFind(pane) {
  const f = pane.find;
  if (f.el.hidden) return;
  f.el.hidden = true;
  stopSearch(pane);
  f.res = null;
  f.err = '';
  renderFind(pane);
  if (activePane() === pane) focusActive();
}

function toggleFindOpt(key) {
  findOpts[key] = !findOpts[key];
  setPref('findOpts', findOpts);
  // 열려 있는 찾기 칸은 모두 바뀐 방식으로 다시 센다.
  for (const p of S.panes.values()) {
    if (!p.find.el.hidden) findRun(p, 'again');
    else renderFind(p);
  }
}

// ---------- tabs and split layout ----------
// ids 를 번갈아 좌우/상하로 나눠 균등한 타일 배치를 만든다.
function tile(ids, dir) {
  if (ids.length === 1) return { type: 'pane', id: ids[0] };
  const m = Math.ceil(ids.length / 2);
  const next = dir === 'row' ? 'col' : 'row';
  return { type: 'split', dir, ratio: m / ids.length, a: tile(ids.slice(0, m), next), b: tile(ids.slice(m), next) };
}

function layout(tab) {
  const build = (node) => {
    if (node.type === 'pane') return S.panes.get(node.id).el;
    const ca = h('div', { class: 'cell' }, build(node.a));
    const cb = h('div', { class: 'cell' }, build(node.b));
    const apply = () => {
      ca.style.flex = `${node.ratio} 1 0px`;
      cb.style.flex = `${1 - node.ratio} 1 0px`;
    };
    apply();
    const gutter = h('div', { class: 'gutter' });
    const box = h('div', { class: `split ${node.dir}` }, ca, gutter, cb);
    gutter.addEventListener('mousedown', (e) => {
      e.preventDefault();
      drag((ev) => {
        const r = box.getBoundingClientRect();
        const v = node.dir === 'row' ? (ev.clientX - r.left) / r.width : (ev.clientY - r.top) / r.height;
        node.ratio = Math.min(0.9, Math.max(0.1, v));
        apply();
      }, node.dir === 'row' ? 'col-resize' : 'row-resize');
    });
    return box;
  };
  tab.el.replaceChildren(build(tab.root));
  tab.el.classList.toggle('broadcast', !!tab.broadcast);
  markActive();
}

function drag(onMove, cursor, onEnd) {
  document.body.classList.add('dragging');
  document.body.style.cursor = cursor;
  const up = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', up);
    document.body.classList.remove('dragging');
    document.body.style.cursor = '';
    onEnd?.();
    focusActive();
  };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', up);
}

// task: 작업이 연 탭이면 그 작업의 이름. 탭 제목으로 쓴다 (터미널 창 머리줄에는 세션 이름이 그대로 나온다).
function openTab(sessionIds, task = '') {
  const ids = sessionIds.filter(sessionById);
  if (!ids.length) return;
  const panes = ids.map(createPane);
  const tab = { id: newId(), root: tile(panes.map((p) => p.id), 'row'), active: panes[0].id, broadcast: false, el: h('div', { class: 'tabview' }) };
  for (const p of panes) { p.tab = tab.id; p.task = task; }
  S.tabs.push(tab);
  $('#workspace').append(tab.el);
  layout(tab);
  activateTab(tab.id);
}

function activateTab(id) {
  S.activeTab = id;
  for (const t of S.tabs) t.el.classList.toggle('active', t.id === id);
  renderTabs();
  markActive();
  sftpSync();
  requestAnimationFrame(focusActive);
}

function renderTabs() {
  $('#empty').hidden = S.tabs.length > 0;
  $('#tabs').replaceChildren(...S.tabs.map((t) => {
    const panes = tabPanes(t);
    const first = panes[0]?.task || panes[0]?.name || '';
    // 탭 안에 운영 세션이 하나라도 있으면 운영으로, 그다음 QA, 개발 순으로 표시한다.
    const tabEnv = ['prod', 'qa', 'dev'].find((env) => panes.some((p) => envOf(p.sessionId) === env)) || '';
    return h('div', {
      class: `tab${t.id === S.activeTab ? ' active' : ''}${tabEnv ? ` env-${tabEnv}` : ''}`, onmousedown: () => activateTab(t.id), title: panes.map((p) => (p.task ? `${p.task} (${p.name})` : p.name)).join(', '),
      oncontextmenu: (e) => { activateTab(t.id); menu(e, [
        cmdItem(tr`탭 닫기`, 'closeTab', '⇧⌘W', 'close'),
        '-',
        cmdItem(tr`이전 탭`, 'prevTab', '⇧⌘[', 'prev'),
        cmdItem(tr`다음 탭`, 'nextTab', '⇧⌘]', 'next'),
      ]); },
    },
      tabEnv && h('span', { class: `env-dot env-${tabEnv}`, title: ENV_NAMES[tabEnv]() }),
      h('span', { class: 't' }, first),
      panes.length > 1 && h('span', { class: 'n' }, String(panes.length)),
      h('button', { class: 'x', title: tr`탭 닫기`, onmousedown: (e) => e.stopPropagation(), onclick: () => closeTab(t.id) }, '×'));
  }));
  const tab = curTab();
  for (const id of ['btnSplitRow', 'btnSplitCol', 'btnBroadcast']) $(`#${id}`).disabled = !tab;
  $('#btnBroadcast').className = tab?.broadcast ? 'on warn' : '';
  $('#btnBroadcast .lbl').textContent = tab?.broadcast ? tr`동시 입력 켜짐` : tr`동시 입력`;
  $('#btnSftp').classList.toggle('on', S.sftpOpen);
}

function splitPane(dir, sessionId) {
  const tab = curTab();
  const sid = sessionId || activePane()?.sessionId;
  if (!sid || !sessionById(sid)) return;
  if (!tab) { openTab([sid]); return; }
  const pane = createPane(sid);
  pane.tab = tab.id;
  const target = tab.active;
  const walk = (n) => {
    if (n.type === 'pane') return n.id === target ? { type: 'split', dir, ratio: 0.5, a: n, b: { type: 'pane', id: pane.id } } : n;
    n.a = walk(n.a);
    n.b = walk(n.b);
    return n;
  };
  tab.root = walk(tab.root);
  tab.active = pane.id;
  layout(tab);
  renderTabs();
  sftpSync();
  requestAnimationFrame(focusActive);
}

function closePane(id) {
  const pane = S.panes.get(id);
  if (!pane) return;
  const tab = tabById(pane.tab);
  api.ssh.close(id);
  clearTimeout(pane.copyTimer);
  clearTimeout(pane.cwdTimer);
  pane.ro.disconnect();
  for (const done of pane.waiters.splice(0)) done(false);
  pane.term.dispose();
  pane.el.remove();
  S.panes.delete(id);
  if (tab) {
    const walk = (n) => {
      if (n.type === 'pane') return n.id === id ? null : n;
      const a = walk(n.a);
      const b = walk(n.b);
      if (!a) return b;
      if (!b) return a;
      n.a = a;
      n.b = b;
      return n;
    };
    tab.root = walk(tab.root);
    if (!tab.root) {
      const idx = S.tabs.indexOf(tab);
      S.tabs.splice(idx, 1);
      tab.el.remove();
      if (S.activeTab === tab.id) S.activeTab = (S.tabs[idx] || S.tabs[idx - 1])?.id || null;
    } else {
      if (tab.active === id) tab.active = paneIds(tab.root)[0];
      layout(tab);
    }
  }
  if (S.activeTab) activateTab(S.activeTab);
  else { renderTabs(); sftpSync(); }
  renderTree();
}

function closeTab(id) {
  for (const p of tabPanes(tabById(id))) closePane(p.id);
}

async function toggleBroadcast() {
  const tab = curTab();
  if (!tab) return;
  // 운영 세션이 든 탭에서 동시 입력을 켜면, 친 내용이 운영 서버에도 함께 들어간다. 켜기 전에 확인받는다.
  const prod = tabPanes(tab).filter(isProd).length;
  if (!tab.broadcast && prod && !await api.confirm(tr`운영 세션이 있는 탭에서 동시 입력을 켤까요?`,
    tr`입력한 내용이 운영 세션 ${prod}개를 포함해 이 탭의 모든 창에 함께 들어갑니다.`, tr`동시 입력 켜기`)) return focusActive();
  if (!S.tabs.includes(tab)) return;
  tab.broadcast = !tab.broadcast;
  tab.el.classList.toggle('broadcast', tab.broadcast);
  renderTabs();
  focusActive();
}

// ---------- SFTP panel ----------
const F = { paneId: null, path: '', entries: [], sel: new Set(), anchor: -1, jobs: new Map(), nav: 0, busy: 0 };
// 서버의 답을 기다리는 요청 수. 하나라도 있으면 패널 위쪽에 진행 막대를 보인다.
function sftpBusy(delta) {
  F.busy = Math.max(0, F.busy + delta);
  $('#sftpBusy').classList.toggle('on', F.busy > 0);
}

const fmtSize = (n) => {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
};
const fmtDate = (sec) => {
  const d = new Date(sec * 1000);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const joinRemote = (dir, name) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`);

function sftpMessage(text, isError = false) {
  $('#sftpList').replaceChildren(h('div', { class: `sftp-msg${isError ? ' error' : ''}` }, text));
}

// ---- 터미널 따라가기: 터미널의 현재 폴더가 바뀌면 파일 목록도 그 폴더로 옮긴다 ----
// stale: 물어본 뒤 사용자가 패널에서 직접 폴더를 옮겼으면, 늦게 온 답으로 그 이동을 덮어쓰지 않는다.
function onTermCwd(pane, dir, stale = false) {
  if (!dir || dir === pane.termCwd) return;
  pane.termCwd = dir;
  if (!S.follow || stale) return;
  if (S.sftpOpen && F.paneId === pane.id) { if (dir !== F.path) sftpLoad(dir, true); } else pane.cwd = dir;
}
// 명령을 실행한 뒤(Enter) 잠깐 기다렸다가 현재 폴더를 물어본다. 터미널에는 아무것도 입력하지 않는다.
// 터미널 출력에 섞여 오는 위치 알림(OSC 7)은 믿지 않는다. 화면에 찍힌 파일 내용만으로 파일 패널을 다른 폴더로 옮길 수 있기 때문이다.
function askTermCwd(pane, delay = 0) {
  if (!S.follow || !S.sftpOpen || F.paneId !== pane.id) return;
  clearTimeout(pane.cwdTimer);
  const nav = F.nav;
  pane.cwdTimer = setTimeout(() => {
    if (S.panes.get(pane.id)?.state !== 'ready') return;
    sftpBusy(1);
    api.ssh.cwd(pane.id).then((dir) => { if (S.panes.has(pane.id)) onTermCwd(pane, dir, F.nav !== nav); }, () => {}).finally(() => sftpBusy(-1));
  }, delay);
}
function toggleFollow() {
  S.follow = !S.follow;
  setPref('follow', S.follow);
  $('#sftpFollow').classList.toggle('on', S.follow);
  const pane = activePane();
  if (!S.follow || !pane) return;
  if (pane.termCwd && pane.termCwd !== F.path && F.paneId === pane.id) sftpLoad(pane.termCwd, true);
  askTermCwd(pane);
}

// ---- 기록: 앱이 서버에 실제로 보낸 요청을 창별로 모아 보여 준다 (메모리에만 둔다) ----
const LOG_MAX = 2000;
// 기록 창은 두 가지를 보여 준다: 터미널 창의 기록(메모리에만 있음), 작업의 실행 기록(암호화해 저장됨).
let logView = null; // { type: 'pane', id } | { type: 'runs', id, name, runs }
const pad2 = (x) => String(x).padStart(2, '0');
const logLine = ({ t, text }) => {
  const d = new Date(t);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}  ${text}`;
};
const runLine = (r) => {
  const d = new Date(r.at);
  const when = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  const result = { done: tr`완료`, stopped: tr`중단`, rejected: tr`비밀값 거부`, timeout: tr`시간 초과`, nomatch: tr`확인 실패`, error: tr`오류`, upload: tr`업로드 실패` }[r.result] || r.result;
  const parts = [when, result, r.total ? tr`${r.step}/${r.total} 단계` : '', tr`${Math.round(r.ms / 1000)}초`, r.file, r.hosts.join(', '), r.error].filter(Boolean);
  return parts.join('  ');
};
// 실행 한 건: 요약 한 줄과, 출력이 남아 있으면 펼쳐 보는 버튼. 출력은 누를 때 메인 프로세스에서 복호화해 받아 온다.
function runRow(r) {
  const out = h('div', { class: 'run-out', hidden: true });
  const btn = r.out > 0 && h('button', {
    type: 'button', class: 'run-out-btn',
    onclick: async () => {
      if (!out.hidden) {
        out.hidden = true;
        btn.textContent = tr`출력 보기`;
        return;
      }
      try {
        if (!out.textContent) out.textContent = await api.store.deployRunOutput(r.rid);
        out.hidden = false;
        btn.textContent = tr`출력 접기`;
      } catch (e) {
        fail(e);
      }
    },
  }, tr`출력 보기`);
  return h('div', { class: 'run', 'data-rid': r.rid }, h('div', { class: 'run-line' }, h('span', {}, runLine(r)), btn), out);
}
// 출력은 실행이 끝난 조금 뒤에 저장된다. 그 작업의 기록 창이 열려 있으면 다시 읽어 "출력 보기"가 나타나게 한다.
api.on('run:output', async (deployId) => {
  if (logView?.type !== 'runs' || logView.id !== deployId || !$('#logDlg').open) return;
  logView.runs = await api.store.deployRuns(deployId).catch(() => logView.runs);
  renderLog();
});
function renderLog() {
  const body = $('#logBody');
  if (logView?.type === 'runs') {
    $('#logTitle').textContent = tr`실행 기록: ${logView.name}`;
    $('#logNote').textContent = tr`이 작업을 언제 실행했고 어떻게 끝났는지 보여 줍니다(최근 300건). 실행하는 동안 터미널에 나온 출력도 함께 남기며, "출력 보기"로 펼칩니다(최근 50건, 길면 가운데를 줄임). 비밀값은 남기지 않습니다. 모두 암호화해 저장합니다.`;
    if (logView.runs.length) body.replaceChildren(...logView.runs.map(runRow));
    else body.textContent = tr`아직 실행한 적이 없습니다.`;
  } else {
    const pane = S.panes.get(logView?.id);
    $('#logTitle').textContent = pane ? tr`기록: ${pane.name}` : tr`기록`;
    $('#logNote').textContent = tr`SFTP 패널에서 한 동작과, 작업이나 자동 입력이 대신 입력한 내용을 보여 줍니다. 터미널에 직접 친 명령은 기록하지 않습니다. 앱을 끄면 사라지고 파일로 저장하지 않습니다.`;
    body.textContent = pane?.log.length ? pane.log.map(logLine).join('\n') : tr`아직 보낸 요청이 없습니다.`;
  }
  body.scrollTop = body.scrollHeight;
}
api.on('op:log', (paneId, entry) => {
  const pane = S.panes.get(paneId);
  if (!pane) return;
  pane.log.push(entry);
  if (pane.log.length > LOG_MAX) pane.log.splice(0, pane.log.length - LOG_MAX);
  if (logView?.type === 'pane' && logView.id === paneId && $('#logDlg').open) renderLog();
});
$('#sftpLog').onclick = () => {
  const pane = activePane();
  if (!pane) return toast(tr`열린 세션이 없습니다`, true);
  logView = { type: 'pane', id: pane.id };
  openDlg($('#logDlg'));
  renderLog(); // 창이 보인 뒤에 그려야 맨 아래(최근 기록)로 내려간다
};
async function showRuns(dp) {
  try {
    logView = { type: 'runs', id: dp.id, name: dp.name, runs: await api.store.deployRuns(dp.id) };
    openDlg($('#logDlg'));
    renderLog();
  } catch (e) {
    fail(e);
  }
}
$('#logClear').onclick = async () => {
  if (logView?.type === 'runs') {
    logView.runs = await api.store.clearDeployRuns(logView.id).catch((e) => { fail(e); return logView.runs; });
  } else {
    const pane = S.panes.get(logView?.id);
    if (pane) pane.log = [];
  }
  renderLog();
};
$('#logClose').onclick = () => $('#logDlg').close();
$('#logDlg').addEventListener('close', () => focusActive());

// 활성 분할 창이 바뀌면 그 창의 서버로 파일 목록을 맞춘다.
function sftpSync(force = false) {
  if (!S.sftpOpen) return;
  const pane = activePane();
  const ready = pane?.state === 'ready';
  for (const id of ['sftpUp', 'sftpRefresh', 'sftpUpload', 'sftpDownload', 'sftpMkdir', 'sftpPath']) $(`#${id}`).disabled = !ready;
  $('#sftpTarget').textContent = pane ? pane.name : '';
  if (!ready) {
    F.paneId = null;
    $('#sftpPath').value = '';
    sftpMessage(pane ? tr`세션이 연결되면 파일 목록이 표시됩니다.` : tr`세션을 열면 그 서버의 파일을 볼 수 있습니다.`);
    return;
  }
  if (F.paneId !== pane.id || force) {
    if (F.paneId !== pane.id) { F.path = ''; F.entries = []; F.sel.clear(); sftpMessage(tr`불러오는 중...`); }
    F.paneId = pane.id;
    if (S.follow && !pane.cwd) {
      // 처음 여는 창: 터미널의 위치부터 물어보고 그 폴더를 연다 (홈을 먼저 열었다가 같은 폴더를 한 번 더 읽지 않게).
      sftpBusy(1);
      api.ssh.cwd(pane.id).then((dir) => dir, () => null).then((dir) => {
        sftpBusy(-1);
        if (F.paneId !== pane.id) return;
        if (dir) pane.termCwd = dir;
        sftpLoad(dir || '');
      });
    } else {
      sftpLoad(pane.cwd);
      askTermCwd(pane);
    }
  }
}

// quiet: 터미널을 따라가다 실패한 경우(권한 없음 등)에는 알리지 않고 보던 목록을 그대로 둔다.
async function sftpLoad(dir, quiet = false) {
  const id = F.paneId;
  if (!id) return;
  if (!quiet) F.nav++;
  sftpBusy(1);
  try {
    const r = await api.sftp.list(id, dir || '');
    if (F.paneId !== id) return;
    F.path = r.path;
    F.entries = r.entries;
    F.sel.clear();
    F.anchor = -1;
    const pane = S.panes.get(id);
    if (pane) pane.cwd = r.path;
    $('#sftpPath').value = r.path;
    renderFiles();
  } catch (e) {
    if (F.paneId !== id) return;
    $('#sftpPath').value = F.path;
    if (quiet) return;
    if (F.entries.length && dir !== F.path) fail(e);
    else sftpMessage(errMsg(e), true);
  } finally {
    sftpBusy(-1);
  }
}

function renderFiles() {
  if (!F.entries.length) { sftpMessage(tr`빈 폴더입니다.`); return; }
  $('#sftpList').replaceChildren(...F.entries.map((en, i) => h('div', {
    class: `frow${en.dir ? ' d' : ''}${F.sel.has(en.name) ? ' sel' : ''}`,
    title: en.name,
    onclick: (e) => selectRow(e, i),
    ondblclick: () => (en.dir ? sftpLoad(joinRemote(F.path, en.name)) : sftpDownload([en.name])),
    oncontextmenu: (e) => {
      if (!F.sel.has(en.name)) { F.sel.clear(); F.sel.add(en.name); F.anchor = i; renderFiles(); }
      const names = [...F.sel];
      menu(e, [
        en.dir && names.length === 1 && { label: tr`열기`, icon: 'folder', hot: 'Enter', run: () => sftpLoad(joinRemote(F.path, en.name)) },
        { label: names.length > 1 ? tr`다운로드 (${names.length}개)` : tr`다운로드`, icon: 'download', hot: 'D', run: () => sftpDownload(names) },
        names.length === 1 && { label: tr`이름 변경`, icon: 'edit', hot: 'R', run: () => sftpRename(en.name) },
        '-',
        { label: names.length > 1 ? tr`삭제 (${names.length}개)` : tr`삭제`, icon: 'trash', hot: 'Backspace', danger: true, run: () => sftpRemove(names) },
      ]);
    },
  }, h('span', { class: 'fname' }, en.dir ? `${en.name}/` : en.name),
  h('span', { class: 'fsize' }, en.dir ? '' : fmtSize(en.size)),
  h('span', { class: 'fdate' }, fmtDate(en.mtime)))));
}

function selectRow(e, i) {
  const name = F.entries[i].name;
  if (e.shiftKey && F.anchor >= 0) {
    F.sel.clear();
    const [a, b] = [Math.min(F.anchor, i), Math.max(F.anchor, i)];
    for (let k = a; k <= b; k++) F.sel.add(F.entries[k].name);
  } else if (e.metaKey) {
    if (F.sel.has(name)) F.sel.delete(name); else F.sel.add(name);
    F.anchor = i;
  } else {
    F.sel.clear();
    F.sel.add(name);
    F.anchor = i;
  }
  renderFiles();
}

function sftpDownload(names) {
  if (!F.paneId) return;
  if (!names.length) { toast(tr`다운로드할 항목을 먼저 선택하세요.`); return; }
  api.sftp.download(F.paneId, names.map((n) => joinRemote(F.path, n))).catch(fail);
}
async function sftpRename(name) {
  const next = await askText({ title: tr`새 이름`, value: name });
  if (!next?.trim() || next === name) return;
  if (next.includes('/')) { toast(tr`이름에 / 를 쓸 수 없습니다.`, true); return; }
  api.sftp.rename(F.paneId, joinRemote(F.path, name), joinRemote(F.path, next.trim())).then(() => sftpLoad(F.path), fail);
}
function sftpRemove(names) {
  api.sftp.remove(F.paneId, names.map((n) => joinRemote(F.path, n))).then((done) => done && sftpLoad(F.path), (e) => { fail(e); sftpLoad(F.path); });
}

$('#sftpUp').onclick = () => sftpLoad(F.path.replace(/\/[^/]*\/?$/, '') || '/');
$('#sftpRefresh').onclick = () => sftpLoad(F.path);
$('#sftpFollow').onclick = toggleFollow;
$('#sftpPath').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sftpLoad(e.target.value.trim());
  e.stopPropagation();
});
$('#sftpDownload').onclick = () => sftpDownload([...F.sel]);
$('#sftpUpload').onclick = () => F.paneId && api.sftp.pickUpload(F.paneId, F.path).catch(fail);
$('#sftpMkdir').onclick = async () => {
  const name = await askText({ title: tr`새 폴더 이름` });
  if (!name?.trim()) return;
  if (name.includes('/')) { toast(tr`이름에 / 를 쓸 수 없습니다.`, true); return; }
  api.sftp.mkdir(F.paneId, joinRemote(F.path, name.trim())).then(() => sftpLoad(F.path), fail);
};

// Finder 에서 끌어다 놓기 -> 업로드
const sftpEl = $('#sftp');
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
let dragDepth = 0;
sftpEl.addEventListener('dragenter', (e) => { if (hasFiles(e) && F.paneId) { dragDepth++; sftpEl.classList.add('drop'); } });
sftpEl.addEventListener('dragleave', () => { if (dragDepth > 0 && --dragDepth === 0) sftpEl.classList.remove('drop'); });
sftpEl.addEventListener('drop', (e) => {
  dragDepth = 0;
  sftpEl.classList.remove('drop');
  if (!hasFiles(e) || !F.paneId) return;
  const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
  if (paths.length) api.sftp.upload(F.paneId, paths, F.path).catch(fail);
});
// 창의 다른 곳에 떨어뜨렸을 때 파일이 열리지 않게 막는다.
document.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = sftpEl.contains(e.target) && F.paneId && hasFiles(e) ? 'copy' : 'none';
});
document.addEventListener('drop', (e) => e.preventDefault());

api.on('sftp:progress', (job) => {
  F.jobs.set(job.id, job);
  if (job.state !== 'run') {
    if (job.kind === 'up' && job.paneId === F.paneId) sftpLoad(F.path);
    if (job.state === 'done') setTimeout(() => { F.jobs.delete(job.id); renderJobs(); }, 5000);
  }
  renderJobs();
});
function renderJobs() {
  $('#sftpJobs').replaceChildren(...[...F.jobs.values()].reverse().map((j) => {
    const pct = j.state === 'done' ? 100 : j.total ? Math.floor((j.done / j.total) * 100) : 0;
    const kind = j.kind === 'up' ? tr`업로드` : tr`다운로드`;
    const status = j.state === 'error' ? tr`실패: ${j.error}` : j.state === 'done' ? tr`완료 (파일 ${j.count}개)` : `${j.file} ${pct}%`;
    return h('div', { class: `job ${j.state}` },
      h('div', { class: 'jt' }, h('span', {}, kind), h('span', { class: 'jn' }, j.label),
        j.state === 'error' && h('button', { class: 'x', onclick: () => { F.jobs.delete(j.id); renderJobs(); } }, '×')),
      h('div', {}, status),
      h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })));
  }));
}

// 왼쪽 사이드바(세션, 작업 목록)를 접거나 편다. 접으면 터미널이 그만큼 넓어진다.
function toggleSidebar() {
  S.sideOpen = !S.sideOpen;
  setPref('sideOpen', S.sideOpen);
  $('#sidebar').hidden = !S.sideOpen;
  $('#sideResizer').hidden = !S.sideOpen;
  $('#btnSidebar').classList.toggle('on', S.sideOpen);
  focusActive();
}
$('#btnSidebar').onclick = toggleSidebar;

function toggleSftp() {
  S.sftpOpen = !S.sftpOpen;
  setPref('sftpOpen', S.sftpOpen);
  $('#sftp').hidden = !S.sftpOpen;
  $('#sftpResizer').hidden = !S.sftpOpen;
  F.paneId = null;
  renderTabs();
  sftpSync();
  focusActive();
}

// ---------- chrome: buttons, resizers, shortcuts ----------
$('#btnNewSession').onclick = () => editSession(null);
$('#btnNewFolder').onclick = () => newFolder();
$('#btnImport').onclick = async () => {
  try {
    const { result, state } = await api.store.importSshConfig();
    applyState(state);
    const lines = [tr`~/.ssh/config 에서 ${result.added}개를 가져왔습니다.${result.skipped ? tr` (이미 있는 ${result.skipped}개는 건너뜀)` : ''}`];
    if (result.unresolved.length) lines.push(tr`점프 호스트를 연결하지 못함: ${result.unresolved.join(', ')}`);
    toast(lines.join('\n'));
  } catch (e) {
    fail(e);
  }
};
$('#treeFilter').addEventListener('input', (e) => { S.filter = e.target.value; renderTree(); });
$('#btnSplitRow').onclick = () => splitPane('row');
$('#btnSplitCol').onclick = () => splitPane('col');
$('#btnBroadcast').onclick = toggleBroadcast;
$('#btnSftp').onclick = toggleSftp;

function makeResizer(handle, target, fromRight, min, max) {
  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    handle.classList.add('active');
    drag((ev) => {
      const r = target.getBoundingClientRect();
      const w = fromRight ? r.right - ev.clientX : ev.clientX - r.left;
      target.style.width = `${Math.min(max, Math.max(min, w))}px`;
    }, 'col-resize', () => handle.classList.remove('active'));
  });
}
makeResizer($('#sideResizer'), $('#sidebar'), false, 170, 480);

// 작업 구역의 높이: 구역 위의 가로 띠를 위아래로 끌어 넓히거나 줄인다. 정한 높이는 다음에 켤 때도 유지한다.
// 정하지 않았으면 내용만큼만 차지한다 (사이드바의 45%까지).
function setTaskHeight(px) {
  const max = Math.max(80, $('#sidebar').getBoundingClientRect().height - 220);
  const hgt = Math.round(Math.min(max, Math.max(60, px)));
  $('#deploys').style.height = `${hgt}px`;
  $('#deploys').style.maxHeight = 'none';
  return hgt;
}
if (Number(pref('taskHeight', 0)) > 0) setTaskHeight(Number(pref('taskHeight', 0)));
$('#taskResizer').addEventListener('mousedown', (e) => {
  e.preventDefault();
  const handle = e.currentTarget;
  handle.classList.add('active');
  const bottom = $('#deploys').getBoundingClientRect().bottom;
  const head = $('#deploys').getBoundingClientRect().top - handle.getBoundingClientRect().bottom;
  let hgt = 0;
  drag((ev) => { hgt = setTaskHeight(bottom - ev.clientY - head); }, 'row-resize', () => {
    handle.classList.remove('active');
    if (hgt) setPref('taskHeight', hgt);
  });
});
// 두 번 누르면 정해 둔 높이를 풀고 내용에 맞춘다.
$('#taskResizer').addEventListener('dblclick', () => {
  $('#deploys').style.height = '';
  $('#deploys').style.maxHeight = '';
  setPref('taskHeight', 0);
});
makeResizer($('#sftpResizer'), $('#sftp'), true, 260, 800);

// ---------- 단축키 ----------
// 탭 이동: 마지막에서 다음으로 가면 처음으로 돌아간다.
function cycleTab(step) {
  if (S.tabs.length < 2) return;
  const i = S.tabs.findIndex((t) => t.id === S.activeTab);
  activateTab(S.tabs[(i + step + S.tabs.length) % S.tabs.length].id);
}

// 분할 창 이동: 화면에서 그 방향에 있는 창 중 가장 가까운 창으로 간다.
function movePane(dir) {
  const tab = curTab();
  const cur = activePane();
  if (!tab || !cur) return;
  const a = cur.el.getBoundingClientRect();
  const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const [ax, ay] = mid(a);
  let best = null;
  let bestDist = Infinity;
  for (const p of tabPanes(tab)) {
    if (p === cur) continue;
    const b = p.el.getBoundingClientRect();
    const inDir = { left: b.right <= a.left + 1, right: b.left >= a.right - 1, up: b.bottom <= a.top + 1, down: b.top >= a.bottom - 1 }[dir];
    if (!inDir) continue;
    const [bx, by] = mid(b);
    const dist = Math.hypot(bx - ax, by - ay);
    if (dist < bestDist) { bestDist = dist; best = p; }
  }
  if (best) { setActivePane(best.id); focusActive(); }
}

function setFontSize(n) {
  const size = clampFont(n);
  if (size === S.fontSize) return;
  S.fontSize = size;
  setPref('fontSize', size);
  for (const p of S.panes.values()) {
    p.term.options.fontSize = size;
    if (p.opened) scheduleFit(p);
  }
}

// 터미널에 커서가 있으면 터미널 내용 전체를, 입력 칸이면 그 칸의 글자를 고른다.
function selectAll() {
  const el = document.activeElement;
  const pane = [...S.panes.values()].find((p) => p.term.textarea === el);
  if (pane) pane.term.selectAll();
  else if (typeof el?.select === 'function') el.select();
}

function findSession() {
  if (!S.sideOpen) toggleSidebar();
  const input = $('#treeFilter');
  input.focus();
  input.select();
}
$('#treeFilter').addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key !== 'Enter' && e.key !== 'Escape') return;
  // Enter 는 맨 위 세션을 연다. 어느 쪽이든 검색어를 비우고 터미널로 돌아간다.
  const first = e.key === 'Enter' && $('#tree .node.session');
  e.target.value = '';
  S.filter = '';
  renderTree();
  if (first) openTab([first.dataset.id]);
  else focusActive();
});

// ---------- 업데이트 알림 ----------
// 메인 프로세스가 새 버전을 알려 오면 제목 줄에 표시한다 (없으면 null). 누르면 업데이트 확인 창을 연다.
let updateVersion = null;
function showUpdateNotice() {
  $('#btnUpdate').hidden = !updateVersion;
  $('#btnUpdate').textContent = updateVersion ? tr`업데이트 ${updateVersion}` : '';
}
relabel.push(showUpdateNotice);
api.on('ui:update', (version) => { updateVersion = typeof version === 'string' ? version : null; showUpdateNotice(); });
$('#btnUpdate').onclick = () => api.app.checkUpdate().catch(fail);

// ---------- SolDeck 정보 ----------
// 버전, 구성 요소, 함께 배포하는 오픈소스는 메인 프로세스가 설치된 것에서 읽어 준다.
async function showAbout() {
  try {
    const a = await api.app.about();
    $('#aboutVer').textContent = tr`버전 ${a.version}`;
    const row = (name, version, license) => h('tr', {}, h('td', {}, name), h('td', {}, version), h('td', {}, license));
    $('#aboutRows').replaceChildren(
      ...a.runtime.map((r) => row(r.name, r.version, r.license || tr`Electron 에 포함`)),
      ...a.packages.map((p) => row(p.name, p.version, p.license || '-')),
    );
    $('#aboutCopy').textContent = [a.copyright, a.license && tr`${a.license} 라이선스`].filter(Boolean).join(', ');
    openDlg($('#aboutDlg'));
  } catch (e) {
    fail(e);
  }
}
$('#aboutHome').onclick = () => api.app.openHome().catch(fail);
$('#aboutUpdate').onclick = () => api.app.checkUpdate().catch(fail);
$('#aboutClose').onclick = () => $('#aboutDlg').close();
$('#aboutDlg').addEventListener('close', () => focusActive());

const COMMANDS = {
  about: showAbout,
  newSession: () => editSession(null),
  findSession,
  splitRow: () => splitPane('row'),
  splitCol: () => splitPane('col'),
  closePane: () => { const p = activePane(); if (p) closePane(p.id); },
  closeTab: () => { if (S.activeTab) closeTab(S.activeTab); },
  prevTab: () => cycleTab(-1),
  nextTab: () => cycleTab(1),
  paneLeft: () => movePane('left'),
  paneRight: () => movePane('right'),
  paneUp: () => movePane('up'),
  paneDown: () => movePane('down'),
  // 화면을 지우면 검색 애드온을 새로 달아 지운 줄을 잊게 하고, 찾기 칸이 열려 있으면 다시 센다 (attachSearch 참고).
  clear: () => {
    const p = activePane();
    if (!p) return;
    p.term.clear();
    attachSearch(p);
    if (!p.find.el.hidden) findRun(p, 'again');
  },
  find: openFind,
  findUp: () => findStep('up'),
  findDown: () => findStep('down'),
  broadcast: toggleBroadcast,
  sftp: toggleSftp,
  sidebar: toggleSidebar,
  fontUp: () => setFontSize(S.fontSize + 1),
  fontDown: () => setFontSize(S.fontSize - 1),
  fontReset: () => setFontSize(FONT_SIZE.base),
  selectAll,
};
for (let n = 1; n <= 9; n++) COMMANDS[`tab${n}`] = () => { if (S.tabs[n - 1]) activateTab(S.tabs[n - 1].id); };

// 우클릭 메뉴 항목: 단축키가 있는 명령은 같은 명령을 부르고 단축키를 옆에 보여 준다.
function cmdItem(label, name, key, ic) {
  return { label, key, icon: ic, run: () => runCommand(name) };
}
// 세션 목록의 빈 곳을 우클릭했을 때
$('#tree').addEventListener('contextmenu', (e) => {
  if (e.target.closest('.node')) return;
  menu(e, [
    cmdItem(tr`새 세션`, 'newSession', '⌘N', 'plus'),
    { label: tr`새 폴더`, icon: 'newFolder', hot: 'F', run: () => newFolder() },
    cmdItem(tr`세션 찾기`, 'findSession', '⌘P', 'search'),
    ...foldItems(FOLDS.tree),
  ]);
});

// 대화상자 안에서 입력 중이면 방해되지 않게 전체 선택만 받는다.
function runCommand(name) {
  if (!Object.hasOwn(COMMANDS, name)) return;
  if (name !== 'selectAll' && name !== 'about' && (inDialog() || promptOpen())) return;
  COMMANDS[name]();
}
// 메뉴에서 고른 명령. 단축키를 메뉴가 먼저 가로채는 경우에도 이 길로 들어온다.
api.on('menu:cmd', runCommand);

// 한글 입력 상태에서도 같은 키로 동작하도록 글자(key)가 아닌 자판 위치(code)로 판단한다.
function shortcutOf(e) {
  if (!e.metaKey || e.ctrlKey) return null;
  const shift = e.shiftKey;
  if (e.altKey) return shift ? null : { ArrowLeft: 'paneLeft', ArrowRight: 'paneRight', ArrowUp: 'paneUp', ArrowDown: 'paneDown' }[e.key] || null;
  const plain = (name) => (shift ? null : name);
  switch (e.code) {
    case 'KeyD': return shift ? 'splitCol' : 'splitRow';
    case 'KeyW': return shift ? 'closeTab' : 'closePane';
    case 'KeyI': return shift ? 'broadcast' : null;
    case 'KeyB': return shift ? 'sidebar' : 'sftp';
    case 'KeyN': return plain('newSession');
    case 'KeyP': return plain('findSession');
    case 'KeyK': return plain('clear');
    case 'KeyF': return plain('find');
    case 'KeyG': return shift ? 'findDown' : 'findUp';
    case 'KeyA': return plain('selectAll');
    case 'Equal': return 'fontUp';
    case 'Minus': return plain('fontDown');
    case 'Digit0': return plain('fontReset');
    case 'BracketLeft': return shift ? 'prevTab' : null;
    case 'BracketRight': return shift ? 'nextTab' : null;
    default: return /^Digit[1-9]$/.test(e.code) ? plain(`tab${e.code.slice(5)}`) : null;
  }
}
window.addEventListener('keydown', (e) => {
  const name = shortcutOf(e);
  if (!name) return;
  e.preventDefault();
  e.stopPropagation();
  runCommand(name);
}, true);

// ---------- boot ----------
for (const [id, name] of Object.entries({
  btnImport: 'download', // "+ 세션" 같은 버튼은 글자에 이미 + 가 있어 아이콘을 붙이지 않는다
  btnSplitRow: 'splitRow', btnSplitCol: 'splitCol', btnBroadcast: 'broadcast',
  sftpUp: 'up', sftpRefresh: 'refresh', sftpUpload: 'upload', sftpDownload: 'download', sftpMkdir: 'newFolder', sftpLog: 'list', sftpFollow: 'follow',
})) decorate(id, name);
// 양쪽 패널을 접고 펴는 버튼은 글자 없이 아이콘만 둔다.
$('#btnSidebar').replaceChildren(icon('sideLeft'));
$('#btnTaskFile').replaceChildren(icon('files'));
$('#btnSftp').replaceChildren(icon('sideRight'));
$('#btnSidebar').classList.add('on');

// ---------- 언어 ----------
// index.html 에 적힌 한국어 문구(글자, title, placeholder) 중 번역표에 있는 것을 모아 두고, 언어를 바꿀 때 고쳐 쓴다.
// 세션 이름처럼 사용자가 적은 글자는 건드리지 않도록, 처음 한 번만 모은다 (이때는 목록이 아직 비어 있다).
const staticTexts = [];
(() => {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n;
    const text = node.nodeValue.trim();
    if (!text || !I18N.has(text) || node.parentElement.closest('.fold')) continue;
    const [pre, post] = [node.nodeValue.match(/^\s*/)[0], node.nodeValue.match(/\s*$/)[0]];
    staticTexts.push([(v) => { node.nodeValue = pre + v + post; }, text]);
  }
  for (const el of document.querySelectorAll('[title], [placeholder]')) {
    for (const attr of ['title', 'placeholder']) {
      const text = el.getAttribute(attr);
      if (text && I18N.has(text)) staticTexts.push([(v) => el.setAttribute(attr, v), text]);
    }
  }
})();
function setLang(lang) {
  I18N.setLang(lang);
  document.documentElement.lang = I18N.getLang();
  for (const [apply, text] of staticTexts) apply(tr(text));
  for (const apply of relabel) apply();
  syncEnv();
  renderTree();
  renderSnippets();
  renderDeploys();
  renderTabs();
  renderJobs();
  for (const p of S.panes.values()) {
    p.stateEl.textContent = stateText(p.state);
    p.el.querySelector('.pane-cmd .lbl').textContent = tr`명령`;
    labelFind(p);
  }
  if (S.sftpOpen) { if (F.paneId) renderFiles(); else sftpSync(); }
}
api.on('ui:lang', setLang);
$('#sftpFollow').classList.toggle('on', S.follow);
// SFTP 패널은 기본으로 열어 두고, 닫았으면 다음 실행 때도 닫힌 채로 시작한다.
if (pref('sftpOpen', true) !== false) toggleSftp();
if (pref('sideOpen', true) === false) toggleSidebar();
api.store.get().then(applyState, fail);
renderTabs();
