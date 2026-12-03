// 戦法。真戦シーズン1の S・A 戦法（戦闘で使うもの 148個）と、このゲームの独自武将の自帯戦法。
// 出典：「三国志真戦 戦法一覧」（サボテンダー、2021年）の表の Lv1 の値。
// 【仮】真戦の戦法は Lv1 の値で書き、読み込み時に「最大レベル＝Lv1の2倍」にそろえる（SCALE_FX）。確率は2倍にしない。
// 【仮】能動・突撃の行動力 = 15 ÷ 真戦の発動率（5きざみ、15〜70）。突撃の「連撃での再発動率」は真戦の発動率。
// 説明文は効果のデータから自動で作る（describe）。
'use strict';

const P = 'phys', I = 'int';
const D = (type, rate, tg, x) => ({ t: 'dmg', type, rate, tg, ...x });
const H = (rate, tg, x) => ({ t: 'heal', rate, tg, ...x });
const DOT = (kind, rate, dur, tg, x) => ({ t: 'dot', kind, rate, dur, tg, ...x });
const C = (st, tg, turns, x) => ({ t: 'ctrl', st, tg, turns: turns || 1, ...x });
const B = (stat, dur, tg, x) => ({ t: 'buff', stat, dur, tg, ...x });
const M = (o, dur, tg, x) => ({ t: 'mod', ...o, dur, tg, ...x });
const S = (st, dur, tg, v, x) => ({ t: 'state', st, dur, tg, v, ...x });
const G = (on, fx, x) => ({ t: 'grant', on, fx, tg: 'self', ...x });
const SH = (n, dur, tg, x) => ({ t: 'shield', n, dur, tg, ...x });

const KIND_OF = { 指揮: 'command', パッシブ: 'passive', アクティブ: 'active', 突撃: 'assault', 兵種: 'troop', 陣法: 'formation' };
const TACTICS = {};
// T(名前, 品質, 種類, 真戦の発動率, 持ち主, 効果, その他)
function T(name, q, kind, rate, from, fx, x) {
  const k = KIND_OF[kind];
  const t = { name, q, kind: k, rate, from, fx: SCALE_FX(fx), ...x };
  if (k === 'active' || k === 'assault') t.cost = Math.max(15, Math.min(70, Math.round(15 / (rate / 100) / 5) * 5));
  if (k === 'assault') t.again = rate / 100;
  TACTICS[name] = t;
}

// Lv1 → 最大レベル（2倍）。fixed:true の効果はそのまま
function SCALE_FX(fx) {
  return fx.map(f => {
    if (f.fixed) return f;
    const g = { ...f };
    if (g.rate != null && ['dmg', 'heal', 'dot'].includes(g.t)) g.rate = +(g.rate * 2).toFixed(3);
    if (g.t === 'buff') {
      const s = {};
      for (const k in g.stat) s[k] = g.pct ? Math.max(-0.5, Math.min(0.5, g.stat[k] * 2)) : g.stat[k] * 2;
      g.stat = s;
    }
    if (g.t === 'mod') for (const k of ['dealt', 'taken']) if (g[k]) g[k] = Math.max(-0.3, Math.min(0.3, +(g[k] * 2).toFixed(3)));
    if (g.t === 'state' && ['crit', 'critDmg', 'dodge', 'splash', 'leech', 'counter', 'weakp', 'guard'].includes(g.st)) g.v = Math.min(g.st === 'counter' || g.st === 'guard' ? 2 : 0.6, +(g.v * 2).toFixed(3));
    if (g.t === 'grant') g.fx = SCALE_FX(g.fx);
    return g;
  });
}

const ROUND2 = [D(P, 0.52, 'eAll'), B({ def: -0.25 }, 2, 'same', { pct: true, if: 'disarm' })];

// ---- 固有戦法（シーズン1の星5武将） ----
T('古の悪来', 'S', '指揮', 100, '固有:典韋', [S('guard', 99, 'self', 0.4)], { note: '敵が主将を通常攻撃しようとすると、典韋が代わりに受けて反撃する' });
T('乱世の奸雄', 'S', '指揮', 100, '固有:曹操', [M({ dealt: 0.08 }, 99, 'aOthers'), M({ taken: -0.09 }, 99, 'self')]);
T('仁徳載世', 'S', '指揮', 100, '固有:劉備', [G('turn', [H(0.34, 'a2'), C('weak', 'eR1', 1, { chance: 0.05, main: false }), C('weak', 'eR1', 1, { chance: 0.125, main: true })])]);
T('縦横疾駆', 'S', 'パッシブ', 100, '固有:馬超', [B({ atk: 17 }, 99, 'self'), S('splash', 99, 'self', 0.27, { main: false }), S('splash', 99, 'self', 0.3, { main: true })]);
T('神機妙算', 'S', '指揮', 100, '固有:諸葛亮', [S('jam', 99, 'eR2', 0.25, { rate: 1.0 })], { note: '妨害を受けた敵は、能動戦法を使うとき25%で失敗し、謀略被害を受ける' });
T('雷名天下', 'S', 'アクティブ', 35, '固有:関羽', [D(P, 0.73, 'eAll'), C(['disarm', 'silence'], 'same', 1), M({ dealt: 0.18, type: P }, 2, 'self', { main: true })], { prep: true });
T('火焼連営', 'S', 'アクティブ', 50, '固有:陸遜', [D(I, 0.31, 'eAll', { if: 'burn' }), DOT('burn', 0.41, 3, 'e1'), DOT('burn', 0.41, 3, 'eR1')]);
T('南蛮巨魁', 'S', 'パッシブ', 100, '固有:孟獲', [G('turn', [D(P, 0.53, 'eAll')], { chance: 0.14, grow: 0.1, main: false }), G('turn', [D(P, 0.53, 'eAll')], { chance: 0.175, grow: 0.1, main: true })], { note: '出なかったターンごとに確率+10%、出たら元に戻る' });
T('雨乞之術', 'S', '指揮', 100, '固有:于吉', [G('round', [DOT('drown', 0.36, 5, 'eAll')], { from: 2, to: 2 })]);
T('酒池肉林', 'S', 'パッシブ', 100, '固有:董卓', [G('turn', [{ t: 'bleed', pct: 0.01, tg: 'self' }]), S('leech', 99, 'self', 0.04), B({ atk: 15 }, 99, 'self'), G('turn', [D(P, 0.3, 'everyone')], { from: 5, main: true })]);
T('天下無双', 'S', 'アクティブ', 25, '固有:呂布', [{ t: 'duel', n: 3, tg: 'e1' }, M({ taken: -0.035, type: P }, 2, 'self', { main: true })]);
T('虎痴', 'S', 'パッシブ', 100, '固有:許褚', [M({ dealt: 0.165 }, 99, 'self'), G('kill', [S('break', 99, 'self')])]);
T('金城湯池', 'S', 'アクティブ', 35, '固有:曹仁', [S('insight', 2, 'self'), S('taunt', 2, 'self'), B({ def: 75 }, 2, 'self')]);
T('十面埋伏', 'S', 'アクティブ', 35, '固有:程昱', [D(I, 0.48, 'eAll', { if: 'debuffed' }), C('noheal', 'eR2', 2), DOT('flee', 0.37, 2, 'same')]);
T('長駆直入', 'S', 'パッシブ', 100, '固有:徐晃', [G('dealP', [M({ dealt: 0.075, type: P }, 99, 'self', { key: '長駆直入', max: 5 })])]);
T('剛毅不屈', 'S', 'パッシブ', 100, '固有:夏侯惇', [B({ def: 19 }, 99, 'self'), G('hurtP', [D(P, 0.42, 'eR2')], { chance: 0.4 })]);
T('掲棺決戦', 'S', 'アクティブ', 30, '固有:龐徳', [{ t: 'dispel', tg: 'eR2' }, D(P, 1.275, 'same')], { prep: true });
T('精練策数', 'S', 'アクティブ', 45, '固有:鍾会', [D(I, 1.05, 'eR2'), C('disarm', 'same', 2)], { prep: true });
T('百歩穿楊', 'S', 'アクティブ', 35, '固有:黄忠', [S('crit', 2, 'self', 0.125), D(P, 1.2, 'eAll', { if: 'ctrl' }), D(P, 0.9, 'same', { if: 'notCtrl' })], { prep: true });
T('一身是胆', 'S', 'パッシブ', 100, '固有:趙雲', [S('insight', 99, 'self'), B({ atk: 20, def: 20, int: 20, spd: 20 }, 99, 'self', { main: false }), B({ atk: 25, def: 25, int: 25, spd: 25 }, 99, 'self', { main: true })]);
T('燕人咆哮', 'S', 'パッシブ', 100, '固有:張飛', [G('round', ROUND2, { from: 2, to: 2 }), G('round', ROUND2, { from: 4, to: 4 })]);
T('坐断東南', 'S', '指揮', 100, '固有:孫権', [G('after', [S(['double', 'insight', 'first', 'sure', 'break'], 2, 'self')], { chance: 0.375 })]);
T('錦帆百翎', 'S', 'パッシブ', 100, '固有:甘寧', [S('crit', 99, 'self', 0.25), S('critDmg', 99, 'self', 0.1), S('crit', 99, 'aOthers', 0.025, { main: true })]);
T('白衣渡江', 'S', '指揮', 100, '固有:呂蒙', [SH(1, 1, 'aAll'), G('dealP', [C('disarm', 'tgt', 2)], { chance: 0.2, once: true }), G('dealI', [C('silence', 'tgt', 1)], { chance: 0.2, once: true })]);
T('神射', 'S', 'パッシブ', 100, '固有:太史慈', [S('double', 99, 'self'), G('after', [B({ def: -5 }, 2, 'tgt')])]);
T('江東猛虎', 'S', 'アクティブ', 50, '固有:孫堅', [D(P, 0.63, 'eR2'), S('taunt', 2, 'self')]);
T('神火計', 'S', 'パッシブ', 100, '固有:周瑜', [G('active', [D(I, 0.34, 'eAll')], { chance: 0.4 }), G('after', [DOT('burn', 0.34, 1, 'tgt')], { chance: 0.2, main: true })]);
T('権謀術策', 'S', 'アクティブ', 35, '固有:田豊', [B({ spd: -0.15 }, 2, 'eR12', { pct: true }), C('confuse', 'same', 2), SH(1, 1, 'aOther')], { prep: true });
T('獅子奮迅', 'S', 'アクティブ', 35, '固有:呂玲綺', [D(P, 0.59, 'eR23'), S('apgain', 2, 'self', 3, { fixed: true }), DOT('flee', 0.51, 2, 'same', { if: 'main' })]);
T('火神英風', 'S', '指揮', 100, '固有:祝融', [S('sure', 2, 'a2'), G('turn', [H(0.79, 'a2', { by: 'atk' })], { from: 3, to: 5 })]);
T('累世立名', 'S', 'アクティブ', 50, '固有:袁紹', [D(P, 0.63, 'eR2'), B({ def: -12 }, 2, 'same'), DOT('burn', 0.3, 2, 'same'), B({ def: 40 }, 3, 'aAll', { main: true })], { prep: true });
T('五雷轟天', 'S', 'アクティブ', 45, '固有:張角', [0, 1, 2, 3, 4].flatMap(() => [D(I, 0.51, 'eR1'), C('stun', 'same', 1, { chance: 0.3, if: 'drown' })]), { prep: true });
T('確乎不抜', 'S', 'アクティブ', 35, '固有:于禁', [M({ taken: 0.4, type: P }, 1, 'self', { fixed: true }), B({ atk: 28 }, 3, 'self'), D(P, 0.92, 'eR2')]);
T('臨戦先駆', 'S', 'アクティブ', 100, '固有:楽進', [D(P, 0.675, 'eR2'), C('weak', 'self', 1)]);
T('暗渡陳倉', 'S', 'アクティブ', 25, '固有:鄧艾', [D(I, 2.6, 'e1'), C('stun', 'same', 2)], { prep: true });
T('其疾如風', 'S', '突撃', 30, '固有:夏侯淵', [D(P, 1.58, 'e1'), C('silence', 'same', 2, { if: 'main' })]);
T('十勝十敗', 'S', '指揮', 100, '固有:郭嘉', [S('insight', 2, 'aMain'), M({ taken: -0.25 }, 2, 'aMain')]);
T('知者不惑', 'S', 'アクティブ', 35, '固有:徐庶', [DOT('burn', 0.7, 2, 'eR2', { chance: 0.3 }), DOT('poison', 0.7, 2, 'same', { chance: 0.3 }), DOT('rout', 0.7, 2, 'same', { chance: 0.3 })]);
T('苦肉計', 'S', 'アクティブ', 40, '固有:黄蓋', [D(P, 0.4, 'self', { fixed: true }), DOT('burn', 0.61, 2, 'e1'), C('confuse', 'same', 2), M({ taken: -0.15, type: P }, 2, 'self')]);
T('勇烈持重', 'S', 'パッシブ', 100, '固有:程普', [G('hurt', [{ t: 'cleanse', tg: 'self' }, C('stun', 'eR1', 1)], { chance: 0.2, once: true })]);
T('江東小覇王', 'S', 'パッシブ', 100, '固有:孫策', [G('after', [D(P, 0.96, 'tgt'), H(0.28, 'aLow', { by: 'atk' })], { chance: 0.35 }), M({ taken: 0.15 }, 2, 'eR1', { main: true })]);
T('鴆毒', 'S', 'アクティブ', 70, '固有:李儒', [B({ atk: -0.3 }, 1, 'e1', { pct: true }), DOT('poison', 1.13, 1, 'same'), B({ def: -30 }, 2, 'same')]);
T('登鋒陥陣', 'S', 'アクティブ', 55, '固有:文醜', [D(P, 1.04, 'e1'), C('disarm', 'same', 2), B({ def: -0.4 }, 2, 'self', { pct: true, fixed: true }), C('noheal', 'self', 2)]);
T('搦戦群雄', 'S', 'アクティブ', 35, '固有:華雄', [D(P, 1.0, 'eR2'), M({ dealt: 0.125, type: P }, 2, 'self'), M({ taken: -0.125, type: P }, 2, 'self')], { prep: true });
T('勇冠三軍', 'S', '突撃', 30, '固有:顔良', [D(P, 0.9, 'tgt'), C('stun', 'same', 1)]);
T('青嚢', 'S', '指揮', 100, '固有:華佗', [B({ def: 20 }, 4, 'a2'), G('hurt', [H(0.44, 'holder')], { chance: 0.5, to: 4, tg: 'same', asSrc: true })]);
T('金丹秘術', 'S', '指揮', 100, '固有:左慈', [S('dodge', 2, 'aAll', 0.175), G('turn', [H(0.29, 'holder')], { from: 3, to: 5, tg: 'aAll', asSrc: true })]);
T('工神', 'S', '指揮', 100, '固有:黄月英', [S('first', 3, 'aAll'), M({ dealt: 0.15 }, 3, 'aMain'), M({ dealt: 0.075 }, 3, 'aSubs'), G('round', [M({ dealt: -0.15 }, 2, 'aAll', { fixed: true })], { from: 4, to: 4 })]);
T('以逸待労', 'S', 'アクティブ', 35, '固有:法正', [H(0.77, 'a2'), M({ taken: -0.19 }, 1, 'same')]);
T('羞花閉月', 'S', 'アクティブ', 40, '固有:貂蝉', [C('confuse', 'e1', 1, { if: 'topAtk' }), C('silence', 'same', 1, { if: 'topInt' }), C('weak', 'same', 1, { if: 'notTop' }), C('noheal', 'same', 1, { if: 'notTop' })]);
T('胡笳余音', 'S', 'アクティブ', 50, '固有:蔡琰', [H(0.61, 'a2'), M({ taken: -0.13 }, 2, 'self'), M({ taken: -0.13 }, 2, 'aOther')]);

// ---- 継承戦法・事件戦法・星4武将の戦法（付けられる戦法） ----
T('料事如神', 'A', 'アクティブ', 35, '星4:劉曄', [D(I, 0.53, 'eR2'), M({ dealt: -0.08 }, 2, 'same')]);
T('腹背受敵', 'A', 'アクティブ', 45, '星4:逢紀', [D(I, 0.59, 'e1'), D(I, 0.59, 'eR1', { from: 'eTopInt' })], { note: '2回目は、敵で知力が一番高い武将が味方を攻撃する' });
T('威武堂々', 'A', 'アクティブ', 30, '星4:紀霊', [C('disarm', 'e1', 2), C('disarm', 'eR1', 2, { chance: 0.375 })]);
T('黄巾平定', 'A', '指揮', 100, '星4:朱儁', [G('round', [DOT('flee', 0.44, 2, 'eAll')], { from: 2, to: 2 })]);
T('偽城計', 'A', 'アクティブ', 75, '星4:徐盛', [S('noConfuse', 2, 'self'), B({ atk: 34 }, 2, 'self')]);
T('折衝禦侮', 'S', '突撃', 25, '継承:太史慈', [B({ def: -100, int: -100 }, 2, 'eR1', { fixed: true }), SH(2, 2, 'aMain', { main: false })]);
T('夢中弑臣', 'S', '指揮', 100, '継承:曹操', [M({ taken: -0.2 }, 2, 'self', { main: true, fixed: true }), G('round', [S('counter', 99, 'self', 1.5, { p: 0.25, fixed: true })], { from: 3, to: 3, main: true })]);
T('義心昭烈', 'S', '指揮', 100, '継承:劉備', [M({ taken: -0.07 }, 99, 'aAll')]);
T('万夫不当', 'S', 'アクティブ', 30, '継承:許褚', [D(P, 1.024, 'eAll')], { prep: true });
T('舌戦群儒', 'S', '指揮', 100, '継承:諸葛亮', [S('apgain', 99, 'eAll', -2, { fixed: true }), S('apgain', 99, 'self', 1, { fixed: true }), S('apgain', 99, 'aOther', 1, { fixed: true })]);
T('千軍一掃', 'S', 'アクティブ', 40, '継承:趙雲', [D(P, 0.5, 'eAll'), C('stun', 'same', 1, { chance: 0.2, if: 'sealed' })]);
T('兵鋒', 'S', 'アクティブ', 25, '継承:孟獲', [S('double', 1, 'self'), S('double', 1, 'aOther')]);
T('燎原之火', 'S', 'アクティブ', 35, '継承:陸遜', [D(I, 0.51, 'eAll'), DOT('burn', 0.36, 2, 'same')], { prep: true });
T('杯中蛇影', 'S', 'アクティブ', 50, '継承:左慈', [D(I, 0.765, 'eR2'), H(0.51, 'a2')], { prep: true });
T('暴戻恣睢', 'S', '突撃', 25, '継承:董卓', [D(P, 1.96, 'tgt'), C('confuse', 'same', 1)]);
T('一騎当千', 'S', '突撃', 30, '継承:呂布', [D(P, 0.36, 'eAll')]);
T('鈍兵挫鋭', 'S', '指揮', 100, '継承:孫堅', [S('weakp', 3, 'e1', 0.325)]);
T('守而必固', 'S', '指揮', 100, '継承:程昱', [S('lock', 4, 'eMainRaw'), B({ def: 20 }, 4, 'self')]);
T('大戟士', 'S', '兵種', 100, '固有:張郃', [G('after', [D(P, 0.61, 'e1')], { chance: 0.35, tg: 'aAll' })], { troop: '槍' });
T('八門金鎖の陣', 'S', '陣法', 100, '継承:曹仁', [M({ dealt: -0.15 }, 3, 'eR2'), S('first', 3, 'aMain')]);
T('魅惑', 'S', 'パッシブ', 100, '継承:大喬', [G('hit', [C(['confuse', 'silence', 'disarm', 'weak'], 'tgt', 1)], { chance: 0.2 })]);
T('四面楚歌', 'S', 'アクティブ', 50, '継承:李儒', [DOT('poison', 0.72, 2, 'eR2')], { prep: true });
T('合軍集衆', 'S', 'パッシブ', 100, '継承:袁紹', [G('turn', [H(0.62, 'self')])]);
T('絶地反撃', 'S', 'パッシブ', 100, '継承:呂玲綺', [G('hurtP', [B({ atk: 3 }, 99, 'self', { key: '絶地反撃', max: 10 })]), G('round', [D(P, 0.6, 'eAll')], { from: 5, to: 5 })], { only: '騎盾槍' });
T('暫避其鋒', 'S', '指揮', 100, '継承:徐庶', [M({ taken: -0.2, type: P }, 3, 'aTopInt'), M({ taken: -0.2, type: I }, 3, 'aTopAtk')]);
T('文武両道', 'S', 'パッシブ', 100, '継承:鄧艾', [G('dealI', [B({ int: 15 }, 99, 'self', { key: '文武両道知', max: 5, fixed: true })]), G('dealP', [B({ atk: 15 }, 99, 'self', { key: '文武両道武', max: 5, fixed: true })])]);
T('白耳兵', 'S', '兵種', 100, '固有:陳到', [G('after', [D(I, 0.55, 'tgt')], { chance: 0.2, tg: 'aAll' })], { troop: '槍' });
T('万矢斉射', 'S', 'アクティブ', 40, '継承:夏侯淵', [D(P, 0.7, 'eAll'), DOT('rout', 0.6, 1, 'same', { chance: 0.5 })], { prep: true, only: '弓' });
T('瞋目大喝', 'S', 'アクティブ', 40, '継承:張飛', [B({ atk: 25 }, 2, 'self'), S('splash', 2, 'self', 0.35)]);
T('臥薪嘗胆', 'S', 'アクティブ', 45, '継承:孫権', [D(P, 0.48, 'eR2'), C('stun', 'same', 1, { chance: 0.25 })]);
T('百騎劫営', 'S', '突撃', 40, '継承:甘寧', [D(P, 0.81, 'e1'), D(P, 0.6, 'eMain', { chance: 0.5 })], { only: '騎' });
T('刮目相待', 'S', 'パッシブ', 100, '継承:呂蒙', [S('noAtk', 3, 'self'), S('dodge', 3, 'self', 0.15), G('round', [B({ int: 34 }, 99, 'self'), D(I, 0.9, 'eAll')], { from: 4, to: 4 })]);
T('風助火勢', 'S', 'アクティブ', 45, '継承:黄蓋', [D(I, 0.77, 'e1'), D(I, 0.99, 'same', { if: 'burn' })]);
T('兵無常勢', 'S', 'パッシブ', 100, '継承:祝融', [G('after', [D(I, 1.2, 'tgt'), H(0.9, 'self')], { every: 3 })]);
T('藤甲兵', 'S', '兵種', 100, '固有:兀突骨', [M({ taken: -0.12, type: P }, 99, 'aAll'), S('burnMul', 99, 'aAll', 2.5)], { troop: '盾' });
T('白馬義従', 'S', '兵種', 100, '固有:公孫瓚', [S('first', 2, 'aAll'), S('apgain', 2, 'aAll', 3, { fixed: true })], { troop: '弓' });
T('黄天太平', 'S', 'アクティブ', 25, '継承:張角', [C('confuse', 'self', 2), C('silence', 'eR2', 2)], { prep: true });
T('虎豹騎', 'S', '兵種', 100, '固有:曹純', [B({ atk: 20 }, 99, 'aAll'), S('apgain', 3, 'aAll', 3, { fixed: true })], { troop: '騎' });
T('克敵制勝', 'S', '突撃', 40, '継承:程普', [D(I, 0.9, 'tgt'), C('weak', 'same', 1, { chance: 0.7, if: 'routPoison' })]);
T('鋒矢陣', 'S', '陣法', 100, '継承:黄月英', [M({ dealt: 0.15 }, 99, 'aMain'), M({ taken: -0.2 }, 99, 'aMain'), M({ dealt: 0.15 }, 99, 'aSubs'), M({ taken: -0.125 }, 99, 'aSubs')], { only: '騎盾槍' });
T('沈砂決水', 'S', 'アクティブ', 40, '継承:法正', [DOT('drown', 0.63, 2, 'eR2'), M({ taken: 0.25, type: I }, 2, 'same')], { prep: true });
T('無當飛軍', 'S', '兵種', 100, '固有:王平', [B({ def: 11, spd: 11 }, 99, 'aAll'), G('round', [DOT('poison', 0.4, 3, 'eR2')], { from: 1, to: 1 })], { troop: '弓' });
T('破陣砕堅', 'S', 'アクティブ', 35, '継承:文醜', [B({ def: -40, int: -40 }, 2, 'eR2'), D(P, 0.79, 'same')], { prep: true });
T('陥陣営', 'S', '兵種', 100, '固有:高順', [B({ atk: 11, def: 11 }, 99, 'aAll'), G('hurt', [H(0.3, 'holder')], { chance: 0.3, to: 3, tg: 'aAll', asSrc: true })], { troop: '盾' });
T('西涼鉄騎', 'S', '兵種', 100, '固有:馬騰', [S('crit', 3, 'aAll', 0.125)], { troop: '騎' });
T('誘敵深入', 'S', 'アクティブ', 40, '継承:司馬徽', [DOT('sand', 0.63, 2, 'eR2'), M({ taken: 0.25, type: P }, 2, 'same')], { prep: true });
T('意気衝天', 'S', '指揮', 100, '継承:曹丕', [G('round', [C('disarm', 'eR2', 1, { chance: 0.45 })], { from: 1, to: 2 })]);
T('刮骨療毒', 'S', 'アクティブ', 40, '継承:華佗', [{ t: 'cleanse', tg: 'aLow' }, H(1.28, 'same')]);
T('傾国傾城', 'S', 'アクティブ', 25, '継承:貂蝉', [C('confuse', 'eR12', 2), M({ taken: -0.08 }, 2, 'a2', { chance: 0.5 })], { prep: true });
T('昏迷乱擾', 'S', 'アクティブ', 55, '継承:蔡琰', [B({ atk: -19, def: -19, int: -19, spd: -19 }, 2, 'e1', { key: '昏迷乱擾', max: 2 }), B({ atk: 19, def: 19, int: 19, spd: 19 }, 2, 'self', { key: '昏迷乱擾自', max: 2 })]);
T('機略縦横', 'A', 'アクティブ', 45, '星4:黄権', [DOT('burn', 0.29, 2, 'eR2'), DOT('poison', 0.29, 2, 'same')], { prep: true });
T('声東撃西', 'A', 'アクティブ', 40, '事件', [D(I, 0.875, 'eR2'), B({ spd: -15 }, 2, 'same')], { prep: true });
T('廬江上甲', 'A', 'アクティブ', 35, '星4:陳武', [B({ def: 22 }, 2, 'self'), M({ taken: -0.2 }, 2, 'aOther')]);
T('千里馳援', 'A', 'アクティブ', 40, '星4:朱桓', [S('taunt', 1, 'self'), B({ def: 20 }, 1, 'self')]);
T('左右開弓', 'A', 'アクティブ', 35, '星4:韓当', [S('crit', 1, 'self', 0.065), D(P, 0.9, 'e1'), DOT('rout', 0.45, 2, 'same', { if: 'cav' })], { only: '弓' });
T('仁者無敵', 'A', 'アクティブ', 20, '事件', [C(['silence', 'disarm'], 'eR2', 1)], { prep: true });
T('驍健神脚', 'A', 'アクティブ', 25, '星4:胡車児', [D(P, 1.56, 'e1', { if: 'disarm' }), C('disarm', 'same', 1), S('sure', 2, 'self')]);
T('風声鶴唳', 'A', 'アクティブ', 45, '事件', [D(I, 0.525, 'eR2'), DOT('sand', 0.6, 1, 'same')], { prep: true });
T('強攻', 'A', 'アクティブ', 25, '事件', [S('double', 1, 'self')]);
T('暗中飛躍', 'A', 'アクティブ', 35, '星4:張繍', [D(P, 1.36, 'eMain')], { prep: true });
T('手起刀落', 'A', '突撃', 30, '星4:文聘', [D(P, 1.07, 'tgt')]);
T('挫志怒襲', 'A', 'アクティブ', 25, '星4:曹彰', [D(P, 1.88, 'eR2', { if: 'weak' }), C('weak', 'same', 1)], { prep: true });
T('名文雷震', 'A', 'アクティブ', 50, '事件', [D(I, 0.85, 'e1'), M({ taken: 0.09, type: I }, 2, 'same')]);
T('驍勇善戦', 'A', 'アクティブ', 35, '星4:曹洪', [D(P, 1.5, 'e1'), B({ spd: 20 }, 2, 'self')], { prep: true });
T('虎豹上将', 'A', 'アクティブ', 35, '星4:曹真', [D(P, 0.75, 'e1'), D(I, 0.75, 'same')]);
T('矢志不移', 'A', 'パッシブ', 100, '星4:周倉', [S('splash', 2, 'self', 0.25), G('round', [B({ atk: 7.5 }, 99, 'self')], { from: 3 })]);
T('騎虎之勢', 'A', '指揮', 100, '星4:劉封', [G('hit', [D(P, 0.36, 'eR2')], { chance: 0.2, tg: 'aOthers', asSrc: true })]);
T('奮突', 'A', 'パッシブ', 100, '星4:関平', [G('after', [M({ dealt: 0.06, type: P }, 99, 'self', { key: '奮突', max: 3 }), C('disarm', 'tgt', 1, { chance: 0.35 })])]);
T('偃旗息鼓', 'A', 'アクティブ', 40, '事件', [M({ dealt: 0.125, type: I }, 1, 'a2'), D(I, 1.05, 'e1')], { prep: true });
T('才器過人', 'A', 'アクティブ', 40, '星4:馬謖', [M({ dealt: 0.135, type: I }, 2, 'a2')]);
T('詐降', 'A', '指揮', 100, '星4:廖化', [C('confuse', 'self', 1), G('turn', [H(0.8, 'self')], { from: 2, to: 4 })]);
T('自癒', 'A', 'パッシブ', 100, '星4:董襲', [G('turn', [H(0.5, 'self')])]);
T('天降火雨', 'A', 'アクティブ', 50, '星4:蔣欽', [D(P, 0.59, 'eR2'), DOT('burn', 0.33, 1, 'same')], { prep: true });
T('短兵相見', 'A', 'アクティブ', 40, '星4:丁奉', [B({ def: -15 }, 1, 'e1'), D(P, 1.05, 'same')]);
T('不辱使命', 'A', 'アクティブ', 40, '星4:潘璋', [D(P, 1.1, 'e1'), C('stun', 'same', 1, { chance: 0.15 })]);
T('謙譲', 'A', 'アクティブ', 40, '星4:孔融', [M({ taken: -0.11 }, 3, 'aLow')]);
T('専横略奪', 'A', 'アクティブ', 45, '星4:郭汜', [D(P, 0.51, 'e1'), D(P, 0.51, 'eR1')]);
T('暗蔵玄機', 'A', '突撃', 40, '星4:韓遂', [D(P, 0.72, 'tgt'), D(I, 0.46, 'same', { if: 'main' })]);
T('勇壮飛燕', 'A', 'アクティブ', 40, '星4:張燕', [D(P, 0.42, 'e1', { n: 3 })]);
T('神上使', 'A', 'アクティブ', 50, '星4:張曼成', [DOT('rout', 0.34, 2, 'eAll')], { prep: true });
T('暴政劫掠', 'A', 'アクティブ', 35, '星4:李傕', [D(P, 0.86, 'e1'), C('stun', 'same', 1)]);
T('座守孤城', 'A', 'アクティブ', 45, '星4:審配', [M({ taken: -0.15 }, 2, 'a2')], { note: '資料に説明がなかったため、効果は仮に決めた' });
T('後発制人', 'A', 'パッシブ', 100, '星4:皇甫嵩', [S('counter', 99, 'self', 0.26)]);
T('一挙殲滅', 'A', 'アクティブ', 40, '星4:張梁', [D(P, 1.675, 'e1'), C('confuse', 'same', 2, { if: 'sand' })], { prep: true });
T('落鳳', 'A', 'アクティブ', 35, '星4:張任', [D(P, 1.25, 'e1'), C('silence', 'same', 1)]);
T('駆散', 'A', 'アクティブ', 30, '事件', [{ t: 'dispel', tg: 'eAll' }, B({ int: 14 }, 3, 'self')]);
T('唇槍舌戦', 'A', 'アクティブ', 50, '星4:王朗', [D(I, 0.3, 'eAll'), S('taunt', 1, 'self')]);
T('避実撃虚', 'A', 'アクティブ', 50, '星4:臧覇', [D(P, 0.925, 'eLowDef')]);
T('御敵屏障', 'A', '指揮', 100, '星4:郭淮', [M({ taken: -0.125 }, 4, 'a2')]);
T('白眉', 'A', 'パッシブ', 100, '星4:馬良', [S('apgain', 99, 'self', 3, { fixed: true })]);
T('射石飲羽', 'A', '突撃', 40, '星4:沙摩柯', [B({ def: -75 }, 1, 'tgt', { fixed: true }), C('silence', 'same', 1)]);
T('浄化', 'A', 'アクティブ', 30, '事件', [B({ atk: 12, int: 12, spd: 12 }, 2, 'a2'), { t: 'cleanse', tg: 'same' }]);
T('百錬成鋼(攻)', 'A', 'パッシブ', 100, '事件', [B({ atk: 18, def: 18, int: 18, spd: 18 }, 99, 'self')]);
T('進言', 'A', 'アクティブ', 35, '星4:郭図', [S('apgain', 2, 'aOther', 2, { fixed: true }), B({ int: 20 }, 2, 'same')]);
T('天下大吉', 'A', 'アクティブ', 35, '星4:管亥', [S('insight', 2, 'self'), S('leech', 2, 'self', 0.21)]);
T('長者之風', 'A', '指揮', 100, '星4:李典', [B({ atk: 14, int: 14 }, 99, 'aAll')]);
T('妖術', 'A', 'アクティブ', 40, '星4:張宝', [DOT('sand', 0.36, 2, 'eAll'), SH(1, 2, 'self')], { prep: true });

// ---- このゲーム独自の武将の自帯戦法（最初から最大レベルの値） ----
function OWN(id, name, kind, cost, fx, x) { TACTICS[id] = { name, q: 'S', kind, cost, fx, from: '固有', ...x }; }
OWN('haou', '覇王の突撃', 'assault', 40, [D(P, 1.7, 'e1')], { again: 0.4 });
OWN('haisui', '背水の陣', 'command', 0, [M({ dealt: 0.12 }, 99, 'aAll')]);
OWN('yamata', '八岐断ち', 'active', 50, [D(P, 0.7, 'eR1', { n: 3 })]);
OWN('kyuukoku', '救国の旗', 'active', 40, [H(0.7, 'aAll', { by: 'cha' })]);

// 内政戦法（戦闘では効かない）を自帯に持つ武将の、自帯の名前
const DOMESTIC = { 張昭: '経世済民', 陳羣: '清流雅望', 曹植: '七歩成詩', 甄氏: '花容月貌', 荀彧: '王佐之才', 曹丕: '戮力上国', 大喬: '国色', 司馬徽: '水鏡先生', 小喬: '天香' };

// ---------- 説明文を作る ----------
const TG_NAME = {
  e1: '敵1人', eR1: 'ランダムな敵1人', eR2: '敵2人', eR12: '敵1〜2人', eR23: '敵2〜3人', eAll: '敵全員', eMain: '敵の主将', eMainRaw: '敵の主将', eLowDef: '統率が一番低い敵',
  self: '自分', holder: 'その味方', aAll: '味方全員', a2: '味方2人', aOther: 'ほかの味方1人', aOthers: 'ほかの味方2人', aSubs: '副将2人', aMain: '主将', aLow: '兵力の一番少ない味方',
  aTopInt: '知力が一番高い味方', aTopAtk: '武力が一番高い味方', tgt: '相手', same: 'その相手', attacker: '攻撃してきた相手', everyone: '自分以外の全員',
};
const DOT_NAME = { burn: '燃焼', poison: '中毒', drown: '水溺', sand: '砂嵐', rout: '潰走', flee: '逃亡' };
const CTRL_NAME = { stun: '恐慌', disarm: '封印', silence: '砕心', confuse: '混乱', weak: '虚弱', noheal: '回復無効' };
const STATE_NAME = { insight: '洞察', first: '先攻', sure: '必中', break: '破陣', double: '連撃', taunt: '挑発', splash: '範囲攻撃', crit: '会心率', critDmg: '会心被害', dodge: '回避', leech: '離反', counter: '反撃', burnMul: '燃焼の被害倍率', jam: '妨害', lock: '自分を狙わせる', guard: '主将の盾', noAtk: '通常攻撃なし', noConfuse: '混乱を防ぐ', weakp: '虚弱(確率)', apgain: '毎ターンの行動力' };
const ON_NAME = { turn: '毎ターン行動するとき', round: 'ターンの初めに', after: '通常攻撃のあと', hit: '通常攻撃を受けたとき', hurt: '被害を受けたとき', hurtP: '兵刃被害を受けたとき', dealP: '兵刃被害を与えたとき', dealI: '謀略被害を与えたとき', active: '能動戦法を使ったとき', kill: '敵を重症にしたとき' };
const IF_NAME = { burn: '燃焼中なら', ctrl: '制御されていれば', notCtrl: '制御されていなければ', sealed: '封印か砕心なら', disarm: '封印中なら', drown: '水溺中なら', sand: '砂嵐中なら', debuffed: '弱っていれば', routPoison: '潰走か中毒なら', main: '主将なら', weak: '虚弱なら', topAtk: '武力が一番高ければ', topInt: '知力が一番高ければ', notTop: 'それ以外なら', cav: '騎兵なら' };
const pc = v => Math.round(v * 1000) / 10 + '%';
const turnsTxt = d => (d >= 99 ? '' : `${d}ターン`);
function describeFx(fx) {
  // 同じ効果のくり返し（五雷轟天など）はまとめる
  for (let len = 1; len <= fx.length / 2; len++) {
    if (fx.length % len) continue;
    const blk = JSON.stringify(fx.slice(0, len));
    let ok = true;
    for (let i = len; i < fx.length; i += len) if (JSON.stringify(fx.slice(i, i + len)) !== blk) { ok = false; break; }
    if (ok) return `${describeFx(fx.slice(0, len))}。これを${fx.length / len}回`;
  }
  const out = [];
  for (const f of fx) {
    const who = TG_NAME[f.tg] || f.tg || '';
    let s = '';
    switch (f.t) {
      case 'dmg': s = `${who}に${f.type === 'phys' ? '兵刃' : '謀略'}（${pc(f.rate)}）${f.n ? `を${f.n}回` : ''}`; break;
      case 'heal': s = `${who}を回復（${pc(f.rate)}${f.by && f.by !== 'int' ? '・' + STAT_NAME[f.by] : ''}）`; break;
      case 'dot': s = `${who}を${DOT_NAME[f.kind]}（${pc(f.rate)}・${f.dur}ターン）`; break;
      case 'ctrl': s = `${who}を${[].concat(f.st).map(x => CTRL_NAME[x]).join('か')}に（${f.turns}ターン）`; break;
      case 'buff': s = `${who}の${Object.entries(f.stat).map(([k, v]) => `${STAT_NAME[k]}${v > 0 ? '+' : ''}${f.pct ? pc(v) : Math.round(v)}`).join('・')}${turnsTxt(f.dur) ? '（' + turnsTxt(f.dur) + '）' : ''}${f.max ? `、${f.max}回まで重なる` : ''}`; break;
      case 'mod': {
        const ty = f.type === 'phys' ? '兵刃' : f.type === 'int' ? '謀略' : '';
        const p = [];
        if (f.dealt) p.push(`与${ty}被害${f.dealt > 0 ? '+' : ''}${pc(f.dealt)}`);
        if (f.taken) p.push(`受ける${ty}被害${f.taken > 0 ? '+' : ''}${pc(f.taken)}`);
        s = `${who}の${p.join('・')}${turnsTxt(f.dur) ? '（' + turnsTxt(f.dur) + '）' : ''}`; break;
      }
      case 'state': {
        const nm = [].concat(f.st).map(x => STATE_NAME[x]).join('か');
        const v = f.v == null ? '' : ['apgain', 'burnMul'].includes(f.st) ? (f.st === 'apgain' && f.v > 0 ? '+' : '') + f.v + (f.st === 'burnMul' ? '倍' : '') : ['counter', 'guard'].includes(f.st) ? `（${pc(f.v)}）` : pc(f.v);
        s = `${who}を${nm}${v}${f.p ? `（${pc(f.p)}で発動）` : ''}${turnsTxt(f.dur) ? '（' + turnsTxt(f.dur) + '）' : ''}`; break;
      }
      case 'shield': s = `${who}が被害を${f.n}回防ぐ（${f.dur}ターン）`; break;
      case 'grant': {
        const range = f.from && f.to && f.from === f.to ? `${f.from}ターン目` : (f.from ? `${f.from}ターン目${f.to ? 'から' + f.to + 'ターン目まで' : '以降'}` : f.to ? `${f.to}ターン目まで` : '');
        const holder = f.tg === 'same' ? 'その味方が' : f.tg && f.tg !== 'self' ? `${TG_NAME[f.tg]}が` : '';
        const when = f.on === 'round' ? (range ? range + 'の初めに' : '毎ターンの初めに') : (range ? range + '、' : '') + holder + ON_NAME[f.on];
        s = `${when}${f.chance ? pc(f.chance) + 'で' : ''}${f.every ? `${f.every}回ごとに` : ''}：${describeFx(f.fx)}`; break;
      }
      case 'dispel': s = `${who}の強化を消す`; break;
      case 'cleanse': s = `${who}の弱体を消す`; break;
      case 'bleed': s = `${who}の兵力が減る（ターン数×${pc(f.pct)}）`; break;
      case 'duel': s = `${who}と一騎討ち（交互に通常攻撃${f.n}回）`; break;
      case 'ap': s = `${who}の行動力${f.n > 0 ? '+' : ''}${f.n}`; break;
    }
    const pre = [];
    if (f.main === true) pre.push('主将なら');
    if (f.main === false) pre.push('主将でなければ');
    if (f.if) pre.push((f.tg === 'same' || f.tg === 'tgt' ? '' : '') + IF_NAME[f.if]);
    if (f.chance && f.t !== 'grant') pre.push(pc(f.chance) + 'で');
    if (f.from === 'eTopInt' && f.t === 'dmg') pre.push('知力が一番高い敵が');
    out.push(pre.join('') + s);
  }
  return out.join('。');
}
function describe(tid) {
  const t = TACTICS[tid];
  if (!t) return '';
  let s = (t.prep ? '1ターン準備してから、' : '') + describeFx(t.fx) + '。';
  if (t.troop) s = `${t.troop}兵のとき：` + s;
  if (t.only) s += `（${t.only}兵でだけ使える）`;
  if (t.note) s += `※${t.note}`;
  return s;
}
