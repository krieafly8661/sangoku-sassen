// 戦闘の仕組み。画面とは切り離してあり、状態はただのデータ（JSONで送れる）。
// 通信対戦では部屋を作った側がこれを動かし、結果の状態を相手に送る。
'use strict';

// ---------- 乱数（状態の中に種を持つので、送った先でも同じ続きになる） ----------
function rnd(st) {
  let t = (st.rng = (st.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function rpick(st, arr) { return arr[Math.floor(rnd(st) * arr.length)]; }
function rshuffle(st, arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd(st) * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

const AUTO_KINDS = ['command', 'passive', 'troop', 'formation'];
const GOOD_STATES = ['insight', 'first', 'sure', 'break', 'double', 'taunt', 'splash', 'crit', 'critDmg', 'dodge', 'leech', 'counter', 'guard', 'noConfuse', 'shield'];
let DEPTH = 0; // 効果から効果が連なるのを2段までにする

// ---------- 開戦 ----------
// team = { name, type, members: [{ gid, tactics: [t1, t2], book }], cards: [カードid ×6] }  members[0] が大営（主将）
function createBattle(teamA, teamB, seed) {
  const st = { round: 1, phase: 'prep', result: null, rng: seed >>> 0, log: [], ev: [] };
  st.sides = [teamA, teamB].map((team, side) => ({
    name: team.name || (side ? '相手' : '自軍'),
    type: team.type,
    units: team.members.map((m, pos) => makeUnit(m, side, pos, team.type)),
    deck: rshuffle(st, team.cards.slice()),
    hand: [], discard: [],
    cardNext: 1,
  }));
  say(st, '開戦', 'sys');
  say(st, '―― 準備 ――', 'round');
  // 準備：指揮・受動・兵種・陣形の戦法（速い順）。ここでかかった効果は戦闘中に消されない
  for (const u of byspeed(st)) {
    for (const tid of u.tactics) {
      const t = TACTICS[tid];
      if (!AUTO_KINDS.includes(t.kind) || !usable(st, u, tid)) continue;
      say(st, `${label(st, u)}の【${t.name}】`, u.side ? 'etac' : 'ptac');
      resolve(st, u, t.kind, t.fx, { tname: t.name });
    }
  }
  for (const s of st.sides) drawCards(st, s, CARD_RULES.hand);
  st.phase = 'orders';
  say(st, '―― 第1ターン ――', 'round');
  return st;
}

function makeUnit(m, side, pos, type) {
  const g = GENERALS[m.gid];
  const mul = APT_MUL[g.apt[type]];
  const base = {};
  for (const k of STAT_KEYS) base[k] = Math.round(['atk', 'int', 'def'].includes(k) ? g.stats[k] * mul : g.stats[k]);
  return {
    id: `${side}${pos}`, side, pos, gid: m.gid, name: g.name, book: m.book || 'low',
    base, tactics: [g.own, ...(m.tactics || [])].filter(Boolean),
    cap: TROOPS, troops: TROOPS, wounded: 0, killed: 0, down: false,
    ap: AP.start, apMax: AP.max, apGain: AP.gain,
    buffs: [], mods: [], dots: [], states: [], grants: [],
    ctrl: { stun: 0, disarm: 0, silence: 0, confuse: 0, weak: 0, noheal: 0 },
    prep: null, dealt: 0, healed: 0,
  };
}

// 兵種戦法は部隊の兵種が合うときだけ、only のある戦法はその兵種のときだけ働く
function usable(st, u, tid) {
  const t = TACTICS[tid];
  const type = st.sides[u.side].type;
  if (!t) return false;
  if (t.troop && t.troop !== type) return false;
  if (t.only && !t.only.includes(type)) return false;
  return true;
}

function drawCards(st, s, n) {
  for (let i = 0; i < n; i++) {
    if (s.hand.length >= CARD_RULES.handMax) return;
    if (!s.deck.length) { if (!s.discard.length) return; s.deck = rshuffle(st, s.discard); s.discard = []; }
    s.hand.push(s.deck.pop());
  }
}

// ---------- 命令 ----------
// orders = { acts: [{ active, assault } ×3], card: { idx, target } | null }
function emptyOrders() { return { acts: [0, 1, 2].map(() => ({ active: null, assault: null })), card: null }; }
function cardReady(st, side) { return st.round >= st.sides[side].cardNext; }
function canPickActive(st, u, tid) { return !u.down && !u.prep && u.tactics.includes(tid) && TACTICS[tid].kind === 'active' && usable(st, u, tid); }
function canPickAssault(st, u, tid) { return !u.down && u.tactics.includes(tid) && TACTICS[tid].kind === 'assault' && usable(st, u, tid); }

// 不正な命令を取り除く（通信で届いた命令も必ずここを通す）
function cleanOrders(st, side, o) {
  const out = emptyOrders();
  if (!o || !Array.isArray(o.acts)) return out;
  st.sides[side].units.forEach((u, i) => {
    const a = o.acts[i] || {};
    if (a.active && canPickActive(st, u, a.active)) out.acts[i].active = a.active;
    if (a.assault && canPickAssault(st, u, a.assault)) out.acts[i].assault = a.assault;
  });
  const s = st.sides[side];
  if (o.card && cardReady(st, side) && Number.isInteger(o.card.idx) && o.card.idx >= 0 && o.card.idx < s.hand.length) {
    out.card = { idx: o.card.idx, target: typeof o.card.target === 'string' ? o.card.target : null };
  }
  return out;
}

// 主将は、中軍か前鋒の少なくとも一方が重症になるまで選べない（決定済み）
function canChoose(st, u) {
  if (!u || u.down) return false;
  if (u.pos !== 0) return true;
  return st.sides[u.side].units.some(x => x.pos !== 0 && x.down);
}

// ---------- 1ターンを解決 ----------
function resolveTurn(st, ordersA, ordersB) {
  if (st.result) return;
  const orders = [cleanOrders(st, 0, ordersA), cleanOrders(st, 1, ordersB)];
  st.phase = 'resolving';
  // ターンの初めに起きる効果
  for (const u of byspeed(st)) { if (st.result) break; fire(st, u, 'round', null); }
  // 計略カード：主将の速い側から
  const sideOrder = [0, 1].sort((a, b) => stat(st, st.sides[b].units[0]).spd - stat(st, st.sides[a].units[0]).spd || (rnd(st) < 0.5 ? -1 : 1));
  for (const side of sideOrder) {
    const c = orders[side].card;
    if (!c || st.result) continue;
    const s = st.sides[side];
    const cid = s.hand[c.idx];
    const card = CARDS[cid];
    const actor = s.units[0];
    s.hand.splice(c.idx, 1);
    s.discard.push(cid);
    s.cardNext = st.round + CARD_RULES.every;
    if (actor.down) continue;
    say(st, `${s.name}の計略カード【${card.name}】`, 'card');
    const chosen = c.target ? unitById(st, c.target) : null;
    resolve(st, actor, 'card', card.fx, { chosen: chosen && chosen.side !== side ? chosen : null, tname: card.name });
  }
  // 速度順に1人ずつ（先攻の武将が先）
  for (const u of byspeed(st)) {
    if (st.result) break;
    if (u.down) continue;
    act(st, u, orders[u.side].acts[u.pos]);
  }
  if (!st.result) endTurn(st);
  st.phase = st.result ? 'over' : 'orders';
}

function useTactic(st, u, tid, kind, ctx) {
  resolve(st, u, kind, TACTICS[tid].fx, { ...ctx, tname: TACTICS[tid].name });
}

function act(st, u, ord) {
  // 燃焼・中毒などは行動の初めに
  for (const d of u.dots) {
    if (d.until < st.round || u.down || st.result) continue;
    const src = unitById(st, d.src);
    const amt = dotDamage(st, src, u, d);
    say(st, `${label(st, u)}は${DOT_NAME[d.kind]}で -${amt.toLocaleString()}`, 'dot');
    loseTroops(st, u, amt, src);
    checkEnd(st);
  }
  if (u.down || st.result) return;
  fire(st, u, 'turn', null);
  if (u.down || st.result) return;
  if (u.ctrl.stun > 0) { say(st, `${label(st, u)}は恐慌で動けない`, 'ctrl'); tickCtrl(u); return; }

  if (u.prep) {
    // 前のターンに準備を始めた戦法
    const tid = u.prep;
    const t = TACTICS[tid];
    u.prep = null;
    if (u.ctrl.silence > 0) say(st, `${label(st, u)}は砕心で【${t.name}】が中断された`, 'ctrl');
    else {
      say(st, `${label(st, u)}の【${t.name}】`, u.side ? 'etac' : 'ptac');
      useTactic(st, u, tid, 'active', {});
      fire(st, u, 'active', null);
      if (u.down || st.result) return;
    }
  } else if (ord.active) {
    // 能動戦法
    const t = TACTICS[ord.active];
    if (u.ctrl.silence > 0) say(st, `${label(st, u)}は砕心で【${t.name}】を使えない`, 'ctrl');
    else if (u.ap < t.cost) say(st, `${label(st, u)}は行動力が足りず【${t.name}】を使えない`, 'ctrl');
    else {
      u.ap -= t.cost;
      const jam = live(st, u, 'jam').find(j => rnd(st) < j.v);
      if (jam) {
        say(st, `${label(st, u)}の【${t.name}】は妨害されて失敗した（行動力-${t.cost}）`, 'ctrl');
        const src = unitById(st, jam.src);
        if (src && !src.down) { damage(st, src, u, 'int', jam.rate || 1, r => [`　${label(st, u)} ${hitText(r)}（謀略）`, 'idmg']); checkEnd(st); }
      } else if (t.prep) {
        u.prep = ord.active;
        say(st, `${label(st, u)}は【${t.name}】の準備を始めた（行動力-${t.cost}）`, u.side ? 'etac' : 'ptac');
      } else {
        say(st, `${label(st, u)}の【${t.name}】（行動力-${t.cost}）`, u.side ? 'etac' : 'ptac');
        useTactic(st, u, ord.active, 'active', {});
        fire(st, u, 'active', null);
      }
      if (u.down || st.result) return;
    }
  }

  // 通常攻撃（と突撃戦法）
  if (u.ctrl.disarm > 0) say(st, `${label(st, u)}は封印で通常攻撃できない`, 'ctrl');
  else if (has(st, u, 'noAtk')) say(st, `${label(st, u)}は通常攻撃をしない`, 'ctrl');
  else {
    const times = has(st, u, 'double') ? 2 : 1;
    let assaulted = false;
    for (let k = 0; k < times; k++) {
      if (u.down || st.result) return;
      let tgt = normalTarget(st, u);
      if (!tgt) break;
      let guardRate = 0;
      if (tgt.pos === 0 && tgt.side !== u.side) {
        const g = st.sides[tgt.side].units.find(x => x !== tgt && !x.down && has(st, x, 'guard'));
        if (g) { guardRate = sum(st, g, 'guard'); say(st, `${label(st, g)}が主将をかばった`, 'ctrl'); tgt = g; }
      }
      const r = damage(st, u, tgt, 'phys', 1, x => [`${label(st, u)}の通常攻撃${k ? '（連撃）' : ''} → ${label(st, tgt)} ${hitText(x)}`, 'atk']);
      checkEnd(st); if (st.result) return;
      // 範囲攻撃
      const sp = sum(st, u, 'splash');
      if (sp > 0 && r.d > 0) {
        for (const o of st.sides[tgt.side].units.filter(x => x !== tgt && !x.down)) {
          damage(st, u, o, 'phys', sp, x => [`　範囲攻撃 → ${label(st, o)} ${hitText(x)}`, 'dmg']);
        }
        checkEnd(st); if (st.result) return;
      }
      // 反撃（主将の盾・反撃状態）
      const counters = [];
      if (guardRate) counters.push(guardRate);
      for (const c of live(st, tgt, 'counter')) if (rnd(st) < (c.p || 1)) counters.push(c.v);
      for (const rate of counters) {
        if (tgt.down || u.down) break;
        damage(st, tgt, u, 'phys', rate, x => [`　${label(st, tgt)}の反撃 → ${label(st, u)} ${hitText(x)}`, 'dmg']);
        checkEnd(st); if (st.result) return;
      }
      if (!tgt.down) fire(st, tgt, 'hit', u);
      if (st.result || u.down) return;
      fire(st, u, 'after', tgt);
      if (st.result || u.down) return;
      if (ord.assault) {
        const t = TACTICS[ord.assault];
        const ctx = { tgt: tgt.down ? null : tgt };
        if (k === 0) {
          if (u.ap >= t.cost) {
            u.ap -= t.cost; assaulted = true;
            say(st, `${label(st, u)}の【${t.name}】（行動力-${t.cost}）`, u.side ? 'etac' : 'ptac');
            useTactic(st, u, ord.assault, 'assault', ctx);
          } else say(st, `${label(st, u)}は行動力が足りず【${t.name}】を使えない`, 'ctrl');
        } else if (assaulted && rnd(st) < (t.again || 0)) {
          say(st, `${label(st, u)}の【${t.name}】が連撃で再発動（行動力なし）`, u.side ? 'etac' : 'ptac');
          useTactic(st, u, ord.assault, 'assault', ctx);
        }
        if (st.result) return;
      }
    }
  }
  tickCtrl(u);
}

function tickCtrl(u) { for (const k in u.ctrl) if (u.ctrl[k] > 0) u.ctrl[k]--; }

function endTurn(st) {
  // 治療されない負傷兵は、ターンごとに10%が死亡する（決定済み）
  for (const u of allUnits(st)) {
    if (u.down || !u.wounded) continue;
    const lost = Math.floor(u.wounded * 0.1);
    u.wounded -= lost; u.killed += lost;
  }
  const r = st.round;
  for (const u of allUnits(st)) {
    for (const k of ['buffs', 'mods', 'dots', 'states']) u[k] = u[k].filter(b => b.until > r);
    u.grants = u.grants.filter(g => g.to == null || g.to > r);
  }
  st.round++;
  for (const u of allUnits(st)) if (!u.down) u.ap = Math.max(0, Math.min(u.apMax, u.ap + apGainOf(st, u)));
  for (const s of st.sides) drawCards(st, s, CARD_RULES.draw);
  say(st, `―― 第${st.round}ターン ――`, 'round');
}
function apGainOf(st, u) { return Math.max(0, u.apGain + sum(st, u, 'apgain')); }

// ---------- 効果 ----------
// ctx = { chosen: カードで選んだ敵, tgt: 相手（攻撃した／してきた相手）, holder: 効果を持っている武将, tname: 戦法の名前 }
function resolve(st, actor, kind, fx, ctx) {
  let same = [];
  for (const f of fx) {
    if (st.result) return;
    if (actor.down && !KEEP_ON_DOWN.includes(kind)) return;
    if (f.main === true && actor.pos !== 0) continue;
    if (f.main === false && actor.pos === 0) continue;
    const reps = f.t === 'dmg' ? (f.n || 1) : 1;
    for (let k = 0; k < reps; k++) {
      let tg;
      if (f.tg === 'same' || (k > 0 && !/^eR/.test(f.tg))) tg = same.filter(x => !x.down);
      else tg = targets(st, actor, f.tg, ctx);
      if (f.tg !== 'same') same = tg;
      for (const x of tg) {
        if (f.if && !cond(st, x, f.if)) continue;
        if (f.chance && f.t !== 'grant' && rnd(st) >= f.chance) continue;
        apply(st, actor, kind, f, x, ctx);
        if (st.result) return;
      }
      checkEnd(st); // 1つの効果で同時に倒れた分は、ここでまとめて判定する
    }
  }
}

function apply(st, actor, kind, f, x, ctx) {
  const r = st.round;
  const tag = { src: actor.id, srcKind: kind, perm: st.phase === 'prep' };
  switch (f.t) {
    case 'dmg': {
      if (x.down) return;
      let src = actor;
      if (f.from === 'eTopInt') {
        const pool = st.sides[1 - actor.side].units.filter(u => !u.down);
        src = pool.reduce((a, b) => (stat(st, b).int > stat(st, a).int ? b : a), pool[0]);
        if (!src || src === x) return;
      }
      damage(st, src, x, f.type, f.rate, res => [`　${src !== actor ? src.name + 'から' : ''}${label(st, x)} ${hitText(res)}（${f.type === 'phys' ? '兵刃' : '謀略'}）`, f.type === 'phys' ? 'dmg' : 'idmg']);
      break;
    }
    case 'heal': {
      if (x.down) return;
      if (x.ctrl.noheal > 0) { say(st, `　${label(st, x)}は回復無効`, 'ctrl'); return; }
      const by = stat(st, actor)[f.by || 'int'];
      let amt = Math.round(f.rate * (troopBase(actor.troops) + by * 0.6) * (0.95 + rnd(st) * 0.1));
      amt = Math.min(amt, x.wounded);
      x.troops += amt; x.wounded -= amt; actor.healed += amt;
      ev(st, x, '+' + amt.toLocaleString(), 'heal');
      say(st, `　${label(st, x)} 回復 +${amt.toLocaleString()}`, 'heal');
      break;
    }
    case 'dot':
      if (x.down) return;
      x.dots.push({ kind: f.kind, rate: f.rate, until: r + f.dur, ...tag });
      ev(st, x, DOT_NAME[f.kind], 'st');
      say(st, `　${label(st, x)}は${DOT_NAME[f.kind]}状態`, 'ctrl');
      break;
    case 'ctrl': {
      if (x.down) return;
      const s = Array.isArray(f.st) ? rpick(st, f.st) : f.st;
      if (s !== 'noheal' && has(st, x, 'insight')) { say(st, `　${label(st, x)}は洞察で${CTRL_NAME[s]}を防いだ`, 'ctrl'); return; }
      if (s === 'confuse' && has(st, x, 'noConfuse')) { say(st, `　${label(st, x)}は混乱を防いだ`, 'ctrl'); return; }
      x.ctrl[s] = Math.max(x.ctrl[s], f.turns || 1);
      ev(st, x, CTRL_NAME[s], 'st');
      say(st, `　${label(st, x)}は${CTRL_NAME[s]}状態`, 'ctrl');
      break;
    }
    case 'buff':
      if (f.key && x.buffs.filter(b => b.key === f.key).length >= f.max) return;
      x.buffs.push({ stat: f.stat, pct: !!f.pct, key: f.key, until: r + f.dur - 1, ...tag });
      ev(st, x, Object.entries(f.stat).map(([k, v]) => `${STAT_NAME[k]}${v > 0 ? '+' : ''}${f.pct ? Math.round(v * 100) + '%' : Math.round(v)}`).join(' '), Object.values(f.stat)[0] > 0 ? 'buff' : 'st');
      break;
    case 'mod':
      if (f.key && x.mods.filter(b => b.key === f.key).length >= f.max) return;
      x.mods.push({ dealt: f.dealt || 0, taken: f.taken || 0, type: f.type || null, key: f.key, until: r + f.dur - 1, ...tag });
      ev(st, x, f.taken ? `被${f.taken > 0 ? '+' : ''}${Math.round(f.taken * 100)}%` : `与${f.dealt > 0 ? '+' : ''}${Math.round(f.dealt * 100)}%`, (f.taken > 0 || f.dealt < 0) ? 'st' : 'buff');
      break;
    case 'state': {
      if (x.down) return;
      const s = Array.isArray(f.st) ? rpick(st, f.st) : f.st;
      x.states.push({ st: s, v: f.v == null ? 1 : f.v, p: f.p, rate: f.rate, until: r + f.dur - 1, ...tag });
      ev(st, x, STATE_NAME[s], GOOD_STATES.includes(s) || (s === 'apgain' && f.v > 0) ? 'buff' : 'st');
      break;
    }
    case 'shield':
      x.states.push({ st: 'shield', v: f.n, until: r + f.dur - 1, ...tag });
      ev(st, x, `無効${f.n}回`, 'buff');
      break;
    case 'grant':
      x.grants.push({
        on: f.on, fx: f.fx, name: ctx.tname || '', chance: f.chance || 0, grow: f.grow || 0, bonus: 0, every: f.every || 0, cnt: 0, once: !!f.once, last: 0,
        from: f.from || 0, to: f.to != null ? f.to : (f.dur ? r + f.dur - 1 : null), asSrc: !!f.asSrc, ...tag,
      });
      break;
    case 'ap':
      if (x.down) return;
      x.ap = Math.max(0, Math.min(x.apMax, x.ap + f.n));
      ev(st, x, `行動力${f.n > 0 ? '+' : ''}${f.n}`, f.n > 0 ? 'buff' : 'st');
      break;
    case 'dispel': {
      const keepNeg = e => e.perm || !isGood(e);
      x.buffs = x.buffs.filter(keepNeg); x.mods = x.mods.filter(keepNeg); x.states = x.states.filter(keepNeg);
      ev(st, x, '強化解除', 'st');
      say(st, `　${label(st, x)}の強化が消えた`, 'ctrl');
      break;
    }
    case 'cleanse': {
      for (const k in x.ctrl) x.ctrl[k] = 0;
      const keep = e => e.perm || isGood(e);
      x.dots = x.dots.filter(e => e.perm);
      x.buffs = x.buffs.filter(keep); x.mods = x.mods.filter(keep); x.states = x.states.filter(keep);
      ev(st, x, '浄化', 'buff');
      break;
    }
    case 'bleed': {
      if (x.down) return;
      const amt = Math.round(x.cap * f.pct * r);
      say(st, `　${label(st, x)}の兵力が減った -${amt.toLocaleString()}`, 'dot');
      loseTroops(st, x, amt, null);
      break;
    }
    case 'duel': {
      if (x.down) return;
      say(st, `　${label(st, actor)}と${label(st, x)}の一騎討ち`, 'ctrl');
      for (let i = 0; i < f.n; i++) {
        for (const [a, b] of [[actor, x], [x, actor]]) {
          if (a.down || b.down || st.result) return;
          damage(st, a, b, 'phys', 1, res => [`　${a.name} → ${b.name} ${hitText(res)}`, 'dmg']);
          checkEnd(st);
        }
      }
      break;
    }
  }
}
function isGood(e) {
  if (e.stat) return Object.values(e.stat).some(v => v > 0);
  if ('dealt' in e) return e.dealt > 0 || e.taken < 0;
  if (e.st === 'apgain') return e.v > 0;
  return GOOD_STATES.includes(e.st);
}

// 武将が持っている「〜したとき」の効果を起こす
function fire(st, u, on, tgt) {
  if (DEPTH >= 2 || u.down) return;
  const r = st.round;
  for (const g of u.grants.slice()) {
    if (g.on !== on || st.result || u.down) continue;
    if (r < g.from || (g.to != null && r > g.to)) continue;
    if (g.once && g.last === r) continue;
    if (g.every) { g.cnt++; if (g.cnt % g.every) continue; }
    if (g.chance) {
      if (rnd(st) >= g.chance + g.bonus) { g.bonus += g.grow; continue; }
      g.bonus = 0;
    }
    g.last = r;
    const src = unitById(st, g.src);
    const actor = g.asSrc && src && !src.down ? src : u;
    say(st, `${label(st, u)}の【${g.name}】`, u.side ? 'etac' : 'ptac');
    DEPTH++;
    try { resolve(st, actor, g.srcKind, g.fx, { tgt, holder: u, tname: g.name }); } finally { DEPTH--; }
  }
}

// 効果の条件
function cond(st, x, c) {
  const r = st.round;
  const dot = k => x.dots.some(d => d.kind === k && d.until >= r);
  const ctrlOn = Object.keys(x.ctrl).some(k => k !== 'noheal' && x.ctrl[k] > 0);
  const side = st.sides[x.side].units.filter(u => !u.down);
  const top = k => side.every(o => stat(st, o)[k] <= stat(st, x)[k]);
  switch (c) {
    case 'burn': case 'drown': case 'sand': return dot(c);
    case 'routPoison': return dot('rout') || dot('poison');
    case 'ctrl': return ctrlOn;
    case 'notCtrl': return !ctrlOn;
    case 'sealed': return x.ctrl.disarm > 0 || x.ctrl.silence > 0;
    case 'disarm': return x.ctrl.disarm > 0;
    case 'weak': return x.ctrl.weak > 0;
    case 'debuffed': return ctrlOn || x.dots.some(d => d.until >= r) || x.buffs.some(b => !isGood(b)) || x.mods.some(m => !isGood(m));
    case 'main': return x.pos === 0;
    case 'topAtk': return top('atk');
    case 'topInt': return !top('atk') && top('int');
    case 'notTop': return !top('atk') && !top('int');
    case 'cav': return st.sides[x.side].type === '騎';
  }
  return true;
}

// ---------- 対象 ----------
function pickByBook(st, u, pool) {
  if (!pool.length) return null;
  switch (u.book) {
    case 'low': return pool.reduce((a, b) => (b.troops < a.troops ? b : a));
    case 'high': return pool.reduce((a, b) => (b.troops > a.troops ? b : a));
    case 'front': return pool.reduce((a, b) => (b.pos > a.pos ? b : a));
    case 'wise': return pool.reduce((a, b) => (stat(st, b).int > stat(st, a).int ? b : a));
    default: return rpick(st, pool);
  }
}

function targets(st, actor, tg, ctx) {
  const allies = st.sides[actor.side].units.filter(u => !u.down);
  const foesAll = st.sides[1 - actor.side].units.filter(u => !u.down);
  const choosable = foesAll.filter(u => canChoose(st, u));
  const one = arr => (arr.length ? [rpick(st, arr)] : []);
  if (actor.ctrl.confuse > 0 && tg[0] === 'e' && tg !== 'eMainRaw') {
    const pool = allUnits(st).filter(u => !u.down && u !== actor);
    if (tg === 'eAll') return pool;
    if (tg === 'eR2' || tg === 'eR23') return rshuffle(st, pool.slice()).slice(0, 2);
    return one(pool);
  }
  switch (tg) {
    case 'e1': {
      if (ctx.chosen && canChoose(st, ctx.chosen) && ctx.chosen.side !== actor.side) return [ctx.chosen];
      const t = pickByBook(st, actor, choosable);
      return t ? [t] : [];
    }
    case 'eR1': return one(foesAll);
    case 'eR2': return rshuffle(st, foesAll.slice()).slice(0, 2);
    case 'eR12': return rshuffle(st, foesAll.slice()).slice(0, rnd(st) < 0.5 ? 1 : 2);
    case 'eR23': return rshuffle(st, foesAll.slice()).slice(0, rnd(st) < 0.5 ? 2 : 3);
    case 'eAll': return foesAll;
    // 「敵の主将」を名指しする戦法も、主将の狙い方の決まりに従う（選べないうちは兵法書で選んだ敵へ）【仮】
    case 'eMain': {
      const m = foesAll.find(u => u.pos === 0);
      if (m && canChoose(st, m)) return [m];
      const t = pickByBook(st, actor, choosable);
      return t ? [t] : [];
    }
    case 'eMainRaw': return foesAll.filter(u => u.pos === 0);
    case 'eLowDef': return choosable.length ? [choosable.reduce((a, b) => (stat(st, b).def < stat(st, a).def ? b : a))] : [];
    case 'self': return actor.down ? [] : [actor];
    case 'holder': return ctx.holder && !ctx.holder.down ? [ctx.holder] : [];
    case 'aAll': return allies;
    case 'a2': return rshuffle(st, allies.slice()).slice(0, 2);
    case 'aOther': return one(allies.filter(u => u !== actor));
    case 'aOthers': return allies.filter(u => u !== actor);
    case 'aSubs': return allies.filter(u => u.pos !== 0);
    case 'aMain': return allies.filter(u => u.pos === 0);
    case 'aFront': return allies.filter(u => u.pos === 2);
    case 'aLow': return allies.length ? [allies.reduce((a, b) => (b.cap - b.troops > a.cap - a.troops ? b : a))] : [];
    case 'aTopInt': return allies.length ? [allies.reduce((a, b) => (stat(st, b).int > stat(st, a).int ? b : a))] : [];
    case 'aTopAtk': return allies.length ? [allies.reduce((a, b) => (stat(st, b).atk > stat(st, a).atk ? b : a))] : [];
    case 'attacker': return ctx.tgt && !ctx.tgt.down ? [ctx.tgt] : [];
    case 'tgt': return ctx.tgt && !ctx.tgt.down ? [ctx.tgt] : targets(st, actor, 'e1', ctx);
    case 'everyone': return allUnits(st).filter(u => !u.down && u !== actor);
  }
  return [];
}

function normalTarget(st, u) {
  if (u.ctrl.confuse > 0) {
    const pool = allUnits(st).filter(x => !x.down && x !== u);
    return pool.length ? rpick(st, pool) : null;
  }
  const lock = live(st, u, 'lock').map(l => unitById(st, l.src)).find(x => x && !x.down);
  if (lock) return lock;
  const foes = st.sides[1 - u.side].units.filter(x => !x.down);
  const taunt = foes.filter(x => has(st, x, 'taunt'));
  if (taunt.length) return rpick(st, taunt);
  return pickByBook(st, u, foes.filter(x => canChoose(st, x)));
}

// ---------- 数値 ----------
function live(st, u, s) { return u.states.filter(e => e.st === s && e.until >= st.round); }
function has(st, u, s) { return live(st, u, s).length > 0; }
function sum(st, u, s) { return live(st, u, s).reduce((a, e) => a + e.v, 0); }
function stat(st, u) {
  const s = { ...u.base };
  for (const b of u.buffs) if (b.until >= st.round) for (const k in b.stat) s[k] += b.pct ? u.base[k] * b.stat[k] : b.stat[k];
  for (const k in s) s[k] = Math.max(0, Math.round(s[k]));
  return s;
}
// 【仮】兵力から決まる基礎値。真戦の推定（満兵力でおよそ400〜500、3000以下でおよそ兵力の1/10）に寄せた
function troopBase(n) { return 5 * Math.sqrt(Math.max(0, n)); }

function modMul(st, src, tgt, type) {
  let dealt = 0, taken = 0;
  for (const m of src.mods) if (m.until >= st.round && (!m.type || m.type === type)) dealt += m.dealt;
  for (const m of tgt.mods) if (m.until >= st.round && (!m.type || m.type === type)) taken += m.taken;
  return Math.max(0.1, 1 + dealt) * Math.max(0.1, 1 + taken);
}
function counterMul(st, src, tgt) {
  if (src.side === tgt.side) return 1;
  const a = st.sides[src.side].type, b = st.sides[tgt.side].type;
  if (BEATS[a] === b) return COUNTER_MUL.win;
  if (BEATS[b] === a) return COUNTER_MUL.lose;
  return 1;
}
// 【仮】被害の式。真戦の推定「（兵力の基礎値 ＋ 武力 − 統率）× 戦法の倍率」の形
function baseDamage(st, src, tgt, type, ignoreDef) {
  const s = stat(st, src), t = stat(st, tgt);
  const atk = type === 'phys' ? s.atk : type === 'max' ? Math.max(s.atk, s.int) : s.int;
  const def = ignoreDef || has(st, src, 'break') ? 0 : (type === 'phys' ? t.def : t.int);
  const k = troopBase(src.troops);
  return Math.max(k * 0.3, k + atk - def);
}
function dotDamage(st, src, tgt, d) {
  if (!src) return 1;
  const type = d.kind === 'rout' ? 'phys' : d.kind === 'flee' ? 'max' : 'int';
  let v = baseDamage(st, src, tgt, type, d.kind === 'flee') * d.rate * counterMul(st, src, tgt) * modMul(st, src, tgt, type === 'phys' ? 'phys' : 'int');
  if (d.kind === 'burn') v *= Math.max(1, sum(st, tgt, 'burnMul'));
  return Math.max(1, Math.round(v * (0.95 + rnd(st) * 0.1)));
}
// 被害を与える。line(結果) が返す [文, 種類] を、連なって起きる効果より先にログへ書く
// 戻り値 { d: 被害, why: 被害なしの理由, crit: 会心 }
function damage(st, src, tgt, type, rate, line) {
  const done = res => { if (line) { const [t, c] = line(res); say(st, t, c); } return res; };
  if (tgt.down) return { d: 0, why: '' };
  if (src.ctrl.weak > 0 || (has(st, src, 'weakp') && rnd(st) < sum(st, src, 'weakp'))) return done({ d: 0, why: '虚弱で被害なし' });
  if (!has(st, src, 'sure') && src !== tgt) {
    const dg = sum(st, tgt, 'dodge');
    if (dg > 0 && rnd(st) < dg) { ev(st, tgt, '回避', 'buff'); return done({ d: 0, why: '回避' }); }
  }
  const sh = live(st, tgt, 'shield').find(e => e.v > 0);
  if (sh && src !== tgt) { sh.v--; if (!sh.v) sh.until = -1; ev(st, tgt, '無効', 'buff'); return done({ d: 0, why: '無効化' }); }
  let v = baseDamage(st, src, tgt, type, false) * rate * counterMul(st, src, tgt) * modMul(st, src, tgt, type);
  let crit = false;
  if (type === 'phys' && rnd(st) < sum(st, src, 'crit')) { crit = true; v *= 2 + sum(st, src, 'critDmg'); }
  const d = Math.max(1, Math.round(v * (0.95 + rnd(st) * 0.1)));
  const loss = loseTroops(st, tgt, d, src, () => done({ d, crit }));
  // 離反：与えた兵刃被害の一部だけ回復
  const lc = sum(st, src, 'leech');
  if (lc > 0 && type === 'phys' && !src.down && src.ctrl.noheal <= 0) {
    const h = Math.min(src.wounded, Math.round(loss * lc));
    if (h > 0) { src.troops += h; src.wounded -= h; src.healed += h; ev(st, src, '+' + h.toLocaleString(), 'heal'); }
  }
  if (src !== tgt) {
    fire(st, src, type === 'phys' ? 'dealP' : 'dealI', tgt);
    fire(st, tgt, 'hurt', src);
    if (type === 'phys') fire(st, tgt, 'hurtP', src);
    if (tgt.down) fire(st, src, 'kill', tgt);
  }
  return { d, crit };
}
function hitText(r) { return r.d ? `${r.crit ? '会心 ' : ''}-${r.d.toLocaleString()}` : r.why || '被害なし'; }

// before：兵力を減らしたあと、重症の知らせより先に呼ぶ（被害のログを先に出すため）
function loseTroops(st, u, amt, src, before) {
  const loss = Math.min(amt, u.troops);
  u.troops -= loss;
  const w = Math.round(loss * 0.9); // 失った兵力の90%が負傷兵、10%が死亡（決定済み）
  u.wounded += w; u.killed += loss - w;
  if (src && src !== u) src.dealt += loss;
  ev(st, u, '-' + amt.toLocaleString(), 'dmg');
  if (before) before();
  if (u.troops <= 0 && !u.down) {
    u.down = true; u.troops = 0; u.prep = null;
    say(st, `${label(st, u)}は重症になり撤退した`, 'dead');
    // 重症の武将がかけた効果のうち、陣形・兵種戦法以外は消える（決定済み）
    const keep = e => e.src !== u.id || KEEP_ON_DOWN.includes(e.srcKind);
    for (const x of allUnits(st)) for (const k of ['buffs', 'mods', 'dots', 'states', 'grants']) x[k] = x[k].filter(keep);
  }
  return loss;
}

// 主将の重症で決着。同時に双方の主将が倒れたら両方敗北（決定済み）
function checkEnd(st) {
  if (st.result) return;
  const a = st.sides[0].units[0].down, b = st.sides[1].units[0].down;
  if (!a && !b) return;
  st.result = a && b ? 'both' : a ? 'win1' : 'win0';
  st.phase = 'over';
  say(st, a && b ? '双方の主将が同時に倒れた。両軍とも敗北' : `${st.sides[a ? 1 : 0].name}の勝利`, 'sys');
}

// ---------- 補助 ----------
function allUnits(st) { return st.sides[0].units.concat(st.sides[1].units); }
function unitById(st, id) { return allUnits(st).find(u => u.id === id) || null; }
function byspeed(st) {
  return allUnits(st).filter(u => !u.down)
    .map(u => ({ u, k: (has(st, u, 'first') ? 10000 : 0) + stat(st, u).spd + rnd(st) * 0.5 })) // 【仮】同じ速度ならランダム
    .sort((a, b) => b.k - a.k).map(x => x.u);
}
function label(st, u) { return `${st.sides[u.side].name}・${u.name}`; }
function ev(st, u, text, cls) { st.ev.push({ u: u.id, text, cls }); }
// ログ1行ごとに、その時点の兵力などを記録しておく（画面で1行ずつ再生するため）
function say(st, text, cls) {
  st.log.push({ text, cls: cls || '', ev: st.ev, snap: allUnits(st).map(u => [u.troops, u.wounded, u.ap, u.down ? 1 : 0]) });
  st.ev = [];
}

// node から読み込んで試せるように
if (typeof module !== 'undefined') module.exports = { createBattle, resolveTurn, emptyOrders, cleanOrders, canChoose, cardReady, stat, unitById, allUnits };
