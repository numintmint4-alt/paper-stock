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
  const KEY = 'weekly_state_v1', TG_KEY = 'TG105';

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
  const isCustomer = x => { const c = String(x.customer == null ? '' : x.customer).trim(); return c !== '' && c !== '-' && c !== '0'; };
  function parseBuy(v) {   // เหมือนหน้า "ติดตามม้วนไม่เคลื่อนไหว": รองรับเลข Excel, yyyy-mm-dd, dd/mm/yyyy (ค.ศ./พ.ศ.) และข้อความวันที่ทั่วไป → {y, m}
    if (v == null || v === '') return null;
    const t = String(v).trim(); let ts = null;
    if (/^\d{4,6}(\.\d+)?$/.test(t)) ts = Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000;
    else {
      let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) { let y = +m[3]; if (y > 2400) y -= 543; ts = Date.UTC(y, +m[2] - 1, +m[1]); }
      else if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})/))) { let y = +m[1]; if (y > 2400) y -= 543; ts = Date.UTC(y, +m[2] - 1, +m[3]); }
      else { const d = new Date(t); ts = isNaN(d) ? null : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
    }
    if (ts == null) return null; const d = new Date(ts); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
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
    if (!snapCache[date]) snapCache[date] = await fetchAllRows(() => supabase.from('stock_balance').select('sn, roll_status, kgs, buy_date, customer, grade').eq('stock_date', date).in('roll_status', ['full', 'scrap', 'waiting']).order('id'));
    return { date, rows: snapCache[date] };
  }
  async function loadPeriod(p) {
    const { from, to } = p;
    const [recv, log, use, scrap, bSd, eSd] = await Promise.all([
      fetchAllRows(() => supabase.from('receive_rolls').select('rec_date, sn, kgs, supplier, grade').gte('rec_date', from).lte('rec_date', to).order('rec_date').order('sn')),
      fetchAllRows(() => supabase.from('daily_log').select('log_date, section, item, sub, value_num').in('section', ['receive', 'waste', 'hours']).gte('log_date', from).lte('log_date', to).order('id')),
      fetchAllRows(() => supabase.from('usage_records_raw').select('id, usage_date, corrugator_no, doc_shift, roll_ssn, dimeter, used_kgs').eq('is_valid', true).gte('usage_date', from).lte('usage_date', to).order('id')),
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
    // ใช้ม้วน : เหมือนสูตร Excel เดิม COUNTIFS(เลขม้วน<>"", เครื่อง, สถานะ) — นับทุกรายการที่มีเลขม้วน (ไม่ตัดซ้ำ ไม่ตัด used=0) · เต็ม = Dia.ก่อนใช้งาน ≥ DL_FULL_DIA
    const FD = typeof DL_FULL_DIA !== 'undefined' ? DL_FULL_DIA : 111, RW = 36;
    const u = { fullN: 0, scrapN: 0, fullKg: 0, scrapKg: 0, kg: 0, days: new Set(), byDay: {}, byDayM: {}, noDia: 0, noIsn: 0, noIsnKg: 0, bands: {}, rewindN: 0, rewindKg: 0 };
    P.use.forEach(x => {
      const used = num(x.used_kgs); u.kg += used; u.days.add(x.usage_date);
      if (!String(x.roll_ssn == null ? '' : x.roll_ssn).trim()) { u.noIsn++; u.noIsnKg += used; return; }
      const d = Number(x.dimeter); if (x.dimeter == null || x.dimeter === '' || isNaN(d)) { u.noDia++; return; }
      if (d < RW) { u.rewindN++; u.rewindKg += used; return; }   // Dia. ต่ำกว่า 36 = ม้วนรอกรอ ไม่นับเป็นเต็ม/เศษ
      const k = d >= FD ? 'full' : 'scrap'; u[k + 'Kg'] += used; u[k + 'N']++;
      if (k === 'scrap') { const E = [RW, 60, 80, 100, FD]; let bi = 0; while (bi < E.length - 2 && d >= E[bi + 1]) bi++; const bk = `${E[bi]} – ${E[bi + 1] - 0.001 < d ? E[bi + 1] : E[bi + 1]}`; const bo = u.bands[bk] = u.bands[bk] || { n: 0, kg: 0, z: 0 }; bo.n++; bo.kg += used; if (used === 0) bo.z++; }
      const m = `${String(x.corrugator_no || '').trim()}/${String(x.doc_shift || '').trim()}`;
      const dy = u.byDay[x.usage_date] = u.byDay[x.usage_date] || { f: 0, s: 0, kg: 0 }; dy[k === 'full' ? 'f' : 's']++;
      const dm = u.byDayM[x.usage_date] = u.byDayM[x.usage_date] || { full: {}, part: {} }; const o = dm[k === 'full' ? 'full' : 'part']; o[m] = (o[m] || 0) + 1;
    });
    Object.keys(u.byDay).forEach(d => { u.byDay[d].kg = P.use.filter(x => x.usage_date === d).reduce((a, x) => a + num(x.used_kgs), 0); });
    const cv = { has: false, full: 0, part: 0, byDay: {}, days: new Set() };
    P.log.filter(x => x.section === 'conveyer' && /^(full|part)_/.test(x.item)).forEach(x => {
      const v = num(x.value_num), k = x.item.startsWith('full_') ? 'full' : 'part', m = x.item.slice(5);
      const d = cv.byDay[x.log_date] = cv.byDay[x.log_date] || { full: {}, part: {} }; d[k][m] = (d[k][m] || 0) + v; cv[k] += v;
      if (v > 0) { cv.has = true; cv.days.add(x.log_date); }
    });
    r.conv = cv;
    const rw = { inN: 0, outN: 0 }; P.log.filter(x => x.section === 'rewind').forEach(x => { if (x.item === 'in_n') rw.inN += num(x.value_num); else if (x.item === 'out_n') rw.outN += num(x.value_num); }); r.rewind = rw;
    r.use = { fullN: u.fullN, scrapN: u.scrapN, fullKg: u.fullKg, scrapKg: u.scrapKg, kg: u.kg, days: Object.keys(u.byDay).length, byDay: u.byDay, byDayM: u.byDayM, noDia: u.noDia, noIsn: u.noIsn, noIsnKg: u.noIsnKg, bands: u.bands, rewindN: u.rewindN, rewindKg: u.rewindKg, fullDia: FD };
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
    const stat = rows => { const o = { full: 0, fullKg: 0, scrap: 0, scrapKg: 0, wait: 0, waitKg: 0 }; rows.forEach(x => { if (x.roll_status === 'full') { o.full++; o.fullKg += num(x.kgs); } else if (x.roll_status === 'scrap') { o.scrap++; o.scrapKg += num(x.kgs); } else { o.wait++; o.waitKg += num(x.kgs); } }); return o; };
    r.stock = Object.assign(stat(P.se.rows), { date: P.se.date });
    // ม้วนเต็ม : ใช้ = ต้นงวด − คงเหลือ (แยกม้วนทั่วไป/ม้วนลูกค้า ตามครึ่งปีที่ซื้อ) — ตรรกะเดียวกับหน้า "ติดตามม้วนไม่เคลื่อนไหว"
    const isCust = isCustomer;
    const grp = {};
    const put = (rows, f) => rows.forEach(x => {
      if (x.roll_status !== 'full') return; const b = parseBuy(x.buy_date); if (!b) return;
      const key = b.y + '-' + (b.m <= 6 ? 1 : 2), g = grp[key] = grp[key] || { y: b.y, h: b.m <= 6 ? 1 : 2, gen: { b: 0, e: 0 }, cust: { b: 0, e: 0 } };
      g[isCust(x) ? 'cust' : 'gen'][f]++;
    });
    put(P.sb.rows, 'b'); put(P.se.rows, 'e'); r.idle = grp; r.idleBegin = P.sb.date;
    // กระดาษรวมเกรด TG105 : รับเข้า = เลขม้วน TG105 ที่รับเข้าในช่วง (receive_rolls) รวมกับเลขม้วนที่เพิ่มใน Stock (อยู่ Stock วันสุดท้าย แต่ไม่อยู่ Stock ต้นงวด) · คงคลัง = Stock วันสุดท้าย · ใช้ไป = ต้นงวด + รับเข้า − คงคลัง
    const isTG = x => String(x.grade == null ? '' : x.grade).replace(/[\s-]/g, '').toUpperCase() === TG_KEY;
    const tgB = new Set(P.sb.rows.filter(isTG).map(x => x.sn)), tgE = new Set(P.se.rows.filter(isTG).map(x => x.sn));
    const tgR = new Set(P.recv.filter(isTG).map(x => x.sn)), tgNew = [...tgE].filter(k => !tgB.has(k));
    const tgAll = new Set([...tgR, ...tgNew]);
    r.tg = { key: TG_KEY, ok: !!P.se.date, begin: tgB.size, end: tgE.size, recvRc: tgR.size, recvSt: tgNew.length, recv: tgAll.size, used: tgB.size + tgAll.size - tgE.size, beginDate: P.sb.date, endDate: P.se.date, sns: [...tgAll].sort() };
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
        chart: { title: 'ม้วนกระดาษรับเข้า และเที่ยวรถ', cats: ['ม้วนกระดาษ รวม', 'ม้วนกระดาษ เฉลี่ย/วัน', 'เที่ยวรถ รวม', 'เที่ยวรถ เฉลี่ย/วัน'], s1: [A.recv.rolls, Math.round(avg(A.recv.rolls, A.recv.days)), A.trips.n, Math.round(avg(A.trips.n, A.trips.days))], s2: [B.recv.rolls, Math.round(avg(B.recv.rolls, B.recv.days)), B.trips.n, Math.round(avg(B.trips.n, B.trips.days))], d: 0 }, drawer: 'recv'
      });
    }
    // 03 ใช้ม้วน
    sl.push({
      id: 'use', name: 'การใช้ม้วนกระดาษ', t1: 'การใช้', t2: 'ม้วนกระดาษ',
      kpis: [{ l: 'ม้วนเต็ม', v: fmt(B.use.fullN), u: 'ม้วน', pv: fmt(A.use.fullN) }, { l: 'ม้วนเศษ', v: fmt(B.use.scrapN), u: 'ม้วน', pv: fmt(A.use.scrapN) }, { l: 'น้ำหนักที่ใช้รวม', v: fmt(B.use.kg / 1000, 3), u: 'ตัน', pv: fmt(A.use.kg / 1000, 3) }],
      table: { groups: [['ม้วนเต็ม', 3], ['ม้วนเศษ', 3]], cols: ['ม้วน', 'ตัน', 'เฉลี่ย/วัน', 'ม้วน', 'ตัน', 'เฉลี่ย/วัน'], rows: rowPair(
        [fmt(A.use.fullN), fmt(A.use.fullKg / 1000, 3), fmt(avg(A.use.fullN, A.use.days)), fmt(A.use.scrapN), fmt(A.use.scrapKg / 1000, 3), fmt(avg(A.use.scrapN, A.use.days))],
        [fmt(B.use.fullN), fmt(B.use.fullKg / 1000, 3), fmt(avg(B.use.fullN, B.use.days)), fmt(B.use.scrapN), fmt(B.use.scrapKg / 1000, 3), fmt(avg(B.use.scrapN, B.use.days))]) },
      chart: { title: 'การใช้ม้วนเต็ม และม้วนเศษ', cats: ['ม้วนเต็ม รวม', 'ม้วนเต็ม เฉลี่ย/วัน', 'ม้วนเศษ รวม', 'ม้วนเศษ เฉลี่ย/วัน'], s1: [A.use.fullN, Math.round(avg(A.use.fullN, A.use.days)), A.use.scrapN, Math.round(avg(A.use.scrapN, A.use.days))], s2: [B.use.fullN, Math.round(avg(B.use.fullN, B.use.days)), B.use.scrapN, Math.round(avg(B.use.scrapN, B.use.days))], d: 0 }, drawer: 'use'
    });
    // 04 ส่งเศษอัด
    {
      const ab = A.scrap.bundles, bb = B.scrap.bundles, cs = dayCats(A, B, Object.fromEntries(Object.entries(A.scrap.byDay).map(([k, v]) => [k, v / 1000])), Object.fromEntries(Object.entries(B.scrap.byDay).map(([k, v]) => [k, v / 1000])));
      sl.push({
        id: 'scrap', name: 'การส่งเศษอัด', t1: 'การส่ง', t2: 'เศษอัด',
        kpis: [{ l: 'จำนวนมัด', v: fmt(bb), u: 'มัด', pv: fmt(ab) }, { l: 'น้ำหนักรวม', v: fmt(B.scrap.kg / 1000, 3), u: 'ตัน', pv: fmt(A.scrap.kg / 1000, 3) }, { l: 'เฉลี่ยต่อมัด', v: fmt(avg(B.scrap.kg / 1000, bb), 3), u: 'ตัน/มัด', pv: fmt(avg(A.scrap.kg / 1000, ab), 3) }],
        table: { groups: [['ส่งเศษอัด (MKP + EKP)', 3]], cols: ['มัด', 'ตัน', 'เฉลี่ยตัน/มัด'], rows: rowPair([fmt(ab), fmt(A.scrap.kg / 1000, 3), fmt(avg(A.scrap.kg / 1000, ab), 3)], [fmt(bb), fmt(B.scrap.kg / 1000, 3), fmt(avg(B.scrap.kg / 1000, bb), 3)]) },
        chart: { title: 'การส่งเศษอัด', cats: ['จำนวนมัด', 'น้ำหนัก (ตัน)', 'น้ำหนัก เฉลี่ย/มัด'], s1: [ab, A.scrap.kg / 1000, avg(A.scrap.kg / 1000, ab)], s2: [bb, B.scrap.kg / 1000, avg(B.scrap.kg / 1000, bb)], dd: [0, 3, 3], d: 3 }, drawer: 'scrap'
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
        chart: { title: 'กระดาษฉีกขาด (ตัน)', cats: ['ขาเข้า', '1-3 ชั้น', 'เกิน 3 ชั้น', 'เครื่องกรอ', 'โคนแกน', 'รวม'], s1: [a.inb, a.w13, a.w4, a.cut, a.core, a.total].map(t), s2: [b.inb, b.w13, b.w4, b.cut, b.core, b.total].map(t), d: 3 }, drawer: 'waste'
      });
      // 06
      const ua = A.use.kg / 1000, ub = B.use.kg / 1000, cs = dayCats(A, B, Object.fromEntries(Object.entries(a.byDayW13).map(([k, v]) => [k, v / 1000])), Object.fromEntries(Object.entries(b.byDayW13).map(([k, v]) => [k, v / 1000])));
      sl.push({
        id: 'ratio', name: 'ฉีกขาด 1–3 ชั้น เทียบน.น.เบิกผลิต', t1: 'ฉีกขาด 1–3 ชั้น', t2: 'เทียบ น.น.เบิกผลิต',
        kpis: [{ l: 'น.น.เบิกผลิต', v: fmt(ub, 3), u: 'ตัน', pv: fmt(ua, 3) }, { l: 'ฉีกขาด 1–3 ชั้น', v: fmt(t(b.w13), 3), u: 'ตัน', pv: fmt(t(a.w13), 3) }, { l: 'คิดเป็น', v: fmt(pct(t(b.w13), ub), 2), u: '%', pv: fmt(pct(t(a.w13), ua), 2) + '%' }],
        table: { groups: [['เทียบน้ำหนักเบิกผลิต', 3]], cols: ['น.น.เบิกผลิต (ตัน)', '1–3 ชั้น (ตัน)', '% ฉีกขาด'], rows: rowPair([fmt(ua, 3), fmt(t(a.w13), 3), fmt(pct(t(a.w13), ua), 2) + '%'], [fmt(ub, 3), fmt(t(b.w13), 3), fmt(pct(t(b.w13), ub), 2) + '%']) },
        chart: { title: 'เปอร์เซ็นต์สูญเสีย (1-3 ชั้น ÷ น.น.เบิกผลิต)', cats: ['เปอร์เซ็นต์สูญเสีย'], s1: [pct(t(a.w13), ua)], s2: [pct(t(b.w13), ub)], d: 2, suf: '%' }, drawer: 'waste'
      });
    }
    // 07 คงคลัง (ม้วนเต็ม · ม้วนเศษ · ม้วนรอกรอ)
    {
      const a = A.stock, b = B.stock, gw = (m) => m.glue && m.glue.wait !== undefined && m.glue.wait !== '' ? num(m.glue.wait) : null, f = v => v == null ? dash : fmt(v);
      const wA = a.wait > 0 ? a.wait : gw(M1), wB = b.wait > 0 ? b.wait : gw(M2);
      sl.push({
        id: 'stock', name: 'กระดาษคงคลัง', t1: 'กระดาษ', t2: 'คงคลัง',
        kpis: [{ l: 'ม้วนเต็ม', v: fmt(b.full), u: 'ม้วน', pv: fmt(a.full) }, { l: 'ม้วนเศษ', v: fmt(b.scrap), u: 'ม้วน', pv: fmt(a.scrap) }, { l: 'ม้วนรอกรอ', v: f(wB), u: 'ม้วน', pv: f(wA) }],
        table: { groups: [['ม้วนเต็ม', 2], ['ม้วนเศษ', 2], ['ม้วนรอกรอ', 2]], cols: ['ม้วน', 'ตัน', 'ม้วน', 'ตัน', 'ม้วน', 'ตัน'], rows: rowPair([fmt(a.full), fmt(a.fullKg / 1000, 3), fmt(a.scrap), fmt(a.scrapKg / 1000, 3), f(wA), a.wait > 0 ? fmt(a.waitKg / 1000, 3) : dash], [fmt(b.full), fmt(b.fullKg / 1000, 3), fmt(b.scrap), fmt(b.scrapKg / 1000, 3), f(wB), b.wait > 0 ? fmt(b.waitKg / 1000, 3) : dash]) },
        chart: { title: 'จำนวนม้วนคงคลัง (ม้วน)', cats: ['ม้วนเต็ม', 'ม้วนเศษ', 'ม้วนรอกรอ'], s1: [a.full, a.scrap, wA], s2: [b.full, b.scrap, wB], d: 0 }, drawer: 'stock', manual: wA == null || wB == null, note: a.date || b.date ? `ยอดคงคลัง ณ วันที่ ${a.date ? rangeLabel(a.date, a.date) : '-'} / ${b.date ? rangeLabel(b.date, b.date) : '-'}` : ''
      });
    }
    // 08 TG105 (คำนวณจากระบบ · ถ้าไม่มี Stock ใช้ค่าที่กรอกเอง)
    {
      const g = (m, k) => m.tg && m.tg[k] !== undefined && m.tg[k] !== '' ? num(m.tg[k]) : null, f = v => v == null ? dash : fmt(v);
      const get = (R, M) => R.tg.ok ? [R.tg.recv, R.tg.used, R.tg.end] : ['recv', 'used', 'stock'].map(k => g(M, k));
      const a = get(A, M1), b = get(B, M2), sys = A.tg.ok && B.tg.ok;
      sl.push({
        id: 'tg', name: 'กระดาษรวมเกรด TG', t1: 'กระดาษรวม', t2: 'เกรด TG', manual: !sys,
        kpis: [{ l: 'รับเข้า', v: f(b[0]), u: 'ม้วน', pv: f(a[0]) }, { l: 'ใช้ไป', v: f(b[1]), u: 'ม้วน', pv: f(a[1]) }, { l: 'คงคลัง', v: f(b[2]), u: 'ม้วน', pv: f(a[2]) }],
        table: { groups: [[`กระดาษรวมเกรด ${TG_KEY} (ม้วน)`, 3]], cols: ['รับเข้า', 'ใช้ไป', 'คงคลัง'], rows: rowPair(a.map(f), b.map(f)) },
        chart: { title: `กระดาษรวมเกรด ${TG_KEY} (ม้วน)`, cats: ['รับเข้า', 'ใช้ไป', 'คงคลัง'], s1: a, s2: b, d: 0 }, drawer: 'tg', note: sys ? `คำนวณจาก Stock ของระบบ · ใช้ไป = คงคลังสิ้นสุดช่วงก่อนหน้า + รับเข้า − คงคลังสิ้นสุดช่วงนี้` : 'ไม่พบข้อมูล Stock ของช่วงนี้ จึงใช้ค่าที่เจ้าหน้าที่กรอก'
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
        kpis: [{ l: 'NCR ขาเข้า', v: f(sum(M2, ['inq', 'insp'])), u: 'ม้วน', pv: f(sum(M1, ['inq', 'insp'])) }, { l: 'NCR ระหว่างกระบวนการ', v: f(sum(M2, ['sheet', 'ink', 'oth'])), u: 'ม้วน', pv: f(sum(M1, ['sheet', 'ink', 'oth'])) }, { l: 'รวม', v: f(tot(M2)), u: 'ม้วน', pv: f(tot(M1)) }],
        table: { groups: [['ขาเข้า', 3], ['ระหว่างกระบวนการ', 4], ['', 1]], cols: ['QC', 'ตรวจรับ', 'รวม', 'ผลิตแผ่น', 'ไม่รับหมึก', 'อื่น ๆ', 'รวม', 'รวมทั้งหมด'], rows: rowPair(cell(M1), cell(M2)), small: true },
        chart: { title: 'จำนวน NCR รวม (ม้วน)', cats: ['รวม NCR'], s1: [tot(M1)], s2: [tot(M2)], d: 0 },
        text: [{ c: 1, t: (M1.ncr && M1.ncr.note) || '' }, { c: 2, t: (M2.ncr && M2.ncr.note) || '' }], drawer: 'manual'
      });
    }
    // 11 คงคลังม้วนเต็ม : เจ้าหน้าที่เลือก ช่วงเดือน-ปี ที่ซื้อ → นับม้วนเต็มใน Stock วันล่าสุดของแต่ละช่วงรายงาน แยกม้วนปกติ / ม้วนลูกค้า (ไม่เลือก = ทั้งปีของช่วงปัจจุบัน)
    {
      const has = o => o && o.m1 !== undefined && o.m1 !== '' && o.y !== undefined && o.y !== '';
      const MI = has(M2.idle) ? M2.idle : (has(M1.idle) ? M1.idle : null);
      let m1 = 1, m2 = 12, y = parts(S.p2.to).y;
      if (MI) { m1 = Math.min(12, Math.max(1, Math.round(num(MI.m1)))); m2 = MI.m2 === undefined || MI.m2 === '' ? m1 : Math.min(12, Math.max(1, Math.round(num(MI.m2)))); y = Math.round(num(MI.y)); if (y > 2400) y -= 543; if (m2 < m1) [m1, m2] = [m2, m1]; }
      const notTG = x => !/^TG/.test(String(x.grade || '').replace(/[\s-]/g, '').toUpperCase());   // ไม่รวมกระดาษเกรด TG
      const cnt = (rowsArr, cust) => rowsArr.filter(x => { if (x.roll_status !== 'full' || isCustomer(x) !== cust || !notTG(x)) return false; const bb = parseBuy(x.buy_date); return bb && bb.y === y && bb.m >= m1 && bb.m <= m2; }).length;
      const v = P => [false, true].map(cu => ({ b: cnt(P.sb.rows, cu), e: cnt(P.se.rows, cu) }));
      const a = v(A.P), c = v(B.P);   // [ปกติ, ลูกค้า]
      const use = z => z.b - z.e, f = n => fmt(n);
      sl.push({
        id: 'idle', name: 'คงคลังม้วนเต็ม', t1: 'คงคลังม้วนเต็ม', t2: `ช่วง ${m1 === m2 ? MON[m1 - 1] : MON[m1 - 1] + '–' + MON[m2 - 1]}\nปี ${y + 543}`,
        kpis: [{ l: 'ม้วนปกติคงเหลือ', v: f(c[0].e), u: 'ม้วน', pv: f(a[0].e) }, { l: 'ม้วนลูกค้าคงเหลือ', v: f(c[1].e), u: 'ม้วน', pv: f(a[1].e) }, { l: 'รวมคงเหลือ', v: f(c[0].e + c[1].e), u: 'ม้วน', pv: f(a[0].e + a[1].e) }],
        table: { groups: [['ม้วนปกติ', 2], ['ม้วนลูกค้า', 2]], cols: ['ใช้', 'คงเหลือ', 'ใช้', 'คงเหลือ'], rows: rowPair([f(use(a[0])), f(a[0].e), f(use(a[1])), f(a[1].e)], [f(use(c[0])), f(c[0].e), f(use(c[1])), f(c[1].e)]) },
        chart: { title: 'จำนวนม้วนที่ใช้ (ม้วน)', cats: ['ม้วนปกติ', 'ม้วนลูกค้า'], s1: [use(a[0]), use(a[1])], s2: [use(c[0]), use(c[1])], d: 0, w: 300 },
        chart2: { title: 'จำนวนม้วนคงเหลือ (ม้วน)', cats: ['ม้วนปกติ', 'ม้วนลูกค้า'], s1: [a[0].e, a[1].e], s2: [c[0].e, c[1].e], d: 0, w: 300 }, drawer: 'idle'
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
        chart: { title: 'เปอร์เซ็นต์ล่วงเวลา (% ของชั่วโมงปกติ)', cats: ['ล่วงเวลารวม', 'ล่วงเวลาผลิต', 'ล่วงเวลาสนับสนุน'], s1: [pct(a.ot, a.work), pct(a.otP, a.work), pct(a.otS, a.work)], s2: [pct(b.ot, b.work), pct(b.otP, b.work), pct(b.otS, b.work)], d: 2, suf: '%' }, drawer: 'ot'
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
      T.push(['รายวัน', both(R => tbl(['วันที่', 'ม้วนเต็ม', 'ม้วนเศษ', 'ตัน'], days(R.use.byDay).map(d => [dayLab(d), fmt(R.use.byDay[d].f), fmt(R.use.byDay[d].s), fmt(R.use.byDay[d].kg / 1000, 3)])))]);
      T.push(['ม้วนเศษตาม Dia.', both(R => tbl(['ช่วง Dia.', 'รายการ', 'ตัน', 'used=0'], Object.keys(R.use.bands).sort((x, y) => parseFloat(x) - parseFloat(y)).map(k => [k, fmt(R.use.bands[k].n), fmt(R.use.bands[k].kg / 1000, 3), fmt(R.use.bands[k].z)])))]);
      T.push(['วิธีแยก', `<p class="wk-note">เหมือนสูตร Excel เดิม: นับทุกรายการเบิกที่มีเลขม้วน (ไม่ตัดซ้ำ) · ม้วนเต็ม = Dia.ก่อนใช้งาน ≥ ${A.use.fullDia} · 36 ถึงต่ำกว่า ${A.use.fullDia} เป็นม้วนเศษ · ต่ำกว่า 36 เป็นม้วนรอกรอ (ไม่นับ) · เฉลี่ยต่อวัน = ยอดรวม ÷ จำนวนวันที่มีม้วน · ตัน = used_kgs ของรายการที่นับ<br>"น้ำหนักที่ใช้รวม" = used_kgs ทุกรายการที่ is_valid (รวมรายการที่ไม่มีเลขม้วน)<br>ไม่ถูกนับ — ก่อนหน้า: ไม่มีเลขม้วน ${fmt(A.use.noIsn)} รายการ (${fmt(A.use.noIsnKg / 1000, 3)} ตัน) · ไม่มี Dia. ${fmt(A.use.noDia)} · ม้วนรอกรอ (Dia.<36) ${fmt(A.use.rewindN)} รายการ (${fmt(A.use.rewindKg / 1000, 3)} ตัน) · ปัจจุบัน: ไม่มีเลขม้วน ${fmt(B.use.noIsn)} รายการ (${fmt(B.use.noIsnKg / 1000, 3)} ตัน) · ไม่มี Dia. ${fmt(B.use.noDia)} · ม้วนรอกรอ (Dia.<36) ${fmt(B.use.rewindN)} รายการ (${fmt(B.use.rewindKg / 1000, 3)} ตัน)</p>`]);
    } else if (kind === 'tg') {
      T.push(['สรุป', both(R => tbl(['รายการ', 'ม้วน'], [[`Stock ต้นงวด (${R.tg.beginDate ? rangeLabel(R.tg.beginDate, R.tg.beginDate) : 'ไม่พบ'})`, fmt(R.tg.begin)], ['+ รับเข้า (รวมสองแหล่ง ไม่นับซ้ำ)', fmt(R.tg.recv)], ['   · จากรายการรับเข้า', fmt(R.tg.recvRc)], ['   · เพิ่มใน Stock (ไม่อยู่ต้นงวด)', fmt(R.tg.recvSt)], [`− Stock วันสุดท้าย (${R.tg.endDate ? rangeLabel(R.tg.endDate, R.tg.endDate) : 'ไม่พบ'})`, fmt(R.tg.end)], ['= ใช้ไป', fmt(R.tg.used)]]))]);
      T.push(['เลขม้วนรับเข้า', both(R => tbl(['เลขม้วน (SN)'], R.tg.sns.map(x => [x])))]);
      T.push(['วิธีคำนวณ', `<p class="wk-note">เกรด ${TG_KEY} (เทียบชื่อเกรดในรายการรับเข้า และใน Stock) · ใช้ไป = Stock ต้นงวด (วันสุดท้ายก่อนเริ่มช่วง) + รับเข้า − Stock วันสุดท้ายของช่วง<br>ถ้าทุกค่าเป็น 0 ให้ตรวจว่าชื่อเกรดใน Stock เขียนเป็น ${TG_KEY} จริงหรือไม่</p>`]);
    } else if (kind === 'scrap') {
      T.push(['รายการ', both(R => tbl(['วันที่', 'ผู้ซื้อ', 'เที่ยว', 'มัด', 'กก.'], R.scrap.rows.map(x => [dayLab(x.log_date), x.buyer, fmt(num(x.trips) || 1), fmt(x.bundles), fmt(x.weight_kg, 1)])))]);
      T.push(['รายผู้ซื้อ', both(R => tbl(['ผู้ซื้อ', 'มัด', 'ตัน'], Object.keys(R.scrap.byBuyer).map(b => [b, fmt(R.scrap.byBuyer[b].bd), fmt(R.scrap.byBuyer[b].kg / 1000, 3)])))]);
    } else if (kind === 'waste') {
      T.push(['รายวัน (กก.)', both(R => tbl(['วันที่', 'ขาเข้า', '1–3 ชั้น', 'เกิน 3', 'เครื่องกรอ', 'โคนแกน'], days(R.waste.byDay).map(d => { const o = R.waste.byDay[d]; return [dayLab(d), ...['inb', 'w13', 'w4', 'cut', 'core'].map(k => fmt(o[k] || 0, 1))]; })))]);
    } else if (kind === 'stock') {
      T.push(['คงคลัง', both(R => tbl(['รายการ', 'ม้วน', 'ตัน'], [['ม้วนเต็ม', fmt(R.stock.full), fmt(R.stock.fullKg / 1000, 3)], ['ม้วนเศษ', fmt(R.stock.scrap), fmt(R.stock.scrapKg / 1000, 3)], ['ม้วนรอกรอ', fmt(R.stock.wait), R.stock.wait > 0 ? fmt(R.stock.waitKg / 1000, 3) : '-'], ['ข้อมูลของวันที่', R.stock.date ? rangeLabel(R.stock.date, R.stock.date) : 'ไม่พบ', '']]))]);
    } else if (kind === 'idle') {
      T.push(['วิธีคำนวณ', `<p class="wk-note">นับม้วนเต็มใน Stock (ไม่รวมกระดาษเกรด TG) วันล่าสุดของแต่ละช่วงรายงาน (ก่อนหน้า ${A.P.se.date ? rangeLabel(A.P.se.date, A.P.se.date) : 'ไม่พบ'} · ปัจจุบัน ${B.P.se.date ? rangeLabel(B.P.se.date, B.P.se.date) : 'ไม่พบ'}) ที่ซื้อ (buy date) ในช่วงเดือน/ปีที่เจ้าหน้าที่ระบุไว้ในปุ่ม "กรอกข้อมูลที่ไม่มีในระบบ" · แยกม้วนลูกค้า/ม้วนปกติ · ใช้ = Stock ต้นงวด − คงเหลือ (ต้นงวด ก่อนหน้า ${A.P.sb.date ? rangeLabel(A.P.sb.date, A.P.sb.date) : 'ไม่พบ'} · ปัจจุบัน ${B.P.sb.date ? rangeLabel(B.P.sb.date, B.P.sb.date) : 'ไม่พบ'}) · ถ้ายังไม่ระบุ แยกตามครึ่งปีอัตโนมัติ</p>`]);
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
    const W = c.w || 700, H = 274, L = 12, R = 12, T = 12, B = 56, n = c.cats.length, id = 'g' + (++gid), room = 100;
    const vals = [...c.s1, ...c.s2].filter(v => v != null); const mx = Math.max(...vals, 0) || 1;
    const pw = W - L - R, ph = H - T - B, slot = pw / n, bw = Math.min(36, slot * .17 + 8), y = v => T + ph - v / mx * (ph - room);
    const fv = (v, i) => fmt(v, c.dd ? c.dd[i] : c.d) + (c.suf || '');
    let g = `<defs><linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4dff"/><stop offset="1" stop-color="#1a1ad8" stop-opacity=".05"/></linearGradient><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffa21a"/><stop offset="1" stop-color="#ff5f00" stop-opacity=".22"/></linearGradient></defs>`;
    for (let i = 0; i <= 3; i++) { const yy = T + room + (ph - room) / 3 * i; g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#ffffff1a"/>`; }
    c.cats.forEach((cat, i) => {
      const cx = L + slot * (i + .5), a = c.s1[i], b = c.s2[i], gap = 4;
      const bar = (v, x, f, cap, tc) => v == null ? '' : `<rect x="${x}" y="${y(v)}" width="${bw}" height="${Math.max(2, T + ph - y(v))}" rx="3" fill="url(#${id}${f})"/><rect x="${x}" y="${y(v)}" width="${bw}" height="3" rx="1.5" fill="${cap}"/><text transform="translate(${x + bw / 2 + 5},${y(v) - 8}) rotate(-90)" font-size="19" font-weight="800" fill="${tc}" stroke="${tc}" stroke-width=".3">${fv(v, i)}</text>`;
      g += c.only2 ? bar(b, cx - bw / 2, 'b', C2, C2T) : bar(a, cx - bw - gap / 2, 'a', '#5f73ff', C1T) + bar(b, cx + gap / 2, 'b', C2, C2T);
      const sp = cat.indexOf(' ', Math.floor(cat.length / 2) - 4), two = cat.length > 9 && cat.includes(' ') && slot < 190, fs = n > 4 ? 15 : 17;
      if (two) { let k = cat.lastIndexOf(' ', Math.ceil(cat.length / 2) + 2); if (k < 1) k = cat.indexOf(' '); g += `<text x="${cx}" y="${H - 34}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#fff"><tspan x="${cx}">${esc(cat.slice(0, k))}</tspan><tspan x="${cx}" dy="${fs + 3}">${esc(cat.slice(k + 1))}</tspan></text>`; }
      else g += `<text x="${cx}" y="${H - 18}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#fff">${esc(cat)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" class="wk-svg">${g}</svg>`;
  }
  function tableHtml(t) {
    const s = t.small ? ' sm' : '';
    const gh = t.groups.some(g => g[0]) ? `<tr class="g">${(t.firstCol ? '' : '<th></th>')}${t.groups.map(g => `<th colspan="${g[1]}">${g[0] ? `<span class="gl">${esc(g[0])}</span>` : ''}</th>`).join('')}</tr>` : '';
    const ch = `<tr class="c">${t.firstCol ? '' : '<th></th>'}${t.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>`;
    const body = t.rows.map(r => `<tr class="r"><td class="lab">${r.dot ? `<i class="d${r.dot}"></i>` : ''}${esc(r.lab)}</td>${r.vals.map(v => `<td class="v${v.c}">${esc(v.t)}</td>`).join('')}</tr>`).join('');
    return `<table class="wk-t${s}">${gh}${ch}${body}</table>`;
  }
  const legendHtml = only2 => `<div class="wk-lg">${only2 ? '' : `<span><i class="d1"></i>ก่อนหน้า · ${esc(S.L1)}</span>`}<span><i class="d2"></i>ปัจจุบัน · ${esc(S.L2)}</span></div>`;
  function slideHtml(s) {
    const foot = `ครั้งที่ ${esc(S.no || '-')} · ${esc(S.L2)}`;
    if (s.kind === 'cover') {
      const a = parts(S.p2.from), b = parts(S.p2.to);
      return `<div class="wk-sl wk-cover"><div class="ph"></div><div class="br tl"></div><div class="br br2"></div><img class="lg" src="img/logo-sd-white.png" alt=""><div class="k">รายงานประจำสัปดาห์ · ครั้งที่ ${esc(S.no || '-')}</div><h1>แผนก คลัง<b>ลูกกระดาษ</b></h1><div class="pills"><span class="o">${a ? `${a.d} ${MON[a.m - 1]} ${yy(a.y)}` : ''}</span><em>→</em><span class="f">${b ? `${b.d} ${MON[b.m - 1]} ${yy(b.y)}` : ''}</span></div><div class="co">S&amp;D Industries Co., Ltd.</div></div>`;
    }
    if (s.kind === 'thanks') return `<div class="wk-sl wk-cover wk-thx"><div class="ph"></div><div class="br tl"></div><div class="br br2"></div><h1>Thank <b>you</b></h1><div class="k">แผนกคลังลูกกระดาษ · S&amp;D Industries Co., Ltd.</div></div>`;
    const hit = `data-open="${s.drawer}"`;
    return `<div class="wk-sl${s.id === 'ot' ? ' wk-ot' : ''}"><div class="lp"><div class="dots"><i class="o"></i><i class="w"></i><i class="g"></i></div><div class="tt"${(() => { const m = x => Math.max(...x.split('\n').map(z => z.length)); return m(s.t1) > 12 ? ` style="font-size:${Math.min(30, Math.floor(194 / (m(s.t1) * .5)))}px"` : ''; })()}>${esc(s.t1)}<br><b${(() => { const m = Math.max(...s.t2.split('\n').map(z => z.length)); const f = Math.min(30, Math.floor(194 / (m * .56))), t = Math.max(...s.t1.split('\n').map(z => z.length)) > 12 ? Math.min(30, Math.floor(194 / (Math.max(...s.t1.split('\n').map(z => z.length)) * .5))) : 30; return f < t ? ` style="font-size:${f}px"` : ''; })()}>${esc(s.t2).replace(/\n/g, '<br>')}</b></div>
      <div class="kp" ${hit}>${s.kpis.map(k => `<div class="k"><div class="l">${esc(k.l)}</div><div class="v">${esc(k.v)}<small>${esc(k.u)}</small></div>${k.pv == null ? '' : `<div class="pv">ก่อนหน้า ${esc(k.pv)} ${k.pv.endsWith('%') ? '' : esc(k.u)}</div>`}</div>`).join('')}</div>
      <div class="ft">${foot}</div><div class="nb">${s.n}</div></div>
      <div class="rp"><div class="tw" ${hit}>${tableHtml(s.table)}</div>
      ${s.text ? `<div class="nc">${s.text.map(x => `<div class="c${x.c}"><i class="d${x.c}"></i>${x.t ? esc(x.t) : '<em>ยังไม่ได้กรอกปัญหาที่พบ</em>'}</div>`).join('')}</div>` : ''}
      ${s.chart2 ? `<div class="lgr">${legendHtml()}</div>` : ''}<div class="cr">${[s.chart, s.chart2].filter(Boolean).map((c, i) => `<div class="cd" style="flex:${c.w || 1}" ${hit}><div class="ch"><b>${esc(c.title)}</b>${i === 0 && !s.chart2 ? legendHtml(s.cur) : ''}</div>${chartSvg(c)}</div>`).join('')}</div>
      </div></div>`;
  }

  // ---------- หน้าจอ ----------
  function fitStage() {
    const st = $('wkStage'), box = $('wkMain'); if (!st || !box) return;
    const sc = Math.min((box.clientWidth - 28) / 960, (box.clientHeight - 64) / 540, 1.6);
    st.style.transform = `scale(${sc})`; st.parentElement.style.width = 960 * sc + 'px'; st.parentElement.style.height = 540 * sc + 'px';
  }
  function renderAll() {
    const root = $('wkBody'); if (!root) return; const fl0 = root.querySelector('.fl'), keepTop = fl0 ? fl0.scrollTop : 0;
    if (!S.D) { root.innerHTML = '<p class="wk-msg">เลือกช่วงวันที่แล้วกด "สร้างรายงาน"</p>'; return; }
    const on = S.slides.filter(s => !S.off[s.id]);
    if (S.cur >= S.slides.length) S.cur = 0;
    const th = S.slides.map((s, i) => `<div class="th${i === S.cur ? ' on' : ''}${S.off[s.id] ? ' off' : ''}" data-i="${i}"><span class="no">${s.n}</span><div class="mini"><div style="transform:scale(.2042)">${slideHtml(s)}</div></div><button class="eye" data-eye="${s.id}" title="${S.off[s.id] ? 'เปิดสไลด์นี้' : 'ซ่อนสไลด์นี้ (ไม่ส่งออก)'}">${S.off[s.id] ? 'ซ่อน' : 'แสดง'}</button><span class="nm">${esc(s.name)}</span></div>`).join('');
    root.innerHTML = `<div class="wk-ed${S.thumbs ? '' : ' col'}"><aside class="wk-fs"><div class="fh"><b>สไลด์ (${on.length}/${S.slides.length})</b><button id="wkCol" title="ย่อ/ขยายรายการสไลด์">${S.thumbs ? '«' : '»'}</button></div><div class="fl">${th}</div></aside>
      <section class="wk-main" id="wkMain"><div class="wk-sw"><div id="wkStage" class="wk-stage">${slideHtml(S.slides[S.cur])}</div></div><div class="wk-hint">กดที่ตารางหรือกราฟเพื่อดูข้อมูลที่นำมาสรุป</div></section>
      <aside class="wk-dr hidden" id="wkDr"></aside></div>`;
    const fl1 = root.querySelector('.fl'); if (fl1) fl1.scrollTop = keepTop;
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
    { k: 'glue', t: 'กระดาษกาว 1 หน้า (ม้วน)', f: [['u15', 'ใช้ 1.5"'], ['u2', 'ใช้ 2"'], ['wait', 'ม้วนรอกรอคงคลัง (ใช้เมื่อระบบไม่มีข้อมูล)']] },
    { k: 'ncr', t: 'NCR (ม้วน)', f: [['inq', 'ขาเข้า · QC'], ['insp', 'ขาเข้า · ตรวจรับ'], ['sheet', 'ระหว่างกระบวนการ · ผลิตแผ่น'], ['ink', 'ระหว่างกระบวนการ · ไม่รับหมึก'], ['oth', 'ระหว่างกระบวนการ · อื่น ๆ'], ['note', 'ปัญหาที่พบ (ข้อความ)', 'text']] },
    { k: 'idle', only: 2, t: 'คงคลังม้วนเต็ม — เลือกช่วงเดือน/ปีที่ซื้อ (ใช้กับทั้ง 2 ช่วง · แยกม้วนปกติ/ม้วนลูกค้าให้อัตโนมัติ)', f: [['m1', 'จากเดือน', 'mon'], ['m2', 'ถึงเดือน', 'mon'], ['y', 'ปี พ.ศ.', 'yr']] }
  ];
  function openManual() {
    let m = $('wkMan'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'wkMan'; m.className = 'wk-mo';
    const curV = (i, sec, k) => { const o = ((sec.k === 'idle' && !S.man[i].idle) ? S.man[1].idle : S.man[i][sec.k]) || {}; return o[k] == null ? '' : String(o[k]); };
    const selHtml = (i, sec, k, ty) => { const cv = curV(i, sec, k), yb = new Date().getFullYear() + 543, opts = ty === 'mon' ? MON.map((n, x) => [String(x + 1), n]) : Array.from({ length: 8 }, (_, x) => [String(yb + 1 - x), String(yb + 1 - x)]); return `<select data-p="${i}" data-s="${sec.k}" data-k="${k}"><option value="">— เลือก —</option>${opts.map(([v, t]) => `<option value="${v}"${v === cv ? ' selected' : ''}>${t}</option>`).join('')}</select>`; };
    const col = i => MAN_FIELDS.filter(sec => !sec.only || sec.only === i).map(sec => `<fieldset><legend>${esc(sec.t)}</legend>${sec.f.map(([k, l, ty]) => ty === 'mon' || ty === 'yr' ? `<label>${esc(l)}${selHtml(i, sec, k, ty)}</label>` : `<label>${esc(l)}<input data-p="${i}" data-s="${sec.k}" data-k="${k}" ${ty === 'text' ? 'type="text"' : 'type="number" step="any" min="0"'} value="${esc((((sec.k === 'idle' && !S.man[i].idle) ? S.man[1].idle : S.man[i][sec.k]) || {})[k] == null ? '' : (((sec.k === 'idle' && !S.man[i].idle) ? S.man[1].idle : S.man[i][sec.k]) || {})[k])}"></label>`).join('')}</fieldset>`).join('');
    m.innerHTML = `<div class="box"><div class="hd"><b>กรอกข้อมูลที่ไม่มีในระบบ</b><button id="wkManX">✕</button></div><p class="wk-note">บันทึกแยกตามช่วงวันที่ · เว้นว่าง = ไม่มีข้อมูล (แสดงเป็น "-")</p><div class="cols"><div><h4 class="p1"><i></i>ก่อนหน้า · ${esc(rangeLabel(S.p1.from, S.p1.to))}</h4>${col(1)}</div><div><h4 class="p2"><i></i>ปัจจุบัน · ${esc(rangeLabel(S.p2.from, S.p2.to))}</h4>${col(2)}</div></div><div class="ft"><span id="wkManMsg"></span><button id="wkManSave" class="wk-b o">บันทึก</button></div></div>`;
    document.body.appendChild(m);
    m.querySelector('#wkManX').onclick = () => m.remove();
    m.querySelector('#wkManSave').onclick = async () => {
      const out = { 1: {}, 2: {} };
      m.querySelectorAll('input,select').forEach(i => { const p = i.dataset.p, s = i.dataset.s; out[p][s] = out[p][s] || {}; out[p][s][i.dataset.k] = i.value.trim(); });
      const msg = m.querySelector('#wkManMsg'); msg.textContent = 'กำลังบันทึก...';
      try {
        for (const i of [1, 2]) for (const sec of MAN_FIELDS) {
          const P = S['p' + i], val = out[i][sec.k]; if (!val) continue;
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
    g.strokeStyle = 'rgba(255,255,255,.025)'; g.lineWidth = 1; for (let x = 0; x < 1920; x += 80) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 1080); g.stroke(); } for (let y = 0; y < 1080; y += 80) { g.beginPath(); g.moveTo(0, y); g.lineTo(1920, y); g.stroke(); }
    gr = g.createRadialGradient(480, 1080, 0, 480, 1080, 700); gr.addColorStop(0, 'rgba(255,122,26,.4)'); gr.addColorStop(1, 'rgba(255,122,26,0)'); g.fillStyle = gr; g.fillRect(0, 0, 1920, 1080);
    return c.toDataURL('image/png');
  }
  const toDataUrl = url => fetch(url).then(r => r.blob()).then(b => new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); })).catch(() => null);
  // ---------- ส่งออก PPT แบบภาพ (แต่ละสไลด์เป็นภาพเต็มหน้า ตรงกับที่เห็นบนเว็บ · แก้ไขใน PowerPoint ไม่ได้) ----------
  function loadImgLib() {
    return new Promise((res, rej) => {
      if (window.htmlToImage) return res();
      const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
      sc.onload = () => window.htmlToImage ? res() : rej(new Error('โหลดตัวแปลงภาพไม่สำเร็จ')); sc.onerror = () => rej(new Error('โหลดตัวแปลงภาพไม่สำเร็จ (ตรวจอินเทอร์เน็ต)'));
      document.head.appendChild(sc);
    });
  }
  // ฝังฟอนต์ Sarabun (จาก Google Fonts ที่เว็บโหลดอยู่แล้ว) เป็น data URL เพื่อให้ภาพสไลด์ใช้ฟอนต์เดียวกับบนเว็บ
  async function buildFontCss() {
    const hrefs = [...document.querySelectorAll('link[rel="stylesheet"]')].map(l => l.href).filter(h => /fonts\.googleapis\.com/.test(h) || /__fontcss/.test(h));
    let all = '';
    for (const h of hrefs) {
      let css = await (await fetch(h)).text();
      const blocks = css.split('}').map(b => b.trim()).filter(b => /@font-face/.test(b) && /Sarabun/i.test(b)).map(b => b + '}');
      css = blocks.join('\n');
      const urls = [...new Set([...css.matchAll(/url\(([^)]+)\)/g)].map(m => m[1].replace(/['"]/g, '').trim()))].filter(u => !/^data:/.test(u));
      const datas = await Promise.all(urls.map(u => toDataUrl(u)));
      urls.forEach((u, k) => { if (datas[k]) css = css.split(u).join(datas[k]); });
      all += css + '\n';
    }
    return all;
  }
  async function exportPptImg() {
    if (!S.D) { setMsg('ยังไม่ได้สร้างรายงาน', 1); return; }
    const btn = $('wkPpt'); btn.disabled = true; setMsg('กำลังสร้างไฟล์ PPT (ภาพ)...');
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-12000px;top:0;width:960px;height:540px;pointer-events:none';
    try {
      await Promise.all([loadLib(), loadImgLib()]);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const root = $('tab-weekly') || document.body; root.appendChild(host);
      const pres = new PptxGenJS(); pres.layout = 'LAYOUT_WIDE'; pres.title = `รายงานประจำสัปดาห์ ครั้งที่ ${S.no}`;
      const list = S.slides.filter(x => !S.off[x.id]); let i = 0, fontCss = null;
      for (const s of list) {
        i++; setMsg(`กำลังสร้างภาพสไลด์ ${i}/${list.length}...`);
        host.innerHTML = slideHtml(s);
        const el = host.firstElementChild;
        try { await Promise.all(['400', '600', '700', '800'].map(w => document.fonts.load(`${w} 20px Sarabun`, 'กขค แผนก 0123 ABC'))); await document.fonts.ready; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); } catch (e) { /* ข้าม */ }
        // รอรูปในสไลด์โหลดให้ครบ (ภาพปก/โลโก้)
        await Promise.all([...el.querySelectorAll('img')].map(im => im.complete ? 1 : new Promise(r => { im.onload = im.onerror = r; })));
        if (fontCss == null) { try { fontCss = await buildFontCss(); } catch (e) { console.warn('font embed', e); fontCss = ''; } if (!/@font-face/.test(fontCss)) { try { fontCss = await window.htmlToImage.getFontEmbedCSS(el); } catch (e) { fontCss = ''; } } }
        const opt = { pixelRatio: 3, quality: 0.97, width: 960, height: 540, backgroundColor: '#030b1d', fontEmbedCSS: fontCss, imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' };
        const url = await window.htmlToImage.toJpeg(el, opt);   // 2880×1620 (3 เท่า) คุณภาพ 97% — คมและไฟล์ไม่ใหญ่เกินไป
        const sd = pres.addSlide(); sd.addImage({ data: url, x: 0, y: 0, w: 13.333, h: 7.5 });
      }
      await pres.writeFile({ fileName: `รายงานประจำสัปดาห์_ครั้งที่${S.no || ''}_${S.p2.from}_${S.p2.to}.pptx` });
      setMsg('');
    } catch (e) { console.error(e); setMsg('ส่งออก PPT ไม่สำเร็จ: ' + (e.message || e), 1); }
    host.remove(); btn.disabled = false;
  }
  async function exportPpt() {
    if (!S.D) { setMsg('ยังไม่ได้สร้างรายงาน', 1); return; }
    const btn = $('wkPptE'); btn.disabled = true; setMsg('กำลังสร้างไฟล์ PPT...');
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
            sd.addText([{ text: 'แผนก คลัง', options: { color: 'FFFFFF' } }, { text: 'ลูกกระดาษ', options: { color: 'FFA21A' } }], { x: 0.8, y: 2.7, w: 11.5, h: 1.6, fontFace: 'Leelawadee UI', fontSize: 58, bold: true, valign: 'middle', lineSpacingMultiple: 1.2, margin: 0 });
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
        sd.addText([{ text: s.t1, options: { color: 'FFFFFF', breakLine: true } }, ...s.t2.split('\n').map((x, i, ar) => ({ text: x, options: { color: 'FFA21A', breakLine: i < ar.length - 1 } }))], { x: X(24), y: X(34), w: X(250), h: X(100), fontFace: F, fontSize: 26, bold: true, valign: 'top' });
        s.kpis.forEach((k, i) => {
          const y = X(150 + i * 110);
          sd.addShape(pres.ShapeType.rect, { x: X(24), y, w: X(4), h: X(92), fill: { color: 'FFA21A' }, line: { color: 'FFA21A', width: 0 } });
          sd.addText(k.l, { x: X(38), y, w: X(240), h: X(24), fontFace: F, fontSize: 12, bold: true, color: 'FFFFFF' });
          sd.addText([{ text: k.v, options: { fontSize: 30, bold: true, color: 'FFFFFF' } }, { text: ' ' + k.u, options: { fontSize: 13, bold: true, color: 'FFFFFF' } }], { x: X(38), y: y + X(24), w: X(240), h: X(42), fontFace: F });
          if (k.pv != null) sd.addText(`ก่อนหน้า ${k.pv} ${k.pv.endsWith('%') ? '' : k.u}`, { x: X(38), y: y + X(66), w: X(240), h: X(24), fontFace: F, fontSize: 11.5, bold: true, color: '7DB6FF' });
        });
        sd.addText(`ครั้งที่ ${S.no || '-'} · ${S.L2}`, { x: X(24), y: X(500), w: X(200), h: X(24), fontFace: F, fontSize: 10.5, color: 'FFFFFF' });
        sd.addShape(pres.ShapeType.roundRect, { x: X(238), y: X(494), w: X(36), h: X(30), fill: { color: 'FF8A00' }, line: { color: 'FF8A00', width: 0 }, rectRadius: 0.06 });
        sd.addText(String(s.n), { x: X(238), y: X(494), w: X(36), h: X(30), fontFace: F, fontSize: 13, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle' });
        // ตาราง
        const t = s.table, hdr = (txt, o = {}) => ({ text: txt, options: Object.assign({ bold: true, color: 'E3EFFF', fontFace: F, fontSize: t.small ? 10.5 : 12, align: 'center', valign: 'middle', border: [{ type: 'none' }, { type: 'none' }, { type: 'solid', pt: 1.5, color: '6FB0FF' }, { type: 'none' }] }, o) });
        const rows = [];
        if (t.groups.some(g => g[0])) rows.push([...(t.firstCol ? [] : [hdr('', { border: [{ type: 'none' }, { type: 'none' }, { type: 'none' }, { type: 'none' }] })]), ...t.groups.map(g => hdr(g[0], { colspan: g[1], fontSize: 10.5, border: g[0] ? [{ type: 'none' }, { type: 'none' }, { type: 'solid', pt: 0.75, color: '6FB0FF' }, { type: 'none' }] : [{ type: 'none' }, { type: 'none' }, { type: 'none' }, { type: 'none' }] }))]);
        rows.push([...(t.firstCol ? [] : [hdr('')]), ...t.cols.map(c => hdr(c))]);
        t.rows.forEach(r => rows.push([{ text: r.lab, options: { color: 'FFFFFF', bold: true, fontFace: F, fontSize: t.small ? 10 : 11.5, fill: { color: 'FFFFFF', transparency: 90 }, valign: 'middle' } }, ...r.vals.map(v => ({ text: v.t, options: { bold: true, fontFace: F, fontSize: t.small ? 11 : 13.5, align: 'center', valign: 'middle', color: v.c === 1 ? '7DB6FF' : 'FFA933', fill: { color: 'FFFFFF', transparency: 90 } } }))]));
        const nc = (t.firstCol ? 0 : 1) + t.cols.length, first = t.small ? 1.9 : 1.7, rest = (X(630) - first) / (nc - 1);
        sd.addTable(rows, { x: X(310), y: X(24), w: X(630), colW: [first, ...Array(nc - 1).fill(rest)], rowH: 0.34 });
        let cy = 215;
        if (s.text) { s.text.forEach((x, i) => sd.addText(`${i ? 'ปัจจุบัน' : 'ก่อนหน้า'}: ${x.t || '(ยังไม่ได้กรอกปัญหาที่พบ)'}`, { x: X(310), y: X(190 + i * 30), w: X(630), h: X(28), fontFace: F, fontSize: 11, bold: true, color: x.c === 1 ? '7DB6FF' : 'FFA933' })); cy = 258; }
        // กราฟ
        const cs = [s.chart, s.chart2].filter(Boolean), tw = cs.reduce((q, c) => q + (c.w || 1), 0), cw = 630 - 12 * (cs.length - 1); let cx0 = 310;
        cs.forEach((c, i) => {
          const wpx = cw * (c.w || 1) / tw;
          sd.addShape(pres.ShapeType.roundRect, { x: X(cx0), y: X(cy), w: X(wpx), h: X(520 - cy), fill: { color: 'FFFFFF', transparency: 92 }, line: { color: 'FFFFFF', width: 0.75, transparency: 80 }, rectRadius: 0.15 });
          sd.addText(c.title, { x: X(cx0 + 12), y: X(cy + 6), w: X(wpx - 24), h: X(26), fontFace: F, fontSize: 12, bold: true, color: 'FFFFFF' });
          if (i === 0) sd.addText([...(s.cur ? [] : [{ text: '● ', options: { color: '3A4DFF' } }, { text: `ก่อนหน้า · ${S.L1}   `, options: { color: 'FFFFFF' } }]), { text: '● ', options: { color: 'FFA21A' } }, { text: `ปัจจุบัน · ${S.L2}`, options: { color: 'FFFFFF' } }], { x: X(cx0 + 12), y: X(cy + 30), w: X(wpx - 24), h: X(20), fontFace: F, fontSize: 9, align: 'left' });
          const z = v => v == null ? 0 : v, code = c.suf ? '0.00"%"' : (c.dd ? '#,##0.###' : (c.d ? '#,##0.' + '0'.repeat(c.d) : '#,##0'));
          sd.addChart(pres.charts.BAR, [...(c.only2 ? [] : [{ name: `ก่อนหน้า ${S.L1}`, labels: c.cats, values: c.s1.map(z) }]), { name: `ปัจจุบัน ${S.L2}`, labels: c.cats, values: c.s2.map(z) }], {
            x: X(cx0 + 6), y: X(cy + 50), w: X(wpx - 12), h: X(520 - cy - 56), barDir: 'col', barGapWidthPct: 160, chartColors: c.only2 ? ['FF8A00'] : ['2A2FE8', 'FF8A00'], showLegend: false, showValue: true,
            dataLabelColor: 'FFFFFF', dataLabelFontBold: true, dataLabelFontSize: 11, dataLabelFormatCode: code, catAxisLabelColor: 'FFFFFF', catAxisLabelFontBold: true, catAxisLabelFontSize: 10.5, catAxisLabelFontFace: F,
            valAxisHidden: true, valGridLine: { color: 'FFFFFF', size: 0.25, style: 'solid' }, catGridLine: { style: 'none' }
          });
          cx0 += wpx + 12;
        });
      }
      await pres.writeFile({ fileName: `รายงานประจำสัปดาห์_ครั้งที่${S.no || ''}_${S.p2.from}_${S.p2.to}.pptx` });
      setMsg('');
    } catch (e) { console.error(e); setMsg('ส่งออก PPT ไม่สำเร็จ: ' + (e.message || e), 1); }
    btn.disabled = false;
  }


  // ---------- ส่งออก Excel (รูปแบบเดียวกับไฟล์รายงานประจำสัปดาห์เดิม : ตารางรายวัน + สรุป 3.4.1–3.4.3) ----------
  const COLS = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };   // 0 -> A
  async function dailyFull(P) {   // จำนวนม้วนเต็มคงคลังรายวัน (นับจาก stock_balance ของวันนั้น ๆ)
    const out = {};
    for (let d = P.from; d <= P.to; d = addDays(d, 1)) {
      const { count, error } = await supabase.from('stock_balance').select('stock_date', { count: 'exact', head: true }).eq('stock_date', d).eq('roll_status', 'full');
      out[d] = (!error && count) ? count : null;
    }
    return out;
  }
  function addSheet(wb, R, man, stockD, label) {
    const P = R.P, days = []; for (let d = P.from; d <= P.to; d = addDays(d, 1)) days.push(d);
    const n = days.length, f1 = 6, l1 = 5 + n, tot = 6 + n, avgR = 7 + n, b = 8 + n;
    const name = label.replace(/[\\\/\?\*\[\]:]/g, '').slice(0, 31);
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', xSplit: 1, ySplit: 5 }] });
    const font = { name: 'Angsana New', size: 16 };
    const merged = [], put = (a, v, o) => { const c = ws.getCell(a); c.value = v; if (o && o.fmt) c.numFmt = o.fmt; if (o && o.b) c.font = { ...font, bold: true }; return c; };
    const mg = a => { ws.mergeCells(a); merged.push(a); };
    // หัวตาราง
    put('A1', 'แผนกคลังลูกกระดาษ', { b: 1 }); mg('A1:E1'); put('A2', 'ระหว่างวันที่'); put('C2', rangeLabel(P.from, P.to)); mg('C2:E2');
    [['A3', 'รับเข้า', 'A3:C3'], ['D3', 'จ่ายออก', 'D3:Q3'], ['R3', 'คงคลัง', 'R3:R4'], ['S3', 'เศษอัด', 'S3:T4'], ['U3', 'กระดาษฉีกขาด (ตัน)', 'U3:Z3'], ['AA3', 'NCR', 'AA3:AE3'],
      ['A4', 'วันที่', 'A4:A5'], ['D4', 'ลูกเต็ม', 'D4:J4'], ['K4', 'ลูกเศษ', 'K4:Q4'], ['AA4', 'ขาเข้า', 'AA4:AB4'], ['AC4', 'ระหว่างกระบวนการ', 'AC4:AE4']].forEach(([a, v, m]) => { put(a, v, { b: 1 }); mg(m); });
    put('B4', 'จำนวน'); put('C4', 'จำนวน');
    ['ม้วน', 'คัน', 'C1/ช', 'C1/บ', 'C2/ช', 'C2/บ', 'C3/ช', 'C3/บ', 'รวม', 'C1/ช', 'C1/บ', 'C2/ช', 'C2/บ', 'C3/ช', 'C3/บ', 'รวม', 'ม้วน', 'มัด', 'ตัน', 'เข้า', '1-3 ชั้น', 'เกิน 3 ชั้น', 'เครื่องกรอ', 'โคนแกน', '', 'QC', 'ตรวจรับ', 'ผลิตแผ่น', 'ไม่รับหมึก', 'อื่น ๆ'].forEach((v, i) => { if (v) put(COLS(1 + i) + '5', v, { b: 1 }); });
    // รายวัน
    const MK = ['C1/1', 'C1/2', 'C2/1', 'C2/2', 'C3/1', 'C3/2'];
    days.forEach((d, i) => {
      const r = f1 + i, p = parts(d), dd = R.recv.byDay[d], cd = R.use.byDayM[d], sc = R.scrap.rows.filter(x => x.log_date === d), w = R.waste.byDay[d] || {};
      put('A' + r, new Date(Date.UTC(p.y, p.m - 1, p.d)), { fmt: 'd-mmm' });
      if (dd) put('B' + r, dd.n); if (R.trips.byDay[d]) put('C' + r, R.trips.byDay[d]);
      if (cd) {
        MK.forEach((m, k) => { if (cd.full[m] != null) put(COLS(3 + k) + r, cd.full[m]); if (cd.part[m] != null) put(COLS(10 + k) + r, cd.part[m]); });
        put('J' + r, { formula: `SUM(D${r}:I${r})` }); put('Q' + r, { formula: `SUM(K${r}:P${r})` });
      }
      if (stockD[d] != null) put('R' + r, stockD[d]);
      if (sc.length) { put('S' + r, sc.reduce((a, x) => a + num(x.bundles), 0)); put('T' + r, sc.reduce((a, x) => a + num(x.weight_kg), 0) / 1000, { fmt: '0.000' }); }
      [['U', 'inb'], ['V', 'w13'], ['W', 'w4'], ['X', 'cut'], ['Y', 'core']].forEach(([c, k]) => { if (w[k] != null) put(c + r, w[k] / 1000, { fmt: '0.000' }); });
    });
    put('A' + tot, 'รวม', { b: 1 }); put('A' + avgR, 'Average', { b: 1 });
    for (let c = 1; c <= 30; c++) { const L = COLS(c); if (L === 'R') continue; put(L + tot, { formula: `SUM(${L}${f1}:${L}${l1})` }, { fmt: ['T', 'U', 'V', 'W', 'X', 'Y'].includes(L) ? '0.000' : '#,##0' }); put(L + avgR, { formula: `IFERROR(AVERAGE(${L}${f1}:${L}${l1}),0)` }, { fmt: ['T', 'U', 'V', 'W', 'X', 'Y'].includes(L) ? '0.000' : '#,##0' }); }
    // ---- สรุป 3.4.1 ----
    put('A' + b, '3.4.1  ระหว่างวันที่', { b: 1 }); put('C' + b, rangeLabel(P.from, P.to));
    const H = (a, v, m) => { put(a, v, { b: 1 }); if (m) mg(m); };
    H('A' + (b + 1), 'ม้วนกระดาษรับเข้า', `A${b + 1}:F${b + 1}`); H('G' + (b + 1), 'กระดาษฉีกขาด (ตัน)', `G${b + 1}:L${b + 1}`); H('M' + (b + 1), 'ส่งเศษอัด', `M${b + 1}:N${b + 2}`); H('O' + (b + 1), 'เฉลี่ย'); H('P' + (b + 1), '', `P${b + 1}:S${b + 1}`);
    H('A' + (b + 2), 'รวม'); H('B' + (b + 2), 'เฉลี่ย/วัน'); H('D' + (b + 2), 'รวม'); H('E' + (b + 2), 'เฉลี่ย/วัน'); H('G' + (b + 2), 'ขาเข้า', `G${b + 2}:G${b + 3}`); H('H' + (b + 2), 'เศษที่นำไปอัดเศษ', `H${b + 2}:L${b + 2}`); H('O' + (b + 2), 'ต่อมัด'); H('P' + (b + 2), 'ขนาดปกติ', `P${b + 2}:Q${b + 2}`); H('R' + (b + 2), 'ขนาดพิเศษ', `R${b + 2}:S${b + 2}`);
    ['ม้วน', '', '', 'คัน', 'คัน'].forEach((v, i) => { if (v) put(COLS(i) + (b + 3), v, { b: 1 }); });
    put('B' + (b + 3), 'ม้วน', { b: 1 }); [['H', '1-3 ชั้น'], ['I', 'เกิน 3 ชั้น'], ['J', 'เครื่องกรอ'], ['K', 'โคนแกน'], ['L', 'รวม'], ['M', 'มัด'], ['N', '(ตัน)'], ['O', 'กก.'], ['P', 'ใช้'], ['Q', 'คงเหลือ'], ['R', 'ใช้'], ['S', 'คงเหลือ']].forEach(([c, v]) => put(c + (b + 3), v, { b: 1 }));
    const v1 = b + 4;
    put('A' + v1, { formula: `B${tot}` }); put('B' + v1, { formula: `B${avgR}` }); put('D' + v1, { formula: `C${tot}` }); put('E' + v1, { formula: `C${avgR}` });
    [['G', 'U'], ['H', 'V'], ['I', 'W'], ['J', 'X'], ['K', 'Y']].forEach(([c, s]) => put(c + v1, { formula: `${s}${tot}` }, { fmt: '0.000' }));
    put('L' + v1, { formula: `SUM(H${v1}:K${v1})` }, { fmt: '0.000' }); put('M' + v1, { formula: `S${tot}` }); put('N' + v1, { formula: `T${tot}` }, { fmt: '0.000' }); put('O' + v1, { formula: `IFERROR(N${v1}*1000/M${v1},0)` }, { fmt: '0' });
    const ig = Object.keys(R.idle).sort()[0], g0 = ig ? R.idle[ig] : null, HALF = { 1: 'ม.ค.–มิ.ย.', 2: 'ก.ค.–ธ.ค.' };
    if (g0) { put('P' + (b + 1), `STOCK เก่า ${HALF[g0.h]} ${g0.y + 543}`, { b: 1 }); put('P' + v1, g0.gen.b - g0.gen.e); put('Q' + v1, g0.gen.e); put('R' + v1, g0.cust.b - g0.cust.e); put('S' + v1, g0.cust.e); }
    // ยอดใช้ม้วน / NCR / TG
    H('A' + (b + 6), 'ยอดใช้ม้วน', `A${b + 6}:F${b + 6}`); H('G' + (b + 6), 'กระดาษ NCR (ม้วน)', `G${b + 6}:O${b + 6}`); H('P' + (b + 6), 'กระดาษรวมเกรด (TG)', `P${b + 6}:R${b + 7}`); H('S' + (b + 6), 'กระดาษ K รวมเกรด', `S${b + 6}:V${b + 7}`); H('W' + (b + 6), 'เฉลี่ย', `W${b + 6}:X${b + 6}`); H('Y' + (b + 6), 'เฉลี่ย', `Y${b + 6}:Z${b + 6}`);
    H('A' + (b + 7), 'เต็ม', `A${b + 7}:C${b + 7}`); H('D' + (b + 7), 'เศษ', `D${b + 7}:F${b + 7}`); H('G' + (b + 7), 'ขาเข้า', `G${b + 7}:I${b + 7}`); H('J' + (b + 7), 'ระหว่างกระบวนการ', `J${b + 7}:M${b + 7}`); H('N' + (b + 7), 'รวม NCR', `N${b + 7}:O${b + 7}`); H('W' + (b + 7), 'ลูกเศษ', `W${b + 7}:X${b + 7}`); H('Y' + (b + 7), 'ลูกเต็ม', `Y${b + 7}:Z${b + 7}`);
    const h8 = b + 8; H('A' + h8, 'รวม', `A${h8}`); H('B' + h8, 'เฉลี่ย/วัน', `B${h8}:C${h8}`); H('D' + h8, 'รวม'); H('E' + h8, 'เฉลี่ย/วัน', `E${h8}:F${h8}`);
    ['QC', 'ตรวจรับ', 'รวม', 'ผลิตแผ่น', 'ไม่รับหมึก', 'อื่น ๆ', 'รวม'].forEach((v, i) => put(COLS(6 + i) + h8, v, { b: 1 })); H('N' + h8, 'ทั้งหมด', `N${h8}:O${h8}`);
    ['รับเข้า', 'ใช้ไป', 'คงเหลือ', 'รับเข้า', 'ใช้ไป', 'คงเหลือ'].forEach((v, i) => put(COLS(15 + i) + h8, v, { b: 1 })); H('W' + h8, 'คงเหลือ/ม้วน', `W${h8}:X${h8}`); H('Y' + h8, 'คงเหลือ/ม้วน', `Y${h8}:Z${h8}`);
    const v9 = b + 9, g = (k, f) => man[k] && man[k][f] !== undefined && man[k][f] !== '' ? num(man[k][f]) : null, setN = (a, v) => { if (v != null) put(a, v); };
    put('A' + v9, { formula: `J${tot}` }); put('B' + v9, { formula: `J${avgR}` }, { fmt: '#,##0' }); put('D' + v9, { formula: `Q${tot}` }); put('E' + v9, { formula: `Q${avgR}` }, { fmt: '#,##0' });
    setN('G' + v9, g('ncr', 'inq')); setN('H' + v9, g('ncr', 'insp')); put('I' + v9, { formula: `SUM(G${v9}:H${v9})` }); setN('J' + v9, g('ncr', 'sheet')); setN('K' + v9, g('ncr', 'ink')); setN('L' + v9, g('ncr', 'oth')); put('M' + v9, { formula: `SUM(J${v9}:L${v9})` }); put('N' + v9, { formula: `I${v9}+M${v9}` });
    if (R.tg.ok) { put('P' + v9, R.tg.recv); put('Q' + v9, R.tg.used); put('R' + v9, R.tg.end); } else { setN('P' + v9, g('tg', 'recv')); setN('Q' + v9, g('tg', 'used')); setN('R' + v9, g('tg', 'stock')); }
    put('W' + v9, R.stock.scrap); put('Y' + v9, R.stock.full);
    const v11 = b + 11, wait = R.stock.wait > 0 ? R.stock.wait : g('glue', 'wait');
    H('A' + v11, 'กระดาษม้วนรอกรอ', `A${v11}:D${v11}`); setN('E' + v11, wait); put('F' + v11, 'ม้วน'); H('G' + v11, 'รับกรอ (รับเข้าลูกกรอ)', `G${v11}:I${v11}`); put('J' + v11, R.rewind.inN); put('K' + v11, 'ม้วน'); H('L' + v11, 'เบิกกรอ (ลูกเศษที่ใช้กรอรวม)', `L${v11}:N${v11}`); put('O' + v11, R.rewind.outN); put('P' + v11, 'ม้วน');
    // 3.4.3
    const v12 = b + 12; put('A' + v12, '3.4.3  เปรียบเทียบน้ำหนักกระดาษฉีกขาด 1-3 ชั้น', { b: 1 });
    const h13 = b + 13; H('A' + h13, 'วันที่', `A${h13}:B${h13 + 1}`); H('C' + h13, 'นน.กระดาษที่ใช้ในการผลิต (ตัน)', `C${h13}:F${h13 + 1}`); H('G' + h13, 'นน.กระดาษฉีกขาด 1-3 ชั้น (ตัน)', `G${h13}:J${h13 + 1}`); H('K' + h13, 'เปอร์เซ็นต์', `K${h13}:L${h13 + 1}`); H('M' + h13, 'กระดาษกาว', `M${h13}:N${h13}`); put('M' + (h13 + 1), '1.5 นิ้ว', { b: 1 }); put('N' + (h13 + 1), '2 นิ้ว', { b: 1 });
    const v15 = b + 15; put('A' + v15, rangeLabel(P.from, P.to)); mg(`A${v15}:B${v15}`); put('C' + v15, R.use.kg / 1000, { fmt: '0.000' }); mg(`C${v15}:F${v15}`); put('G' + v15, { formula: `V${tot}` }, { fmt: '0.000' }); mg(`G${v15}:J${v15}`); put('K' + v15, { formula: `IFERROR(G${v15}/C${v15}*100,0)` }, { fmt: '0.00' }); mg(`K${v15}:L${v15}`);
    setN('M' + v15, g('glue', 'u15')); setN('N' + v15, g('glue', 'u2')); put('M' + (v15 + 1), '36 mm'); put('N' + (v15 + 1), '48 mm');
    // รูปแบบ
    const border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    ws.eachRow({ includeEmpty: false }, (row, rn) => row.eachCell({ includeEmpty: true }, (c, cn) => {
      c.font = { ...font, bold: c.font && c.font.bold }; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      if ((rn >= 3 && rn <= avgR && cn <= 31) || (rn > b && c.value != null) || c.isMerged) c.border = border;
    }));

    // ---- ใส่สี (สดใส) ----
    {
      const NAVY = 'FF0B2A6F', fillC = (c, a) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: a } }; }, fnt = (c, o) => { c.font = { name: font.name, size: o.sz || font.size, bold: !!o.b, color: { argb: o.fc || 'FF000000' } }; };
      const GR = [[1, 3, 'FF00A676', 'FFD5F3E6'], [4, 17, 'FF1E6FFF', 'FFDCE9FF'], [18, 18, 'FF7B3FE4', 'FFE8DEFB'], [19, 20, 'FFFF8A00', 'FFFFE5C7'], [21, 26, 'FFE5484D', 'FFFFD9DA'], [27, 31, 'FF0B2A6F', 'FFD3DBF1']];
      const grp = cn => GR.find(g => cn >= g[0] && cn <= g[1]) || GR[0];
      for (let cn = 1; cn <= 5; cn++) { const c = ws.getCell(1, cn); fillC(c, NAVY); fnt(c, { b: 1, fc: 'FFFFFFFF', sz: 22 }); }
      ['A2', 'B2', 'C2', 'D2', 'E2'].forEach(a => { const c = ws.getCell(a); fillC(c, 'FFFFE5C7'); fnt(c, { b: 1, fc: NAVY }); });
      ws.getCell('A1').alignment = { horizontal: 'left', vertical: 'middle' };
      for (let cn = 1; cn <= 31; cn++) {
        const g = grp(cn);
        const c3 = ws.getCell(3, cn); fillC(c3, g[2]); fnt(c3, { b: 1, fc: 'FFFFFFFF' });
        [4, 5].forEach(rn => { const c = ws.getCell(rn, cn); fillC(c, g[3]); fnt(c, { b: 1, fc: NAVY }); });
        for (let rn = f1; rn <= l1; rn++) { const c = ws.getCell(rn, cn); fillC(c, cn === 1 ? 'FFE3EEFF' : (rn % 2 ? 'FFFFFFFF' : 'FFF3F8FF')); if (cn === 1) fnt(c, { b: 1, fc: NAVY }); }
        const ct = ws.getCell(tot, cn); fillC(ct, 'FFFF8A00'); fnt(ct, { b: 1, fc: 'FFFFFFFF' });
        const ca = ws.getCell(avgR, cn); fillC(ca, 'FFFFE3BF'); fnt(ca, { b: 1, fc: NAVY });
      }
      for (let rn = b; rn <= b + 16; rn++) for (let cn = 1; cn <= 26; cn++) {
        const c = ws.getCell(rn, cn), isTitle = rn === b || rn === b + 12;
        if (isTitle) { if (cn <= 14) { fillC(c, NAVY); fnt(c, { b: 1, fc: 'FFFFFFFF', sz: 18 }); c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: false }; } continue; }
        if (c.value == null && !c.isMerged) continue;
        if (c.font && c.font.bold) { fillC(c, 'FFD6E6FF'); fnt(c, { b: 1, fc: NAVY }); } else { fillC(c, 'FFFFF6DC'); fnt(c, { b: 1, fc: 'FF000000' }); }
      }
      ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    }
    ['A2', 'A' + b, 'A' + (b + 12)].forEach(a => { ws.getCell(a).alignment = { horizontal: 'left', vertical: 'middle', wrapText: false }; });
    ws.getColumn(1).width = 14; for (let c = 2; c <= 31; c++) ws.getColumn(c).width = 9.5; ws.getColumn(20).width = 11;
    ws.getRow(1).height = 24;
    return ws;
  }
  // ---------- ชีทที่ 2 : ข้อมูลสะสมตั้งแต่ต้นปี ----------
  // ข้อมูลก่อน 10 ธ.ค. 69 ยกมาจากไฟล์รายงานเดิม (ข้อมูลนอกระบบ เพราะข้อมูลปีเก่าไม่มีในระบบ) · หน่วยที่เดิมเป็น กก. แปลงเป็นตันให้ตรงกันแล้ว
  const HIST = {"F":["2025-12-25","2026-01-08","2026-01-15","2026-01-22","2026-01-29","2026-02-05","2026-02-12","2026-02-19","2026-02-26","2026-03-05","2026-03-12","2026-03-19","2026-03-26","2026-04-02","2026-04-09","2026-04-23","2026-04-30","2026-05-07","2026-05-14","2026-05-21","2026-05-28","2026-06-04","2026-06-11","2026-06-18","2026-06-25","2026-07-02","2026-07-09","2026-07-16","2026-07-23","2026-07-30","2026-08-06","2026-08-13","2026-08-20","2026-08-27","2026-09-03","2026-09-10","2026-09-17","2026-09-24","2026-10-01","2026-10-08","2026-10-15","2026-10-22","2026-10-29","2026-11-05","2026-11-12","2026-11-19","2026-11-26","2026-12-03"],"T":["2026-01-07","2026-01-14","2026-01-21","2026-01-28","2026-02-04","2026-02-11","2026-02-18","2026-02-25","2026-03-04","2026-03-11","2026-03-18","2026-03-25","2026-04-01","2026-04-08","2026-04-22","2026-04-29","2026-05-06","2026-05-13","2026-05-20","2026-05-27","2026-06-02","2026-06-10","2026-06-17","2026-06-24","2026-07-01","2026-07-08","2026-07-15","2026-07-22","2026-07-29","2026-08-05","2026-08-11","2026-08-19","2026-08-26","2026-09-02","2026-09-09","2026-09-16","2026-09-23","2026-09-30","2026-10-07","2026-10-14","2026-10-21","2026-10-28","2026-11-04","2026-11-11","2026-11-18","2026-11-25","2026-12-02","2026-12-09"],"B":[[[841,1258.727,120,71,10],[842,1270.215,140,77,13],[977,1458.1,163,75,13],[872,1331.509,145,78,13],[814,1215.368,136,71,12],[824,1188.694,137,72,12],[828,1240.059,138,74,12],[780,1180.485,130,68,11],[633,984.752,127,59,12],[917,1356.053,153,73,12],[888,1327.367,148,75,13],[1114,1634.612,186,92,15],[1182,1898.621,197,98,16],[987,1494.476,165,70,12],[1632,2554.968,181,140,16],[1026,1519.995,171,83,14],[755,1124.687,151,60,12],[696,1080.924,116,58,10],[657,1079.281,110,63,11],[861,1357.523,144,72,12],[806,1193.842,161,65,13],[854,1335.723,142,76,13],[572,836.098,95,51,9],[696,1059.807,116,64,11],[710,1017.261,118,58,10],[568,862.741,95,52,9],[577,878.85,96,53,9],[767,1191.573,128,70,12],[563,864.452,113,49,10],[649,1026.773,108,58,10],[890,1388.056,178,75,15],[499,775.226,83,50,8],[536,811.772,89,51,9],[650,1034.679,108.33333333333333,59,9.833333333333334],[525,834.289,88,53,9],[621,959.092,104,56,9],[714,1087.471,119,62,10],[472,700.151,79,42,7],[754,1124.578,126,60,10],[642,1031.714,128,59,12],[764,1233.28,127,68,11],[896,1429.597,179,73,15],[1043,1596.137,174,83,14],[611,949.384,102,60,10],[649,1003.29,108,56,9],[763,1174.223,127,70,12],[1143,1783.986,191,87,15],[375,586.422,75,33,7]],[[984,857.113,141,1378,533.71,197],[959,843.833,160,1316,502.774,219],[943,837.893,157,1139,452.509,190],[925,778.331,154,1302,500.53,217],[881,652.049,176,943,354.141,189],[868,715.742,145,1297,474.292,216],[895,737.997,149,1402,526.577,234],[914,741.312,152,1347,509.489,225],[753,586.966,151,1060,387.559,212],[784,670.235,131,1133,434.942,189],[1050,959.334,175,1280,519.771,213],[931,798.193,155,1260,506.303,210],[1001,950.807,167,1096,462.658,183],[1027,968.925,171,1051,450.389,175],[1518,1440.457,169,1725,678.707,192],[1110,1067.356,185,1197,509.672,200],[870,828.012,174,964,411.825,193],[997,955.471,166,1141,467.472,190],[982,948.305,164,1084,419.439,181],[897,836.021,150,1071,458.889,179],[730,634.861,146,927,347.752,185],[866,739.319,144,1215,467.338,203],[758,600.364,126,1284,428.066,214],[755,597.692,126,1176,409.095,196],[758,570.611,126,1337,462.233,223],[665,499.291,111,1102,394.408,184],[755,635.409,126,1207,459.58,201],[786,637.599,131,1275,461.934,213],[606,472.666,121,1095,381.674,219],[745,614.11,124,1164,420.745,194],[621,510.05,124,1113,405.302,223],[783,650.669,131,1268,452.463,211],[758,616.735,126,1352,478.934,225],[773,635.96,128.83333333333334,1224,434.565,204],[833,691.195,139,1245,447.554,208],[762,643.991,127,1262,480.89,210],[833,730.356,139,1338,490.024,223],[715,535.741,119,1304,474.873,217],[738,592.794,123,1169,418.211,195],[703,538.996,141,1109,376.672,222],[728,592.362,121,1183,455.64,197],[744,663.912,149,1114,418.519,223],[774,677.553,129,1258,481.041,210],[819,723.418,137,1195,429.806,199],[747,616.236,125,1212,448.501,202],[827,716.156,138,1228,461.861,205],[782,662.414,130,1206,430.472,201],[719,608.291,144,1047,378.688,209]],[[0.0,6.176,0.255,0.19,0.0,6.621],[0.0,5.751,0.176,0.307,0.0,6.234],[0.0,5.263,0.195,0.562,0.0,6.02],[0.0,5.069,0.195,0.557,0.0,5.821],[0.0,4.409,0.191,0.294,0.0,4.894],[0.0,4.741,0.275,0.613,0.0,5.629],[0.0,5.378,0.235,0.765,0.0,6.378],[0.0,5.515,0.072,1.033,0.0,6.62],[0.0,3.879,0.462,0.792,0.0,5.133],[0.0,4.416,0.305,1.023,0.0,5.744],[0.0,5.806,0.235,1.397,0.0,7.438],[0.0,5.276,0.315,1.157,0.0,6.748],[0.0,5.676,0.213,1.121,0.0,7.01],[0.0,5.764,0.512,1.142,0.0,7.418],[0.0,9.155,0.789,0.83,0.0,10.774],[0.0,6.238,0.398,0.496,0.0,7.132],[0.0,5.172,0.468,0.561,0.0,6.201],[0.0,5.87,0.277,0.549,0.0,6.696],[0.0,5.552,0.376,0.565,0.0,6.493],[0.0,5.144,0.0,0.102,0.0,5.246],[0.0,4.782,0.266,0.278,0.0,5.326],[0.0,5.517,0.079,0.523,0.0,6.119],[0.0,5.026,0.21,0.734,0.0,5.97],[0.0,4.569,0.218,0.795,0.0,5.582],[0.0,4.732,0.089,0.959,0.0,5.78],[0.0,4.439,0.162,0.876,0.0,5.477],[0.0,5.288,0.252,0.571,0.0,6.111],[0.0,5.303,0.058,0.983,0.0,6.344],[0.0,3.328,0.175,0.695,0.0,4.198],[0.0,5.195,0.097,0.76,0.0,6.052],[0.0,4.498,0.242,0.684,0.0,5.424],[0.0,5.632,0.095,0.589,0.0,6.316],[0.0,5.736,0.132,0.797,0.0,6.665],[0,5.461,0.31,0.851,0,6.622],[0,5.703,0.124,0.65,0,6.477],[0,5.719,0.141,0.971,0,6.831],[0,6.302,0.11,1.023,0,7.435],[0,5.813,0.2,0.847,0,6.86],[0,5.398,0.115,1.193,0,6.706],[0,5.063,0.181,1.075,0,6.319],[0,5.86,0.172,1.172,0,7.204],[0,5.874,0.313,0.483,0,6.67],[0,5.723,0.211,0.844,0,6.778],[0,5.951,0.065,1.677,0,7.693],[0,5.518,0.051,1.054,0.778,6.623],[0,5.922,0.106,0.311,0.604,6.943],[0,4.926,0.189,0.182,0.701,5.998],[0,4.638,0.297,0.152,0.677,5.764]],[[1390.823,6.176,0.44],[1346.607,5.751,0.43],[1290.402,5.263,0.41],[1278.861,5.069,0.4],[1201.835,4.409,0.37],[1190.034,4.741,0.4],[1264.574,5.378,0.43],[1250.801,5.515,0.44],[974.525,3.879,0.4],[1105.177,4.416,0.4],[1479.105,5.806,0.39],[1304.496,5.276,0.4],[1413.465,5.676,0.4],[1419.314,5.764,0.41],[2119.164,9.155,0.43],[1577.028,6.238,0.4],[1239.837,5.172,0.42],[1422.943,5.87,0.41],[1367.744,5.552,0.41],[1294.91,5.144,0.4],[982.613,4.782,0.49],[1206.657,5.517,0.46],[1028.43,5.026,0.49],[1006.787,4.569,0.45],[1032.844,4.732,0.46],[893.699,4.439,0.5],[1094.989,5.288,0.48],[1099.533,5.303,0.48],[854.34,3.328,0.39],[1034.855,5.195,0.5],[915.352,4.498,0.49],[1103.132,5.632,0.51],[1095.669,5.736,0.52],[1071.017,5.461,0.52],[1139.063,5.703,0.5],[1125.082,5.719,0.51],[1221.069,6.302,0.52],[1011.909,5.813,0.57],[1012.101,5.398,0.53],[916.268,5.063,0.55],[1048.654,5.86,0.56],[1082.546,5.874,0.54],[1159.015,5.723,0.49],[1153.723,5.951,0.52],[1064.793,5.518,0.52],[1178.329,5.922,0.5],[1093.301,4.926,0.45],[988.431,4.638,0.47]],[[360,152.475,424],[270,112.383,416],[258,109.81,426],[260,108.269,416],[240,100.47,419],[300,126.932,423],[270,114.345,424],[264,113.775,431],[178,78.582,441],[262,116.561,445],[228,102.144,448],[264,122.188,463],[264,121.027,458],[264,120.827,458],[374,172.219,460],[300,137.472,458],[232,106.284,458],[286,132.011,462],[262,120.348,459],[268,123.396,460],[204,93.334,458],[240,109.544,456],[230,105.369,458],[210,96.127,458],[240,110.245,459],[196,89.989,459],[220,100.213,456],[260,119.2,458],[156,71.322,457],[224,102.465,457],[172,78.73,458],[210,96.195,458],[240,109.819,458],[210,96.349,0.45880476190476194],[224,101.662,0.454],[240,109.294,0.455],[266,122.816,0.462],[248,100.805,0.406],[210,96.666,0.46],[180,83.366,0.463],[240,111.049,0.463],[230,105.62,0.459],[234,108.212,0.462],[262,121.425,0.463],[230,104.461,0.454],[262,118.733,0.453],[250,114.303,0.457],[170,77.752,0.457]],[[1694,2492.024,985,601.623],[1628,2411.534,973,594.92],[1746,2561.679,973,610.143],[1764,2599.257,974,627.156],[1757,2624.28,985,613.415],[1777,2602.132,982,628.746],[1755,2594.168,982,607.865],[1687,2513.635,972,623.494],[1651,2504.015,1010,646.719],[1846,2767.981,1015,635.713],[1749,2587.907,1070,672.177],[1986,2908.602,1070,684.928],[2247,3412.879,1064,665.936],[2301,3465.171,1077,688.719],[2539,3886.141,1081,702.324],[2531,3821.685,1094,711.946],[2469,3707.082,1079,710.583],[2241,3371.701,1088,715.75],[1996,3054.712,1109,744.131],[2016,3100.516,1109,738.624],[2172,3291.235,1127,756.345],[2241,3430.871,1117,739.539],[2142,3225.743,1117,760.725],[2158,3259.172,1159,782.228],[2181,3232.642,1154,796.52],[2147,3199.832,1170,802.949],[2026,2994.353,1153,792.866],[2056,3073.399,1185,807.633],[2066,3079.854,1176,808.802],[2040,3054.12,1220,836.672],[2359,3566.007,1176,801.983],[2146,3219.876,1199,822.968],[1982,2968.571,1158,791.518],[1931,2921.345,1157,808.107],[1700,2571.925,1204,863.174],[1612,2441.064,1195,828.668],[1543,2317.621,1189,826.035],[1365,2017.897,1157,821.385],[1436,2162.528,1139,789.181],[1483,2265.446,1170,805.71],[1582,2457.447,1165,803.934],[1785,2785.037,1171,817.415],[2094,3235.122,1164,804.943],[1952,3032.163,1167,804.8],[1913,2968.705,1174,816.185],[1917,2972.383,1150,801.39],[2350,3671.776,1140,786.801],[2086,3255.528,1134,792.749]],[[15,25,28],[8,13,23],[8,9,22],[10,4,28],[4,5,27],[4,11,20],[2,0,22],[15,8,29],[12,4,37],[10,10,37],[17,9,45],[16,4,57],[10,9,58],[17,6,69],[10,9,70],[11,1,80],[8,6,82],[25,8,99],[18,17,100],[17,24,93],[6,11,88],[11,10,89],[13,14,88],[7,11,84],[13,2,95],[14,9,100],[22,15,107],[13,7,113],[16,6,123],[23,13,133],[16,15,134],[17,17,134],[18,14,138],[21,16,143],[21,24,140],[21,26,135],[29,25,139],[20,14,145],[13,16,142],[16,15,143],[22,17,148],[8,17,139],[16,20,135],[13,13,135],[24,24,135],[7,16,126],[8,17,117],[6,15,108]],[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],[[48,16],[45,54],[48,0],[24,36],[24,36],[82,18],[32,36],[44,12],[40,12],[63,25],[64,0],[34,12],[60,12],[16,12],[128,12],[50,6],[28,12],[56,18],[64,24],[68,18],[40,18],[40,26],[72,18],[40,18],[40,18],[58,12],[64,50],[24,12],[64,12],[32,18],[120,18],[32,26],[88,36],[40,12],[37,30],[50,12],[63,12],[54,30],[55,15],[72,18],[52,6],[80,12],[78,14],[6,42],[64,12],[64,12],[48,42],[47,6]],[[0],[1],[0],[2],[0],[3],[3],[1],[0],[2],[1],[0],[0],[2],[0],[0],[0],[6],[1],[1],[1],[0],[0],[0],[1],[3],[0],[2],[4],[4],[4],[1],[2],[5],[2],[5],[0],[2],[3],[5],[4],[3],[1],[4],[3],[3],[3],[2]],[[2577],[2677],[2735],[2724],[2732],[2791],[2833],[2779],[2741],[2743],[2612],[2555],[2511],[2361],[2450],[2404],[2396],[2180],[2134],[2119],[2189],[2232],[2193],[2188],[2174],[2095],[2063],[2083],[2063],[1962],[1932],[1910],[1920],[1845],[1747],[1708],[1565],[1491],[1435],[1325],[1201],[1258],[1236],[1196],[1011],[1066],[1155],[1228]],[[0,0,15,3],[0,0,15,3],[0,0,15,3],[0,1,15,2],[13,1,2,2],[1,0,1,2],[1,0,0,2],[0,2,0,0],[0,0,0,0],[0,0,0,0],[0,0,74,9],[12,2,62,7],[7,4,55,3],[6,4,49,3],[6,0,43,3],[2,0,41,3],[3,0,38,3],[8,2,30,1],[3,0,27,1],[3,0,24,1],[3,0,21,1],[3,0,18,1],[3,0,18,1],[1,1,17,0],[3,0,14,0],[5,0,9,0],[1,0,8,0],[1,0,7,0],[0,0,7,0],[0,0,7,0],[2,0,5,0],[3,0,2,0],[0,0,2,0],[0,0,2,0],[2,0,0,0],[0,0,251,111],[36,23,215,88],[29,13,186,75],[17,11,169,64],[23,18,146,46],[14,17,132,29],[16,5,116,24],[16,1,100,23],[8,0,92,23],[11,0,81,23],[9,2,72,21],[14,2,58,19],[3,0,55,19]],[[1390.823,816,60,0.0735,46,0.0564,14,0.0172],[1346.607,608,122,0.2007,92,0.1513,30,0.0493],[1290.402,600,113,0.1883,91,0.1517,22,0.0367],[1278.861,608,107,0.176,88,0.1439,20,0.0321],[1201.835,592,111,0.1867,94,0.1579,17,0.0287],[1190.034,632,246,0.3884,222,0.3513,24,0.0372],[1264.574,664,132,0.198,111,0.1672,21,0.0309],[1250.801,672,119,0.1771,106,0.1577,13,0.0193],[974.525,520,93,0.1788,83,0.1596,10,0.0192],[1105.177,624,167,0.2676,150,0.2396,18,0.028],[1479.105,632,109,0.1717,96,0.1519,13,0.0198],[1304.496,608,123,0.2015,101,0.1653,22,0.0362],[1413.465,600,124,0.2067,96,0.16,28,0.0467],[1419.314,584,112,0.1918,81,0.1387,31,0.0531],[2119.164,816,199,0.2433,162,0.1985,37,0.0447],[1577.028,520,148,0.2837,117,0.225,31,0.0587],[1239.837,472,101,0.2129,81,0.1706,20,0.0424],[1422.943,600,120,0.2,104,0.1733,16,0.0267],[1367.744,624,125,0.1995,108,0.1723,17,0.0272],[1294.91,616,91,0.1477,80,0.1299,11,0.0179],[982.613,548,50,0.0903,33,0.0602,17,0.0301],[1206.657,600,71,0.1183,56,0.0925,16,0.0258],[1028.43,656,5,0.0069,5,0.0069,0,0],[1006.787,664,8,0.012,4,0.006,4,0.006],[1032.844,672,4,0.006,2,0.003,2,0.003],[893.699,672,14,0.0208,10,0.0149,4,0.006],[1094.989,656,20,0.0305,12,0.0183,8,0.0122],[1099.533,672,20,0.0298,10,0.0149,10,0.0149],[854.34,520,20,0.0385,10,0.0192,10,0.0192],[1034.855,616,26,0.0414,16,0.0252,10,0.0162],[915.352,504,31,0.0605,13,0.0258,18,0.0347],[1103.132,608,35,0.0576,25,0.0411,10,0.0164],[1095.669,600,26,0.0433,14,0.0233,12,0.02],[1071.017,650,31,0.047692307692307694,19,0.02923076923076923,12,0.018461538461538463],[1139.063,656,45,0.0678,27,0.0404,18,0.0274],[1125.082,698,37,0.0523,23,0.0322,14,0.0201],[1221.069,664,30,0.0444,16,0.0233,14,0.0211],[1011.919,664,24,0.0361,14,0.0211,10,0.0151],[1012.101,632,33,0.0514,13,0.0198,20,0.0316],[916.268,536,25,0.0457,11,0.0196,14,0.0261],[1048.654,664,59,0.0889,40,0.0602,19,0.0286],[1082.546,528,39,0.0739,25,0.0473,14,0.0265],[1159.015,656,40,0.061,20,0.0305,20,0.0305],[1153.723,664,44,0.0655,28,0.0414,16,0.0241],[1064.793,656,25,0.0373,18,0.0274,7,0.0099],[1178.329,600,37,0.0608,32,0.0525,5,0.0083],[1093.301,624,31,0.0497,21,0.0329,11,0.0168],[988.431,480,23,0.0469,23,0.0469,0,0]]]};
  const HIST_END = '2026-12-09', HIST_YEAR = 2026;
  const NFM = { n: '#,##0', t: '#,##0.000', p: '0.00', pc: '0.00%' };
  const YB = [
    { t: '1. รับม้วนเข้า (ข้อมูลรายงานประจำวัน)', g: [['ม้วนกระดาษ', 3], ['เที่ยวรถ', 2]], c: ['รวม', 'น้ำหนัก (ตัน)', 'เฉลี่ย/วัน', 'รวม', 'เฉลี่ย/วัน'], f: 'ntnnn' },
    { t: '2. การใช้ม้วน (ข้อมูลรายงานประจำวัน)', g: [['ม้วนเต็ม', 3], ['ลูกเศษ', 3]], c: ['ม้วน', 'น้ำหนัก (ตัน)', 'เฉลี่ย/วัน', 'ม้วน', 'น้ำหนัก (ตัน)', 'เฉลี่ย/วัน'], f: 'ntnntn' },
    { t: '3. กระดาษฉีกขาด (ตัน)', c: ['ขาเข้า', '1 - 3 ชั้น', 'เกิน 3 ชั้น', 'เครื่องกรอ', 'โคนแกน', 'รวม'], f: 'tttttt' },
    { t: '4. เปรียบเทียบกระดาษฉีกขาด 1-3 ชั้น (ตัน)', c: ['นน.เบิกผลิต (ตัน)', 'นน.กระดาษฉีกขาด 1-3 (ตัน)', 'เปอร์เซ็นต์ %'], f: 'ttp' },
    { t: '5. เศษอัด (ม้วนใหญ่)', c: ['จำนวนมัด', 'น้ำหนัก (ตัน)', 'นน.เฉลี่ย/มัด (กก.)'], f: 'ntn' },
    { t: '6. คงคลัง (ข้อมูลรายงานประจำวัน)', g: [['ม้วนเต็ม', 2], ['ลูกเศษ', 2]], c: ['ม้วน', 'น้ำหนัก (ตัน)', 'ม้วน', 'น้ำหนัก (ตัน)'], f: 'ntnt' },
    { t: '7. กระดาษรวมเกรด TG', c: ['รับเข้า', 'ใช้ไป', 'คงคลัง'], f: 'nnn' },
    { t: '8. กระดาษ K กรอรวม', c: ['รับเข้า', 'ใช้ไป', 'คงคลัง'], f: 'nnn' },
    { t: '9. การใช้กระดาษกาว 1 หน้า (ม้วน)', c: ['1.5 นิ้ว', '2 นิ้ว'], f: 'nn' },
    { t: '10. ม้วน NCR', c: ['ม้วน NCR (รวม)'], f: 'n' },
    { t: '11. ลูกรอกรอ', c: ['ลูกรอกรอ (ม้วน)'], f: 'n' },
    { t: '12. สต็อกเก่า', g: [['ใช้งาน', 2], ['คงเหลือ', 2]], c: ['ปกติ', 'พิเศษ', 'ปกติ', 'พิเศษ'], f: 'nnnn' },
    { t: '13. ชั่วโมงล่วงเวลาคลังลูกกระดาษ', c: ['ยอดผลิต (ตัน)', 'เวลารวมปกติ (ชม.)', 'ล่วงเวลารวม (ชม.)', '% ล่วงเวลารวม', 'ล่วงเวลาผลิต (ชม.)', '% ล่วงเวลาผลิต', 'ล่วงเวลาสนับสนุน (ชม.)', '% ล่วงเวลาสนับสนุน'], f: 'tnncncnc' }
  ];
  const fmtOf = ch => NFM[ch === 'c' ? 'pc' : ch];
  // ค่าของ 1 สัปดาห์จากระบบ → 13 กลุ่มตัวเลข (ลำดับตรงกับไฟล์เดิม)
  function sysRow(R, man) {
    const g = (k, f) => man && man[k] && man[k][f] !== undefined && man[k][f] !== '' ? num(man[k][f]) : null, ro = v => Math.round(v);
    const w = R.waste, ut = R.use.kg / 1000, ig = Object.keys(R.idle).sort()[0], g0 = ig ? R.idle[ig] : null;
    const ncr = ['inq', 'insp', 'sheet', 'ink', 'oth'].map(k => g('ncr', k)), ncrT = ncr.every(v => v == null) ? null : ncr.reduce((a, v) => a + (v || 0), 0);
    const wk = R.hours.work;
    return [
      [R.recv.rolls, R.recv.kg / 1000, ro(avg(R.recv.rolls, R.recv.days)), R.trips.n, ro(avg(R.trips.n, R.trips.days))],
      [R.use.fullN, R.use.fullKg / 1000, ro(avg(R.use.fullN, R.use.days)), R.use.scrapN, R.use.scrapKg / 1000, ro(avg(R.use.scrapN, R.use.days))],
      [w.inb / 1000, w.w13 / 1000, w.w4 / 1000, w.cut / 1000, w.core / 1000, w.total / 1000],
      [ut, w.w13 / 1000, pct(w.w13 / 1000, ut)],
      [R.scrap.bundles, R.scrap.kg / 1000, R.scrap.bundles ? ro(R.scrap.kg / R.scrap.bundles) : 0],
      [R.stock.full, R.stock.fullKg / 1000, R.stock.scrap, R.stock.scrapKg / 1000],
      R.tg.ok ? [R.tg.recv, R.tg.used, R.tg.end] : [g('tg', 'recv'), g('tg', 'used'), g('tg', 'stock')],
      [null, null, null],
      [g('glue', 'u15'), g('glue', 'u2')],
      [ncrT],
      [R.stock.wait > 0 ? R.stock.wait : g('glue', 'wait')],
      g0 ? [g0.gen.b - g0.gen.e, g0.cust.b - g0.cust.e, g0.gen.e, g0.cust.e] : [null, null, null, null],
      [ut, wk, R.hours.ot, wk ? R.hours.ot / wk : 0, R.hours.otP, wk ? R.hours.otP / wk : 0, R.hours.otS, wk ? R.hours.otS / wk : 0]
    ];
  }
  const thuStart = y => { const d = new Date(Date.UTC(y, 0, 1)), dow = d.getUTCDay(); d.setUTCDate(1 - ((dow - 4 + 7) % 7)); return d.toISOString().slice(0, 10); };
  async function buildYtd() {
    const year = parts(S.p2.to).y, hist = year === HIST_YEAR, rows = [];
    if (hist) HIST.F.forEach((f, i) => { if (HIST.T[i] <= S.p2.to) rows.push({ from: f, to: HIST.T[i], src: 'hist', v: HIST.B.map(b => b[i]) }); });
    const weeks = []; let w = hist ? addDays(HIST_END, 1) : thuStart(year);
    for (; w < S.p2.from && weeks.length < 60; w = addDays(w, 7)) { const e = addDays(w, 6); weeks.push([w, e < S.p2.from ? e : addDays(S.p2.from, -1)]); }
    if (!hist || S.p2.to > HIST_END) weeks.push([S.p2.from, S.p2.to]);
    let i = 0;
    for (const [f, t] of weeks) {
      i++; let R, man;
      if (f === S.p2.from && t === S.p2.to) { R = S.D[2]; man = S.man[2]; }
      else if (f === S.p1.from && t === S.p1.to) { R = S.D[1]; man = S.man[1]; }
      else { setMsg(`กำลังโหลดข้อมูลสะสม ${i}/${weeks.length}...`); const P = await loadPeriod({ from: f, to: t }); man = await loadManual({ from: f, to: t }); R = calc(P, man); }
      rows.push({ from: f, to: t, src: 'sys', v: sysRow(R, man) });
    }
    rows.forEach(r => { r.cur = r.to === S.p2.to; });
    return { year, hist, rows };
  }
  function addYtdSheet(wb, Y) {
    const yb = Y.year + 543, ws = wb.addWorksheet(`สะสมตั้งแต่ต้นปี ${String(yb).slice(2)}`);
    ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
    const font = { name: 'Angsana New', size: 16 }, fill = (c, a) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: a } }; };
    const NAVY = 'FF0B2A6F', BLUE = 'FF1E6FFF', ORG = 'FFFF8A00', border = { top: { style: 'thin', color: { argb: 'FFB7C6E6' } }, left: { style: 'thin', color: { argb: 'FFB7C6E6' } }, bottom: { style: 'thin', color: { argb: 'FFB7C6E6' } }, right: { style: 'thin', color: { argb: 'FFB7C6E6' } } };
    const sty = (c, o) => { c.font = { ...font, bold: !!o.b, color: { argb: o.fc || 'FF000000' }, size: o.sz || font.size }; c.alignment = { horizontal: o.l ? 'left' : 'center', vertical: 'middle', wrapText: !!o.wrap }; if (o.bg) fill(c, o.bg); if (!o.nb) c.border = border; };
    ws.getColumn(1).width = 30; for (let c = 2; c <= 10; c++) ws.getColumn(c).width = 17; ws.getColumn(10).width = 12;
    ws.mergeCells('A1:I1'); ws.getCell('A1').value = `รายงานสะสมตั้งแต่ต้นปี ${yb} · แผนกคลังลูกกระดาษ`; for (let c = 1; c <= 9; c++) sty(ws.getCell(1, c), { b: 1, bg: NAVY, fc: 'FFFFFFFF', l: 1, sz: 22, nb: 1 }); ws.getRow(1).height = 30;
    ws.mergeCells('A2:I2'); const note = Y.hist ? `หมายเหตุ: ข้อมูลตั้งแต่ ${rangeLabel(HIST.F[0], HIST_END)} (ที่มา "นอกระบบ") ยกมาจากข้อมูลนอกระบบ (ไฟล์รายงานเดิม) เพราะข้อมูลปีเก่าไม่มีในระบบ · ตั้งแต่ ${(q => `${q.d} ${MON[q.m - 1]} ${yy(q.y)}`)(parts(addDays(HIST_END, 1)))} เป็นต้นไป (ที่มา "ระบบ") คำนวณจากระบบ · สัปดาห์ปัจจุบันแถบสีส้ม ตัวหนา · ข้อมูลเดิมที่เป็น กก. แปลงเป็นตันให้ตรงกันแล้ว` : 'หมายเหตุ: ข้อมูลทั้งหมดคำนวณจากระบบ · สัปดาห์ปัจจุบันแถบสีส้ม ตัวหนา';
    ws.getCell('A2').value = note; for (let c = 1; c <= 9; c++) sty(ws.getCell(2, c), { l: 1, wrap: 1, sz: 14, nb: 1, fc: 'FF444444' }); ws.getRow(2).height = 46;
    let r = 4;
    YB.forEach((B, bi) => {
      const n = B.c.length, lastC = 1 + n + (Y.hist ? 1 : 0);
      ws.mergeCells(r, 1, r, lastC); ws.getCell(r, 1).value = B.t; for (let c = 1; c <= lastC; c++) sty(ws.getCell(r, c), { b: 1, bg: NAVY, fc: 'FFFFFFFF', l: 1, sz: 17 }); r++;
      const hasG = !!B.g;
      if (hasG) {
        let c0 = 2; ws.mergeCells(r, 1, r + 1, 1); ws.getCell(r, 1).value = 'วันที่';
        B.g.forEach(([lab, sp]) => { ws.mergeCells(r, c0, r, c0 + sp - 1); ws.getCell(r, c0).value = lab; c0 += sp; });
        if (Y.hist) { ws.mergeCells(r, lastC, r + 1, lastC); ws.getCell(r, lastC).value = 'ที่มา'; }
        for (let c = 1; c <= lastC; c++) sty(ws.getCell(r, c), { b: 1, bg: ORG, fc: 'FFFFFFFF' });
        r++;
      } else { ws.getCell(r, 1).value = 'วันที่'; if (Y.hist) ws.getCell(r, lastC).value = 'ที่มา'; }
      B.c.forEach((h, k) => { ws.getCell(r, 2 + k).value = h; });
      for (let c = 1; c <= lastC; c++) sty(ws.getCell(r, c), { b: 1, bg: BLUE, fc: 'FFFFFFFF', wrap: 1 });
      if (hasG) { sty(ws.getCell(r - 1, 1), { b: 1, bg: BLUE, fc: 'FFFFFFFF' }); if (Y.hist) sty(ws.getCell(r - 1, lastC), { b: 1, bg: BLUE, fc: 'FFFFFFFF' }); }
      ws.getRow(r).height = 36; r++;
      Y.rows.forEach(row => {
        const bg = row.cur ? 'FFFFE3BF' : 'FFFFFFFF', vals = row.v[bi] || [];   // สีเฉพาะสัปดาห์ล่าสุด · แถวอื่นพื้นขาว
        const a = ws.getCell(r, 1); a.value = rangeLabel(row.from, row.to); sty(a, { b: row.cur, bg, l: 1 });
        for (let k = 0; k < n; k++) { const c = ws.getCell(r, 2 + k), v = vals[k]; c.value = v == null ? null : v; if (v != null) c.numFmt = fmtOf(B.f[k]); sty(c, { b: row.cur, bg }); }
        if (Y.hist) { const s = ws.getCell(r, lastC); s.value = row.src === 'hist' ? 'นอกระบบ' : 'ระบบ'; sty(s, { b: row.cur, bg, fc: row.src === 'hist' ? 'FFB45F00' : 'FF0B7A45' }); }
        if (row.cur) for (let c = 1; c <= lastC; c++) { const cc = ws.getCell(r, c); cc.border = { ...border, top: { style: 'medium', color: { argb: ORG } }, bottom: { style: 'medium', color: { argb: ORG } } }; }
        r++;
      });
      r += 1;
    });
    return ws;
  }
  async function exportXlsx() {
    if (!S.D) { setMsg('ยังไม่มีข้อมูล', 1); return; }
    if (typeof ExcelJS === 'undefined') { setMsg('ไม่พบตัวสร้างไฟล์ Excel (ตรวจอินเทอร์เน็ต)', 1); return; }
    const btn = $('wkXls'); btn.disabled = true; setMsg('กำลังสร้างไฟล์ Excel...');
    try {
      const s2 = await dailyFull(S.p2), Y = await buildYtd();
      const wb = new ExcelJS.Workbook();
      addSheet(wb, S.D[2], S.man[2], s2, rangeLabel(S.p2.from, S.p2.to));
      addYtdSheet(wb, Y);
      const buf = await wb.xlsx.writeBuffer(), a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = `รายงานประจำสัปดาห์_ครั้งที่${S.no || ''}_${S.p2.from}_${S.p2.to}.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setMsg('');
    } catch (e) { console.error(e); setMsg('ส่งออก Excel ไม่สำเร็จ: ' + (e.message || e), 1); }
    btn.disabled = false;
  }

  // ---------- เริ่มหน้า ----------
  function shell() {
    const t = $('tab-weekly'); if (!t) return;
    t.innerHTML = `<div class="wk-bar"><div class="wk-f"><label>ครั้งที่<input id="wkNo" type="text" placeholder="48"></label></div>
      <div class="wk-f p1"><span><i class="d1"></i>ช่วงที่ 1 · ก่อนหน้า</span><input id="wkF1" type="date"><em>ถึง</em><input id="wkT1" type="date"></div>
      <div class="wk-f p2"><span><i class="d2"></i>ช่วงที่ 2 · ปัจจุบัน</span><input id="wkF2" type="date"><em>ถึง</em><input id="wkT2" type="date"></div>
      <button id="wkGo" class="wk-b" title="โหลดข้อมูลใหม่อีกครั้ง">รีเฟรชข้อมูล</button><button id="wkManBtn" class="wk-b">กรอกข้อมูลที่ไม่มีในระบบ</button><button id="wkXls" class="wk-b o">ส่งออก Excel</button><button id="wkPpt" class="wk-b o">ส่งออก PPT</button><button id="wkPptE" class="wk-b" title="สไลด์เป็นตาราง/กราฟของ PowerPoint แก้ไขได้ แต่หน้าตาจะต่างจากบนเว็บ">PPT แบบแก้ไขได้</button><span id="wkMsg" class="wk-m"></span></div>
      <div id="wkBody" class="wk-body"><p class="wk-msg">กำลังโหลด...</p></div>`;
    $('wkNo').value = S.no; $('wkF1').value = S.p1.from; $('wkT1').value = S.p1.to; $('wkF2').value = S.p2.from; $('wkT2').value = S.p2.to;
    $('wkGo').onclick = generate; $('wkPpt').onclick = exportPptImg; $('wkPptE').onclick = exportPpt; $('wkXls').onclick = exportXlsx; $('wkManBtn').onclick = () => { if (!S.D) { setMsg('รอโหลดข้อมูลก่อน', 1); return; } openManual(); };
    // โหลดอัตโนมัติเมื่อเปลี่ยนวันที่ · เลือกวันเริ่มช่วงที่ 2 แล้วเติมวันสิ้นสุด (+6) และช่วงที่ 1 (7 วันก่อนหน้า) ให้เอง แก้ต่อได้
    let tm; const later = () => { clearTimeout(tm); tm = setTimeout(generate, 600); };
    ['wkF1', 'wkT1', 'wkT2'].forEach(id => $(id).onchange = later);
    $('wkF2').onchange = () => { const f = $('wkF2').value; if (f) { $('wkT2').value = addDays(f, 6); $('wkF1').value = addDays(f, -7); $('wkT1').value = addDays(f, -1); } later(); };
    $('wkNo').oninput = () => { S.no = $('wkNo').value.trim(); saveState(); if (S.D) renderAll(); };
    t.addEventListener('click', e => {
      const th = e.target.closest('.th'), eye = e.target.closest('[data-eye]');
      if (eye) { S.off[eye.dataset.eye] = !S.off[eye.dataset.eye]; saveState(); renderAll(); return; }
      if (th) {
        S.cur = +th.dataset.i; const st = $('wkStage'); if (!st) return;
        st.innerHTML = slideHtml(S.slides[S.cur]); t.querySelectorAll('.th').forEach(x => x.classList.toggle('on', +x.dataset.i === S.cur));
        const dr = $('wkDr'); if (dr) dr.classList.add('hidden'); fitStage(); return;
      }
      if (e.target.closest('#wkCol')) { S.thumbs = !S.thumbs; renderAll(); return; }
      const op = e.target.closest('[data-open]'); if (op) openDrawer(op.dataset.open);
    });
    window.addEventListener('resize', fitStage);
  }
  window.initWeeklyTab = function () { if (!S.inited) { S.inited = true; loadState(); shell(); generate(); } setTimeout(fitStage, 50); };
})();
