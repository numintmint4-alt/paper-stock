/* =====================================================================
   sc.js — ตรวจนับ Stock ม้วนกระดาษ
   ส่วนที่ 1: ตั้งค่ากลุ่มม้วน (เลือกกลุ่มก่อน แล้วบอกว่าเอา สถานะ/ลูกค้า/เกรดแกรม/ขนาด อะไรเข้ากลุ่มนี้)
   ส่วนที่ 2: รอบตรวจนับ / ตรวจนับ / พิมพ์ใบตรวจนับ+ป้าย (ด้านล่างไฟล์)
   ต้องรัน sc_setup.sql, sc_patch1.sql, sc_patch2.sql ใน Supabase ก่อน
   ===================================================================== */
(function () {
  const SIZES = []; for (let s = 36; s <= 98; s += 2) SIZES.push(s);
  // ขนาดที่ให้เลือก = ขนาดม้วนใน Master (ตารางขนาด) + ขนาดที่มีจริงใน Stock + ที่ตั้งกฎไว้แล้ว (เช่น 75, 79)
  function refreshSizes() {
    const s = new Set();
    try { if (typeof ROLL_MM_BY_INCH !== 'undefined') Object.keys(ROLL_MM_BY_INCH).forEach(k => { const n = Number(k); if (n > 0) s.add(n); }); } catch (e) { /* ignore */ }
    if (!s.size) for (let w = 36; w <= 98; w += 2) s.add(w);
    S.combos.forEach(c => { if (c.width > 0) s.add(c.width); });
    S.map.forEach((g, k) => { const w = Number(k.split('|')[3]); if (w > 0) s.add(w); });
    SIZES.length = 0; [...s].sort((a, b) => a - b).forEach(w => SIZES.push(w));
  }
  const isFSC = g => { const m = String(g || '').match(/^([A-Za-z]+)/); return !!(m && m[1].toUpperCase().includes('F')); };
  const gNm = g => isFSC(g) ? `<span class="scm-fg">${esc(g)}</span>` : esc(g);
  const COL = { 1:'#4f7fd6', 2:'#3aa3c4', 3:'#3f9f6b', 4:'#a3bd45', 5:'#e2b842', 6:'#e5883e', 7:'#d35f5f', 8:'#d67ea6', 9:'#8b72c6' };
  const DARK = { 4:1, 5:1 };
  for (let g = 10; g <= 99; g++) COL[g] = COL[(g - 1) % 9 + 1];
  for (let g = 10; g <= 99; g++) if (DARK[(g - 1) % 9 + 1]) DARK[g] = 1;
  const BASE_GROUPS = [1,2,3,4,5,6,7,8,9];
  const ST = { full: 'ม้วนเต็ม', scrap: 'ม้วนเศษ' };
  const S = { loaded:false, loading:false, rules:[], orig:new Map(), map:new Map(), combos:[], stockDate:null, waiting:0,
              grp:1, tab:1, dirty:false, custExtra:new Set(), sum:[], added:new Set(), unF:'all',
              f:{ st:new Set(['full']), cu:new Set(['']), gr:new Set(), sz:new Set(), move:false, q:'', fsc:false } };
  const resetForm = () => { S.f = { st: new Set(['full']), cu: new Set(['']), gr: new Set(), sz: new Set(), move: false, q: '', fsc: false }; };

  const root = () => document.getElementById('scRoot');
  const editable = () => (typeof isAdmin === 'function') && isAdmin();
  const keyOf = (st, ck, g, w) => st + '|' + ck + '|' + g + '|' + w;
  const gtxt = g => DARK[g] ? '#26324d' : '#fff';
  const gstyle = g => `background:${COL[g]};color:${gtxt(g)}`;
  const num = n => Number(n || 0).toLocaleString();
  const ckName = c => c === '' ? 'ทั่วไป' : c;
  // รายชื่อกลุ่ม = กลุ่มที่มีรายการอยู่ + กลุ่มที่เพิ่งกด "เพิ่มกลุ่ม" (ถ้ายังไม่เคยตั้งค่าเลย ใช้ 1–9)
  function groups() {
    const s = new Set(S.added);
    S.map.forEach(g => { if (g > 0) s.add(g); });
    if (!S.rules.length && !S.map.size && !S.added.size) BASE_GROUPS.forEach(g => s.add(g));
    return [...s].sort((a, b) => a - b);
  }
  function pending() {
    let up = 0, del = 0;
    S.map.forEach((g, k) => { const o = S.orig.get(k); if (!o || o.g !== g) up++; });
    S.orig.forEach((o, k) => { if (!S.map.has(k)) del++; });
    return { up, del, n: up + del };
  }
  // หน้าต่างถาม (ใช้ซ้ำ: เตือนก่อนออก / ยืนยันลบกลุ่ม)
  function dlg(o) {
    return new Promise(res => {
      const old = document.getElementById('scDlg'); if (old) old.remove();
      const d = document.createElement('div'); d.id = 'scDlg';
      d.innerHTML = `<div class="scd-m ${o.danger ? 'dg' : ''}"><div class="scd-t">${o.title}</div><div class="scd-b">${o.body}</div>${o.note ? `<div class="scd-n">${o.note}</div>` : ''}<div class="scd-f">${o.buttons.map((b, i) => `<button class="scd-btn ${b.cls || ''}" data-i="${i}">${b.t}</button>`).join('')}</div></div>`;
      document.body.appendChild(d);
      const done = v => { d.remove(); document.removeEventListener('keydown', kd, true); res(v); };
      const kd = e => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', kd, true);
      d.addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) done(o.buttons[+b.dataset.i].v); else if (e.target === d) done(null); });
    });
  }
  function toast(msg, bad) {
    let t = document.getElementById('scToast');
    if (!t) { t = document.createElement('div'); t.id = 'scToast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.className = '', 3200);
  }

  /* ---------- โหลดข้อมูล ---------- */
  async function load() {
    if (S.loading) return; S.loading = true;
    const el = root(); if (el) el.innerHTML = '<div class="sc-msg">กำลังโหลด…</div>';
    try {
      const r0 = await supabase.from('stock_balance').select('stock_date').order('stock_date', { ascending: false }).limit(1);
      if (r0.error) throw r0.error;
      S.stockDate = r0.data && r0.data[0] ? r0.data[0].stock_date : null;
      let stock = [];
      if (S.stockDate) {
        stock = await fetchAllRows(() => supabase.from('stock_balance')
          .select('id,grade,width,roll_status,customer,is_customer_roll')
          .eq('stock_date', S.stockDate).not('sn', 'is', null).order('id'));
      }
      S.rules = await fetchAllRows(() => supabase.from('sc_group_rules').select('*').order('id'));
      const m = new Map(); S.waiting = 0;
      stock.forEach(r => {
        if (r.roll_status === 'waiting') { S.waiting++; return; }
        const st = r.roll_status === 'scrap' ? 'scrap' : 'full';
        const ck = r.is_customer_roll ? String(r.customer || '').trim() : '';
        const gr = r.grade == null ? '' : String(r.grade).trim();
        const k = keyOf(st, ck, gr, Number(r.width));
        const o = m.get(k) || { st, ck, grade: gr, width: Number(r.width), n: 0 };
        o.n++; m.set(k, o);
      });
      S.combos = [...m.values()];
      S.orig = new Map(); S.map = new Map();
      S.rules.forEach(r => { const k = keyOf(r.roll_status, r.customer_key, r.grade, Number(r.width)); S.orig.set(k, { id: r.id, g: r.group_no }); S.map.set(k, r.group_no); });
      try { if (typeof ensureSizeMap === 'function') await ensureSizeMap(); } catch (e) { /* ใช้ค่าสำรอง */ }
      refreshSizes();
      S.dirty = false; S.loaded = true;
    } catch (e) {
      console.error('sc load', e);
      if (el) el.innerHTML = '<div class="sc-msg sc-err">โหลดข้อมูลไม่สำเร็จ: ' + esc(e.message || String(e)) + '<br>ถ้ายังไม่เคยรัน sc_setup.sql ใน Supabase ให้รันก่อน</div>';
      S.loading = false; return;
    }
    S.loading = false; render();
  }

  /* ---------- คำนวณ ---------- */
  function customers() {
    const s = new Set(['']);
    S.combos.forEach(c => s.add(c.ck)); S.map.forEach((g, k) => s.add(k.split('|')[1])); S.custExtra.forEach(c => s.add(c));
    return [...s].sort((a, b) => a === '' ? -1 : b === '' ? 1 : a.localeCompare(b));
  }
  function allGrades() {
    const s = new Set();
    S.combos.forEach(c => { if (S.f.st.has(c.st) && S.f.cu.has(c.ck)) s.add(c.grade); });
    S.map.forEach((g, k) => { const p = k.split('|'); if (S.f.st.has(p[0]) && S.f.cu.has(p[1])) s.add(p[2]); });
    s.delete('');
    return [...s].filter(g => !S.f.fsc || isFSC(g)).sort();
  }
  function visGrades() { const q = S.f.q.trim().toLowerCase(); return allGrades().filter(g => !q || g.toLowerCase().includes(q)); }
  function selCombos() {
    const out = [];
    S.f.st.forEach(st => S.f.cu.forEach(ck => S.f.gr.forEach(g => out.push([st, ck, g]))));
    return out;
  }
  function stats() {
    const per = {}; groups().forEach(g => per[g] = 0); let none = 0; const un = [];
    S.combos.forEach(c => { const g = S.map.get(keyOf(c.st, c.ck, c.grade, c.width)); if (g) per[g] = (per[g] || 0) + c.n; else { none += c.n; un.push(c); } });
    return { per, none, un };
  }
  function rangeText(ws) {
    ws = [...ws].sort((a, b) => a - b);
    if (ws.length === SIZES.length) return 'ทุกขนาด';
    const out = []; let i = 0;
    while (i < ws.length) { let j = i; while (j + 1 < ws.length && ws[j + 1] - ws[j] === 2) j++; out.push(j > i ? ws[i] + '–' + ws[j] : String(ws[i])); i = j + 1; }
    return 'ขนาด ' + out.join(', ');
  }
  function summary(g) {
    const by = new Map();
    S.map.forEach((v, k) => { if (v !== g) return; const [st, ck, gr, w] = k.split('|'); const kk = st + '|' + ck; if (!by.has(kk)) by.set(kk, new Map()); const m = by.get(kk); if (!m.has(gr)) m.set(gr, []); m.get(gr).push(Number(w)); });
    const rows = [];
    by.forEach((m, kk) => {
      const [st, ck] = kk.split('|'); const cl = new Map();
      [...m.keys()].sort().forEach(gr => { const ws = m.get(gr).sort((a, b) => a - b); const sig = ws.join(','); if (!cl.has(sig)) cl.set(sig, { st, ck, grades: [], sizes: ws }); cl.get(sig).grades.push(gr); });
      cl.forEach(r => rows.push(r));
    });
    rows.sort((a, b) => (a.st === b.st ? a.ck.localeCompare(b.ck) : a.st === 'full' ? -1 : 1));
    return rows;
  }
  function preview() {
    const combos = selCombos(); let add = 0, same = 0, conf = 0, rolls = 0;
    const stockN = new Map(); S.combos.forEach(c => stockN.set(keyOf(c.st, c.ck, c.grade, c.width), c.n));
    combos.forEach(([st, ck, g]) => S.f.sz.forEach(w => {
      const k = keyOf(st, ck, g, w), cur = S.map.get(k);
      if (cur === S.grp) same++; else if (cur == null) { add++; rolls += stockN.get(k) || 0; } else { conf++; if (S.f.move) rolls += stockN.get(k) || 0; }
    }));
    return { add, same, conf, rolls, total: combos.length * S.f.sz.size };
  }
  function sizeCell(w) {
    const combos = selCombos(), sel = S.f.sz.has(w);
    let inG = 0, other = new Set(), total = combos.length;
    combos.forEach(([st, ck, g]) => { const c = S.map.get(keyOf(st, ck, g, w)); if (c === S.grp) inG++; else if (c != null) other.add(c); });
    let cls = 'scm-sz', st = '', t = '', tip = '';
    if (sel) { st = gstyle(S.grp); t = '✓'; }
    else if (total && inG === total) { st = `background:${COL[S.grp]}33;color:${COL[S.grp]}`; t = '●'; tip = 'อยู่ในกลุ่มนี้แล้ว'; }
    else if (other.size) { const o = [...other][0]; st = `background:${COL[o]}2e;color:${COL[o]}`; t = other.size > 1 ? '•' : String(o); cls += ' oth'; tip = 'บางรายการอยู่กลุ่ม ' + [...other].join(', '); }
    return `<div class="scm-cw"><span>${w}</span><b class="${cls}" data-w="${w}" style="${st}" title="${tip}">${t}</b></div>`;
  }

  /* ---------- วาดหน้า ---------- */
  function render() {
    const el = root(); if (!el) return;
    const ed = editable(), stt = stats();
    const tabs = ['1 ตั้งค่ากลุ่มม้วน', '2 รอบตรวจนับ', '3 ตรวจนับ', '4 สรุปผล / รายงาน', '5 รายการพิเศษ'];
    const pd = pending(); S.dirty = pd.n > 0;
    let h = '<div class="sc-tabs">' + tabs.map((t, i) => `<b class="${S.tab === i + 1 ? 'on' : ''}" data-sctab="${i + 1}">${t}</b>`).join('') +
      (ed ? `<span class="sc-sv">${S.dirty ? `<span class="sc-st"><i></i>มีการแก้ไขที่ยังไม่บันทึก (${num(pd.n)} รายการ)</span>` : '<span class="sc-st ok">ไม่มีการแก้ไขค้าง</span>'}<button class="sc-btn" data-scact="reset" ${S.dirty ? '' : 'disabled'}>ยกเลิกการแก้ไข</button><button class="sc-btn pri" data-scact="save" ${S.dirty ? '' : 'disabled'}>บันทึก</button></span>` : '') + '</div>';
    if (S.tab === 2 || S.tab === 3 || S.tab === 5) { el.innerHTML = h + '<div id="scBody"></div>'; if (window.scTabBody) window.scTabBody(); return; }
    if (S.tab !== 1) { el.innerHTML = h + '<div class="sc-msg">ส่วนนี้จะทำในขั้นถัดไป</div>'; return; }
    if (!ed) h += '<div class="sc-ro">ดูได้อย่างเดียว (เฉพาะ admin แก้ไขได้)</div>';
    h += '<div class="scm-grid">';
    // ซ้าย: เลือกกลุ่ม
    const GL = groups(); let nextG = 1; while (GL.includes(nextG) && nextG < 99) nextG++;   // เลขว่างที่น้อยสุด (ลบกลุ่ม 1 แล้วเพิ่มกลุ่มจะได้กลุ่ม 1 กลับมา)
    if (S.grp !== 'n' && !GL.includes(S.grp)) S.grp = GL[0] || 'n';
    h += '<div class="scm-card scm-rail"><h3>เลือกกลุ่ม</h3>' + GL.map(g =>
      `<div class="scm-gl ${g === S.grp ? 'sel' : ''}" data-scact="grp" data-g="${g}" style="${gstyle(g)};--gc:${COL[g]}">กลุ่ม ${g}<small>${num(stt.per[g])} ม้วน</small></div>`).join('') +
      `<div class="scm-gl scm-un ${S.grp === 'n' ? 'sel' : ''}" data-scact="grp" data-g="n" style="--gc:#ff7a1a">ยังไม่มีกลุ่ม<small><b>${num(stt.none)}</b> ม้วน</small></div>` +
      (ed && GL.length < 99 ? `<div class="scm-gadd" data-scact="gadd" data-g="${nextG}">+ เพิ่มกลุ่ม ${nextG}</div>` : '') +
      `<div class="sc-note" style="margin-top:8px;line-height:1.6">รอกรอ ${num(S.waiting)} ม้วน = อัตโนมัติ<br>ข้อมูล Stock วันที่ ${esc(S.stockDate || '-')}</div></div>`;
    // กลาง: ฟอร์ม
    if (S.grp === 'n') { h += unGroupedHtml(ed, stt, GL); }
    else {
    h += '<div class="scm-card scm-main">';
    h += `<div class="scm-head"><span class="scm-gb" style="${gstyle(S.grp)}">กลุ่ม ${S.grp}</span><h3>${ed ? 'เพิ่มรายการเข้ากลุ่มนี้' : 'รายการในกลุ่มนี้'}</h3>${ed ? `<span class="scm-del" data-scact="gdel" data-g="${S.grp}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>ลบกลุ่ม ${S.grp}</span>` : ''}</div>`;
    if (ed) h += formHtml();
    else h += '<div class="sc-note" style="margin-top:12px">ดูรายการที่อยู่ในกลุ่มนี้ได้ที่ด้านขวา</div>';
    h += '</div>';
    // ขวา: สรุป
    S.sum = summary(S.grp);
    h += `<div class="scm-card scm-sum"><div class="scm-sumh"><h3>ตอนนี้ กลุ่ม ${S.grp} มี</h3><b style="color:${COL[S.grp]}">${num(stt.per[S.grp])} ม้วน</b></div>` +
      (S.sum.length ? S.sum.map((r, i) => `<div class="scm-rl" ${ed ? `data-scact="loadrow" data-i="${i}" title="คลิกเพื่อโหลดขึ้นไปแก้ไข"` : ''}><b>${ST[r.st]} · ${r.ck === '' ? 'ลูกค้าทั่วไป' : esc(r.ck)}</b>${ed ? `<span class="x" data-scact="rmrow" data-i="${i}">ลบ</span>` : ''}<br>${r.grades.map(gNm).join(', ')}<br><span class="sc-note">${rangeText(r.sizes)}</span></div>`).join('')
        : '<div class="sc-note" style="margin-top:12px">ยังไม่มีรายการในกลุ่มนี้</div>') + '</div>';
    }
    h += '</div>';
    // เก็บ focus ช่องค้นหา
    const act = document.activeElement, keep = act && act.id === 'scQ' ? act.selectionStart : null;
    el.innerHTML = h;
    if (keep != null) { const q = document.getElementById('scQ'); if (q) { q.focus(); q.setSelectionRange(keep, keep); } }
  }

  /* ---------- โหมด "ยังไม่มีกลุ่ม": แสดงรายการค้าง + แนะนำกลุ่ม ---------- */
  function unRows() {
    const m = new Map();
    S.combos.forEach(c => {
      if (S.map.get(keyOf(c.st, c.ck, c.grade, c.width)) != null) return;
      if (S.unF === 'fsc') { if (!isFSC(c.grade)) return; } else if (S.unF !== 'all' && c.st !== S.unF) return;
      const k = c.st + '|' + c.ck + '|' + c.grade;
      if (!m.has(k)) m.set(k, { st: c.st, ck: c.ck, grade: c.grade, sizes: [], n: 0 });
      const r = m.get(k); r.sizes.push(c.width); r.n += c.n;
    });
    const rows = [...m.values()].sort((a, b) => (a.st === b.st ? 0 : a.st === 'full' ? -1 : 1) || a.grade.localeCompare(b.grade) || (a.ck === b.ck ? 0 : a.ck === '' ? -1 : b.ck === '' ? 1 : a.ck.localeCompare(b.ck)) || Math.min(...a.sizes) - Math.min(...b.sizes));   // เรียง สถานะ → เกรดแกรม → ลูกค้า → Size
    // แนะนำกลุ่ม: 1) เกรด+ลูกค้า+สถานะเดียวกัน ขนาดอื่น 2) เกรดเดียวกัน (ลูกค้า/สถานะอื่น) 3) กลุ่มที่ม้วนน้อยสุด
    const per = {}; groups().forEach(g => per[g] = 0);
    S.combos.forEach(c => { const g = S.map.get(keyOf(c.st, c.ck, c.grade, c.width)); if (g > 0) per[g] = (per[g] || 0) + c.n; });
    rows.forEach(r => {
      const tally = (match) => { const t = {}; S.map.forEach((g, k) => { if (!(g > 0)) return; const p = k.split('|'); if (match(p)) t[g] = (t[g] || 0) + 1; }); return Object.keys(t).map(Number).sort((a, b) => t[b] - t[a] || a - b)[0]; };
      let g = tally(p => p[0] === r.st && p[1] === r.ck && p[2] === r.grade);
      if (g != null) { r.sg = g; r.why = r.grade + ' ขนาดอื่นอยู่กลุ่ม ' + g; return; }
      g = tally(p => p[2] === r.grade);
      if (g != null) { r.sg = g; r.why = r.grade + ' (สถานะ/ลูกค้าอื่น) อยู่กลุ่ม ' + g; return; }
      const lg = Object.keys(per).map(Number).sort((a, b) => per[a] - per[b] || a - b)[0];
      r.sg = lg; per[lg] += r.n; r.why = 'ไม่เคยมีเกรดนี้ → กลุ่มที่ม้วนน้อยสุด';
    });
    return rows;
  }
  function assignRow(r, g) { r.sizes.forEach(w => S.map.set(keyOf(r.st, r.ck, r.grade, w), g)); }
  function unGroupedHtml(ed, stt, GL) {
    const rows = unRows(), tot = rows.reduce((a, r) => a + r.n, 0);
    S._unRows = rows;
    const filt = `<div class="scm-uf">${[['all', 'ทั้งหมด'], ['full', 'ม้วนเต็ม'], ['scrap', 'ม้วนเศษ'], ['fsc', 'FSC']].map(([v, t]) => `<i class="${S.unF === v ? 'on' : ''}" data-scact="unf" data-v="${v}">${t}</i>`).join('')}</div>`;
    let h = `<div class="scm-card scm-main"><div class="scm-head"><span class="scm-gb" style="background:#ff7a1a;color:#fff">ยังไม่มีกลุ่ม</span><h3>รายการที่ควรจัดเข้ากลุ่ม</h3>` +
      (ed && rows.length ? `<button class="scm-all" data-scact="unall">ใช้ตามที่แนะนำทั้งหมด</button>` : '') + '</div>';
    if (!rows.length) h += '<div class="sc-note" style="margin:16px 0">ไม่มีรายการที่ยังไม่มีกลุ่ม ✓</div>';
    else {
      h += '<table class="scm-ut"><thead><tr><th>รายการ</th><th>ม้วน</th><th>แนะนำ</th>' + (ed ? '<th>เลือกกลุ่ม</th>' : '') + '</tr></thead><tbody>' + rows.map((r, i) =>
        `<tr><td><b>${ST[r.st]} · ${r.ck === '' ? 'ทั่วไป' : esc(r.ck)} · ${gNm(r.grade)}</b><div class="sc-note">${rangeText(r.sizes)}</div></td><td><b>${num(r.n)}</b></td>` +
        `<td><span class="scm-sg" style="${gstyle(r.sg)}">${r.sg}</span><div class="sc-note">${esc(r.why)}</div></td>` +
        (ed ? `<td>${GL.map(g => `<span class="scm-ch ${g === r.sg ? 's' : ''}" style="${gstyle(g)}" data-scact="unpick" data-i="${i}" data-g="${g}" title="จัดเข้ากลุ่ม ${g}">${g}</span>`).join('')}</td>` : '') + '</tr>').join('') + '</tbody></table>';
    }
    h += '<div class="sc-note" style="margin-top:10px">เลือกกลุ่มแล้วยังไม่บันทึกจนกว่าจะกดปุ่ม "บันทึก" ด้านบน</div></div>';
    h += `<div class="scm-card scm-sum"><div class="scm-sumh"><h3>ยังไม่มีกลุ่ม</h3><b style="color:#d45f00">${num(tot)} ม้วน</b></div>${filt}` +
      (rows.length ? rows.map(r => `<div class="scm-rl" style="cursor:default"><b>${ST[r.st]} · ${r.ck === '' ? 'ลูกค้าทั่วไป' : esc(r.ck)}</b><span class="scm-rn">${num(r.n)} ม้วน</span><br>${gNm(r.grade)}<br><span class="sc-note">${rangeText(r.sizes)}</span></div>`).join('') : '<div class="sc-note" style="margin-top:12px">ไม่มีรายการ</div>') + '</div>';
    return h;
  }

  function formHtml() {
    const f = S.f, custs = customers(), gs = visGrades(), all = allGrades();
    const prefixes = [...new Set(all.map(g => (g.match(/^[A-Za-z]+/) || [''])[0]).filter(Boolean))].filter(p => all.filter(g => (g.match(/^[A-Za-z]+/) || [''])[0] === p).length >= 2);
    const pv = preview();
    let h = '<div class="scm-st"><i>1</i>สถานะ</div><div class="scm-chips">' + ['full', 'scrap'].map(s => `<span class="scm-chip ${f.st.has(s) ? 'on' : ''}" data-scact="tst" data-v="${s}">${ST[s]}</span>`).join('') + `<span class="scm-chip fsc ${f.fsc ? 'on' : ''}" data-scact="tfsc" title="เลือกม้วน FSC ทั้งหมด (เต็ม+เศษ) แล้วแสดงเฉพาะเกรดแกรม FSC">FSC</span></div>`;
    h += '<div class="scm-st"><i>2</i>ลูกค้า</div><div class="scm-chips">' + custs.map(c => `<span class="scm-chip ${f.cu.has(c) ? 'on' : ''}" data-scact="tcu" data-v="${esc(c)}">${esc(ckName(c))}</span>`).join('') + '<span class="scm-chip add" data-scact="addcust">+ ลูกค้าใหม่</span></div>';
    h += `<div class="scm-st"><i>3</i>เกรดแกรม <span class="sc-note">(เลือกแล้ว ${f.gr.size})</span><input id="scQ" type="text" placeholder="ค้นหาเกรด…" value="${esc(f.q)}" autocomplete="off">
      <span class="scm-q" data-scact="gall">เลือกทั้งหมด</span><span class="scm-q" data-scact="gun">เฉพาะที่ยังไม่มีกลุ่ม</span>${prefixes.map(p => `<span class="scm-q" data-scact="gpre" data-v="${esc(p)}">${esc(p)}</span>`).join('')}<span class="scm-q" data-scact="gclr">ล้าง</span></div>`;
    h += '<div class="scm-gk">' + (gs.length ? gs.map(g => `<label class="${isFSC(g) ? 'fsc' : ''}"><input type="checkbox" data-scgr="${esc(g)}" ${f.gr.has(g) ? 'checked' : ''}><span class="scm-cb"></span>${esc(g)}</label>`).join('') : '<span class="sc-note">ไม่พบเกรดแกรม (เลือกสถานะ/ลูกค้าด้านบนก่อน)</span>') + '</div>';
    h += `<div class="scm-st"><i>4</i>ขนาด <span class="sc-note">คลิก/ลากเลือก · ช่องจาง = กลุ่มอื่นใช้แล้ว</span><span class="scm-q" data-scact="szall">เลือกทั้งหมด</span><span class="scm-q" data-scact="szun">เฉพาะขนาดที่ยังไม่มีกลุ่ม</span><span class="scm-q" data-scact="szclr">ล้าง</span></div>`;
    h += '<div class="scm-strip">' + SIZES.map(sizeCell).join('') + '</div><hr>';
    h += `<div class="scm-act"><button class="scm-add" data-scact="add" ${(pv.add + (f.move ? pv.conf : 0)) ? '' : 'disabled'}>เพิ่มเข้ากลุ่ม ${S.grp}</button><button class="scm-clr" data-scact="fclr" title="ล้างทุกอย่างที่เลือกไว้ในฟอร์ม">ล้างทั้งหมด</button>
      <div class="sc-note" style="font-size:14px">${pv.total ? `จะเพิ่ม <b>${num(pv.add)}</b> รายการ` + (pv.conf ? (f.move ? ` · ย้ายจากกลุ่มอื่น <b>${num(pv.conf)}</b>` : ` · ข้าม ${num(pv.conf)} (อยู่กลุ่มอื่น)`) : '') + (pv.same ? ` · อยู่ในกลุ่มนี้แล้ว ${num(pv.same)}` : '') + ` · ม้วนในสต็อก ${num(pv.rolls)} ม้วน` : 'เลือกสถานะ ลูกค้า เกรด และขนาดให้ครบ'}</div>
      <label class="scm-mv"><input type="checkbox" data-scmove ${f.move ? 'checked' : ''}><span class="scm-cb"></span>ย้ายรายการที่อยู่กลุ่มอื่นมาด้วย</label></div>`;
    return h;
  }

  /* ---------- เหตุการณ์ ---------- */
  let drag = null;
  function applySz(el, mode) {
    const w = +el.dataset.w; if (isNaN(w)) return;
    if (mode === 'add') S.f.sz.add(w); else S.f.sz.delete(w);
  }
  document.addEventListener('pointerdown', e => {
    const c = e.target.closest && e.target.closest('#scRoot .scm-sz'); if (!c || !editable()) return;
    e.preventDefault(); const w = +c.dataset.w; drag = { mode: S.f.sz.has(w) ? 'rm' : 'add' }; applySz(c, drag.mode);
    c.style.cssText = drag.mode === 'add' ? gstyle(S.grp) : ''; c.textContent = drag.mode === 'add' ? '✓' : '';
  });
  document.addEventListener('pointermove', e => {
    if (!drag) return; const t = document.elementFromPoint(e.clientX, e.clientY);
    if (t && t.classList && t.classList.contains('scm-sz')) { applySz(t, drag.mode); t.style.cssText = drag.mode === 'add' ? gstyle(S.grp) : ''; t.textContent = drag.mode === 'add' ? '✓' : ''; }
  });
  document.addEventListener('pointerup', () => { if (drag) { drag = null; render(); } });

  document.addEventListener('click', e => {
    const r = root(); if (!r || !r.contains(e.target)) return;
    const t = e.target.closest('[data-sctab],[data-scact]'); if (!t) return;
    if (t.dataset.sctab) { const nt = +t.dataset.sctab; if (nt === S.tab) return; guardLeave().then(ok => { if (ok) { S.tab = nt; render(); } }); return; }
    act(t.dataset.scact, t.dataset, e);
  });
  document.addEventListener('change', e => {
    const t = e.target; if (!t.closest || !t.closest('#scRoot')) return;
    if (t.dataset.scgr != null && t.hasAttribute('data-scgr')) { t.checked ? S.f.gr.add(t.dataset.scgr) : S.f.gr.delete(t.dataset.scgr); render(); }
    else if (t.hasAttribute('data-scmove')) { S.f.move = t.checked; render(); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'scQ') { S.f.q = e.target.value; render(); } });

  function act(a, d, ev) {
    const ed = editable(), f = S.f;
    if (a === 'grp') { const ng = d.g === 'n' ? 'n' : +d.g; if (ng !== S.grp) resetForm(); S.grp = ng; render(); return; }
    if (a === 'unf') { S.unF = d.v; render(); return; }
    if (!ed) return;
    if (a === 'tst') { f.st.has(d.v) ? f.st.delete(d.v) : f.st.add(d.v); f.gr = new Set([...f.gr].filter(g => allGrades().includes(g))); render(); }
    else if (a === 'tfsc') { if (f.fsc) { f.fsc = false; f.st = new Set(['full']); } else { f.fsc = true; f.st = new Set(['full', 'scrap']); } f.gr = new Set([...f.gr].filter(g => allGrades().includes(g))); render(); }
    else if (a === 'fclr') { resetForm(); render(); }
    else if (a === 'tcu') { f.cu.has(d.v) ? f.cu.delete(d.v) : f.cu.add(d.v); f.gr = new Set([...f.gr].filter(g => allGrades().includes(g))); render(); }
    else if (a === 'addcust') { const v = (prompt('ชื่อลูกค้าใหม่ (ต้องตรงกับชื่อในรายงาน Stock เช่น 01ZBG):') || '').trim(); if (v) { S.custExtra.add(v); f.cu.add(v); render(); } }
    else if (a === 'gall') { visGrades().forEach(g => f.gr.add(g)); render(); }
    else if (a === 'gclr') { f.gr.clear(); render(); }
    else if (a === 'gpre') { allGrades().filter(g => (g.match(/^[A-Za-z]+/) || [''])[0] === d.v).forEach(g => f.gr.add(g)); render(); }
    else if (a === 'gun') {
      const un = new Set(); S.combos.forEach(c => { if (f.st.has(c.st) && f.cu.has(c.ck) && S.map.get(keyOf(c.st, c.ck, c.grade, c.width)) == null) un.add(c.grade); });
      un.forEach(g => f.gr.add(g)); render();
    }
    else if (a === 'szall') { SIZES.forEach(w => f.sz.add(w)); render(); }
    else if (a === 'szclr') { f.sz.clear(); render(); }
    else if (a === 'szun') {
      f.sz.clear(); S.combos.forEach(c => { if (f.st.has(c.st) && f.cu.has(c.ck) && f.gr.has(c.grade) && S.map.get(keyOf(c.st, c.ck, c.grade, c.width)) == null && SIZES.includes(c.width)) f.sz.add(c.width); }); render();
    }
    else if (a === 'add') {
      let n = 0;
      selCombos().forEach(([st, ck, g]) => f.sz.forEach(w => { const k = keyOf(st, ck, g, w), cur = S.map.get(k); if (cur === S.grp) return; if (cur != null && !f.move) return; S.map.set(k, S.grp); n++; }));
      if (n) { S.dirty = true; resetForm(); refreshSizes(); toast('เพิ่มเข้ากลุ่ม ' + S.grp + ' แล้ว ' + num(n) + ' รายการ — อย่าลืมกด "บันทึก" (ล้างช่องเลือกให้แล้ว)'); }
      render();
    }
    else if (a === 'rmrow') {
      ev.stopPropagation(); const r = S.sum[+d.i]; if (!r) return;
      if (!confirm(`ลบ "${ST[r.st]} · ${ckName(r.ck)} · ${r.grades.join(', ')}" ออกจากกลุ่ม ${S.grp} ?`)) return;
      r.grades.forEach(g => r.sizes.forEach(w => S.map.delete(keyOf(r.st, r.ck, g, w)))); S.dirty = true; render();
    }
    else if (a === 'loadrow') { const r = S.sum[+d.i]; if (!r) return; f.st = new Set([r.st]); f.cu = new Set([r.ck]); f.gr = new Set(r.grades); f.sz = new Set(r.sizes); f.q = ''; render(); }
    else if (a === 'gadd') { const g = +d.g; S.added.add(g); S.grp = g; toast('เพิ่มกลุ่ม ' + g + ' แล้ว — กลุ่มจะถูกเก็บเมื่อมีรายการและกด "บันทึก"'); render(); }
    else if (a === 'gdel') { delGroup(+d.g); }
    else if (a === 'unpick') { const r = S._unRows && S._unRows[+d.i]; if (!r) return; assignRow(r, +d.g); toast('จัด ' + r.grade + ' เข้ากลุ่ม ' + d.g + ' แล้ว — อย่าลืมกด "บันทึก"'); render(); }
    else if (a === 'unall') { const rs = S._unRows || []; rs.forEach(r => assignRow(r, r.sg)); toast('จัดตามที่แนะนำ ' + rs.length + ' รายการ — อย่าลืมกด "บันทึก"'); render(); }
    else if (a === 'reset') { dlg({ title: 'ยกเลิกการแก้ไขทั้งหมด ?', body: 'การแก้ไขที่ยังไม่บันทึกจะหายไป', buttons: [{ t: 'ไม่ยกเลิก', v: false }, { t: 'ยกเลิกการแก้ไข', cls: 'pri', v: true }] }).then(v => { if (v) { S.added.clear(); load(); } }); }
    else if (a === 'save') save();
  }

  async function delGroup(g) {
    let items = 0, rolls = 0;
    S.map.forEach((v, k) => { if (v === g) items++; });
    S.combos.forEach(c => { if (S.map.get(keyOf(c.st, c.ck, c.grade, c.width)) === g) rolls += c.n; });
    const v = await dlg({ danger: true, title: `ลบกลุ่ม ${g} ?`,
      body: items ? `กลุ่มนี้มี <b>${num(rolls)} ม้วน</b> (${num(items)} รายการ) รายการเหล่านี้จะ <b>ไม่ถูกลบ</b> แต่จะกลับไปอยู่ "ยังไม่มีกลุ่ม" เพื่อจัดใหม่` : 'กลุ่มนี้ยังว่างอยู่',
      note: 'เลขกลุ่มอื่นไม่ถูกเปลี่ยน (เช่น กลุ่ม 10 ยังเป็นกลุ่ม 10) · รอบตรวจนับที่สร้างไปแล้วไม่กระทบ · ต้องกด "บันทึก" ถึงจะมีผลจริง',
      buttons: [{ t: 'ยกเลิก', v: false }, { t: 'ลบกลุ่ม ' + g, cls: 'red', v: true }] });
    if (!v) return;
    [...S.map.keys()].forEach(k => { if (S.map.get(k) === g) S.map.delete(k); });
    S.added.delete(g); S.grp = 'n'; render();
  }

  /* ---------- บันทึก ---------- */
  async function save(silent) {
    const up = [], del = [];
    S.map.forEach((g, k) => { const o = S.orig.get(k); if (!o || o.g !== g) { const [st, ck, gr, w] = k.split('|'); up.push({ roll_status: st, customer_key: ck, grade: gr, width: Number(w), group_no: g, updated_by: currentUser ? currentUser.id : null, updated_at: new Date().toISOString() }); } });
    S.orig.forEach((o, k) => { if (!S.map.has(k)) del.push(o.id); });
    if (!up.length && !del.length) { S.dirty = false; render(); return true; }
    if (!silent && !confirm(`บันทึก: เพิ่ม/แก้ ${up.length} รายการ, ลบ ${del.length} รายการ ?`)) return false;
    try {
      for (let i = 0; i < del.length; i += 200) { const r = await supabase.from('sc_group_rules').delete().in('id', del.slice(i, i + 200)); if (r.error) throw r.error; }
      for (let i = 0; i < up.length; i += 500) { const r = await supabase.from('sc_group_rules').upsert(up.slice(i, i + 500), { onConflict: 'roll_status,customer_key,grade,width' }); if (r.error) throw r.error; }
    } catch (e) { console.error(e); alert('บันทึกไม่สำเร็จ: ' + (e.message || e)); return false; }
    toast('บันทึกแล้ว'); S.added.clear(); await load(); return true;
  }

  /* ---------- เตือนก่อนออกเมื่อมีการแก้ไขที่ยังไม่บันทึก ---------- */
  async function guardLeave() {
    if (!editable() || pending().n === 0) return true;
    const n = pending().n;
    const v = await dlg({ title: 'มีการแก้ไขที่ยังไม่ได้บันทึก', body: `ออกจากหน้านี้ตอนนี้ การแก้ไข ${num(n)} รายการจะหายไป`,
      buttons: [{ t: 'ออกโดยไม่บันทึก', v: 'discard' }, { t: 'อยู่ต่อ', v: false }, { t: 'บันทึกแล้วออก', cls: 'pri', v: 'save' }] });
    if (v === 'save') return await save(true);
    if (v === 'discard') { S.map = new Map([...S.orig].map(([k, o]) => [k, o.g])); S.added.clear(); S.dirty = false; return true; }
    return false;
  }
  let bypass = false;
  document.addEventListener('click', e => {
    if (bypass) return;
    const b = e.target.closest && e.target.closest('.nav button[data-tab], .sb-item[data-tab]'); if (!b) return;
    const r = root(); if (!r || r.offsetParent === null || b.dataset.tab === 'sc' || !editable() || pending().n === 0) return;
    e.preventDefault(); e.stopImmediatePropagation();
    guardLeave().then(ok => { if (ok) { bypass = true; try { b.click(); } finally { bypass = false; } } });
  }, true);
  window.addEventListener('beforeunload', e => { if (editable() && pending().n > 0) { e.preventDefault(); e.returnValue = ''; } });

  window.initScTab = function () { if (!S.loaded) load(); else render(); };
  window.__sc = S; window.__scRender = render;
})();

/* =====================================================================
   sc2.js — ตรวจนับ Stock ม้วนกระดาษ  (แท็บ 2 รอบตรวจนับ + แท็บ 3 ตรวจนับ/พิมพ์ใบตรวจนับ)
   ต้องรัน sc_setup.sql และ sc_patch1.sql ใน Supabase ก่อน
   ===================================================================== */
(function () {
  const COL = { 0:'#64748b', 1:'#4f7fd6', 2:'#3aa3c4', 3:'#3f9f6b', 4:'#a3bd45', 5:'#e2b842', 6:'#e5883e', 7:'#d35f5f', 8:'#d67ea6', 9:'#8b72c6', n:'#e5883e' };
  const DK = { 4:1, 5:1 };
  const STL = { full: 'เต็ม', scrap: 'เศษ', waiting: 'รอกรอ' };
  const PAGE = 100;
  const R = { rounds: [], dates: [], stats: {}, loaded: false, loading: false, rid: null, items: [], checks: new Map(), alerts: [], names: new Map(),
              f: { g: 'all', st: 'all', fd: 'all', sz: 'all', q: '' }, page: 0, form: false, busy: false, modal: null, detailLoading: false };
  const ed = () => typeof isAdmin === 'function' && isAdmin();
  const body = () => document.getElementById('scBody');
  const E = s => esc(s == null ? '' : s);
  const thDate = d => { if (!d) return '-'; const [y, m, dd] = String(d).slice(0, 10).split('-'); return `${dd}/${m}/${+y + 543}`; };
  const rname = r => (r.is_test ? 'ทดสอบ ' : '') + 'ครั้งที่ ' + r.round_no + ' / ' + r.round_year;
  const gLabel = g => g === 0 ? 'รอกรอ' : g == null || g === 'n' ? 'ยังไม่มีกลุ่ม' : 'กลุ่ม ' + g;
  const gStyle = g => `background:${COL[g]};color:${DK[g] ? '#26324d' : '#fff'}`;
  const curRound = () => R.rounds.find(r => r.id === R.rid);
  const num = n => Number(n || 0).toLocaleString();

  function toast(msg, bad) {
    let t = document.getElementById('scToast');
    if (!t) { t = document.createElement('div'); t.id = 'scToast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast.h); toast.h = setTimeout(() => t.className = '', 3200);
  }
  const go = tab => { window.__sc.tab = tab; window.__scRender(); };

  /* ---------- รอบ ---------- */
  async function cnt(q) { const r = await q; if (r.error) throw r.error; return r.count || 0; }
  async function loadRounds() {
    R.loading = true;
    try {
      const r = await supabase.from('sc_rounds').select('*').order('created_at', { ascending: false });
      if (r.error) throw r.error;
      R.rounds = r.data || [];
      try { const d = await supabase.rpc('sc_stock_dates'); R.dates = d.error ? [] : (d.data || []); } catch (e) { R.dates = []; }
      await Promise.all(R.rounds.map(async x => {
        const [total, none, found] = await Promise.all([
          cnt(supabase.from('sc_items').select('id', { count: 'exact', head: true }).eq('round_id', x.id)),
          cnt(supabase.from('sc_items').select('id', { count: 'exact', head: true }).eq('round_id', x.id).is('group_no', null)),
          cnt(supabase.from('sc_checks').select('id', { count: 'exact', head: true }).eq('round_id', x.id).eq('found', true))]);
        R.stats[x.id] = { total, none, found };
      }));
      R.loaded = true;
    } catch (e) { console.error(e); toast('โหลดรอบไม่สำเร็จ: ' + (e.message || e), true); R.loaded = false; }
    R.loading = false;
  }
  async function loadDetail(rid) {
    R.detailLoading = true; R.rid = rid; draw();
    try {
      const [items, checks, al] = await Promise.all([
        fetchAllRows(() => supabase.from('sc_items').select('*').eq('round_id', rid).order('id')),
        fetchAllRows(() => supabase.from('sc_checks').select('*').eq('round_id', rid).order('id')),
        fetchAllRows(() => supabase.from('sc_alerts').select('*').eq('round_id', rid).order('id'))]);
      R.items = items; R.alerts = al; R.checks = new Map();
      checks.forEach(c => { if (c.found) R.checks.set(String(c.sn), c); });
      try {
        const p = await supabase.from('profiles').select('id,full_name');
        if (!p.error) (p.data || []).forEach(u => R.names.set(u.id, u.full_name || ''));
      } catch (e) { /* ไม่มีสิทธิ์อ่านชื่อ ก็ข้าม */ }
      R.f = { g: 'all', st: 'all', fd: 'all', sz: 'all', q: '' }; R.page = 0;
    } catch (e) { console.error(e); toast('โหลดรายการม้วนไม่สำเร็จ: ' + (e.message || e), true); }
    R.detailLoading = false; draw();
  }

  /* ---------- วาด ---------- */
  function draw() {
    const el = body(); if (!el) return;
    if (!R.loaded && !R.loading) { el.innerHTML = '<div class="sc-msg">กำลังโหลด…</div>'; loadRounds().then(draw); return; }
    if (R.loading) { el.innerHTML = '<div class="sc-msg">กำลังโหลด…</div>'; return; }
    if (window.__sc.tab === 5) { spInit(); el.innerHTML = spHtml(); }
    else if (window.__sc.tab === 2) el.innerHTML = roundsHtml(); else detailDraw(el);
  }

  function roundCard(r, big) {
    const s = R.stats[r.id] || { total: 0, none: 0, found: 0 }, p = s.total ? Math.round(s.found * 100 / s.total) : 0, open = r.status === 'open';
    let h = `<div class="sc-rc ${open ? 'open' : ''}" data-rround="${r.id}"><div class="sc-rch"><b>${E(rname(r))}</b>
      ${r.is_test ? '<span class="sc-tg test">ทดสอบ</span>' : '<span class="sc-tg real">นับจริง</span>'}
      <span class="sc-tg ${open ? 'full' : 'closed'}">${open ? 'เปิดนับ' : 'ปิดรอบ'}</span><span class="sc-note" style="margin-left:auto">Stock ${thDate(r.stock_date)}</span></div>
      <div class="sc-nums"><div><span>ม้วนทั้งหมด</span><b>${num(s.total)}</b></div><div><span>นับแล้ว</span><b style="color:#16a34a">${num(s.found)}</b></div>
      <div><span>ยังไม่มีกลุ่ม</span><b style="color:${s.none ? '#d96a00' : 'inherit'}">${num(s.none)}</b></div><div><span>ความคืบหน้า</span><b>${p}%</b></div></div>
      <div class="sc-bar"><u style="width:${p}%"></u></div>${r.note ? `<div class="sc-note" style="margin-top:6px">หมายเหตุ: ${E(r.note)}</div>` : ''}
      <div class="sc-rbtn"><button class="sc-btn pri2" data-ract="open" data-id="${r.id}">${open ? 'เปิดหน้านับ ›' : 'ดูสรุป ›'}</button>`;
    if (ed() && open) {
      h += `<button class="sc-btn" data-ract="regroup" data-id="${r.id}" title="จัดกลุ่มม้วนในรอบนี้ใหม่ตามกฎล่าสุด">จัดกลุ่มใหม่ตามกฎ</button>`;
      if (r.is_test) h += `<button class="sc-btn" data-ract="reset" data-id="${r.id}">รีเซ็ตผลนับ</button>`;
      h += `<button class="sc-btn" data-ract="close" data-id="${r.id}">ปิดรอบ</button>`;
    }
    if (ed() && r.is_test) h += `<button class="sc-btn dng" data-ract="del" data-id="${r.id}">ลบรอบทดสอบ</button>`;
    return h + '</div></div>';
  }

  function roundsHtml() {
    const open = R.rounds.filter(r => r.status === 'open').sort((a, b) => (a.is_test - b.is_test) || (b.id - a.id));
    const closed = R.rounds.filter(r => r.status !== 'open');
    let h = '<div class="sc-top"><h2>รอบตรวจนับ</h2>' + (ed() ? '<button class="sc-btn pri2" data-ract="form">+ สร้างรอบใหม่</button>' : '') +
      '<span class="sc-note">คลิกที่การ์ดเพื่อเข้าไปดูรายละเอียด/ตรวจนับ/พิมพ์ใบตรวจนับ</span></div>';
    if (R.form && ed()) h += formHtml();
    h += '<div class="sc-rgrid"><div>' + (open.length ? open.map(r => roundCard(r)).join('') : '<div class="sc-msg">ยังไม่มีรอบที่เปิดนับ' + (ed() ? ' — กด "+ สร้างรอบใหม่"' : '') + '</div>') + '</div>';
    h += '<div class="sc-pn" style="display:block"><b>รอบที่ปิดแล้ว</b>' + (closed.length ? closed.map(r => {
      const s = R.stats[r.id] || { total: 0, found: 0 };
      return `<div class="sc-past" data-rround="${r.id}">${E(rname(r))} · ${num(s.total)} ม้วน · ${s.total ? Math.round(s.found * 100 / s.total) : 0}% <span class="sc-note">ดูสรุป ›</span></div>`;
    }).join('') : '<div class="sc-note" style="margin-top:8px">—</div>') + '</div></div>';
    return h;
  }

  function nextNo(isTest, year) {
    const m = R.rounds.filter(r => !!r.is_test === isTest && r.round_year === year).map(r => r.round_no);
    return (m.length ? Math.max(...m) : 0) + 1;
  }
  function formHtml() {
    const y = new Date().getFullYear() + 543;
    return `<div class="sc-pn sc-form"><b>สร้างรอบใหม่</b>
      <label>ประเภท <select id="rfType"><option value="test">ทดสอบ</option><option value="real">นับจริง</option></select></label>
      <label>ครั้งที่ <input id="rfNo" type="number" min="1" style="width:70px" value="${nextNo(true, y)}"></label>
      <label>ปี (พ.ศ.) <input id="rfYear" type="number" style="width:90px" value="${y}"></label>
      <label>ใช้ Stock วันที่ ${(R.dates && R.dates.length) ? '<select id="rfDate">' + R.dates.map(d => `<option value="${E(d.stock_date)}">${thDate(d.stock_date)} (${num(d.rolls)} ม้วน)</option>`).join('') + '</select>' : `<input id="rfDate" type="date" value="${E(window.__sc.stockDate || '')}">`}</label>
      <label>หมายเหตุ <input id="rfNote" type="text" style="width:200px" placeholder="(ถ้ามี)"></label>
      <button class="sc-btn pri2" data-ract="create">สร้างรอบ + เก็บรายการม้วน</button><button class="sc-btn" data-ract="form">ยกเลิก</button></div>`;
  }

  /* ---------- รายละเอียด / ตรวจนับ ---------- */
  function detailDraw(el) {
    const r = curRound();
    if (!r) {
      const open = R.rounds.filter(x => x.status === 'open' && !x.is_test)[0] || R.rounds.filter(x => x.status === 'open')[0];
      el.innerHTML = '<div class="sc-msg">เลือกรอบที่แท็บ "2 รอบตรวจนับ"' + (open ? `<br><br><button class="sc-btn pri2" data-ract="open" data-id="${open.id}">เปิด ${E(rname(open))}</button>` : '') + '</div>';
      return;
    }
    if (R.detailLoading) { el.innerHTML = '<div class="sc-msg">กำลังโหลดรายการม้วน…</div>'; return; }
    const open = r.status === 'open';
    el.innerHTML = `<div class="sc-top"><button class="sc-btn" data-ract="back">‹ รอบทั้งหมด</button><h2>${E(rname(r))}</h2>
      ${r.is_test ? '<span class="sc-tg test">ทดสอบ</span>' : '<span class="sc-tg real">นับจริง</span>'}<span class="sc-tg ${open ? 'full' : 'closed'}">${open ? 'เปิดนับ' : 'ปิดรอบ'}</span>
      <span class="sc-note">Stock ${thDate(r.stock_date)}</span>
      <span style="margin-left:auto;display:flex;gap:8px"><button class="sc-btn pri2" data-ract="print">พิมพ์ใบตรวจนับ</button>
      <button class="sc-btn" data-ract="label">พิมพ์ป้ายม้วน</button>
      <button class="sc-btn" data-ract="alerts">ม้วนที่พบแต่ไม่มีใน Stock (${R.alerts.length})</button></span></div>
      <div id="scGroups"></div><div id="scFilters"></div><div id="scTable"></div>`;
    groupsDraw(); filtersDraw(); tableDraw();
  }

  function groupStats() {
    const m = new Map(); const add = k => { if (!m.has(k)) m.set(k, { total: 0, found: 0 }); return m.get(k); };
    R.items.forEach(i => { const k = i.group_no == null ? 'n' : i.group_no; const o = add(k); o.total++; if (R.checks.has(String(i.sn))) o.found++; });
    return m;
  }
  function groupsDraw() {
    const el = document.getElementById('scGroups'); if (!el) return;
    const m = groupStats(); const keys = [...m.keys()].sort((a, b) => (a === 'n') - (b === 'n') || (a === 0 ? 1 : 0) - (b === 0 ? 1 : 0) || a - b);
    const tot = R.items.length, f = R.checks.size;
    let h = `<div class="sc-gcards"><div class="sc-gc ${R.f.g === 'all' ? 'sel' : ''}" data-rg="all"><b>ทุกกลุ่ม</b><span>${num(f)} / ${num(tot)}</span><div class="sc-bar"><u style="width:${tot ? f * 100 / tot : 0}%"></u></div></div>`;
    keys.forEach(k => {
      const o = m.get(k), p = o.total ? o.found * 100 / o.total : 0;
      h += `<div class="sc-gc ${String(R.f.g) === String(k) ? 'sel' : ''}" data-rg="${k}"><b><i style="${gStyle(k)}"></i>${E(gLabel(k === 'n' ? 'n' : k))}</b><span>${num(o.found)} / ${num(o.total)} · ${Math.round(p)}%</span><div class="sc-bar"><u style="width:${p}%"></u></div></div>`;
    });
    el.innerHTML = h + '</div>';
  }
  function filtersDraw() {
    const el = document.getElementById('scFilters'); if (!el) return;
    const sizes = [...new Set(R.items.map(i => Number(i.width)))].filter(x => !isNaN(x)).sort((a, b) => a - b);
    const sel = (id, v, opts) => `<select id="${id}">` + opts.map(([k, t]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${t}</option>`).join('') + '</select>';
    el.innerHTML = `<div class="sc-pn sc-fl">
      <label>สถานะ ${sel('rfSt', R.f.st, [['all', 'ทั้งหมด'], ['full', 'เต็ม'], ['scrap', 'เศษ'], ['waiting', 'รอกรอ']])}</label>
      <label>ผลนับ ${sel('rfFd', R.f.fd, [['all', 'ทั้งหมด'], ['yes', 'พบแล้ว'], ['no', 'ยังไม่พบ']])}</label>
      <label>ขนาด ${sel('rfSz', R.f.sz, [['all', 'ทุกขนาด'], ...sizes.map(s => [s, s + '"'])])}</label>
      <label class="sc-sr">ค้นหา/สแกนเบอร์ม้วน <input id="rfQ" type="text" placeholder="พิมพ์เบอร์ม้วนแล้วกด Enter เพื่อยืนยัน 'พบ'" value="${E(R.f.q)}" autocomplete="off"></label></div>`;
  }
  function filtered() {
    const f = R.f, q = f.q.trim().toLowerCase();
    return R.items.filter(i => {
      if (f.g !== 'all' && String(i.group_no == null ? 'n' : i.group_no) !== String(f.g)) return false;
      if (f.st !== 'all' && i.roll_status !== f.st) return false;
      if (f.sz !== 'all' && Number(i.width) !== Number(f.sz)) return false;
      const fd = R.checks.has(String(i.sn));
      if (f.fd === 'yes' && !fd) return false; if (f.fd === 'no' && fd) return false;
      if (q && !String(i.sn).toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => Number(a.width) - Number(b.width) || String(a.grade).localeCompare(String(b.grade)) || String(a.sn).localeCompare(String(b.sn)));
  }
  function tableDraw() {
    const el = document.getElementById('scTable'); if (!el) return;
    const r = curRound(), open = r && r.status === 'open', list = filtered(), pages = Math.max(1, Math.ceil(list.length / PAGE));
    if (R.page >= pages) R.page = pages - 1;
    const rows = list.slice(R.page * PAGE, R.page * PAGE + PAGE);
    let h = `<div class="sc-tbw"><table class="sc-tb"><thead><tr><th>LOC.</th><th>สถานะ</th><th>Size</th><th>Grade</th><th>เบอร์ม้วน</th><th style="text-align:center">พบ (✓)</th><th>Dia.</th><th>Kg.</th><th>กลุ่ม</th><th>ผู้ตรวจ</th><th></th></tr></thead><tbody>`;
    rows.forEach(i => {
      const c = R.checks.get(String(i.sn)), who = c ? (R.names.get(c.checked_by) || '') : '';
      h += `<tr class="${c ? 'ok' : ''}"><td>${E(i.loc || '—')}</td><td>${E(STL[i.roll_status] || i.roll_status)}${i.customer_key ? ' · ' + E(i.customer_key) : ''}</td><td>${E(i.width)}"</td><td>${E(i.grade)}</td><td class="sn">${E(i.sn)}</td>
        <td style="text-align:center"><input type="checkbox" data-rchk="${E(i.sn)}" ${c ? 'checked' : ''} ${open ? '' : 'disabled'}></td><td>${E(i.dimeter == null ? '—' : i.dimeter)}</td><td>${E(i.kgs == null ? '—' : i.kgs)}</td>
        <td><span class="sc-gm" style="${gStyle(i.group_no == null ? 'n' : i.group_no)}">${i.group_no == null ? '?' : i.group_no === 0 ? 'รอ' : i.group_no}</span></td><td>${E(who)}</td><td><button class="sc-lbl" data-rlabel="${E(i.sn)}" title="พิมพ์ป้ายม้วนนี้">ป้าย</button></td></tr>`;
    });
    if (!rows.length) h += '<tr><td colspan="11" class="sc-msg">ไม่พบรายการ</td></tr>';
    h += `</tbody></table></div><div class="sc-pg"><span>${num(list.length)} ม้วน · พบแล้ว ${num(list.filter(i => R.checks.has(String(i.sn))).length)}</span>
      <button class="sc-btn" data-rpg="-1" ${R.page <= 0 ? 'disabled' : ''}>‹</button><span>หน้า ${R.page + 1} / ${pages}</span><button class="sc-btn" data-rpg="1" ${R.page >= pages - 1 ? 'disabled' : ''}>›</button></div>`;
    el.innerHTML = h;
  }

  /* ---------- ติ๊ก "พบ" ---------- */
  async function setFound(sn, on, quiet) {
    const r = curRound(); if (!r || r.status !== 'open') return false;
    sn = String(sn);
    if (on) {
      const row = { round_id: r.id, sn, found: true, checked_by: currentUser ? currentUser.id : null, checked_at: new Date().toISOString() };
      const x = await supabase.from('sc_checks').upsert(row, { onConflict: 'round_id,sn' });
      if (x.error) { toast('บันทึกไม่สำเร็จ: ' + x.error.message, true); return false; }
      R.checks.set(sn, row);
    } else {
      if (!ed()) {
        const pw = await askPassword('ยกเลิก "พบ" ของม้วน ' + sn + ' — ใส่รหัสผ่านของคุณเพื่อยืนยัน');
        if (pw == null) return false;
        const v = await supabase.auth.signInWithPassword({ email: currentUser.email, password: pw });
        if (v.error) { toast('รหัสผ่านไม่ถูกต้อง', true); return false; }
      }
      const x = await supabase.from('sc_checks').delete().eq('round_id', r.id).eq('sn', sn);
      if (x.error) { toast('ลบไม่สำเร็จ: ' + x.error.message, true); return false; }
      R.checks.delete(sn);
    }
    if (R.stats[r.id]) R.stats[r.id].found = R.checks.size;
    return true;
  }
  function askPassword(msg) {
    return new Promise(res => {
      const d = document.createElement('div'); d.className = 'sc-ovl';
      d.innerHTML = `<div class="sc-dlg"><p>${E(msg)}</p><input type="password" id="scPw" autocomplete="current-password"><div class="sc-dlgb"><button class="sc-btn pri2" id="scPwOk">ยืนยัน</button><button class="sc-btn" id="scPwNo">ยกเลิก</button></div></div>`;
      document.body.appendChild(d); const i = d.querySelector('#scPw'); i.focus();
      const done = v => { d.remove(); res(v); };
      d.querySelector('#scPwOk').onclick = () => done(i.value); d.querySelector('#scPwNo').onclick = () => done(null);
      i.addEventListener('keydown', e => { if (e.key === 'Enter') done(i.value); if (e.key === 'Escape') done(null); });
    });
  }

  async function searchEnter() {
    const q = R.f.q.trim(); if (!q) return;
    const r = curRound(); if (!r || r.status !== 'open') { toast('รอบนี้ปิดแล้ว', true); return; }
    const hit = R.items.find(i => String(i.sn).toLowerCase() === q.toLowerCase());
    if (hit) {
      if (R.checks.has(String(hit.sn))) { toast('ม้วน ' + hit.sn + ' ติ๊ก "พบ" ไปแล้ว'); }
      else if (await setFound(hit.sn, true)) toast('✓ พบ ' + hit.sn + ' · ' + hit.grade + ' ' + hit.width + '" · ' + (STL[hit.roll_status] || '') + ' · ' + gLabel(hit.group_no));
      R.f.q = ''; filtersDraw(); document.getElementById('rfQ').focus(); groupsDraw(); tableDraw();
    } else {
      if (!confirm('ไม่พบเบอร์ม้วน "' + q + '" ในรายการ Stock ของรอบนี้\nบันทึกเป็น "ม้วนที่พบแต่ไม่มีใน Stock" ?')) return;
      const row = { round_id: r.id, sn: q, checked_by: currentUser ? currentUser.id : null, note: 'พบแต่ไม่มีใน Stock' };
      const x = await supabase.from('sc_alerts').insert(row).select();
      if (x.error) { toast('บันทึกไม่สำเร็จ: ' + x.error.message, true); return; }
      R.alerts.push((x.data && x.data[0]) || row); toast('บันทึกแล้ว: ' + q + ' (พบแต่ไม่มีใน Stock)');
      if (typeof pushNotification === 'function') pushNotification({ kind: 'count', severity: 'action', audience: 'all', title: 'ตรวจนับ Stock: พบม้วนที่ไม่มีใน Stock',
        detail: 'ม้วน ' + q + ' (รวมรอบนี้ ' + R.alerts.length + ' ม้วน)', link_tab: 'sc', link_label: 'ไปที่ตรวจนับ Stock', dedupe_key: 'sc_alert:' + r.id + ':' + q });
      R.f.q = ''; filtersDraw(); document.getElementById('rfQ').focus(); tableDraw();
      const b = [...document.querySelectorAll('[data-ract="alerts"]')][0]; if (b) b.textContent = 'ม้วนที่พบแต่ไม่มีใน Stock (' + R.alerts.length + ')';
    }
  }

  /* ---------- พิมพ์ใบตรวจนับ ---------- */
  function printModal() {
    const base = R.items.filter(i => (R.f.g === 'all' || String(i.group_no == null ? 'n' : i.group_no) === String(R.f.g)) && (R.f.st === 'all' || i.roll_status === R.f.st));
    const by = new Map(); base.forEach(i => { const w = Number(i.width); by.set(w, (by.get(w) || 0) + 1); });
    const sizes = [...by.keys()].sort((a, b) => a - b);
    const d = document.createElement('div'); d.className = 'sc-ovl';
    d.innerHTML = `<div class="sc-dlg wide"><h3>พิมพ์ใบตรวจนับ</h3>
      <p class="sc-note">ขอบเขต: ${R.f.g === 'all' ? 'ทุกกลุ่ม' : E(gLabel(R.f.g === 'n' ? 'n' : +R.f.g))} · สถานะ ${R.f.st === 'all' ? 'ทั้งหมด' : STL[R.f.st]} · ${num(base.length)} ม้วน (เปลี่ยนที่ตัวกรองด้านนอกก่อนกดพิมพ์ได้)</p>
      <div class="sc-psz"><label><input type="checkbox" id="pzAll" checked> <b>เลือกทุกขนาด</b></label>
      ${sizes.map(s => `<label><input type="checkbox" class="pz" value="${s}" checked> ${s}" <small>(${by.get(s)})</small></label>`).join('')}</div>
      <label style="display:block;margin:8px 0"><input type="checkbox" id="pzMark"> แสดงเครื่องหมาย ✓ ที่พบแล้ว (ปกติเว้นว่างให้ติ๊กด้วยมือ)</label>
      <div class="sc-dlgb"><button class="sc-btn pri2" id="pzGo">พรีวิว / พิมพ์</button><button class="sc-btn" id="pzNo">ปิด</button></div></div>`;
    document.body.appendChild(d);
    const boxes = () => [...d.querySelectorAll('.pz')];
    d.querySelector('#pzAll').onchange = e => boxes().forEach(b => b.checked = e.target.checked);
    d.querySelector('#pzNo').onclick = () => d.remove();
    d.querySelector('#pzGo').onclick = () => {
      const sel = new Set(boxes().filter(b => b.checked).map(b => Number(b.value)));
      if (!sel.size) { toast('เลือกอย่างน้อย 1 ขนาด', true); return; }
      const w = window.open('', '_blank');
      if (!w) { toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กดอนุญาต pop-up แล้วลองใหม่', true); return; }
      w.document.open(); w.document.write(printHtml(base.filter(i => sel.has(Number(i.width))), d.querySelector('#pzMark').checked)); w.document.close();
      d.remove();
    };
  }
  function printHtml(list, mark, sp) {
    const r = (sp && sp.round) || curRound(), now = new Date();
    const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const gtxt = R.f.g === 'all' ? 'ทั้งหมด' : gLabel(R.f.g === 'n' ? 'n' : +R.f.g);
    const stxt = R.f.st === 'all' ? '' : ' (' + STL[R.f.st] + ')';
    const by = new Map(); list.forEach(i => { const w = Number(i.width); if (!by.has(w)) by.set(w, []); by.get(w).push(i); });
    let secs = '';
    [...by.keys()].sort((a, b) => a - b).forEach(w => {
      const rows = by.get(w).sort((a, b) => String(a.grade).localeCompare(String(b.grade)) || String(a.sn).localeCompare(String(b.sn)));
      secs += `<div class="size-section"><div class="size-header">Size ${w}" จำนวน ${rows.length} ม้วน</div><table><colgroup><col style="width:20mm"><col style="width:20mm"><col style="width:18mm"><col style="width:20mm"><col style="width:48mm"><col style="width:20mm"><col style="width:24mm"><col style="width:24mm">${sp ? '<col style="width:16mm">' : ''}</colgroup>
        <thead><tr><th>LOC.</th><th>สถานะ</th><th>Size</th><th>Grade</th><th>เบอร์ม้วน</th><th style="text-align:center">พบ(✓)</th><th>Dia.</th><th>Kg.</th>${sp ? '<th style="text-align:center">กลุ่ม</th>' : ''}</tr></thead><tbody>` +
        rows.map(i => `<tr><td>${E(i.loc || '—')}</td><td>${E(STL[i.roll_status] || '—')}</td><td>${E(i.width)}"</td><td>${E(i.grade || '—')}</td><td class="sn">${E(i.sn)}</td><td style="text-align:center">${mark && R.checks.has(String(i.sn)) ? '✓' : ''}</td><td>${E(i.dimeter == null ? '—' : i.dimeter)}</td><td>${E(i.kgs == null ? '—' : i.kgs)}</td>${sp ? `<td style="text-align:center;font-weight:700">${i.group_no == null ? '—' : i.group_no === 0 ? 'รอกรอ' : E(i.group_no)}</td>` : ''}</tr>`).join('') + '</tbody></table></div>';
    });
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>ใบตรวจนับ</title><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet"><style>
@page{size:A4 portrait;margin:11mm 8mm 10mm 8mm;@bottom-center{content:"หน้า " counter(page) " / " counter(pages);font-size:12px;color:#555}}@page :first{margin-top:15mm}
*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Sarabun','Segoe UI',system-ui,sans-serif;background:#fff;font-size:16px;line-height:1.2;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{position:sticky;top:0;background:#0a3a9e;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;font-size:15px}.bar button{background:#ff7a1a;color:#fff;border:0;border-radius:8px;padding:7px 20px;font-size:15px;font-weight:700;cursor:pointer;font-family:inherit}
.page{padding:8px 12px}.header-main{font-size:24px;font-weight:700;text-align:center;margin-bottom:18px;line-height:1.5;padding-top:4px}
.header-sub{display:flex;justify-content:flex-end}.right-section{text-align:right}.group-info{font-size:20px;font-weight:600;margin-bottom:18px}
.signature{font-size:16px;font-weight:500;line-height:2}.line{border-bottom:1px solid #1a2a3a;width:160px;display:inline-block;margin-left:8px;height:22px}
.note{font-size:14px;color:#333;margin:2px 0 4px;padding:3px 10px;background:#f8faff;border-left:4px solid #1a4b6d}
.size-header{font-size:18px;font-weight:700;margin-top:8px;margin-bottom:2px;padding-left:4px;break-after:avoid;page-break-after:avoid}
table{width:100%;border-collapse:collapse;font-size:16px;border:1px solid #666;table-layout:fixed}thead{display:table-header-group;break-after:avoid}tr{break-inside:avoid;page-break-inside:avoid}
th,td{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:3px 6px;border:1px solid #666;text-align:left;font-size:16px}th{background:#e9edf4;font-weight:600}.sn{font-weight:700}
.wm{display:inline-block;border:2px solid #c00;color:#c00;font-size:16px;padding:0 10px;border-radius:6px;margin-left:10px;vertical-align:middle}
@media print{.bar{display:none}.page{padding:0}}</style></head><body>
<div class="bar"><button onclick="window.print()">🖨 พิมพ์</button><span>ใบตรวจนับ — หน้าต่างพิมพ์จะเด้งขึ้นเอง · เลือกเครื่องพิมพ์ แล้วกด Print (ถ้าไม่เด้ง กดปุ่มพิมพ์)</span></div>
<div class="page"><div class="header-main">ตรวจนับ STOCK : ${r.is_test ? '' : ''}ครั้งที่ ${E(r.round_no)} | วันที่ ${thDate(r.stock_date)} เวลา ${time}${r.is_test ? '<span class="wm">ทดสอบ</span>' : ''}</div>
<div class="header-sub"><div class="right-section"><div class="group-info">${sp ? 'รายการพิเศษ' : E(gtxt) + E(stxt)} : จำนวน ${list.length} ม้วน</div>
<div class="signature"><div>ผู้ตรวจนับแผนกคลังลูกกระดาษ <span class="line"></span></div><div>ผู้ตรวจนับแผนกบัญชี <span class="line"></span></div></div></div></div>
<div class="note">หมายเหตุ : เมื่อตรวจสอบพบม้วนกระดาษให้ทำเครื่องหมาย ✓ ในช่องพบ(✓) กรณีไม่พบให้เว้นเอาไว้</div>${secs}</div>
<script>window.addEventListener('load',function(){var f=(document.fonts&&document.fonts.ready)?document.fonts.ready:Promise.resolve();f.then(function(){setTimeout(function(){window.print()},500)})})<\/script></body></html>`;
  }

  function alertsModal() {
    const d = document.createElement('div'); d.className = 'sc-ovl';
    d.innerHTML = `<div class="sc-dlg wide"><h3>ม้วนที่พบแต่ไม่มีใน Stock (${R.alerts.length})</h3><div style="max-height:50vh;overflow:auto"><table class="sc-tb"><thead><tr><th>เบอร์ม้วน</th><th>หมายเหตุ</th><th>ผู้ตรวจ</th><th>เวลา</th></tr></thead><tbody>` +
      (R.alerts.length ? R.alerts.map(a => `<tr><td class="sn">${E(a.sn)}</td><td>${E(a.note || '')}</td><td>${E(R.names.get(a.checked_by) || '')}</td><td>${E(String(a.created_at || '').slice(0, 16).replace('T', ' '))}</td></tr>`).join('') : '<tr><td colspan="4" class="sc-msg">ยังไม่มี</td></tr>') +
      '</tbody></table></div><div class="sc-dlgb"><button class="sc-btn" id="alX">ปิด</button></div></div>';
    document.body.appendChild(d); d.querySelector('#alX').onclick = () => d.remove();
  }

  /* ---------- พิมพ์ป้ายม้วน (A5, 10 ดวง/แผ่น) ---------- */
  function labelHtml(i) {
    const grade = String(i.grade || '').trim(), w = i.width == null ? '' : String(i.width).trim();
    const gs = grade && w ? `${grade}-${w}"` : grade || (w ? w + '"' : '');
    const dia = i.dimeter ? 'Dia. ' + i.dimeter : 'Dia. —';
    const grp = i.group_no == null ? '' : gLabel(i.group_no);
    const one = idx => `<div class="label"><div class="main"><div class="roll-row"><span>${E(i.sn)}</span>${idx === 0 ? '<span class="star">***</span>' : ''}</div>
      <div class="grade-row">${E(gs)}</div><div class="dia-row">${E(dia)}</div><div class="sign-row">ลงชื่อจนท.บัญชี:</div><div class="place-row">สถานที่พบ / กลุ่ม:</div></div>
      <div class="side"><span>${E(grp)}</span></div></div>`;
    let ls = ''; for (let k = 0; k < 10; k++) ls += one(k);
    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>ป้ายม้วน ${E(i.sn)}</title><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet"><style>
*{box-sizing:border-box;margin:0;padding:0}body{background:#e9edf4;font-family:'Sarabun',sans-serif}
.bar{position:sticky;top:0;background:#0a3a9e;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;font-size:15px;z-index:2}.bar button{background:#ff7a1a;color:#fff;border:0;border-radius:8px;padding:7px 20px;font-size:15px;font-weight:700;cursor:pointer;font-family:inherit}
.wrap{display:flex;justify-content:center;padding:20px}
.label-page{width:148mm;height:210mm;padding:4mm;background:#fff;box-shadow:0 4px 20px #00000026;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:repeat(5,1fr);align-content:center;color:#000;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.label{border:.75pt solid #000;margin:-.375pt;display:flex;overflow:hidden;background:#fff;width:100%;height:100%}
.label .main{flex:1;display:grid;grid-template-rows:11fr 8.8fr 8.8fr 6.7fr 6.7fr;min-width:0;height:100%}
.label .main>div{padding:0 1.5mm;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;display:flex;align-items:center;justify-content:center}
.label .side{width:11mm;border-left:.75pt solid #000;display:flex;align-items:center;justify-content:center;height:100%;flex-shrink:0;overflow:hidden}
.label .side span{transform:rotate(-90deg);white-space:nowrap;font-size:15pt;font-weight:500;letter-spacing:.5px;display:inline-block}
.label .roll-row{background:#e8e8e8;border-bottom:.75pt solid #000;font-size:17pt;font-weight:700;position:relative;padding:0 12mm}
.label .roll-row .star{font-size:15pt;position:absolute;right:1.5mm;top:50%;transform:translateY(-50%)}
.label .grade-row{font-size:15pt;font-weight:600;border-bottom:.5pt solid #000}
.label .dia-row{font-size:13pt;border-bottom:.5pt solid #000}
.label .main>.sign-row{font-size:9pt;border-bottom:.5pt solid #000;justify-content:flex-start;text-align:left}
.label .main>.place-row{font-size:9pt;justify-content:flex-start;text-align:left}
@media print{@page{size:A5 portrait;margin:0}html,body{background:#fff;width:148mm;height:210mm;overflow:hidden}.bar{display:none}.wrap{padding:0}.label-page{box-shadow:none}}
</style></head><body><div class="bar"><button onclick="window.print()">🖨 พิมพ์</button><span>ป้ายม้วน ${E(i.sn)} — หน้าต่างพิมพ์จะเด้งขึ้นเอง · เลือกเครื่องพิมพ์ แล้วกด Print (ถ้าไม่เด้ง กดปุ่มพิมพ์)</span></div><div class="wrap"><div class="label-page">${ls}</div></div><script>window.addEventListener('load',function(){var f=(document.fonts&&document.fonts.ready)?document.fonts.ready:Promise.resolve();f.then(function(){setTimeout(function(){window.print()},500)})})<\/script></body></html>`;
  }
  function openLabel(sn) {
    const i = R.items.find(x => String(x.sn) === String(sn)); if (!i) return toast('ไม่พบม้วน ' + sn, true);
    const w = window.open('', '_blank');
    if (!w) return toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กดอนุญาต pop-up แล้วลองใหม่', true);
    w.document.open(); w.document.write(labelHtml(i)); w.document.close();
  }
  function labelModal() {
    const d = document.createElement('div'); d.className = 'sc-ovl';
    d.innerHTML = `<div class="sc-dlg"><h3>พิมพ์ป้ายม้วน (A5 · 10 ดวง)</h3><p class="sc-note">พิมพ์เบอร์ม้วนแล้วเลือกจากรายการ หรือกด Enter</p>
      <input type="text" id="lbQ" autocomplete="off" placeholder="เบอร์ม้วน" style="width:100%;border:1px solid #c3d4ea;border-radius:8px;padding:8px 10px;font-size:15px"><div id="lbS" class="sc-sug"></div>
      <div class="sc-dlgb"><button class="sc-btn" id="lbX">ปิด</button></div></div>`;
    document.body.appendChild(d); const q = d.querySelector('#lbQ'), s = d.querySelector('#lbS'); q.focus();
    const pick = sn => { d.remove(); openLabel(sn); };
    const upd = () => {
      const v = q.value.trim().toLowerCase(); if (v.length < 2) { s.innerHTML = ''; return; }
      const m = R.items.filter(i => String(i.sn).toLowerCase().includes(v)).slice(0, 8);
      s.innerHTML = m.length ? m.map(i => `<div data-pick="${E(i.sn)}"><b>${E(i.sn)}</b> · ${E(i.grade)} ${E(i.width)}" · ${E(gLabel(i.group_no))}</div>`).join('') : '<div class="sc-note">ไม่พบ</div>';
    };
    q.addEventListener('input', upd);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { const v = q.value.trim().toLowerCase(); const x = R.items.find(i => String(i.sn).toLowerCase() === v) || R.items.filter(i => String(i.sn).toLowerCase().includes(v))[0]; if (x) pick(x.sn); else toast('ไม่พบเบอร์ม้วนนี้ในรอบ', true); } if (e.key === 'Escape') d.remove(); });
    s.addEventListener('click', e => { const p = e.target.closest('[data-pick]'); if (p) pick(p.dataset.pick); });
    d.querySelector('#lbX').onclick = () => d.remove();
  }

  /* ---------- เหตุการณ์ ---------- */
  document.addEventListener('click', async e => {
    const root = document.getElementById('scRoot'); if (!root || !root.contains(e.target)) return;
    const a = e.target.closest('[data-ract]'), card = e.target.closest('[data-rround]'), g = e.target.closest('[data-rg]'), pg = e.target.closest('[data-rpg]');
    const lb = e.target.closest('[data-rlabel]'); if (lb) { e.stopPropagation(); return openLabel(lb.dataset.rlabel); }
    if (a) { e.stopPropagation(); return act(a.dataset.ract, +a.dataset.id); }
    if (card) { go(3); return loadDetail(+card.dataset.rround); }
    if (g) { R.f.g = g.dataset.rg === 'all' ? 'all' : g.dataset.rg; R.page = 0; groupsDraw(); tableDraw(); }
    else if (pg) { R.page += +pg.dataset.rpg; tableDraw(); }
  });
  document.addEventListener('change', async e => {
    const t = e.target; if (!t.closest || !t.closest('#scRoot')) return;
    if (t.id === 'rfType') { const y = +document.getElementById('rfYear').value; document.getElementById('rfNo').value = nextNo(t.value === 'test', y); }
    else if (t.id === 'rfSt') { R.f.st = t.value; R.page = 0; tableDraw(); }
    else if (t.id === 'rfFd') { R.f.fd = t.value; R.page = 0; tableDraw(); }
    else if (t.id === 'rfSz') { R.f.sz = t.value; R.page = 0; tableDraw(); }
    else if (t.dataset && t.dataset.rchk != null) {
      const ok = await setFound(t.dataset.rchk, t.checked);
      if (!ok) t.checked = !t.checked;
      groupsDraw(); tableDraw();
    }
  });
  document.addEventListener('input', e => { if (e.target.id === 'rfQ') { R.f.q = e.target.value; R.page = 0; tableDraw(); } });
  document.addEventListener('keydown', e => { if (e.target.id === 'rfQ' && e.key === 'Enter') { e.preventDefault(); searchEnter(); } });

  async function act(a, id) {
    if (a === 'form') { R.form = !R.form; draw(); }
    else if (a === 'back') { go(2); R.rid = null; draw(); }
    else if (a === 'open') { go(3); loadDetail(id); }
    else if (a === 'print') printModal();
    else if (a === 'label') labelModal();
    else if (a === 'alerts') alertsModal();
    else if (a === 'create') {
      const isTest = document.getElementById('rfType').value === 'test', no = +document.getElementById('rfNo').value, yr = +document.getElementById('rfYear').value,
        dt = document.getElementById('rfDate').value, note = document.getElementById('rfNote').value.trim() || null;
      if (!no || !yr || !dt) return toast('กรอกครั้งที่ ปี และวัน Stock ให้ครบ', true);
      if (!isTest && !confirm('สร้างรอบ "นับจริง" ครั้งที่ ' + no + '/' + yr + ' ?\n(รอบจริงลบไม่ได้ ปิดรอบได้อย่างเดียว)')) return;
      const x = await supabase.rpc('sc_create_round', { p_round_no: no, p_year: yr, p_stock_date: dt, p_note: note, p_is_test: isTest });
      if (x.error) return toast('สร้างรอบไม่สำเร็จ: ' + x.error.message, true);
      R.form = false; R.loaded = false; toast('สร้างรอบแล้ว: ' + num(x.data.total) + ' ม้วน' + (x.data.ungrouped ? ' · ยังไม่มีกลุ่ม ' + num(x.data.ungrouped) + ' ม้วน' : ''));
      if (x.data.ungrouped) alert('สร้างรอบแล้ว แต่มี ' + num(x.data.ungrouped) + ' ม้วนที่ยังไม่มีกลุ่ม\nไปตั้งค่าที่แท็บ 1 แล้วกด "จัดกลุ่มใหม่ตามกฎ" ที่การ์ดรอบนี้ได้');
      draw();
    }
    else if (a === 'regroup') {
      const x = await supabase.rpc('sc_regroup_round', { p_round_id: id });
      if (x.error) return toast(x.error.message, true);
      toast('จัดกลุ่มใหม่แล้ว · ยังไม่มีกลุ่ม ' + num(x.data.ungrouped) + ' ม้วน'); R.loaded = false; draw();
    }
    else if (a === 'reset') {
      if (!confirm('รีเซ็ตผลนับทั้งหมดของรอบทดสอบนี้ ?')) return;
      const x = await supabase.rpc('sc_reset_round', { p_round_id: id }); if (x.error) return toast(x.error.message, true);
      toast('รีเซ็ตแล้ว'); R.loaded = false; draw();
    }
    else if (a === 'close') {
      if (!confirm('ปิดรอบนี้? (ปิดแล้วแก้ผลนับไม่ได้)')) return;
      const x = await supabase.from('sc_rounds').update({ status: 'closed' }).eq('id', id); if (x.error) return toast(x.error.message, true);
      R.loaded = false; draw();
    }
    else if (a === 'del') {
      if (!confirm('ลบรอบทดสอบนี้พร้อมผลนับทั้งหมด?')) return;
      const x = await supabase.from('sc_rounds').delete().eq('id', id); if (x.error) return toast(x.error.message, true);
      R.loaded = false; draw();
    }
  }


  /* ---------- แท็บ 5: รายการพิเศษ (เลือกม้วนเอง แล้วพิมพ์ใบตรวจนับแยก — ไม่ตัดม้วนออกจากกลุ่มเดิม ไม่บันทึกลงฐานข้อมูล) ---------- */
  const SP = { rid: null, items: [], sel: new Set(), loading: false, open: null, f: { st: 'all', gr: new Set(), sz: new Set(), q: '' } };
  const spFsc = g => { const m = String(g || '').match(/^([A-Za-z]+)/); return !!(m && m[1].toUpperCase().includes('F')); };
  const spGc = g => COL[g] || COL[((Number(g) - 1) % 9) + 1] || '#64748b';
  const spGb = g => g == null ? '<span class="sp-g" style="background:#94a3b8">—</span>' : `<span class="sp-g" style="background:${spGc(g)};color:${DK[((Number(g) - 1) % 9) + 1] || DK[g] ? '#26324d' : '#fff'}">${g === 0 ? 'รอ' : E(g)}</span>`;
  const spGn = g => spFsc(g) ? `<span class="sp-fsc">${E(g)}</span>` : E(g);
  function spInit() {
    if (SP.rid || SP.loading || !R.rounds.length) return;
    const r = R.rounds.find(x => x.id === R.rid) || R.rounds.filter(x => x.status === 'open' && !x.is_test)[0] || R.rounds.filter(x => x.status === 'open')[0] || R.rounds[0];
    spLoad(r.id);
  }
  async function spLoad(rid) {
    SP.rid = rid; SP.loading = true; SP.items = []; SP.sel = new Set(); SP.f = { st: 'all', gr: new Set(), sz: new Set(), q: '' }; SP.open = null; spDraw();
    try { SP.items = await fetchAllRows(() => supabase.from('sc_items').select('*').eq('round_id', rid).order('id')); }
    catch (e) { console.error(e); toast('โหลดรายการม้วนไม่สำเร็จ: ' + (e.message || e), true); }
    SP.loading = false; spDraw();
  }
  function spDraw() {
    const el = body(); if (!el || window.__sc.tab !== 5) return;
    const a = document.activeElement, keep = a && a.id === 'spQ' ? a.selectionStart : null;
    el.innerHTML = spHtml();
    if (keep != null) { const q = document.getElementById('spQ'); if (q) { q.focus(); q.setSelectionRange(keep, keep); } }
  }
  function spFiltered() {
    const f = SP.f, q = f.q.trim().toLowerCase();
    return SP.items.filter(i => {
      if (f.st === 'fsc') { if (!spFsc(i.grade)) return false; } else if (f.st !== 'all' && i.roll_status !== f.st) return false;
      if (f.gr.size && !f.gr.has(String(i.grade))) return false;
      if (f.sz.size && !f.sz.has(Number(i.width))) return false;
      if (q && !String(i.sn).toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => Number(a.width) - Number(b.width) || String(a.grade).localeCompare(String(b.grade)) || String(a.sn).localeCompare(String(b.sn)));
  }
  function spHtml() {
    if (!R.rounds.length) return '<div class="sc-msg">ยังไม่มีรอบตรวจนับ — สร้างรอบที่แท็บ "2 รอบตรวจนับ" ก่อน</div>';
    const f = SP.f, opt = (v, t, cur) => `<option value="${E(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${E(t)}</option>`;
    const grades = [...new Set(SP.items.map(i => String(i.grade || '')))].filter(Boolean).sort();
    const sizes = [...new Set(SP.items.map(i => Number(i.width)))].filter(x => !isNaN(x)).sort((a, b) => a - b);
    const gs = [...new Set(SP.items.map(i => i.group_no == null ? 'n' : String(i.group_no)))].sort((a, b) => (a === 'n') - (b === 'n') || Number(a) - Number(b));
    const list = SP.loading ? [] : spFiltered(), SHOW = 300, shown = list.slice(0, SHOW);
    const allOn = list.length && list.every(i => SP.sel.has(String(i.sn)));
    const byS = new Map(SP.items.map(i => [String(i.sn), i]));
    const selL = [...SP.sel].map(sn => byS.get(sn)).filter(Boolean);
    
    const rd = R.rounds.find(r => r.id === SP.rid);
    let h = `<div class="sc-pn sc-fl"><label>รอบ <select id="spRound">${R.rounds.map(r => opt(r.id, rname(r) + ' · Stock ' + thDate(r.stock_date), SP.rid)).join('')}</select></label>` +
      `<label>สถานะ <select id="spSt">${[['all', 'ทั้งหมด'], ['full', 'เต็ม'], ['scrap', 'เศษ'], ['waiting', 'รอกรอ'], ['fsc', 'FSC']].map(([v, t]) => opt(v, t, f.st)).join('')}</select></label>` +
      `<span class="sp-ddw">เกรดแกรม <span class="sp-ddb" data-spact="dd" data-k="gr">${f.gr.size ? (f.gr.size <= 2 ? [...f.gr].join(', ') : f.gr.size + ' เกรด') : 'ทุกเกรด'} ▾</span>${SP.open === 'gr' ? `<div class="sp-ddp"><div class="sp-ddh"><span data-spact="ddclr" data-k="gr">ล้าง (ทุกเกรด)</span></div>${grades.map(g => `<label class="${spFsc(g) ? 'fsc' : ''}"><input type="checkbox" data-spgr="${E(g)}" ${f.gr.has(g) ? 'checked' : ''}>${E(g)}</label>`).join('')}</div>` : ''}</span>` +
      `<span class="sp-ddw">ขนาด <span class="sp-ddb" data-spact="dd" data-k="sz">${f.sz.size ? (f.sz.size <= 4 ? [...f.sz].sort((a, b) => a - b).map(x => x + '"').join(', ') : f.sz.size + ' ขนาด') : 'ทุกขนาด'} ▾</span>${SP.open === 'sz' ? `<div class="sp-ddp"><div class="sp-ddh"><span data-spact="ddclr" data-k="sz">ล้าง (ทุกขนาด)</span></div>${sizes.map(z => `<label><input type="checkbox" data-spsz="${z}" ${f.sz.has(z) ? 'checked' : ''}>${z}"</label>`).join('')}</div>` : ''}</span>` +
      `<label class="sc-sr">ค้นหา/สแกนเบอร์ม้วน <input id="spQ" type="text" placeholder="พิมพ์เบอร์ม้วนแล้วกด Enter เพื่อเลือก (วางหลายเลขได้)" value="${E(f.q)}" autocomplete="off"></label></div>` +
      '<div class="sp-grid"><div class="sp-main">';
    if (SP.loading) h += '<div class="sc-msg">กำลังโหลดรายการม้วน…</div>';
    else {
      h += `<div class="sc-note" style="margin:2px 0 6px">พบ ${num(list.length)} ม้วน${list.length > SHOW ? ` (แสดง ${SHOW} แรก — กรองเพิ่มเพื่อให้เห็นครบ)` : ''}</div>` +
        `<div class="sp-tw"><table class="sc-tb"><thead><tr><th style="width:34px"><input type="checkbox" id="spAll" ${allOn ? 'checked' : ''} title="เลือก/ไม่เลือกทุกม้วนที่กรองอยู่"></th><th>เลขม้วน</th><th>เกรดแกรม</th><th>Size</th><th>สถานะ</th><th>Kg.</th><th>กลุ่ม</th></tr></thead><tbody>` +
        (shown.length ? shown.map(i => `<tr class="${SP.sel.has(String(i.sn)) ? 'sel' : ''}"><td><input type="checkbox" data-spsn="${E(i.sn)}" ${SP.sel.has(String(i.sn)) ? 'checked' : ''}></td><td class="sn">${E(i.sn)}</td><td>${spGn(i.grade)}</td><td>${E(i.width)}"</td><td>${E(STL[i.roll_status] || '—')}</td><td>${E(i.kgs == null ? '—' : i.kgs)}</td><td>${spGb(i.group_no)}</td></tr>`).join('') : '<tr><td colspan="7" class="sc-msg">ไม่พบรายการ</td></tr>') +
        '</tbody></table></div><div class="sc-note" style="margin-top:6px">ติ๊กเลือกทีละม้วน หรือติ๊กหัวตารางเพื่อเลือกทุกม้วนที่กรองอยู่</div>';
    }
    h += '</div>' +
      `<div class="sc-pn sp-side"><h3>รายการพิเศษ <span class="sp-n">${num(selL.length)} ม้วน</span></h3>` +
      (selL.length ? '<div class="sp-tags">' + selL.slice(0, 300).map(i => `<span class="sp-tag">${E(i.sn)}<b data-spact="rm" data-sn="${E(i.sn)}">✕</b></span>`).join('') + (selL.length > 300 ? `<div class="sc-note">…และอีก ${selL.length - 300} ม้วน</div>` : '') + '</div>' : '<div class="sc-note" style="margin:8px 0">ยังไม่ได้เลือกม้วน</div>') +
      '<div class="sc-note" style="margin:10px 0">ม้วนที่เลือกยัง<b>อยู่ในกลุ่มเดิม</b> ไม่ถูกตัดออก · รายการนี้ไม่ถูกบันทึก (ปิดหน้าแล้วหาย)</div>' +
      `<div class="sp-act"><button class="sc-btn pri2" data-spact="print" ${selL.length ? '' : 'disabled'}>พิมพ์รายการพิเศษ</button><button class="sc-btn" data-spact="clear" ${selL.length ? '' : 'disabled'}>ล้างทั้งหมด</button></div></div></div>`;
    return h;
  }
  function spSearchEnter() {
    const raw = SP.f.q, toks = [...new Set(raw.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean))];
    if (!toks.length) return;
    const by = new Map(SP.items.map(i => [String(i.sn).toLowerCase(), String(i.sn)]));
    let add = 0, miss = [];
    toks.forEach(t => { const sn = by.get(t.toLowerCase()); if (sn) { if (!SP.sel.has(sn)) add++; SP.sel.add(sn); } else miss.push(t); });
    if (!add && toks.length === 1 && miss.length) { toast('ไม่พบเลขม้วน ' + toks[0] + ' ในรอบนี้', true); return; }
    SP.f.q = ''; spDraw();
    toast('เพิ่ม ' + add + ' ม้วน' + (miss.length ? ' · ไม่พบ ' + miss.length + ' เลข (' + miss.slice(0, 3).join(', ') + (miss.length > 3 ? '…' : '') + ')' : ''), !!miss.length && !add);
  }
  function spPrint() {
    const byS = new Map(SP.items.map(i => [String(i.sn), i]));
    const list = [...SP.sel].map(sn => byS.get(sn)).filter(Boolean);
    if (!list.length) return toast('ยังไม่ได้เลือกม้วน', true);
    const round = R.rounds.find(r => r.id === SP.rid);
    const w = window.open('', '_blank');
    if (!w) return toast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ — กดอนุญาต pop-up แล้วลองใหม่', true);
    w.document.open(); w.document.write(printHtml(list, false, { round })); w.document.close();
  }
  document.addEventListener('change', e => {
    const t = e.target; if (!t.closest || !t.closest('#scBody') || window.__sc.tab !== 5) return;
    if (t.id === 'spRound') spLoad(+t.value);
    else if (t.id === 'spSt') { SP.f.st = t.value; spDraw(); }
    else if (t.hasAttribute && t.hasAttribute('data-spgr')) { t.checked ? SP.f.gr.add(t.dataset.spgr) : SP.f.gr.delete(t.dataset.spgr); spDraw(); }
    else if (t.hasAttribute && t.hasAttribute('data-spsz')) { const z = Number(t.dataset.spsz); t.checked ? SP.f.sz.add(z) : SP.f.sz.delete(z); spDraw(); }
    else if (t.id === 'spAll') { const l = spFiltered(); l.forEach(i => t.checked ? SP.sel.add(String(i.sn)) : SP.sel.delete(String(i.sn))); spDraw(); }
    else if (t.hasAttribute && t.hasAttribute('data-spsn')) { t.checked ? SP.sel.add(t.dataset.spsn) : SP.sel.delete(t.dataset.spsn); spDraw(); }
  });
  document.addEventListener('click', e => {
    if (window.__sc.tab !== 5) return;
    const inDd = e.target.closest && e.target.closest('.sp-ddp');
    const c = e.target.closest && e.target.closest('#scBody [data-spst], #scBody [data-spact]');
    if (!c) { if (SP.open && !inDd) { SP.open = null; spDraw(); } return; }
    if (c.dataset.spact === 'dd') { SP.open = SP.open === c.dataset.k ? null : c.dataset.k; spDraw(); return; }
    if (c.dataset.spact === 'ddclr') { SP.f[c.dataset.k].clear(); spDraw(); return; }
    if (SP.open && !inDd) SP.open = null;
    if (c.dataset.spst) { SP.f.st = c.dataset.spst; spDraw(); }
    else if (c.dataset.spact === 'rm') { SP.sel.delete(c.dataset.sn); spDraw(); }
    else if (c.dataset.spact === 'clear') { SP.sel = new Set(); spDraw(); }
    else if (c.dataset.spact === 'print') spPrint();
  });
  document.addEventListener('input', e => { if (e.target.id === 'spQ') { SP.f.q = e.target.value; spDraw(); } });
  document.addEventListener('keydown', e => { if (e.target.id === 'spQ' && e.key === 'Enter') { e.preventDefault(); spSearchEnter(); } });

  window.scTabBody = function () { if (window.__sc.tab === 2) R.rid = R.rid; draw(); };
})();
