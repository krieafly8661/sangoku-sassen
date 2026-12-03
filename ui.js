// 画面：はじめ・編成・待合・対戦
'use strict';

const $ = s => document.querySelector(s);
function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(text, on, cls) { const b = h('button', cls, text); b.onclick = on; return b; }
const clone = o => JSON.parse(JSON.stringify(o));
const fmt = n => Math.round(n).toLocaleString();

const App = {
  mode: null,        // 'cpu' | 'host' | 'guest'
  my: 0,             // 自分が st.sides の何番か（部屋に入った側は 1）
  st: null,
  orders: null,
  shown: 0,          // 画面に出し終えたログの行数
  playing: false, fast: false, timer: 0,
  waiting: false,    // 通信で相手の命令待ち
  foeChosen: false,
  pending: [null, null],
  foeTeam: null,     // CPUの部隊、またはホストから見た相手の部隊
  pickMode: false,
  teams: [],         // 保存した編成（最大 TEAM_SLOTS）
  slot: 0,           // 使う編成
  get team() { return this.teams[this.slot]; },
  set team(t) { this.teams[this.slot] = t; },
};

// ---------- 編成の保存と点検 ----------
function defaultTeam(i) {
  const ids = Object.keys(PRESETS);
  const t = clone(PRESETS[ids[i % ids.length]]);
  t.name = `編成${i + 1}`;
  return t;
}
function loadTeams() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('sgs-teams')); } catch (e) { /* 初回 */ }
  const teams = [];
  for (let i = 0; i < TEAM_SLOTS; i++) teams.push((saved && cleanTeam(saved.teams && saved.teams[i])) || defaultTeam(i));
  App.teams = teams;
  App.slot = saved && Number.isInteger(saved.slot) && saved.slot >= 0 && saved.slot < TEAM_SLOTS ? saved.slot : 0;
}
function saveTeam() { localStorage.setItem('sgs-teams', JSON.stringify({ slot: App.slot, teams: App.teams })); }

// 届いた部隊（通信）や保存データを点検して、正しい形にする。直せないときは null
function cleanTeam(t) {
  if (!t || typeof t !== 'object' || !Array.isArray(t.members) || t.members.length !== 3) return null;
  if (!TROOP_TYPES.includes(t.type)) return null;
  const seen = new Set();
  const members = [];
  for (const m of t.members) {
    if (!m || !GENERALS[m.gid] || seen.has(m.gid)) return null;
    seen.add(m.gid);
    const tac = (Array.isArray(m.tactics) ? m.tactics : []).slice(0, 2).map(x => (LEARNABLE.includes(x) ? x : null));
    while (tac.length < 2) tac.push(null);
    members.push({ gid: m.gid, tactics: tac, book: BOOKS[m.book] ? m.book : 'low' });
  }
  for (const m of members) if (m.tactics[0] && m.tactics[0] === m.tactics[1]) m.tactics[1] = null;
  const cards = (Array.isArray(t.cards) ? t.cards : []).filter(c => CARDS[c]).slice(0, CARD_RULES.deck);
  const count = {};
  for (const c of cards) { count[c] = (count[c] || 0) + 1; if (count[c] > CARD_RULES.copies) return null; }
  return { name: String(t.name || '自軍').slice(0, 12), type: t.type, members, cards };
}
function teamProblems(t) {
  const p = [];
  if (t.cards.length !== CARD_RULES.deck) p.push(`計略カードが${t.cards.length}枚です（${CARD_RULES.deck}枚にしてください）`);
  return p;
}

// ---------- 画面の切り替え ----------
function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.add('hidden');
  $('#' + id).classList.remove('hidden');
  window.scrollTo(0, 0);
}
function modal(text, buttons) {
  $('#modal-text').textContent = text;
  const box = $('#modal-btns');
  box.innerHTML = '';
  for (const [label, fn, cls] of buttons) box.appendChild(btn(label, () => { $('#modal').classList.add('hidden'); fn && fn(); }, cls));
  $('#modal').classList.remove('hidden');
}
function toTitle(note) {
  clearTimeout(App.timer);
  if (App.mode === 'host' || App.mode === 'guest') Net.close();
  App.mode = null; App.st = null; App.playing = false;
  $('#logpanel').classList.add('hidden');
  $('#title-note').textContent = note || '';
  renderTitle();
  show('scr-title');
}
function renderTitle() {
  const sel = $('#use-team');
  sel.innerHTML = '';
  App.teams.forEach((t, i) => {
    const o = h('option', '', `${i + 1}. ${t.name}（${t.type}兵：${t.members.map(m => GENERALS[m.gid].name).join('・')}）`);
    o.value = i; o.selected = i === App.slot;
    sel.append(o);
  });
  sel.onchange = () => { App.slot = +sel.value; saveTeam(); };
}

document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (!go) return;
  const k = go.dataset.go;
  if (k === 'back') return toTitle($('#ed-msg').textContent);
  if (k === 'edit') { renderEdit(); return show('scr-edit'); }
  if (k === 'leave') {
    if (App.st && !App.st.result) return modal('退却しますか？', [['退却する', () => toTitle()], ['続ける', null]]);
    return toTitle();
  }
  const prob = teamProblems(App.team);
  if (prob.length) { $('#title-note').textContent = '編成を直してください：' + prob.join('、'); return; }
  if (k === 'cpu') return chooseCpu();
  if (k === 'host') return startHost();
  if (k === 'join') {
    const code = $('#join-code').value.trim().toUpperCase();
    if (code.length !== 5) { $('#title-note').textContent = '部屋の番号は5文字です'; return; }
    return startJoin(code);
  }
});

// ---------- 編成 ----------
function tacticLine(id) {
  const t = TACTICS[id];
  return `【${t.name}】${t.q || ''}・${KIND_NAME[t.kind]}${t.cost ? '・行動力' + t.cost : ''}：${describe(id)}`;
}
function renderEdit() {
  const changed = () => { saveTeam(); renderEdit(); };
  // 編成の切り替え（最大 TEAM_SLOTS）
  const tabs = $('#ed-slots-tabs'); tabs.innerHTML = '';
  App.teams.forEach((tm, i) => tabs.append(btn(`${i + 1}`, () => { App.slot = i; changed(); }, i === App.slot ? 'on' : '')));
  const t = App.team;
  $('#ed-name').value = t.name;
  $('#ed-name').oninput = e => { t.name = e.target.value.slice(0, 12) || `編成${App.slot + 1}`; saveTeam(); };

  const seg = $('#ed-type'); seg.innerHTML = '';
  for (const ty of TROOP_TYPES) seg.appendChild(btn(ty + '兵', () => { t.type = ty; changed(); }, ty === t.type ? 'on' : ''));

  const slots = $('#ed-slots'); slots.innerHTML = '';
  t.members.forEach((m, i) => {
    const g = GENERALS[m.gid];
    const box = h('div', 'slot');
    const head = h('div', 'slot-head');
    head.append(h('span', 'pos', POS_NAME[i] + (i === 0 ? '（主将）' : '')));
    head.append(pickBtn(`${g.name}（${g.faction}）`, () => pickGeneral(t, i, changed)));
    box.append(head);

    const apt = g.apt[t.type];
    const mul = APT_MUL[apt];
    const st = STAT_KEYS.map(k => `${STAT_NAME[k]}${['atk', 'int', 'def'].includes(k) ? Math.round(g.stats[k] * mul) : g.stats[k]}`).join(' ');
    box.append(h('div', 'info', `${t.type}兵の適性 ${apt}　${st}`));
    if (g.own) {
      const d = h('div', 'info', '自帯' + tacticLine(g.own));
      if (!usableIn(t, g.own)) d.append(h('b', 'warn', '（この兵種では働かない）'));
      box.append(d);
    } else box.append(h('div', 'info', `自帯【${g.domestic}】内政戦法なので、戦闘では効かない`));

    const grid = h('div', 'grid');
    [0, 1].forEach(j => {
      grid.append(pickBtn(m.tactics[j] ? TACTICS[m.tactics[j]].name : null, () => pickTactic(t, i, j, changed), `戦法${j + 1}：`));
    });
    box.append(grid);
    for (const id of m.tactics.filter(Boolean)) {
      const d = h('div', 'info', tacticLine(id));
      if (!usableIn(t, id)) d.append(h('b', 'warn', '（この兵種では働かない）'));
      box.append(d);
    }
    const bs = h('select');
    for (const id in BOOKS) { const o = h('option', '', `兵法書：${BOOKS[id].name}（${BOOKS[id].desc}）`); o.value = id; o.selected = m.book === id; bs.append(o); }
    bs.onchange = () => { m.book = bs.value; changed(); };
    box.append(bs);
    slots.append(box);
  });

  $('#ed-deck-count').textContent = `${t.cards.length}／${CARD_RULES.deck}`;
  const deck = $('#ed-deck'); deck.innerHTML = '';
  if (!t.cards.length) deck.append(h('span', 'hint', '下のカードを押して入れる'));
  t.cards.forEach((c, k) => deck.append(btn(CARDS[c].name + ' ×', () => { t.cards.splice(k, 1); changed(); }, 'cardchip')));
  const pool = $('#ed-cards'); pool.innerHTML = '';
  for (const id in CARDS) {
    const n = t.cards.filter(c => c === id).length;
    const row = h('div', 'cardrow');
    const b = btn(`＋${CARDS[id].name}`, () => { t.cards.push(id); changed(); }, 'cardchip');
    b.disabled = n >= CARD_RULES.copies || t.cards.length >= CARD_RULES.deck;
    row.append(b, h('span', 'hint', CARDS[id].desc));
    pool.append(row);
  }
  const pre = $('#ed-presets'); pre.innerHTML = '';
  for (const id in PRESETS) pre.append(btn(PRESETS[id].name, () => { const nm = t.name; App.team = clone(PRESETS[id]); App.team.name = nm; changed(); }));
  $('#ed-msg').textContent = teamProblems(t).join('　');
}
// ---------- 武将・戦法を選ぶ画面（検索つき） ----------
const Picker = { items: [], filters: [], filter: 'all', onPick: null };
// 検索用に文字をそろえる：カタカナ→ひらがな、全角英数→半角、小文字
function norm(s) {
  return String(s).toLowerCase()
    .replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0).toLowerCase());
}
function pickBtn(label, on, prefix) {
  const b = btn('', on, 'pickbtn');
  const s = h('span', '', prefix || '');
  if (label) s.append(label); else s.append(h('span', 'none', '（なし）'));
  b.append(s);
  return b;
}
function openPicker({ title, items, filters, onPick }) {
  Picker.items = items.map(it => ({ ...it, key: norm(it.text) }));
  Picker.filters = filters; Picker.filter = 'all'; Picker.onPick = onPick;
  $('#pk-title').textContent = title;
  $('#pk-q').value = '';
  $('#picker').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  renderPicker();
  const cur = $('#pk-list .cur');
  if (cur) cur.scrollIntoView({ block: 'center' });
}
function closePicker() { $('#picker').classList.add('hidden'); document.body.style.overflow = ''; }
function renderPicker() {
  const fbox = $('#pk-filters'); fbox.innerHTML = '';
  for (const [id, label] of Picker.filters) fbox.append(btn(label, () => { Picker.filter = id; renderPicker(); }, id === Picker.filter ? 'on' : ''));
  const words = norm($('#pk-q').value).split(/[\s　]+/).filter(Boolean);
  const list = $('#pk-list'); list.innerHTML = ''; list.scrollTop = 0;
  let n = 0;
  for (const it of Picker.items) {
    if (it.always) { if (words.length || Picker.filter !== 'all') continue; }
    else {
      if (Picker.filter !== 'all' && !it.groups.includes(Picker.filter)) continue;
      if (!words.every(w => it.key.includes(w))) continue;
      n++;
    }
    const b = h('button', 'pk-item' + (it.cur ? ' cur' : ''));
    it.render(b);
    if (it.why) { b.disabled = true; b.querySelector('.pk-h').append(h('span', 'pk-why', it.why)); }
    else b.onclick = () => { closePicker(); Picker.onPick(it.id); };
    list.append(b);
  }
  if (!n) list.append(h('div', 'pk-empty', '見つかりません'));
  $('#pk-count').textContent = n + '件';
}
$('#pk-q').addEventListener('input', renderPicker);
$('#pk-close').onclick = closePicker;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#picker').classList.contains('hidden')) closePicker(); });

function tag(text, color) { const s = h('span', 'pk-tag', text); s.style.background = color; return s; }
const Q_COLOR = { S: '#c27a00', A: '#7a4fd0' };
const KIND_COLOR = { command: '#2f6fd6', active: '#c8372d', assault: '#b5552b', passive: '#2f9a4a', troop: '#5a5a5f', formation: '#3a6a8a' };
// 戦法 → それを伝承する武将の名前
function inheritOf(tid) { return Object.values(GENERALS).filter(g => g.inherit === tid).map(g => g.name); }
function tacticHead(b, id) {
  const tc = TACTICS[id];
  const hd = h('div', 'pk-h');
  hd.append(h('span', 'pk-name', tc.name));
  if (tc.q) hd.append(tag(tc.q, Q_COLOR[tc.q] || '#6e6e73'));
  hd.append(tag(KIND_NAME[tc.kind], KIND_COLOR[tc.kind]));
  const meta = [];
  if (tc.cost) meta.push('行動力' + tc.cost);
  if (tc.troop) meta.push(tc.troop + '兵の兵種戦法');
  if (tc.only) meta.push(tc.only + '兵のみ');
  const inh = inheritOf(id);
  if (inh.length) meta.push('伝承：' + inh.join('・'));
  if (meta.length) hd.append(h('span', 'pk-meta', meta.join('　')));
  b.append(hd);
}

function pickTactic(team, i, j, changed) {
  const m = team.members[i];
  const g = GENERALS[m.gid];
  const items = [{
    id: null, always: true, cur: !m.tactics[j], text: '',
    render: b => { const hd = h('div', 'pk-h'); hd.append(h('span', 'pk-name', '（戦法を外す）')); b.append(hd); },
  }];
  for (const id of LEARNABLE) {
    const tc = TACTICS[id];
    let why = '';
    if (g.own === id) why = 'この武将の自帯戦法';
    else if (m.tactics[1 - j] === id) why = `戦法${2 - j}で選択中`;
    items.push({
      id, cur: m.tactics[j] === id, why,
      groups: [tc.kind, tc.q],
      text: [tc.name, tc.q + '戦法', KIND_NAME[tc.kind] + '戦法', tc.troop ? tc.troop + '兵' : '', tc.only || '', describe(id), inheritOf(id).join(' ')].join(' '),
      render: b => {
        tacticHead(b, id);
        const d = h('div', 'pk-d', describe(id));
        if (!usableIn(team, id)) d.append(h('b', 'warn', `（${team.type}兵では働かない）`));
        b.append(d);
      },
    });
  }
  const filters = [['all', 'すべて'], ...['command', 'active', 'assault', 'passive', 'troop', 'formation'].map(k => [k, KIND_NAME[k]]), ['S', 'S戦法'], ['A', 'A戦法']];
  openPicker({ title: `${g.name}の戦法${j + 1}`, items, filters, onPick: id => { m.tactics[j] = id; changed(); } });
}

function pickGeneral(team, i, changed) {
  const m = team.members[i];
  const items = [];
  for (const id in GENERALS) {
    const g = GENERALS[id];
    const other = team.members.findIndex((x, k) => k !== i && x.gid === id);
    items.push({
      id, cur: id === m.gid, why: other >= 0 ? `${POS_NAME[other]}にいる` : '',
      groups: [g.faction],
      text: [g.name, g.faction, g.own ? TACTICS[g.own].name + ' ' + describe(g.own) : g.domestic, g.inherit ? '伝承 ' + TACTICS[g.inherit].name : '',
        TROOP_TYPES.filter(x => g.apt[x] === 'S').map(x => x + 's').join(' ')].join(' '),
      render: b => {
        const hd = h('div', 'pk-h');
        hd.append(h('span', 'pk-name', g.name), tag(g.faction, FACTION_COLOR[g.faction] || '#6e6e73'));
        hd.append(h('span', 'pk-meta', TROOP_TYPES.map(x => x + g.apt[x]).join(' ') + `（${team.type}兵は${g.apt[team.type]}）`));
        b.append(hd);
        b.append(h('div', 'pk-meta', STAT_KEYS.map(k => STAT_NAME[k] + g.stats[k]).join(' ')));
        const d = h('div', 'pk-d');
        if (g.own) {
          const tc = TACTICS[g.own];
          d.append(h('b', '', `自帯【${tc.name}】${tc.q || ''}・${KIND_NAME[tc.kind]}${tc.cost ? '・行動力' + tc.cost : ''}`), '：' + describe(g.own));
          if (!usableIn(team, g.own)) d.append(h('b', 'warn', `（${team.type}兵では働かない）`));
        } else d.append(h('b', '', `自帯【${g.domestic}】`), '：内政戦法なので、戦闘では効かない');
        b.append(d);
        if (g.inherit) b.append(h('div', 'pk-meta', `伝承戦法【${TACTICS[g.inherit].name}】`));
      },
    });
  }
  const factions = [...new Set(Object.values(GENERALS).map(g => g.faction))];
  openPicker({ title: `${POS_NAME[i]}${i === 0 ? '（主将）' : ''}の武将`, items, filters: [['all', 'すべて'], ...factions.map(f => [f, f])], onPick: id => { m.gid = id; changed(); } });
}

function usableIn(team, tid) {
  const tc = TACTICS[tid];
  return !(tc.troop && tc.troop !== team.type) && !(tc.only && !tc.only.includes(team.type));
}

// ---------- コンピュータ戦 ----------
function chooseCpu() {
  const list = Object.keys(PRESETS).map(id => [`${PRESETS[id].name}（${PRESETS[id].type}兵）`, () => startCpu(id)]);
  list.push(['やめる', null]);
  modal('相手を選んでください', list);
}
function startCpu(presetId) {
  App.mode = 'cpu'; App.my = 0;
  App.foeTeam = clone(PRESETS[presetId]);
  App.foeTeam.name = 'CPU・' + App.foeTeam.name;
  App.foePreset = presetId;
  App.st = createBattle(clone(App.team), clone(App.foeTeam), (Math.random() * 2 ** 32) >>> 0);
  beginBattle();
}

// ---------- 通信対戦 ----------
function lobby(code, msg) {
  show('scr-lobby');
  $('#lobby-code').textContent = code || '';
  $('#lobby-msg').textContent = msg;
}
function inviteLink(code) { return location.origin + location.pathname + '?room=' + code; }
function startHost() {
  App.mode = 'host'; App.my = 0;
  lobby('', '部屋を作っています…');
  $('#lobby-copy').classList.add('hidden');
  Net.host(onNet).catch(e => lobby('', e.message));
}
function startJoin(code) {
  App.mode = 'guest'; App.my = 1;
  lobby(code, 'つないでいます…');
  $('#lobby-copy').classList.add('hidden');
  Net.join(code, onNet).catch(e => lobby('', e.message));
}
function hostNewBattle() {
  App.st = createBattle(clone(App.team), clone(App.foeTeam), (Math.random() * 2 ** 32) >>> 0);
  App.pending = [null, null];
  Net.send({ t: 'start', st: App.st });
  beginBattle();
}

function onNet(d) {
  switch (d.t) {
    case 'hosting':
      lobby(d.code, '友だちにこの番号を伝えるか、招待リンクを送ってください。相手が入ると始まります。');
      $('#lobby-copy').classList.remove('hidden');
      $('#lobby-copy').onclick = () => {
        navigator.clipboard.writeText(inviteLink(d.code)).then(() => ($('#lobby-msg').textContent = 'コピーしました：' + inviteLink(d.code)), () => ($('#lobby-msg').textContent = inviteLink(d.code)));
      };
      break;
    case 'open':
      if (App.mode === 'guest') { Net.send({ t: 'hello', team: App.team }); $('#lobby-msg').textContent = 'つながりました。始まるのを待っています…'; }
      else $('#lobby-msg').textContent = '相手がつながりました。';
      break;
    case 'hello': {
      if (App.mode !== 'host') return;
      const t = cleanTeam(d.team);
      if (!t || teamProblems(t).length) { Net.send({ t: 'reject' }); $('#lobby-msg').textContent = '相手の部隊のデータが正しくありませんでした'; return; }
      App.foeTeam = t;
      if (App.foeTeam.name === App.team.name) App.foeTeam.name += '（相手）';
      hostNewBattle();
      break;
    }
    case 'start':
      if (App.mode !== 'guest') return;
      App.st = d.st;
      beginBattle();
      break;
    case 'orders':
      if (App.mode !== 'host' || !App.st || d.round !== App.st.round || App.st.result) return;
      App.pending[1] = d.orders;
      App.foeChosen = true;
      if (!App.waiting && !App.playing) renderOrders();
      tryResolve();
      break;
    case 'chosen':
      App.foeChosen = true;
      if (!App.waiting && !App.playing) renderOrders();
      break;
    case 'round': {
      if (App.mode !== 'guest') return;
      const st = d.st;
      st.log = App.st.log.concat(d.log);
      App.st = st;
      App.waiting = false;
      play();
      break;
    }
    case 'full': toTitle('その部屋はもう対戦中です'); break;
    case 'reject': toTitle('部隊のデータが受け付けられませんでした'); break;
    case 'bye':
    case 'closed':
      if (App.mode !== 'host' && App.mode !== 'guest') return;
      if (App.st && App.st.result) { App.mode = 'ended'; renderOrders(); return; }
      modal('相手との通信が切れました', [['はじめに戻る', () => toTitle()]]);
      break;
    case 'error':
      if (App.st && !App.st.result) modal(d.msg, [['はじめに戻る', () => toTitle()]]);
      else lobby('', d.msg);
      break;
  }
}

function tryResolve() {
  if (!App.pending[0] || !App.pending[1]) return;
  const from = App.st.log.length;
  resolveTurn(App.st, App.pending[0], App.pending[1]);
  App.pending = [null, null];
  Net.send({ t: 'round', st: Object.assign({}, App.st, { log: [] }), log: App.st.log.slice(from) });
  App.waiting = false;
  play();
}

// ---------- 対戦 ----------
function beginBattle() {
  clearTimeout(App.timer);
  App.shown = 0; App.waiting = false; App.foeChosen = false; App.pickMode = false;
  App.orders = emptyOrders();
  $('#log').innerHTML = '';
  show('scr-battle');
  play();
}

function play() {
  App.playing = true; App.fast = false; App.pickMode = false;
  renderOrders();
  step();
}
function step() {
  const st = App.st;
  if (App.shown >= st.log.length) {
    App.playing = false;
    App.orders = emptyOrders(); App.foeChosen = false;
    $('#bt-title').textContent = st.result ? '決着' : `第${st.round}ターン`;
    renderBoard(null, []);
    renderOrders();
    return;
  }
  const e = st.log[App.shown++];
  if (e.cls === 'round') $('#bt-title').textContent = e.text.replace(/―/g, '').trim();
  renderBoard(e.snap, e.ev);
  const tk = $('#ticker'); tk.textContent = e.text.trim(); tk.dataset.cls = e.cls;
  appendLog(e);
  const delay = App.fast ? 0 : e.cls === 'round' ? 600 : e.text.startsWith('　') ? 280 : 480;
  App.timer = setTimeout(step, delay);
}
function appendLog(e) {
  const d = h('div', e.cls, e.text);
  $('#log').append(d);
}
$('#bt-log-toggle').onclick = () => {
  const p = $('#logpanel');
  p.classList.toggle('hidden');
  p.scrollTop = p.scrollHeight;
};
$('#ticker').onclick = () => { if (App.playing) App.fast = true; };

function statusTags(u, st) {
  const tags = [];
  const r = st.round;
  if (u.prep) tags.push(['準備:' + TACTICS[u.prep].name, 0]);
  for (const k in u.ctrl) if (u.ctrl[k] > 0) tags.push([CTRL_NAME[k], 1]);
  const dots = {}; for (const d of u.dots) if (d.until >= r) dots[d.kind] = 1;
  for (const k in dots) tags.push([DOT_NAME[k], 1]);
  const seen = {};
  for (const e of u.states) {
    if (e.until < r || e.st === 'apgain' || e.st === 'burnMul') continue;
    if (e.st === 'shield' && e.v <= 0) continue;
    const nm = e.st === 'shield' ? '無効化' : STATE_NAME[e.st];
    if (seen[nm]) continue;
    seen[nm] = 1;
    tags.push([nm, ['jam', 'lock', 'noAtk', 'weakp'].includes(e.st)]);
  }
  const sum = {};
  for (const b of u.buffs) if (b.until >= r) for (const k in b.stat) sum[k] = (sum[k] || 0) + (b.pct ? u.base[k] * b.stat[k] : b.stat[k]);
  for (const k in sum) { const v = Math.round(sum[k]); if (v) tags.push([`${STAT_NAME[k]}${v > 0 ? '+' : ''}${v}`, v < 0]); }
  let dealt = 0, taken = 0;
  for (const m of u.mods) if (m.until >= r) { dealt += m.dealt; taken += m.taken; }
  if (Math.round(dealt * 100)) tags.push([`与${dealt > 0 ? '+' : ''}${Math.round(dealt * 100)}%`, dealt < 0]);
  if (Math.round(taken * 100)) tags.push([`被${taken > 0 ? '+' : ''}${Math.round(taken * 100)}%`, taken > 0]);
  const g = apGainOf(st, u);
  if (g !== u.apGain) tags.push([`行動力+${g}/ターン`, g < u.apGain]);
  return tags;
}

function renderBoard(snap, evs) {
  const st = App.st;
  const all = allUnits(st);
  for (const [elId, side] of [['#side0', App.my], ['#side1', 1 - App.my]]) {
    const box = $(elId); box.innerHTML = '';
    for (const u of st.sides[side].units) {
      const idx = all.indexOf(u);
      const [troops, wounded, ap, down] = snap ? snap[idx] : [u.troops, u.wounded, u.ap, u.down ? 1 : 0];
      const c = h('div', 'unit' + (down ? ' down' : ''));
      c.append(h('div', 'upos', `${POS_NAME[u.pos]}${u.pos === 0 ? '・主将' : ''}`));
      c.append(h('div', 'uname', u.name));
      const g = h('div', 'gauge');
      const tr = h('div', 'tr'); tr.style.width = (troops / u.cap * 100) + '%';
      const wd = h('div', 'wd'); wd.style.width = (wounded / u.cap * 100) + '%';
      g.append(tr, wd); c.append(g);
      const nums = h('div', 'nums');
      nums.append(h('span', '', down ? '重症' : fmt(troops)), h('span', 'w', wounded ? '傷' + fmt(wounded) : ''));
      c.append(nums);
      const ag = h('div', 'gauge apg'); const av = h('div', 'apv'); av.style.width = (ap / u.apMax * 100) + '%'; ag.append(av); c.append(ag);
      c.append(h('div', 'nums', `行動力 ${ap}`));
      const sts = h('div', 'sts');
      if (!snap && !down) for (const [t, bad] of statusTags(u, st)) sts.append(h('span', bad ? 'bad' : '', t));
      c.append(sts);
      const mine = (evs || []).filter(e => e.u === u.id);
      if (mine.length) { const last = mine[mine.length - 1]; c.append(h('div', 'pop ' + last.cls, last.text)); c.classList.add('flash'); }
      if (App.pickMode && side !== App.my && canChoose(st, u)) {
        c.classList.add('pickable');
        c.onclick = () => { App.orders.card.target = u.id; App.pickMode = false; renderBoard(null, []); renderOrders(); };
      }
      box.append(c);
    }
  }
}

function renderOrders() {
  const box = $('#orders'); box.innerHTML = '';
  const st = App.st;
  if (!st) return;
  if (App.playing) {
    box.append(btn('早送り', () => (App.fast = true)));
    return;
  }
  if (st.result) return renderResult(box);
  if (App.waiting) {
    box.append(h('div', 'ord-unit', '相手の命令を待っています…'));
    return;
  }
  if ((App.mode === 'host' || App.mode === 'guest') && App.foeChosen) box.append(h('div', 'desc', '相手は命令を決めました'));
  const o = App.orders;
  const side = st.sides[App.my];
  side.units.forEach((u, i) => {
    if (u.down) return;
    const a = o.acts[i];
    const card = h('div', 'ord-unit');
    const head = h('div', 'h');
    head.append(h('b', '', `${POS_NAME[u.pos]}・${u.name}`), h('span', '', `行動力 ${u.ap}／${u.apMax}`));
    card.append(head);
    const notes = [];
    if (u.ctrl.stun > 0) notes.push('恐慌中：このターンは動けない');
    if (u.ctrl.silence > 0) notes.push('砕心中：能動戦法が使えない');
    if (u.ctrl.disarm > 0) notes.push('封印中：通常攻撃と突撃戦法が出ない');
    if (u.ctrl.confuse > 0) notes.push('混乱中：敵味方を問わず攻撃する');
    if (u.ctrl.weak > 0) notes.push('虚弱中：被害を与えられない');
    if (u.prep) notes.push(`【${TACTICS[u.prep].name}】を準備中：このターンの初めに発動する（ほかの能動戦法は選べない）`);
    if (notes.length) card.append(h('div', 'desc', notes.join('　')));
    const row = h('div', 'btns');
    const actives = u.tactics.filter(t => TACTICS[t].kind === 'active' && usable(st, u, t));
    const assaults = u.tactics.filter(t => TACTICS[t].kind === 'assault' && usable(st, u, t));
    const usedA = a.active ? TACTICS[a.active].cost : 0;
    for (const t of actives) {
      const tc = TACTICS[t];
      const b = btn(`${tc.prep ? '準備：' : ''}${tc.name} ${tc.cost}`, () => {
        a.active = a.active === t ? null : t;
        if (a.assault && TACTICS[a.assault].cost > u.ap - (a.active ? TACTICS[a.active].cost : 0)) a.assault = null;
        renderOrders();
      }, a.active === t ? 'on' : '');
      b.disabled = tc.cost > u.ap || !!u.prep;
      row.append(b);
    }
    for (const t of assaults) {
      const tc = TACTICS[t];
      const b = btn(`突撃：${tc.name} ${tc.cost}`, () => { a.assault = a.assault === t ? null : t; renderOrders(); }, 'assault' + (a.assault === t ? ' on' : ''));
      b.disabled = tc.cost > u.ap - usedA;
      row.append(b);
    }
    if (!actives.length && !assaults.length) row.append(h('span', 'desc', '選べる戦法なし（自動で戦う）'));
    card.append(row);
    const desc = [a.active, a.assault].filter(Boolean).map(t => `【${TACTICS[t].name}】${describe(t)}`);
    const auto = u.tactics.filter(t => !['active', 'assault'].includes(TACTICS[t].kind) && usable(st, u, t)).map(t => TACTICS[t].name);
    if (desc.length) card.append(h('div', 'desc', desc.join('　')));
    card.append(h('div', 'desc', `兵法書：${BOOKS[u.book].name}${auto.length ? '　自動：' + auto.join('・') : ''}`));
    box.append(card);
  });

  // 計略カード
  const cc = h('div', 'ord-unit');
  const ready = cardReady(st, App.my);
  const ch = h('div', 'h');
  ch.append(h('b', '', '計略カード'), h('span', '', ready ? '使える' : `あと${side.cardNext - st.round}ターン`));
  cc.append(ch);
  const hand = h('div', 'hand');
  side.hand.forEach((cid, k) => {
    const sel = o.card && o.card.idx === k;
    const b = btn(CARDS[cid].name, () => {
      if (sel) { o.card = null; App.pickMode = false; }
      else { o.card = { idx: k, target: null }; App.pickMode = !!CARDS[cid].pick; }
      renderBoard(null, []); renderOrders();
    }, sel ? 'on' : '');
    b.disabled = !ready;
    hand.append(b);
  });
  if (!side.hand.length) hand.append(h('span', 'desc', '手札なし'));
  cc.append(hand);
  if (o.card) {
    const c = CARDS[side.hand[o.card.idx]];
    cc.append(h('div', 'desc', c.desc));
    if (c.pick) {
      const tgt = o.card.target ? unitById(st, o.card.target) : null;
      cc.append(h('div', 'desc', `対象：${tgt ? tgt.name : '兵法書にまかせる'}（光っている敵を押して選ぶ）`));
    }
  }
  box.append(cc);

  const row = h('div', 'btns');
  row.style.display = 'grid'; row.style.gridTemplateColumns = '1fr 2fr'; row.style.gap = '8px';
  row.append(btn('おまかせ', () => { App.orders = aiOrders(st, App.my); App.pickMode = false; renderBoard(null, []); renderOrders(); }));
  row.append(btn('このターンを始める', submitOrders, 'go'));
  box.append(row);
}

function submitOrders() {
  const st = App.st;
  const o = App.orders;
  App.pickMode = false;
  if (App.mode === 'cpu') {
    resolveTurn(st, o, aiOrders(st, 1));
    play();
  } else if (App.mode === 'host') {
    App.pending[0] = o;
    App.waiting = true;
    Net.send({ t: 'chosen' });
    renderBoard(null, []); renderOrders();
    tryResolve();
  } else if (App.mode === 'guest') {
    Net.send({ t: 'orders', round: st.round, orders: o });
    App.waiting = true;
    renderBoard(null, []); renderOrders();
  }
}

function renderResult(box) {
  const st = App.st;
  const r = st.result;
  const text = r === 'both' ? '両軍とも敗北' : (r === 'win' + App.my ? '勝利！' : '敗北…');
  const card = h('div', 'ord-unit');
  const head = h('div', 'h');
  head.append(h('b', '', `${text}（${st.round}ターン目）`));
  card.append(head);
  for (const side of [App.my, 1 - App.my]) {
    const s = st.sides[side];
    card.append(h('div', 'desc', s.name + '：' + s.units.map(u => `${u.name} 与${fmt(u.dealt)}${u.healed ? '・回復' + fmt(u.healed) : ''}`).join('　')));
  }
  box.append(card);
  const row = h('div', 'btns'); row.style.display = 'flex'; row.style.flexDirection = 'column'; row.style.gap = '8px';
  if (App.mode === 'cpu') {
    row.append(btn('同じ相手ともう一度', () => startCpu(App.foePreset), 'go'));
    row.append(btn('相手を変える', chooseCpu));
  } else if (App.mode === 'host') {
    row.append(btn('もう一戦', hostNewBattle, 'go'));
  } else if (App.mode === 'guest') {
    row.append(h('div', 'desc', '部屋を作った人が「もう一戦」を押すと、次の戦いが始まります'));
  } else if (App.mode === 'ended') {
    row.append(h('div', 'desc', '相手は部屋を出ました'));
  }
  row.append(btn('記録を見る', () => $('#bt-log-toggle').click()));
  row.append(btn('はじめに戻る', () => toTitle()));
  box.append(row);
}

// ---------- はじめに ----------
loadTeams();
renderTitle();
const room = new URLSearchParams(location.search).get('room');
if (room) { $('#join-code').value = room.toUpperCase().slice(0, 5); $('#title-note').textContent = '招待された部屋の番号が入っています。「部屋に入る」を押してください。'; }
