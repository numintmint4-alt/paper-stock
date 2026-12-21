/* =====================================================================
   sc.js — ตรวจนับ Stock ม้วนกระดาษ  (ขั้นที่ 1: ตั้งค่ากลุ่มม้วน)
   ต้องรัน sc_setup.sql ใน Supabase ก่อน
   ===================================================================== */
(function () {
  const SIZES = []; for (let s = 36; s <= 98; s += 2) SIZES.push(s);
  const COL = { 1:'#2f7dff', 2:'#19b8ff', 3:'#19c660', 4:'#a6d81a', 5:'#ffc81a', 6:'#ff8a00', 7:'#ff4d4d', 8:'#ff5fa8', 9:'#8a3cf0' };
  const DARKTXT = { 2:1, 4:1, 5:1 };
  const GROUPS = [1,2,3,4,5,6,7,8,9];
  const ST = { full: 'ม้วนเต็ม', scrap: 'ม้วนเศษ' };
  const S = { loaded:false, loading:false, rules:[], origKeys:new Map(), blocks:[], combos:[], stockDate:null,
              grp:2, ck:'', view:'one', dirty:false, tab:1, openDd:null, custExtra:new Set(), waiting:0, uid:0 };

  const root = () => document.getElementById('scRoot');
  const editable = () => (typeof isAdmin === 'function') && isAdmin();
  const keyOf = (st, ck, grade, w) => st + '|' + ck + '|' + grade + '|' + w;
  const grpStyle = g => `background:${COL[g]};color:${DARKTXT[g] ? '#06214f' : '#fff'}`;
  const isFsc = grades => grades.length > 0 && grades.every(g => /^[A-Za-z]+F\d/.test(g));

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
      const rules = await fetchAllRows(() => supabase.from('sc_group_rules').select('*').order('id'));
      S.rules = rules;
      // รวมม้วนในสต็อกเป็น combo
      const m = new Map(); S.waiting = 0;
      stock.forEach(r => {
        if (r.roll_status === 'waiting') { S.waiting++; return; }
        const st = r.roll_status === 'scrap' ? 'scrap' : 'full';
        const ck = r.is_customer_roll ? String(r.customer || '').trim() : '';
        const k = keyOf(st, ck, r.grade, Number(r.width));
        const o = m.get(k) || { st, ck, grade: r.grade, width: Number(r.width), n: 0 };
        o.n++; m.set(k, o);
      });
      S.combos = [...m.values()];
      buildBlocks();
      S.dirty = false; S.loaded = true;
    } catch (e) {
      console.error('sc load', e);
      if (el) el.innerHTML = '<div class="sc-msg sc-err">โหลดข้อมูลไม่สำเร็จ: ' + esc(e.message || String(e)) +
        '<br>ถ้ายังไม่เคยรัน sc_setup.sql ใน Supabase ให้รันก่อน</div>';
      S.loading = false; return;
    }
    S.loading = false; render();
  }

  // สร้างบล็อกจากกฎที่บันทึกไว้: เกรดที่มีรูปแบบขนาด->กลุ่มเหมือนกัน รวมเป็นบล็อกเดียว
  function buildBlocks() {
    S.origKeys = new Map();
    const per = new Map(); // st|ck|grade -> {w:group}
    S.rules.forEach(r => {
      const w = Number(r.width);
      S.origKeys.set(keyOf(r.roll_status, r.customer_key, r.grade, w), { id: r.id, g: r.group_no });
      const k = r.roll_status + '|' + r.customer_key + '|' + r.grade;
      const o = per.get(k) || { st: r.roll_status, ck: r.customer_key, grade: r.grade, map: {} };
      o.map[w] = r.group_no; per.set(k, o);
    });
    const cl = new Map();
    [...per.values()].sort((a, b) => a.grade.localeCompare(b.grade)).forEach(o => {
      const sig = Object.keys(o.map).map(Number).sort((a, b) => a - b).map(w => w + ':' + o.map[w]).join(',');
      const k = o.st + '|' + o.ck + '|' + sig;
      const b = cl.get(k) || { id: ++S.uid, st: o.st, ck: o.ck, grades: [], map: { ...o.map } };
      b.grades.push(o.grade); cl.set(k, b);
    });
    S.blocks = [...cl.values()];
  }

  /* ---------- คำนวณ ---------- */
  function blockFor(st, ck, grade) { return S.blocks.find(b => b.st === st && b.ck === ck && b.grades.includes(grade)); }
  function groupOf(c) { const b = blockFor(c.st, c.ck, c.grade); return b ? b.map[c.width] : undefined; }
  function customers() {
    const s = new Set(['']);
    S.combos.forEach(c => s.add(c.ck)); S.blocks.forEach(b => s.add(b.ck)); S.custExtra.forEach(c => s.add(c));
    return [...s].sort((a, b) => a === '' ? -1 : b === '' ? 1 : a.localeCompare(b));
  }
  function gradesFor(st, ck) {
    const s = new Set();
    S.combos.forEach(c => { if (c.st === st && c.ck === ck) s.add(c.grade); });
    S.blocks.forEach(b => { if (b.st === st && b.ck === ck) b.grades.forEach(g => s.add(g)); });
    return [...s].sort();
  }
  function stats() {
    const per = {}; GROUPS.forEach(g => per[g] = 0); let none = 0;
    const unassigned = [];
    S.combos.forEach(c => { const g = groupOf(c); if (g) per[g] = (per[g] || 0) + c.n; else { none += c.n; unassigned.push(c); } });
    return { per, none, unassigned };
  }
  function hasStock(b, w) { return S.combos.some(c => c.st === b.st && c.ck === b.ck && c.width === w && b.grades.includes(c.grade)); }

  /* ---------- วาดหน้า ---------- */
  function render() {
    const el = root(); if (!el) return;
    const ed = editable(), st = stats();
    const tabs = ['1 ตั้งค่ากลุ่มม้วน', '2 รอบตรวจนับ', '3 ตรวจนับ', '4 สรุปผล / รายงาน'];
    let h = '<div class="sc-tabs">' + tabs.map((t, i) => `<b class="${S.tab === i + 1 ? 'on' : ''}" data-sctab="${i + 1}">${t}</b>`).join('') + '</div>';
    if (S.tab === 2 || S.tab === 3) {
      el.innerHTML = h + '<div id="scBody"></div>'; if (window.scTabBody) window.scTabBody(); return;
    }
    if (S.tab !== 1) {
      h += '<div class="sc-msg">ส่วนนี้จะทำในขั้นถัดไป</div>'; el.innerHTML = h; return;
    }
    h += `<div class="sc-top"><h2>ตั้งค่ากลุ่มม้วน</h2>
      <span class="sc-seg"><b data-scview="one" class="${S.view === 'one' ? 'on' : ''}">ทีละกลุ่ม</b><b data-scview="all" class="${S.view === 'all' ? 'on' : ''}">ภาพรวมทุกกลุ่ม</b></span>
      <span class="sc-note">ข้อมูล Stock วันที่ ${esc(S.stockDate || '-')} · ม้วนรอกรอ ${S.waiting.toLocaleString()} ม้วนเป็นกลุ่ม "รอกรอ" อัตโนมัติ ไม่ต้องตั้งค่า</span></div>`;
    if (!ed) h += '<div class="sc-ro">ดูได้อย่างเดียว (เฉพาะ admin แก้ไขได้)</div>';
    if (S.dirty) h += '<div class="sc-save"><span>มีการแก้ไขที่ยังไม่บันทึก</span><button class="sc-btn pri" data-scact="save">บันทึก</button><button class="sc-btn" data-scact="reset">ยกเลิกการแก้ไข</button></div>';
    // เลือกกลุ่ม
    if (S.view === 'one') {
      h += '<div class="sc-pn"><b>1) เลือกกลุ่ม</b> ' + GROUPS.map(g =>
        `<span class="sc-gp ${g === S.grp ? 'sel' : ''}" data-scgrp="${g}" style="${grpStyle(g)}" title="${st.per[g].toLocaleString()} ม้วน">กลุ่ม ${g}<small>${st.per[g] ? st.per[g].toLocaleString() : ''}</small></span>`).join('') + '</div>';
    } else {
      h += '<div class="sc-pn"><b>กลุ่ม</b> ' + GROUPS.map(g =>
        `<span class="sc-gp" style="${grpStyle(g)};cursor:default">กลุ่ม ${g}<small>${st.per[g] ? st.per[g].toLocaleString() : ''}</small></span>`).join('') + '</div>';
    }
    h += '<div class="sc-pn"><b>' + (S.view === 'one' ? '2) เลือกลูกค้า' : 'ลูกค้า') + '</b> ' + customers().map(c =>
      `<span class="sc-cp ${c === S.ck ? 'on' : ''}" data-sccust="${esc(c)}">${c === '' ? 'ลูกค้าทั่วไป' : esc(c)}</span>`).join('') +
      (ed ? '<span class="sc-cp add" data-scact="addcust">+ ลูกค้าใหม่</span>' : '') +
      '<span class="sc-note">ม้วนลูกค้าแยกตามชื่อลูกค้า แต่ละรายมีบล็อกของตัวเอง</span></div>';
    if (S.view === 'one' && ed) h += `<div class="sc-hint">3) เลือกเกรดแกรมของบล็อก แล้วคลิก/ลากช่องขนาดที่เป็นของกลุ่ม ${S.grp} (คลิกซ้ำเพื่อเอาออก) · ช่องสีจาง = กลุ่มอื่นใช้แล้ว กดไม่ได้ · ช่องเส้นประส้ม = มีม้วนในสต็อกแต่ยังไม่มีกลุ่ม</div>`;
    // บล็อก
    const bl = S.blocks.filter(b => b.ck === S.ck).sort((a, b) => (a.st === b.st ? a.grades[0] < b.grades[0] ? -1 : 1 : a.st === 'full' ? -1 : 1));
    bl.forEach(b => h += blockHtml(b, ed));
    if (!bl.length) h += '<div class="sc-msg">ลูกค้านี้ยังไม่มีบล็อก</div>';
    if (ed) h += '<div class="sc-addb"><button class="sc-btn" data-scact="addb" data-st="full">+ เพิ่มบล็อกม้วนเต็ม</button><button class="sc-btn" data-scact="addb" data-st="scrap">+ เพิ่มบล็อกม้วนเศษ</button></div>';
    // ยังไม่มีกลุ่ม
    h += unassignedHtml(st, ed);
    el.innerHTML = h;
  }

  function blockHtml(b, ed) {
    const n = Object.values(b.map).filter(g => g === S.grp).length;
    const label = ST[b.st] + (isFsc(b.grades) ? ' FSC' : '');
    let h = `<div class="sc-bk" data-b="${b.id}"><div class="sc-bkh"><h4>${label}</h4>
      <span class="sc-tg ${b.st}">${b.st === 'full' ? 'เต็ม' : 'เศษ'}</span><span class="sc-tg cu">ลูกค้า: ${b.ck === '' ? 'ทั่วไป' : esc(b.ck)}</span>
      <span class="sc-r">${S.view === 'one' ? `ในกลุ่ม ${S.grp}: <b>${n} ขนาด</b>` : ''}${ed ? ` <button class="sc-x" data-scact="delb" data-b="${b.id}" title="ลบบล็อก">ลบบล็อก</button>` : ''}</span></div>
      <div class="sc-gr"><span>เกรดแกรม:</span>${b.grades.map(g => `<span class="sc-ch">${esc(g)}${ed ? `<i data-scact="rmg" data-b="${b.id}" data-g="${esc(g)}">×</i>` : ''}</span>`).join('')}
      ${b.grades.length ? '' : '<span class="sc-note">ยังไม่ได้เลือกเกรดแกรม</span>'}`;
    if (ed) {
      h += `<span class="sc-add" data-scact="dd" data-b="${b.id}">+ เพิ่ม/ลดเกรดแกรม ▾</span>`;
      if (S.openDd === b.id) {
        const all = gradesFor(b.st, b.ck);
        h += '<div class="sc-dd">' + (all.length ? all.map(g => {
          const other = S.blocks.find(x => x !== b && x.st === b.st && x.ck === b.ck && x.grades.includes(g));
          const on = b.grades.includes(g);
          return `<label class="${other ? 'dis' : ''}"><input type="checkbox" data-scact="tgg" data-b="${b.id}" data-g="${esc(g)}" ${on ? 'checked' : ''} ${other ? 'disabled' : ''}>${esc(g)}${other ? '<small>อยู่ในบล็อกอื่น</small>' : ''}</label>`;
        }).join('') : '<div class="sc-note" style="padding:6px">ไม่พบเกรดแกรมของลูกค้า/สถานะนี้ใน Stock</div>') + '</div>';
      }
    }
    h += '</div><div class="sc-strip" data-b="' + b.id + '">';
    SIZES.forEach(w => {
      const g = b.map[w];
      let cls = 'sc-cell', st = '', t = '';
      if (g) { t = g; if (S.view === 'one' && g !== S.grp) { st = `background:${COL[g]}33;color:#4a5d86`; cls += ' oth'; } else { st = grpStyle(g); } }
      else if (hasStock(b, w)) cls += ' need';
      h += `<div class="sc-cw"><div class="sc-sz">${w}</div><div class="${cls}" data-b="${b.id}" data-w="${w}" style="${st}">${t}</div></div>`;
    });
    return h + '</div></div>';
  }

  function unassignedHtml(st, ed) {
    if (!st.none) return '<div class="sc-ok">ทุกม้วนในสต็อกมีกลุ่มแล้ว</div>';
    const by = new Map();
    st.unassigned.forEach(c => { const k = c.st + '|' + c.ck + '|' + c.grade; const o = by.get(k) || { st: c.st, ck: c.ck, grade: c.grade, w: [], n: 0 }; o.w.push(c.width); o.n += c.n; by.set(k, o); });
    const list = [...by.values()].sort((a, b) => b.n - a.n);
    return `<div class="sc-un"><h4>ม้วนที่ยังไม่มีกลุ่ม: ${st.none.toLocaleString()} ม้วน</h4><div class="sc-note">คลิกรายการที่ยังไม่มีบล็อก เพื่อสร้างบล็อกใหม่ให้เกรดนั้น</div><div class="sc-unl">` +
      list.slice(0, 60).map(o => {
        const has = !!blockFor(o.st, o.ck, o.grade);
        return `<span class="sc-ch un ${has ? 'has' : ''}" ${ed && !has ? `data-scact="mkb" data-st="${o.st}" data-ck="${esc(o.ck)}" data-g="${esc(o.grade)}"` : ''} title="ขนาด ${o.w.sort((a, b) => a - b).join(', ')}">${ST[o.st]} · ${o.ck || 'ทั่วไป'} · ${esc(o.grade)} <b>${o.n}</b>${has ? ' (มีบล็อกแล้ว ขาดบางขนาด)' : ''}</span>`;
      }).join('') + (list.length > 60 ? `<span class="sc-note">…และอีก ${list.length - 60} รายการ</span>` : '') + '</div></div>';
  }


  /* ---------- เหตุการณ์ ---------- */
  let drag = null;
  function applyCell(el, mode) {
    const b = S.blocks.find(x => x.id === +el.dataset.b); if (!b) return;
    const w = +el.dataset.w, cur = b.map[w];
    if (mode === 'add') { if (cur != null) return; b.map[w] = S.grp; }
    else { if (cur !== S.grp) return; delete b.map[w]; }
    S.dirty = true;
    const g = b.map[w];
    el.textContent = g || ''; el.className = 'sc-cell' + (g ? '' : (hasStock(b, w) ? ' need' : ''));
    el.style.cssText = g ? grpStyle(g) : '';
  }
  function cellFromPoint(e) { const t = document.elementFromPoint(e.clientX, e.clientY); return t && t.classList && t.classList.contains('sc-cell') ? t : null; }

  document.addEventListener('pointerdown', e => {
    const c = e.target.closest && e.target.closest('#scRoot .sc-cell');
    if (!c || S.view !== 'one' || !editable()) return;
    const b = S.blocks.find(x => x.id === +c.dataset.b), cur = b.map[+c.dataset.w];
    if (cur != null && cur !== S.grp) return;
    e.preventDefault();
    drag = { mode: cur === S.grp ? 'rm' : 'add' }; applyCell(c, drag.mode);
  });
  document.addEventListener('pointermove', e => { if (drag) { const c = cellFromPoint(e); if (c) applyCell(c, drag.mode); } });
  document.addEventListener('pointerup', () => { if (drag) { drag = null; render(); } });

  document.addEventListener('click', e => {
    const r = root(); if (!r || !r.contains(e.target)) { if (S.openDd != null && r) { S.openDd = null; render(); } return; }
    const t = e.target.closest('[data-sctab],[data-scview],[data-scgrp],[data-sccust],[data-scact]');
    if (!t) { if (S.openDd != null && !e.target.closest('.sc-dd')) { S.openDd = null; render(); } return; }
    const d = t.dataset, ed = editable();
    if (d.sctab) { S.tab = +d.sctab; render(); }
    else if (d.scview) { S.view = d.scview; render(); }
    else if (d.scgrp) { S.grp = +d.scgrp; render(); }
    else if (d.sccust != null && t.hasAttribute('data-sccust')) { S.ck = d.sccust; S.openDd = null; render(); }
    else if (d.scact) act(d.scact, d, ed);
  });
  document.addEventListener('change', e => {
    const t = e.target; if (!t.matches || !t.matches('#scRoot input[data-scact="tgg"]')) return;
    const b = S.blocks.find(x => x.id === +t.dataset.b); if (!b) return;
    const g = t.dataset.g;
    if (t.checked) { if (!b.grades.includes(g)) b.grades.push(g); } else b.grades = b.grades.filter(x => x !== g);
    S.dirty = true; render();
  });

  function act(a, d, ed) {
    if (!ed) return;
    if (a === 'dd') { S.openDd = S.openDd === +d.b ? null : +d.b; render(); }
    else if (a === 'rmg') { const b = S.blocks.find(x => x.id === +d.b); b.grades = b.grades.filter(x => x !== d.g); S.dirty = true; render(); }
    else if (a === 'delb') { if (!confirm('ลบบล็อกนี้? (กฎกลุ่มของเกรดในบล็อกจะหายเมื่อกดบันทึก)')) return; S.blocks = S.blocks.filter(x => x.id !== +d.b); S.dirty = true; render(); }
    else if (a === 'addb') { S.blocks.push({ id: ++S.uid, st: d.st, ck: S.ck, grades: [], map: {} }); S.dirty = true; S.openDd = S.uid; render(); }
    else if (a === 'mkb') { S.blocks.push({ id: ++S.uid, st: d.st, ck: d.ck, grades: [d.g], map: {} }); S.ck = d.ck; S.dirty = true; render(); }
    else if (a === 'addcust') {
      const v = (prompt('ชื่อลูกค้าใหม่ (ต้องตรงกับชื่อในรายงาน Stock เช่น 01ZBG):') || '').trim();
      if (v) { S.custExtra.add(v); S.ck = v; render(); }
    }
    else if (a === 'reset') { if (confirm('ยกเลิกการแก้ไขทั้งหมด?')) load(); }
    else if (a === 'save') save();
  }

  /* ---------- บันทึก ---------- */
  function desiredRules() {
    const m = new Map();
    S.blocks.forEach(b => b.grades.forEach(g => Object.keys(b.map).forEach(w => {
      m.set(keyOf(b.st, b.ck, g, Number(w)), { roll_status: b.st, customer_key: b.ck, grade: g, width: Number(w), group_no: b.map[w] });
    })));
    return m;
  }
  async function save() {
    const want = desiredRules(), up = [], del = [];
    want.forEach((r, k) => { const o = S.origKeys.get(k); if (!o || o.g !== r.group_no) up.push({ ...r, updated_by: currentUser ? currentUser.id : null, updated_at: new Date().toISOString() }); });
    S.origKeys.forEach((o, k) => { if (!want.has(k)) del.push(o.id); });
    if (!up.length && !del.length) { S.dirty = false; render(); return; }
    if (!confirm(`บันทึก: เพิ่ม/แก้ ${up.length} รายการ, ลบ ${del.length} รายการ ?`)) return;
    try {
      for (let i = 0; i < del.length; i += 200) {
        const r = await supabase.from('sc_group_rules').delete().in('id', del.slice(i, i + 200)); if (r.error) throw r.error;
      }
      for (let i = 0; i < up.length; i += 500) {
        const r = await supabase.from('sc_group_rules').upsert(up.slice(i, i + 500), { onConflict: 'roll_status,customer_key,grade,width' }); if (r.error) throw r.error;
      }
    } catch (e) { console.error(e); alert('บันทึกไม่สำเร็จ: ' + (e.message || e)); return; }
    await load();
  }

  window.initScTab = function () { if (!S.loaded) load(); else render(); };
  window.__sc = S; window.__scRender = render; // สำหรับ sc2.js
})();


/* =====================================================================
   sc2.js — ตรวจนับ Stock ม้วนกระดาษ  (แท็บ 2 รอบตรวจนับ + แท็บ 3 ตรวจนับ/พิมพ์ใบตรวจนับ)
   ต้องรัน sc_setup.sql และ sc_patch1.sql ใน Supabase ก่อน
   ===================================================================== */
(function () {
  const COL = { 0:'#64748b', 1:'#2f7dff', 2:'#19b8ff', 3:'#19c660', 4:'#a6d81a', 5:'#ffc81a', 6:'#ff8a00', 7:'#ff4d4d', 8:'#ff5fa8', 9:'#8a3cf0', n:'#ff8a00' };
  const DK = { 2:1, 4:1, 5:1 };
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
  const gStyle = g => `background:${COL[g]};color:${DK[g] ? '#06214f' : '#fff'}`;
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
    if (window.__sc.tab === 2) el.innerHTML = roundsHtml(); else detailDraw(el);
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
  function printHtml(list, mark) {
    const r = curRound(), now = new Date();
    const time = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const gtxt = R.f.g === 'all' ? 'ทั้งหมด' : gLabel(R.f.g === 'n' ? 'n' : +R.f.g);
    const stxt = R.f.st === 'all' ? '' : ' (' + STL[R.f.st] + ')';
    const by = new Map(); list.forEach(i => { const w = Number(i.width); if (!by.has(w)) by.set(w, []); by.get(w).push(i); });
    let secs = '';
    [...by.keys()].sort((a, b) => a - b).forEach(w => {
      const rows = by.get(w).sort((a, b) => String(a.grade).localeCompare(String(b.grade)) || String(a.sn).localeCompare(String(b.sn)));
      secs += `<div class="size-section"><div class="size-header">Size ${w}" จำนวน ${rows.length} ม้วน</div><table><colgroup><col style="width:20mm"><col style="width:20mm"><col style="width:18mm"><col style="width:20mm"><col style="width:48mm"><col style="width:20mm"><col style="width:24mm"><col style="width:24mm"></colgroup>
        <thead><tr><th>LOC.</th><th>สถานะ</th><th>Size</th><th>Grade</th><th>เบอร์ม้วน</th><th style="text-align:center">พบ(✓)</th><th>Dia.</th><th>Kg.</th></tr></thead><tbody>` +
        rows.map(i => `<tr><td>${E(i.loc || '—')}</td><td>${E(STL[i.roll_status] || '—')}</td><td>${E(i.width)}"</td><td>${E(i.grade || '—')}</td><td class="sn">${E(i.sn)}</td><td style="text-align:center">${mark && R.checks.has(String(i.sn)) ? '✓' : ''}</td><td>${E(i.dimeter == null ? '—' : i.dimeter)}</td><td>${E(i.kgs == null ? '—' : i.kgs)}</td></tr>`).join('') + '</tbody></table></div>';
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
<div class="bar"><button onclick="window.print()">🖨 พิมพ์</button><span>พรีวิวใบตรวจนับ — ตั้งค่ากระดาษ A4 แนวตั้ง, ปิด "Headers and footers" ในหน้าต่างพิมพ์</span></div>
<div class="page"><div class="header-main">ตรวจนับ STOCK : ${r.is_test ? '' : ''}ครั้งที่ ${E(r.round_no)} | วันที่ ${thDate(r.stock_date)} เวลา ${time}${r.is_test ? '<span class="wm">ทดสอบ</span>' : ''}</div>
<div class="header-sub"><div class="right-section"><div class="group-info">${E(gtxt)}${E(stxt)} : จำนวน ${list.length} ม้วน</div>
<div class="signature"><div>ผู้ตรวจนับแผนกคลังลูกกระดาษ <span class="line"></span></div><div>ผู้ตรวจนับแผนกบัญชี <span class="line"></span></div></div></div></div>
<div class="note">หมายเหตุ : เมื่อตรวจสอบพบม้วนกระดาษให้ทำเครื่องหมาย ✓ ในช่องพบ(✓) กรณีไม่พบให้เว้นเอาไว้</div>${secs}</div>
<script>document.fonts&&document.fonts.ready.then(function(){});<\/script></body></html>`;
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
</style></head><body><div class="bar"><button onclick="window.print()">🖨 พิมพ์</button><span>ป้ายม้วน ${E(i.sn)} — กระดาษ A5 แนวตั้ง, Margins: None, Scale 100%</span></div><div class="wrap"><div class="label-page">${ls}</div></div></body></html>`;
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

  window.scTabBody = function () { if (window.__sc.tab === 2) R.rid = R.rid; draw(); };
})();
