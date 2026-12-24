/* epub.js v3 —— epub 解析 / 封面提取（纯 JS 解压，不依赖浏览器 API） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EpubUtil = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ================= ZIP 基础 ================= */
  const SIG_EOCD = 0x06054b50;
  const SIG_CEN = 0x02014b50;
  const SIG_LOC = 0x04034b50;

  const u16 = (u8, o) => u8[o] | (u8[o + 1] << 8);
  const u32 = (u8, o) =>
    (u8[o] | (u8[o + 1] << 8) | (u8[o + 2] << 16) | (u8[o + 3] << 24)) >>> 0;

  function readText(u8) {
    try { return new TextDecoder('utf-8').decode(u8); }
    catch (e) {
      let s = '';
      for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
      return s;
    }
  }

  // zip 内文件名：有 UTF-8 标志直接用；否则依次尝试 UTF-8 / GBK
  function readName(bytes, utf8Flag) {
    if (utf8Flag) return readText(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) {
      try { return new TextDecoder('gbk').decode(bytes); }
      catch (e2) { return readText(bytes); }
    }
  }

  function findEOCD(u8) {
    const min = Math.max(0, u8.length - 66000);
    for (let i = u8.length - 22; i >= min; i--) {
      if (u32(u8, i) === SIG_EOCD) return i;
    }
    return -1;
  }

  /* ================= 纯 JS Inflate（raw deflate） ================= */
  const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function buildHuff(lengths, n) {
    const count = new Uint16Array(16);
    for (let i = 0; i < n; i++) count[lengths[i]]++;
    const symbol = new Uint16Array(n);
    if (count[0] === n) return { count: count, symbol: symbol, empty: true };
    let left = 1;
    for (let len = 1; len <= 15; len++) {
      left = (left << 1) - count[len];
      if (left < 0) throw new Error('压缩数据损坏（霍夫曼表非法）');
    }
    const offs = new Uint16Array(16);
    for (let len = 1; len < 15; len++) offs[len + 1] = offs[len] + count[len];
    for (let i = 0; i < n; i++) if (lengths[i]) symbol[offs[lengths[i]]++] = i;
    return { count: count, symbol: symbol, empty: false };
  }

  function fixedTables() {
    const lit = new Uint8Array(288);
    let i = 0;
    for (; i < 144; i++) lit[i] = 8;
    for (; i < 256; i++) lit[i] = 9;
    for (; i < 280; i++) lit[i] = 7;
    for (; i < 288; i++) lit[i] = 8;
    const dist = new Uint8Array(30);
    for (i = 0; i < 30; i++) dist[i] = 5;
    return { lit: buildHuff(lit, 288), dist: buildHuff(dist, 30) };
  }
  let FIXED = null;

  function inflateRawJs(input, hint) {
    let out = new Uint8Array(Math.max(1024, hint || input.length * 5));
    let outLen = 0;
    let pos = 0, bitBuf = 0, bitCnt = 0;

    function ensure(n) {
      if (outLen + n <= out.length) return;
      let size = out.length * 2;
      while (size < outLen + n) size *= 2;
      const no = new Uint8Array(size);
      no.set(out.subarray(0, outLen));
      out = no;
    }
    function need(n) {
      while (bitCnt < n) {
        if (pos >= input.length) throw new Error('压缩数据意外结束');
        bitBuf |= input[pos++] << bitCnt;
        bitCnt += 8;
      }
    }
    function bits(n) {
      if (!n) return 0;
      need(n);
      const v = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCnt -= n;
      return v;
    }
    function decodeSym(h) {
      if (h.empty) throw new Error('压缩数据损坏（空霍夫曼表）');
      let code = 0, first = 0, index = 0;
      for (let len = 1; len <= 15; len++) {
        code |= bits(1);
        const count = h.count[len];
        if (code - count < first) return h.symbol[index + (code - first)];
        index += count;
        first = (first + count) << 1;
        code <<= 1;
      }
      throw new Error('压缩数据损坏（霍夫曼解码失败）');
    }

    let last = 0;
    while (!last) {
      last = bits(1);
      const type = bits(2);

      if (type === 0) {
        // 未压缩块：丢弃到字节边界
        bitBuf = 0; bitCnt = 0;
        const len = input[pos] | (input[pos + 1] << 8);
        const nlen = input[pos + 2] | (input[pos + 3] << 8);
        pos += 4;
        if ((len ^ 0xffff) !== nlen) throw new Error('压缩数据损坏（块长度校验失败）');
        ensure(len);
        out.set(input.subarray(pos, pos + len), outLen);
        outLen += len; pos += len;
        continue;
      }

      let litH, distH;
      if (type === 1) {
        if (!FIXED) FIXED = fixedTables();
        litH = FIXED.lit; distH = FIXED.dist;
      } else if (type === 2) {
        const hlit = bits(5) + 257;
        const hdist = bits(5) + 1;
        const hclen = bits(4) + 4;
        const clLens = new Uint8Array(19);
        for (let i = 0; i < hclen; i++) clLens[CLEN_ORDER[i]] = bits(3);
        const clH = buildHuff(clLens, 19);
        const lens = new Uint8Array(hlit + hdist);
        let i = 0;
        while (i < lens.length) {
          const sym = decodeSym(clH);
          if (sym < 16) lens[i++] = sym;
          else if (sym === 16) {
            if (!i) throw new Error('压缩数据损坏（重复码无前值）');
            const prev = lens[i - 1];
            let rep = 3 + bits(2);
            while (rep-- > 0 && i < lens.length) lens[i++] = prev;
          } else if (sym === 17) {
            let rep = 3 + bits(3);
            while (rep-- > 0 && i < lens.length) lens[i++] = 0;
          } else {
            let rep = 11 + bits(7);
            while (rep-- > 0 && i < lens.length) lens[i++] = 0;
          }
        }
        litH = buildHuff(lens.subarray(0, hlit), hlit);
        distH = buildHuff(lens.subarray(hlit), hdist);
      } else {
        throw new Error('压缩数据损坏（未知块类型）');
      }

      for (;;) {
        const sym = decodeSym(litH);
        if (sym < 256) { ensure(1); out[outLen++] = sym; continue; }
        if (sym === 256) break;
        const li = sym - 257;
        if (li >= LEN_BASE.length) throw new Error('压缩数据损坏（长度码越界）');
        const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
        const di = decodeSym(distH);
        if (di >= DIST_BASE.length) throw new Error('压缩数据损坏（距离码越界）');
        const dist = DIST_BASE[di] + bits(DIST_EXTRA[di]);
        if (dist > outLen) throw new Error('压缩数据损坏（回引距离越界）');
        ensure(len);
        for (let k = 0; k < len; k++) { out[outLen] = out[outLen - dist]; outLen++; }
      }
    }
    return out.subarray(0, outLen);
  }

  /* 优先用浏览器原生解压；失败 / 不存在则回退纯 JS（覆盖 iOS 16.4 以下） */
  async function inflate(data, method, hint) {
    if (method === 0) return data;
    if (method !== 8) throw new Error('不支持的压缩方式 ' + method);
    if (typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([data]).stream().pipeThrough(ds);
        const ab = await new Response(stream).arrayBuffer();
        return new Uint8Array(ab);
      } catch (e) { /* 落到纯 JS */ }
    }
    return inflateRawJs(data, hint);
  }

  /* ================= 打开 zip / epub ================= */
  function openZip(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const eocd = findEOCD(u8);
    if (eocd < 0) throw new Error('不是有效的 zip / epub 文件');
    const count = u16(u8, eocd + 10);
    const cdOff = u32(u8, eocd + 16);
    if (cdOff === 0xffffffff) throw new Error('暂不支持 zip64 格式');

    const entries = [];
    const map = Object.create(null);
    const lowerMap = Object.create(null);
    let p = cdOff;
    for (let i = 0; i < count; i++) {
      if (p + 46 > u8.length || u32(u8, p) !== SIG_CEN) break;
      const flags = u16(u8, p + 8);
      const nameLen = u16(u8, p + 28);
      const extraLen = u16(u8, p + 30);
      const commentLen = u16(u8, p + 32);
      const name = readName(u8.subarray(p + 46, p + 46 + nameLen), !!(flags & 0x800));
      const e = {
        name: name,
        method: u16(u8, p + 10),
        compSize: u32(u8, p + 20),
        size: u32(u8, p + 24),
        localOffset: u32(u8, p + 42),
        isDir: /\/$/.test(name),
      };
      if (!e.isDir) {
        entries.push(e);
        map[name] = e;
        lowerMap[name.toLowerCase()] = e;
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return { u8: u8, entries: entries, map: map, lowerMap: lowerMap };
  }

  async function readEntry(zip, e) {
    const u8 = zip.u8;
    const p = e.localOffset;
    if (u32(u8, p) !== SIG_LOC) throw new Error('zip 条目头损坏');
    const start = p + 30 + u16(u8, p + 26) + u16(u8, p + 28);
    const data = u8.subarray(start, start + e.compSize);
    if (e.method === 0) return data;
    return inflate(data, e.method, e.size);
  }

  // 按名字取条目（容忍大小写 / URL 编码 / 仅文件名匹配）
  function findEntry(zip, path) {
    if (!path) return null;
    let q = path.replace(/^\.?\//, '').split('#')[0];
    try { q = decodeURIComponent(q); } catch (e) { /* 保留原样 */ }
    if (zip.map[q]) return zip.map[q];
    if (zip.lowerMap[q.toLowerCase()]) return zip.lowerMap[q.toLowerCase()];
    const base = q.split('/').pop().toLowerCase();
    for (const e of zip.entries) {
      if (e.name.toLowerCase().split('/').pop() === base) return e;
    }
    return null;
  }

  async function unzip(buf) {
    const zip = openZip(buf);
    const out = {};
    for (const e of zip.entries) {
      try { out[e.name] = await readEntry(zip, e); } catch (err) { /* 跳过坏条目 */ }
    }
    return out;
  }

  /* ================= 轻量 XML 解析 ================= */
  const attr = (text, name) => {
    const m = text.match(new RegExp('\\b' + name + '\\s*=\\s*["\']([^"\']*)["\']', 'i'));
    return m ? m[1] : null;
  };

  function findRootfile(containerText) {
    const re = /<rootfile[^>]*>/gi;
    let m;
    while ((m = re.exec(containerText)) !== null) {
      const fp = attr(m[0], 'full-path');
      if (fp) return fp;
    }
    return null;
  }

  function findOpfItems(opfText) {
    const items = [];
    const re = /<item\b[^>]*>/gi;
    let m;
    while ((m = re.exec(opfText)) !== null) {
      items.push({
        id: attr(m[0], 'id') || '',
        href: attr(m[0], 'href') || '',
        mediaType: (attr(m[0], 'media-type') || '').toLowerCase(),
        properties: (attr(m[0], 'properties') || '').toLowerCase(),
      });
    }
    return items;
  }

  function findCoverMetaId(opfText) {
    const re = /<meta\b[^>]*>/gi;
    let m;
    while ((m = re.exec(opfText)) !== null) {
      if ((attr(m[0], 'name') || '').toLowerCase() === 'cover') return attr(m[0], 'content');
    }
    return null;
  }

  function findGuideCoverHref(opfText) {
    const re = /<reference\b[^>]*>/gi;
    let m;
    while ((m = re.exec(opfText)) !== null) {
      if ((attr(m[0], 'type') || '').toLowerCase() === 'cover') return attr(m[0], 'href');
    }
    return null;
  }

  function resolvePath(base, href) {
    if (!href) return null;
    let h = href.split('#')[0].trim();
    if (!h) return null;
    try { h = decodeURIComponent(h); } catch (e) { /* 保留原样 */ }
    const segs = (base ? base.split('/').filter(Boolean) : []).concat(h.split('/'));
    const out = [];
    for (const seg of segs) {
      if (seg === '..') out.pop();
      else if (seg && seg !== '.') out.push(seg);
    }
    return out.join('/');
  }

  // 从 xhtml/html 里找第一张图片
  function findImgSrc(htmlText) {
    let m = htmlText.match(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
    if (m) return m[1];
    m = htmlText.match(/<image\b[^>]*\b(?:xlink:)?href\s*=\s*["']([^"']+)["']/i);
    if (m) return m[1];
    return null;
  }

  const COVER_BASE_NAMES = {
    cover: 1, frontcover: 1, 'front-cover': 1, 'front_cover': 1, bookcover: 1,
    'book-cover': 1, 'book_cover': 1, 封面: 1, cov: 1, capa: 1, 'titlepage': 1,
  };

  function baseOfName(name) {
    return name.split('/').pop()
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[_ ]/g, '-');
  }

  function looksLikeCover(name) {
    const b = baseOfName(name);
    return b in COVER_BASE_NAMES || b.indexOf('cover') === 0 || b.indexOf('封面') === 0;
  }

  const IMG_EXT = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp'];

  function mimeOf(name) {
    const n = name.toLowerCase();
    if (/\.jpe?g$/.test(n)) return 'image/jpeg';
    if (/\.png$/.test(n)) return 'image/png';
    if (/\.gif$/.test(n)) return 'image/gif';
    if (/\.webp$/.test(n)) return 'image/webp';
    if (/\.svg$/.test(n)) return 'image/svg+xml';
    if (/\.bmp$/.test(n)) return 'image/bmp';
    return 'image/jpeg';
  }

  function cleanHtml(s) {
    if (!s) return '';
    let t = s;
    try {
      t = new DOMParser().parseFromString('<div>' + s + '</div>', 'text/html').body.textContent || s;
    } catch (e) {
      t = s.replace(/<[^>]+>/g, ' ');
    }
    return t.replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  function pickTag(opfText, tag) {
    const re = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>', 'i');
    const m = opfText.match(re);
    return m ? cleanHtml(m[1]) : '';
  }

  function decodeXmlEntities(s) {
    return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }

  /* ================= 解析入口 ================= */
  async function parseEpub(buf) {
    const zip = openZip(buf);
    const result = { meta: { title: '', creator: '', description: '' }, cover: null };

    let opfEntry = null;
    const cont = findEntry(zip, 'META-INF/container.xml');
    if (cont) {
      const opfPath = findRootfile(readText(await readEntry(zip, cont)));
      if (opfPath) opfEntry = findEntry(zip, opfPath);
    }
    if (!opfEntry) {
      opfEntry = zip.entries.find(e => /\.opf$/i.test(e.name)) || null;
    }

    let opfText = '';
    let base = '';
    if (opfEntry) {
      opfText = readText(await readEntry(zip, opfEntry));
      base = opfEntry.name.includes('/') ? opfEntry.name.slice(0, opfEntry.name.lastIndexOf('/')) : '';
      result.meta.title = decodeXmlEntities(pickTag(opfText, 'dc:title') || pickTag(opfText, 'title'));
      result.meta.creator = decodeXmlEntities(pickTag(opfText, 'dc:creator') || pickTag(opfText, 'creator'));
      result.meta.description = decodeXmlEntities(pickTag(opfText, 'dc:description') || pickTag(opfText, 'description'));
    }

    const items = opfText ? findOpfItems(opfText) : [];
    const asCover = (entry, name) => ({ name: name, mime: mimeOf(name), data: entry });

    async function coverFromXhtml(path) {
      const e = findEntry(zip, path);
      if (!e) return null;
      let html;
      try { html = readText(await readEntry(zip, e)); } catch (err) { return null; }
      const src = findImgSrc(html);
      if (!src) return null;
      const p = resolvePath(path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '', src);
      const imgEntry = findEntry(zip, p);
      if (!imgEntry) return null;
      try {
        const d = await readEntry(zip, imgEntry);
        return asCover(d, imgEntry.name);
      } catch (err) { return null; }
    }

    async function readCoverAt(href) {
      const p = resolvePath(base, href);
      const e = findEntry(zip, p);
      if (!e) return null;
      if (/\.(x?html?)$/i.test(e.name)) return coverFromXhtml(e.name);
      try {
        const d = await readEntry(zip, e);
        return asCover(d, e.name);
      } catch (err) { return null; }
    }

    /* 1) EPUB3 properties="cover-image" */
    for (const it of items) {
      if (it.properties.split(/\s+/).indexOf('cover-image') >= 0) {
        const c = await readCoverAt(it.href);
        if (c) { result.cover = c; return result; }
      }
    }
    /* 2) meta name="cover" → id */
    const cid = opfText ? findCoverMetaId(opfText) : null;
    if (cid) {
      for (const it of items) {
        if (it.id === cid) {
          const c = await readCoverAt(it.href);
          if (c) { result.cover = c; return result; }
        }
      }
    }
    /* 3) guide reference type="cover" */
    const gh = opfText ? findGuideCoverHref(opfText) : null;
    if (gh) {
      const c = await readCoverAt(gh);
      if (c) { result.cover = c; return result; }
    }
    /* 4) 清单里 id/href 含 cover 的图片 */
    for (const it of items) {
      if (it.mediaType.indexOf('image/') === 0 &&
          (/cover/i.test(it.id) || /cover/i.test(it.href))) {
        const c = await readCoverAt(it.href);
        if (c) { result.cover = c; return result; }
      }
    }
    /* 5) 文件名像封面（比“清单第一张图”更可信） */
    const coverish = zip.entries
      .filter(e => looksLikeCover(e.name) && IMG_EXT.some(x => e.name.toLowerCase().endsWith(x)))
      .sort((a, b) => (a.name.split('/').length - b.name.split('/').length) ||
        (a.name < b.name ? -1 : 1));
    for (const e of coverish) {
      try { result.cover = asCover(await readEntry(zip, e), e.name); return result; }
      catch (err) { /* 继续 */ }
    }
    /* 6) 清单第一张图片 */
    for (const it of items) {
      if (it.mediaType.indexOf('image/') === 0) {
        const c = await readCoverAt(it.href);
        if (c) { result.cover = c; return result; }
      }
    }
    /* 7) cover*.xhtml 里的图 */
    const coverPages = zip.entries.filter(e => /\.(x?html?)$/i.test(e.name) && looksLikeCover(e.name));
    for (const e of coverPages) {
      const c = await coverFromXhtml(e.name);
      if (c) { result.cover = c; return result; }
    }
    /* 8) 任意图片兜底 */
    const imgs = zip.entries
      .filter(e => IMG_EXT.some(x => e.name.toLowerCase().endsWith(x)))
      .filter(e => !/^(META-INF)\//i.test(e.name))
      .sort((a, b) => (b.size || 0) - (a.size || 0));
    for (const e of imgs) {
      try {
        const d = await readEntry(zip, e);
        if (d && d.length > 1024) { result.cover = asCover(d, e.name); return result; }
      } catch (err) { /* 继续 */ }
    }
    return result;
  }

  async function extractCover(buf) {
    try {
      const r = await parseEpub(buf);
      return r.cover;
    } catch (e) { return null; }
  }

  /* ================= 文件夹压缩包：列出 epub 与目录 ================= */
  function listEpubs(buf) {
    const zip = openZip(buf);
    const files = [];
    for (const e of zip.entries) {
      if (/\.epub$/i.test(e.name) && !/^__MACOSX\//i.test(e.name) && !/\/\._/.test(e.name)) {
        files.push(e.name);
      }
    }
    return { zip: zip, names: files };
  }

  return {
    parseEpub: parseEpub,
    extractCover: extractCover,
    openZip: openZip,
    readEntry: readEntry,
    findEntry: findEntry,
    listEpubs: listEpubs,
    unzip: unzip,
    readText: readText,
    _inflateRawJs: inflateRawJs
  };
});
