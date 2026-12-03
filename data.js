// 基本のきまり・兵法書・計略カード・見本の部隊
// 戦法は tactics.js、武将は generals.js
// 【仮】と書いた数値は、まだ決まっていない値の置き場所。決まったら差し替える。
'use strict';

const TROOP_TYPES = ['騎', '盾', '弓', '槍'];
// 騎→盾→弓→槍→騎
const BEATS = { 騎: '盾', 盾: '弓', 弓: '槍', 槍: '騎' };
// 相性の倍率。決定は「真戦と同じ」。真戦はプレイヤーの推定で ×1.15／×0.85（docs/shinsen-reference.md）
const COUNTER_MUL = { win: 1.15, lose: 0.85 };
// 【仮】適性の倍率。決定は「真戦（S120/A100/B85/C70%）より弱め」
const APT_MUL = { S: 1.10, A: 1.00, B: 0.92, C: 0.85 };

const POS_NAME = ['大営', '中軍', '前鋒'];
const STAT_KEYS = ['atk', 'int', 'def', 'spd', 'pol', 'cha'];
const STAT_NAME = { atk: '武力', int: '知力', def: '統率', spd: '速度', pol: '政治', cha: '魅力' };
const KIND_NAME = { command: '指揮', passive: '受動', active: '能動', assault: '突撃', troop: '兵種', formation: '陣形' };
// 重症になっても効果が残る戦法の種類（決定済み）
const KEEP_ON_DOWN = ['troop', 'formation'];

// 行動力（決定済み）
const AP = { max: 100, start: 100, gain: 15 };
const TROOPS = 10000; // 【仮】育成ができるまでは全員 Lv50 相当の兵力で戦う
const TEAM_SLOTS = 5; // 保存できる編成の数（2026-12-03 ユーザーの依頼）

// 兵法書（仮の簡単な形：通常攻撃と「敵1人」の戦法で、どの敵を優先して狙うかだけを決める）
// 決定済み：中軍と前鋒の少なくとも一方が重症になるまで、主将は兵法書やカードの対象として選べない
// （全員への攻撃・ランダムな攻撃は主将にも当たる）
const BOOKS = {
  low:    { name: '弱きを討つ', desc: '兵力の一番少ない敵を狙う' },
  high:   { name: '強きを挫く', desc: '兵力の一番多い敵を狙う' },
  front:  { name: '先陣を破る', desc: '前鋒→中軍→大営の順に狙う' },
  wise:   { name: '智を断つ', desc: '知力の一番高い敵を狙う' },
  random: { name: '臨機応変', desc: '毎回ランダムに狙う' },
};

// 計略カード（仮）。使うのは主将（大営）で、効き目も主将の能力で決まる
//   【仮】山札6枚・同じカードは2枚まで・最初の手札3枚・毎ターン1枚引く・手札は4枚まで
//   決定済み：何も消費しない・3ターンに1回だけ使える（【仮】1ターン目から使え、次は3ターン後）
const CARD_RULES = { deck: 6, copies: 2, hand: 3, draw: 1, handMax: 4, every: 3 };
const CARDS = {
  hizeme:   { name: '火攻め', pick: true, fx: [{ t: 'dmg', type: 'int', rate: 1.2, tg: 'e1' }, { t: 'dot', kind: 'burn', rate: 0.4, dur: 2, tg: 'same' }], desc: '選んだ敵に謀略（120%）し、2ターン燃焼。' },
  taiko:    { name: '鼓舞の太鼓', fx: [{ t: 'buff', stat: { atk: 40 }, dur: 2, tg: 'aAll' }], desc: '2ターン、味方全員の武力+40。' },
  hyourou:  { name: '兵糧焼き', fx: [{ t: 'ap', n: -30, tg: 'eAll' }], desc: '敵全員の行動力-30。' },
  kensaku:  { name: '軍師の献策', fx: [{ t: 'ap', n: 25, tg: 'aAll' }], desc: '味方全員の行動力+25。' },
  fukuhei:  { name: '伏兵', fx: [{ t: 'dmg', type: 'phys', rate: 0.6, tg: 'eAll' }], desc: '敵全員に兵刃（60%）。' },
  rikannokei:{ name: '離間の計', pick: true, fx: [{ t: 'ctrl', st: 'confuse', turns: 1, tg: 'e1' }, { t: 'ctrl', st: 'silence', turns: 1, tg: 'same' }], desc: '選んだ敵を混乱と砕心にする。' },
  kyuuen:   { name: '救援', fx: [{ t: 'heal', rate: 1.6, tg: 'aLow', by: 'pol' }], desc: '兵力の一番少ない味方を回復（160%）。回復量は政治で決まる。' },
  shubi:    { name: '鉄壁の守り', fx: [{ t: 'mod', taken: -0.25, dur: 1, tg: 'aAll' }], desc: 'このターン、味方全員の被ダメージ-25%。' },
};

// コンピュータの部隊（編成の見本も兼ねる）
const PRESETS = {
  shu: { name: '蜀の義兄弟', type: '騎', members: [
    { gid: '劉備', tactics: ['刮骨療毒', '御敵屏障'], book: 'low' },
    { gid: '関羽', tactics: ['万夫不当', '奮突'], book: 'front' },
    { gid: '張飛', tactics: ['一騎当千', '瞋目大喝'], book: 'low' },
  ], cards: ['hizeme', 'hizeme', 'taiko', 'kensaku', 'kyuuen', 'shubi'] },
  wei: { name: '魏の覇業', type: '盾', members: [
    { gid: '曹操', tactics: ['八門金鎖の陣', '長者之風'], book: 'low' },
    { gid: '典韋', tactics: ['折衝禦侮', '後発制人'], book: 'front' },
    { gid: '夏侯惇', tactics: ['短兵相見', '藤甲兵'], book: 'low' },
  ], cards: ['fukuhei', 'fukuhei', 'hyourou', 'rikannokei', 'taiko', 'shubi'] },
  go: { name: '呉の火計', type: '弓', members: [
    { gid: '孫権', tactics: ['臥薪嘗胆', '白眉'], book: 'low' },
    { gid: '周瑜', tactics: ['燎原之火', '風助火勢'], book: 'wise' },
    { gid: '陸遜', tactics: ['四面楚歌', '機略縦横'], book: 'low' },
  ], cards: ['hizeme', 'fukuhei', 'kensaku', 'kensaku', 'kyuuen', 'taiko'] },
  gun: { name: '群雄の猛将', type: '騎', members: [
    { gid: '呂布', tactics: ['一騎当千', '暴戻恣睢'], book: 'low' },
    { gid: '董卓', tactics: ['千軍一掃', '合軍集衆'], book: 'high' },
    { gid: '貂蝉', tactics: ['傾国傾城', '魅惑'], book: 'random' },
  ], cards: ['fukuhei', 'taiko', 'taiko', 'hyourou', 'kyuuen', 'shubi'] },
  hero: { name: '時をこえた英傑', type: '弓', members: [
    { gid: 'ジャンヌ・ダルク', tactics: ['白馬義従', '御敵屏障'], book: 'low' },
    { gid: '韓信', tactics: ['燎原之火', '杯中蛇影'], book: 'random' },
    { gid: '項羽', tactics: ['強攻', '瞋目大喝'], book: 'high' },
  ], cards: ['hizeme', 'fukuhei', 'kensaku', 'kensaku', 'kyuuen', 'taiko'] },
};
