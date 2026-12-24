// ═══════════════════════════════════════════════════════════════
//  forecast-ui.js — ประมาณการสั่งซื้อม้วนกระดาษ  [3/3 หน้าจอ + เหตุการณ์]
//  • แท็บเกรด CA KA KI KK KW FSC  +  แท็บ Rev ซ้อนด้านข้าง (Rev.00, Rev.01, …)
//  • 1 ตาราง = 1 Gradegram (Size ดึงจาก Master paper_specs)
//  • สถานะ: draft (แก้ไขได้) → saved (ล็อก, แก้ต้องใส่รหัสผ่าน) → approved (แนบ PDF แล้ว, ล็อกทั้งหมด)
//  • ไม่เรียก supabase ตรงๆ — ผ่าน FC.api เท่านั้น  ·  ต้องโหลดหลัง forecast-calc.js และ forecast-api.js
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const { GROUPS, GROUP_DEFS, groupLabel, DEFAULT_PARAMS, SRC_OF, CALC_ROWS, NEG_MSG, pad2, num, thMonth, nextMonthStr, errText,
          fmtCell, fmtTot, shortTitle, buildTables, getV, fcCalcCell, toast, api } = window.FC;

  const S = {
    month: '', group: 'CA_THIN',
    orders: {}, selId: {}, hasOrders: false,
    W: null, grams: [],
    snaps: null, savedMonths: [],
    customers: [], custLoading: false,
    fp: [], seq: 0, saving: false, bound: false, pwResolve: null,
    paged: true, page: ''
  };

  const $id = id => document.getElementById(id);
  window.FC.state = S;     // ให้ forecast-export.js อ่านใบที่เปิดอยู่
  const { LOADERS, emptySrc } = api;

  // ═════════════ Stock Level Snapshot / เดือนที่บันทึกแล้ว ═════════════
  async function ensureSnaps(force) { if (S.snaps && !force) return; S.snaps = await api.fetchSnaps(); }
  const snapMonths = () => new Set((S.snaps || []).flatMap(s => s.months || []));
  const snapOptions = m => (S.snaps || []).filter(s => (s.months || []).includes(m));
  function defaultSnap(opts) { return opts.find(s => s.mode === 'full') || opts[0] || null; }  // ปกติใช้ม้วนเต็ม
  async function loadSavedMonths(group) { S.savedMonths = await api.fetchSavedMonths(group, S.month); }

  // ═════════════ โหลดแหล่งข้อมูลเข้า W.src ═════════════
  async function loadSource(name) {
    const W = S.W; if (!W) return;
    const box = $id('fcTables'); if (box) box.classList.add('fc-busy');
    try { await LOADERS[name](W); }
    catch (e) { console.error('loadSource', name, e); toast(`โหลดข้อมูล (${name}) ไม่สำเร็จ: ${errText(e)}`, 'err', 6000); }
    finally { if (box) box.classList.remove('fc-busy'); }
  }
  async function loadAllSources(W) {
    await Promise.all(Object.keys(LOADERS).map(async n => {
      try { await LOADERS[n](W); } catch (e) { console.error('loadSource', n, e); toast(`โหลดข้อมูล (${n}) ไม่สำเร็จ: ${errText(e)}`, 'err', 6000); }
    }));
  }

  async function ensureCustomers() {
    if (S.customers.length || S.custLoading) return;
    S.custLoading = true;
    try { S.customers = await api.fetchCustomers(); } catch (e) { console.warn('load customers', e); }
    S.custLoading = false;
    syncCustDatalist();
    if (S.W && !S.W.locked) renderTables();
  }

  // ═════════════ โหลดเดือน / เอกสาร ═════════════
  const curOrder = () => {
    const arr = S.orders[S.group] || [];
    return arr.find(o => o.id === S.selId[S.group]) || arr[arr.length - 1] || null;
  };

  async function loadMonth(keepId) {
    const box = $id('fcTables');
    if (box) softLoad(box, '<div class="fc-loading ld-ph">กำลังโหลด…</div>');
    const seq = ++S.seq;
    let data;
    try { data = await api.fetchOrders(S.month); }
    catch (error) {
      if (seq !== S.seq) return;
      if (box) box.innerHTML = `<div class="msg err">${esc(errText(error))}</div>`;
      return;
    }
    if (seq !== S.seq) return;
    S.orders = {}; GROUPS.forEach(g => { S.orders[g] = []; });
    (data || []).forEach(o => { if (S.orders[o.grade_group]) S.orders[o.grade_group].push(o); });
    S.hasOrders = (data || []).length > 0;
    GROUPS.forEach(g => {
      const arr = S.orders[g];
      if (keepId && arr.some(o => o.id === keepId)) S.selId[g] = keepId;
      else if (!arr.some(o => o.id === S.selId[g])) S.selId[g] = arr.length ? arr[arr.length - 1].id : null;
    });
    paintHeader();
    const o = curOrder();
    if (!o) { S.W = null; renderEmpty(); return; }
    await openOrder(o);
  }

  async function openOrder(o) {
    const seq = ++S.seq;
    const box = $id('fcTables');
    if (box) box.innerHTML = '<div class="fc-loading">กำลังโหลด…</div>';
    const W = { o, locked: o.status !== 'draft', params: Object.assign({}, DEFAULT_PARAMS, o.params || {}),
                remark: o.remark || '', tables: {}, names: [], src: emptySrc() };
    try {
      const d = await api.fetchOrderDetail(o.id);
      buildTables(W, d.tables, d.cells);
      if (!W.locked) {
        await Promise.all([ensureSnaps(), loadSavedMonths(o.grade_group)]);
        await loadAllSources(W);
      }
    } catch (e) {
      console.error(e);
      if (seq === S.seq && box) box.innerHTML = `<div class="msg err">โหลดไม่สำเร็จ: ${esc(errText(e))}</div>`;
      return;
    }
    if (seq !== S.seq) return;
    S.W = W; S.grams = [];
    paintHeader(); renderToolbar(); renderUsageBar(); renderTables(); renderFooter();
    ensureCustomers();
    S.usageNewer = false; checkUsageNewer(W);
  }

  // ตุ่มสีสถานะของกลุ่ม: เขียว = อนุมัติแล้ว · เหลือง = แบบร่าง/รอแนบเอกสาร · เทา = ยังไม่ได้จัดทำ
  function grpStatus(g) {
    const arr = S.orders[g] || [], last = arr[arr.length - 1];
    if (!last) return { c: 'n', t: 'ยังไม่ได้จัดทำ' };
    if (last.status === 'approved') return { c: 'g', t: 'อนุมัติแล้ว' };
    if (last.status === 'saved') return { c: 'y', t: 'รอแนบเอกสาร' };
    return { c: 'y', t: 'แบบร่าง' };
  }
  function grpDropdownHTML() {
    const cur = GROUP_DEFS.find(d => d.key === S.group) || GROUP_DEFS[0], cs = grpStatus(cur.key);
    return `<span class="fc-gd" id="fcGrpDd"><button type="button" class="fc-gd-btn" onclick="fcGrpToggle(event)" title="เลือกกลุ่มเกรด"><i class="fc-dot ${cs.c}"></i>${esc(cur.label)}<em>▾</em></button><div class="fc-gd-menu" id="fcGrpMenu">${GROUP_DEFS.map(d => { const st = grpStatus(d.key); return `<button type="button" class="fc-gd-it ${d.key === S.group ? 'on' : ''}" onclick="fcGrpPick('${d.key}')"><i class="fc-dot ${st.c}"></i>${esc(d.label)}<small>${st.t}</small></button>`; }).join('')}</div></span>`;
  }
  window.fcGrpToggle = function (ev) { if (ev) ev.stopPropagation(); const m = $id('fcGrpMenu'); if (m) m.classList.toggle('open'); };
  window.fcGrpPick = function (g) { const m = $id('fcGrpMenu'); if (m) m.classList.remove('open'); window.fcSelectGroup(g); };
  document.addEventListener('click', e => { const m = $id('fcGrpMenu'); if (m && m.classList.contains('open') && !e.target.closest('#fcGrpDd')) m.classList.remove('open'); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const m = $id('fcGrpMenu'); if (m) m.classList.remove('open'); } });

  // ═════════════ ส่วนหัวหน้า (แท็บเกรด / Rev / ปุ่ม) ═════════════
  function paintHeader() {
    const mb = $id('fcMonthBtn'); if (mb) mb.textContent = thMonth(S.month) || '(เลือกเดือน)';
    const cb = $id('fcCreateBtn'); if (cb) { cb.disabled = S.hasOrders; cb.title = S.hasOrders ? 'เดือนนี้จัดทำประมาณการแล้ว' : ''; }
    // แท็บเกรด
    const gt = $id('fcGradeTabs');
    if (gt) gt.innerHTML = GROUP_DEFS.map(d => {
      const g = d.key, arr = S.orders[g] || [], last = arr[arr.length - 1];
      const badge = !last ? '' : (last.status === 'approved' ? ' ✅' : (last.status === 'saved' ? ' 🔒' : ''));
      return `<button type="button" class="sub-tab ${g === 'FSC' ? 'fc-fsc' : ''} ${g === S.group ? 'active' : ''}" title="${esc(d.hint || d.label)}" onclick="fcSelectGroup('${g}')">${esc(d.label)}${badge}</button>`;
    }).join('');
    // ชิป Rev อยู่ในแถวหัวข้อ (ถัดจากชื่อกลุ่มเกรด) — สร้างใหม่ทุกครั้งที่ paintHeader
    const ri = $id('fcRevInline'); if (ri) ri.innerHTML = revChipsHTML();
  }

  function revChipsHTML() {
    const arr = S.orders[S.group] || [];
    if (!arr.length) return '';
    const cur = curOrder(), last = arr[arr.length - 1];
    const canAdd = last.status === 'approved';
    return arr.map(o => `<button type="button" class="fc-rev-tab st-${o.status} ${cur && o.id === cur.id ? 'active' : ''}"
        title="${o.status === 'draft' ? 'ร่าง' : (o.status === 'saved' ? 'ล็อกแล้ว (รอแนบเอกสารอนุมัติ)' : 'อนุมัติแล้ว')}"
        onclick="fcSelectRev('${o.id}')"><i class="d"></i>Rev.${pad2(o.rev)}${o.status === 'approved' ? ' ✓' : (o.status === 'saved' ? ' 🔒' : ' ร่าง')}</button>`).join('') +
      `<button type="button" class="fc-rev-tab fc-rev-add" ${canAdd ? '' : 'disabled'}
        title="${canAdd ? 'เพิ่ม Rev ใหม่ (คัดลอกข้อมูลจาก Rev ล่าสุด)' : 'ต้องแนบเอกสารอนุมัติของ Rev ล่าสุดก่อน จึงจะเพิ่ม Rev ใหม่ได้'}"
        onclick="fcAddRev()">+ Rev.</button>`;
  }

  function renderEmpty() {
    const box = $id('fcTables');
    if (box) box.innerHTML = `<div class="fc-empty">
        <div style="font-size:42px">📝</div>
        <div>ยังไม่ได้จัดทำประมาณการสั่งซื้อ เดือน <b>${esc(thMonth(S.month))}</b></div>
        <div class="fc-empty-sub">กดปุ่ม <b>“จัดทำประมาณการสั่งซื้อ”</b> ด้านบน ระบบจะสร้างตารางเปล่า Rev.00 ให้ทุกกลุ่ม (CA บาง, CA หนา, KA, KI, KK, KW, FSC)</div>
      </div>`;
    ['fcToolbar', 'fcFooter', 'fcUsageBar'].forEach(id => { const el = $id(id); if (el) el.innerHTML = ''; });
  }

  function statusChip(o) {
    if (o.status === 'approved') return '<span class="fc-chip ok">✅ อนุมัติแล้ว (แนบเอกสารแล้ว)</span>';
    if (o.status === 'saved') return '<span class="fc-chip lock">🔒 บันทึกและล็อกแล้ว — รอแนบเอกสารอนุมัติ</span>';
    return '<span class="fc-chip draft">✏️ ร่าง — กำลังจัดทำ</span>';
  }

  function gramLabel() {
    const n = S.grams.length;
    return n === 0 ? 'ทั้งหมด' : (n === 1 ? S.grams[0] : `เลือก ${n} แกรม`);
  }
  function renderToolbar() {
    const el = $id('fcToolbar'), W = S.W; if (!el || !W) return;
    const o = W.o;
    const gramItems = W.names.map(n => { const on = S.grams.includes(n);
      return `<label class="item ${on ? 'checked' : ''}"><input type="checkbox" value="${esc(n)}" ${on ? 'checked' : ''} onchange="fcGramChange(this)"><span>${esc(n)}</span></label>`; }).join('');
    let btns = '';
    if (o.status === 'draft') {
      btns = `<button type="button" class="fc-draft-btn" onclick="fcSave(false)" title="บันทึกร่าง (บันทึกทุกแกรมของกลุ่มนี้)">💾 บันทึกร่าง</button>
              <button type="button" class="primary" onclick="fcSave(true)">🔒 บันทึกและล็อก</button>`;
    } else if (o.status === 'saved') {
      btns = `<button type="button" onclick="fcUnlock()" style="background:#fffbeb;color:#b45309;border-color:#fcd34d">✏️ แก้ไข (ใส่รหัสผ่าน)</button>
              <button type="button" class="primary" onclick="fcAttachPick()">📎 แนบเอกสารอนุมัติ (PDF)</button>`;
    } else {
      btns = `<button type="button" class="primary" onclick="fcViewDoc()">📄 ดูเอกสารอนุมัติ</button>`;
    }
    const saved = o.saved_at ? ` · บันทึกเมื่อ ${new Date(o.saved_at).toLocaleString('th-TH')}` : '';
    el.innerHTML = `<div class="fc-tb-left">${grpDropdownHTML()}<span class="fc-cur-g" id="fcCurGram"></span><span class="fc-rev-tabs fc-rev-inline no-print" id="fcRevInline">${revChipsHTML()}</span> ${statusChip(o)}<span class="fc-muted">${saved}</span></div>
      <div class="fc-tb-right">
        <div class="fc-inline">แสดงแกรม
          <div class="grade-filter-box" id="fcGramBox">
            <button type="button" class="grade-filter-btn" onclick="fcGramToggle(event)"><span id="fcGramLabel">${esc(gramLabel())}</span><span class="arrow">▼</span></button>
            <div class="grade-dropdown fc-gram-drop hidden" id="fcGramDrop">
              <div class="grade-actions">
                <button type="button" onclick="fcGramAll()">✓ เลือกทั้งหมด</button>
                <button type="button" onclick="fcGramClear()">✗ ล้างทั้งหมด</button>
              </div>
              <div class="grade-list" id="fcGramList">${gramItems}</div>
            </div>
          </div>
        </div>
        <button type="button" onclick="fcExport()" title="ส่งออกใบนี้เป็นไฟล์ Excel">📤 Export Excel</button>
        ${btns}
      </div>`;
  }

  // ═════════════ แถบ "อัปเดตข้อมูลการใช้ม้วน" ═════════════
  const fmtDT = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('th-TH', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' น.'; };
  const SVG_REF = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
  const SVG_EYE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M3 12h18M3 18h12"/></svg>';
  function renderUsageBar() {
    const W = S.W, tb = $id('fcToolbar'); if (!tb) return;
    let el = $id('fcUsageBar');
    if (!el) { el = document.createElement('div'); el.id = 'fcUsageBar'; el.className = 'fc-ubar no-print'; tb.insertAdjacentElement('afterend', el); }
    if (!W) { el.innerHTML = ''; return; }
    const sn = W.params.usageSnap, ms = usageMonths(W);
    const range = ms[0] && ms[2] ? `${thMonth(ms[0])} – ${thMonth(ms[2])}` : '';
    let info;
    if (sn) info = `ข้อมูลที่ใช้อยู่: อัปเดตล่าสุด <b>${esc(fmtDT(sn.at))}</b>${sn.byName ? ' โดย ' + esc(sn.byName) : ''}`;
    else if (W.params.m1 || W.params.m2 || W.params.m3) info = 'ข้อมูลที่ใช้อยู่: สรุปที่บันทึกไว้เดิม (ใบเก่า) — กด "อัปเดตข้อมูล" เพื่อใช้ข้อมูลล่าสุด';
    else info = 'ยังไม่ได้อัปเดตข้อมูลการใช้ม้วน — กด "อัปเดตข้อมูล"';
    const newer = (!W.locked && S.usageNewer) ? '<span class="fc-ub-chip">มีข้อมูลใหม่กว่า</span>' : '';
    const btn = W.locked ? '<span class="fc-muted">ข้อมูลถูกล็อกตามใบนี้</span>'
      : `<button type="button" class="fc-ub-btn" id="fcUpdBtn" onclick="fcUpdateUsage()" ${S.usageBusy ? 'disabled' : ''}>${SVG_REF}<span>${S.usageBusy ? 'กำลังอัปเดต…' : 'อัปเดตข้อมูล'}</span></button>`;
    el.innerHTML = `<div class="fc-ub-l"><b>การใช้ม้วนย้อนหลัง 3 เดือน</b><span class="fc-ub-r">${esc(range)}</span><span class="fc-ub-i">${info}</span>${newer}</div>
      <div class="fc-ub-rr"><button type="button" class="fc-ub-tg" onclick="fcToggleCref()" title="ซ่อน/แสดงรายละเอียดลูกค้าที่แยก">${SVG_EYE}<span id="fcCrefTxt">${crefHidden() ? 'แสดงรายละเอียดลูกค้า' : 'ซ่อนรายละเอียดลูกค้า'}</span></button>${btn}</div>`;
    const box = $id('fcTables'); if (box) box.classList.toggle('fc-cref-off', crefHidden());
  }
  window.fcToggleCref = function () {
    try { localStorage.setItem(CREF_KEY, crefHidden() ? '0' : '1'); } catch (e) { /* ignore */ }
    const box = $id('fcTables'); if (box) box.classList.toggle('fc-cref-off', crefHidden());
    const t = $id('fcCrefTxt'); if (t) t.textContent = crefHidden() ? 'แสดงรายละเอียดลูกค้า' : 'ซ่อนรายละเอียดลูกค้า';
  };
  async function checkUsageNewer(W) {
    S.usageNewer = false;
    try {
      const sn = W.params.usageSnap;
      if (W.locked) return;
      const mx = await api.latestUsageId();
      S.usageNewer = !!sn && sn.maxId != null && mx > Number(sn.maxId);
    } catch (e) { /* ไม่แสดงชิป */ }
    if (S.W === W) renderUsageBar();
  }
  window.fcUpdateUsage = async function () {
    const W = S.W; if (!W || W.locked || S.usageBusy) return;
    if (W.params.usageSnap && !confirm('อัปเดตข้อมูลการใช้ม้วนใหม่?\n\nข้อมูลการใช้ม้วนในใบนี้จะถูกแทนที่ด้วยข้อมูลล่าสุด\n(ตัวเลขที่กรอกเอง เช่น Forecast ลูกค้า / ปรับเพิ่ม-ลด จะไม่เปลี่ยน)')) return;
    S.usageBusy = true; renderUsageBar();
    try {
      const months = api.prevMonths(S.month);
      const snap = await api.buildUsageSnap(W, months);
      W.params.usageSnap = snap; W.params.m1 = months[0]; W.params.m2 = months[1]; W.params.m3 = months[2];
      W.src.usage = api.deriveUsage(W);
      S.usageNewer = false;
      toast('อัปเดตข้อมูลการใช้ม้วนเรียบร้อย — อย่าลืมกด "บันทึกร่าง"', 'ok', 4500);
      if (snap.missing && snap.missing.length) toast('ไม่พบ Master ของ: ' + snap.missing.join(', ') + ' (ไม่ถูกนับ)', 'warn', 7000);
      renderTables();
    } catch (e) { console.error(e); toast('อัปเดตข้อมูลไม่สำเร็จ: ' + errText(e), 'err', 6000); }
    finally { S.usageBusy = false; renderUsageBar(); }
  };

  function renderFooter() {
    const el = $id('fcFooter'), W = S.W; if (!el || !W) return;
    el.innerHTML = `<label class="fc-remark-lbl">📝 หมายเหตุประมาณการ (${esc(groupLabel(S.group))} Rev.${pad2(W.o.rev)})</label>
      <textarea id="fcRemark" rows="2" placeholder="ระบุหมายเหตุ (ถ้ามี) ก่อนกดบันทึกและล็อก" ${W.locked ? 'disabled' : ''}>${esc(W.remark)}</textarea>`;
    $id('fcRemark').addEventListener('input', e => { if (S.W) S.W.remark = e.target.value; });
  }

  // ═════════════ ตาราง ═════════════
  const monthBtn = (p, val, L) =>
    `<button type="button" class="fc-gray fc-pick" data-act="monthpick" data-p="${p}" ${L ? 'disabled' : ''}>${val ? esc(thMonth(val)) : '(เลือกเดือน)'}</button>`;
  // เดือนการใช้ย้อนหลัง = 3 เดือนก่อนเดือนที่ทำประมาณการ (อัตโนมัติ ไม่ต้องเลือกเอง)
  function usageMonths(W) {
    const sn = W.params.usageSnap;
    if (sn && sn.months) return sn.months;
    if (W.params.m1 || W.params.m2 || W.params.m3) return [W.params.m1, W.params.m2, W.params.m3];
    return api.prevMonths(S.month);
  }
  const usageMonLbl = (W, i) => { const m = usageMonths(W)[i]; return `<span class="fc-gray fc-static fc-umon">${m ? esc(thMonth(m)) : '-'}</span>`; };
  const CREF_KEY = 'fc_cref_hidden';
  const crefHidden = () => { try { return localStorage.getItem(CREF_KEY) === '1'; } catch (e) { return false; } };
  // ลูกค้าที่แยก: เลือกเองอิสระ ไม่ผูกกับแถว Forecast (ใบเก่าที่ยังไม่มีรายการ → ใช้ลูกค้าเดิมเป็นค่าเริ่มต้นครั้งเดียว)
  function splitOf(tbl) { if (!Array.isArray(tbl.cfg.split)) tbl.cfg.split = (tbl.cfg.customers || []).filter(Boolean); return tbl.cfg.split; }
  const FOLD_KEY = 'fc_fold';
  const FOLD_LBL = { A: 'ย้อนหลัง', B: 'Forecast', C: 'ระดับ Stock', D: 'Stock คงเหลือ', E: 'คำนวณ', F: 'ปรับเพิ่ม/ลด', R: 'ลูกค้าที่แยก' };
  const foldAll = () => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') || {}; } catch (e) { return {}; } };
  function crefRows(W, tbl) {
    const L = W.locked, sn = W.params.usageSnap, sp = splitOf(tbl), g = esc(tbl.label), n = tbl.sizes.length;
    if (L && !sp.some(Boolean)) return '';
    const blocks = sp.map((name, i) => ({ name, i, cu: (name && sn && sn.cust) ? api.findCust(sn, name) : null }));
    const total = blocks.reduce((a, b) => a + (b.cu ? 4 : 1), 0) + (L ? 0 : 1);
    if (!total) return '';
    const ms = (sn && sn.months) || [], has = (sn && sn.has) || [true, true, true];
    const pick = b => L ? `<span class="fc-gray fc-static" title="${esc(b.name)}">${esc(b.name) || '-'}</span>`
      : `<div class="fc-custwrap" style="display:flex;align-items:center;gap:4px;width:100%"><input type="text" style="flex:1 1 auto;min-width:0;width:auto" class="fc-gray fc-cust" data-act="splitname" data-g="${g}" data-i="${b.i}" value="${esc(b.name)}" placeholder="🔍 ค้นหาลูกค้าที่แยก" autocomplete="off" title="พิมพ์ส่วนหนึ่งของรหัสหรือชื่อลูกค้า แล้วเลือกจากรายการที่ขึ้นมา"><button type="button" class="fc-x" style="flex:0 0 auto;margin:0;padding:0 2px;line-height:1" title="เอาลูกค้านี้ออก" data-act="delsplit" data-g="${g}" data-i="${b.i}">✕</button></div>`;
    const V = `<td class="fc-v fc-vR" rowspan="${total}"><button type="button" class="fc-fold" data-act="fold" data-k="R" title="ซ่อนแถวกลุ่มนี้">−</button><span>ลูกค้าที่แยก</span></td>`;
    let h = '', first = true;
    blocks.forEach(b => {
      if (!b.cu) {
        h += `<tr class="fc-row fc-cref">${first ? V : ''}<td class="fc-g fc-cref-n">${pick(b)}</td><td class="fc-s fc-cref-m">${b.name ? (sn ? 'ไม่พบข้อมูลการใช้' : 'กด "อัปเดตข้อมูล"') : 'เลือกลูกค้า'}</td>${tbl.sizes.map(() => '<td class="fc-c fc-cref-v fc-zero"></td>').join('')}<td class="fc-tot fc-zero"></td></tr>`;
        first = false; return;
      }
      const vals = tbl.sizes.map(sz => b.cu.d[tbl.key + '|' + sz] || [0, 0, 0]);
      [0, 1, 2, 3].forEach(k => {
        const avg = k === 3, lbl = avg ? 'เฉลี่ย 3 เดือน' : thMonth(ms[k]);
        const u = [0, 1, 2].filter(i => has[i]);
        const cells = vals.map(v => {
          const x = avg ? (u.length ? u.reduce((a, i) => a + v[i], 0) / u.length : 0) : v[k];
          return `<td class="fc-c fc-cref-v ${!x ? 'fc-zero' : ''}">${fmtCell('u1', x)}</td>`;
        }).join('');
        const totTxt = avg ? fmtCell('u1', u.length ? u.reduce((a, i) => a + vals.reduce((c, v) => c + v[i], 0), 0) / u.length : 0)
          : fmtCell('u1', vals.reduce((a, v) => a + v[k], 0));
        h += `<tr class="fc-row fc-cref ${avg ? 'fc-cref-avg' : ''}">${first ? V : ''}${k === 0 ? `<td class="fc-g fc-cref-n" rowspan="4">${pick(b)}</td>` : ''}<td class="fc-s fc-cref-m">${esc(lbl)}</td>${cells}<td class="fc-tot ${totTxt ? '' : 'fc-zero'}">${totTxt}</td></tr>`;
        first = false;
      });
    });
    if (!L) { h += `<tr class="fc-row fc-cref fc-cref-add">${first ? V : ''}<td colspan="${n + 3}" style="text-align:left;padding-left:12px"><button type="button" class="fc-mini" data-act="addsplit" data-g="${g}">＋ เพิ่มลูกค้าที่แยก</button></td></tr>`; }
    return h;
  }
  const dateIn = (p, val, L) =>
    `<input type="text" class="fc-gray fc-date" data-p="${p}" name="no_autofill_fc_${p}" autocomplete="new-password" value="${esc(val || '')}" placeholder="(เลือกวันที่)" readonly ${L ? 'disabled' : ''}>`;

  // ช่องลูกค้า = dropdown พิมพ์ค้นหาได้ (กล่องรายการลอยใต้ช่อง กรองตามที่พิมพ์ รองรับลูกศร/Enter/Esc)
  function syncCustDatalist() { /* เลิกใช้ datalist แล้ว — คงฟังก์ชันไว้เพื่อไม่ให้จุดเรียกเดิมพัง */ }
  const DD = { input: null, items: [], idx: -1 };
  function ddEl() {
    let el = document.getElementById('fcCustDd');
    if (!el) { el = document.createElement('div'); el.id = 'fcCustDd'; el.className = 'fc-dd hidden'; document.body.appendChild(el); }
    return el;
  }
  function ddClose() { const el = document.getElementById('fcCustDd'); if (el) el.classList.add('hidden'); DD.input = null; DD.idx = -1; }
  function ddRender(filterText) {
    const el = ddEl(), inp = DD.input; if (!inp) return;
    if (!inp.isConnected) { ddClose(); return; }   // ช่องถูกวาดตารางใหม่ไปแล้ว → ไม่เปิดรายการลอยที่มุมซ้ายบน
    const q = String(filterText || '').trim().toLowerCase();
    const isSplit = inp.dataset.act === 'splitname', tb0 = S.W && S.W.tables[inp.dataset.g];
    const used = new Set((tb0 ? (isSplit ? splitOf(tb0) : tb0.cfg.customers) : []).filter((x, k) => k !== Number(inp.dataset.i)));
    DD.items = S.customers.filter(c => !q || c.toLowerCase().includes(q));
    const real = DD.items.length;
    DD.items = DD.items.slice(0, 200); if (!isSplit) DD.items.push('__other__');   // ท้ายรายการ = "อื่นๆ (ระบุเอง)"
    el.innerHTML = (real ? '' : '<div class="fc-dd-empty">ไม่พบลูกค้าที่ตรงกับที่พิมพ์</div>')
      + DD.items.map((c, i) => c === '__other__'
        ? `<div class="fc-dd-it fc-dd-other${i === DD.idx ? ' on' : ''}" data-v="__other__">✎ อื่นๆ (พิมพ์ระบุเอง)</div>`
        : `<div class="fc-dd-it${used.has(c) ? ' used' : ''}${i === DD.idx ? ' on' : ''}" data-v="${esc(c)}">${esc(c)}${used.has(c) ? ' <small>(เลือกแล้ว)</small>' : ''}</div>`).join('')
      + (real > 200 ? `<div class="fc-dd-empty">แสดง 200 จาก ${real} รายการ — พิมพ์เพิ่มเพื่อกรอง</div>` : '');
    const r = inp.getBoundingClientRect();
    if (!r.width && !r.height) { ddClose(); return; }
    el.style.left = Math.max(4, r.left) + 'px'; el.style.minWidth = Math.max(220, r.width) + 'px';
    const below = window.innerHeight - r.bottom, h = 260;
    if (below < h && r.top > below) { el.style.top = 'auto'; el.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }
    else { el.style.bottom = 'auto'; el.style.top = (r.bottom + 4) + 'px'; }
    el.classList.remove('hidden');
  }
  function ddPick(v) {
    const inp = DD.input; if (!inp) return;
    if (v === '__other__') {   // อื่นๆ: ให้พิมพ์ระบุต่อท้ายเอง
      inp.value = 'อื่นๆ: '; ddClose(); inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (x) {}
      return;
    }
    inp.value = v; ddClose();
    inp.blur();   // ปล่อยโฟกัสก่อน แล้วค่อยแจ้ง change (กัน error ตอนวาดตารางใหม่ขณะช่องยังโฟกัสอยู่)
    setTimeout(() => inp.dispatchEvent(new Event('change', { bubbles: true })), 0);
  }
  document.addEventListener('focusin', e => {
    const t = e.target; if (!t || !t.matches || !t.matches('input[data-act="custname"],input[data-act="splitname"]')) return;
    DD.input = t; DD.idx = -1;
    if (/^อื่นๆ/.test(t.value)) { ddClose(); return; }   // แถว "อื่นๆ" แก้ข้อความได้เลย ไม่ต้องเปิดรายการ
    t.select(); ddRender('');
  });
  document.addEventListener('input', e => {
    const t = e.target; if (!t || !t.matches || !t.matches('input[data-act="custname"],input[data-act="splitname"]')) return;
    DD.input = t; DD.idx = -1;
    if (/^อื่นๆ/.test(t.value)) { ddClose(); return; }
    ddRender(t.value);
  });
  document.addEventListener('keydown', e => {
    const t = e.target; if (!t || !t.matches || !t.matches('input[data-act="custname"],input[data-act="splitname"]')) return;
    const el = document.getElementById('fcCustDd'); if (!el || el.classList.contains('hidden')) return;
    const n = DD.items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); if (!n) return;
      DD.idx = (DD.idx + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      el.querySelectorAll('.fc-dd-it').forEach((x, i) => x.classList.toggle('on', i === DD.idx));
      const on = el.querySelector('.fc-dd-it.on'); if (on) on.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      if (DD.idx >= 0 && DD.items[DD.idx]) { e.preventDefault(); ddPick(DD.items[DD.idx]); }
      else if (DD.items.filter(x => x !== '__other__').length === 1) { e.preventDefault(); ddPick(DD.items[0]); }   // มีลูกค้าตรงตัวเดียว (+ ตัวเลือกอื่นๆ)
    } else if (e.key === 'Escape') { ddClose(); }
  });
  document.addEventListener('mousedown', e => {
    const it = e.target.closest && e.target.closest('#fcCustDd .fc-dd-it');
    if (it) { e.preventDefault(); ddPick(it.dataset.v); return; }
    if (!(e.target.closest && (e.target.closest('#fcCustDd') || e.target.closest('input[data-act="custname"],input[data-act="splitname"]')))) ddClose();
  }, true);
  window.addEventListener('scroll', () => { if (DD.input) ddRender(DD.input.value); }, true);
  window.addEventListener('resize', ddClose);

  // แปลงข้อความที่พิมพ์เป็นชื่อลูกค้าในรายการ: ตรงเป๊ะ → ใช้เลย, พิมพ์บางส่วนแล้วเจอตัวเดียว → ใช้ตัวนั้น
  function resolveCustomer(text) {
    const q = String(text || '').trim();
    if (!q) return { ok: true, value: '' };
    const om = q.match(/^อื่นๆ\s*[:：]?\s*(.*)$/);
    if (om) return om[1].trim() ? { ok: true, value: 'อื่นๆ: ' + om[1].trim() } : { ok: false, other: true };
    if (S.customers.includes(q)) return { ok: true, value: q };
    const ql = q.toLowerCase();
    const hits = S.customers.filter(c => c.toLowerCase().includes(ql));
    if (hits.length === 1) return { ok: true, value: hits[0] };
    return { ok: false, count: hits.length };
  }

  function tableHTML(W, tbl) {
    const L = W.locked, P = W.params, g = esc(tbl.label), n = tbl.sizes.length, nc = tbl.cfg.customers.length;
    const calc = r => tbl.sizes.map(s => `<td class="fc-c" data-r="${r}" data-s="${s}"></td>`).join('') + `<td class="fc-tot" data-r="${r}" data-t="1"></td>`;
    const full = (r, label, cls) => `<tr class="fc-row ${cls || ''}"><td class="fc-g" colspan="2">${label}</td>${calc(r)}</tr>`;
    const fullL = (r, label, cls) => `<tr class="fc-row fc-divider ${cls || ''}"><td class="fc-g fc-gl" colspan="3">${label}</td>${calc(r)}</tr>`;
    const sub = (r, grp, span, subHtml, cls) => `<tr class="fc-row ${cls || ''}">${grp != null ? `<td class="fc-g" rowspan="${span}">${grp}</td>` : ''}<td class="fc-s">${subHtml}</td>${calc(r)}</tr>`;
    const inputs = (act, getv, i) => tbl.sizes.map(s => {
      const v = getv(s);
      return `<td class="fc-in"><input type="number" min="0" step="${act === 'cust' ? 'any' : '1'}" data-act="${act}" data-g="${g}" data-s="${s}"${i != null ? ` data-i="${i}"` : ''} value="${v == null || v === 0 && act !== 'cust' ? '' : v}" ${L ? 'disabled' : ''}></td>`;
    }).join('');
    const V = (k, label, span) => `<td class="fc-v fc-v${k}" rowspan="${span}"><button type="button" class="fc-fold" data-act="fold" data-k="${k}" title="ซ่อนแถวกลุ่มนี้">−</button><span>${label}</span></td>`;
    const FD = foldAll();
    const grp = (k, rows) => { if (!rows) return ''; const cnt = (rows.match(/<tr /g) || []).length;
      return `<tr class="fc-foldrow" data-fold="${k}"><td colspan="${n + 4}"><button type="button" class="fc-fold" data-act="fold" data-k="${k}" title="แสดงแถว">＋</button><span>${FOLD_LBL[k]}</span><i>ซ่อนอยู่ ${cnt} แถว</i></td></tr>` + rows.replace(/<tr class="/g, `<tr data-grp="${k}" class="`); };
    const ws = (row, v) => row.replace(/^(<tr[^>]*>)/, '$1' + v);
    const V0 = '<td class="fc-v fc-v0"></td>';
    const saveBtn = (!L) ? `<button type="button" class="fc-tbl-save" data-act="savedraft" title="บันทึกร่าง (บันทึกทุกแกรมของกลุ่มนี้)">💾 บันทึกร่าง</button>` : '';
    const fm = esc(thMonth(S.month)), lm = P.levelMonth ? esc(thMonth(P.levelMonth)) : '…', em = P.estMonth ? esc(thMonth(P.estMonth)) : '…';

    let h = `<table class="fc-table ${Object.keys(FD).filter(k => FD[k]).map(k => 'fold-' + k).join(' ')}" data-g="${g}" style="min-width:${22 + 152 + 172 + 50 + n * 28}px"><colgroup><col class="c-v"><col class="c-g"><col class="c-s">${tbl.sizes.map(() => '<col>').join('')}<col class="c-t"></colgroup><thead>
      <tr><th class="fc-g fc-h" colspan="3">รายการคำนวณ / Size</th>${tbl.sizes.map(s => `<th data-s="${s}">${s}</th>`).join('')}<th class="fc-tot-h">Total</th></tr></thead><tbody>`;

    // 1) การใช้ม้วน (ทั่วไป) ย้อนหลัง 3 เดือน
    let rA = '';
    ['m1', 'm2', 'm3'].forEach((p, i) => {
      const _r = sub('u' + (i + 1), i === 0 ? 'การใช้ม้วน (ทั่วไป)<br>ย้อนหลัง 3 เดือน<br><span class="fc-muted">ไม่รวมลูกค้าที่แยก</span>' : null, 3, usageMonLbl(W, i));
      rA += i === 0 ? ws(_r, V('A', 'ย้อนหลัง', 3)) : _r;
    });
    h += grp('A', rA);
    // 2) เฉลี่ย
    h += fullL('avg3', 'การใช้ม้วน (ทั่วไป) เฉลี่ย 3 เดือน', 'fc-calc fc-hl1');
    h += grp('R', crefRows(W, tbl));
    // 3) กลุ่มลูกค้า Forecast
    let rB = '';
    for (let i = 0; i < nc; i++) {
      const cur = tbl.cfg.customers[i] || '';
      const sel = L ? `<span class="fc-gray fc-static" title="${esc(cur)}">${esc(cur) || '-'}</span>`
        : `<div class="fc-custwrap" style="display:flex;align-items:center;gap:4px;width:100%"><input type="text" style="flex:1 1 auto;min-width:0;width:auto" class="fc-gray fc-cust" data-act="custname" data-g="${g}" data-i="${i}" value="${esc(cur)}" placeholder="🔍 ค้นหาลูกค้า" autocomplete="off" title="พิมพ์ส่วนหนึ่งของรหัสหรือชื่อลูกค้า แล้วเลือกจากรายการที่ขึ้นมา">` +
          (i >= 3 ? `<button type="button" class="fc-x" style="flex:0 0 auto;margin:0;padding:0 2px;line-height:1" title="ลบแถวนี้" data-act="delcust" data-g="${g}" data-i="${i}">✕</button>` : '') + '</div>';
      const grp = i === 0 ? `จำนวนม้วนกระดาษ -<br>กลุ่มลูกค้า Forecast${L ? '' : `<br><button type="button" class="fc-mini" data-act="addcust" data-g="${g}">＋ เพิ่มแถว</button>`}` : null;
      rB += `<tr class="fc-row">${i === 0 ? V('B', 'Forecast', nc) : ''}${grp != null ? `<td class="fc-g" rowspan="${nc}">${grp}</td>` : ''}<td class="fc-s">${sel}</td>${inputs('cust', s => tbl.cells[s].cust[i], i)}<td class="fc-tot" data-r="cust${i}" data-t="1"></td></tr>`;
    }
    h += grp('B', rB);
    // 4) ระดับ Stock เดือน (เลือกเดือน + Snapshot)
    let snapSel = '', lvExtra = '';
    const _mode = m => m === 'full' ? 'ม้วนเต็ม' : 'ใช้จริง';
    if (L) { if (P.levelMode) lvExtra = _mode(P.levelMode); }
    else if (P.levelMonth) {
      const opts = snapOptions(P.levelMonth);
      const cur = opts.find(s => String(s.id) === String(P.levelSnapId)) || opts[0];
      if (opts.length <= 1) { if (cur) lvExtra = _mode(cur.mode); else snapSel = '<span class="fc-muted">— ไม่มี Snapshot —</span>'; }
      else snapSel = `<select class="fc-gray fc-snap" data-act="snap">${opts.map(s => `<option value="${s.id}" ${String(s.id) === String(P.levelSnapId) ? 'selected' : ''}>${esc(shortTitle(s.title))} · ${_mode(s.mode)}</option>`).join('')}</select>`;
    }
    const lvBtn = `<button type="button" class="fc-gray fc-pick fc-lv" data-act="monthpick" data-p="levelMonth" ${L ? 'disabled' : ''}>${P.levelMonth ? esc(thMonth(P.levelMonth)) + (lvExtra ? ' · ' + lvExtra : '') : '(เลือกเดือน)'}</button>`;
    let rC = `<tr class="fc-row">${V('C', 'ระดับ Stock', 2)}<td class="fc-g">ระดับ Stock เดือน :</td><td class="fc-s">${lvBtn}${snapSel ? '<br>' + snapSel : ''}</td>${calc('stock_level')}</tr>`;
    // 5) % ของระดับ Stock
    rC += full('level_pct_qty', `<input type="number" class="fc-pct" min="0" max="100" step="1" data-act="pct" data-g="${g}" value="${tbl.cfg.pct}" ${L ? 'disabled' : ''}> % ของระดับ Stock เดือน : ${lm}`);
    h += grp('C', rC);
    // 6) ประมาณการ (ก่อนหัก Stock)
    h += fullL('est_before', `ประมาณการใช้ม้วนเดือน : <b>${fm}</b> (ก่อนหัก Stock)`, 'fc-calc fc-strong fc-hl2');
    // 7-9) Stock / รับม้วน / ยอดจอง
    let rD = ws(sub('stock_qty', 'Stock ณ วันที่ :', 1, dateIn('stockDate', P.stockDate, L)), V('D', 'Stock คงเหลือ', 3));
    rD += sub('receive_qty', 'รับม้วนกระดาษ ณ วันที่', 1, dateIn('recvDate', P.recvDate, L));
    rD += sub('reserve_qty', 'ยอดจองคงเหลือ ณ วันที่ :', 1, dateIn('resvDate', P.resvDate, L));
    h += grp('D', rD);
    // 10) คงเหลือรวมยอดจอง
    h += fullL('total_avail', 'ม้วนกระดาษคงเหลือรวมยอดจอง', 'fc-calc fc-hl1');
    // 11) ประมาณการใช้ม้วนเดือน (Rev ล่าสุดที่บันทึก)
    let rE = ws(sub('est_month', '<span style="white-space:nowrap">ประมาณการใช้ม้วนเดือน :</span>', 1, `<span class="fc-pick-wrap">${monthBtn('estMonth', P.estMonth, L)}${W.src.estRev != null ? `<i class="fc-rev-in">Rev.${pad2(W.src.estRev)}</i>` : ''}</span>`), V('E', 'คำนวณ', 2));
    // 12) / 13)
    rE += full('after_deduct', `ม้วนกระดาษคงเหลือ<br>หลังจากหักประมาณการใช้เดือน : ${em}`, 'fc-calc');
    h += grp('E', rE);
    h += fullL('est_after', `ประมาณการใช้ม้วนเดือน : <b>${fm}</b> (หลังหัก Stock)`, 'fc-calc fc-strong fc-hl2');
    // 14) ปรับเพิ่ม/ลด
    let rF = `<tr class="fc-row fc-adj">${V('F', 'ปรับเพิ่ม/ลด', 2)}<td class="fc-g" rowspan="2">ปรับเพิ่มหรือลดจำนวน<br>ตามสถานการณ์ปัจจุบัน</td><td class="fc-s">ปรับเพิ่มจำนวน +</td>${inputs('adjP', s => tbl.cells[s].adjP)}<td class="fc-tot" data-r="adjP" data-t="1"></td></tr>`;
    rF += `<tr class="fc-row fc-adj"><td class="fc-s">ปรับลดจำนวน −</td>${inputs('adjM', s => tbl.cells[s].adjM)}<td class="fc-tot" data-r="adjM" data-t="1"></td></tr>`;
    h += grp('F', rF);
    // 15) สรุป
    h += fullL('order_qty', `สรุปประมาณการสั่งซื้อม้วนเดือน : <b>${fm}</b>`, 'fc-final');
    // 16) หมายเหตุ
    h += `<tr class="fc-row">${V0}<td class="fc-g" colspan="2">หมายเหตุ</td>${tbl.sizes.map(s => {
      const nt = tbl.cells[s].note;
      return `<td class="fc-note-td"><button type="button" class="fc-note ${nt ? 'has' : ''}" data-act="note" data-g="${g}" data-s="${s}" title="${esc(nt || (L ? '' : 'คลิกเพื่อใส่หมายเหตุ'))}">${nt ? '!' : (L ? '' : '＋')}</button></td>`;
    }).join('')}<td class="fc-tot"></td></tr>`;
    return h + '</tbody></table>';
  }

  function renderTables() {
    syncCustDatalist();
    const box = $id('fcTables'), W = S.W; if (!box || !W) return;
    const sxs = {}; box.querySelectorAll('.fc-tbl-wrap').forEach(w => { sxs[w.dataset.gw] = w.scrollLeft; });
    const wy = window.scrollY;
    S.fp.forEach(f => { try { f.destroy(); } catch (e) { /* ignore */ } }); S.fp = [];
    const names = S.grams.length ? W.names.filter(n => S.grams.includes(n)) : W.names;
    if (!names.length) { box.innerHTML = '<div class="fc-empty"><div>ไม่พบ Gradegram ของกลุ่มนี้ใน Master Data</div></div>'; return; }
    box.innerHTML = names.map(n => `<div class="fc-tbl-wrap" data-gw="${esc(n)}">${tableHTML(W, W.tables[n])}</div>`).join('');
    // วันที่ (flatpickr เหมือนหน้าอื่น)
    box.querySelectorAll('input.fc-date:not([disabled])').forEach(el => {
      const p = el.dataset.p;
      S.fp.push(flatpickr(el, { locale: 'th', dateFormat: 'Y-m-d', defaultDate: el.value || null, allowInput: false, disableMobile: true,
        onChange: (d, str) => { if (S.W && str !== (S.W.params[p] || '')) setParam(p, str); } }));
    });
    names.forEach(n => {
      const tbl = W.tables[n], el = box.querySelector(`table[data-g="${CSS.escape(n)}"]`);
      tbl._tds = {};
      el.querySelectorAll('td[data-r]').forEach(td => { tbl._tds[td.dataset.r + '|' + (td.dataset.t ? 't' : td.dataset.s)] = td; });
      tbl._el = el;
      recalcTable(tbl, true);
    });
    box.querySelectorAll('.fc-tbl-wrap').forEach(w => { if (sxs[w.dataset.gw]) w.scrollLeft = sxs[w.dataset.gw]; });
    if (Math.abs(window.scrollY - wy) > 1) window.scrollTo(0, wy);
    if (!names.includes(S.page)) S.page = names[0];
    applyPage(names);
  }

  // ═════════════ แสดงทีละตาราง + ติ่งแกรมด้านซ้าย ═════════════
  function pageNames() { return [...document.querySelectorAll('#fcTables .fc-tbl-wrap')].map(w => w.dataset.gw); }
  function updateWarn() {
    const el = $id('fcWarn'), W = S.W; if (!el) return;
    if (!W) { el.classList.add('hidden'); return; }
    const bad = Object.keys(W.tables).filter(n => W.tables[n] && W.tables[n]._neg > 0 && (!S.paged || n === S.page));
    if (!bad.length) { el.classList.add('hidden'); el.textContent = ''; railOffset(); return; }
    el.textContent = '⚠ ' + (S.paged ? S.page : bad.join(', ')) + ': ' + NEG_MSG;
    el.classList.remove('hidden'); railOffset();
  }
  function markRail(name, on) { const b = document.querySelector('#fcRail .it[data-n="' + (window.CSS && CSS.escape ? CSS.escape(name) : name) + '"]'); if (b) b.classList.toggle('warn', !!on); }
  function railOffset() { const r = $id('fcRail'), w = document.querySelector('#fcTables .fc-tbl-wrap:not(.fc-pg-hide)'); if (!r || !w || !r.parentElement) return; const d = w.getBoundingClientRect().top - r.parentElement.getBoundingClientRect().top; r.style.marginTop = Math.max(0, Math.round(d)) + 'px'; }
  window.addEventListener('resize', () => { try { railOffset(); } catch (_) {} });
  function applyPage(names) {
    names = names || pageNames();
    const rail = $id('fcRail'), W = S.W;
    document.querySelectorAll('#fcTables .fc-tbl-wrap').forEach(w => {
      w.classList.toggle('fc-pg-hide', S.paged && w.dataset.gw !== S.page);
    });
    const cg = $id('fcCurGram'); if (cg) cg.textContent = S.paged && S.page ? '› ' + S.page : '';
    updateWarn();
    if (!rail) return;
    if (!W || names.length < 1) { rail.innerHTML = ''; return; }
    rail.classList.toggle('fc-rail-all', !S.paged);
    rail.innerHTML = names.map(n => { const t = W.tables[n];
      return `<button type="button" class="it ${S.paged && n === S.page ? 'on' : ''} ${t && t._neg > 0 ? 'warn' : ''}" data-n="${esc(n)}" title="${esc(n)}">${esc(n)}</button>`; }).join('');
    railOffset();
  }
  function goPage(name, keepScroll) {
    if (!name || !pageNames().includes(name)) return;
    S.page = name; applyPage();
    if (S.paged && !keepScroll) { const b = $id('fcTables'); if (b) { const y = b.getBoundingClientRect().top + window.scrollY - 150; window.scrollTo({ top: Math.max(0, y) }); } }
    else if (!S.paged) { const w = document.querySelector('#fcTables .fc-tbl-wrap[data-gw="' + (window.CSS && CSS.escape ? CSS.escape(name) : name) + '"]'); if (w) w.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  }
  function stepPage(d) { const ns = pageNames(), i = ns.indexOf(S.page), j = i + d; if (j >= 0 && j < ns.length) { goPage(ns[j]); return true; } return false; }
  window.fcGoPage = goPage;

  function recalcTable(tbl, silent) {
    const W = S.W; if (!W || !tbl._el) return;
    const tot = {}; let neg = 0;
    const put = (r, s, v) => { const td = tbl._tds[r + '|' + s]; if (td) { td.textContent = fmtCell(r, v); td.classList.toggle('fc-zero', !v || Math.abs(v) < 1e-9); } };
    tbl.sizes.forEach(s => {
      const v = getV(W, tbl, s), c = tbl.cells[s];
      CALC_ROWS.forEach(r => { put(r, s, v[r]); if (v[r] != null) tot[r] = (tot[r] || 0) + v[r]; });
      c.cust.forEach((x, i) => { tot['cust' + i] = (tot['cust' + i] || 0) + num(x); });
      tot.adjP = (tot.adjP || 0) + c.adjP; tot.adjM = (tot.adjM || 0) + c.adjM;
      const bad = v.order_qty != null && v.order_qty < 0;
      if (bad) neg++;
      ['est_after', 'after_deduct', 'est_before'].forEach(r => { const td = tbl._tds[r + '|' + s]; if (td) td.classList.toggle('fc-neg-val', (v[r] || 0) < -1e-9); });
      { const td = tbl._tds['est_after|' + s]; if (td) { const x = v.est_after || 0; td.classList.toggle('fc-low-val', x > 1e-9 && x < 1); } }
      ['est_before', 'est_after'].forEach(r => { const td = tbl._tds[r + '|' + s]; if (!td) return; const x = v[r] || 0;
        td.classList.toggle('fc-lvl-red', x < -1e-9); td.classList.toggle('fc-lvl-yel', x >= -1e-9 && x < 1 - 1e-9); });
      const td15 = tbl._tds['order_qty|' + s]; if (td15) { td15.classList.toggle('fc-neg', bad); td15.title = bad ? NEG_MSG : ''; }
      const rs = tbl._el.querySelector(`input[data-act="adjM"][data-s="${s}"]`); if (rs) rs.classList.toggle('fc-neg-in', bad);
    });
    Object.keys(tot).forEach(r => { const td = tbl._tds[r + '|t']; if (td) { td.textContent = fmtTot(r, tot[r]); td.classList.toggle('fc-zero', !tot[r] || Math.abs(tot[r]) < 1e-9); } });
    tbl._neg = neg; markRail(tbl.label, neg > 0); updateWarn();
    if (!silent && neg > tbl._neg) toast('⚠️ ' + NEG_MSG, 'warn', 4500);
    tbl._neg = neg;
  }

  // ═════════════ เปลี่ยนค่าในช่องสีเทา ═════════════
  async function setParam(p, v) {
    const W = S.W; if (!W || W.locked) return;
    W.params[p] = v;
    if (p === 'levelMonth') {
      const sn = v ? defaultSnap(snapOptions(v)) : null;
      applySnap(W, sn);
      await loadSource('level');
    } else if (p === 'levelSnapId') {
      applySnap(W, (S.snaps || []).find(s => String(s.id) === String(v)) || null);
      await loadSource('level');
    } else if (SRC_OF[p]) await loadSource(SRC_OF[p]);
    renderTables();
  }
  function applySnap(W, sn) {
    W.params.levelSnapId = sn ? sn.id : null;
    W.params.levelSnapTitle = sn ? sn.title : '';
    W.params.levelMode = sn ? sn.mode : '';
  }

  // ตัวเลือกเดือน+ปี (ปีแสดงเป็น พ.ศ.)
  function closePicker() { const el = $id('fcMp'); if (el) el.remove(); document.removeEventListener('mousedown', onDocDown, true); }
  function onDocDown(e) { const el = $id('fcMp'); if (el && !el.contains(e.target) && !e.target.closest('[data-act="monthpick"],#fcMonthBtn')) closePicker(); }
  function openMonthPicker(anchor, opt) {
    closePicker();
    let year = opt.value ? Number(opt.value.slice(0, 4)) : new Date().getFullYear();
    const box = document.createElement('div'); box.id = 'fcMp'; box.className = 'fc-mp';
    const draw = () => {
      box.innerHTML = `<div class="fc-mp-head"><button type="button" data-y="-1">◀</button><b>${year + 543}</b><button type="button" data-y="1">▶</button></div>
        <div class="fc-mp-grid">${THAI_MONTHS_SHORT.map((nm, i) => {
          const ym = `${year}-${pad2(i + 1)}`, ok = !opt.allowed || opt.allowed.has(ym);
          return `<button type="button" class="${ym === opt.value ? 'sel' : ''}" data-m="${ym}" ${ok ? '' : 'disabled'}>${nm}</button>`;
        }).join('')}</div>
        ${opt.hint ? `<div class="fc-mp-hint">${opt.hint}</div>` : ''}
        ${opt.clearable ? '<div class="fc-mp-foot"><button type="button" data-clear="1">ล้างค่า</button></div>' : ''}`;
    };
    draw();
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.y) { year += Number(b.dataset.y); draw(); }
      else if (b.dataset.m) { closePicker(); opt.onPick(b.dataset.m); }
      else if (b.dataset.clear) { closePicker(); opt.onPick(''); }
    });
    document.body.appendChild(box);
    const r = anchor.getBoundingClientRect();
    box.style.top = Math.min(window.innerHeight - 290, r.bottom + 4) + 'px';
    box.style.left = Math.max(8, Math.min(window.innerWidth - 250, r.left)) + 'px';
    setTimeout(() => document.addEventListener('mousedown', onDocDown, true), 0);
  }

  // ═════════════ เหตุการณ์ในตาราง ═════════════
  function bindOnce() {
    if (S.bound) return; S.bound = true;
    const box = $id('fcTables');

    box.addEventListener('input', e => {
      const t = e.target, act = t.dataset.act, W = S.W;
      if (!act || !W || W.locked) return;
      const tbl = W.tables[t.dataset.g]; if (!tbl) return;
      if (act === 'cust') {
        const v = t.value === '' ? null : Number(t.value);
        tbl.cells[Number(t.dataset.s)].cust[Number(t.dataset.i)] = (v == null || isNaN(v)) ? null : v;
      } else if (act === 'adjP' || act === 'adjM') {
        const v = Math.max(0, Math.floor(Number(t.value) || 0));
        tbl.cells[Number(t.dataset.s)][act] = v;
      } else if (act === 'pct') {
        tbl.cfg.pct = t.value === '' ? 0 : Math.min(100, Math.max(0, Number(t.value)));
      } else return;
      recalcTable(tbl);
    });

    box.addEventListener('change', e => {
      const t = e.target, act = t.dataset.act, W = S.W;
      if (!act || !W || W.locked) return;
      const tbl = W.tables[t.dataset.g];
      if (act === 'splitname') {
        const i = Number(t.dataset.i), sp = splitOf(tbl), r = resolveCustomer(t.value);
        if (!r.ok || /^อื่นๆ/.test(r.value || '')) {
          toast(r.count > 1 ? `พบลูกค้า ${r.count} รายที่ตรงกัน กรุณาพิมพ์ให้เจาะจงขึ้นหรือเลือกจากรายการ` : 'ไม่พบลูกค้านี้ในรายการ กรุณาเลือกจากรายการที่ขึ้นมา', 'warn');
          t.value = sp[i] || ''; return;
        }
        if (r.value && sp.some((x, k) => k !== i && x === r.value)) { toast('ลูกค้านี้ถูกเลือกแยกไว้แล้ว', 'warn'); t.value = sp[i] || ''; return; }
        sp[i] = r.value;
        if (W.params.usageSnap && !W.locked) W.src.usage = api.deriveUsage(W);
        renderTables();
        return;
      }
      if (act === 'custname') {
        const i = Number(t.dataset.i);
        const r = resolveCustomer(t.value);
        if (!r.ok) {
          toast(r.other ? 'กรุณาพิมพ์ระบุว่า "อื่นๆ" คืออะไร เช่น อื่นๆ: ลูกค้าใหม่' : r.count > 1 ? `พบลูกค้า ${r.count} รายที่ตรงกัน กรุณาพิมพ์ให้เจาะจงขึ้นหรือเลือกจากรายการ` : 'ไม่พบลูกค้านี้ในรายชื่อ กรุณาเลือกจากรายการที่แสดง', 'warn');
          t.value = tbl.cfg.customers[i] || ''; return;
        }
        const v = r.value;
        if (v && tbl.cfg.customers.some((x, k) => k !== i && x === v)) { toast('ลูกค้านี้ถูกเลือกในตารางนี้แล้ว', 'warn'); t.value = tbl.cfg.customers[i] || ''; return; }
        tbl.cfg.customers[i] = v;
        if (W.params.usageSnap && !W.locked) W.src.usage = api.deriveUsage(W);
        renderTables();
      } else if (act === 'snap') setParam('levelSnapId', t.value || null);
    });

    box.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act, W = S.W; if (!W) return;
      if (act === 'fold') {
        const k = b.dataset.k, FD = foldAll(); FD[k] = FD[k] ? 0 : 1;
        try { localStorage.setItem(FOLD_KEY, JSON.stringify(FD)); } catch (x) { /* ignore */ }
        box.querySelectorAll('.fc-table').forEach(t => t.classList.toggle('fold-' + k, !!FD[k]));
        return;
      }
      if (act === 'savedraft') { if (!W.locked) window.fcSave(false); return; }
      if (act === 'monthpick') {
        if (W.locked) return;
        const p = b.dataset.p;
        const opt = { value: W.params[p], clearable: true, onPick: ym => setParam(p, ym) };
        if (p === 'levelMonth') { opt.allowed = snapMonths(); opt.hint = 'เลือกได้เฉพาะเดือนที่บันทึก Snapshot ไว้ในหน้า Stock Level'; }
        if (p === 'estMonth') { opt.allowed = new Set(S.savedMonths); opt.hint = 'เลือกได้เฉพาะเดือนที่บันทึกประมาณการไว้แล้ว (ไม่ใช่เดือนที่กำลังจัดทำ)'; }
        openMonthPicker(b, opt);
        return;
      }
      if (W.locked && act !== 'note') return;
      const tbl = W.tables[b.dataset.g];
      if (act === 'note') {
        const s = Number(b.dataset.s), c = tbl.cells[s];
        if (W.locked) { if (c.note) alert(`หมายเหตุ ${tbl.label} Size ${s}:\n\n${c.note}`); return; }
        const v = prompt(`หมายเหตุ ${tbl.label} · Size ${s}`, c.note || '');
        if (v === null) return;
        c.note = v.trim(); b.textContent = c.note ? '!' : '＋'; b.classList.toggle('has', !!c.note); b.title = c.note || 'คลิกเพื่อใส่หมายเหตุ';
      } else if (act === 'addsplit') {
        splitOf(tbl).push(''); renderTables();
      } else if (act === 'delsplit') {
        splitOf(tbl).splice(Number(b.dataset.i), 1);
        if (W.params.usageSnap) W.src.usage = api.deriveUsage(W);
        renderTables();
      } else if (act === 'addcust') {
        tbl.cfg.customers.push('');
        tbl.sizes.forEach(s => tbl.cells[s].cust.push(null));
        renderTables();
      } else if (act === 'delcust') {
        const i = Number(b.dataset.i);
        if (i < 3) return;
        if (tbl.sizes.some(s => num(tbl.cells[s].cust[i])) && !confirm('แถวนี้มีจำนวนม้วนอยู่ ยืนยันลบ?')) return;
        tbl.cfg.customers.splice(i, 1);
        tbl.sizes.forEach(s => tbl.cells[s].cust.splice(i, 1));
        if (W.params.usageSnap) W.src.usage = api.deriveUsage(W);
        renderTables();
      }
    });

    // ไฮไลท์ทั้งคอลัมน์ Size ที่เมาส์ชี้ (เหมือนไฮไลท์แถว)
    let hlTbl = null, hlS = null;
    const clearColHl = () => { if (hlTbl) hlTbl.querySelectorAll('.fc-col-hl').forEach(el => el.classList.remove('fc-col-hl')); hlTbl = null; hlS = null; };
    // ไฮไลท์ตามช่องที่กรอกอยู่ (คลิก/กดลูกศร) ไม่ตามเมาส์ — เมาส์ขยับไปไหนก็ไม่เปลี่ยน
    document.addEventListener('focusin', e => {
      const el = e.target;
      const c = el.closest && el.closest('.fc-table td.fc-in');
      if (!c) return;
      const s = el.dataset && el.dataset.s; const tb = c.closest('.fc-table');
      if (!s || !tb) return clearColHl();
      if (tb === hlTbl && s === hlS) return;
      clearColHl(); hlTbl = tb; hlS = s;
      tb.querySelectorAll('[data-s]').forEach(x => { if (x.dataset.s === s) (x.closest('td,th') || x).classList.add('fc-col-hl'); });
    });
    document.addEventListener('click', e => {
      const d = $id('fcGramDrop'); if (d && !d.classList.contains('hidden') && !e.target.closest('#fcGramBox')) d.classList.add('hidden');
    });
    $id('fcPdfInput').addEventListener('change', fcAttachUpload);
    ['fcPwInput', 'fcPwNote'].forEach(id => $id(id)?.addEventListener('keypress', e => { if (e.key === 'Enter') window.fcPwConfirm(); }));

    // ติ่งแกรม / ปุ่ม ‹ › / สลับโหมด
    document.addEventListener('click', e => {
      const it = e.target.closest && e.target.closest('#fcRail .it'); if (it) { if (!S.paged) { S.paged = true; try { localStorage.setItem('fcPaged', '1'); } catch (_) {} } goPage(it.dataset.n, true); return; }
      const pg = e.target.closest && e.target.closest('.fc-pgnav button[data-pg]'); if (pg) { stepPage(Number(pg.dataset.pg)); return; }
      if (e.target.closest && e.target.closest('#fcRail .fc-rail-mode')) {
        S.paged = !S.paged; try { localStorage.setItem('fcPaged', S.paged ? '1' : '0'); } catch (_) {}
        applyPage(); }
    });
    // PageDown / PageUp = ตารางถัดไป/ก่อนหน้า (เฉพาะโหมดทีละตาราง)
    document.addEventListener('keydown', e => {
      if (!S.paged || (e.key !== 'PageDown' && e.key !== 'PageUp')) return;
      if (!$id('tab-forecast') || $id('tab-forecast').classList.contains('hidden')) return;
      if (e.target.closest && e.target.closest('.modal-bg, textarea, .dd-menu')) return;
      if (stepPage(e.key === 'PageDown' ? 1 : -1)) e.preventDefault();
    });
    // เลื่อนล้อลงสุดหน้า 1 ครั้ง → ไปตารางถัดไป
    let wheelLock = 0;
    window.addEventListener('wheel', e => {
      if (!S.paged || e.ctrlKey || e.deltaY <= 0 || e.defaultPrevented) return;
      const tab = $id('tab-forecast'); if (!tab || tab.classList.contains('hidden')) return;
      if (e.target.closest && e.target.closest('.modal-bg, .dd-menu, .flatpickr-calendar, .grade-dropdown, textarea')) return;
      const el = document.documentElement, bottom = window.innerHeight + window.scrollY >= el.scrollHeight - 3;
      const bn = document.querySelector('.page-banner'); if (bn && !bn.classList.contains('bn-collapsed') && window.scrollY <= 1) return;   // ให้แบนเนอร์พับก่อน
      if (!bottom || Date.now() < wheelLock) return;
      if (stepPage(1)) wheelLock = Date.now() + 600;
    }, { passive: true });

    // เลื่อนช่องกรอกด้วยคีย์บอร์ด: Enter / ↓ = ลงช่องถัดไปใน Size เดียวกัน · Shift+Enter / ↑ = ขึ้น
    // ถึงแถวสุดท้ายของตาราง → ข้ามไปแถวแรกของตารางแกรมถัดไป (และย้อนกลับตารางก่อนหน้าได้)
    document.addEventListener('keydown', e => {
      const inp = e.target;
      if (!inp || inp.tagName !== 'INPUT' || !inp.closest || !inp.closest('.fc-table td.fc-in')) return;
      if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
      let dir = 0;
      if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) dir = 1;
      else if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) dir = -1;
      if (!dir) return;
      const tbl = inp.closest('.fc-table'), sz = inp.dataset.s;
      const colInputs = t => [...t.querySelectorAll('td.fc-in input:not(:disabled)')].filter(x => x.offsetParent);
      const same = colInputs(tbl).filter(x => x.dataset.s === sz);
      const i = same.indexOf(inp);
      let next = same[i + dir];
      if (!next) {
        const tables = [...document.querySelectorAll('#fcTables .fc-table')];
        let k = tables.indexOf(tbl) + dir;
        while (k >= 0 && k < tables.length && !next) {
          if (S.paged && !tables[k].offsetParent) goPage(tables[k].dataset.g, true);
          const all = colInputs(tables[k]);
          const sizes = [...new Set(all.map(x => x.dataset.s))];
          if (sizes.length) {
            const pick = sizes.includes(sz) ? sz : sizes.reduce((a, b) => Math.abs(Number(b) - Number(sz)) < Math.abs(Number(a) - Number(sz)) ? b : a);
            const col = all.filter(x => x.dataset.s === pick);
            next = dir > 0 ? col[0] : col[col.length - 1];
          }
          k += dir;
        }
      }
      e.preventDefault();
      if (!next) return;
      next.focus();
      try { next.select(); } catch (_) {}
      if (next.closest('.fc-table') !== tbl) { if (S.paged) window.scrollTo({ top: Math.max(0, next.closest('.fc-tbl-wrap').getBoundingClientRect().top + window.scrollY - 150) }); next.scrollIntoView({ block: 'nearest' }); }
    });
  }

  // ═════════════ บันทึก / ล็อก / แก้ไข / แนบ / Rev ═════════════
  function anyNegative(W) {
    return W.names.some(n => { const t = W.tables[n]; return t.sizes.some(s => (getV(W, t, s).order_qty || 0) < 0); });
  }
  function buildPayload(W) {
    return W.names.map(n => {
      const t = W.tables[n];
      return { gradegram: n, config: { pct: t.cfg.pct, customers: t.cfg.customers, split: Array.isArray(t.cfg.split) ? t.cfg.split : undefined },
        cells: t.sizes.map(s => { const c = t.cells[s], v = getV(W, t, s);
          return Object.assign({ size: s }, v, { cust: c.cust, adj_plus: c.adjP, adj_minus: c.adjM, note: c.note || null }); }) };
    });
  }

  window.fcSave = async function (lock) {
    const W = S.W; if (!W || W.locked || S.saving) return;
    if (anyNegative(W)) { toast('❌ ' + NEG_MSG, 'err', 6000); W.names.forEach(n => recalcTable(W.tables[n], true)); return; }
    if (lock) {
      const P = W.params, miss = [];
      if (!P.m1 && !P.m2 && !P.m3) miss.push('การใช้ม้วนย้อนหลัง');
      if (!P.levelSnapId) miss.push('ระดับ Stock เดือน');
      if (!P.stockDate) miss.push('Stock ณ วันที่');
      if (!P.recvDate) miss.push('รับม้วนกระดาษ ณ วันที่');
      if (!P.resvDate) miss.push('ยอดจองคงเหลือ ณ วันที่');
      let msg = `ยืนยัน "บันทึกและล็อก" ${groupLabel(S.group)} Rev.${pad2(W.o.rev)} เดือน ${thMonth(S.month)} ?\n\nหลังล็อกจะแก้ไขไม่ได้ (ต้องใส่รหัสผ่านก่อน)`;
      if (miss.length) msg = `⚠️ ยังไม่ได้เลือก: ${miss.join(', ')}\n\n` + msg;
      if (!confirm(msg)) return;
    }
    S.saving = true;
    try {
      await api.saveOrder(W.o.id, W.params, W.remark, buildPayload(W), lock);
      toast(lock ? '🔒 บันทึกและล็อกเรียบร้อย — แนบเอกสารอนุมัติ (PDF) เมื่อลงนามครบ' : '💾 บันทึกร่างเรียบร้อย', 'ok', 4000);
      await loadMonth(W.o.id);
    } catch (e) { console.error(e); toast('บันทึกไม่สำเร็จ: ' + errText(e), 'err', 6000); }
    finally { S.saving = false; }
  };

  // ขอรหัสผ่าน (Modal)
  function askPassword(title, message) {
    if (S.pwResolve) { S.pwResolve(null); S.pwResolve = null; }
    $id('fcPwTitle').textContent = title; $id('fcPwMsg').innerHTML = message;
    $id('fcPwInput').value = ''; $id('fcPwNote').value = ''; $id('fcPwErr').innerHTML = '';
    openModal('modalFcPassword');
    setTimeout(() => $id('fcPwInput').focus(), 50);
    return new Promise(res => { S.pwResolve = res; });
  }
  window.fcPwConfirm = function () {
    const pw = $id('fcPwInput').value, note = $id('fcPwNote').value.trim();
    if (!pw) { $id('fcPwErr').innerHTML = '<div class="msg err">กรุณากรอกรหัสผ่าน</div>'; return; }
    if (!note) { $id('fcPwErr').innerHTML = '<div class="msg err">กรุณาระบุหมายเหตุเหตุผลที่แก้ไข</div>'; return; }
    closeModal('modalFcPassword');
    if (S.pwResolve) { S.pwResolve({ password: pw, note }); S.pwResolve = null; }
  };
  window.fcPwCancel = function () {
    closeModal('modalFcPassword');
    if (S.pwResolve) { S.pwResolve(null); S.pwResolve = null; }
  };

  window.fcUnlock = async function () {
    const W = S.W; if (!W || W.o.status !== 'saved') return;
    const r = await askPassword('🔒 ยืนยันรหัสผ่านเพื่อแก้ไข',
      `ปลดล็อก <b>${esc(groupLabel(S.group))} Rev.${pad2(W.o.rev)}</b> เดือน ${esc(thMonth(S.month))}<br>กรอกรหัสผ่านประมาณการสั่งซื้อ และระบุเหตุผลที่แก้ไข`);
    if (!r) return;
    try {
      await api.unlockOrder(W.o.id, r.password, r.note);
      toast('✏️ ปลดล็อกแล้ว แก้ไขได้ — อย่าลืมกดบันทึกและล็อกอีกครั้ง', 'ok', 4000);
      await loadMonth(W.o.id);
    } catch (e) { toast('ปลดล็อกไม่สำเร็จ: ' + errText(e), 'err', 6000); }
  };

  window.fcAttachPick = function () {
    const W = S.W; if (!W || W.o.status !== 'saved') return;
    $id('fcPdfInput').value = ''; $id('fcPdfInput').click();
  };
  async function fcAttachUpload(ev) {
    const f = ev.target.files && ev.target.files[0], W = S.W;
    if (!f || !W || W.o.status !== 'saved') return;
    if (!(f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) { toast('กรุณาเลือกไฟล์ PDF เท่านั้น', 'warn'); return; }
    if (f.size > 15 * 1024 * 1024) { toast('ไฟล์ใหญ่เกิน 15 MB', 'warn'); return; }
    if (!confirm(`แนบเอกสารอนุมัติ "${f.name}" ให้ ${groupLabel(S.group)} Rev.${pad2(W.o.rev)} ?\n\nหลังแนบ จะล็อกทั้งหมด แก้ไขไม่ได้ (ทำได้เฉพาะ + เพิ่ม Rev)`)) return;
    toast('กำลังอัปโหลด PDF…', 'info', 8000);
    try {
      await api.attachDoc(W.o.id, S.month, S.group, W.o.rev, f);
      toast('✅ แนบเอกสารอนุมัติเรียบร้อย — เพิ่ม Rev ได้จากแท็บด้านข้าง', 'ok', 5000);
      await loadMonth(W.o.id);
    } catch (e) { console.error(e); toast('แนบไฟล์ไม่สำเร็จ: ' + errText(e), 'err', 6000); }
  }
  window.fcViewDoc = async function () {
    const W = S.W; if (!W || !W.o.doc_path) return;
    try { window.open(await api.docUrl(W.o.doc_path), '_blank'); }
    catch (error) { toast('เปิดไฟล์ไม่สำเร็จ: ' + error.message, 'err'); }
  };

  window.fcAddRev = async function () {
    const arr = S.orders[S.group] || [], last = arr[arr.length - 1];
    if (!last || last.status !== 'approved') return;
    if (!confirm(`เพิ่ม Rev.${pad2(last.rev + 1)} ของ ${groupLabel(S.group)} เดือน ${thMonth(S.month)} ?\n\nระบบจะคัดลอกข้อมูลจาก Rev.${pad2(last.rev)} มาให้แก้ไขต่อ`)) return;
    try {
      const data = await api.addRev(S.month, S.group);
      toast(`➕ เพิ่ม Rev.${pad2(data.rev)} แล้ว`, 'ok');
      await loadMonth(data.id);
    } catch (e) { toast('เพิ่ม Rev ไม่สำเร็จ: ' + errText(e), 'err', 6000); }
  };

  window.fcCreateOrders = async function () {
    if (!S.month) return toast('กรุณาเลือกเดือนที่จะจัดทำประมาณการ', 'warn');
    if (S.hasOrders) return;
    if (!confirm(`จัดทำประมาณการสั่งซื้อ เดือน ${thMonth(S.month)} ?\n\nระบบจะสร้างตารางเปล่า Rev.00 ให้ทุกกลุ่ม (CA บาง, CA หนา, KA, KI, KK, KW, FSC)`)) return;
    try {
      await api.createOrders(S.month);
      toast('🆕 สร้างตารางประมาณการเรียบร้อย', 'ok');
      await loadMonth();
    } catch (e) { toast('สร้างไม่สำเร็จ: ' + errText(e), 'err', 6000); }
  };

  window.fcPickForecastMonth = function (anchor) {
    openMonthPicker(anchor, { value: S.month, onPick: ym => { if (ym && ym !== S.month) { S.month = ym; S.selId = {}; loadMonth(); } } });
  };
  window.fcSelectGroup = function (g) { S.group = g; S.grams = []; paintHeader(); const o = curOrder(); if (o) openOrder(o); else { S.W = null; renderEmpty(); } };
  window.fcSelectRev = function (id) { S.selId[S.group] = id; const o = curOrder(); paintHeader(); if (o) openOrder(o); };
  // เลือกแกรมที่จะแสดง (ติ๊กได้หลายตัว · ไม่ติ๊กเลย = ทั้งหมด)
  function gramRefresh() {
    const lb = $id('fcGramLabel'); if (lb) lb.textContent = gramLabel();
    document.querySelectorAll('#fcGramList .item').forEach(el => {
      const cb = el.querySelector('input'); cb.checked = S.grams.includes(cb.value); el.classList.toggle('checked', cb.checked);
    });
    renderTables();
  }
  window.fcGramToggle = function (ev) { ev.stopPropagation(); const d = $id('fcGramDrop'); if (d) d.classList.toggle('hidden'); };
  window.fcGramChange = function (cb) {
    const v = cb.value;
    S.grams = cb.checked ? (S.grams.includes(v) ? S.grams : S.grams.concat([v])) : S.grams.filter(x => x !== v);
    gramRefresh();
  };
  window.fcGramAll = function () { S.grams = S.W ? S.W.names.slice() : []; gramRefresh(); };
  window.fcGramClear = function () { S.grams = []; gramRefresh(); };

  // ═════════════ ตั้งค่ารหัสผ่าน (หน้า ตั้งค่า — Admin) ═════════════
  window.initForecastPwSettings = async function () {
    const box = $id('fcPwBody'); if (!box) return;
    box.innerHTML = '<p class="hint">กำลังโหลด…</p>';
    let has;
    try { has = await api.hasPassword(); }
    catch (error) { box.innerHTML = `<div class="msg err">${esc(errText(error))}</div>`; return; }
    box.innerHTML = `<div class="msg ${has ? 'ok' : 'err'}" style="margin-bottom:12px">${has ? '✅ ตั้งรหัสผ่านไว้แล้ว' : '⚠️ ยังไม่ได้ตั้งรหัสผ่าน — จะปลดล็อกแก้ไขประมาณการไม่ได้'}</div>
      <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));max-width:760px">
        ${has ? '<label>รหัสผ่านเดิม <input type="password" id="fcPwOld" autocomplete="new-password"></label>' : ''}
        <label>รหัสผ่านใหม่ (อย่างน้อย 4 ตัว) <input type="password" id="fcPwNew" autocomplete="new-password"></label>
        <label>ยืนยันรหัสผ่านใหม่ <input type="password" id="fcPwNew2" autocomplete="new-password"></label>
      </div>
      <div class="filters" style="margin-top:12px"><button class="primary" onclick="fcSavePassword()">💾 ${has ? 'เปลี่ยน' : 'ตั้ง'}รหัสผ่าน</button></div>
      <div id="fcPwSetMsg"></div>`;
  };
  window.fcSavePassword = async function () {
    const n1 = $id('fcPwNew').value, n2 = $id('fcPwNew2').value, old = $id('fcPwOld')?.value || '';
    const msg = (h, t) => { $id('fcPwSetMsg').innerHTML = `<div class="msg ${t}" style="margin-top:10px">${h}</div>`; };
    if (n1.length < 4) return msg('รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัว', 'err');
    if (n1 !== n2) return msg('รหัสผ่านใหม่ไม่ตรงกัน', 'err');
    try { await api.setPassword(old, n1); }
    catch (error) { return msg(esc(errText(error)), 'err'); }
    toast('✅ บันทึกรหัสผ่านเรียบร้อย', 'ok');
    window.initForecastPwSettings();
  };

  // ═════════════ จุดเข้า (เรียกจาก Tab Router ใน app.js) ═════════════
  window.initForecastTab = async function () {
    if (!S.month) S.month = nextMonthStr();
    try { if (!masterCache || !masterCache.length) await loadMaster(); } catch (e) { console.error(e); }
    bindOnce();
    await loadMonth();
  };
})();
