// ════════════════════════════════════════════════════
//  ติดตามม้วนกระดาษไม่เคลื่อนไหว — idle.js
//  ต้นงวด  = จำนวนม้วนใน Stock วันสุดท้ายของเดือนก่อนหน้า
//  คงเหลือ = จำนวนม้วนใน Stock วันสุดท้ายของเดือนที่เลือก
//  ยอดใช้  = ต้นงวด − คงเหลือ
//  รอบติดตาม: ตามม้วนที่รับเข้า "ครึ่งปีที่จบไปแล้ว" ทั้งหมด (ก.ค.–ธ.ค. → ถึง มิ.ย. ปีเดียวกัน / ม.ค.–มิ.ย. → ถึง ธ.ค. ปีก่อน)
//  ที่มา: ตาราง stock_balance (roll_status = full / scrap / waiting)
// ════════════════════════════════════════════════════
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MON = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const MON_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const HALF = { 1: 'มกราคม - มิถุนายน', 2: 'กรกฎาคม - ธันวาคม' };
  const DAY = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const n0 = n => Number(n || 0).toLocaleString('en-US');

  // ---------- ชนิดม้วน / หมวดย่อย ----------
  const KINDS = {
    full: {
      name: 'ม้วนเต็ม', status: 'full', usedHead: 'ยอดใช้', secStyle: 'full',
      cats: [
        { k: 'gen', tbl: 'ม้วนทั่วไป', sub: 'กระดาษคงคลังที่ใช้กับลูกค้าทั่วไปที่เป็นคุณภาพ A , B , O', who: 'ม้วนกระดาษที่เป็นม้วนปกติ' },
        { k: 'cust', tbl: 'ม้วนลูกค้า', sub: 'กระดาษคงคลังที่ใช้กับลูกค้าเฉพาะรายที่เป็นคุณภาพ A , B', who: 'ม้วนกระดาษที่เป็นลูกค้าเฉพาะราย' }
      ],
      classify: r => (r._cust ? 'cust' : 'gen'),
      done: n => n > 0 ? `มีการนำม้วนกระดาษไปใช้ในการผลิต ${n} ม้วน` : 'ไม่มีการนำม้วนกระดาษไปใช้ในการผลิต'
    },
    scrap: {
      name: 'ม้วนเศษ', status: 'scrap', usedHead: 'ยอดใช้', secStyle: 'grp',
      cats: [
        { k: 'gen', tbl: 'ม้วนทั่วไป', sub: 'กระดาษลูกเศษ ม้วนทั่วไป' },
        { k: 'off', tbl: 'Offgrade', sub: 'กระดาษลูกเศษ Offgrade' },
        { k: 's3638', tbl: 'Size 36-38', sub: 'กระดาษลูกเศษ Size 36-38' }
      ],
      classify: r => (r._q === 'O' ? 'off' : (r._w >= 36 && r._w <= 38 ? 's3638' : 'gen')),
      done: n => n > 0 ? `มีการนำกระดาษไปใช้ในการผลิต ${n} ม้วน` : 'ไม่สามารถจัดงานเดินม้วนกระดาษรายการดังกล่าวได้'
    },
    waiting: {
      name: 'ม้วนรอกรอ', status: 'waiting', usedHead: 'กรอม้วน', secStyle: 'grp',
      cats: [
        { k: 'gen', tbl: 'ม้วนทั่วไป', sub: 'กระดาษรอกรอ - ทั่วไป' },
        { k: 'white', tbl: 'กระดาษขาว', sub: 'กระดาษรอกรอ - ขาว' }
      ],
      classify: r => (r._g.startsWith('KW') ? 'white' : 'gen'),   // KW, KWF = กระดาษขาว
      done: n => n > 0 ? `ดำเนินการกรอม้วนแล้ว ${n} ม้วน` : 'ไม่สามารถดำเนินการกรอม้วนได้'
    }
  };
  const KEYS = ['full', 'scrap', 'waiting'];

  // ---------- วันที่ ----------
  function parseBuy(v) {   // รองรับเลข Excel, yyyy-mm-dd, dd/mm/yyyy (ค.ศ./พ.ศ.)
    if (v == null || v === '') return null;
    const t = String(v).trim();
    if (/^\d{4,6}(\.\d+)?$/.test(t)) return Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * DAY;
    let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) { let y = +m[3]; if (y > 2400) y -= 543; return Date.UTC(y, +m[2] - 1, +m[1]); }
    m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(t); return isNaN(d) ? null : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }
  const isoOf = ts => { const d = new Date(ts); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
  const thDMY = ts => { const d = new Date(ts); return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear() + 543}`; };
  const enDMY = ts => { const d = new Date(ts); return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`; };   // แบบเดียวกับไฟล์แนบเดิม (ค.ศ.)
  const thLong = ts => { const d = new Date(ts); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`; };
  const grpHead = g => `ปี ${g.y + 543} (${HALF[g.h]})`;

  // ---------- รอบติดตาม ----------
  // เดือนที่เลือก (y,m) → ครึ่งปีล่าสุดที่จบแล้ว
  function cutoffHalf(y, m) { return m >= 7 ? { y, h: 1 } : { y: y - 1, h: 2 }; }
  const halfIdx = (y, h) => y * 2 + h;

  // ---------- คำนวณ (ฟังก์ชันล้วน ทดสอบได้) ----------
  function prep(rows) {
    return (rows || []).map(r => {
      const ts = parseBuy(r.buy_date);
      const cu = String(r.customer == null ? '' : r.customer).trim();
      return Object.assign({}, r, {
        _ts: ts,
        _g: String(r.gradegram || r.grade || '').trim().toUpperCase(),
        _q: String(r.qlt || '').trim().toUpperCase(),
        _w: Number(r.width) || 0,
        _cust: cu !== '' && cu !== '-' && cu !== '0',
        _hy: ts == null ? null : new Date(ts).getUTCFullYear(),
        _hh: ts == null ? null : (new Date(ts).getUTCMonth() < 6 ? 1 : 2)
      });
    });
  }

  function compute(prevRows, curRows, sel, refTs) {
    const cut = cutoffHalf(sel.y, sel.m), cutIdx = halfIdx(cut.y, cut.h);
    const P = prep(prevRows), C = prep(curRows);
    const out = { cut, noDate: 0, kinds: {} };
    KEYS.forEach(kk => {
      const K = KINDS[kk];
      const groups = {};
      const put = (rows, field) => rows.forEach(r => {
        if (r.roll_status !== K.status) return;
        if (r._ts == null) { if (field === 'end') out.noDate++; return; }
        if (halfIdx(r._hy, r._hh) > cutIdx) return;
        const gk = r._hy + '-' + r._hh;
        const g = groups[gk] = groups[gk] || { y: r._hy, h: r._hh, cats: {} };
        const ck = K.classify(r);
        const c = g.cats[ck] = g.cats[ck] || { begin: 0, end: 0, rolls: [] };
        c[field]++;
        if (field === 'end') c.rolls.push(r);
      });
      put(P, 'begin'); put(C, 'end');
      const list = Object.keys(groups).map(k => groups[k]).sort((a, b) => halfIdx(a.y, a.h) - halfIdx(b.y, b.h));
      const res = [];
      list.forEach(g => {
        const cats = K.cats.filter(cd => g.cats[cd.k] && (g.cats[cd.k].begin || g.cats[cd.k].end)).map(cd => {
          const c = g.cats[cd.k];
          c.rolls.sort((a, b) => a._ts - b._ts || String(a.sn).localeCompare(String(b.sn)));   // อยู่นานที่สุดก่อน
          c.rolls.forEach(r => { r._days = Math.round((refTs - r._ts) / DAY); });
          return { def: cd, begin: c.begin, end: c.end, used: c.begin - c.end, rolls: c.rolls };
        });
        if (cats.length) res.push({ y: g.y, h: g.h, cats });
      });
      const sum = f => res.reduce((a, g) => a + g.cats.reduce((b, c) => b + c[f], 0), 0);
      out.kinds[kk] = { groups: res, begin: sum('begin'), used: sum('used'), end: sum('end') };
    });
    return out;
  }

  // ---------- ข้อมูลจาก Supabase ----------
  async function lastStockDate(y, m) {   // วัน Stock ล่าสุดที่มีของเดือนนั้น
    const a = `${y}-${pad(m)}-01`, last = new Date(Date.UTC(y, m, 0)).getUTCDate(), b = `${y}-${pad(m)}-${pad(last)}`;
    const { data, error } = await supabase.from('stock_balance').select('stock_date').gte('stock_date', a).lte('stock_date', b).order('stock_date', { ascending: false }).limit(1);
    if (error) throw error;
    return data && data.length ? data[0].stock_date : null;
  }
  const loadSnap = date => fetchAllRows(() => supabase.from('stock_balance').select('*').eq('stock_date', date).in('roll_status', ['full', 'scrap', 'waiting']));

  // ---------- สถานะหน้าจอ ----------
  let S = { kind: 'full', data: null, sel: null, curDate: null, prevDate: null, open: {} };
  const selMonth = () => { const v = ($('idleMonth') || {}).value || ''; const m = v.match(/^(\d{4})-(\d{2})$/); return m ? { y: +m[1], m: +m[2] } : null; };

  function monthOptions() {
    const now = new Date(), opts = [];
    for (let i = 0; i < 30; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      opts.push({ v: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, t: `${MON[d.getMonth()]} ${d.getFullYear() + 543}` });
    }
    return opts;
  }

  window.initIdleTab = function () {
    const sel = $('idleMonth');
    if (sel && !sel.options.length) {
      const o = monthOptions();
      sel.innerHTML = o.map(x => `<option value="${x.v}">${x.t}</option>`).join('');
      sel.value = o[1].v;   // ค่าเริ่มต้น = เดือนก่อนหน้า (รายงานสิ้นเดือน)
    }
    if (!S.data) window.loadIdle();
  };

  window.loadIdle = async function () {
    const body = $('idleBody'); if (!body) return;
    const sel = selMonth(); if (!sel) return;
    body.innerHTML = '<p class="idle-msg">กำลังโหลด...</p>';
    try {
      if (window.ensureFreshSession) await window.ensureFreshSession();
      const curDate = await lastStockDate(sel.y, sel.m);
      if (!curDate) { S.data = null; body.innerHTML = `<p class="idle-msg">ไม่พบข้อมูล Stock ของเดือน ${MON[sel.m - 1]} ${sel.y + 543}</p>`; setInfo(''); return; }
      const pm = sel.m === 1 ? { y: sel.y - 1, m: 12 } : { y: sel.y, m: sel.m - 1 };
      const prevDate = await lastStockDate(pm.y, pm.m);
      const [cur, prev] = await Promise.all([loadSnap(curDate), prevDate ? loadSnap(prevDate) : Promise.resolve([])]);
      const refTs = parseBuy(curDate);
      S.sel = sel; S.curDate = curDate; S.prevDate = prevDate; S.refTs = refTs; S.open = {};
      S.data = compute(prev, cur, sel, refTs);
      setInfo(`ใช้ข้อมูล Stock วันที่ ${thDMY(refTs)}` + (prevDate ? ` เทียบกับ ${thDMY(parseBuy(prevDate))}` : ' · ไม่พบ Stock เดือนก่อนหน้า'));
      render();
    } catch (e) {
      console.error('idle load', e);
      body.innerHTML = `<div class="msg err">เกิดข้อผิดพลาด: ${esc(e.message || e)}</div>`;
    }
  };
  function setInfo(t) { const e = $('idleInfo'); if (e) e.textContent = t; if (window.refreshBannerChips) window.refreshBannerChips(); }
  window.idleChipText = function () {
    const c = S.data && S.data.cut; return c ? `รอบติดตาม: ม้วนที่รับเข้าถึง ${MON_S[c.h === 1 ? 5 : 11]} ${c.y + 543}` : '';
  };

  window.idleSwitch = function (k) { S.kind = k; render(); };
  window.idleToggle = function (id) { S.open[id] = !S.open[id]; render(); };

  // ---------- วาดหน้าจอ ----------
  const dChip = d => `<span class="idle-d ${d >= 210 ? 'r' : 'o'}">${d} วัน</span>`;
  function tableRows(rolls, limit) {
    return rolls.slice(0, limit).map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.grade || r._g)}</b></td><td>${esc(r.width)}</td><td>${esc(r.supplier)}</td><td>${esc(r.sn)}</td><td>${r.dimeter != null && r.dimeter !== '' ? Number(r.dimeter).toFixed(2) : ''}</td><td>${n0(r.kgs)}</td><td>${n0(r.meter)}</td><td>${esc(r.supplier_doc_no)}</td><td>${thDMY(r._ts)}</td><td>${dChip(r._days)}</td><td>${esc(r.qlt)}</td></tr>`).join('');
  }
  const DET_HEAD = '<thead><tr><th>ลำดับ</th><th>เกรด</th><th>หน้า</th><th>ผู้ขาย</th><th>เบอร์ม้วน</th><th>ไดมิเตอร์</th><th>กิโลกรัม</th><th>เมตร</th><th>เลขที่เอกสาร</th><th>วันที่รับเข้า</th><th>ระยะเวลา</th><th>คุณภาพ</th></tr></thead>';

  function render() {
    const body = $('idleBody'); if (!body || !S.data) return;
    const D = S.data, KD = D.kinds[S.kind], K = KINDS[S.kind];
    const tabs = KEYS.map(k => `<button type="button" class="sub-tab${k === S.kind ? ' active' : ''}" onclick="idleSwitch('${k}')">${KINDS[k].name} <span class="idle-n">${D.kinds[k].end}</span></button>`).join('');
    let oldest = 0; KD.groups.forEach(g => g.cats.forEach(c => c.rolls.forEach(r => { if (r._days > oldest) oldest = r._days; })));
    const kc = (n, u, l, c) => `<div class="idle-kc" style="--c:${c}"><b>${n}<small>${u}</small></b><span>${l}</span></div>`;
    let h = `<div class="sub-tabs idle-tabs">${tabs}</div>
      <div class="idle-k">${kc(n0(KD.begin), 'ม้วน', 'ต้นงวด (Stock สิ้นเดือนก่อนหน้า)', '#1d56c8')}${kc(n0(KD.used), 'ม้วน', K.usedHead + ' ในเดือนนี้', '#0b8a5e')}${kc(n0(KD.end), 'ม้วน', 'คงเหลือ ไม่เคลื่อนไหว', '#d97a00')}${kc(oldest, 'วัน', 'ม้วนที่อยู่นานที่สุด', '#c62828')}</div>`;
    if (!S.prevDate) h += '<div class="msg err" style="margin:0 0 12px">ไม่พบข้อมูล Stock ของเดือนก่อนหน้า ต้นงวดจึงใช้ค่าเดียวกับคงเหลือ (ยอดใช้ = 0)</div>';
    if (D.noDate) h += `<div class="msg err" style="margin:0 0 12px">มี ${D.noDate} ม้วนที่ไม่มีวันที่รับเข้า จึงไม่ถูกนับในรายงานนี้</div>`;
    if (!KD.groups.length) { body.innerHTML = h + `<p class="idle-msg">ไม่พบ${K.name}ที่ไม่เคลื่อนไหวในรอบติดตามนี้</p>`; return; }
    h += `<div class="table-responsive"><table class="data-table idle-sum"><thead><tr><th colspan="6" class="idle-ttl">${esc(tblTitle())}</th></tr><tr><th>ปี</th><th>ช่วงเดือน</th><th>ประเภท</th><th>ต้นงวด</th><th>${K.usedHead}</th><th>คงเหลือ</th></tr></thead><tbody>`;
    KD.groups.forEach(g => g.cats.forEach((c, i) => {
      h += '<tr>' + (i === 0 ? `<td rowspan="${g.cats.length}" class="gp">${g.y + 543}</td><td rowspan="${g.cats.length}" class="gp">${HALF[g.h]}</td>` : '') +
        `<td>${c.def.tbl}</td><td class="red">${c.begin}</td><td><b>${c.used}</b></td><td class="red">${c.end}</td></tr>`;
    }));
    h += `<tr class="idle-tot"><td colspan="3">รวม</td><td>${KD.begin}</td><td>${KD.used}</td><td>${KD.end}</td></tr></tbody></table></div>`;
    KD.groups.forEach((g, gi) => g.cats.forEach(c => {
      if (!c.rolls.length) return;
      const id = `${S.kind}-${g.y}-${g.h}-${c.def.k}`, open = !!S.open[id], lim = open ? c.rolls.length : 8;
      h += `<div class="idle-sec">${grpHead(g)} · ${c.def.tbl}<em>ไม่เคลื่อนไหว ${c.end} ม้วน</em><small>เรียงจากม้วนที่อยู่นานที่สุด</small></div>
        <div class="table-responsive"><table class="data-table idle-det">${DET_HEAD}<tbody>${tableRows(c.rolls, lim)}</tbody></table>
        ${c.rolls.length > 8 ? `<div class="idle-more" onclick="idleToggle('${id}')">${open ? 'ย่อรายการ ▴' : `แสดงทั้งหมด ${c.rolls.length} ม้วน ▾`}</div>` : ''}</div>`;
    }));
    body.innerHTML = h;
  }
  const tblTitle = () => `ตารางผลการติดตามกระดาษ${KINDS[S.kind].name} ที่ไม่เคลื่อนไหว ณ วันที่ ${thLong(S.refTs)}`;

  // ---------- พิมพ์หนังสือเสนอ + เอกสารแนบ ----------
  function letterHTML(kk) {
    const K = KINDS[kk], KD = S.data.kinds[kk], mname = `${MON[S.sel.m - 1]} ${S.sel.y + 543}`, asof = thLong(S.refTs);
    const today = new Date(); const todayTs = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const nb = s => s;   // ตัวเลข+หน่วยไม่ให้ตัดบรรทัด ใช้ <span class="nw">
    let h = `<div class="pg"><div class="dt">วันที่ ${thLong(todayTs)}</div>
      <div class="ln">เรียน : ท่านกรรมการผู้จัดการ ท่านรองกรรมการผู้จัดการ ท่านผู้อำนวยการฝ่ายปฏิบัติการ</div>
      <div class="ln nw">เรื่อง : สรุปผลการติดตามกระดาษ <span class="ul">${K.name}</span> ที่ไม่เคลื่อนไหวในคลังม้วนกระดาษ ณ วันที่ ${asof}</div>
      <table class="st"><tr><td colspan="6" class="hd nw">ตารางผลการติดตามกระดาษ${K.name} ที่ไม่เคลื่อนไหว ณ วันที่ ${asof}</td></tr>
      <tr><th>ปี</th><th>ช่วงเดือน</th><th>ประเภท</th><th>ต้นงวด</th><th>${K.usedHead}</th><th>คงเหลือ</th></tr>`;
    KD.groups.forEach(g => g.cats.forEach((c, i) => {
      h += '<tr>' + (i === 0 ? `<td rowspan="${g.cats.length}" class="b gp">${g.y + 543}</td><td rowspan="${g.cats.length}" class="b gp">${HALF[g.h]}</td>` : '') +
        `<td class="b">${c.def.tbl}</td><td class="r">${c.begin}</td><td class="b">${c.used}</td><td class="r">${c.end}</td></tr>`;
    }));
    h += `<tr class="tt"><td colspan="3" class="b">รวม</td><td class="b">${KD.begin}</td><td class="b">${KD.used}</td><td class="b">${KD.end}</td></tr></table>
      <p class="ind">โดยเป็นการรายงานข้อมูลยอดคงเหลือ ณ วันที่ ${asof} และมีผลการดำเนินการภายในเดือน<br>มีรายละเอียดดังต่อไปนี้</p>`;
    KD.groups.forEach((g, gi) => {
      h += K.secStyle === 'full'
        ? `<p class="b sec">${gi + 1} ) ม้วนกระดาษของปี <span class="r">${g.y + 543} (${HALF[g.h]})</span> มีม้วนกระดาษคงค้างอยู่ในสต็อค ดังนี้</p>`
        : `<p class="b sec">กลุ่มที่ ${gi + 1} ปี ${g.y + 543} (${HALF[g.h]})</p>`;
      g.cats.forEach((c, ci) => {
        const who = c.def.who ? `${c.def.who} ` : '';
        const res = c.used < 0 ? `มีม้วนกระดาษเพิ่มจากการใช้งาน ${-c.used} ม้วน` : K.done(c.used);
        const recap = K.secStyle === 'full' ? c.def.sub : `${c.def.sub}`;
        h += `<div class="i1">${gi + 1}.${ci + 1} ${recap}</div><div class="i2">คงคลังจากต้นงวดที่ ${c.begin} ม้วน<br>ผลการดำเนินการ : เดือน ${mname} พบว่า “${res}”<br>ผลสรุป : ${who}<b>มีม้วนกระดาษที่ไม่เคลื่อนไหวคงเหลือในคลังอยู่ที่ ${c.end} ม้วน</b></div>`;
      });
    });
    return h + '<div class="cl">จึงเรียนมาเพื่อพิจารณา</div></div>';
  }

  function attachHTML(kk, pick) {
    const K = KINDS[kk], KD = S.data.kinds[kk];
    let h = '';
    KD.groups.forEach((g, gi) => {
      if (pick && !g.cats.some((c, ci) => pick.has(gi + '-' + ci))) return;
      h += K.secStyle === 'full'
        ? `<div class="at"><p class="b sec">${gi + 1} ) ม้วนกระดาษของปี ${g.y + 543} (${HALF[g.h]}) มีม้วนกระดาษคงค้างอยู่ในสต็อค ดังนี้</p>`
        : `<div class="at"><p class="b sec">กลุ่มที่ ${gi + 1} ปี ${g.y + 543} (${HALF[g.h]})</p>`;
      g.cats.forEach((c, ci) => {
        if (pick && !pick.has(gi + '-' + ci)) return;
        h += `<p class="sub">${gi + 1}.${ci + 1} ${c.def.sub} มีม้วนกระดาษที่ไม่เคลื่อนไหวคงเหลือในคลังอยู่ที่ ${c.end} ม้วน</p>
          <table class="dt2"><thead><tr><th>ลำดับ</th><th>เกรด</th><th>หน้า</th><th>ผู้ขาย</th><th>เบอร์ม้วน</th><th>ไดมิเตอร์</th><th>กิโลกรัม</th><th>เมตร</th><th>supplier_doc_no</th><th>วันที่รับเข้า</th><th>ระยะเวลา</th><th>คุณภาพ</th></tr></thead><tbody>` +
          c.rolls.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.grade || r._g)}</td><td>${esc(r.width)}</td><td>${esc(r.supplier)}</td><td class="l">${esc(r.sn)}</td><td>${r.dimeter != null && r.dimeter !== '' ? Number(r.dimeter) : ''}</td><td>${Number(r.kgs) || 0}</td><td>${Number(r.meter) || 0}</td><td class="l">${esc(r.supplier_doc_no)}</td><td>${enDMY(r._ts)}</td><td>${r._days}</td><td>${esc(r.qlt)}</td></tr>`).join('') + '</tbody></table>';
      });
      h += '</div>';
    });
    return h;
  }

  const PRINT_CSS = `@page{size:A4 portrait;margin:22mm 20mm}@page att{size:A4 portrait;margin:6mm 5mm}.atw{page:att}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body{margin:0;font-family:'Sarabun','Noto Sans Thai','Tahoma',sans-serif;font-size:14px;line-height:1.55;color:#111}
    .pg{page-break-after:always}.dt{text-align:right;margin-bottom:6px}.ln{margin:3px 0}.nw{white-space:nowrap}.b{font-weight:700}.r{color:#d00;font-weight:700}
    .ul{text-decoration:underline;text-underline-offset:3px;font-weight:700}
    table.st{border-collapse:collapse;margin:14px auto 10px;width:88%;text-align:center}
    table.st td,table.st th{border:1px solid #2b4a86;padding:1px 6px;font-size:12.5px;line-height:1.45}
    table.st .hd{background:#d9ebff;color:#0b2a66;font-weight:700;font-size:12.5px}
    table.st th{background:#1d56c8;color:#fff;font-weight:700}
    table.st td.gp{background:#f2f7ff}table.st tr.tt td{background:#eaf1fd;font-weight:700}
    .ind{text-indent:36px;margin:8px 0 0}.sec{margin:12px 0 2px}.i1{padding-left:24px}.i2{padding-left:46px;margin-bottom:2px}.cl{text-align:right;margin-top:40px;padding-right:40px}
    .at{margin-bottom:8px}.sub{margin:6px 0 3px 8px}table.dt2{border-collapse:collapse;width:100%;font-size:11px;text-align:center;margin-bottom:10px}
    table.dt2 th,table.dt2 td{border:1px solid #555;padding:1px 3px;line-height:1.3}table.dt2 th{background:#1d56c8;color:#fff;border-color:#1d56c8}
    table.dt2 thead{display:table-header-group}table.dt2 tr{page-break-inside:avoid}table.dt2 tbody tr:nth-child(even) td{background:#f4f8ff}table.dt2 td.l{text-align:left}`;

  function printDoc(title, body) {
    const old = document.getElementById('idlePrintFrame'); if (old) old.remove();
    const f = document.createElement('iframe'); f.id = 'idlePrintFrame';
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
    const d = f.contentWindow.document;
    d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet"><style>${PRINT_CSS}</style></head><body>${body}</body></html>`); d.close();
    let done = false;
    const go = () => { if (done) return; done = true; try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { console.error(e); } };
    const w = f.contentWindow, lk = d.querySelector('link');
    const ready = () => { try { Promise.all([w.document.fonts.load('400 14px Sarabun'), w.document.fonts.load('700 14px Sarabun')]).then(() => setTimeout(go, 200), go); } catch (e) { go(); } };
    if (lk && lk.sheet) ready(); else if (lk) { lk.onload = ready; lk.onerror = go; } else go();
    setTimeout(go, 3500);   // กันกรณีโหลดฟอนต์ไม่ได้ (ออฟไลน์)
  }

  // ---------- หน้าต่างเลือกกลุ่มที่จะใส่ในเอกสารแนบ ----------
  S.pick = {};
  const allIds = kk => { const a = []; S.data.kinds[kk].groups.forEach((g, gi) => g.cats.forEach((c, ci) => a.push(gi + '-' + ci))); return a; };
  const pickOf = kk => (S.pick[kk] && S.pick[kk].day === S.curDate + '|' + S.sel.y + S.sel.m ? S.pick[kk].set : null) || new Set(allIds(kk));

  window.idleAsk = function (mode) {
    if (!S.data) { alert('กรุณากดค้นหาก่อน'); return; }
    const kk = S.kind, K = KINDS[kk], KD = S.data.kinds[kk];
    if (!KD.groups.length) { alert('ไม่มีรายการ'); return; }
    window.idleClosePick();
    const cur = pickOf(kk);
    const o = document.createElement('div'); o.id = 'idlePick'; o.className = 'idle-ov';
    let rows = '';
    KD.groups.forEach((g, gi) => g.cats.forEach((c, ci) => {
      const id = gi + '-' + ci, oldest = c.rolls.length ? c.rolls.reduce((m, r) => Math.max(m, r._days), 0) : 0;
      rows += `<label class="idle-pr"><input type="checkbox" value="${id}" data-n="${c.end}"${cur.has(id) ? ' checked' : ''}><span class="bx"></span><b>${g.y + 543} ${g.h === 1 ? 'ม.ค.–มิ.ย.' : 'ก.ค.–ธ.ค.'} · ${c.def.tbl}</b><em>${c.end} ม้วน</em><span class="old">นานสุด ${oldest} วัน</span></label>`;
    }));
    o.innerHTML = `<div class="idle-md"><div class="idle-mh">เลือกกลุ่มที่จะใส่ในเอกสารแนบ<button type="button" class="x" onclick="idleClosePick()">ปิด</button></div>
      <div class="idle-mb"><div class="idle-mt"><span>${K.name} · ณ วันที่ ${thLong(S.refTs)} (หนังสือเสนอยังสรุปครบทุกกลุ่ม)</span><button type="button" onclick="idlePickAll(true)">เลือกทั้งหมด</button><button type="button" class="g" onclick="idlePickAll(false)">ล้าง</button></div>
      <div class="idle-pl">${rows}</div>
      <div class="idle-mf"><span id="idlePickCnt"></span><button type="button" class="${mode === 'excel' ? 'p' : ''}" onclick="idlePickGo('excel')">⬇ Excel</button><button type="button" class="${mode === 'excel' ? '' : 'p'}" onclick="idlePickGo('print')">🖨 พิมพ์หนังสือ + เอกสารแนบ</button></div></div></div>`;
    o.addEventListener('click', e => { if (e.target === o) window.idleClosePick(); });
    o.addEventListener('change', updCnt);
    document.body.appendChild(o); updCnt();
  };
  function updCnt() {
    const bx = [...document.querySelectorAll('#idlePick input[type=checkbox]')], on = bx.filter(x => x.checked);
    const e = $('idlePickCnt'); if (e) e.textContent = `เลือกแล้ว ${on.length} กลุ่ม · ${on.reduce((a, x) => a + (+x.dataset.n || 0), 0)} ม้วน`;
  }
  window.idleClosePick = function () { const o = $('idlePick'); if (o) o.remove(); };
  window.idlePickAll = function (v) { document.querySelectorAll('#idlePick input[type=checkbox]').forEach(x => { x.checked = v; }); updCnt(); };
  window.idlePickGo = function (what) {
    const set = new Set([...document.querySelectorAll('#idlePick input[type=checkbox]:checked')].map(x => x.value));
    if (!set.size) { alert('กรุณาเลือกอย่างน้อย 1 กลุ่ม'); return; }
    S.pick[S.kind] = { day: S.curDate + '|' + S.sel.y + S.sel.m, set };
    window.idleClosePick();
    if (what === 'excel') doExcel(S.kind, set); else doPrint(S.kind, set);
  };

  function doPrint(kk, pick) {
    printDoc(`ติดตาม${KINDS[kk].name}ไม่เคลื่อนไหว ${thLong(S.refTs)}`, letterHTML(kk) + '<div class="atw">' + attachHTML(kk, pick) + '</div>');
  }
  window.idlePrint = function () { window.idleAsk('print'); };

  // ---------- ส่งออก Excel ----------
  window.idleExcel = function () { window.idleAsk('excel'); };
  function doExcel(kk, pick) {
    if (typeof XLSX === 'undefined') { alert('ไม่พบไลบรารี Excel'); return; }
    const K = KINDS[kk], KD = S.data.kinds[kk];
    const sum = [['ปี', 'ช่วงเดือน', 'ประเภท', 'ต้นงวด', K.usedHead, 'คงเหลือ']];
    const det = [['กลุ่ม', 'ประเภท', 'ลำดับ', 'เกรด', 'หน้า', 'ผู้ขาย', 'เบอร์ม้วน', 'ไดมิเตอร์', 'กิโลกรัม', 'เมตร', 'supplier_doc_no', 'วันที่รับเข้า', 'ระยะเวลา (วัน)', 'คุณภาพ', 'Customer']];
    KD.groups.forEach((g, gi) => g.cats.forEach((c, ci) => {
      sum.push([g.y + 543, HALF[g.h], c.def.tbl, c.begin, c.used, c.end]);
      if (pick && !pick.has(gi + '-' + ci)) return;
      c.rolls.forEach((r, i) => det.push([grpHead(g), c.def.tbl, i + 1, r.grade || r._g, Number(r.width) || '', r.supplier || '', r.sn, Number(r.dimeter) || '', Number(r.kgs) || 0, Number(r.meter) || 0, r.supplier_doc_no || '', isoOf(r._ts), r._days, r.qlt || '', r._cust ? r.customer : '']));
    }));
    sum.push(['รวม', '', '', KD.begin, KD.used, KD.end]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum), 'สรุป');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(det), 'รายการม้วน');
    XLSX.writeFile(wb, `ม้วนไม่เคลื่อนไหว_${K.name}_${isoOf(S.refTs)}.xlsx`);
  }

  // เปิดให้ทดสอบ
  window.__idle = { compute, parseBuy, cutoffHalf, KINDS, letterHTML, attachHTML, S: () => S, setState: (o) => Object.assign(S, o) };
})();
