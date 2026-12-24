// ═══════════════════════════════════════════════════════════════
//  forecast-api.js — ประมาณการสั่งซื้อม้วนกระดาษ  [2/3 ติดต่อ Supabase]
//  • ทุกการอ่าน/เขียนฐานข้อมูล + Storage อยู่ในไฟล์นี้ไฟล์เดียว  → window.FC.api
//  • ต้องรัน 01_forecast_purchase_estimate.sql ก่อน
//  • ใช้ global: supabase, fetchAllRows, showToast, fetchFromPO (จาก app.js / receive.js)
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const { fcKey, fcRowGG, pad2, thMonth } = window.FC;
  const toast = (m, t, d) => (typeof showToast === 'function') ? showToast(m, t || 'info', d) : console.log(m);
  const BUCKET = 'forecast-docs';

  // ═════════════ ตัวช่วย ═════════════
  async function fetchSafe(build) {
    try { return await fetchAllRows(() => build().order('id')); }
    catch (e) { return await fetchAllRows(build); }
  }
  function emptySrc() {
    return { usage: { map: new Map(), has: [false, false, false] }, level: new Map(), stock: new Map(),
             recv: new Map(), resv: new Map(), est: new Map(), estRev: null };
  }
  const addTo = (map, k, v) => map.set(k, (map.get(k) || 0) + v);

  // ═════════════ รายการ Snapshot / เดือนที่บันทึกแล้ว / รายชื่อลูกค้า ═════════════
  async function fetchSnaps() {
    const { data, error } = await supabase.from('stock_level_snapshots')
      .select('id, title, months, mode, created_at').order('created_at', { ascending: false });
    if (error) { toast('โหลดรายการ Stock Level Snapshot ไม่สำเร็จ: ' + error.message, 'err'); return []; }
    return data || [];
  }
  async function fetchSavedMonths(group, exceptMonth) {
    const { data } = await supabase.from('forecast_orders').select('month_year')
      .eq('grade_group', group).in('status', ['saved', 'approved']);
    return [...new Set((data || []).map(r => r.month_year))].filter(m => m !== exceptMonth).sort();
  }
  async function fetchCustomers() {
    if (typeof usagePivotState !== 'undefined' && usagePivotState.pivotCustomers && usagePivotState.pivotCustomers.length)
      return usagePivotState.pivotCustomers.slice();
    // V.Forecast: ดึงรายชื่อ distinct จาก DB (RPC get_raw_usage_customers) — ถ้ายังไม่มีฟังก์ชันใช้วิธีเดิม
    let data = null;
    try {
      const r = await supabase.rpc('get_raw_usage_customers');
      if (!r.error && Array.isArray(r.data)) data = r.data;
    } catch (e) { /* ใช้วิธีเดิม */ }
    if (!data) data = await fetchAllRows(() => supabase.from('usage_records_raw').select('customer_code, customer_name'));
    const set = new Set();
    (data || []).forEach(d => {
      const code = (d.customer_code || '').trim(), name = (d.customer_name || '').trim();
      const disp = code && name ? `${code} (${name})` : (code || name);
      if (disp) set.add(disp);
    });
    return [...set].sort();
  }

  // ═════════════ แหล่งข้อมูลของแต่ละแถว (ข้อ 1, 4, 7, 8, 9, 11) ═════════════
  // ═════════════ การใช้ม้วนแบบ "อัปเดตข้อมูล" (ดึงสดจาก usage_records_raw แล้วเก็บไว้ในใบประมาณการ) ═════════════
  //  params.usageSnap = { v, at, by, byName, months:[m1,m2,m3], has:[..], maxId,
  //                       tot:{ 'CA97|56':[a,b,c] }, cust:{ 'รหัสลูกค้า':{ n:'ชื่อ', d:{ 'CA97|56':[a,b,c] } } } }
  //  ทั่วไป = tot − (ลูกค้าที่แยกไว้ในแต่ละตาราง) · ใบที่ล็อก/แนบไฟล์แล้วใช้ข้อมูลที่เก็บไว้เสมอ ไม่ดึงใหม่
  const r4 = x => Math.round(x * 1e4) / 1e4;
  async function latestUsageId() {
    const { data, error } = await supabase.from('usage_records_raw').select('id')
      .not('sbjob_no', 'is', null).neq('sbjob_no', '').order('id', { ascending: false }).limit(1);
    if (error) throw error;
    return data && data[0] ? Number(data[0].id) : 0;
  }
  function prevMonths(month) {            // 3 เดือนก่อนเดือนที่ทำประมาณการ (เก่า → ใหม่)
    const [y, m] = month.split('-').map(Number);
    return [3, 2, 1].map(k => { const d = new Date(y, m - 1 - k, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; });
  }
  async function buildUsageSnap(W, months) {
    if (typeof loadUsageMasterData !== 'function' || typeof findMasterForUsageRow !== 'function') throw new Error('ไม่พบ Master Data การใช้ม้วน (usage-pivot.js)');
    if (!usagePivotState.masterData || !usagePivotState.masterData.length) await loadUsageMasterData();
    if (!usagePivotState.masterData || !usagePivotState.masterData.length) throw new Error('ไม่พบ Master Data');
    const maxId = await latestUsageId();
    const [y3, m3] = months[2].split('-').map(Number);
    const from = months[0] + '-01', to = `${months[2]}-${pad2(new Date(y3, m3, 0).getDate())}`;
    let rows;
    let aggErr = null;
    try { rows = await window.usageAggPaged(from, to, null); } catch (e) { aggErr = e; }
    if (!aggErr) { /* ok */ }
    else {
      console.warn('get_usage_agg ใช้ไม่ได้ ใช้วิธีดึงข้อมูลดิบแทน:', aggErr.message);
      const raw = await fetchAllRows(() => supabase.from('usage_records_raw')
        .select('grade, width, used_kgs, item_code, usage_date, customer_code, customer_name')
        .eq('is_valid', true).not('sbjob_no', 'is', null).neq('sbjob_no', '').gte('usage_date', from).lte('usage_date', to).order('id'));
      rows = raw.map(x => Object.assign({}, x, { usage_month: String(x.usage_date).slice(0, 7) }));
    }
    const keep = new Set();
    W.names.forEach(n => { const t = W.tables[n]; t.sizes.forEach(sz => keep.add(t.key + '|' + sz)); });
    const tot = {}, cust = {}, has = [false, false, false], missing = new Set();
    rows.forEach(row => {
      const mi = months.indexOf(row.usage_month); if (mi < 0) return;
      const g = String(row.grade || '').trim().toUpperCase(), size = Number(row.width), ic = String(row.item_code || '').trim().toUpperCase();
      const m = findMasterForUsageRow(g, size, ic);
      if (!m || !m.std_weight_kg || Number(m.std_weight_kg) <= 0) { missing.add(ic || `${g}-${size}`); return; }
      has[mi] = true;
      const key = fcKey(m.gram ? `${m.grade}${m.gram}` : m.grade) + '|' + size;
      if (!keep.has(key)) return;
      const rolls = Number(row.used_kgs) / Number(m.std_weight_kg);
      (tot[key] || (tot[key] = [0, 0, 0]))[mi] += rolls;
      const code = String(row.customer_code || '').trim();
      const c = cust[code] || (cust[code] = { n: String(row.customer_name || '').trim(), d: {} });
      (c.d[key] || (c.d[key] = [0, 0, 0]))[mi] += rolls;
    });
    Object.values(tot).forEach(a => { for (let i = 0; i < 3; i++) a[i] = r4(a[i]); });
    Object.values(cust).forEach(c => Object.values(c.d).forEach(a => { for (let i = 0; i < 3; i++) a[i] = r4(a[i]); }));
    const cp = (typeof currentProfile !== 'undefined' && currentProfile) || {};
    const cu = (typeof currentUser !== 'undefined' && currentUser) || {};
    return { v: 1, at: new Date().toISOString(), by: cu.id || null, byName: cp.full_name || cu.email || '', months, has, maxId,
             tot, cust, missing: [...missing].slice(0, 20) };
  }
  // หาข้อมูลลูกค้า (ตามข้อความที่เลือกในช่องลูกค้า เช่น "01ABB (บริษัท...)") ใน usageSnap
  function findCust(snap, display) {
    if (!snap || !snap.cust || !display) return null;
    const code = (String(display).match(/^([^\(]+)/) || [, display])[1].trim();
    if (snap.cust[code]) return snap.cust[code];
    const hit = Object.values(snap.cust).find(c => c.n && (c.n === display || c.n === code));
    return hit || null;
  }
  // การใช้ม้วน "ทั่วไป" = ทั้งหมด − ลูกค้าที่แยกไว้ในตารางนั้น
  function deriveUsage(W) {
    const snap = W.params && W.params.usageSnap, map = new Map();
    if (!snap || !snap.tot) return { map, has: [false, false, false] };
    W.names.forEach(n => {
      const t = W.tables[n];
      const cs = (Array.isArray(t.cfg.split) ? t.cfg.split : (t.cfg.customers || [])).filter(Boolean).map(c => findCust(snap, c)).filter(Boolean);
      t.sizes.forEach(sz => {
        const key = t.key + '|' + sz, base = snap.tot[key]; if (!base) return;
        const a = base.slice();
        cs.forEach(c => { const d = c.d[key]; if (d) for (let i = 0; i < 3; i++) a[i] -= d[i]; });
        map.set(key, a.map(x => Math.max(0, r4(x))));
      });
    });
    return { map, has: (snap.has || [true, true, true]).slice() };
  }

  async function srcUsage(W) {
    if (W.params && W.params.usageSnap && W.params.usageSnap.tot) { W.src.usage = deriveUsage(W); return; }   // ใช้ข้อมูลที่อัปเดต/เก็บไว้ในใบนี้
    const P = W.params, months = [P.m1, P.m2, P.m3];
    const map = new Map(), has = [false, false, false], missing = [];
    await Promise.all(months.map(async (m, i) => {
      if (!m) return;
      const rows = await fetchAllRows(() => supabase.from('usage_snapshots')
        .select('grade, width, total_rolls').eq('snapshot_month', m).eq('customer_filter', 'ลูกค้าทั่วไป')
        .order('grade').order('width'));
      if (!rows.length) { missing.push(m); return; }
      has[i] = true;
      rows.forEach(r => {
        const k = fcKey(r.grade) + '|' + Number(r.width);
        const a = map.get(k) || [0, 0, 0];
        a[i] += Number(r.total_rolls) || 0;
        map.set(k, a);
      });
    }));
    W.src.usage = { map, has };
    if (missing.length) toast(`⚠️ ${missing.map(thMonth).join(', ')} ยังไม่ได้บันทึกสรุปการใช้ม้วน (ลูกค้าทั่วไป) ใน Roll Paper Usage`, 'warn', 6000);
  }
  async function srcLevel(W) {
    const map = new Map(), id = W.params.levelSnapId;
    if (id) {
      const { data, error } = await supabase.from('stock_level_snapshots').select('matrix_data').eq('id', id).single();
      if (error) toast('โหลด Stock Level Snapshot ไม่สำเร็จ: ' + error.message, 'err');
      (data?.matrix_data || []).forEach(r => addTo(map, fcKey(r.gradegram) + '|' + Number(r.size), Number(r.max_rolls) || 0));
    }
    W.src.level = map;
  }
  // ข้อ 7: Stock ณ วันที่ — สูตรเดียวกับหน้า Stock Alert (get_alert_matrix_v2)
  //   = (น้ำหนักม้วนเต็ม 'full' + น้ำหนักม้วนเศษ 'scrap' ไม่รวม 'waiting' = รอกรอ) ÷ Std Weight ของ Master (Gradegram + Size)
  //   รวมน้ำหนักต่อ Gradegram+Size ก่อน แล้วค่อยหาร  → ปัดทศนิยม 2 ตำแหน่ง (เหมือน Alert)
  const STOCK_STATUS_USED = ['full', 'scrap'];
  async function srcStock(W) {
    const map = new Map(), d = W.params.stockDate;
    if (d) {
      const std = new Map();   // Gradegram|Size → Std Weight (kg)
      (masterCache || []).forEach(m => {
        const w = Number(m.std_weight_kg);
        if (w > 0) std.set(fcKey(normalizeGrade(m.grade) + m.gram) + '|' + Number(m.size), w);
      });
      const rows = await fetchSafe(() => supabase.from('stock_balance').select('grade, width, kgs, roll_status')
        .eq('stock_date', d).in('roll_status', STOCK_STATUS_USED));
      const kgs = new Map();
      rows.forEach(r => addTo(kgs, fcKey(r.grade) + '|' + Number(r.width), Number(r.kgs) || 0));
      const noStd = [];
      kgs.forEach((kg, k) => {
        const w = std.get(k);
        if (!w) { noStd.push(k); return; }
        map.set(k, Math.round(kg / w * 100) / 100);
      });
      if (noStd.length) console.warn('Stock: ไม่พบ Std Weight ใน Master ของ', noStd.join(', '));
    }
    W.src.stock = map;
  }
  async function srcRecv(W) {
    const map = new Map(), d = W.params.recvDate;
    if (d) {
      if (typeof ensureReceiveFresh === 'function') await ensureReceiveFresh(d, { silent: true });   // เหมือนหน้า Purchase Summary (ดึงใหม่เมื่อ PO เปลี่ยน)
      const { data, error } = await supabase.rpc('get_receive_list', {
        p_date_from: d, p_date_to: d, p_grades: null, p_suppliers: null, p_fsc: 'all', p_remarks: null });
      if (error) toast('โหลดยอดรับม้วนไม่สำเร็จ: ' + error.message, 'err');
      (data || []).forEach(r => addTo(map, fcKey(fcRowGG(r)) + '|' + Number(r.size), Number(r.quantity) || 0));
    }
    W.src.recv = map;
  }
  async function srcResv(W) {                         // ตรรกะเดียวกับ loadReservations() ในหน้า Roll Reservations
    const map = new Map(), d = W.params.resvDate;
    if (d) {
      const nx = new Date(d + 'T00:00:00'); nx.setDate(nx.getDate() + 1);
      const nextStr = `${nx.getFullYear()}-${pad2(nx.getMonth() + 1)}-${pad2(nx.getDate())}`;
      const res = await fetchSafe(() => supabase.from('roll_reservations').select('*').lte('reservation_date', d));
      const logs = await fetchSafe(() => supabase.from('roll_reservation_logs').select('*')
        .eq('action_type', 'complete').lt('created_at', `${nextStr}T00:00:00+07:00`));
      const byId = new Map(res.map(r => [String(r.id), r]));
      const key = r => fcKey(fcRowGG(r)) + '|' + Number(r.size);
      res.forEach(r => addTo(map, key(r), Number(r.quantity) || 0));
      logs.forEach(l => { const p = byId.get(String(l.reservation_id)); if (p) addTo(map, key(p), Number(l.qty_change) || 0); });
    }
    // ไม่นำค่าติดลบมาแสดง/คำนวณ → ตัดทิ้ง (ถือเป็นไม่มียอดจอง)
    for (const [k, v] of Array.from(map.entries())) if (!(v > 0)) map.delete(k);
    W.src.resv = map;
  }
  async function srcEst(W) {                          // ข้อ 11: แถว 6 ของ Rev ล่าสุด (ที่บันทึกแล้ว) ของเดือนที่เลือก
    const map = new Map(), m = W.params.estMonth;
    W.src.estRev = null;
    if (m) {
      const { data: ords } = await supabase.from('forecast_orders').select('id, rev, status')
        .eq('month_year', m).eq('grade_group', W.o.grade_group).in('status', ['saved', 'approved'])
        .order('rev', { ascending: false }).limit(1);
      if (ords && ords[0]) {
        const rows = await fetchSafe(() => supabase.from('forecast_order_cells')
          .select('gradegram, size, est_before').eq('order_id', ords[0].id));
        rows.forEach(r => map.set(fcKey(r.gradegram) + '|' + Number(r.size), Number(r.est_before) || 0));
        W.src.estRev = ords[0].rev;
      }
    }
    W.src.est = map;
  }
  const LOADERS = { usage: srcUsage, level: srcLevel, stock: srcStock, recv: srcRecv, resv: srcResv, est: srcEst };

  // ═════════════ ใบประมาณการ (forecast_*) ═════════════
  async function fetchOrders(month) {
    const { data, error } = await supabase.from('forecast_orders').select('*').eq('month_year', month).order('rev');
    if (error) throw error;
    return data || [];
  }
  async function fetchOrderDetail(orderId) {
    const [tb, cells] = await Promise.all([
      supabase.from('forecast_order_tables').select('*').eq('order_id', orderId),
      fetchSafe(() => supabase.from('forecast_order_cells').select('*').eq('order_id', orderId))
    ]);
    if (tb.error) throw tb.error;
    return { tables: tb.data || [], cells };
  }
  const must = ({ data, error }) => { if (error) throw error; return data; };

  async function createOrders(month) { return must(await supabase.rpc('forecast_create_orders', { p_month: month })); }
  async function saveOrder(orderId, params, remark, tables, lock) {
    return must(await supabase.rpc('forecast_save_order', {
      p_order_id: orderId, p_params: params, p_remark: remark || null, p_tables: tables, p_lock: !!lock }));
  }
  async function unlockOrder(orderId, password, note) {
    return must(await supabase.rpc('forecast_unlock', { p_order_id: orderId, p_password: password, p_note: note }));
  }
  async function addRev(month, group) { return must(await supabase.rpc('forecast_add_rev', { p_month: month, p_group: group })); }
  async function attachDoc(orderId, month, group, rev, file) {
    const path = `${month}/${group}_Rev${pad2(rev)}_${Date.now()}.pdf`;
    const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: 'application/pdf', upsert: false });
    if (up.error) throw up.error;
    return must(await supabase.rpc('forecast_attach_doc', { p_order_id: orderId, p_path: path, p_name: file.name }));
  }
  async function docUrl(docPath) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(docPath, 300);
    if (error) throw error;
    return data.signedUrl;
  }
  async function hasPassword() { return !!must(await supabase.rpc('forecast_has_password')); }
  async function setPassword(oldPw, newPw) { return must(await supabase.rpc('forecast_set_password', { p_old: oldPw, p_new: newPw })); }

  window.FC = Object.assign(window.FC || {}, { toast, api: {
    emptySrc, LOADERS, fetchSnaps, fetchSavedMonths, fetchCustomers,
    latestUsageId, prevMonths, buildUsageSnap, deriveUsage, findCust,
    fetchOrders, fetchOrderDetail, createOrders, saveOrder, unlockOrder, addRev, attachDoc, docUrl,
    hasPassword, setPassword
  } });
})();
