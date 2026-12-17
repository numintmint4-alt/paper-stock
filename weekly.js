// ═══════════════════════════════════════════════════════════════
//  รายงานประจำสัปดาห์ (แผนกคลังลูกกระดาษ) — สร้างสไลด์จากข้อมูลในระบบ 2 ช่วงวันที่ + ส่งออก PPT
//  ช่วงที่ 1 = ก่อนหน้า (น้ำเงิน) · ช่วงที่ 2 = ปัจจุบัน (ส้ม)
//  ค่าเฉลี่ยต่อวัน = ยอดรวม ÷ จำนวนวันที่มีข้อมูล · ข้อมูลที่ไม่มีในระบบ (TG / กระดาษกาว / NCR) เจ้าหน้าที่กรอกเอง (ตาราง weekly_manual)
// ═══════════════════════════════════════════════════════════════
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const num = v => { const n = Number(v); return isNaN(n) ? 0 : n; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (n, d = 0) => (n == null || isNaN(n)) ? '-' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pad = n => String(n).padStart(2, '0');
  const MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const C1 = '#3a4dff', C1T = '#7db6ff', C2 = '#ffa21a', C2T = '#ffa933';   // น้ำเงิน=ก่อนหน้า ส้ม=ปัจจุบัน
  const KEY = 'weekly_state_v1';

  // ---------- วันที่ ----------
  const parts = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
  const addDays = (iso, n) => { const p = parts(iso), t = new Date(Date.UTC(p.y, p.m - 1, p.d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`; };
  const yy = y => String(y + 543).slice(2);
  function rangeLabel(a, b) {
    const x = parts(a), y = parts(b); if (!x || !y) return '';
    if (a === b) return `${x.d} ${MON[x.m - 1]} ${yy(x.y)}`;
    if (x.y === y.y && x.m === y.m) return `${x.d} – ${y.d} ${MON[y.m - 1]} ${yy(y.y)}`;
    if (x.y === y.y) return `${x.d} ${MON[x.m - 1]} – ${y.d} ${MON[y.m - 1]} ${yy(y.y)}`;
    return `${x.d} ${MON[x.m - 1]} ${yy(x.y)} – ${y.d} ${MON[y.m - 1]} ${yy(y.y)}`;
  }
  const dayLab = iso => { const p = parts(iso); return p ? `${p.d}/${p.m}` : ''; };
  function parseBuy(v) {
    const t = String(v == null ? '' : v).trim(); if (!t) return null;
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return { y: +m[1], m: +m[2] };
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) { let y = +m[3]; if (y > 2400) y -= 543; return { y, m: +m[2] }; }
    return null;
  }

  // ---------- สถานะ ----------
  const S = {
    no: '', p1: { from: '', to: '' }, p2: { from: '', to: '' }, D: null, man: { 1: {}, 2: {} }, slides: [], off: {}, cur: 0, thumbs: true, std: {}, busy: false
  };
  function saveState() { try { localStorage.setItem(KEY, JSON.stringify({ no: S.no, p1: S.p1, p2: S.p2, off: S.off })); } catch (e) { /* ไม่เป็นไร */ } }
  function loadState() {
    try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o) { S.no = o.no || ''; S.p1 = o.p1 || S.p1; S.p2 = o.p2 || S.p2; S.off = o.off || {}; } } catch (e) { /* ไม่เป็นไร */ }
    if (!S.p2.from) {   // ค่าเริ่มต้น: สัปดาห์ล่าสุดที่จบแล้ว (พฤ.–พ.)
      const t = new Date(), dow = t.getDay();            // 0=อา
      const back = ((dow - 3 + 7) % 7) || 7;            // ย้อนไปวันพุธล่าสุด (ก่อนวันนี้)
      const end = new Date(t.getFullYear(), t.getMonth(), t.getDate() - back);
      const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      S.p2 = { from: addDays(iso(end), -6), to: iso(end) }; S.p1 = { from: addDays(S.p2.from, -7), to: addDays(S.p2.from, -1) };
    }
  }

  // ---------- ดึงข้อมูล ----------
  async function lastStock(onOrBefore) {
    const { data, error } = await supabase.from('stock_balance').select('stock_date').lte('stock_date', onOrBefore).order('stock_date', { ascending: false }).limit(1);
    if (error) throw error; return data && data.length ? data[0].stock_date : null;
  }
  const snapCache = {};
  async function loadSnap(date) {
    if (!date) return { date: null, rows: [] };
    if (!snapCache[date]) snapCache[date] = await fetchAllRows(() => supabase.from('stock_balance').select('roll_status, kgs, buy_date, customer').eq('stock_date', date).in('roll_status', ['full', 'scrap', 'waiting']).order('id'));
    return { date, rows: snapCache[date] };
  }
  async function loadPeriod(p) {
    const { from, to } = p;
    const [recv, log, use, scrap, bSd, eSd] = await Promise.all([
      fetchAllRows(() => supabase.from('receive_rolls').select('rec_date, sn, kgs, supplier').gte('rec_date', from).lte('rec_date', to).order('rec_date').order('sn')),
      fetchAllRows(() => supabase.from('daily_log').select('log_date, section, item, sub, value_num').in('section', ['receive', 'waste', 'hours']).gte('log_date', from).lte('log_date', to).order('id')),
      fetchAllRows(() => supabase.from('usage_records_raw').select('usage_date, item_code, roll_ssn, kgs, used_kgs').eq('is_valid', true).gte('usage_date', from).lte('usage_date', to).order('id')),
      fetchAllRows(() => supabase.from('daily_scrap_trips').select('log_date, buyer, trips, bundles, weight_kg').gte('log_date', from).lte('log_date', to).order('id')),
      lastStock(addDays(from, -1)), lastStock(to)
    ]);
    const [sb, se] = await Promise.all([loadSnap(bSd), loadSnap(eSd)]);
    return { from, to, recv, log, use, scrap, sb, se };
  }
  async function loadManual(p) {
    const out = {};
    try {
      const { data, error } = await supabase.from('weekly_manual').select('key, val').eq('period_from', p.from).eq('period_to', p.to);
      if (error) throw error; (data || []).forEach(r => { out[r.key] = r.val || {}; });
    } catch (e) { out._err = e.message || String(e); }
    return out;
  }

  // ---------- คำนวณ ----------
  const distinct = arr => new Set(arr).size;
  function calc(P, man) {
    const r = { P, man };
    // รับเข้า
    const rolls = new Map(); P.recv.forEach(x => rolls.set(x.rec_date + '|' + x.sn, x));
    r.recv = { rolls: rolls.size, kg: [...rolls.values()].reduce((a, x) => a + num(x.kgs), 0), days: distinct([...rolls.values()].map(x => x.rec_date)), byDay: {}, bySup: {} };
    rolls.forEach(x => {
      const d = r.recv.byDay[x.rec_date] = r.recv.byDay[x.rec_date] || { n: 0, kg: 0 }; d.n++; d.kg += num(x.kgs);
      const s = String(x.supplier || 'อื่น ๆ').trim() || 'อื่น ๆ'; const o = r.recv.bySup[s] = r.recv.bySup[s] || { n: 0, kg: 0 }; o.n++; o.kg += num(x.kgs);
    });
    const tr = P.log.filter(x => x.section === 'receive' && num(x.value_num) > 0);
    r.trips = { n: tr.reduce((a, x) => a + num(x.value_num), 0), days: distinct(tr.map(x => x.log_date)), byDay: {}, bySup: {} };
    tr.forEach(x => { r.trips.byDay[x.log_date] = (r.trips.byDay[x.log_date] || 0) + num(x.value_num); r.trips.bySup[x.item] = (r.trips.bySup[x.item] || 0) + num(x.value_num); });
    // ใช้ม้วน (เต็ม/เศษ แยกด้วยน้ำหนักก่อนเบิก ≥ 97% ของน้ำหนักมาตรฐาน)
    const u = { full: { ids: new Set(), kg: 0 }, scrap: { ids: new Set(), kg: 0 }, kg: 0, days: new Set(), byDay: {}, unknownStd: 0 };
    P.use.forEach(x => {
      const std = S.std[x.item_code] || 0, kgs = num(x.kgs), used = num(x.used_kgs);
      if (!std) u.unknownStd++;
      const k = (std && kgs >= std * 0.97) ? 'full' : 'scrap';
      u[k].ids.add(x.roll_ssn + '|' + x.usage_date); u[k].kg += used; u.kg += used; u.days.add(x.usage_date);
      const d = u.byDay[x.usage_date] = u.byDay[x.usage_date] || { f: new Set(), s: new Set(), kg: 0 }; d[k === 'full' ? 'f' : 's'].add(x.roll_ssn); d.kg += used;
    });
    r.use = { fullN: u.full.ids.size, fullKg: u.full.kg, scrapN: u.scrap.ids.size, scrapKg: u.scrap.kg, kg: u.kg, days: u.days.size, byDay: u.byDay, unknownStd: u.unknownStd };
    // ส่งเศษ
    const sc = P.scrap; r.scrap = { bundles: sc.reduce((a, x) => a + num(x.bundles), 0), kg: sc.reduce((a, x) => a + num(x.weight_kg), 0), trips: sc.reduce((a, x) => a + (num(x.trips) || 1), 0), rows: sc, byBuyer: {}, byDay: {} };
    sc.forEach(x => { const b = x.buyer || 'อื่น ๆ'; const o = r.scrap.byBuyer[b] = r.scrap.byBuyer[b] || { bd: 0, kg: 0 }; o.bd += num(x.bundles); o.kg += num(x.weight_kg); r.scrap.byDay[x.log_date] = (r.scrap.byDay[x.log_date] || 0) + num(x.weight_kg); });
    // กระดาษฉีกขาด (กก. → ตัน)
    const w = { inb: 0, w13: 0, w4: 0, cut: 0, core: 0, byDay: {}, byDayW13: {} };
    P.log.filter(x => x.section === 'waste').forEach(x => {
      if (w[x.item] === undefined || typeof w[x.item] !== 'number') return;
      const v = num(x.value_num); w[x.item] += v; const d = w.byDay[x.log_date] = w.byDay[x.log_date] || {}; d[x.item] = (d[x.item] || 0) + v;
      if (x.item === 'w13') w.byDayW13[x.log_date] = (w.byDayW13[x.log_date] || 0) + v;
    });
    w.total = w.inb + w.w13 + w.w4 + w.cut + w.core; r.waste = w;
    // คงคลัง (วันสุดท้ายของช่วง)
    const stat = rows => { const o = { full: 0, fullKg: 0, scrap: 0, scrapKg: 0, wait: 0 }; rows.forEach(x => { if (x.roll_status === 'full') { o.full++; o.fullKg += num(x.kgs); } else if (x.roll_status === 'scrap') { o.scrap++; o.scrapKg += num(x.kgs); } else o.wait++; }); return o; };
    r.stock = Object.assign(stat(P.se.rows), { date: P.se.date });
    // ม้วนเต็ม : ใช้ = ต้นงวด − คงเหลือ (แยกม้วนทั่วไป/ม้วนลูกค้า ตามครึ่งปีที่ซื้อ) — ตรรกะเดียวกับหน้า "ติดตามม้วนไม่เคลื่อนไหว"
    const isCust = x => { const c = String(x.customer == null ? '' : x.customer).trim(); return c !== '' && c !== '-' && c !== '0'; };
    const grp = {};
    const put = (rows, f) => rows.forEach(x => {
      if (x.roll_status !== 'full') return; const b = parseBuy(x.buy_date); if (!b) return;
      const key = b.y + '-' + (b.m <= 6 ? 1 : 2), g = grp[key] = grp[key] || { y: b.y, h: b.m <= 6 ? 1 : 2, gen: { b: 0, e: 0 }, cust: { b: 0, e: 0 } };
      g[isCust(x) ? 'cust' : 'gen'][f]++;
    });
    put(P.sb.rows, 'b'); put(P.se.rows, 'e'); r.idle = grp; r.idleBegin = P.sb.date;
    // ชั่วโมง
    const h = { work: 0, otP: 0, otS: 0, byDay: {} };
    P.log.filter(x => x.section === 'hours').forEach(x => {
      const v = num(x.value_num), d = h.byDay[x.log_date] = h.byDay[x.log_date] || { w: 0, p: 0, s: 0 };
      if (x.sub === 'work') { h.work += v; d.w += v; } else if (x.sub === 'ots') { h.otS += v; d.s += v; } else if (/^ot\d*$/.test(x.sub)) { h.otP += v; d.p += v; }
    });
    h.ot = h.otP + h.otS; r.hours = h; return r;
  }

  // ---------- สร้างสไลด์ (โครงข้อมูลกลาง ใช้ทั้งหน้าจอและ PPT) ----------
  const avg = (a, d) => d > 0 ? a / d : 0;
  const pct = (a, b) => b > 0 ? a / b * 100 : 0;
  const dash = '-';
  function dayCats(a, b, mapA, mapB) {   // เรียงตามลำดับวัน (วันที่ 1..n ของแต่ละช่วง)
    const da = Object.keys(mapA).sort(), db = Object.keys(mapB).sort(), n = Math.max(da.length, db.length);
    const cats = [], s1 = [], s2 = [];
    for (let i = 0; i < n; i++) { cats.push(`วันที่ ${i + 1}`); s1.push(da[i] ? mapA[da[i]] : null); s2.push(db[i] ? mapB[db[i]] : null); }
    return { cats, s1, s2 };
  }
  function build() {
    const A = S.D[1], B = S.D[2], M1 = S.man[1], M2 = S.man[2];
    const L1 = rangeLabel(S.p1.from, S.p1.to), L2 = rangeLabel(S.p2.from, S.p2.to);
    const per = (f, d = 0) => [fmt(f(A), d), fmt(f(B), d)];
    const rowPair = (cells1, cells2) => [{ lab: L1, dot: 1, vals: cells1.map(t => ({ t, c: 1 })) }, { lab: L2, dot: 2, vals: cells2.map(t => ({ t, c: 2 })) }];
    const sl = [];
    sl.push({ id: 'cover', name: 'หน้าปก', kind: 'cover' });
    // 02 รับเข้า
    {
      const cs = dayCats(A, B, Object.fromEntries(Object.entries(A.recv.byDay).map(([k, v]) => [k, v.n])), Object.fromEntries(Object.entries(B.recv.byDay).map(([k, v]) => [k, v.n])));
      sl.push({
        id: 'recv', name: 'การรับเข้าม้วนกระดาษ', t1: 'การรับเข้า', t2: 'ม้วนกระดาษ',
        kpis: [{ l: 'จำนวนม้วนรับเข้า', v: fmt(B.recv.rolls), u: 'ม้วน', pv: fmt(A.recv.rolls) }, { l: 'น้ำหนักรับเข้า', v: fmt(B.recv.kg / 1000, 3), u: 'ตัน', pv: fmt(A.recv.kg / 1000, 3) }, { l: 'เที่ยวรถรวม', v: fmt(B.trips.n), u: 'เที่ยว', pv: fmt(A.trips.n) }],
        table: { groups: [['จำนวนรับเข้า', 3], ['เที่ยวรถ', 2]], cols: ['ม้วน', 'ตัน', 'เฉลี่ย/วัน (ม้วน)', 'รวม (เที่ยว)', 'เฉลี่ย/วัน'], rows: rowPair(
          [fmt(A.recv.rolls), fmt(A.recv.kg / 1000, 3), fmt(avg(A.recv.rolls, A.recv.days)), fmt(A.trips.n), fmt(avg(A.trips.n, A.trips.days))],
          [fmt(B.recv.rolls), fmt(B.recv.kg / 1000, 3), fmt(avg(B.recv.rolls, B.recv.days)), fmt(B.trips.n), fmt(avg(B.trips.n, B.trips.days))]) },
        chart: { title: 'จำนวนม้วนรับเข้าแต่ละวัน (ม้วน)', cats: cs.cats, s1: cs.s1, s2: cs.s2, d: 0 }, drawer: 'recv'
      });
    }
    // 03 ใช้ม้วน
    sl.push({
      id: 'use', name: 'การใช้ม้วนกระดาษ', t1: 'การใช้', t2: 'ม้วนกระดาษ',
      kpis: [{ l: 'ม้วนเต็ม', v: fmt(B.use.fullN), u: 'ม้วน', pv: fmt(A.use.fullN) }, { l: 'ม้วนเศษ', v: fmt(B.use.scrapN), u: 'ม้วน', pv: fmt(A.use.scrapN) }, { l: 'น้ำหนักที่ใช้รวม', v: fmt(B.use.kg / 1000, 3), u: 'ตัน', pv: fmt(A.use.kg / 1000, 3) }],
      table: { groups: [['ม้วนเต็ม', 3], ['ม้วนเศษ', 3]], cols: ['ม้วน', 'ตัน', 'เฉลี่ย/วัน', 'ม้วน', 'ตัน', 'เฉลี่ย/วัน'], rows: rowPair(
        [fmt(A.use.fullN), fmt(A.use.fullKg / 1000, 3), fmt(avg(A.use.fullN, A.use.days)), fmt(A.use.scrapN), fmt(A.use.scrapKg / 1000, 3), fmt(avg(A.use.scrapN, A.use.days))],
        [fmt(B.use.fullN), fmt(B.use.fullKg / 1000, 3), fmt(avg(B.use.fullN, B.use.days)), fmt(B.use.scrapN), fmt(B.use.scrapKg / 1000, 3), fmt(avg(B.use.scrapN, B.use.days))]) },
      chart: { title: 'จำนวนม้วนที่ใช้ (ม้วน)', cats: ['ม้วนเต็ม', 'ม้วนเศษ'], s1: [A.use.fullN, A.use.scrapN], s2: [B.use.fullN, B.use.scrapN], d: 0 }, drawer: 'use'
    });
    // 04 ส่งเศษอัด
    {
      const ab = A.scrap.bundles, bb = B.scrap.bundles, cs = dayCats(A, B, Object.fromEntries(Object.entries(A.scrap.byDay).map(([k, v]) => [k, v / 1000])), Object.fromEntries(Object.entries(B.scrap.byDay).map(([k, v]) => [k, v / 1000])));
      sl.push({
        id: 'scrap', name: 'การส่งเศษอัด', t1: 'การส่ง', t2: 'เศษอัด',
        kpis: [{ l: 'จำนวนมัด', v: fmt(bb), u: 'มัด', pv: fmt(ab) }, { l: 'น้ำหนักรวม', v: fmt(B.scrap.kg / 1000, 3), u: 'ตัน', pv: fmt(A.scrap.kg / 1000, 3) }, { l: 'เฉลี่ยต่อมัด', v: fmt(avg(B.scrap.kg / 1000, bb), 3), u: 'ตัน/มัด', pv: fmt(avg(A.scrap.kg / 1000, ab), 3) }],
        table: { groups: [['ส่งเศษอัด (MKP + EKP)', 3]], cols: ['มัด', 'ตัน', 'เฉลี่ยตัน/มัด'], rows: rowPair([fmt(ab), fmt(A.scrap.kg / 1000, 3), fmt(avg(A.scrap.kg / 1000, ab), 3)], [fmt(bb), fmt(B.scrap.kg / 1000, 3), fmt(avg(B.scrap.kg / 1000, bb), 3)]) },
        chart: { title: 'น้ำหนักส่งเศษอัดแต่ละวัน (ตัน)', cats: cs.cats, s1: cs.s1, s2: cs.s2, d: 3 }, drawer: 'scrap'
      });
    }
    // 05 ฉีกขาด
    {
      const t = x => x / 1000, a = A.waste, b = B.waste;
      sl.push({
        id: 'waste', name: 'กระดาษฉีกขาด', t1: 'กระดาษ', t2: 'ฉีกขาด',
        kpis: [{ l: 'ฉีกขาดรวม', v: fmt(t(b.total), 3), u: 'ตัน', pv: fmt(t(a.total), 3) }, { l: '1–3 ชั้น', v: fmt(t(b.w13), 3), u: 'ตัน', pv: fmt(t(a.w13), 3) }, { l: 'โคนแกน', v: fmt(t(b.core), 3), u: 'ตัน', pv: fmt(t(a.core), 3) }],
        table: { groups: [['กระดาษฉีกขาด (ตัน)', 6]], cols: ['ขาเข้า', '1–3 ชั้น', 'เกิน 3 ชั้น', 'เครื่องกรอ', 'โคนแกน', 'รวม'], rows: rowPair(
          [a.inb, a.w13, a.w4, a.cut, a.core, a.total].map(v => fmt(t(v), 3)), [b.inb, b.w13, b.w4, b.cut, b.core, b.total].map(v => fmt(t(v), 3))) },
        chart: { title: 'กระดาษฉีกขาดแยกประเภท (ตัน)', cats: ['ขาเข้า', '1–3 ชั้น', 'เกิน 3 ชั้น', 'เครื่องกรอ', 'โคนแกน'], s1: [a.inb, a.w13, a.w4, a.cut, a.core].map(t), s2: [b.inb, b.w13, b.w4, b.cut, b.core].map(t), d: 3 }, drawer: 'waste'
      });
      // 06
      const ua = A.use.kg / 1000, ub = B.use.kg / 1000, cs = dayCats(A, B, Object.fromEntries(Object.entries(a.byDayW13).map(([k, v]) => [k, v / 1000])), Object.fromEntries(Object.entries(b.byDayW13).map(([k, v]) => [k, v / 1000])));
      sl.push({
        id: 'ratio', name: 'ฉีกขาด 1–3 ชั้น เทียบน.น.เบิกผลิต', t1: 'ฉีกขาด 1–3 ชั้น', t2: 'เทียบ น.น.เบิกผลิต',
        kpis: [{ l: 'น.น.เบิกผลิต', v: fmt(ub, 3), u: 'ตัน', pv: fmt(ua, 3) }, { l: 'ฉีกขาด 1–3 ชั้น', v: fmt(t(b.w13), 3), u: 'ตัน', pv: fmt(t(a.w13), 3) }, { l: 'คิดเป็น', v: fmt(pct(t(b.w13), ub), 2), u: '%', pv: fmt(pct(t(a.w13), ua), 2) + '%' }],
        table: { groups: [['เทียบน้ำหนักเบิกผลิต', 3]], cols: ['น.น.เบิกผลิต (ตัน)', '1–3 ชั้น (ตัน)', '% ฉีกขาด'], rows: rowPair([fmt(ua, 3), fmt(t(a.w13), 3), fmt(pct(t(a.w13), ua), 2) + '%'], [fmt(ub, 3), fmt(t(b.w13), 3), fmt(pct(t(b.w13), ub), 2) + '%']) },
        chart: { title: 'ฉีกขาด 1–3 ชั้น แต่ละวัน (ตัน)', cats: cs.cats, s1: cs.s1, s2: cs.s2, d: 3 }, drawer: 'waste'
      });
    }
    // 07 คงคลัง
    {
      const a = A.stock, b = B.stock;
      sl.push({
        id: 'stock', name: 'กระดาษคงคลัง', t1: 'กระดาษ', t2: 'คงคลัง',
        kpis: [{ l: 'ม้วนเต็มคงคลัง', v: fmt(b.full), u: 'ม้วน', pv: fmt(a.full) }, { l: 'ม้วนเศษคงคลัง', v: fmt(b.scrap), u: 'ม้วน', pv: fmt(a.scrap) }, { l: 'น้ำหนักรวม', v: fmt((b.fullKg + b.scrapKg) / 1000, 3), u: 'ตัน', pv: fmt((a.fullKg + a.scrapKg) / 1000, 3) }],
        table: { groups: [['ม้วนเต็ม', 2], ['ม้วนเศษ', 2]], cols: ['ม้วน', 'ตัน', 'ม้วน', 'ตัน'], rows: rowPair([fmt(a.full), fmt(a.fullKg / 1000, 3), fmt(a.scrap), fmt(a.scrapKg / 1000, 3)], [fmt(b.full), fmt(b.fullKg / 1000, 3), fmt(b.scrap), fmt(b.scrapKg / 1000, 3)]) },
        chart: { title: 'น้ำหนักคงคลัง (ตัน)', cats: ['ม้วนเต็ม', 'ม้วนเศษ'], s1: [a.fullKg / 1000, a.scrapKg / 1000], s2: [b.fullKg / 1000, b.scrapKg / 1000], d: 3 }, drawer: 'stock', note: a.date || b.date ? `ยอดคงคลัง ณ วันที่ ${a.date ? rangeLabel(a.date, a.date) : '-'} / ${b.date ? rangeLabel(b.date, b.date) : '-'}` : ''
      });
    }
    // 08 TG (กรอกเอง)
    {
      const g = (m, k) => m.tg && m.tg[k] !== undefined && m.tg[k] !== '' ? num(m.tg[k]) : null, f = v => v == null ? dash : fmt(v);
      const ks = ['recv', 'used', 'stock'], a = ks.map(k => g(M1, k)), b = ks.map(k => g(M2, k));
      sl.push({
        id: 'tg', name: 'กระดาษรวมเกรด TG', t1: 'กระดาษรวม', t2: 'เกรด TG', manual: true,
        kpis: [{ l: 'รับเข้า', v: f(b[0]), u: 'ม้วน', pv: f(a[0]) }, { l: 'ใช้ไป', v: f(b[1]), u: 'ม้วน', pv: f(a[1]) }, { l: 'คงคลัง', v: f(b[2]), u: 'ม้วน', pv: f(a[2]) }],
        table: { groups: [['กระดาษรวมเกรด TG (ม้วน)', 3]], cols: ['รับเข้า', 'ใช้ไป', 'คงคลัง'], rows: rowPair(a.map(f), b.map(f)) },
        chart: { title: 'กระดาษรวมเกรด TG (ม้วน)', cats: ['รับเข้า', 'ใช้ไป', 'คงคลัง'], s1: a, s2: b, d: 0 }, drawer: 'manual'
      });
    }
    // 09 กระดาษกาว 1 หน้า + ม้วนรอกรอ
    {
      const g = (m, k) => m.glue && m.glue[k] !== undefined && m.glue[k] !== '' ? num(m.glue[k]) : null, f = v => v == null ? dash : fmt(v);
      const wA = A.stock.wait > 0 ? A.stock.wait : g(M1, 'wait'), wB = B.stock.wait > 0 ? B.stock.wait : g(M2, 'wait');
      const a = [g(M1, 'u15'), g(M1, 'u2'), wA], b = [g(M2, 'u15'), g(M2, 'u2'), wB];
      sl.push({
        id: 'glue', name: 'กระดาษกาว 1 หน้า', t1: 'กระดาษกาว', t2: '1 หน้า', manual: true,
        kpis: [{ l: 'ใช้ ขนาด 1.5"', v: f(b[0]), u: 'ม้วน', pv: f(a[0]) }, { l: 'ใช้ ขนาด 2"', v: f(b[1]), u: 'ม้วน', pv: f(a[1]) }, { l: 'ม้วนรอกรอคงคลัง', v: f(b[2]), u: 'ม้วน', pv: f(a[2]) }],
        table: { groups: [['กระดาษกาว 1 หน้า (ม้วน)', 2], ['ม้วนรอกรอ', 1]], cols: ['ใช้ 1.5"', 'ใช้ 2"', 'คงคลัง'], rows: rowPair(a.map(f), b.map(f)) },
        chart: { title: 'การใช้กระดาษกาว 1 หน้า (ม้วน)', cats: ['1.5"', '2"'], s1: [a[0], a[1]], s2: [b[0], b[1]], d: 0 }, drawer: 'manual'
      });
    }
    // 10 NCR
    {
      const g = (m, k) => m.ncr && m.ncr[k] !== undefined && m.ncr[k] !== '' ? num(m.ncr[k]) : null, f = v => v == null ? dash : fmt(v);
      const sum = (m, ks) => ks.every(k => g(m, k) == null) ? null : ks.reduce((x, k) => x + (g(m, k) || 0), 0);
      const tot = m => { const a = sum(m, ['inq', 'insp']), b = sum(m, ['sheet', 'ink', 'oth']); return a == null && b == null ? null : (a || 0) + (b || 0); };
      const cell = m => [g(m, 'inq'), g(m, 'insp'), sum(m, ['inq', 'insp']), g(m, 'sheet'), g(m, 'ink'), g(m, 'oth'), sum(m, ['sheet', 'ink', 'oth']), tot(m)].map(f);
      sl.push({
        id: 'ncr', name: 'NCR', t1: 'NCR', t2: 'ใบแจ้งข้อบกพร่อง', manual: true,
        kpis: [{ l: 'NCR ขาเข้า', v: f(sum(M2, ['inq', 'insp'])), u: 'ใบ', pv: f(sum(M1, ['inq', 'insp'])) }, { l: 'NCR ระหว่างกระบวนการ', v: f(sum(M2, ['sheet', 'ink', 'oth'])), u: 'ใบ', pv: f(sum(M1, ['sheet', 'ink', 'oth'])) }, { l: 'รวม', v: f(tot(M2)), u: 'ใบ', pv: f(tot(M1)) }],
        table: { groups: [['ขาเข้า', 3], ['ระหว่างกระบวนการ', 4], ['', 1]], cols: ['QC', 'ตรวจรับ', 'รวม', 'ผลิตแผ่น', 'ไม่รับหมึก', 'อื่น ๆ', 'รวม', 'รวมทั้งหมด'], rows: rowPair(cell(M1), cell(M2)), small: true },
        chart: { title: 'NCR รวม (ใบ)', cats: ['ขาเข้า', 'ระหว่างกระบวนการ', 'รวมทั้งหมด'], s1: [sum(M1, ['inq', 'insp']), sum(M1, ['sheet', 'ink', 'oth']), tot(M1)], s2: [sum(M2, ['inq', 'insp']), sum(M2, ['sheet', 'ink', 'oth']), tot(M2)], d: 0 },
        text: [{ c: 1, t: (M1.ncr && M1.ncr.note) || '' }, { c: 2, t: (M2.ncr && M2.ncr.note) || '' }], drawer: 'manual'
      });
    }
    // 11 ม้วนเต็มคงคลัง (ตรรกะเดียวกับติดตามม้วนไม่เคลื่อนไหว)
    {
      const keys = [...new Set([...Object.keys(A.idle), ...Object.keys(B.idle)])].sort().reverse().slice(0, 4).reverse();
      const rows = []; const HALF = { 1: 'ม.ค.–มิ.ย.', 2: 'ก.ค.–ธ.ค.' };
      const get = (R, k, c) => (R.idle[k] && R.idle[k][c]) || { b: 0, e: 0 };
      let tA = { gen: 0, cust: 0 }, tB = { gen: 0, cust: 0 };
      keys.forEach(k => {
        const [y, h] = k.split('-').map(Number);
        [['gen', 'ม้วนทั่วไป'], ['cust', 'ม้วนลูกค้า']].forEach(([c, n]) => {
          const x = get(A, k, c), z = get(B, k, c); tA[c] += x.e; tB[c] += z.e;
          rows.push({ lab: `${n} ${HALF[h]} ${y + 543}`, vals: [{ t: fmt(x.b - x.e), c: 1 }, { t: fmt(x.e), c: 1 }, { t: fmt(z.b - z.e), c: 2 }, { t: fmt(z.e), c: 2 }] });
        });
      });
      sl.push({
        id: 'idle', name: 'คงคลังม้วนเต็ม', t1: 'คงคลัง', t2: 'ม้วนเต็ม',
        kpis: [{ l: 'ม้วนทั่วไปคงเหลือ', v: fmt(tB.gen), u: 'ม้วน', pv: fmt(tA.gen) }, { l: 'ม้วนลูกค้าคงเหลือ', v: fmt(tB.cust), u: 'ม้วน', pv: fmt(tA.cust) }, { l: 'รวมคงเหลือ', v: fmt(tB.gen + tB.cust), u: 'ม้วน', pv: fmt(tA.gen + tA.cust) }],
        table: { groups: [['', 1], ['ช่วงก่อนหน้า', 2], ['ช่วงปัจจุบัน', 2]], cols: ['กลุ่ม', 'ใช้', 'คงเหลือ', 'ใช้', 'คงเหลือ'], rows, small: true, firstCol: true },
        chart: { title: 'ม้วนเต็มคงเหลือ (ม้วน)', cats: ['ม้วนทั่วไป', 'ม้วนลูกค้า'], s1: [tA.gen, tA.cust], s2: [tB.gen, tB.cust], d: 0 }, drawer: 'idle'
      });
    }
    // 12 ล่วงเวลา
    {
      const a = A.hours, b = B.hours, ua = A.use.kg / 1000, ub = B.use.kg / 1000, p = (x, w) => fmt(pct(x, w), 2) + '%';
      sl.push({
        id: 'ot', name: 'ชั่วโมงล่วงเวลา', t1: 'ชั่วโมง', t2: 'ล่วงเวลา (OT)',
        kpis: [{ l: 'OT รวม', v: fmt(b.ot, 1), u: 'ชม.', pv: fmt(a.ot, 1) }, { l: 'OT ส่วนผลิต', v: fmt(b.otP, 1), u: 'ชม.', pv: fmt(a.otP, 1) }, { l: 'OT ส่วนสนับสนุน', v: fmt(b.otS, 1), u: 'ชม.', pv: fmt(a.otS, 1) }],
        table: { groups: [['', 1], ['ชั่วโมงปกติ', 1], ['OT รวม', 2], ['OT ส่วนผลิต', 2], ['OT ส่วนสนับสนุน', 2]], cols: ['ยอดใช้ (ตัน)', 'ชม.', 'ชม.', '%', 'ชม.', '%', 'ชม.', '%'], rows: rowPair(
          [fmt(ua, 3), fmt(a.work, 1), fmt(a.ot, 1), p(a.ot, a.work), fmt(a.otP, 1), p(a.otP, a.work), fmt(a.otS, 1), p(a.otS, a.work)],
          [fmt(ub, 3), fmt(b.work, 1), fmt(b.ot, 1), p(b.ot, b.work), fmt(b.otP, 1), p(b.otP, b.work), fmt(b.otS, 1), p(b.otS, b.work)]), small: true },
        chart: { title: 'ชั่วโมงล่วงเวลา (ชม.)', cats: ['OT รวม', 'OT ส่วนผลิต', 'OT ส่วนสนับสนุน'], s1: [a.ot, a.otP, a.otS], s2: [b.ot, b.otP, b.otS], d: 1 }, drawer: 'ot'
      });
    }
    sl.push({ id: 'thanks', name: 'ขอบคุณ', kind: 'thanks' });
    sl.forEach((s, i) => { s.n = i + 1; });
    S.slides = sl; S.L1 = L1; S.L2 = L2; return sl;
  }

  // ---------- ข้อมูลที่นำมาสรุป (drawer) ----------
  function tbl(head, rows) { return `<table class="wk-dt"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ''}>${c == null ? '' : esc(c)}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}" class="e">ไม่มีข้อมูลในช่วงนี้</td></tr>`}</tbody></table>`; }
  function drawerTabs(kind) {
    const A = S.D[1], B = S.D[2], both = fn => [1, 2].map(i => `<h4 class="p${i}"><i></i>${i === 1 ? 'ก่อนหน้า' : 'ปัจจุบัน'} · ${esc(i === 1 ? S.L1 : S.L2)}</h4>` + fn(S.D[i])).join('');
    const days = o => Object.keys(o).sort();
    const T = [];
    if (kind === 'recv') {
      T.push(['รายวัน', both(R => tbl(['วันที่', 'ม้วน', 'ตัน', 'เที่ยวรถ'], days({ ...R.recv.byDay, ...R.trips.byDay }).map(d => [dayLab(d), fmt((R.recv.byDay[d] || {}).n || 0), fmt(((R.recv.byDay[d] || {}).kg || 0) / 1000, 3), fmt(R.trips.byDay[d] || 0)])))]);
      T.push(['รายผู้ขาย', both(R => tbl(['ผู้ขาย', 'ม้วน', 'ตัน', 'เที่ยวรถ'], [...new Set([...Object.keys(R.recv.bySup), ...Object.keys(R.trips.bySup)])].sort().map(s => [s, fmt((R.recv.bySup[s] || {}).n || 0), fmt(((R.recv.bySup[s] || {}).kg || 0) / 1000, 3), fmt(R.trips.bySup[s] || 0)]))) ]);
    } else if (kind === 'use') {
      T.push(['รายวัน', both(R => tbl(['วันที่', 'ม้วนเต็ม', 'ม้วนเศษ', 'ตัน'], days(R.use.byDay).map(d => [dayLab(d), fmt(R.use.byDay[d].f.size), fmt(R.use.byDay[d].s.size), fmt(R.use.byDay[d].kg / 1000, 3)])))]);
      T.push(['วิธีแยก', `<p class="wk-note">ม้วนเต็ม = น้ำหนักก่อนเบิก ≥ 97% ของน้ำหนักมาตรฐานในรหัสม้วน (Data Master) · นอกนั้น = ม้วนเศษ · น้ำหนักที่ใช้ = used_kgs (เฉพาะรายการที่ is_valid) · เฉลี่ยต่อวัน = ยอดรวม ÷ จำนวนวันที่มีข้อมูล<br>รายการที่หาน้ำหนักมาตรฐานไม่พบ (นับเป็นม้วนเศษ): ช่วงก่อนหน้า ${fmt(A.use.unknownStd)} · ช่วงปัจจุบัน ${fmt(B.use.unknownStd)} รายการ</p>`]);
    } else if (kind === 'scrap') {
      T.push(['รายการ', both(R => tbl(['วันที่', 'ผู้ซื้อ', 'เที่ยว', 'มัด', 'กก.'], R.scrap.rows.map(x => [dayLab(x.log_date), x.buyer, fmt(num(x.trips) || 1), fmt(x.bundles), fmt(x.weight_kg, 1)])))]);
      T.push(['รายผู้ซื้อ', both(R => tbl(['ผู้ซื้อ', 'มัด', 'ตัน'], Object.keys(R.scrap.byBuyer).map(b => [b, fmt(R.scrap.byBuyer[b].bd), fmt(R.scrap.byBuyer[b].kg / 1000, 3)])))]);
    } else if (kind === 'waste') {
      T.push(['รายวัน (กก.)', both(R => tbl(['วันที่', 'ขาเข้า', '1–3 ชั้น', 'เกิน 3', 'เครื่องกรอ', 'โคนแกน'], days(R.waste.byDay).map(d => { const o = R.waste.byDay[d]; return [dayLab(d), ...['inb', 'w13', 'w4', 'cut', 'core'].map(k => fmt(o[k] || 0, 1))]; })))]);
    } else if (kind === 'stock') {
      T.push(['คงคลัง', both(R => tbl(['รายการ', 'ม้วน', 'ตัน'], [['ม้วนเต็ม', fmt(R.stock.full), fmt(R.stock.fullKg / 1000, 3)], ['ม้วนเศษ', fmt(R.stock.scrap), fmt(R.stock.scrapKg / 1000, 3)], ['ม้วนรอกรอ', fmt(R.stock.wait), '-'], ['ข้อมูลของวันที่', R.stock.date ? rangeLabel(R.stock.date, R.stock.date) : 'ไม่พบ', '']]))]);
    } else if (kind === 'idle') {
      T.push(['วิธีคำนวณ', `<p class="wk-note">ตรรกะเดียวกับหน้า "ติดตามม้วนไม่เคลื่อนไหว" แต่ใช้ช่วงที่เลือก: ต้นงวด = Stock วันสุดท้ายก่อนเริ่มช่วง (ก่อนหน้า ${A.P.sb.date ? rangeLabel(A.P.sb.date, A.P.sb.date) : 'ไม่พบ'} · ปัจจุบัน ${B.P.sb.date ? rangeLabel(B.P.sb.date, B.P.sb.date) : 'ไม่พบ'}) · คงเหลือ = Stock วันสุดท้ายของช่วง · ใช้ = ต้นงวด − คงเหลือ · เฉพาะม้วนเต็ม แยกม้วนลูกค้า/ม้วนทั่วไป ตามครึ่งปีที่ซื้อ</p>`]);
    } else if (kind === 'ot') {
      T.push(['รายวัน (ชม.)', both(R => tbl(['วันที่', 'ปกติ', 'OT ผลิต', 'OT สนับสนุน'], days(R.hours.byDay).map(d => [dayLab(d), fmt(R.hours.byDay[d].w, 1), fmt(R.hours.byDay[d].p, 1), fmt(R.hours.byDay[d].s, 1)])))]);
      T.push(['วิธีคำนวณ', `<p class="wk-note">OT ส่วนผลิต = OT ปกติ + OT1–4 · OT ส่วนสนับสนุน = OT สนับสนุน · % = OT ÷ ชั่วโมงปกติ · ยอดใช้ (ตัน) = น้ำหนักที่ใช้รวมจากระบบ (รวมม้วนเต็ม+เศษ) อาจต่างจากตัวเลขที่เคยพิมพ์ในรายงานเดิมเล็กน้อย</p>`]);
    } else {
      T.push(['ข้อมูลที่กรอก', `<p class="wk-note">ข้อมูลหน้านี้ไม่มีในระบบ — กรอกจากปุ่ม "กรอกข้อมูลที่ไม่มีในระบบ" ด้านบน (ม้วนรอกรอคงคลังใช้ข้อมูลระบบก่อน ถ้าไม่มีจึงใช้ที่กรอก)</p>` + (S.man[1]._err ? `<p class="wk-err">โหลดข้อมูลที่กรอกไม่สำเร็จ: ${esc(S.man[1]._err)} (ยังไม่ได้รัน weekly.sql?)</p>` : '')]);
    }
    return T;
  }

  // ---------- วาดสไลด์ ----------
  let gid = 0;
  function chartSvg(c) {
    const W = 620, H = 330, L = 12, R = 12, T = 12, B = 36, n = c.cats.length, id = 'g' + (++gid), room = 78;
    const vals = [...c.s1, ...c.s2].filter(v => v != null); const mx = Math.max(...vals, 0) || 1;
    const pw = W - L - R, ph = H - T - B, slot = pw / n, bw = Math.min(36, slot * .17 + 8), y = v => T + ph - v / mx * (ph - room);
    let g = `<defs><linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4dff"/><stop offset="1" stop-color="#1a1ad8" stop-opacity=".05"/></linearGradient><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffa21a"/><stop offset="1" stop-color="#ff5f00" stop-opacity=".22"/></linearGradient></defs>`;
    for (let i = 0; i <= 3; i++) { const yy = T + room + (ph - room) / 3 * i; g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#ffffff22"/>`; }
    c.cats.forEach((cat, i) => {
      const cx = L + slot * (i + .5), a = c.s1[i], b = c.s2[i], gap = 4;
      const bar = (v, x, f, cap, tc) => v == null ? '' : `<rect x="${x}" y="${y(v)}" width="${bw}" height="${Math.max(2, T + ph - y(v))}" rx="3" fill="url(#${id}${f})"/><rect x="${x}" y="${y(v)}" width="${bw}" height="3" rx="1.5" fill="${cap}"/><text transform="translate(${x + bw / 2 + 5},${y(v) - 8}) rotate(-90)" font-size="16" font-weight="800" fill="${tc}">${fmt(v, c.d)}</text>`;
      g += bar(a, cx - bw - gap / 2, 'a', '#5f73ff', C1T) + bar(b, cx + gap / 2, 'b', C2, C2T);
      g += `<text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="${n > 5 ? 14 : 15}" font-weight="800" fill="#fff">${esc(cat)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" class="wk-svg">${g}</svg>`;
  }
  function tableHtml(t) {
    const s = t.small ? ' sm' : '';
    const gh = t.groups.some(g => g[0]) ? `<tr class="g">${(t.firstCol ? '' : '<th></th>')}${t.groups.map(g => `<th colspan="${g[1]}">${esc(g[0])}</th>`).join('')}</tr>` : '';
    const ch = `<tr class="c">${t.firstCol ? '' : '<th></th>'}${t.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>`;
    const body = t.rows.map(r => `<tr class="r"><td class="lab">${r.dot ? `<i class="d${r.dot}"></i>` : ''}${esc(r.lab)}</td>${r.vals.map(v => `<td class="v${v.c}">${esc(v.t)}</td>`).join('')}</tr>`).join('');
    return `<table class="wk-t${s}">${gh}${ch}${body}</table>`;
  }
  const legendHtml = () => `<div class="wk-lg"><span><i class="d1"></i>ก่อนหน้า · ${esc(S.L1)}</span><span><i class="d2"></i>ปัจจุบัน · ${esc(S.L2)}</span></div>`;
  function slideHtml(s) {
    const foot = `ครั้งที่ ${esc(S.no || '-')} · ${esc(S.L2)}`;
    if (s.kind === 'cover') {
      const a = parts(S.p2.from), b = parts(S.p2.to);
      return `<div class="wk-sl wk-cover"><div class="ph"></div><div class="br tl"></div><div class="br br2"></div><img class="lg" src="img/logo-sd-white.png" alt=""><div class="k">รายงานประจำสัปดาห์ · ครั้งที่ ${esc(S.no || '-')}</div><h1>แผนก คลัง<b>ลูกกระดาษ</b></h1><div class="pills"><span class="o">${a ? `${a.d} ${MON[a.m - 1]} ${yy(a.y)}` : ''}</span><em>→</em><span class="f">${b ? `${b.d} ${MON[b.m - 1]} ${yy(b.y)}` : ''}</span></div><div class="co">S&amp;D Industries Co., Ltd.</div></div>`;
    }
    if (s.kind === 'thanks') return `<div class="wk-sl wk-cover wk-thx"><div class="ph"></div><div class="br tl"></div><div class="br br2"></div><h1>Thank <b>you</b></h1><div class="k">แผนกคลังลูกกระดาษ · S&amp;D Industries Co., Ltd.</div></div>`;
    const hit = `data-open="${s.drawer}"`;
    return `<div class="wk-sl"><div class="lp"><div class="dots"><i class="o"></i><i class="w"></i><i class="g"></i></div><div class="tt">${esc(s.t1)}<br><b>${esc(s.t2)}</b></div>
      <div class="kp" ${hit}>${s.kpis.map(k => `<div class="k"><div class="l">${esc(k.l)}</div><div class="v">${esc(k.v)}<small>${esc(k.u)}</small></div><div class="pv">ก่อนหน้า ${esc(k.pv)} ${k.pv.endsWith('%') ? '' : esc(k.u)}</div></div>`).join('')}</div>
      <div class="ft">${foot}</div><div class="nb">${s.n}</div></div>
      <div class="rp"><div class="tw" ${hit}>${tableHtml(s.table)}</div>
      ${s.text ? `<div class="nc">${s.text.map(x => `<div class="c${x.c}"><i class="d${x.c}"></i>${x.t ? esc(x.t) : '<em>ยังไม่ได้กรอกปัญหาที่พบ</em>'}</div>`).join('')}</div>` : ''}
      <div class="cd" ${hit}><div class="ch"><b>${esc(s.chart.title)}</b>${legendHtml()}</div>${chartSvg(s.chart)}</div>
      ${s.note ? `<div class="sn">${esc(s.note)}</div>` : ''}${s.manual ? '<div class="sn">ข้อมูลหน้านี้เจ้าหน้าที่กรอกเอง</div>' : ''}</div></div>`;
  }

  // ---------- หน้าจอ ----------
  function fitStage() {
    const st = $('wkStage'), box = $('wkMain'); if (!st || !box) return;
    const sc = Math.min((box.clientWidth - 28) / 960, (box.clientHeight - 64) / 540, 1.6);
    st.style.transform = `scale(${sc})`; st.parentElement.style.width = 960 * sc + 'px'; st.parentElement.style.height = 540 * sc + 'px';
  }
  function renderAll() {
    const root = $('wkBody'); if (!root) return;
    if (!S.D) { root.innerHTML = '<p class="wk-msg">เลือกช่วงวันที่แล้วกด "สร้างรายงาน"</p>'; return; }
    const on = S.slides.filter(s => !S.off[s.id]);
    if (S.cur >= S.slides.length) S.cur = 0;
    const th = S.slides.map((s, i) => `<div class="th${i === S.cur ? ' on' : ''}${S.off[s.id] ? ' off' : ''}" data-i="${i}"><span class="no">${s.n}</span><div class="mini"><div style="transform:scale(.2042)">${slideHtml(s)}</div></div><button class="eye" data-eye="${s.id}" title="${S.off[s.id] ? 'เปิดสไลด์นี้' : 'ซ่อนสไลด์นี้ (ไม่ส่งออก)'}">${S.off[s.id] ? 'ซ่อน' : 'แสดง'}</button><span class="nm">${esc(s.name)}</span></div>`).join('');
    root.innerHTML = `<div class="wk-ed${S.thumbs ? '' : ' col'}"><aside class="wk-fs"><div class="fh"><b>สไลด์ (${on.length}/${S.slides.length})</b><button id="wkCol" title="ย่อ/ขยายรายการสไลด์">${S.thumbs ? '«' : '»'}</button></div><div class="fl">${th}</div></aside>
      <section class="wk-main" id="wkMain"><div class="wk-sw"><div id="wkStage" class="wk-stage">${slideHtml(S.slides[S.cur])}</div></div><div class="wk-hint">กดที่ตารางหรือกราฟเพื่อดูข้อมูลที่นำมาสรุป</div></section>
      <aside class="wk-dr hidden" id="wkDr"></aside></div>`;
    fitStage();
  }
  function openDrawer(kind) {
    const dr = $('wkDr'); if (!dr) return; const tabs = drawerTabs(kind);
    dr.classList.remove('hidden');
    dr.innerHTML = `<div class="dh"><b>ข้อมูลที่นำมาสรุป</b><button id="wkDrX">✕</button></div><div class="dt">${tabs.map((t, i) => `<button class="${i ? '' : 'on'}" data-t="${i}">${esc(t[0])}</button>`).join('')}</div><div class="db">${tabs.map((t, i) => `<div class="tp${i ? ' hidden' : ''}" data-t="${i}">${t[1]}</div>`).join('')}</div>`;
    dr.querySelector('#wkDrX').onclick = () => dr.classList.add('hidden');
    dr.querySelectorAll('.dt button').forEach(b => b.onclick = () => { dr.querySelectorAll('.dt button').forEach(x => x.classList.toggle('on', x === b)); dr.querySelectorAll('.tp').forEach(p => p.classList.toggle('hidden', p.dataset.t !== b.dataset.t)); });
    setTimeout(fitStage, 30);
  }

  // ---------- กรอกข้อมูลที่ไม่มีในระบบ ----------
  const MAN_FIELDS = [
    { k: 'tg', t: 'กระดาษรวมเกรด TG (ม้วน)', f: [['recv', 'รับเข้า'], ['used', 'ใช้ไป'], ['stock', 'คงคลัง']] },
    { k: 'glue', t: 'กระดาษกาว 1 หน้า (ม้วน)', f: [['u15', 'ใช้ 1.5"'], ['u2', 'ใช้ 2"'], ['wait', 'ม้วนรอกรอคงคลัง (ใช้เมื่อระบบไม่มีข้อมูล)']] },
    { k: 'ncr', t: 'NCR (ใบ)', f: [['inq', 'ขาเข้า · QC'], ['insp', 'ขาเข้า · ตรวจรับ'], ['sheet', 'ระหว่างกระบวนการ · ผลิตแผ่น'], ['ink', 'ระหว่างกระบวนการ · ไม่รับหมึก'], ['oth', 'ระหว่างกระบวนการ · อื่น ๆ'], ['note', 'ปัญหาที่พบ (ข้อความ)', 'text']] }
  ];
  function openManual() {
    let m = $('wkMan'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'wkMan'; m.className = 'wk-mo';
    const col = i => MAN_FIELDS.map(sec => `<fieldset><legend>${esc(sec.t)}</legend>${sec.f.map(([k, l, ty]) => `<label>${esc(l)}<input data-p="${i}" data-s="${sec.k}" data-k="${k}" ${ty === 'text' ? 'type="text"' : 'type="number" step="any" min="0"'} value="${esc(((S.man[i][sec.k] || {})[k]) == null ? '' : S.man[i][sec.k][k])}"></label>`).join('')}</fieldset>`).join('');
    m.innerHTML = `<div class="box"><div class="hd"><b>กรอกข้อมูลที่ไม่มีในระบบ</b><button id="wkManX">✕</button></div><p class="wk-note">บันทึกแยกตามช่วงวันที่ · เว้นว่าง = ไม่มีข้อมูล (แสดงเป็น "-")</p><div class="cols"><div><h4 class="p1"><i></i>ก่อนหน้า · ${esc(rangeLabel(S.p1.from, S.p1.to))}</h4>${col(1)}</div><div><h4 class="p2"><i></i>ปัจจุบัน · ${esc(rangeLabel(S.p2.from, S.p2.to))}</h4>${col(2)}</div></div><div class="ft"><span id="wkManMsg"></span><button id="wkManSave" class="wk-b o">บันทึก</button></div></div>`;
    document.body.appendChild(m);
    m.querySelector('#wkManX').onclick = () => m.remove();
    m.querySelector('#wkManSave').onclick = async () => {
      const out = { 1: {}, 2: {} };
      m.querySelectorAll('input').forEach(i => { const p = i.dataset.p, s = i.dataset.s; out[p][s] = out[p][s] || {}; out[p][s][i.dataset.k] = i.value.trim(); });
      const msg = m.querySelector('#wkManMsg'); msg.textContent = 'กำลังบันทึก...';
      try {
        for (const i of [1, 2]) for (const sec of MAN_FIELDS) {
          const P = S['p' + i], val = out[i][sec.k];
          const { error } = await supabase.from('weekly_manual').upsert({ period_from: P.from, period_to: P.to, key: sec.k, val, updated_at: new Date().toISOString() }, { onConflict: 'period_from,period_to,key' });
          if (error) throw error; S.man[i][sec.k] = val;
        }
        delete S.man[1]._err; msg.textContent = 'บันทึกแล้ว'; if (S.D) { S.D[1] = calc(S.D[1].P, S.man[1]); S.D[2] = calc(S.D[2].P, S.man[2]); build(); renderAll(); }
        setTimeout(() => m.remove(), 700);
      } catch (e) { msg.textContent = 'บันทึกไม่สำเร็จ: ' + (e.message || e) + ' (ต้องมีสิทธิ์กรอกข้อมูลประจำวัน และรัน weekly.sql แล้ว)'; msg.className = 'bad'; }
    };
  }

  // ---------- โหลด ----------
  async function generate() {
    if (S.busy) return;
    const v = id => ($(id) || {}).value || '';
    S.no = v('wkNo').trim(); S.p1 = { from: v('wkF1'), to: v('wkT1') }; S.p2 = { from: v('wkF2'), to: v('wkT2') };
    if (!S.p1.from || !S.p1.to || !S.p2.from || !S.p2.to) { setMsg('กรุณาเลือกวันที่ให้ครบทั้ง 2 ช่วง', 1); return; }
    if (S.p1.from > S.p1.to || S.p2.from > S.p2.to) { setMsg('วันเริ่มต้นต้องไม่มากกว่าวันสิ้นสุด', 1); return; }
    saveState(); S.busy = true; setMsg('กำลังโหลดข้อมูล...');
    try {
      if (window.ensureFreshSession) await window.ensureFreshSession();
      if (typeof masterCache === 'undefined' || !masterCache.length) { if (typeof loadMaster === 'function') await loadMaster(); }
      S.std = {}; (typeof masterCache !== 'undefined' ? masterCache : []).forEach(m => { S.std[m.item_code] = Number(m.std_weight_kg) || 0; });
      const [P1, P2, M1, M2] = await Promise.all([loadPeriod(S.p1), loadPeriod(S.p2), loadManual(S.p1), loadManual(S.p2)]);
      S.man = { 1: M1, 2: M2 }; S.D = { 1: calc(P1, M1), 2: calc(P2, M2) };
      build(); S.cur = 0; renderAll(); setMsg('');
    } catch (e) { console.error(e); setMsg('โหลดข้อมูลไม่สำเร็จ: ' + (e.message || e), 1); }
    S.busy = false;
  }
  function setMsg(t, bad) { const m = $('wkMsg'); if (m) { m.textContent = t; m.className = 'wk-m' + (bad ? ' bad' : ''); } }

  // ---------- ส่งออก PPT (แก้ไขได้ : ตาราง/กราฟ/ข้อความ เป็นของจริงใน PowerPoint) ----------
  function loadLib() {
    return new Promise((res, rej) => {
      if (window.PptxGenJS) return res();
      const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js';
      sc.onload = () => window.PptxGenJS ? res() : rej(new Error('โหลดตัวสร้าง PPT ไม่สำเร็จ')); sc.onerror = () => rej(new Error('โหลดตัวสร้าง PPT ไม่สำเร็จ (ตรวจอินเทอร์เน็ต)')); document.head.appendChild(sc);
    });
  }
  function bgPng() {
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const g = c.getContext('2d');
    let gr = g.createRadialGradient(1632, 0, 0, 1632, 0, 1500); gr.addColorStop(0, '#12408f'); gr.addColorStop(.45, '#071a40'); gr.addColorStop(1, '#030b1d'); g.fillStyle = gr; g.fillRect(0, 0, 1920, 1080);
    g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 1; for (let x = 0; x < 1920; x += 80) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1080); g.stroke(); } for (let y = 0; y < 1080; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(1920, y); g.stroke(); }
    gr = g.createRadialGradient(480, 1080, 0, 480, 1080, 700); gr.addColorStop(0, 'rgba(255,122,26,.4)'); gr.addColorStop(1, 'rgba(255,122,26,0)'); g.fillStyle = gr; g.fillRect(0, 0, 1920, 1080);
    return c.toDataURL('image/png');
  }
  const toDataUrl = url => fetch(url).then(r => r.blob()).then(b => new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })).catch(() => null);
  async function exportPpt() {
    if (!S.D) { setMsg('ยังไม่ได้สร้างรายงาน', 1); return; }
    const btn = $('wkPpt'); btn.disabled = true; setMsg('กำลังสร้างไฟล์ PPT...');
    try {
      await loadLib();
      const pres = new PptxGenJS(); pres.layout = 'LAYOUT_WIDE'; pres.title = `รายงานประจำสัปดาห์ ครั้งที่ ${S.no}`;
      const F = 'Tahoma', K = 13.333 / 960, bg = bgPng(), logo = await toDataUrl('img/logo-sd-white.png'), photo = await toDataUrl('img/warehouse.jpg');
      const X = v => v * K;
      for (const s of S.slides.filter(x => !S.off[x.id])) {
        const sd = pres.addSlide(); sd.background = { data: bg };
        if (s.kind === 'cover' || s.kind === 'thanks') {
          if (photo) sd.addImage({ data: photo, x: 0, y: 0, w: 13.333, h: 7.5, transparency: 78 });
          if (logo && s.kind === 'cover') sd.addImage({ data: logo, x: 0.6, y: 0.5, w: 1.9, h: 0.62, sizing: { type: 'contain', w: 1.9, h: 0.62 } });
          if (s.kind === 'cover') {
            sd.addText(`รายงานประจำสัปดาห์ · ครั้งที่ ${S.no || '-'}`, { x: 0.8, y: 2.3, w: 11, h: 0.5, fontFace: F, fontSize: 22, bold: true, color: 'FFA933' });
            sd.addText([{ text: 'แผนก คลัง', options: { color: 'FFFFFF' } }, { text: 'ลูกกระดาษ', options: { color: 'FFA21A' } }], { x: 0.8, y: 2.8, w: 11.5, h: 1.4, fontFace: F, fontSize: 60, bold: true });
            sd.addText(S.L2, { x: 0.8, y: 4.4, w: 6, h: 0.5, fontFace: F, fontSize: 20, bold: true, color: 'FFFFFF', fill: { color: 'FF8A00' }, align: 'center' });
            sd.addText('S&D Industries Co., Ltd.', { x: 8.5, y: 6.7, w: 4.3, h: 0.4, fontFace: F, fontSize: 14, color: 'FFFFFF', align: 'right' });
          } else {
            sd.addText([{ text: 'Thank ', options: { color: 'FFFFFF' } }, { text: 'you', options: { color: 'FFA21A' } }], { x: 0.8, y: 2.6, w: 11.5, h: 1.6, fontFace: F, fontSize: 72, bold: true, align: 'center' });
            sd.addText('แผนกคลังลูกกระดาษ · S&D Industries Co., Ltd.', { x: 0.8, y: 4.4, w: 11.5, h: 0.5, fontFace: F, fontSize: 20, color: 'FFFFFF', align: 'center' });
          }
          continue;
        }
        sd.addShape(pres.ShapeType.rect, { x: 0, y: 0, w: X(290), h: 7.5, fill: { color: '040F2A', transparency: 20 }, line: { color: '040F2A', width: 0 } });
        sd.addShape(pres.ShapeType.rect, { x: X(287), y: 0, w: X(3), h: 7.5, fill: { color: 'FFA21A' }, line: { color: 'FFA21A', width: 0 } });
        sd.addText([{ text: s.t1, options: { color: 'FFFFFF', breakLine: true } }, { text: s.t2, options: { color: 'FFA21A' } }], { x: X(24), y: X(34), w: X(250), h: X(100), fontFace: F, fontSize: 26, bold: true, valign: 'top' });
        s.kpis.forEach((k, i) => {
          const y = X(150 + i * 110);
          sd.addShape(pres.ShapeType.rect, { x: X(24), y, w: X(4), h: X(92), fill: { color: 'FFA21A' }, line: { color: 'FFA21A', width: 0 } });
          sd.addText(k.l, { x: X(38), y, w: X(240), h: X(24), fontFace: F, fontSize: 12, bold: true, color: 'FFFFFF' });
          sd.addText([{ text: k.v, options: { fontSize: 30, bold: true, color: 'FFFFFF' } }, { text: ' ' + k.u, options: { fontSize: 13, bold: true, color: 'FFFFFF' } }], { x: X(38), y: y + X(24), w: X(240), h: X(42), fontFace: F });
          sd.addText(`ก่อนหน้า ${k.pv} ${k.pv.endsWith('%') ? '' : k.u}`, { x: X(38), y: y + X(66), w: X(240), h: X(24), fontFace: F, fontSize: 11.5, bold: true, color: '7DB6FF' });
        });
        sd.addText(`ครั้งที่ ${S.no || '-'} · ${S.L2}`, { x: X(24), y: X(500), w: X(200), h: X(24), fontFace: F, fontSize: 10.5, color: 'FFFFFF' });
        sd.addShape(pres.ShapeType.roundRect, { x: X(238), y: X(494), w: X(36), h: X(30), fill: { color: 'FF8A00' }, line: { color: 'FF8A00', width: 0 }, rectRadius: 0.06 });
        sd.addText(String(s.n), { x: X(238), y: X(494), w: X(36), h: X(30), fontFace: F, fontSize: 13, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle' });
        // ตาราง
        const t = s.table, hdr = (txt, o = {}) => ({ text: txt, options: Object.assign({ bold: true, color: 'E3EFFF', fontFace: F, fontSize: t.small ? 10.5 : 12, align: 'center', valign: 'middle', border: [{ type: 'none' }, { type: 'none' }, { type: 'solid', pt: 1.5, color: '6FB0FF' }, { type: 'none' }] }, o) });
        const rows = [];
        if (t.groups.some(g => g[0])) rows.push([...(t.firstCol ? [] : [hdr('')]), ...t.groups.map(g => hdr(g[0], { colspan: g[1] }))]);
        rows.push([...(t.firstCol ? [] : [hdr('')]), ...t.cols.map(c => hdr(c))]);
        t.rows.forEach(r => rows.push([{ text: r.lab, options: { color: 'FFFFFF', bold: true, fontFace: F, fontSize: t.small ? 10 : 11.5, fill: { color: 'FFFFFF', transparency: 90 }, valign: 'middle' } }, ...r.vals.map(v => ({ text: v.t, options: { bold: true, fontFace: F, fontSize: t.small ? 11 : 13.5, align: 'center', valign: 'middle', color: v.c === 1 ? '7DB6FF' : 'FFA933', fill: { color: 'FFFFFF', transparency: 90 } } }))]));
        const nc = (t.firstCol ? 0 : 1) + t.cols.length, first = t.small ? 1.9 : 1.7, rest = (X(630) - first) / (nc - 1);
        sd.addTable(rows, { x: X(310), y: X(24), w: X(630), colW: [first, ...Array(nc - 1).fill(rest)], rowH: 0.34 });
        let cy = 215;
        if (s.text) { s.text.forEach((x, i) => sd.addText(`${i ? 'ปัจจุบัน' : 'ก่อนหน้า'}: ${x.t || '(ยังไม่ได้กรอกปัญหาที่พบ)'}`, { x: X(310), y: X(190 + i * 30), w: X(630), h: X(28), fontFace: F, fontSize: 11, bold: true, color: x.c === 1 ? '7DB6FF' : 'FFA933' })); cy = 258; }
        // กราฟ
        sd.addShape(pres.ShapeType.roundRect, { x: X(310), y: X(cy), w: X(630), h: X(500 - cy + 20), fill: { color: 'FFFFFF', transparency: 92 }, line: { color: 'FFFFFF', width: 0.75, transparency: 80 }, rectRadius: 0.15 });
        sd.addText(s.chart.title, { x: X(326), y: X(cy + 6), w: X(300), h: X(26), fontFace: F, fontSize: 12, bold: true, color: 'FFFFFF' });
        sd.addText([{ text: '● ', options: { color: '3A4DFF' } }, { text: `ก่อนหน้า · ${S.L1}    `, options: { color: 'FFFFFF' } }, { text: '● ', options: { color: 'FFA21A' } }, { text: `ปัจจุบัน · ${S.L2}`, options: { color: 'FFFFFF' } }], { x: X(560), y: X(cy + 6), w: X(370), h: X(26), fontFace: F, fontSize: 9.5, align: 'right' });
        const z = v => v == null ? 0 : v;
        sd.addChart(pres.charts.BAR, [{ name: `ก่อนหน้า ${S.L1}`, labels: s.chart.cats, values: s.chart.s1.map(z) }, { name: `ปัจจุบัน ${S.L2}`, labels: s.chart.cats, values: s.chart.s2.map(z) }], {
          x: X(318), y: X(cy + 34), w: X(614), h: X(500 - cy - 28 + 20), barDir: 'col', barGapWidthPct: 160, chartColors: ['2A2FE8', 'FF8A00'], showLegend: false, showValue: true,
          dataLabelColor: 'FFFFFF', dataLabelFontBold: true, dataLabelFontSize: 11, dataLabelFormatCode: s.chart.d ? '#,##0.' + '0'.repeat(s.chart.d) : '#,##0', catAxisLabelColor: 'FFFFFF', catAxisLabelFontBold: true, catAxisLabelFontSize: 11, catAxisLabelFontFace: F,
          valAxisHidden: true, valGridLine: { color: 'FFFFFF', size: 0.5, style: 'solid' }, catGridLine: { style: 'none' }
        });
      }
      await pres.writeFile({ fileName: `รายงานประจำสัปดาห์_ครั้งที่${S.no || ''}_${S.p2.from}_${S.p2.to}.pptx` });
      setMsg('');
    } catch (e) { console.error(e); setMsg('ส่งออก PPT ไม่สำเร็จ: ' + (e.message || e), 1); }
    btn.disabled = false;
  }

  // ---------- เริ่มหน้า ----------
  function shell() {
    const t = $('tab-weekly'); if (!t) return;
    t.innerHTML = `<div class="wk-bar"><div class="wk-f"><label>ครั้งที่<input id="wkNo" type="text" placeholder="48"></label></div>
      <div class="wk-f p1"><span><i class="d1"></i>ช่วงที่ 1 · ก่อนหน้า</span><input id="wkF1" type="date"><em>ถึง</em><input id="wkT1" type="date"></div>
      <div class="wk-f p2"><span><i class="d2"></i>ช่วงที่ 2 · ปัจจุบัน</span><input id="wkF2" type="date"><em>ถึง</em><input id="wkT2" type="date"></div>
      <button id="wkGo" class="wk-b" title="โหลดข้อมูลใหม่อีกครั้ง">รีเฟรชข้อมูล</button><button id="wkManBtn" class="wk-b">กรอกข้อมูลที่ไม่มีในระบบ</button><button id="wkPpt" class="wk-b o">ส่งออก PPT</button><span id="wkMsg" class="wk-m"></span></div>
      <div id="wkBody" class="wk-body"><p class="wk-msg">กำลังโหลด...</p></div>`;
    $('wkNo').value = S.no; $('wkF1').value = S.p1.from; $('wkT1').value = S.p1.to; $('wkF2').value = S.p2.from; $('wkT2').value = S.p2.to;
    $('wkGo').onclick = generate; $('wkPpt').onclick = exportPpt; $('wkManBtn').onclick = () => { if (!S.D) { setMsg('รอโหลดข้อมูลก่อน', 1); return; } openManual(); };
    // โหลดอัตโนมัติเมื่อเปลี่ยนวันที่ · เลือกวันเริ่มช่วงที่ 2 แล้วเติมวันสิ้นสุด (+6) และช่วงที่ 1 (7 วันก่อนหน้า) ให้เอง แก้ต่อได้
    let tm; const later = () => { clearTimeout(tm); tm = setTimeout(generate, 600); };
    ['wkF1', 'wkT1', 'wkT2'].forEach(id => $(id).onchange = later);
    $('wkF2').onchange = () => { const f = $('wkF2').value; if (f) { $('wkT2').value = addDays(f, 6); $('wkF1').value = addDays(f, -7); $('wkT1').value = addDays(f, -1); } later(); };
    $('wkNo').oninput = () => { S.no = $('wkNo').value.trim(); saveState(); if (S.D) renderAll(); };
    t.addEventListener('click', e => {
      const th = e.target.closest('.th'), eye = e.target.closest('[data-eye]');
      if (eye) { S.off[eye.dataset.eye] = !S.off[eye.dataset.eye]; saveState(); renderAll(); return; }
      if (th) { S.cur = +th.dataset.i; renderAll(); return; }
      if (e.target.closest('#wkCol')) { S.thumbs = !S.thumbs; renderAll(); return; }
      const op = e.target.closest('[data-open]'); if (op) openDrawer(op.dataset.open);
    });
    window.addEventListener('resize', fitStage);
  }
  window.initWeeklyTab = function () { if (!S.inited) { S.inited = true; loadState(); shell(); generate(); } setTimeout(fitStage, 50); };
})();
