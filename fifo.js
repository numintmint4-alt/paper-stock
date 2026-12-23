// ════════════════════════════════════════════════════
//  ติดตาม FIFO ม้วนกระดาษ — fifo.js
//  กติกา (เทียบเฉพาะ Gradegram + Size เดียวกัน, ไม่นับ "รอกรอ"):
//   1) ม้วนเต็ม ที่มีม้วนเศษรับเข้า "ทีหลัง"  → ไม่ FIFO
//   2) ม้วนเศษ ที่มีม้วนเศษอื่นรับเข้า "ทีหลัง" แต่มีเมตรน้อยกว่า → ไม่ FIFO
// ════════════════════════════════════════════════════
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let F = { rows: [], cells: {}, grades: [], loaded: false };

  // วันที่รับเข้า → timestamp (รองรับเลข Excel, yyyy-mm-dd, dd/mm/yyyy)
  function parseBuy(v) {
    if (v == null || v === '') return null;
    const t = String(v).trim();
    if (/^\d{4,6}(\.\d+)?$/.test(t)) return Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000;
    let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) { let y = +m[3]; if (y > 2400) y -= 543; return Date.UTC(y, +m[2] - 1, +m[1]); }
    const d = new Date(t); return isNaN(d) ? null : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  }
  const dmyThai = ts => { if (ts == null) return '-'; const d = new Date(ts); return String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + (d.getUTCFullYear() + 543); };
  const isoToThai = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${+p[0] + 543}` : '-'; };

  function analyze(rows) {
    const groups = {};
    rows.forEach(r => {
      if (r.roll_status !== 'full' && r.roll_status !== 'scrap') return; // ไม่นับรอกรอ
      const gk = (r.gradegram || r.grade) + '|' + r.width;
      (groups[gk] = groups[gk] || []).push({
        sn: r.sn, st: r.roll_status, kgs: Number(r.kgs) || 0, meter: Number(r.meter) || 0,
        ts: parseBuy(r.buy_date), dia: Number(r.dimeter) || 0, g: r.gradegram || r.grade, w: r.width
      });
    });
    const cells = {};
    Object.keys(groups).forEach(gk => {
      const list = groups[gk], scraps = list.filter(x => x.st === 'scrap' && x.ts != null);
      const flagged = [];
      list.forEach(x => {
        if (x.ts == null) return;
        let ref = null;
        if (x.st === 'full') {
          scraps.forEach(s => { if (s.ts > x.ts && (!ref || s.ts > ref.ts)) ref = s; });
          if (ref) flagged.push({ ...x, ref, why: `ม้วนเศษ ${ref.sn} รับเข้า ${dmyThai(ref.ts)} ถูกใช้ก่อน` });
        } else {
          scraps.forEach(s => { if (s.ts > x.ts && s.meter < x.meter && (!ref || s.ts > ref.ts)) ref = s; });
          if (ref) flagged.push({ ...x, ref, why: `ม้วนเศษ ${ref.sn} รับเข้าทีหลัง (${dmyThai(ref.ts)}) เหลือ ${ref.meter.toFixed(0)} ม. < ${x.meter.toFixed(0)} ม.` });
        }
      });
      if (flagged.length) {
        flagged.sort((a, b) => a.ts - b.ts);
        const [g, w] = gk.split('|');
        cells[gk] = { g, w: Number(w), flagged, all: list };
      }
    });
    return cells;
  }

  const lvl = n => n >= 3 ? 3 : n;

  function render() {
    const body = $('fifoBody'); if (!body) return;
    const gsel = $('fifoGrade') ? $('fifoGrade').value : '';
    const cells = {}; Object.keys(F.cells).forEach(k => { if (!gsel || F.cells[k].g === gsel) cells[k] = F.cells[k]; });
    const keys = Object.keys(cells);
    if (!keys.length) {
      body.innerHTML = `<div class="fifo-ok"><b>✅ ไม่พบม้วนที่ไม่ FIFO</b><br><span>ณ วันที่ ${isoToThai($('fifoDate').value)} ทุกม้วนเต็มและม้วนเศษถูกใช้ตามลำดับการรับเข้า</span></div>`;
      return;
    }
    const grades = [...new Set(keys.map(k => cells[k].g))].sort();
    const sizes = [...new Set(keys.map(k => cells[k].w))].sort((a, b) => a - b);
    const rt = {}, ct = {}; let all = 0, nFull = 0, nScrap = 0;
    keys.forEach(k => { const c = cells[k], n = c.flagged.length; rt[c.g] = (rt[c.g] || 0) + n; ct[c.w] = (ct[c.w] || 0) + n; all += n; c.flagged.forEach(f => f.st === 'full' ? nFull++ : nScrap++); });
    let h = '<div class="fifo-leg"><b>ความหมายสี</b> ตัวเลขในช่อง = จำนวนม้วนที่ไม่ FIFO ของเกรด/ขนาดนั้น · <span class="fifo f1">1</span> ม้วน (น้ำเงิน) · <span class="fifo f2">2</span> ม้วน (เหลือง) · <span class="fifo f3">3</span> ม้วนขึ้นไป (แดง) · คลิกที่ช่องเพื่อดูเลขม้วน</div>';
    h += '<div class="report-wrap"><table class="report-table"><thead><tr><th class="grade-col">Gradegrams</th>' + sizes.map(s => `<th>${s}</th>`).join('') + '<th class="total-col">Total</th></tr></thead><tbody>';
    grades.forEach(g => {
      h += `<tr><td class="grade-col">${esc(g)}</td>`;
      sizes.forEach(s => {
        const c = cells[g + '|' + s];
        h += c ? `<td class="clickable" data-tip="Gradegrams ${esc(g)} · Size ${s}" onclick="openFifoDetail('${esc(g)}', ${s})"><span class="fifo f${lvl(c.flagged.length)}">${c.flagged.length}</span></td>` : '<td class="empty">-</td>';
      });
      h += `<td class="total-col">${rt[g]}</td></tr>`;
    });
    h += '<tr class="total-row"><td class="grade-col">Total</td>' + sizes.map(s => `<td>${ct[s] || ''}</td>`).join('') + `<td class="total-col">${all}</td></tr></tbody></table></div>`;
    h += `<div class="report-foot"><b>📊 สรุป:</b> ม้วนที่ไม่ FIFO <b>${all}</b> ม้วน (ม้วนเต็ม <b>${nFull}</b> · ม้วนเศษ <b>${nScrap}</b>) · <span class="fifo f1">1 ม้วน</span> <span class="fifo f2">2 ม้วน</span> <span class="fifo f3">3 ม้วนขึ้นไป</span><br><span style="font-size:11px;color:#94a3b8">คลิก Cell เพื่อดู SN · วันที่: ${isoToThai($('fifoDate').value)} · ไม่นับม้วนรอกรอ</span></div>`;
    body.innerHTML = h;
  }

  async function load() {
    const date = typeof getISODateFromInput === 'function' ? getISODateFromInput('fifoDate') : ($('fifoDate') || {}).value;
    const body = $('fifoBody'); if (!body) return;
    if (!date) { body.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:30px">กรุณาเลือกวันที่ Stock</p>'; return; }
    body.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:30px">กำลังโหลด...</p>';
    try {
      if (window.ensureFreshSession) await window.ensureFreshSession();
      const rows = await fetchAllRows(() => supabase.from('stock_balance').select('*').eq('stock_date', date).in('roll_status', ['full', 'scrap']));
      if (!rows.length) { body.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:30px">ไม่มีข้อมูล Stock ของวันที่เลือก</p>'; return; }
      F.rows = rows; F.cells = analyze(rows);
      const gs = [...new Set(Object.values(F.cells).map(c => c.g))].sort();
      const sel = $('fifoGrade');
      if (sel) { const cur = sel.value; sel.innerHTML = '<option value="">ทั้งหมด</option>' + gs.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join(''); sel.value = gs.includes(cur) ? cur : ''; sel.dispatchEvent(new Event('fifo-refresh')); }
      const tt = $('fifoReportTitle'); if (tt) tt.innerHTML = `ติดตาม FIFO ม้วนกระดาษ<br>ประจำวันที่ ${isoToThai(date)}`;
      render();
    } catch (e) {
      console.error('fifo load', e);
      body.innerHTML = `<div class="msg err">เกิดข้อผิดพลาด: ${esc(e.message || e)}</div>`;
    }
  }

  window.openFifoDetail = function (g, w) {
    const c = F.cells[g + '|' + w]; if (!c) return;
    $('fifoDetailTitle').innerHTML = `${esc(g)} · Size ${w} <span class="stock-detail-sub">(วันที่ ${isoToThai($('fifoDate').value)})</span>`;
    const refs = []; const seen = new Set(c.flagged.map(f => f.sn));
    c.flagged.forEach(f => { if (f.ref && !seen.has(f.ref.sn)) { seen.add(f.ref.sn); refs.push(f.ref); } });
    const stTxt = st => st === 'full' ? '<span class="st st-f"><i></i>เต็ม</span>' : '<span class="st st-s"><i></i>เศษ</span>';
    const nf = c.flagged.filter(f => f.st === 'full').length, ns = c.flagged.length - nf;
    let h = `<div class="pop-chips"><span class="pc">ต้องนำออกมาใช้ ${c.flagged.length} ม้วน</span><span class="pc pc-f">เต็ม ${nf}</span><span class="pc pc-s">เศษ ${ns}</span></div>`;
    h += '<div class="pop-scroll"><table class="data-table pop-table"><thead><tr><th>#</th><th>SN</th><th>สถานะ</th><th>Kgs</th><th>Meter</th><th>วันที่รับเข้า</th><th>เหตุผล</th></tr></thead><tbody>';
    c.flagged.forEach((f, i) => { h += `<tr class="fifo-bad"><td>${i + 1}</td><td><b>${esc(f.sn)}</b></td><td>${stTxt(f.st)}</td><td>${f.kgs.toFixed(2)}</td><td>${f.meter.toFixed(0)}</td><td>${dmyThai(f.ts)}</td><td>⚠ ${esc(f.why)}</td></tr>`; });
    refs.forEach(r => { h += `<tr class="fifo-ref"><td>อ้างอิง</td><td><b>${esc(r.sn)}</b></td><td>${stTxt(r.st)}</td><td>${r.kgs.toFixed(2)}</td><td>${r.meter.toFixed(0)}</td><td>${dmyThai(r.ts)}</td><td>ม้วนเศษที่รับเข้าทีหลัง (ถูกใช้ก่อน)</td></tr>`; });
    h += '</tbody></table></div>';
    $('fifoDetailBody').innerHTML = h;
    openModal('modalFifoDetail');
  };

  window.renderFifo = render;
  window.loadFifo = load;
  window.initFifoTab = function () {
    if (!$('tab-fifo')) return;
    if (!$('fifoDate').value) {
      const sd = $('stockDate') && $('stockDate').value; // ใช้วันที่เดียวกับหน้า Stock (เมื่อวาน)
      let d = sd;
      if (!d) { const t = new Date(typeof getTodayISO === 'function' ? getTodayISO() : Date.now()); t.setDate(t.getDate() - 1); if (t.getDay() === 0) t.setDate(t.getDate() - 1); d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; }
      if (window.flatpickrInstances && window.flatpickrInstances['fifoDate']) window.flatpickrInstances['fifoDate'].setDate(d, true); else $('fifoDate').value = d;
    }
    load();
  };
  document.addEventListener('change', e => { if (e.target && e.target.id === 'fifoGrade') render(); });
})();
