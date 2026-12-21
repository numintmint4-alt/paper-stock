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
