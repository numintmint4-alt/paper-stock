/* =====================================================================
   dashboard.js — หน้า "Dashboard : Paper Roll Purchasing"
   ข้อมูล: ปริมาณสั่งซื้อ/รับเข้า = รายงานรับม้วนกระดาษเข้าคลัง (ตาราง receive_rolls) · ราคาเปรียบเทียบ = PO จาก get_dashboard_po_items · การผลิต/ลูกค้า จาก get_dashboard_usage
   (ทั้งสองฟังก์ชันอยู่ในไฟล์ dashboard.sql) · ถ้ายังไม่ได้รัน SQL จะใช้วิธีสำรองเท่าที่ทำได้
   ===================================================================== */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const SUP_COLOR = { MKP: 'var(--db-mk)', EKP: 'var(--db-ek)', SCK: 'var(--db-sc)', SCGP: 'var(--db-sc)' };
  const SUP_ORDER = ['MKP', 'EKP', 'SCK', 'SCGP'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
  const fmt = (v, d = 1) => num(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const supN = s => String(s || '').replace(/^V1/i, '').trim() || '-';
  const isFSC = g => { const m = String(g || '').match(/^([A-Za-z]+)/); return !!(m && m[1].toUpperCase().includes('F')); };

  const S = {
    year: new Date().getFullYear(), months: new Set(), sup: 'ALL', gtab: 'ALL', C: null,
    data: null, loadedYear: null, loading: false, notice: [], updated: null,
    dr: null   // แผงรายละเอียด { kind:'G'|'S'|'C', key:null|ชื่อ, n:10, from:'list'|'card' }
  };

  // ---------- โหลดข้อมูล ----------
  async function fetchAll(year) {
    const from = year + '-01-01', to = year + '-12-31';
    const notice = [];
    let pos = null, usage = null;

    // สั่งซื้อ
    try {
      const { data, error } = await supabase.rpc('get_dashboard_po_items', { p_from: from, p_to: to });
      if (error) throw error;
      pos = Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn('[dashboard] get_dashboard_po_items:', e);
      notice.push('ยังไม่ได้รันไฟล์ dashboard.sql — จึงแสดงได้เฉพาะยอดสั่งซื้อรวมของแต่ละผู้ขาย ส่วน Top 5 เกรด/Size และตารางราคายังไม่มีข้อมูล');
      pos = [];
      const all = await Promise.all(Array.from({ length: 12 }, (_, i) => {
        const m = year + '-' + String(i + 1).padStart(2, '0');
        return supabase.rpc('get_purchase_orders', { p_month: m, p_sup: null, p_status: null }).then(r => r.data || []).catch(() => []);
      }));
      all.forEach(list => list.forEach(h => pos.push({
        po: h.po_no, sup: h.sup_code, d: String(h.ref_receive || h.po_date || '').slice(0, 10), st: h.status,
        items: [], hdr_kg: num(h.total_kg)
      })));
      pos._headerOnly = true;
    }

    // ปริมาณรับเข้า: รายงานรับม้วนกระดาษเข้าคลัง
    let rcv = null;
    try {
      rcv = await fetchAllRows(() => supabase.from('receive_rolls').select('rec_date,rec_no,supplier,grade,width,kgs')
        .gte('rec_date', from).lte('rec_date', to).order('rec_date'));
      if (!rcv.length) notice.push('ปี ' + (year + 543) + ' ยังไม่มีข้อมูลรับเข้าคลัง (Import ไฟล์ที่หน้า รับม้วนกระดาษเข้าคลัง) — ยอดสั่งซื้อจึงเป็น 0');
    } catch (e) {
      console.warn('[dashboard] receive_rolls:', e); rcv = null;
      notice.push('ยังไม่ได้รันไฟล์ receive_rolls.sql — Dashboard จึงใช้ข้อมูลจาก PO แทนข้อมูลรับเข้าคลัง');
    }

    // ผลิต / ลูกค้า
    try {
      const { data, error } = await supabase.rpc('get_dashboard_usage', { p_from: from, p_to: to });
      if (error) throw error;
      usage = data || { monthly: [], cust: [] };
    } catch (e) {
      console.warn('[dashboard] get_dashboard_usage → ใช้วิธีสำรอง', e);
      const rows = await fetchAllRows(() => supabase.from('usage_records_raw')
        .select('usage_date, used_kgs, grade, customer_name, customer_code').eq('is_valid', true).not('sbjob_no', 'is', null).neq('sbjob_no', '')
        .gte('usage_date', from).lte('usage_date', to));
      const mon = {}, cu = {};
      rows.forEach(r => {
        const m = String(r.usage_date || '').slice(0, 7); if (!m) return;
        const kg = num(r.used_kgs);
        (mon[m] = mon[m] || { m, kg: 0, fsc: 0 }); mon[m].kg += kg; if (isFSC(r.grade)) mon[m].fsc += kg;
        const n = (r.customer_name || '').trim() || (r.customer_code || '').trim() || 'ไม่ระบุ';
        const k = m + '|' + n; (cu[k] = cu[k] || { m, n, kg: 0 }); cu[k].kg += kg;
      });
      usage = { monthly: Object.values(mon), cust: Object.values(cu) };
    }
    // รายละเอียดการใช้ม้วน แยกลูกค้า × เกรด × Size (สำหรับแผงรายละเอียดของ Top)
    let det = [];
    try {
      const { data, error } = await supabase.rpc('get_dashboard_usage_detail', { p_from: from, p_to: to });
      if (error) throw error;
      det = Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn('[dashboard] get_dashboard_usage_detail → ใช้วิธีสำรอง (ช้ากว่า — แนะนำรัน dashboard2.sql)', e);
      try {
        const rows = await fetchAllRows(() => supabase.from('usage_records_raw')
          .select('usage_date, used_kgs, grade, width, customer_name, customer_code').eq('is_valid', true).not('sbjob_no', 'is', null).neq('sbjob_no', '')
          .gte('usage_date', from).lte('usage_date', to));
        const mp = {};
        rows.forEach(r => {
          const m = String(r.usage_date || '').slice(0, 7); if (!m) return;
          const n = (r.customer_name || '').trim() || (r.customer_code || '').trim() || 'ไม่ระบุ';
          const g = String(r.grade || '').trim(), w = String(r.width == null ? '' : r.width).trim();
          const k = m + '|' + n + '|' + g + '|' + w; (mp[k] = mp[k] || { m, n, g, w, kg: 0 }); mp[k].kg += num(r.used_kgs);
        });
        det = Object.values(mp);
      } catch (e2) { console.warn('[dashboard] usage detail', e2); det = []; notice.push('ดึงรายละเอียดลูกค้าตามเกรด/Size ไม่สำเร็จ — ปุ่มรายละเอียดจะไม่มีข้อมูลฝั่งการใช้ม้วน'); }
    }
    return { pos, usage, rcv, notice, det };
  }

  // ---------- คำนวณตามตัวกรอง ----------
  function compute() {
    const { pos, usage, rcv } = S.data;
    const useR = Array.isArray(rcv);
    const yr = S.year;
    // เดือนที่แสดง
    let hasData = new Array(12).fill(false);
    if (useR) rcv.forEach(r => { const m = parseInt(String(r.rec_date).slice(5, 7), 10); if (m >= 1 && m <= 12 && String(r.rec_date).slice(0, 4) == yr) hasData[m - 1] = true; });
    else pos.forEach(p => { const m = parseInt(String(p.d).slice(5, 7), 10); if (m >= 1 && m <= 12 && String(p.d).slice(0, 4) == yr) hasData[m - 1] = true; });
    (usage.monthly || []).forEach(u => { const m = parseInt(String(u.m).slice(5, 7), 10); if (m >= 1 && m <= 12) hasData[m - 1] = true; });
    // เดือนที่มี PO (Saved/Sent) แล้ว ให้นับเป็นเดือนที่มีข้อมูลด้วย (เดือนปัจจุบันที่สั่งซื้อแล้วแต่ยังไม่มีรับเข้า/ใช้ ก็ต้องเห็นราคา)
    pos.forEach(p => { const st = String(p.st || '').toLowerCase(); if (st !== 'saved' && st !== 'sent') return; const m = parseInt(String(p.d).slice(5, 7), 10); if (m >= 1 && m <= 12 && String(p.d).slice(0, 4) == yr) hasData[m - 1] = true; });
    let last = hasData.lastIndexOf(true); if (last < 0) last = 0;
    const months = S.months.size ? [...S.months].sort((a, b) => a - b) : Array.from({ length: last + 1 }, (_, i) => i + 1);
    const idx = {}; months.forEach((m, i) => idx[m] = i);
    const n = months.length;

    const supSet = new Set(); if (useR) rcv.forEach(r => { if (r.supplier) supSet.add(supN(r.supplier)); }); else pos.forEach(p => { if (p.sup) supSet.add(p.sup); });
    const sups = [...supSet].sort((a, b) => { const ia = SUP_ORDER.indexOf(a), ib = SUP_ORDER.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b); });

    const buy = {}; sups.forEach(s => buy[s] = new Array(n).fill(0));
    const buyTot = new Array(n).fill(0), buyFsc = new Array(n).fill(0);
    const grades = {}, sizes = {}, priceG = {};
    let poCount = 0, headerOnly = !useR && !!pos._headerOnly;
    const rcvDocs = new Set(); let rcvRolls = 0, fscRolls = 0; const sg = {}, supTot = {}, supFscT = {};

    pos.forEach(p => {
      const st = String(p.st || '').toLowerCase(); if (st !== 'saved' && st !== 'sent') return;   // นับเฉพาะ PO ที่ Saved แล้ว (Sent = ส่งต่อจาก Saved)
      const m = parseInt(String(p.d).slice(5, 7), 10); if (!(m in idx) || String(p.d).slice(0, 4) != yr) return;
      if (S.sup !== 'ALL' && p.sup !== S.sup) return;
      const i = idx[m]; if (!useR) poCount++;
      if (headerOnly) { const t = num(p.hdr_kg) / 1000; buy[p.sup] && (buy[p.sup][i] += t); buyTot[i] += t; return; }
      (p.items || []).forEach(it => {
        if (String(it.st || '').toLowerCase() === 'cancelled') return;
        const kg = num(it.kg); if (kg <= 0) return;
        const t = kg / 1000;
        const g = String(it.g || '-');
        if (!useR) {   // ปริมาณมาจาก PO เฉพาะกรณีไม่มีข้อมูลรับเข้าคลัง (ไม่ได้รัน receive_rolls.sql)
          if (buy[p.sup]) buy[p.sup][i] += t;
          buyTot[i] += t; if (isFSC(it.g)) buyFsc[i] += t;
          grades[g] = (grades[g] || 0) + t;
          const sz = (it.s != null && it.s !== '' && isFinite(Number(it.s))) ? String(Number(it.s)) : String(it.s || '-'); sizes[sz] = (sizes[sz] || 0) + t;
        }
        const pr = num(it.pr), qb = String(it.qb == null ? 'normal' : it.qb).toLowerCase();
        if (pr > 0 && qb === 'normal') { const o = (priceG[g] = priceG[g] || { tot: 0, byM: {} }); o.tot += kg; const c = (o.byM[i] = o.byM[i] || { a: 0, kg: 0 }); c.a += pr * kg; c.kg += kg; }
      });
    });

    if (useR) rcv.forEach(r => {   // ปริมาณรับเข้าจริงจากรายงานรับม้วนกระดาษเข้าคลัง (1 แถว = 1 ม้วน)
      const m = parseInt(String(r.rec_date).slice(5, 7), 10); if (!(m in idx) || String(r.rec_date).slice(0, 4) != yr) return;
      const sp = supN(r.supplier); if (S.sup !== 'ALL' && sp !== S.sup) return;
      const kg = num(r.kgs), t = kg / 1000, i = idx[m], g = String(r.grade || '-').trim() || '-', f = isFSC(g);
      if (buy[sp]) buy[sp][i] += t; buyTot[i] += t; rcvRolls++; rcvDocs.add(r.rec_no);
      if (f) { buyFsc[i] += t; fscRolls++; }
      grades[g] = (grades[g] || 0) + t;
      const sz = (r.width != null && r.width !== '' && isFinite(Number(r.width))) ? String(Number(r.width)) : String(r.width || '-'); sizes[sz] = (sizes[sz] || 0) + t;
      const o = ((sg[g] = sg[g] || {})[sp] = sg[g][sp] || { n: 0, kg: 0 }); o.n++; o.kg += kg;
      const st = (supTot[sp] = supTot[sp] || { n: 0, kg: 0 }); st.n++; st.kg += kg;
      if (f) { const sf = (supFscT[sp] = supFscT[sp] || { n: 0, kg: 0 }); sf.n++; sf.kg += kg; }
    });

    const prod = new Array(n).fill(0), prodFsc = new Array(n).fill(0);
    (usage.monthly || []).forEach(u => { const m = parseInt(String(u.m).slice(5, 7), 10); if (m in idx) { prod[idx[m]] += num(u.kg) / 1000; prodFsc[idx[m]] += num(u.fsc) / 1000; } });
    const cust = {};
    (usage.cust || []).forEach(u => { const m = parseInt(String(u.m).slice(5, 7), 10); if (m in idx) cust[u.n] = (cust[u.n] || 0) + num(u.kg) / 1000; });

    const top = (o, k = 5) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k);
    // รายละเอียดการใช้ม้วน (ตามเดือนที่เลือก): ลูกค้า × เกรด × Size  (หน่วยตัน)
    const nsz = v => (v != null && v !== '' && isFinite(Number(v))) ? String(Number(v)) : String(v || '-');
    const gOf = v => String(v || '-').trim().toUpperCase() || '-';
    const gc = {}, sc = {}, cg = {}, cs = {};
    const add = (o, a, b, t) => { const x = (o[a] = o[a] || {}); x[b] = (x[b] || 0) + t; };
    (S.data.det || []).forEach(u => {
      const m = parseInt(String(u.m).slice(5, 7), 10); if (!(m in idx)) return;
      const t = num(u.kg) / 1000; if (t <= 0) return;
      const g = gOf(u.g), z = nsz(u.w), n = u.n || 'ไม่ระบุ';
      add(gc, g, n, t); add(sc, z, n, t); add(cg, n, g, t); add(cs, n, z, t);
    });
    return { months, n, sups, buy, buyTot, buyFsc, prod, prodFsc, poCount, headerOnly, hasData, useR, rcvRolls, rcvDocs: rcvDocs.size, fscRolls, sg, supTot, supFscT,
      topGrade: top(grades), topSize: top(sizes), topCust: top(cust),
      allGrade: top(grades, 1e9), allSize: top(sizes, 1e9), allCust: top(cust, 1e9), gc, sc, cg, cs, gOf, priceG };
  }

  // ---------- SVG helpers ----------
  const smooth = (pts, mv = true) => {
    if (!pts.length) return '';
    let d = (mv ? 'M' : 'L') + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
      d += 'C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ' ' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + ',' +
        (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ' ' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + ',' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
    }
    return d;
  };
  // เส้นโค้งแบบ monotone: เรียบแต่ไม่พุ่งเกิน/ต่ำกว่าข้อมูลจริง
  const mono = (pts) => {
    const n = pts.length; if (n < 2) return pts.length ? 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1) : '';
    const dx = [], sl = [], m = [];
    for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; sl[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1); }
    m[0] = sl[0]; m[n - 1] = sl[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (sl[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / sl[i], b = m[i + 1] / sl[i], h = Math.hypot(a, b);
      if (h > 3) { const t = 3 / h; m[i] = t * a * sl[i]; m[i + 1] = t * b * sl[i]; }
    }
    let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (let i = 0; i < n - 1; i++) d += 'C' + (pts[i][0] + dx[i] / 3).toFixed(1) + ' ' + (pts[i][1] + m[i] * dx[i] / 3).toFixed(1) + ',' + (pts[i + 1][0] - dx[i] / 3).toFixed(1) + ' ' + (pts[i + 1][1] - m[i + 1] * dx[i] / 3).toFixed(1) + ',' + pts[i + 1][0].toFixed(1) + ' ' + pts[i + 1][1].toFixed(1);
    return d;
  };
  const niceScale = (mx) => {
    if (!(mx > 0)) return { max: 1, step: .25 };
    const raw = mx * 1.12 / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    return { max: step * 4, step };
  };
  const supCol = s => SUP_COLOR[s] || 'var(--db-ot)';
  const SUP_BG = { MKP: 'rgba(31,209,143,.18)', EKP: 'rgba(255,147,49,.18)', SCK: 'rgba(52,164,255,.18)', SCGP: 'rgba(52,164,255,.18)' };
  const supBg = s => SUP_BG[s] || 'rgba(154,167,196,.2)';
  const W = 1090, L = 56, R = 18, TP = 22, BT = 32; let H = 250;

  function axisSvg(mn, mx, step, f) {
    let g = '';
    for (let v = mn; v <= mx + step / 1000; v += step) {
      const y = TP + (1 - (v - mn) / (mx - mn)) * (H - TP - BT);
      g += `<line class="db-gl" x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/><text class="db-ax" x="${L - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end">${f(v)}</text>`;
    }
    return g;
  }
  const monthLabels = (C, xs) => C.months.map((m, i) => `<text class="db-ml" x="${xs(i).toFixed(1)}" y="${H - 10}" text-anchor="middle">${TH_M[m - 1]}</text>`).join('');

  function lineChart(C) {
    H = 250;
    const n = C.n, all = C.buyTot.concat(C.prod), hi = Math.max(...all, 0), lo = Math.min(...all.filter(v => v > 0), hi);
    let mn = 0, mx, step;
    if (hi > 0 && lo / hi > .55) { // ข้อมูลใกล้กัน → ไม่เริ่มจาก 0 เพื่อให้เห็นความต่าง
      const s = niceScale(hi - lo * .8); step = s.step; mn = Math.floor(lo * .9 / step) * step; mx = mn + step * Math.ceil((hi * 1.05 - mn) / step);
    } else { const s = niceScale(hi); mx = s.max; step = s.step; }
    if (mx <= mn) mx = mn + 1;
    const xs = i => L + (i + .5) * (W - L - R) / n;
    const Y = v => TP + (1 - (v - mn) / (mx - mn)) * (H - TP - BT);
    let lastB = -1, lastQ = -1; C.buyTot.forEach((v, i) => { if (v > 0) lastB = i; }); C.prod.forEach((v, i) => { if (v > 0) lastQ = i; });
    const pp = C.buyTot.slice(0, lastB + 1).map((v, i) => [xs(i), Y(v)]), qq = C.prod.slice(0, lastQ + 1).map((v, i) => [xs(i), Y(v)]);
    const pth = a => a.length > 1 ? mono(a) : '';
    const dots = (a, cls) => a.map(p => `<circle class="db-dot ${cls}" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3"/>`).join('');
    const gw = (W - L - R) / n;
    const pill = (x, y, v, cls) => { const t = fmt(v, 3), w = t.length * 7.4 + 16; return `<g class="db-pl ${cls}"><rect x="${(x - w / 2).toFixed(1)}" y="${(y - 11).toFixed(1)}" width="${w.toFixed(1)}" height="22" rx="11"/><text x="${x.toFixed(1)}" y="${(y + 4.5).toFixed(1)}" text-anchor="middle">${t}</text></g>`; };
    const vals = C.months.map((m, i) => {
      const b = C.buyTot[i], q = C.prod[i], hasB = i <= lastB && b > 0, hasQ = i <= lastQ;
      if (!hasB && !hasQ) return '';
      const yb = Y(b), yq = Y(q), bHigh = b >= q, lim = H - BT - 12;
      let out = '';
      if (hasB && hasQ) {
        let y1 = bHigh ? yb - 20 : yb + 20, y2 = bHigh ? yq + 20 : yq - 20;
        if (y1 > lim) y1 = yb - 20; if (y2 > lim) y2 = yq - 20;
        out += pill(xs(i), y1, b, 'a') + pill(xs(i), y2, q, 'b');
      } else {
        if (hasB) out += pill(xs(i), Math.max(yb - 20, TP + 6), b, 'a');
        if (hasQ && q > 0) out += pill(xs(i), Math.max(yq - 20, TP + 6), q, 'b');
      }
      return out;
    }).join('');
    const hits = C.months.map((m, i) => {
      const tip = `<b>${TH_M[m - 1]} ${S.year + 543}</b><span><i style="background:var(--db-a)"></i>สั่งซื้อ <em>${fmt(C.buyTot[i], 3)}</em> ตัน</span><span><i style="background:var(--db-b)"></i>ใช้ม้วน <em>${fmt(C.prod[i], 3)}</em> ตัน</span><span>ผลต่าง <em>${fmt(C.buyTot[i] - C.prod[i], 3)}</em> ตัน</span>`;
      return `<rect class="db-hit" data-tip="${esc(tip)}" x="${(xs(i) - gw / 2).toFixed(1)}" y="${TP}" width="${gw.toFixed(1)}" height="${H - TP - BT}"/>`;
    }).join('');
    const svg = `<svg width="100%" viewBox="0 0 ${W} ${H}" class="db-svg"><defs><linearGradient id="dbGa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="db-sa"/><stop offset="1" class="db-sa0"/></linearGradient></defs>
      ${axisSvg(mn, mx, step, v => fmt(v, 0))}${monthLabels(C, xs)}
      ${pp.length > 1 ? `<path d="${pth(pp)} L${xs(lastB).toFixed(1)} ${H - BT} L${xs(0).toFixed(1)} ${H - BT} Z" fill="url(#dbGa)"/>` : ''}
      <path class="db-ln db-lnA" d="${pth(pp)}"/><path class="db-ln db-lnB" d="${pth(qq)}"/>${dots(pp, 'a')}${dots(qq, 'b')}${vals}${hits}</svg>`;
    const diff = C.months.map((m, i) => { if (i > lastB && i > lastQ) return '<span class="nd">–</span>'; const d = C.buyTot[i] - C.prod[i]; return `<span class="${d >= 0 ? 'up' : 'dn'}">${d >= 0 ? '+' : ''}${fmt(d, 3)}</span>`; }).join('');
    return svg + `<div class="db-df" style="grid-template-columns:${L - 6}px repeat(${n},1fr) 12px"><em>ผลต่าง</em>${diff}<i></i></div>`;
  }

  function barChart(C) {
    H = 200;
    const n = C.n, sups = C.sups;
    const hi = Math.max(0, ...sups.map(s => Math.max(0, ...C.buy[s]))), sc = niceScale(hi * 1.45);
    const xs = i => L + (i + .5) * (W - L - R) / n, GW = (W - L - R) / n;
    const k = Math.max(sups.length, 1), bw = Math.min(30, GW / (k + 1.1)), gap = 4;
    const Y = v => TP + (1 - v / sc.max) * (H - TP - BT);
    let bars = '';
    for (let i = 0; i < n; i++) {
      let tip = `<b>${TH_M[C.months[i] - 1]} ${S.year + 543}</b>`;
      sups.forEach((s, j) => {
        const v = C.buy[s][i], cx = xs(i) + (j - (k - 1) / 2) * (bw + gap), y = Y(v), h = Math.max(H - BT - y, 0);
        bars += `<rect class="db-bar" style="fill:url(#dbG_${s})" x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="5"/>`;
        if (v > 0) bars += `<text class="db-bl" style="fill:${supCol(s)}" transform="translate(${(cx + 4).toFixed(1)},${(y - 7).toFixed(1)}) rotate(-90)">${fmt(v, 3)}</text>`;
        tip += `<span><i style="background:${supCol(s)}"></i>${esc(s)} <em>${fmt(v, 3)}</em> ตัน (${C.buyTot[i] > 0 ? fmt(v / C.buyTot[i] * 100, 1) : '0.0'}%)</span>`;
      });
      bars += `<rect class="db-hit" data-tip="${esc(tip)}" x="${(xs(i) - GW / 2).toFixed(1)}" y="${TP}" width="${GW.toFixed(1)}" height="${H - TP - BT}"/>`;
    }
    const defs = sups.map(s => `<linearGradient id="dbG_${s}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${supCol(s)}"/><stop offset="1" style="stop-color:${supCol(s)};stop-opacity:.45"/></linearGradient>`).join('');
    const svg = `<svg width="100%" viewBox="0 0 ${W} ${H}" class="db-svg"><defs>${defs}</defs>${axisSvg(0, sc.max, sc.step, v => fmt(v, 0))}${monthLabels(C, xs)}${bars}</svg>`;
    const rows = sups.map(s => `<div class="db-df db-sh" style="grid-template-columns:${L - 6}px repeat(${n},1fr) 12px"><em style="color:${supCol(s)}">${esc(s)} %</em>${C.buy[s].map((v, i) => `<span style="--c:${supCol(s)};--cb:${supBg(s)}">${C.buyTot[i] > 0 ? fmt(v / C.buyTot[i] * 100, 1) + '%' : '–'}</span>`).join('')}<i></i></div>`).join('');
    return svg + rows;
  }

  // สัดส่วน FSC แบบครึ่งวง (หน้าตาเดียวกับ "สัดส่วนผู้ขาย")
  function fscGauge(pct) {
    const cx = 130, cy = 128, r = 98, START = -176, SWEEP = 172, GAP = 3;
    const pt = t => [cx + r * Math.cos(t * Math.PI / 180), cy + r * Math.sin(t * Math.PI / 180)];
    const arc = (s0, e0) => { const [x1, y1] = pt(s0), [x2, y2] = pt(e0); return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${(e0 - s0) > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`; };
    const p = Math.max(0, Math.min(100, pct)), sw = SWEEP * p / 100;
    let segs = '';
    if (p <= 0) segs = `<path class="db-gseg" d="${arc(START, START + SWEEP)}" style="stroke:var(--db-nf)"/>`;
    else if (p >= 100) segs = `<path class="db-gseg" d="${arc(START, START + SWEEP)}" stroke="url(#dbfsc1)"/>`;
    else segs = `<path class="db-gseg" d="${arc(START, START + Math.max(sw - GAP / 2, 0.8))}" stroke="url(#dbfsc1)"/><path class="db-gseg" d="${arc(START + sw + GAP / 2, START + SWEEP)}" style="stroke:var(--db-nf)"/>`;
    return `<svg class="db-gsvg" viewBox="0 0 260 150"><defs><linearGradient id="dbfsc1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:#13c58e"/><stop offset="1" style="stop-color:#13c58e;stop-opacity:.72"/></linearGradient></defs>${segs}<text class="db-dt1" x="130" y="94" text-anchor="middle">เป็น FSC</text><text class="db-dt2" x="130" y="122" text-anchor="middle">${fmt(p, 2)}%</text></svg>`;
  }

  function donut(C) {
    const tot = C.sups.map(s => C.buy[s].reduce((a, b) => a + b, 0)), T0 = tot.reduce((a, b) => a + b, 0);
    const cx = 130, cy = 128, r = 98, START = -176, SWEEP = 172, GAP = 3;
    const pt = t => [cx + r * Math.cos(t * Math.PI / 180), cy + r * Math.sin(t * Math.PI / 180)];
    const arc = (s0, e0) => { const [x1, y1] = pt(s0), [x2, y2] = pt(e0); return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${(e0 - s0) > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`; };
    let a = START, defs = '', segs = '';
    if (T0 > 0) C.sups.forEach((s, i) => {
      const sw = SWEEP * tot[i] / T0; if (sw <= 0) return;
      const st = a + (i ? GAP / 2 : 0), en = Math.max(a + sw - (i < C.sups.length - 1 ? GAP / 2 : 0), st + 0.8); a += sw;
      defs += `<linearGradient id="dbgg${i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:${supCol(s)}"/><stop offset="1" style="stop-color:${supCol(s)};stop-opacity:.72"/></linearGradient>`;
      segs += `<path class="db-gseg" d="${arc(st, en)}" stroke="url(#dbgg${i})"/>`;
    });
    const svg = `<svg class="db-gsvg" viewBox="0 0 260 150"><defs>${defs}</defs><path class="db-gtrack" d="${arc(START, START + SWEEP)}"/>${segs}<text class="db-dt1" x="130" y="94" text-anchor="middle">${S.months.size ? 'รวม' : 'รวมทั้งปี'}</text><text class="db-dt2" x="130" y="122" text-anchor="middle">${fmt(T0, 3)}</text><text class="db-dt1" x="130" y="142" text-anchor="middle">ตัน</text></svg>`;
    const stack = `<div class="db-stack">${C.sups.map((s, i) => tot[i] > 0 ? `<span style="width:${(tot[i] / T0 * 100).toFixed(2)}%;background:${supCol(s)}"></span>` : '').join('')}</div>`;
    const tiles = C.sups.map((s, i) => `<div class="db-tile" style="--c:${supCol(s)}"><div class="tn">${esc(s)}</div><div class="pcv">${T0 > 0 ? fmt(tot[i] / T0 * 100, 2) : '0.00'}%</div><div class="tt">${fmt(tot[i], 3)}</div></div>`).join('');
    return `${svg}${T0 > 0 ? stack : ''}<div class="db-tiles">${tiles}</div>`;
  }

  function ring(p, cls, label) {
    const r = 40, Cc = 2 * Math.PI * r;
    return `<div><svg width="104" height="104" viewBox="0 0 104 104"><circle class="db-dtrack" cx="52" cy="52" r="${r}" fill="none" stroke-width="12"/><circle class="${cls}" cx="52" cy="52" r="${r}" fill="none" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(Cc * p / 100).toFixed(1)} ${Cc.toFixed(1)}" transform="rotate(-90 52 52)"/><text class="db-dt3" x="52" y="58" text-anchor="middle">${fmt(p, 1)}%</text></svg>${label}</div>`;
  }

  const spark = (a, color) => {
    if (a.length < 2) return '';
    const w = 120, h = 36, lo = Math.min(...a), hi = Math.max(...a);
    const pts = a.map((v, i) => [i * w / (a.length - 1), h - 4 - (v - lo) / (hi - lo || 1) * (h - 10)]);
    return `<svg width="${w}" height="${h}"><path d="${smooth(pts)}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/></svg>`;
  };
  const sum = a => a.reduce((x, y) => x + y, 0);

  // อันดับรายการแบบกะทัดรัด: kind = G (เกรด) / S (Size) / C (ลูกค้า) · คลิกแถวเพื่อเปิดแผงรายละเอียด
  const topOf = o => { let b = null, m = 0; Object.entries(o || {}).forEach(([k, v]) => { if (v > m) { m = v; b = k; } }); return b ? [b, m] : null; };
  function rank(rows, cls, kind, C) {
    if (!rows.length) return '<div class="db-empty">ยังไม่มีข้อมูลในช่วงที่เลือก</div>';
    const m = rows[0][1] || 1;
    return rows.map((r, i) => {
      let sub = '', key = r[0], name = (kind === 'S' ? 'Size ' : '') + r[0];
      if (kind === 'G') { const t = topOf(C.gc[C.gOf(r[0])]); sub = t ? `ลูกค้าใช้มากสุด <u>${esc(t[0])}</u>` : ''; }
      else if (kind === 'S') { const t = topOf(C.sc[r[0]]); sub = t ? `ลูกค้าใช้มากสุด <u>${esc(t[0])}</u>` : ''; }
      else { const tg = topOf(C.cg[r[0]]), ts = topOf(C.cs[r[0]]); sub = tg ? `เกรด <u>${esc(tg[0])}</u>` + (ts ? ` · Size <u>${esc(ts[0])}</u>` : '') : ''; }
      return `<div class="rk" data-dk="${kind}" data-dv="${esc(key)}" title="คลิกเพื่อดูรายละเอียด"><span class="no n${i}">${i + 1}</span><div class="rn"><div class="rl"><b>${esc(name)}</b><span class="rsub">${sub}</span></div><div class="bar"><u class="${cls}" style="width:${(r[1] / m * 100).toFixed(0)}%"></u></div></div><div class="rv">${fmt(r[1], 3)}<small>ตัน</small></div></div>`;
    }).join('');
  }

  // ---------- แผงรายละเอียด (เลื่อนเข้าจากขวา) ----------
  const DR_N = [5, 8, 10, 15, 20, 0];   // 0 = ทั้งหมด
  const DR_TITLE = { G: 'เกรดที่สั่งซื้อมากสุด', S: 'Size ที่สั่งซื้อมากสุด', C: 'ลูกค้าที่ใช้ม้วนมากสุด' };
  const DR_CLS = { G: 'c1', S: 'c3', C: 'c2' };
  function drList(rows, cls, n, kindClick, showPct) {
    const sel = n ? rows.slice(0, n) : rows, tot = rows.reduce((a, r) => a + r[1], 0) || 1, m = (sel[0] && sel[0][1]) || 1;
    if (!sel.length) return '<div class="db-empty">ไม่มีข้อมูลในช่วงที่เลือก</div>';
    return sel.map((r, i) => `<div class="dr${kindClick ? ' ck' : ''}"${kindClick ? ` data-dk="${kindClick}" data-dv="${esc(r[0])}"` : ''}><span class="no n${i}">${i + 1}</span><b>${esc(kindClick === 'S' ? 'Size ' + r[0] : r[0])}</b><div class="bar"><u class="${cls}" style="width:${(r[1] / m * 100).toFixed(0)}%"></u></div><div class="drv">${fmt(r[1], 1)}<small> ตัน${showPct ? ' · ' + fmt(r[1] / tot * 100, 0) + '%' : ''}</small></div></div>`).join('');
  }
  const ent = o => Object.entries(o || {}).sort((a, b) => b[1] - a[1]);
  function drawerHTML() {
    const C = S.C, d = S.dr; if (!C || !d) return '';
    const n = d.n, seg = `<div class="dseg">${DR_N.map(x => `<span class="${(x === n) ? 'on' : ''}" data-dn="${x}">${x ? 'Top ' + x : 'ทั้งหมด'}</span>`).join('')}</div>`;
    const sufx = S.months.size ? ' · เดือนที่เลือก' : ' · ทั้งปี';
    const yr = ' · ปี ' + (S.year + 543) + sufx;
    let title, sub, body;
    if (!d.key) {   // มุมมองรายการ Top
      const rows = d.kind === 'G' ? C.allGrade : d.kind === 'S' ? C.allSize : C.allCust;
      title = 'Top ' + (n ? n + ' ' : '') + DR_TITLE[d.kind]; sub = 'คลิกแถวเพื่อดูรายละเอียด' + yr;
      body = drList(rows, DR_CLS[d.kind], n, d.kind, false);
    } else if (d.kind === 'C') {
      const tot = (C.allCust.find(r => r[0] === d.key) || [0, 0])[1];
      title = d.key + ' · ใช้เกรดและ Size อะไรมาก'; sub = 'ใช้ม้วนรวม ' + fmt(tot, 3) + ' ตัน' + yr;
      body = `<div class="dtwo"><div><h4>เกรดที่ใช้</h4>${drList(ent(C.cg[d.key]), 'c1', n, null, true)}</div><div><h4>Size ที่ใช้</h4>${drList(ent(C.cs[d.key]).map(r => ['Size ' + r[0], r[1]]), 'c3', n, null, true)}</div></div>`;
    } else {
      const o = d.kind === 'G' ? C.gc[C.gOf(d.key)] : C.sc[d.key], tot0 = d.kind === 'G' ? (C.allGrade.find(r => r[0] === d.key) || [0, 0])[1] : (C.allSize.find(r => r[0] === d.key) || [0, 0])[1];
      title = (d.kind === 'S' ? 'Size ' : 'เกรด ') + d.key + ' · ลูกค้าที่ใช้ม้วนมากสุด'; sub = 'สั่งซื้อรวม ' + fmt(tot0, 3) + ' ตัน' + yr;
      body = drList(ent(o), 'c2', n, null, true) + '<div class="dnote">ฝั่งสั่งซื้อมาจากรายงานรับเข้าคลัง ฝั่งลูกค้ามาจากรายงานการใช้ม้วน — ถ้าชื่อเกรดหรือขนาดเขียนไม่ตรงกันจะไม่นับรวม</div>';
    }
    return `<div class="dveil" data-dclose="1"></div><aside class="dpanel"><div class="dhead"><div>${d.key && d.from === 'list' ? '<button type="button" class="dback" data-dback="1">‹ กลับ</button>' : ''}<h2>${esc(title)}</h2><p>${esc(sub)}</p></div><button type="button" class="dx" data-dclose="1" aria-label="ปิด">✕</button></div>${seg}<div class="dbody">${body}</div></aside>`;
  }
  function openDrawer() {
    let el = $('dbDrawer'); if (!el) { el = document.createElement('div'); el.id = 'dbDrawer'; $('tab-dashboard').appendChild(el); }
    el.innerHTML = drawerHTML(); requestAnimationFrame(() => el.classList.add('on'));
  }
  function closeDrawer() { const el = $('dbDrawer'); if (el) { el.classList.remove('on'); setTimeout(() => { if (!el.classList.contains('on')) el.innerHTML = ''; }, 220); } S.dr = null; }

  function priceTable(C) {
    const n = C.n;
    const rows = Object.entries(C.priceG).sort((a, b) => b[1].tot - a[1].tot).slice(0, 10);
    if (!rows.length) return `<div class="db-empty">${C.headerOnly ? 'ต้องรันไฟล์ dashboard.sql ก่อน จึงจะเห็นราคาแยกเกรด' : 'ยังไม่มีข้อมูลราคาในช่วงที่เลือก'}</div>`;
    const cols = []; for (let i = 0; i < n; i++) if (rows.some(([, o]) => o.byM[i])) cols.push(i);
    if (n && !S.months.size && !cols.includes(n - 1)) cols.push(n - 1);   // เดือนล่าสุดแสดงเสมอ (ถ้ายังไม่มีราคาแสดง –)
    const lastCol = cols[cols.length - 1];
    let h = `<table class="db-pt"><thead><tr><th></th>${cols.map(i => `<th>${TH_M[C.months[i] - 1]}</th>`).join('')}<th>แนวโน้ม</th><th>เทียบเดือนแรก</th></tr></thead><tbody>`;
    rows.forEach(([g, o]) => {
      const v = cols.map(i => o.byM[i] ? o.byM[i].a / o.byM[i].kg : null);
      const have = v.filter(x => x != null), lo = Math.min(...have), hi = Math.max(...have);
      const firstI = v.findIndex(x => x != null), lastI = v.length - 1 - [...v].reverse().findIndex(x => x != null), curI = cols.length - 1;
      const ch = have.length > 1 ? v[lastI] - v[firstI] : 0;
      const col = ch > 0 ? 'var(--db-bad)' : 'var(--db-good)';
      const pts = have.length > 1 ? v.map((x, i) => x == null ? null : [i * 100 / Math.max(cols.length - 1, 1), 26 - (x - lo) / (hi - lo || 1) * 22]).filter(Boolean) : [];
      h += `<tr><th>${esc(g)}</th>${v.map((x, i) => `<td class="${x == null ? 'na' : (have.length > 1 && x === lo ? 'mn' : have.length > 1 && x === hi ? 'mx' : '')}${i === curI ? ' cur' : ''}">${x == null ? '–' : x.toFixed(2)}</td>`).join('')}` +
        `<td class="spk">${pts.length > 1 ? `<svg width="100" height="30"><path d="${smooth(pts)}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linecap="round"/></svg>` : ''}</td>` +
        `<td class="chg">${have.length > 1 ? `<span class="${ch > 0 ? 'dn' : 'up'}">${ch > 0 ? '▲ +' : ch < 0 ? '▼ ' : ''}${ch.toFixed(2)}</span>` : '–'}</td></tr>`;
    });
    return h + '</tbody></table>';
  }

  // ---------- วาดหน้า ----------
  function kpi(cls, icon, title, val, sub, arr, color) {
    return `<div class="k ${cls}" style="${color ? '--c:' + color : ''}"><div class="kh"><div class="kic">${icon}</div><div class="kt">${title}</div></div><div class="kv">${val}<small>ตัน</small></div><div class="ks">${sub}</div><div class="ksp">${spark(arr, cls === 'a' || cls === 'b' ? '#fff' : color)}</div></div>`;
  }
  const icn = p => '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  const IC_BOX = icn('<circle cx="9" cy="20" r="1.6"/><circle cx="18" cy="20" r="1.6"/><path d="M2.5 3.5h2.7l2.2 11.2a1.6 1.6 0 0 0 1.6 1.3h8.1a1.6 1.6 0 0 0 1.6-1.2L20.5 8H6.2"/>');
  const IC_FAC = icn('<path d="M3 20V9l5 3V9l5 3V6h3l1 14z"/><path d="M3 20h18"/><path d="M8 16h1M12 16h1M16 16h1"/>');
  const IC_CLK = icn('<path d="M2 6.5h11V17H2z"/><path d="M13 9.5h4l3 3.2V17h-7"/><circle cx="6.5" cy="18" r="1.8"/><circle cx="16.5" cy="18" r="1.8"/>');

  // ---------- สัดส่วนผู้ขายแยกเกรดแกรม (จากรายงานรับม้วนเข้าคลัง) ----------
  const GS_TABS = [['ALL', 'ภาพรวมเกรด'], ['CA', 'CA'], ['KA', 'KA'], ['KI', 'KI'], ['KK', 'KK'], ['KW', 'KW'], ['FSC', 'FSC']];
  const famOf = g => { const m = String(g || '').match(/^([A-Za-z]+)/); const p = m ? m[1].toUpperCase() : ''; if (p.includes('F')) return 'FSC'; return ['CA', 'KA', 'KI', 'KK', 'KW'].includes(p) ? p : 'อื่นๆ'; };
  const gsV = (o, s) => (o && o[s]) || { n: 0, kg: 0 };
  function gradeCard(C) {
    if (!C.useR) return '';
    const sups = C.sups, tab = S.gtab;
    const fams = {}; Object.keys(C.sg).forEach(g => { (fams[famOf(g)] = fams[famOf(g)] || []).push(g); });
    const tabs = GS_TABS.concat(fams['อื่นๆ'] ? [['อื่นๆ', 'อื่นๆ']] : []);
    const sumOf = gs => { const o = {}; sups.forEach(s => { o[s] = { n: 0, kg: 0 }; }); gs.forEach(g => sups.forEach(s => { const v = gsV(C.sg[g], s); o[s].n += v.n; o[s].kg += v.kg; })); return o; };
    const totOf = o => sups.reduce((a, s) => { a.n += o[s].n; a.kg += o[s].kg; return a; }, { n: 0, kg: 0 });
    const leader = o => { let b = '', m = 0; sups.forEach(s => { if (o[s].kg > m) { m = o[s].kg; b = s; } }); return b; };
    const cell = (v, bold) => v.n ? `<td class="${bold ? 'gs-b' : ''}"><b>${fmt(v.kg / 1000, 3)}</b> <small>ตัน</small><div class="gs-r">${v.n.toLocaleString()} ม้วน</div></td>` : '<td class="gs-nil">–</td>';
    const bar = (o, t) => `<div class="gs-bar">${sups.map(s => o[s].kg ? `<i style="width:${o[s].kg / (t.kg || 1) * 100}%;background:${supCol(s)}"></i>` : '').join('')}</div>`;
    const chip = s => s ? `<span class="gs-chip" style="border-color:${supCol(s)};background:${supBg(s)}">${esc(s)}</span>` : '–';
    const row = (name, o, sub, cls) => {
      const t = totOf(o), ld = leader(o);
      return `<tr class="${cls || ''}"><td class="gs-g">${name}</td>${sups.map(s => cell(o[s], s === ld)).join('')}${cell(t, true)}<td class="gs-bc">${bar(o, t)}${sub ? `<div class="gs-pc">${sups.map(s => esc(s) + ' ' + (t.kg ? Math.round(o[s].kg / t.kg * 100) : 0) + '%').join(' · ')}</div>` : ''}</td><td>${chip(ld)}</td></tr>`;
    };
    const head = `<thead><tr><th class="gs-gh">${tab === 'ALL' ? 'กลุ่มเกรด' : 'เกรดแกรม'}</th>${sups.map(s => `<th><i style="background:${supCol(s)}"></i> ${esc(s)}</th>`).join('')}<th>รวม</th><th>สัดส่วนผู้ขาย</th><th>สั่งซื้อมากที่สุด</th></tr></thead>`;
    let body = '', kpis = '';
    if (tab === 'ALL') {
      const order = ['CA', 'KA', 'KI', 'KK', 'KW', 'FSC', 'อื่นๆ'].filter(f => fams[f]);
      body = order.map(f => row('▸ ' + (f === 'FSC' ? 'FSC (เกรดที่มี F)' : f), sumOf(fams[f]), true, 'gs-sub gs-click" data-gt="' + esc(f))).join('')
        + row('รวมทุกเกรด', sumOf(Object.keys(C.sg)), true, 'gs-all');
    } else {
      const gs = (fams[tab] || []).slice().sort();
      if (!gs.length) body = `<tr><td colspan="${sups.length + 4}" class="gs-empty">ไม่มีข้อมูลรับเข้าของกลุ่ม ${esc(tab)} ในช่วงที่เลือก</td></tr>`;
      else {
        const all = sumOf(gs), T = totOf(all);
        kpis = `<div class="gs-kp"><div class="gs-k0"><div>รวมเกรด ${esc(tab)}${S.months.size ? '' : ' ทั้งปี'}</div><b>${fmt(T.kg / 1000, 3)} <small>ตัน</small></b><div>${T.n.toLocaleString()} ม้วน · ${gs.length} เกรดแกรม</div></div>`
          + sups.map(s => `<div class="gs-k" style="border-left-color:${supCol(s)}"><div><i style="background:${supCol(s)}"></i> ${esc(s)}</div><b>${fmt(all[s].kg / 1000, 3)} <small>ตัน</small></b><div>${all[s].n.toLocaleString()} ม้วน · ${T.kg ? fmt(all[s].kg / T.kg * 100, 1) : '0.0'}%</div></div>`).join('') + '</div>';
        body = gs.map(g => { const o = {}; sups.forEach(s => { o[s] = gsV(C.sg[g], s); }); return row(esc(g), o, true); }).join('') + row('รวมเกรด ' + esc(tab), all, true, 'gs-sub');
      }
    }
    return `<div class="card" id="dbGradeCard"><div class="ch"><h3>สัดส่วนผู้ขายแยกเกรดแกรม</h3><div class="gs-tabs">${tabs.map(([k, t]) => `<span class="${tab === k ? 'on' : ''}" data-gt="${esc(k)}">${esc(t)}</span>`).join('')}</div></div>`
      + (tab === 'ALL' ? '<div class="gs-hint">รวมตามกลุ่มเกรด · คลิกที่แถวหรือแท็บด้านบนเพื่อดูแยกเป็นเกรดแกรม</div>' : '') + kpis
      + `<div class="gs-wrap"><table class="gs-t">${head}<tbody>${body}</tbody></table></div></div>`;
  }

  function render() {
    const root = $('dbBody'); if (!root || !S.data) return;
    const C = compute();
    const buyAll = sum(C.buyTot), prodAll = sum(C.prod);
    const supTot = C.sups.map(s => sum(C.buy[s]));
    const supCards = C.sups.slice(0, 3).map((s, i) => kpi('s', IC_CLK, '<b class="sn">' + esc(s) + '</b><span>สั่งซื้อ' + (S.months.size ? '' : ' ทั้งปี') + '</span>', fmt(supTot[i], 3), (buyAll > 0 ? fmt(supTot[i] / buyAll * 100, 2) : '0.00') + '% ของยอดสั่งซื้อ', C.buy[s], supCol(s))).join('');
    const fscB = buyAll > 0 ? sum(C.buyFsc) / buyAll * 100 : 0, fscP = prodAll > 0 ? sum(C.prodFsc) / prodAll * 100 : 0;
    const suffix = S.months.size ? '' : 'ทั้งปี';
    const supLeg = C.sups.map(s => `<span><i style="background:${supCol(s)}"></i>${esc(s)}</span>`).join('');
    S.C = C;
    if (S.dr && $('dbDrawer')) $('dbDrawer').innerHTML = drawerHTML();
    const fscBt = sum(C.buyFsc), fscPt = sum(C.prodFsc);
    const sm = (t, r) => `<small class="fsub">${fmt(t, 3)} ตัน${r != null ? ' · ' + r.toLocaleString() + ' ม้วน' : ''}</small>`;
    const fscSupLine = C.useR && buyAll > 0 ? `<div class="fsup"><span>FSC แยกผู้ขาย</span><span>${C.sups.map(s => { const t = C.supTot[s] ? C.supTot[s].kg : 0, f = C.supFscT[s] ? C.supFscT[s].kg : 0; return `<b style="color:${supCol(s)}">${esc(s)}</b> ${t > 0 ? fmt(f / t * 100, 1) : '0.0'}%`; }).join(' · ')}</span></div>` : '';
    const note = S.notice.length ? `<div class="db-note">⚠️ ${S.notice.map(esc).join('<br>')}</div>` : '';
    const diffAll = buyAll - prodAll;

    root.innerHTML = note + `
      <div class="kp">
        ${kpi('a', IC_BOX, 'สั่งซื้อรวม' + suffix, fmt(buyAll, 3), (C.useR ? 'รับเข้าคลัง ' + C.rcvRolls.toLocaleString() + ' ม้วน · ' + C.rcvDocs.toLocaleString() + ' ใบรับ' : 'PO ที่ Saved แล้ว ' + C.poCount.toLocaleString() + ' ใบ'), C.buyTot)}
        ${kpi('b', IC_FAC, 'ใช้ม้วนรวม' + suffix, fmt(prodAll, 3), 'ผลต่าง (สั่งซื้อ − ใช้ม้วน) ' + (diffAll >= 0 ? '+' : '') + fmt(diffAll, 3) + ' ตัน', C.prod)}
        ${supCards}
      </div>
      <div class="g g2">
        <div class="card"><div class="ch"><h3>สั่งซื้อ เทียบ ใช้ม้วน รายเดือน (ตัน)</h3><div class="lg"><span><i style="background:var(--db-a)"></i>สั่งซื้อ</span><span><i style="background:var(--db-b)"></i>ใช้ม้วน</span></div></div>${lineChart(C)}<div class="lnote"><b>ผลต่าง</b> = สั่งซื้อ − ใช้ม้วน · <span class="neg">ค่าติดลบ</span> = ใช้ม้วนมากกว่าที่สั่งซื้อ (ต้องใช้จากสต็อกเดิม) · <span class="pos">ค่าบวก</span> = สั่งซื้อมากกว่าที่ใช้ (สต็อกเพิ่มขึ้น)</div></div>
        <div class="card fsc"><div class="ch"><h3>สัดส่วน FSC (สั่งซื้อ)</h3></div>
          <div class="fsc1"><div class="fgauge">${fscGauge(fscB)}</div>
            <div class="flg"><div><span><i class="fy"></i>FSC</span><span><b>${fmt(fscBt, 3)} ตัน</b>${C.useR ? `<em>${C.fscRolls.toLocaleString()} ม้วน</em>` : ''}</span></div>
              <div><span><i class="fn"></i>Non-FSC</span><span><b>${fmt(buyAll - fscBt, 3)} ตัน</b>${C.useR ? `<em>${(C.rcvRolls - C.fscRolls).toLocaleString()} ม้วน</em>` : ''}</span></div></div></div>
          ${C.useR && buyAll > 0 ? `<div class="fsb"><div class="fsbh">สัดส่วน FSC แยกผู้ขาย</div>${C.sups.map(s => { const t = C.supTot[s] ? C.supTot[s].kg : 0, f = C.supFscT[s] ? C.supFscT[s].kg : 0, p = t > 0 ? f / t * 100 : 0; return `<div class="fsr"><b style="color:${supCol(s)}">${esc(s)}</b><div class="ft"><i style="width:${p.toFixed(1)}%;background:${supCol(s)}"></i></div><b>${fmt(p, 1)}%</b></div>`; }).join('')}</div>` : ''}</div>
      </div>
      <div class="g g2">
        <div class="card"><div class="ch"><h3>สั่งซื้อรายเดือน แยกผู้ขาย (ตัน)</h3><div class="lg">${supLeg}</div></div>${barChart(C)}</div>
        <div class="card"><div class="ch"><h3>สัดส่วนผู้ขาย${suffix}</h3></div><div class="dwrap">${donut(C)}</div></div>
      </div>
      ${gradeCard(C)}
      <div class="g g3">
        <div class="card"><div class="ch"><h3>Top 5 เกรดที่สั่งซื้อมากสุด</h3><button type="button" class="dall" data-dall="G">ดูทั้งหมด ›</button></div>${rank(C.topGrade, 'c1', 'G', C)}</div>
        <div class="card"><div class="ch"><h3>Top 5 Size ที่สั่งซื้อมากสุด</h3><button type="button" class="dall" data-dall="S">ดูทั้งหมด ›</button></div>${rank(C.topSize, 'c3', 'S', C)}</div>
        <div class="card"><div class="ch"><h3>Top 5 ลูกค้าที่ใช้ม้วนมากสุด</h3><button type="button" class="dall" data-dall="C">ดูทั้งหมด ›</button></div>${rank(C.topCust, 'c2', 'C', C)}</div>
      </div>
      <div class="card"><div class="ch"><h3>เปรียบเทียบราคาเกรด-แกรม ทุกเดือน (บาท/กก.)</h3><div class="lg"><span class="g1">● ถูกสุดในช่วง</span><span class="g2">● แพงสุดในช่วง</span><span>คอลัมน์เข้ม = เดือนล่าสุดที่มีราคา</span></div></div>${priceTable(C)}</div>`;
  }

  // ---------- ตัวกรอง ----------
  function renderFilters() {
    const cy = new Date().getFullYear();
    const ys = []; for (let y = cy + 1; y >= cy - 5; y--) ys.push(y);
    const yearSel = $('dbYear');
    if (yearSel) yearSel.innerHTML = ys.map(y => `<option value="${y}"${y === S.year ? ' selected' : ''}>${y + 543}</option>`).join('');
    const mo = $('dbMonths');
    if (mo) mo.innerHTML = `<span class="${S.months.size ? '' : 'on'}" data-m="0">ทั้งหมด</span>` + TH_M.map((m, i) => `<span class="${S.months.has(i + 1) ? 'on' : ''}" data-m="${i + 1}">${m}</span>`).join('');
    const pos = S.data ? S.data.pos : [];
    const sups = S.data && Array.isArray(S.data.rcv) ? [...new Set(S.data.rcv.map(r => supN(r.supplier)).filter(x => x && x !== '-'))].sort() : [...new Set(pos.map(p => p.sup).filter(Boolean))].sort();
    const ss = $('dbSup');
    if (ss) ss.innerHTML = '<option value="ALL">ทั้งหมด</option>' + sups.map(s => `<option value="${esc(s)}"${s === S.sup ? ' selected' : ''}>${esc(s)}</option>`).join('');
    // ให้ dropdown สวยเหมือนหน้าอื่น (ถ้ามีตัวช่วย)
    if (typeof window.enhanceSelect === 'function') { try { [yearSel, ss].forEach(el => { if (el) { const w = el.closest('.dd'); if (!w) window.enhanceSelect(el); } }); } catch (e) { } }
  }

  async function load(force) {
    if (S.loading) return;
    if (!force && S.data && S.loadedYear === S.year) { render(); return; }
    S.loading = true;
    const body = $('dbBody'); if (body) body.innerHTML = '<div class="db-loading">⏳ กำลังโหลดข้อมูล Dashboard…</div>';
    try {
      if (typeof window.ensureFreshSession === 'function') await window.ensureFreshSession();
      const r = await fetchAll(S.year);
      S.data = { pos: r.pos, usage: r.usage, rcv: r.rcv, det: r.det || [] }; S.notice = r.notice; S.loadedYear = S.year; S.updated = new Date();
      const up = $('dbUpdated');
      if (up) up.textContent = 'ข้อมูลล่าสุด · ' + S.updated.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + S.updated.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
      renderFilters(); render();
    } catch (e) {
      console.error('[dashboard]', e);
      if (body) body.innerHTML = `<div class="db-note">❌ โหลดข้อมูลไม่สำเร็จ: ${esc(e.message || e)} <button type="button" class="db-retry" id="dbRetry">🔄 ลองใหม่</button></div>`;
      const rb = $('dbRetry'); if (rb) rb.onclick = () => load(true);
    } finally { S.loading = false; }
  }

  function bind() {
    const root = $('tab-dashboard'); if (!root || root.dataset.bound) return; root.dataset.bound = '1';
    $('dbYear').addEventListener('change', e => { S.year = Number(e.target.value); S.months.clear(); S.sup = 'ALL'; renderFilters(); load(true); });
    $('dbSup').addEventListener('change', e => { S.sup = e.target.value; render(); });
    $('dbMonths').addEventListener('click', e => {
      const t = e.target.closest('[data-m]'); if (!t) return; const m = Number(t.dataset.m);
      if (!m) S.months.clear(); else if (S.months.has(m)) S.months.delete(m); else S.months.add(m);
      renderFilters(); render();
    });
    root.addEventListener('click', e => {
      const t = e.target.closest && e.target.closest('#dbGradeCard [data-gt]'); if (!t || !S.C) return;
      S.gtab = t.dataset.gt; const old = $('dbGradeCard'); if (!old) return;
      const tmp = document.createElement('div'); tmp.innerHTML = gradeCard(S.C); if (tmp.firstElementChild) old.replaceWith(tmp.firstElementChild);
    });
    root.addEventListener('click', e => {   // แผงรายละเอียด
      const t = e.target; if (!t.closest) return;
      const all = t.closest('[data-dall]'), card = t.closest('.rk[data-dk]'), row = t.closest('#dbDrawer .dr.ck'), dn = t.closest('#dbDrawer [data-dn]');
      if (all) { S.dr = { kind: all.dataset.dall, key: null, n: 10, from: 'list' }; openDrawer(); }
      else if (card) { S.dr = { kind: card.dataset.dk, key: card.dataset.dv, n: card.dataset.dk === 'C' ? 8 : 10, from: 'card' }; openDrawer(); }
      else if (row) { S.dr = { kind: row.dataset.dk, key: row.dataset.dv, n: S.dr.kind === 'C' ? 8 : 10, from: 'list' }; openDrawer(); }
      else if (dn) { S.dr.n = Number(dn.dataset.dn); const el = $('dbDrawer'); el.innerHTML = drawerHTML(); }
      else if (t.closest('[data-dback]')) { S.dr = { kind: S.dr.kind, key: null, n: 10, from: 'list' }; $('dbDrawer').innerHTML = drawerHTML(); }
      else if (t.closest('[data-dclose]')) closeDrawer();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.dr) closeDrawer(); });
    $('dbRefresh').onclick = () => load(true);
    $('dbImg').onclick = exportImage;
    // ป้ายบอกค่าเมื่อชี้เมาส์ที่กราฟ
    const tip = document.createElement('div'); tip.id = 'dbTip'; document.body.appendChild(tip);
    root.addEventListener('mousemove', e => {
      const h = e.target.closest && e.target.closest('[data-tip]');
      if (!h) { tip.style.display = 'none'; return; }
      tip.innerHTML = h.getAttribute('data-tip'); tip.style.display = 'block';
      const w = tip.offsetWidth, x = Math.min(e.clientX + 16, window.innerWidth - w - 10);
      tip.style.left = x + 'px'; tip.style.top = Math.max(e.clientY - tip.offsetHeight - 12, 8) + 'px';
    });
    root.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  }

  // ---------- Export เป็นรูปภาพ (ทั้งหน้าต่าง) ----------
  function loadLib() {
    return new Promise((res, rej) => {
      if (window.htmlToImage) return res();
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
      sc.onload = () => window.htmlToImage ? res() : rej(new Error('โหลดตัวสร้างรูปไม่สำเร็จ'));
      sc.onerror = () => rej(new Error('โหลดตัวสร้างรูปไม่สำเร็จ (ตรวจอินเทอร์เน็ต)'));
      document.head.appendChild(sc);
    });
  }
  async function exportImage() {
    const btn = $('dbImg'), node = $('tab-dashboard'); if (!btn || !node) return;
    const old = btn.textContent; btn.disabled = true; btn.textContent = '⏳ กำลังสร้างรูป…';
    const sy = window.scrollY; node.classList.add('db-exporting'); if (S.dr) closeDrawer();
    try {
      await loadLib();
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      const PAD = 32, w = node.offsetWidth, h = node.offsetHeight;   // เว้นขอบรอบรูป ไม่ให้เนื้อหาชิดขอบ
      const url = await window.htmlToImage.toPng(node, {
        pixelRatio: 2, cacheBust: true, backgroundColor: dark ? '#060c22' : '#eaf1fd',
        width: w + PAD * 2, height: h + PAD * 2,
        style: { boxSizing: 'content-box', width: w + 'px', margin: '0', padding: PAD + 'px', transform: 'none' },
        filter: n => !(n.classList && (n.classList.contains('db-btns') || n.classList.contains('dall') || n.id === 'dbTip' || n.id === 'dbDrawer'))
      });
      const a = document.createElement('a');
      const d = new Date(), pad = x => String(x).padStart(2, '0');
      a.download = 'Dashboard_PaperRoll_' + S.year + '_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.png';
      a.href = url; document.body.appendChild(a); a.click(); a.remove();
      if (typeof showToast === 'function') showToast('✅ บันทึกรูป Dashboard แล้ว', 'ok', 2500);
    } catch (e) {
      console.error('[dashboard] export image', e);
      if (typeof showToast === 'function') showToast('❌ สร้างรูปไม่สำเร็จ: ' + (e.message || e), 'err', 4000); else alert('สร้างรูปไม่สำเร็จ: ' + (e.message || e));
    } finally { node.classList.remove('db-exporting'); btn.disabled = false; btn.textContent = old; window.scrollTo(0, sy); }
  }

  window.initDashboardTab = function () { bind(); renderFilters(); load(false); };
})();
