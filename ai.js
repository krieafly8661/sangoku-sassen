// コンピュータの命令（簡単な決め方）。画面の「おまかせ」ボタンにも使う。
'use strict';

// 戦法のおおまかな強さ（被害の倍率の合計など）
function aiScore(st, t, foes) {
  const n = tg => (tg === 'eAll' ? foes : tg === 'eR2' || tg === 'eR23' ? Math.min(2, foes) : tg === 'eR12' ? 1.5 : 1);
  return t.fx.reduce((a, f) => {
    if (f.t === 'dmg') return a + f.rate * n(f.tg) * (f.n || 1) * (f.if ? 0.5 : 1);
    if (f.t === 'dot') return a + f.rate * f.dur * 0.6 * n(f.tg) * (f.chance || 1);
    if (f.t === 'ctrl') return a + 0.6 * n(f.tg) * (f.chance || 1);
    if (f.t === 'heal') return a + 1;
    return a + 0.4;
  }, 0) * (t.prep ? 0.85 : 1);
}

function aiOrders(st, side) {
  const o = emptyOrders();
  const s = st.sides[side];
  const allies = s.units.filter(u => !u.down);
  const hurt = allies.some(u => u.wounded > u.cap * 0.15);
  const foes = st.sides[1 - side].units.filter(u => !u.down);

  s.units.forEach((u, i) => {
    if (u.down) return;
    let ap = u.ap;
    const actives = u.tactics.filter(t => canPickActive(st, u, t) && TACTICS[t].cost <= ap).filter(t => {
      const fx = TACTICS[t].fx;
      if (fx.some(f => f.t === 'heal') && !fx.some(f => f.t === 'dmg')) return hurt;
      if (fx.some(f => f.t === 'state' && f.st === 'taunt')) return u.pos !== 0;
      return true;
    });
    if (actives.length) {
      actives.sort((a, b) => aiScore(st, TACTICS[b], foes.length) - aiScore(st, TACTICS[a], foes.length));
      o.acts[i].active = actives[0];
      ap -= TACTICS[actives[0]].cost;
    }
    const assault = u.tactics.find(t => canPickAssault(st, u, t) && TACTICS[t].cost <= ap);
    if (assault) o.acts[i].assault = assault;
  });

  if (cardReady(st, side) && s.hand.length) {
    const avgAp = allies.reduce((a, u) => a + u.ap, 0) / allies.length;
    const foeAp = foes.reduce((a, u) => a + u.ap, 0) / Math.max(1, foes.length);
    const want = cid => {
      const f = CARDS[cid].fx[0];
      if (f.t === 'heal') return hurt ? 9 : 0;
      if (f.t === 'ap') return f.n > 0 ? (avgAp < 50 ? 7 : 1) : (foeAp >= 40 ? 6 : 1);
      if (f.t === 'dmg') return 5 + f.rate;
      if (f.t === 'ctrl') return 5;
      return 4;
    };
    let best = 0;
    s.hand.forEach((cid, k) => { if (want(cid) > want(s.hand[best])) best = k; });
    if (want(s.hand[best]) > 0) {
      let target = null;
      if (CARDS[s.hand[best]].pick) {
        const pool = foes.filter(u => canChoose(st, u));
        if (pool.length) target = pool.reduce((a, b) => (b.troops < a.troops ? b : a)).id;
      }
      o.card = { idx: best, target };
    }
  }
  return o;
}

if (typeof module !== 'undefined') module.exports = { aiOrders };
