'use strict';

/* ============================================================
 * 我的书架 · 手机独立版 v3
 * 全部数据存本机浏览器（IndexedDB），不依赖电脑/服务器
 * ============================================================ */

const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const UNCAT = '未分类';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function toast(msg, ms) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.hidden = true; }, ms || 2200);
}
function uid() { return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

/* 把用户选的图片缩到指定宽度，输出 JPEG Blob，避免占满手机空间 */
async function shrinkImage(file, maxW) {
  const bmp = await new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('图片读不出来')); };
    img.src = url;
  });
  const scale = Math.min(1, maxW / (bmp.naturalWidth || maxW));
  const w = Math.max(1, Math.round((bmp.naturalWidth || maxW) * scale));
  const h = Math.max(1, Math.round((bmp.naturalHeight || maxW) * scale));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.85));
  if (!blob) throw new Error('图片转换失败');
  return blob;
}

window.addEventListener('error', e => { if (e.message) toast('出错：' + e.message); });

/* ============================================================
 * 密码锁
 * ============================================================ */
const LOCK_KEY = 'shelf.lock.v1';
const SESSION_KEY = 'shelf.unlocked';

function sha256HexJs(str) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = new TextEncoder().encode(str);
  const bitLen = bytes.length * 8;
  const withPad = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64);
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const dv = new DataView(withPad.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  dv.setUint32(withPad.length - 8, hi);
  dv.setUint32(withPad.length - 4, bitLen >>> 0);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
      h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < withPad.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map(x => x.toString(16).padStart(8, '0')).join('');
}

async function sha256Hex(str) {
  if (window.crypto && window.crypto.subtle && window.crypto.subtle.digest) {
    try {
      const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { /* 回退 JS 实现 */ }
  }
  return sha256HexJs(str);
}

async function hashPassword(pwd, salt) {
  let s = salt + '\u0000' + pwd;
  for (let i = 0; i < 300; i++) s = await sha256Hex(s);
  return s;
}

function getLock() {
  try { return JSON.parse(localStorage.getItem(LOCK_KEY) || 'null'); } catch (e) { return null; }
}
function setLock(cfg) {
  if (cfg) localStorage.setItem(LOCK_KEY, JSON.stringify(cfg));
  else localStorage.removeItem(LOCK_KEY);
}

function isUnlocked() { return sessionStorage.getItem(SESSION_KEY) === '1'; }
function markUnlocked() { sessionStorage.setItem(SESSION_KEY, '1'); }

/* ---------- 锁屏界面 ---------- */
function showGate(mode) {
  const gate = $('#gate');
  const cfg = getLock();
  let html = '';
  if (mode === 'setup') {
    html =
      '<div class="gate-box">' +
      '<div class="gate-icon">🔒</div>' +
      '<h2>设置访问密码</h2>' +
      '<p class="gate-tip">设置后打开书架需要输入密码，别人拿到手机也看不到你的书。<br>' +
      '密码只保存在这台手机的浏览器里。</p>' +
      '<input class="gate-input" id="gatePwd" type="password" inputmode="text" placeholder="设置密码（至少 4 位）" autocomplete="new-password">' +
      '<input class="gate-input" id="gatePwd2" type="password" inputmode="text" placeholder="再输入一次" autocomplete="new-password">' +
      '<div class="gate-err" id="gateErr"></div>' +
      '<button class="btn btn-primary btn-block" id="gateOk">启用密码</button>' +
      '<button class="btn btn-ghost btn-block" id="gateSkip">暂不设置</button>' +
      '</div>';
  } else {
    html =
      '<div class="gate-box">' +
      '<div class="gate-icon">📚🔒</div>' +
      '<h2>我的书架</h2>' +
      '<p class="gate-tip">请输入访问密码</p>' +
      '<input class="gate-input" id="gatePwd" type="password" inputmode="text" placeholder="密码" autocomplete="current-password">' +
      '<div class="gate-err" id="gateErr"></div>' +
      '<button class="btn btn-primary btn-block" id="gateOk">解锁</button>' +
      (cfg && cfg.hint ? '<p class="gate-hint">提示：' + esc(cfg.hint) + '</p>' : '') +
      '<button class="btn btn-ghost btn-block" id="gateForgot">忘记密码</button>' +
      '</div>';
  }
  gate.innerHTML = html;
  gate.hidden = false;
  document.body.classList.add('no-scroll');
  const pwd = $('#gatePwd');
  setTimeout(() => { try { pwd.focus(); } catch (e) {} }, 120);

  const err = m => { const el = $('#gateErr'); el.textContent = m; };

  if (mode === 'setup') {
    $('#gateSkip').addEventListener('click', () => {
      setLock({ skipped: true });
      hideGate();
    });
    const submit = async () => {
      const p1 = $('#gatePwd').value, p2 = $('#gatePwd2').value;
      if (p1.length < 4) return err('密码至少 4 位');
      if (p1 !== p2) return err('两次输入不一致');
      const salt = uid() + Math.random().toString(16).slice(2);
      const hash = await hashPassword(p1, salt);
      setLock({ salt: salt, hash: hash, autoLock: 1, hint: '' });
      markUnlocked();
      hideGate();
      toast('密码已启用');
    };
    $('#gateOk').addEventListener('click', submit);
    $('#gatePwd2').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
  } else {
    const submit = async () => {
      const p = $('#gatePwd').value;
      if (!p) return err('请输入密码');
      err('');
      const hash = await hashPassword(p, cfg.salt);
      if (hash === cfg.hash) {
        markUnlocked();
        hideGate();
        boot();
      } else {
        err('密码不对，再试一次');
        $('#gatePwd').value = '';
        $('#gatePwd').focus();
      }
    };
    $('#gateOk').addEventListener('click', submit);
    $('#gatePwd').addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    $('#gateForgot').addEventListener('click', () => {
      const ok = confirm('忘记密码只能清空这台手机上的书架数据（书籍记录、简介、评分都会删除）。\n\n如果只是怕丢，可以先取消，稍后用密码进入。要继续清空吗？');
      if (!ok) return;
      localStorage.removeItem(LOCK_KEY);
      sessionStorage.removeItem(SESSION_KEY);
      indexedDB.deleteDatabase('epubShelfMobile');
      toast('已清空，请刷新页面重新开始');
    });
  }
}

function hideGate() {
  const gate = $('#gate');
  gate.hidden = true;
  gate.innerHTML = '';
  document.body.classList.remove('no-scroll');
}

function lockNow() {
  const cfg = getLock();
  if (!cfg || !cfg.hash) { toast('还没有设置密码'); return; }
  sessionStorage.removeItem(SESSION_KEY);
  closeAllSheets();
  showGate('unlock');
}

/* 后台超过 N 分钟自动上锁 */
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  const cfg = getLock();
  if (!cfg || !cfg.hash) return;
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
  } else if (hiddenAt && cfg.autoLock > 0) {
    if (Date.now() - hiddenAt > cfg.autoLock * 60000 && isUnlocked()) {
      sessionStorage.removeItem(SESSION_KEY);
      closeAllSheets();
      showGate('unlock');
    }
    hiddenAt = 0;
  }
});

/* ============================================================
 * IndexedDB
 * ============================================================ */
const DB_NAME = 'epubShelfMobile';
const DB_VER = 2;
let _db = null;

function openDB() {
  return new Promise((resolve, reject) => {
    if (_db) return resolve(_db);
    if (!window.indexedDB) { reject(new Error('当前浏览器不支持本地存储')); return; }
    const attempt = v => {
      const rq = v === undefined ? indexedDB.open(DB_NAME) : indexedDB.open(DB_NAME, v);
      rq.onupgradeneeded = () => {
        const db = rq.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('cats')) db.createObjectStore('cats', { keyPath: 'name' });
      };
      rq.onsuccess = () => { _db = rq.result; resolve(_db); };
      rq.onerror = () => {
        if (rq.error && rq.error.name === 'VersionError' && v !== undefined) attempt(undefined);
        else { _db = null; reject(rq.error); }
      };
    };
    attempt(DB_VER);
  });
}
function idbAll(store) {
  return openDB().then(db => new Promise((res, rej) => {
    const rq = db.transaction(store).objectStore(store).getAll();
    rq.onsuccess = () => res(rq.result || []);
    rq.onerror = () => rej(rq.error);
  }));
}
function idbPut(store, val) {
  return openDB().then(db => new Promise((res, rej) => {
    const rq = db.transaction(store, 'readwrite').objectStore(store).put(val);
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  }));
}
function idbDel(store, key) {
  return openDB().then(db => new Promise((res, rej) => {
    const rq = db.transaction(store, 'readwrite').objectStore(store).delete(key);
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  }));
}

/* ============================================================
 * 状态
 * ============================================================ */
const state = {
  books: [],
  cats: [],
  coverUrls: new Map(),
  tab: 'catalog',
  sort: 'latest',
  activeId: null,
};

async function loadAll() {
  const raw = await idbAll('books');
  // 兼容早期版本缺少的字段
  state.books = raw.map(b => Object.assign({
    intro: '', author: '', status: '', mode_read: 'star', rating: 0, read_text: '', review: '',
    mode_want: 'level', want_level: 0, want_text: '', category: UNCAT,
  }, b));
  state.cats = (await idbAll('cats')).map(c => c.name).filter(n => n && n !== UNCAT);
  const covers = await idbAll('covers');
  state.coverUrls.forEach(u => URL.revokeObjectURL(u));
  state.coverUrls = new Map();
  for (const c of covers) if (c.blob) state.coverUrls.set(c.id, URL.createObjectURL(c.blob));
  render();
}

const bookById = id => state.books.find(b => b.id === id);
const starsText = n => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');

function statusLine(b) {
  if (b.status === 'read') {
    const v = (b.mode_read === 'text' && b.read_text) ? b.read_text
      : (b.rating ? '★'.repeat(b.rating) : '已读');
    return '✅ 已读 · ' + v;
  }
  if (b.status === 'want') {
    const v = (b.mode_want === 'text' && b.want_text) ? b.want_text
      : (b.want_level ? '★'.repeat(b.want_level) : '想读');
    return '⭐ 想读 · ' + v;
  }
  return '未标记';
}

/* ============================================================
 * 渲染
 * ============================================================ */
function render() {
  $('#cntRead').textContent = state.books.filter(b => b.status === 'read').length || '';
  $('#cntWant').textContent = state.books.filter(b => b.status === 'want').length || '';
  renderCurrent();
}

function coverHTML(b, cls) {
  const url = state.coverUrls.get(b.id);
  if (url) {
    return '<img class="' + (cls || 'cover') + '" src="' + url + '" alt="" loading="lazy" ' +
      'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\';">' +
      '<div class="cover-ph" style="display:none"><span>' + esc(b.title.slice(0, 2)) + '</span></div>';
  }
  return '<div class="cover-ph"><span>' + esc(b.title.slice(0, 2)) + '</span></div>';
}

function cardHTML(b) {
  let badge = '';
  if (b.status === 'read') badge = '<span class="badge badge-read">已读' + (b.rating ? ' ★' + b.rating : '') + '</span>';
  else if (b.status === 'want') badge = '<span class="badge badge-want">想读' + (b.want_level ? ' ★' + b.want_level : '') + '</span>';

  let rate = '';
  if (b.status === 'read') {
    rate = (b.mode_read === 'text' && b.read_text)
      ? '<div class="card-rate text">' + esc(b.read_text) + '</div>'
      : (b.rating ? '<div class="card-rate">' + starsText(b.rating) + '</div>' : '');
  } else if (b.status === 'want') {
    rate = (b.mode_want === 'text' && b.want_text)
      ? '<div class="card-rate text want">' + esc(b.want_text) + '</div>'
      : (b.want_level ? '<div class="card-rate want">' + starsText(b.want_level) + '</div>' : '');
  }

  return '<article class="book" data-id="' + b.id + '">' +
    '<div class="cover-wrap" data-act="peek">' + coverHTML(b) + badge +
    (b.intro ? '' : '') + '</div>' +
    '<div class="book-info">' +
    '<div class="book-title">' + esc(b.title) + '</div>' +
    '<div class="book-cat">📁 ' + esc(b.category || UNCAT) + '</div>' +
    rate +
    '</div>' +
    '<div class="book-acts">' +
    '<button class="act-btn" data-act="intro">📖 简介</button>' +
    '<button class="act-btn" data-act="mark">✍️ 标记</button>' +
    '</div>' +
    '</article>';
}

function categorySections() {
  const map = {};
  for (const b of state.books) {
    const c = b.category || UNCAT;
    (map[c] = map[c] || []).push(b);
  }
  for (const c of state.cats) if (!(c in map)) map[c] = [];
  return map;
}

function renderCurrent() {
  const main = $('#main');
  if (!state.books.length) {
    main.innerHTML =
      '<div class="empty"><div class="empty-icon">📚</div>' +
      '<p>书架还是空的</p>' +
      '<p class="small">点右上角「＋ 导入」选择 epub 文件（可多选）<br>' +
      '想按文件夹分类：在「文件」App 里长按文件夹 → 压缩，再导入这个 zip。</p>' +
      '<button class="btn btn-primary" data-act="openImport">＋ 导入书籍</button></div>';
    return;
  }
  if (state.tab === 'catalog') renderCatalog(main);
  else if (state.tab === 'read') renderList(main, state.books.filter(b => b.status === 'read'),
    '还没有已读的书。点书的「标记」，选「已读」即可。');
  else if (state.tab === 'want') renderList(main, state.books.filter(b => b.status === 'want'),
    '还没有想读的书。点书的「标记」，选「想读」即可。');
  else renderAll(main);
}

function renderCatalog(main) {
  const map = categorySections();
  const names = Object.keys(map).sort((a, b) =>
    (a === UNCAT ? 1 : 0) - (b === UNCAT ? 1 : 0) || (a.localeCompare(b, 'zh')));
  let html = '<div class="catalog-actions"><span class="muted small">按分类浏览 · 共 ' +
    state.books.length + ' 本</span>' +
    '<button class="btn btn-ghost btn-sm" data-act="newCat">＋ 新建分类</button></div>';
  for (const c of names) {
    const isUncat = c === UNCAT;
    html += '<section class="cat-block"><div class="cat-head">' +
      '<h3>📁 ' + esc(c) + ' <span class="cnt-pill">' + map[c].length + '</span></h3>' +
      (isUncat ? '' :
        '<span class="cat-tools">' +
        '<button class="icon-btn" data-act="renameCat" data-name="' + esc(c) + '">✏️</button>' +
        '<button class="icon-btn danger" data-act="delCat" data-name="' + esc(c) + '">🗑</button>' +
        '</span>') +
      '</div><div class="grid">' + map[c].map(cardHTML).join('') + '</div></section>';
  }
  main.innerHTML = html;
}

function renderList(main, list, emptyTip) {
  if (!list.length) { main.innerHTML = '<div class="empty"><p>' + esc(emptyTip) + '</p></div>'; return; }
  main.innerHTML = '<div class="muted small list-tip">不改变原分类 · 每本标注 📁 所属分类</div>' +
    '<div class="grid">' + list.map(cardHTML).join('') + '</div>';
}

function renderAll(main) {
  const sorted = [...state.books].sort((a, b) => {
    if (state.sort === 'latest') {
      return (b.added_at || '').localeCompare(a.added_at || '') || a.title.localeCompare(b.title, 'zh');
    }
    const ka = prefKey(a), kb = prefKey(b);
    for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
      const d = (ka[i] || 0) - (kb[i] || 0);
      if (d) return d;
    }
    return a.title.localeCompare(b.title, 'zh');
  });
  main.innerHTML =
    '<div class="sort-row"><label class="muted small">排序</label>' +
    '<select class="select" id="sortSel">' +
    '<option value="latest"' + (state.sort === 'latest' ? ' selected' : '') + '>按最新加入</option>' +
    '<option value="preference"' + (state.sort === 'preference' ? ' selected' : '') + '>已读喜欢程度 → 想读程度 → 未标注</option>' +
    '</select></div>' +
    '<div class="grid">' + sorted.map(cardHTML).join('') + '</div>';
  $('#sortSel').addEventListener('change', e => { state.sort = e.target.value; renderCurrent(); });
}

function prefKey(b) {
  if (b.status === 'read') {
    if (b.mode_read === 'star' && b.rating) return [0, 0, -b.rating];
    return [0, 1, 0];
  }
  if (b.status === 'want') {
    if (b.mode_want === 'level' && b.want_level) return [1, 0, -b.want_level];
    return [1, 1, 0];
  }
  return [2, 0, 0];
}

$$('#tabs .tab').forEach(btn => {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    $$('#tabs .tab').forEach(b => b.classList.toggle('active', b === btn));
    renderCurrent();
  });
});

/* ============================================================
 * 底部弹层（peek / mid / full 三种高度）
 * ============================================================ */
function openSheet(html, size) {
  const sheet = $('#sheet');
  const mask = $('#mask');
  sheet.innerHTML = html;
  sheet.dataset.size = size || 'mid';
  sheet.hidden = false;
  mask.hidden = false;
  document.body.classList.add('no-scroll');
  return sheet;
}
function closeSheet() {
  const sheet = $('#sheet');
  sheet.hidden = true;
  sheet.innerHTML = '';
  $('#mask').hidden = true;
  if (!$('#gate') || $('#gate').hidden) document.body.classList.remove('no-scroll');
  state.activeId = null;
}
function closeAllSheets() {
  closeSheet();
  $('#moreSheet').hidden = true;
}
$('#mask').addEventListener('click', closeSheet);

const SIZES = ['peek', 'mid', 'full'];

/* ============================================================
 * 快速查看（点封面）
 * ============================================================ */
function openPeek(id) {
  const b = bookById(id);
  if (!b) return;
  state.activeId = id;
  const intro = (b.intro || '').trim();
  const html =
    '<div class="sh-head">' +
    '<div class="peek-cover">' + coverHTML(b, 'cover-sm') + '</div>' +
    '<div class="sh-title"><h2>' + esc(b.title) + '</h2>' +
    '<div class="sub">📁 ' + esc(b.category || UNCAT) + ' · ' + esc(statusLine(b)) + '</div>' +
    (b.author ? '<div class="sub">✍️ ' + esc(b.author) + '</div>' : '') +
    '</div>' +
    '<button class="icon-btn" data-x="close">✕</button>' +
    '</div>' +
    '<div class="sh-body peek-body">' +
    '<p class="peek-intro">' + (intro ? esc(intro).slice(0, 260) + (intro.length > 260 ? '…' : '')
      : '<span class="muted">还没有简介</span>') + '</p>' +
    '</div>' +
    '<div class="sh-foot">' +
    '<button class="btn btn-ghost btn-sm" data-x="intro">📖 完整简介</button>' +
    '<button class="btn btn-primary btn-sm" data-x="mark">✍️ 标记</button>' +
    '</div>';
  const sheet = openSheet(html, 'peek');
  sheet.querySelector('[data-x="close"]').addEventListener('click', closeSheet);
  sheet.querySelector('[data-x="intro"]').addEventListener('click', () => openIntro(id));
  sheet.querySelector('[data-x="mark"]').addEventListener('click', () => openMark(id));
}

/* ============================================================
 * 简介面板（默认半屏，可放大）
 * ============================================================ */
function openIntro(id, full) {
  const b = bookById(id);
  if (!b) return;
  state.activeId = id;
  const intro = (b.intro || '').trim();
  const catOpts = Object.keys(categorySections())
    .concat([UNCAT]).filter((v, i, a) => a.indexOf(v) === i)
    .map(c => '<option value="' + esc(c) + '"' + (c === (b.category || UNCAT) ? ' selected' : '') + '>' + esc(c) + '</option>')
    .join('');

  const html =
    '<div class="sh-head">' +
    '<div class="sh-title"><h2>' + esc(b.title) + '</h2>' +
    '<div class="sub">📁 ' + esc(b.category || UNCAT) + ' · ' + esc(statusLine(b)) + '</div></div>' +
    '<div class="sh-actions">' +
    '<button class="icon-btn" data-x="size" title="放大/收起">⤢</button>' +
    '<button class="icon-btn" data-x="close">✕</button>' +
    '</div></div>' +
    '<div class="sh-body">' +
    '<div class="cover-row">' +
    (state.coverUrls.get(b.id)
      ? '<img class="cover-mini" id="coverMini" src="' + state.coverUrls.get(b.id) + '" alt="封面">'
      : '<div class="cover-mini cover-empty" id="coverMini">无封面</div>') +
    '<div class="cover-ops">' +
    '<button class="btn btn-ghost btn-sm" data-x="cover">🖼 换封面</button>' +
    '<div class="muted small">封面没认出来时，可从相册选一张</div>' +
    '</div>' +
    '<input type="file" id="coverFile" accept="image/*" hidden>' +
    '</div>' +
    '<div class="intro-text" id="introText">' + (intro ? esc(intro) : '<span class="muted">暂无简介，点下面「编辑简介」添加。</span>') + '</div>' +
    '<textarea class="input" id="introEdit" rows="6" hidden placeholder="写点简介，比如内容概要、读后感…">' + esc(b.intro || '') + '</textarea>' +
    '<div class="cat-row" id="catRow" hidden>' +
    '<label class="muted small">改分类</label>' +
    '<select class="select" id="catSelect">' + catOpts + '</select>' +
    '</div>' +
    '</div>' +
    '<div class="sh-foot">' +
    '<button class="btn btn-ghost btn-sm" data-x="edit" id="btnEdit">✏️ 编辑简介</button>' +
    '<button class="btn btn-ghost btn-sm" data-x="catBtn">🗂 改分类</button>' +
    '<button class="btn btn-primary btn-sm" data-x="mark">✍️ 标记</button>' +
    '</div>';

  const sheet = openSheet(html, full ? 'full' : 'mid');
  const sizeBtn = sheet.querySelector('[data-x="size"]');
  const setFull = on => {
    sheet.dataset.size = on ? 'full' : 'mid';
    sizeBtn.textContent = on ? '⤡' : '⤢';
    sizeBtn.title = on ? '收起' : '放大';
  };
  setFull(!!full);
  sizeBtn.addEventListener('click', () => setFull(sheet.dataset.size !== 'full'));

  sheet.querySelector('[data-x="close"]').addEventListener('click', closeSheet);
  sheet.querySelector('[data-x="mark"]').addEventListener('click', () => openMark(id));

  const editBtn = sheet.querySelector('#btnEdit');
  const introText = sheet.querySelector('#introText');
  const introEdit = sheet.querySelector('#introEdit');
  editBtn.addEventListener('click', async () => {
    if (introEdit.hidden) {
      introEdit.hidden = false;
      introEdit.value = b.intro || '';
      introText.hidden = true;
      editBtn.textContent = '💾 保存简介';
      editBtn.classList.add('btn-primary');
      setFull(true);
      introEdit.focus();
    } else {
      b.intro = introEdit.value.trim();
      await idbPut('books', b);
      introEdit.hidden = true;
      introText.hidden = false;
      introText.innerHTML = b.intro ? esc(b.intro) : '<span class="muted">暂无简介，点下面「编辑简介」添加。</span>';
      editBtn.textContent = '✏️ 编辑简介';
      editBtn.classList.remove('btn-primary');
      toast('简介已保存');
      renderCurrent();
    }
  });

  /* 手动换封面：相册选图 → 缩放到 600px 宽 → 存 covers 表 */
  const coverFile = sheet.querySelector('#coverFile');
  sheet.querySelector('[data-x="cover"]').addEventListener('click', () => coverFile.click());
  coverFile.addEventListener('change', async () => {
    const f = coverFile.files && coverFile.files[0];
    if (!f) return;
    try {
      const blob = await shrinkImage(f, 600);
      await idbPut('covers', { id: b.id, blob: blob });
      const oldUrl = state.coverUrls.get(b.id);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      state.coverUrls.set(b.id, URL.createObjectURL(blob));
      const mini = sheet.querySelector('#coverMini');
      mini.outerHTML = '<img class="cover-mini" id="coverMini" src="' + state.coverUrls.get(b.id) + '" alt="封面">';
      renderCurrent();
      toast('封面已更新');
    } catch (e) {
      toast('换封面失败：' + e.message);
    }
  });

  const catRow = sheet.querySelector('#catRow');
  sheet.querySelector('[data-x="catBtn"]').addEventListener('click', () => {
    catRow.hidden = !catRow.hidden;
  });
  sheet.querySelector('#catSelect').addEventListener('change', async e => {
    b.category = e.target.value || UNCAT;
    await idbPut('books', b);
    toast('已改为「' + b.category + '」');
    catRow.hidden = true;
    renderCurrent();
    openIntro(id, sheet.dataset.size === 'full');
  });
}

/* ============================================================
 * 标记面板（已读 / 想读 分两个页签）
 * ============================================================ */
function starBtns(prefix, value) {
  let html = '<input type="hidden" id="star-' + prefix + '" value="' + value + '">';
  for (let i = 1; i <= 5; i++) {
    html += '<button type="button" class="star-btn' + (i <= value ? ' on' : '') +
      '" data-v="' + i + '">' + (i <= value ? '★' : '☆') + '</button>';
  }
  return html;
}

function openMark(id, tab) {
  const b = bookById(id);
  if (!b) return;
  state.activeId = id;
  const which = tab || (b.status === 'want' ? 'want' : 'read');
  const html =
    '<div class="sh-head">' +
    '<div class="sh-title"><h2>' + esc(b.title) + '</h2>' +
    '<div class="sub">📁 ' + esc(b.category || UNCAT) + '</div></div>' +
    '<button class="icon-btn" data-x="close">✕</button></div>' +
    '<div class="seg" id="markSeg">' +
    '<button data-m="read"' + (which === 'read' ? ' class="on"' : '') + '>✅ 已读过</button>' +
    '<button data-m="want"' + (which === 'want' ? ' class="on"' : '') + '>⭐ 想读</button>' +
    '</div>' +
    '<div class="sh-body" id="markBody"></div>' +
    '<div class="sh-foot" id="markFoot"></div>';

  const sheet = openSheet(html, 'mid');
  sheet.querySelector('[data-x="close"]').addEventListener('click', closeSheet);

  const body = sheet.querySelector('#markBody');
  const foot = sheet.querySelector('#markFoot');

  const paint = m => {
    if (m === 'read') {
      body.innerHTML =
        '<div class="mode-row">' +
        '<label class="mode"><input type="radio" name="rmode" value="star"' + (b.mode_read !== 'text' ? ' checked' : '') + '> 星级</label>' +
        '<label class="mode"><input type="radio" name="rmode" value="text"' + (b.mode_read === 'text' ? ' checked' : '') + '> 自定义</label>' +
        '</div>' +
        '<div class="stars-row" id="readStars">' + starBtns('r', b.rating || 0) + '</div>' +
        '<input class="input" id="readText" placeholder="写喜爱程度，如：非常喜欢" value="' + esc(b.read_text || '') + '"' + (b.mode_read === 'text' ? '' : ' hidden') + '>' +
        '<textarea class="input" id="review" rows="2" placeholder="评语（可选）">' + esc(b.review || '') + '</textarea>';
      foot.innerHTML =
        '<button class="btn btn-ghost btn-sm" data-x="clear">取消标记</button>' +
        '<button class="btn btn-success" data-x="save">保存「已读」</button>';
      bindStars('#readStars');
      $$('input[name="rmode"]').forEach(r => r.addEventListener('change', () => {
        const isStar = $('input[name="rmode"]:checked').value === 'star';
        $('#readStars').hidden = !isStar;
        $('#readText').hidden = isStar;
      }));
    } else {
      body.innerHTML =
        '<div class="mode-row">' +
        '<label class="mode"><input type="radio" name="wmode" value="level"' + (b.mode_want !== 'text' ? ' checked' : '') + '> 想读程度</label>' +
        '<label class="mode"><input type="radio" name="wmode" value="text"' + (b.mode_want === 'text' ? ' checked' : '') + '> 自定义</label>' +
        '</div>' +
        '<div class="stars-row" id="wantStars">' + starBtns('w', b.want_level || 0) + '</div>' +
        '<input class="input" id="wantText" placeholder="写想读的理由，如：朋友推荐" value="' + esc(b.want_text || '') + '"' + (b.mode_want === 'text' ? '' : ' hidden') + '>';
      foot.innerHTML =
        '<button class="btn btn-ghost btn-sm" data-x="clear">取消标记</button>' +
        '<button class="btn btn-warning" data-x="save">保存「想读」</button>';
      bindStars('#wantStars');
      $$('input[name="wmode"]').forEach(r => r.addEventListener('change', () => {
        const isStar = $('input[name="wmode"]:checked').value === 'level';
        $('#wantStars').hidden = !isStar;
        $('#wantText').hidden = isStar;
      }));
    }
  };

  foot.addEventListener('click', async e => {
    const el = e.target.closest('[data-x]');
    if (!el) return;
    const x = el.dataset.x;
    if (x === 'clear') {
      if (!confirm('取消这本书的标记？分类和简介会保留。')) return;
      b.status = ''; b.rating = 0; b.read_text = ''; b.review = '';
      b.want_level = 0; b.want_text = '';
      await idbPut('books', b);
      toast('已取消标记');
      closeSheet();
      render();
      return;
    }
    if (x === 'save') {
      const mode = body.querySelector('#readStars') ? sheet.querySelector('input[name="rmode"]:checked').value
        : sheet.querySelector('input[name="wmode"]:checked').value;
      if (body.querySelector('#readStars')) {
        b.status = 'read';
        b.mode_read = mode;
        b.rating = mode === 'star' ? starVal('r') : 0;
        b.read_text = mode === 'text' ? $('#readText').value.trim() : '';
        b.review = $('#review').value.trim();
      } else {
        b.status = 'want';
        b.mode_want = mode;
        b.want_level = mode === 'level' ? starVal('w') : 0;
        b.want_text = mode === 'text' ? $('#wantText').value.trim() : '';
      }
      await idbPut('books', b);
      toast(b.status === 'read' ? '已标记为已读' : '已标记为想读');
      closeSheet();
      render();
    }
  });

  sheet.querySelector('#markSeg').addEventListener('click', e => {
    const btn = e.target.closest('[data-m]');
    if (!btn) return;
    $$('#markSeg button').forEach(x => x.classList.toggle('on', x === btn));
    paint(btn.dataset.m);
  });

  paint(which);
}

function bindStars(sel) {
  const row = $(sel);
  row.querySelectorAll('.star-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const prefix = row.id === 'readStars' ? 'r' : 'w';
      const v = parseInt(btn.dataset.v, 10);
      const cur = starVal(prefix);
      const next = cur === v ? 0 : v;
      $('#star-' + prefix).value = next;
      row.querySelectorAll('.star-btn').forEach(x => {
        const on = parseInt(x.dataset.v, 10) <= next;
        x.classList.toggle('on', on);
        x.textContent = on ? '★' : '☆';
      });
    });
  });
}
function starVal(prefix) {
  const el = $('#star-' + prefix);
  const v = el ? parseInt(el.value || '0', 10) : 0;
  return v >= 1 && v <= 5 ? v : 0;
}

/* ============================================================
 * 导入
 * ============================================================ */
const fileInput = $('#fileInput');
const zipInput = $('#zipInput');

function pickFiles() { fileInput.value = ''; fileInput.click(); }
function pickZip() { zipInput.value = ''; zipInput.click(); }

fileInput.addEventListener('change', async () => {
  const files = Array.from(fileInput.files || []).filter(f => /\.epub$/i.test(f.name));
  fileInput.value = '';
  if (!files.length) { toast('没有选中 epub 文件'); return; }
  askCategory(files);
});

zipInput.addEventListener('change', async () => {
  const f = (zipInput.files || [])[0];
  zipInput.value = '';
  if (!f) return;
  importZipFolder(f);
});

/* ---- 导入前选择分类 ---- */
function askCategory(files) {
  const existing = Object.keys(categorySections()).filter(c => c !== UNCAT);
  const chips = existing.map(c => '<button class="chip" data-c="' + esc(c) + '">' + esc(c) + '</button>').join('');
  const html =
    '<div class="sh-head"><div class="sh-title"><h2>导入 ' + files.length + ' 本书</h2>' +
    '<div class="sub">统一放进哪个分类？（之后也能单独改）</div></div>' +
    '<button class="icon-btn" data-x="close">✕</button></div>' +
    '<div class="sh-body">' +
    '<div class="chips">' +
    '<button class="chip on" data-c="' + UNCAT + '">' + UNCAT + '</button>' + chips +
    '</div>' +
    '<input class="input" id="newCatInput" placeholder="或输入新分类名，如：科幻小说">' +
    '</div>' +
    '<div class="sh-foot">' +
    '<button class="btn btn-ghost btn-sm" data-x="close">取消</button>' +
    '<button class="btn btn-primary" data-x="go">开始导入</button>' +
    '</div>';
  const sheet = openSheet(html, 'mid');
  let chosen = UNCAT;
  const input = sheet.querySelector('#newCatInput');

  sheet.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip) {
      chosen = chip.dataset.c;
      input.value = '';
      sheet.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === chip));
    }
  });
  input.addEventListener('input', () => {
    if (input.value.trim()) sheet.querySelectorAll('.chip').forEach(c => c.classList.remove('on'));
  });

  sheet.querySelectorAll('[data-x="close"]').forEach(btn => btn.addEventListener('click', closeSheet));
  sheet.querySelector('[data-x="go"]').addEventListener('click', () => {
    const c = input.value.trim() || chosen || UNCAT;
    runImport(files, c);
  });
}

async function ensureCat(name) {
  if (!name || name === UNCAT) return;
  if (state.cats.indexOf(name) >= 0) return;
  await idbPut('cats', { name: name });
  state.cats.push(name);
}

/* ---- 逐本导入（含进度） ---- */
async function runImport(files, category, onEach) {
  if (typeof category === 'string') await ensureCat(category);
  const total = files.length;
  let ok = 0, noCover = 0, failed = [];

  const progress = (i, name) => {
    const sheet = $('#sheet');
    if (sheet.hidden) return;
    const bar = sheet.querySelector('#progText');
    if (bar) bar.textContent = '正在导入 ' + i + '/' + total + '：' + name;
    const fill = sheet.querySelector('#progFill');
    if (fill) fill.style.width = Math.round((i / total) * 100) + '%';
  };

  if (!$('#sheet').hidden) {
    openSheet(
      '<div class="sh-head"><div class="sh-title"><h2>正在导入</h2>' +
      '<div class="sub">请保持页面打开，别切走</div></div></div>' +
      '<div class="sh-body">' +
      '<div class="prog"><div class="prog-fill" id="progFill" style="width:0%"></div></div>' +
      '<p class="small muted" id="progText">准备中…</p>' +
      '</div>', 'mid');
  }

  for (let i = 0; i < total; i++) {
    const f = files[i];
    progress(i, f.name);
    try {
      const buf = await f.arrayBuffer();
      const cat = typeof category === 'function' ? category(f) : category;
      const r = await addBookFromBuffer(f.name, buf, cat);
      if (!r.coverSaved) noCover++;
      ok++;
    } catch (e) {
      failed.push(f.name + '：' + e.message);
      console.error(e);
    }
    if (onEach) onEach(i + 1, total);
  }

  await loadAll();
  const msg = '导入完成 ' + ok + ' 本' + (noCover ? '（' + noCover + ' 本未识别到封面）' : '') +
    (failed.length ? '，失败 ' + failed.length + ' 本' : '');
  openSheet(
    '<div class="sh-head"><div class="sh-title"><h2>导入完成</h2>' +
    '<div class="sub">' + esc(msg) + '</div></div>' +
    '<button class="icon-btn" data-x="close">✕</button></div>' +
    '<div class="sh-body">' +
    (noCover ? '<p class="small muted">没识别到封面的书会显示占位图，不影响看简介和标记。通常是这本书本身没带封面图。</p>' : '') +
    (failed.length ? '<p class="small danger">' + failed.slice(0, 5).map(esc).join('<br>') + '</p>' : '') +
    '</div>' +
    '<div class="sh-foot"><button class="btn btn-primary btn-block" data-x="close">好</button></div>', 'mid');
  $('#sheet').querySelectorAll('[data-x="close"]').forEach(b => b.addEventListener('click', closeSheet));
  return { ok, noCover, failed };
}

async function addBookFromBuffer(name, buf, category) {
  const r = await EpubUtil.parseEpub(buf);
  const id = uid();
  const title = (r.meta.title || name.replace(/\.epub$/i, '')).trim();
  const book = {
    id: id,
    name: name,
    title: title,
    author: r.meta.creator || '',
    category: category || UNCAT,
    intro: (r.meta.description || '').slice(0, 3000),
    status: '',
    mode_read: 'star', rating: 0, read_text: '', review: '',
    mode_want: 'level', want_level: 0, want_text: '',
    added_at: new Date().toISOString(),
  };
  await idbPut('books', book);
  let coverSaved = false;
  if (r.cover && r.cover.data && r.cover.data.length) {
    try {
      await idbPut('covers', { id: id, blob: new Blob([r.cover.data], { type: r.cover.mime }) });
      coverSaved = true;
    } catch (e) { console.warn('封面保存失败', e); }
  }
  return { book: book, coverSaved: coverSaved };
}

/* ---- 文件夹压缩包导入 ---- */
async function importZipFolder(file) {
  let zipInfo;
  try {
    const buf = await file.arrayBuffer();
    zipInfo = EpubUtil.listEpubs(buf);
    var zipBuf = buf;
  } catch (e) {
    toast('打不开这个 zip：' + e.message);
    return;
  }
  const names = zipInfo.names;
  if (!names.length) { toast('这个压缩包里没有 epub 文件'); return; }

  // 若所有条目都在同一个根目录下（如 我的书架/…），先剥掉这一层
  const firsts = new Set(names.map(n => n.split('/')[0]));
  const multiLevel = names.every(n => n.split('/').length >= 2);
  const root = (firsts.size === 1 && multiLevel) ? names[0].split('/')[0] + '/' : '';

  const catOf = name => {
    const p = root && name.indexOf(root) === 0 ? name.slice(root.length) : name;
    const segs = p.split('/');
    return segs.length >= 2 ? segs[0] : UNCAT;
  };

  const files = [];
  for (const n of names) {
    const e = zipInfo.zip.map[n];
    try {
      const data = await EpubUtil.readEntry(zipInfo.zip, e);
      const base = n.split('/').pop();
      files.push({
        name: base,
        _cat: catOf(n),
        arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      });
    } catch (err) {
      console.warn('读取失败', n, err);
    }
  }
  if (!files.length) { toast('压缩包里的 epub 都读不出来'); return; }

  // 先建好所有分类
  const uniq = Array.from(new Set(files.map(f => f._cat)));
  for (const c of uniq) await ensureCat(c);

  await runImport(files, f => f._cat);
}

/* ============================================================
 * 分类管理
 * ============================================================ */
async function newCategory() {
  const name = prompt('新分类名称：');
  if (!name || !name.trim()) return;
  const c = name.trim();
  if (c === UNCAT) { toast('这个名字不可用'); return; }
  if (state.cats.indexOf(c) >= 0) { toast('分类「' + c + '」已存在'); return; }
  await ensureCat(c);
  toast('分类「' + c + '」已创建');
  renderCurrent();
}

async function renameCategory(oldName) {
  const name = prompt('把「' + oldName + '」改名为：', oldName);
  if (!name || !name.trim() || name.trim() === oldName) return;
  const c = name.trim();
  await idbPut('cats', { name: c });
  await idbDel('cats', oldName);
  for (const b of state.books) {
    if ((b.category || UNCAT) === oldName) { b.category = c; await idbPut('books', b); }
  }
  state.cats = state.cats.map(x => (x === oldName ? c : x));
  toast('已重命名');
  render();
}

async function deleteCategory(name) {
  if (!confirm('删除分类「' + name + '」？\n里面的书会移到「未分类」，书本身不会丢。')) return;
  await idbDel('cats', name);
  for (const b of state.books) {
    if ((b.category || UNCAT) === name) { b.category = UNCAT; await idbPut('books', b); }
  }
  state.cats = state.cats.filter(x => x !== name);
  toast('已删除，书移到未分类');
  render();
}

/* ============================================================
 * 备份 / 恢复
 * ============================================================ */
function base64FromBlob(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

async function exportBackup() {
  try {
    toast('正在打包备份…', 8000);
    const covers = await idbAll('covers');
    const coverData = {};
    for (const c of covers) {
      try { coverData[c.id] = await base64FromBlob(c.blob); } catch (e) { /* 忽略 */ }
    }
    const payload = {
      app: 'epub-shelf-mobile', version: 3,
      books: state.books, cats: state.cats, covers: coverData,
      exported_at: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '书架备份-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('备份已导出');
  } catch (e) {
    toast('导出失败：' + e.message);
  }
}

const backupInput = document.createElement('input');
backupInput.type = 'file';
backupInput.accept = '.json,application/json';
backupInput.style.display = 'none';
backupInput.addEventListener('change', async () => {
  const f = backupInput.files[0];
  backupInput.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !Array.isArray(data.books)) { toast('不是有效的备份文件'); return; }
    for (const b of data.books) {
      if (b && b.id) {
        await idbPut('books', b);
        if (data.covers && data.covers[b.id]) {
          const bin = atob(data.covers[b.id]);
          const u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          await idbPut('covers', { id: b.id, blob: new Blob([u8]) });
        }
      }
    }
    if (Array.isArray(data.cats)) {
      for (const c of data.cats) if (c && c !== UNCAT) await idbPut('cats', { name: c });
    }
    await loadAll();
    toast('已恢复 ' + data.books.length + ' 本');
  } catch (e) {
    toast('恢复失败：' + e.message);
  }
});
document.body.appendChild(backupInput);

/* ============================================================
 * 密码设置（从菜单进入）
 * ============================================================ */
function openPasswordPanel() {
  const cfg = getLock();
  const on = !!(cfg && cfg.hash);
  const html =
    '<div class="sh-head"><div class="sh-title"><h2>🔒 访问密码</h2>' +
    '<div class="sub">' + (on ? '当前：已启用 · 离开 ' + (cfg.autoLock || 0) + ' 分钟后自动上锁' : '当前：未设置') + '</div></div>' +
    '<button class="icon-btn" data-x="close">✕</button></div>' +
    '<div class="sh-body">' +
    '<p class="small muted">密码只保存在这台手机的浏览器里，用于防止别人随手打开你的书架。' +
    '注意：网址本身是公开的，书和数据只存在你手机的浏览器中。</p>' +
    (on
      ? '<input class="input" id="pwdOld" type="password" placeholder="当前密码">' +
        '<input class="input" id="pwdNew" type="password" placeholder="新密码（至少 4 位）">' +
        '<input class="input" id="pwdNew2" type="password" placeholder="再输一次新密码">' +
        '<div class="field-row"><label class="muted small">自动上锁</label>' +
        '<select class="select" id="autoSel">' +
        [1, 5, 15, 30, 0].map(m => '<option value="' + m + '"' +
          ((cfg.autoLock || 0) === m ? ' selected' : '') + '>' +
          (m ? '离开 ' + m + ' 分钟后' : '不自动上锁') + '</option>').join('') +
        '</select></div>'
      : '<p class="small">还没有设置密码。</p>') +
    '<div class="gate-err" id="pwdErr"></div>' +
    '</div>' +
    '<div class="sh-foot">' +
    (on ? '<button class="btn btn-danger-outline btn-sm" data-x="remove">关闭密码</button>' +
          '<button class="btn btn-primary btn-sm" data-x="change">保存修改</button>'
        : '<button class="btn btn-primary" data-x="set">设置密码</button>') +
    '</div>';
  const sheet = openSheet(html, 'mid');
  sheet.querySelector('[data-x="close"]').addEventListener('click', closeSheet);
  const err = m => { const el = sheet.querySelector('#pwdErr'); if (el) el.textContent = m; };

  if (!on) {
    // 直接走设置流程
    closeSheet();
    showGate('setup');
    return;
  }
  sheet.querySelector('[data-x="remove"]').addEventListener('click', () => {
    if (!confirm('关闭密码后，打开书架不再需要输入密码。确定吗？')) return;
    setLock(null);
    sessionStorage.removeItem(SESSION_KEY);
    toast('已关闭密码');
    closeSheet();
  });
  sheet.querySelector('[data-x="change"]').addEventListener('click', async () => {
    const oldP = sheet.querySelector('#pwdOld').value;
    const n1 = sheet.querySelector('#pwdNew').value;
    const n2 = sheet.querySelector('#pwdNew2').value;
    const auto = parseInt(sheet.querySelector('#autoSel').value, 10);
    if (oldP && oldP.length) {
      const h = await hashPassword(oldP, cfg.salt);
      if (h !== cfg.hash) return err('当前密码不对');
    }
    if (n1 || n2) {
      if (n1.length < 4) return err('新密码至少 4 位');
      if (n1 !== n2) return err('两次新密码不一致');
      const salt = uid() + Math.random().toString(16).slice(2);
      setLock({ salt: salt, hash: await hashPassword(n1, salt), autoLock: auto, hint: '' });
      markUnlocked();
      toast('密码已更新');
    } else {
      setLock(Object.assign({}, cfg, { autoLock: auto }));
      toast('已保存');
    }
    closeSheet();
  });
}

/* ============================================================
 * 菜单
 * ============================================================ */
$('#btnImport').addEventListener('click', () => { $('#moreSheet').hidden = false; });
$('#btnMore').addEventListener('click', () => { $('#moreSheet').hidden = false; });
$$('#moreSheet [data-act]').forEach(btn => {
  btn.addEventListener('click', () => {
    $('#moreSheet').hidden = true;
    const act = btn.dataset.act;
    if (act === 'import') pickFiles();
    else if (act === 'zip') pickZip();
    else if (act === 'addCat') newCategory();
    else if (act === 'export') exportBackup();
    else if (act === 'importBackup') backupInput.click();
    else if (act === 'password') openPasswordPanel();
    else if (act === 'lock') lockNow();
    else if (act === 'help') openHelp();
    else if (act === 'close') { /* 关闭 */ }
  });
});
$('#moreMask').addEventListener('click', () => { $('#moreSheet').hidden = true; });

function openHelp() {
  openSheet(
    '<div class="sh-head"><div class="sh-title"><h2>怎么用</h2>' +
    '<div class="sub">iPhone / 安卓通用</div></div>' +
    '<button class="icon-btn" data-x="close">✕</button></div>' +
    '<div class="sh-body help">' +
    '<h4>1. 把 epub 放进手机</h4>' +
    '<p>用「文件」App、iCloud 云盘、微信/QQ 的「用其他应用打开」都可以，存到「文件」里最方便。</p>' +
    '<h4>2. 导入</h4>' +
    '<p>点「＋ 导入」→「导入 epub 文件」，可一次多选；选完会让你给这批书选一个分类。</p>' +
    '<h4>3. 按文件夹自动分类（iPhone 也行）</h4>' +
    '<p>在「文件」App 里长按装书的文件夹 →「压缩」，得到一个 zip；然后「＋ 导入」→「导入文件夹压缩包」。' +
    '它会读里面的每个子文件夹，按文件夹名自动建分类（和电脑版规则一致：先看文件夹，再看书）。</p>' +
    '<h4>4. 看简介 / 标记</h4>' +
    '<p>每本书下面有「📖 简介」和「✍️ 标记」两个按钮。简介默认只占半屏，想仔细看就点右上角 ⤢ 放大。' +
    '点封面是「快速查看」，不占屏，扫一眼就走。</p>' +
    '<h4>5. 数据在哪</h4>' +
    '<p>全部存在这台手机的浏览器里，不上传任何服务器。换手机或清浏览器数据会清空，' +
    '记得在菜单里「导出备份」，新手机上再「恢复备份」。</p>' +
    '</div>' +
    '<div class="sh-foot"><button class="btn btn-primary btn-block" data-x="close">知道了</button></div>',
    'full');
  $('#sheet').querySelectorAll('[data-x="close"]').forEach(b => b.addEventListener('click', closeSheet));
}

/* ============================================================
 * 全局点击代理
 * ============================================================ */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const card = el.closest('.book');
  const id = card && card.dataset.id;
  switch (act) {
    case 'peek': if (id) openPeek(id); break;
    case 'intro': if (id) openIntro(id); break;
    case 'mark': if (id) openMark(id); break;
    case 'openImport': $('#moreSheet').hidden = false; break;
    case 'newCat': newCategory(); break;
    case 'renameCat': renameCategory(el.dataset.name); break;
    case 'delCat': deleteCategory(el.dataset.name); break;
  }
});

/* ============================================================
 * 启动
 * ============================================================ */
async function boot() {
  try {
    await loadAll();
  } catch (e) {
    toast('初始化失败：' + e.message);
  }
}

function start() {
  const cfg = getLock();
  if (cfg && cfg.hash) {
    if (isUnlocked()) boot();
    else showGate('unlock');
  } else if (!cfg || !cfg.skipped) {
    showGate('setup');
  } else {
    boot();
  }
}

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// 便于排查的调试入口
window.ShelfApp = {
  state: state, loadAll: loadAll, openPeek: openPeek, openIntro: openIntro, openMark: openMark,
  addBookFromBuffer: addBookFromBuffer, runImport: runImport, importZipFolder: importZipFolder,
  render: render, renderCurrent: renderCurrent, sha256HexJs: sha256HexJs, boot: boot,
};

start();
