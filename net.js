// 通信対戦。PeerJS（ブラウザどうしを直接つなぐ仕組み）を使う。
// 部屋を作った側（ホスト）が戦闘を計算し、結果を相手に送る。相手は命令だけを送る。
// 最初のつなぎ役には PeerJS の無料の公開サーバーを使う（つながったあとは端末どうしで直接やり取りする）。
'use strict';

const Net = (() => {
  const PREFIX = 'sgsassen-';
  const LIB = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
  let peer = null, conn = null, handler = () => {};

  function loadLib() {
    if (window.Peer) return Promise.resolve();
    return new Promise((ok, ng) => {
      const s = document.createElement('script');
      s.src = LIB; s.onload = ok; s.onerror = () => ng(new Error('通信の部品を読み込めませんでした（ネットにつながっているか確かめてください）'));
      document.head.appendChild(s);
    });
  }
  function makeCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 見まちがえやすい I O 0 1 は使わない
    let c = '';
    for (let i = 0; i < 5; i++) c += abc[Math.floor(Math.random() * abc.length)];
    return c;
  }
  function wire(c) {
    conn = c;
    conn.on('open', () => handler({ t: 'open' }));
    conn.on('data', d => { try { handler(typeof d === 'string' ? JSON.parse(d) : d); } catch (e) { console.error(e); } });
    conn.on('close', () => handler({ t: 'closed' }));
    conn.on('error', e => handler({ t: 'error', msg: String(e && e.message || e) }));
  }
  function peerError(e) {
    const type = e && e.type;
    const msg = type === 'peer-unavailable' ? 'その番号の部屋が見つかりません'
      : type === 'unavailable-id' ? '番号が重なりました。もう一度作ってください'
      : type === 'network' || type === 'server-error' ? 'つなぎ役のサーバーに届きませんでした'
      : '通信でエラーが起きました（' + (type || e) + '）';
    handler({ t: 'error', msg });
  }

  return {
    get connected() { return !!(conn && conn.open); },
    async host(onEvent) {
      handler = onEvent;
      await loadLib();
      const code = makeCode();
      peer = new Peer(PREFIX + code);
      peer.on('open', () => handler({ t: 'hosting', code }));
      peer.on('connection', c => {
        if (conn && conn.open) { c.on('open', () => { c.send(JSON.stringify({ t: 'full' })); setTimeout(() => c.close(), 300); }); return; }
        wire(c);
      });
      peer.on('error', peerError);
    },
    async join(code, onEvent) {
      handler = onEvent;
      await loadLib();
      peer = new Peer();
      peer.on('open', () => wire(peer.connect(PREFIX + code.toUpperCase(), { reliable: true })));
      peer.on('error', peerError);
    },
    send(obj) { if (conn && conn.open) conn.send(JSON.stringify(obj)); },
    close() {
      try { if (conn && conn.open) conn.send(JSON.stringify({ t: 'bye' })); } catch (e) { /* 無視 */ }
      setTimeout(() => { try { conn && conn.close(); peer && peer.destroy(); } catch (e) { /* 無視 */ } conn = null; peer = null; }, 200);
      handler = () => {};
    },
  };
})();
