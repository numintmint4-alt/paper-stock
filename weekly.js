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
    const stat = rows => { const o = { full: 0, fullKg: 0, scrap: 0, scrapKg: 0, wait: 0 }; rows.forEach(x => { if (x.roll_status === 'full') { o.full++; o.fullKg += num(x.kgs); } else if (x.roll_status === 'scrap') { o.scrap++; o.scrapKg += num(x.kgs); } else o.wait++; }); return o; };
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
    // 07 คงคลัง
    {
      const a = A.stock, b = B.stock;
      sl.push({
        id: 'stock', name: 'กระดาษคงคลัง', t1: 'กระดาษ', t2: 'คงคลัง',
        kpis: [{ l: 'ม้วนเต็มคงคลัง', v: fmt(b.full), u: 'ม้วน', pv: fmt(a.full) }, { l: 'ม้วนเศษคงคลัง', v: fmt(b.scrap), u: 'ม้วน', pv: fmt(a.scrap) }, { l: 'น้ำหนักรวม', v: fmt((b.fullKg + b.scrapKg) / 1000, 3), u: 'ตัน', pv: fmt((a.fullKg + a.scrapKg) / 1000, 3) }],
        table: { groups: [['ม้วนเต็ม', 2], ['ม้วนเศษ', 2]], cols: ['ม้วน', 'ตัน', 'ม้วน', 'ตัน'], rows: rowPair([fmt(a.full), fmt(a.fullKg / 1000, 3), fmt(a.scrap), fmt(a.scrapKg / 1000, 3)], [fmt(b.full), fmt(b.fullKg / 1000, 3), fmt(b.scrap), fmt(b.scrapKg / 1000, 3)]) },
        chart: { title: 'จำนวนม้วนคงคลัง (ม้วน)', cats: ['ม้วนเต็ม', 'ม้วนเศษ'], s1: [a.full, a.scrap], s2: [b.full, b.scrap], d: 0 }, drawer: 'stock', note: a.date || b.date ? `ยอดคงคลัง ณ วันที่ ${a.date ? rangeLabel(a.date, a.date) : '-'} / ${b.date ? rangeLabel(b.date, b.date) : '-'}` : ''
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
    // 09 กระดาษกาว 1 หน้า + ม้วนรอกรอ
    {
      const g = (m, k) => m.glue && m.glue[k] !== undefined && m.glue[k] !== '' ? num(m.glue[k]) : null, f = v => v == null ? dash : fmt(v);
      const wA = A.stock.wait > 0 ? A.stock.wait : g(M1, 'wait'), wB = B.stock.wait > 0 ? B.stock.wait : g(M2, 'wait');
      const a = [g(M1, 'u15'), g(M1, 'u2'), wA], b = [g(M2, 'u15'), g(M2, 'u2'), wB];
      sl.push({
        id: 'glue', name: 'กระดาษกาว 1 หน้า', t1: 'กระดาษกาว', t2: '1 หน้า', manual: true,
        kpis: [{ l: 'ใช้ ขนาด 1.5"', v: f(b[0]), u: 'ม้วน', pv: f(a[0]) }, { l: 'ใช้ ขนาด 2"', v: f(b[1]), u: 'ม้วน', pv: f(a[1]) }, { l: 'ม้วนรอกรอคงคลัง', v: f(b[2]), u: 'ม้วน', pv: f(a[2]) }],
        table: { groups: [['กระดาษกาว 1 หน้า (ม้วน)', 2], ['ม้วนรอกรอ', 1]], cols: ['ใช้ 1.5"', 'ใช้ 2"', 'คงคลัง'], rows: rowPair(a.map(f), b.map(f)) },
        chart: { title: 'การใช้กระดาษกาว 1 หน้า (ม้วน)', cats: ['ขนาด 1.5 นิ้ว', 'ขนาด 2.0 นิ้ว'], s1: [a[0], a[1]], s2: [b[0], b[1]], d: 0, w: 380 }, chart2: { title: 'ม้วนรอกรอคงคลัง', cats: ['ม้วนรอกรอ'], s1: [a[2]], s2: [b[2]], d: 0, w: 230 }, drawer: 'manual'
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
    // 11 คงคลังม้วนเต็ม : เจ้าหน้าที่ระบุ ช่วงเดือน-ปี ที่ซื้อ → นับม้วนเต็มใน Stock วันล่าสุดของแต่ละช่วงรายงาน (แยกม้วนปกติ / ม้วนลูกค้า) · ไม่ระบุ = แยกตามครึ่งปีอัตโนมัติ
    {
      const has = o => o && o.m1 !== undefined && o.m1 !== '' && o.y !== undefined && o.y !== '';
      const MI = has(M2.idle) ? M2.idle : (has(M1.idle) ? M1.idle : null);
      let rg = null;
      if (MI) { let m1 = Math.min(12, Math.max(1, Math.round(num(MI.m1)))), m2 = MI.m2 === undefined || MI.m2 === '' ? m1 : Math.min(12, Math.max(1, Math.round(num(MI.m2)))), y = Math.round(num(MI.y)); if (m2 < m1) [m1, m2] = [m2, m1]; if (y < 2400) y += 543; rg = { y: y - 543, m1, m2 }; }
      const rows = []; const HALF = { 1: 'ม.ค.–มิ.ย.', 2: 'ก.ค.–ธ.ค.' };
      const tA = { gen: 0, cust: 0 }, tB = { gen: 0, cust: 0 }, uA = { gen: 0, cust: 0 }, uB = { gen: 0, cust: 0 };
      const cnt = (rowsArr, cust) => rowsArr.filter(x => { if (x.roll_status !== 'full' || isCustomer(x) !== cust) return false; const bb = parseBuy(x.buy_date); return bb && bb.y === rg.y && bb.m >= rg.m1 && bb.m <= rg.m2; }).length;
      const add = (n, lab, c, x, z) => {
        tA[c] += x.e; tB[c] += z.e; uA[c] += x.b - x.e; uB[c] += z.b - z.e;
        rows.push({ lab: lab ? `${n} ${lab}` : n, vals: [{ t: fmt(x.b - x.e), c: 1 }, { t: fmt(x.e), c: 1 }, { t: fmt(z.b - z.e), c: 2 }, { t: fmt(z.e), c: 2 }] });
      };
      let t2 = 'ม้วนเต็ม', t1 = 'คงคลัง';
      if (rg) {
        const per = `${rg.m1 === rg.m2 ? MON[rg.m1 - 1] : MON[rg.m1 - 1] + '–' + MON[rg.m2 - 1]} ปี ${yy(rg.y)}`;
        t1 = 'คงคลังม้วนเต็ม'; t2 = 'ช่วง ' + per;
        [['ม้วนปกติ', 'gen', false], ['ม้วนลูกค้า', 'cust', true]].forEach(([n, c, cu]) => add(n, '', c, { b: cnt(A.P.sb.rows, cu), e: cnt(A.P.se.rows, cu) }, { b: cnt(B.P.sb.rows, cu), e: cnt(B.P.se.rows, cu) }));
      } else {
        const keys = [...new Set([...Object.keys(A.idle), ...Object.keys(B.idle)])].sort().reverse().slice(0, 4).reverse();
        const get = (R, k, c) => (R.idle[k] && R.idle[k][c]) || { b: 0, e: 0 };
        keys.forEach(k => { const [y, h] = k.split('-').map(Number); [['gen', 'ม้วนปกติ'], ['cust', 'ม้วนลูกค้า']].forEach(([c, n]) => add(n, `${HALF[h]} ${yy(y)}`, c, get(A, k, c), get(B, k, c))); });
      }
      rows.push({ lab: 'รวม', vals: [{ t: fmt(uA.gen + uA.cust), c: 1 }, { t: fmt(tA.gen + tA.cust), c: 1 }, { t: fmt(uB.gen + uB.cust), c: 2 }, { t: fmt(tB.gen + tB.cust), c: 2 }] });
      sl.push({
        id: 'idle', name: 'คงคลังม้วนเต็ม', t1, t2, rg,
        kpis: [{ l: 'ม้วนปกติคงเหลือ', v: fmt(tB.gen), u: 'ม้วน', pv: fmt(tA.gen) }, { l: 'ม้วนลูกค้าคงเหลือ', v: fmt(tB.cust), u: 'ม้วน', pv: fmt(tA.cust) }, { l: 'รวมคงเหลือ', v: fmt(tB.gen + tB.cust), u: 'ม้วน', pv: fmt(tA.gen + tA.cust) }],
        table: { groups: [['', 1], ['ช่วงก่อนหน้า', 2], ['ช่วงปัจจุบัน', 2]], cols: ['กลุ่ม', 'ใช้', 'คงเหลือ', 'ใช้', 'คงเหลือ'], rows, small: true, firstCol: true },
        chart: { title: 'จำนวนม้วนเต็มคงเหลือใน Stock (ม้วน)', cats: ['ม้วนปกติ', 'ม้วนลูกค้า', 'รวม'], s1: [tA.gen, tA.cust, tA.gen + tA.cust], s2: [tB.gen, tB.cust, tB.gen + tB.cust], d: 0 }, drawer: 'idle'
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
      T.push(['คงคลัง', both(R => tbl(['รายการ', 'ม้วน', 'ตัน'], [['ม้วนเต็ม', fmt(R.stock.full), fmt(R.stock.fullKg / 1000, 3)], ['ม้วนเศษ', fmt(R.stock.scrap), fmt(R.stock.scrapKg / 1000, 3)], ['ม้วนรอกรอ', fmt(R.stock.wait), '-'], ['ข้อมูลของวันที่', R.stock.date ? rangeLabel(R.stock.date, R.stock.date) : 'ไม่พบ', '']]))]);
    } else if (kind === 'idle') {
      T.push(['วิธีคำนวณ', `<p class="wk-note">นับม้วนเต็มใน Stock วันล่าสุดของแต่ละช่วงรายงาน (ก่อนหน้า ${A.P.se.date ? rangeLabel(A.P.se.date, A.P.se.date) : 'ไม่พบ'} · ปัจจุบัน ${B.P.se.date ? rangeLabel(B.P.se.date, B.P.se.date) : 'ไม่พบ'}) ที่ซื้อ (buy date) ในช่วงเดือน/ปีที่เจ้าหน้าที่ระบุไว้ในปุ่ม "กรอกข้อมูลที่ไม่มีในระบบ" · แยกม้วนลูกค้า/ม้วนปกติ · ใช้ = Stock ต้นงวด − คงเหลือ (ต้นงวด ก่อนหน้า ${A.P.sb.date ? rangeLabel(A.P.sb.date, A.P.sb.date) : 'ไม่พบ'} · ปัจจุบัน ${B.P.sb.date ? rangeLabel(B.P.sb.date, B.P.sb.date) : 'ไม่พบ'}) · ถ้ายังไม่ระบุ แยกตามครึ่งปีอัตโนมัติ</p>`]);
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
    const W = c.w || 620, H = 330, L = 12, R = 12, T = 12, B = 50, n = c.cats.length, id = 'g' + (++gid), room = 78;
    const vals = [...c.s1, ...c.s2].filter(v => v != null); const mx = Math.max(...vals, 0) || 1;
    const pw = W - L - R, ph = H - T - B, slot = pw / n, bw = Math.min(36, slot * .17 + 8), y = v => T + ph - v / mx * (ph - room);
    const fv = (v, i) => fmt(v, c.dd ? c.dd[i] : c.d) + (c.suf || '');
    let g = `<defs><linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4dff"/><stop offset="1" stop-color="#1a1ad8" stop-opacity=".05"/></linearGradient><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffa21a"/><stop offset="1" stop-color="#ff5f00" stop-opacity=".22"/></linearGradient></defs>`;
    for (let i = 0; i <= 3; i++) { const yy = T + room + (ph - room) / 3 * i; g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#ffffff1a"/>`; }
    c.cats.forEach((cat, i) => {
      const cx = L + slot * (i + .5), a = c.s1[i], b = c.s2[i], gap = 4;
      const bar = (v, x, f, cap, tc) => v == null ? '' : `<rect x="${x}" y="${y(v)}" width="${bw}" height="${Math.max(2, T + ph - y(v))}" rx="3" fill="url(#${id}${f})"/><rect x="${x}" y="${y(v)}" width="${bw}" height="3" rx="1.5" fill="${cap}"/><text transform="translate(${x + bw / 2 + 5},${y(v) - 8}) rotate(-90)" font-size="16" font-weight="800" fill="${tc}">${fv(v, i)}</text>`;
      g += bar(a, cx - bw - gap / 2, 'a', '#5f73ff', C1T) + bar(b, cx + gap / 2, 'b', C2, C2T);
      const sp = cat.indexOf(' ', Math.floor(cat.length / 2) - 4), two = cat.length > 9 && cat.includes(' ') && slot < 190, fs = n > 4 ? 13.5 : 15;
      if (two) { let k = cat.lastIndexOf(' ', Math.ceil(cat.length / 2) + 2); if (k < 1) k = cat.indexOf(' '); g += `<text x="${cx}" y="${H - 28}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#fff"><tspan x="${cx}">${esc(cat.slice(0, k))}</tspan><tspan x="${cx}" dy="${fs + 3}">${esc(cat.slice(k + 1))}</tspan></text>`; }
      else g += `<text x="${cx}" y="${H - 14}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="#fff">${esc(cat)}</text>`;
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
  const legendHtml = () => `<div class="wk-lg"><span><i class="d1"></i>ก่อนหน้า · ${esc(S.L1)}</span><span><i class="d2"></i>ปัจจุบัน · ${esc(S.L2)}</span></div>`;
  function slideHtml(s) {
    const foot = `ครั้งที่ ${esc(S.no || '-')} · ${esc(S.L2)}`;
    if (s.kind === 'cover') {
      const a = parts(S.p2.from), b = parts(S.p2.to);
      return `<div class="wk-sl wk-cover"><div class="ph"></div><div class="br tl"></div><div class="br br2"></div><img class="lg" src="img/logo-sd-white.png" alt=""><div class="k">รายงานประจำสัปดาห์ · ครั้งที่ ${esc(S.no || '-')}</div><h1>แผนก คลัง<b>ลูกกระดาษ</b></h1><div class="pills"><span class="o">${a ? `${a.d} ${MON[a.m - 1]} ${yy(a.y)}` : ''}</span><em>→</em><span class="f">${b ? `${b.d} ${MON[b.m - 1]} ${yy(b.y)}` : ''}</span></div><div class="co">S&amp;D Industries Co., Ltd.</div></div>`;
    }
    if (s.kind === 'thanks') return `<div class="wk-sl wk-cover wk-thx"><div class="ph"></div><div class="br tl"></div><div class="br br2"></div><h1>Thank <b>you</b></h1><div class="k">แผนกคลังลูกกระดาษ · S&amp;D Industries Co., Ltd.</div></div>`;
    const hit = `data-open="${s.drawer}"`;
    return `<div class="wk-sl"><div class="lp"><div class="dots"><i class="o"></i><i class="w"></i><i class="g"></i></div><div class="tt"${(s.t1 + s.t2).length > 24 ? ' style="font-size:24px"' : ''}>${esc(s.t1)}<br><b>${esc(s.t2)}</b></div>
      <div class="kp" ${hit}>${s.kpis.map(k => `<div class="k"><div class="l">${esc(k.l)}</div><div class="v">${esc(k.v)}<small>${esc(k.u)}</small></div><div class="pv">ก่อนหน้า ${esc(k.pv)} ${k.pv.endsWith('%') ? '' : esc(k.u)}</div></div>`).join('')}</div>
      <div class="ft">${foot}</div><div class="nb">${s.n}</div></div>
      <div class="rp"><div class="tw" ${hit}>${tableHtml(s.table)}</div>
      ${s.text ? `<div class="nc">${s.text.map(x => `<div class="c${x.c}"><i class="d${x.c}"></i>${x.t ? esc(x.t) : '<em>ยังไม่ได้กรอกปัญหาที่พบ</em>'}</div>`).join('')}</div>` : ''}
      ${s.chart2 ? `<div class="lgr">${legendHtml()}</div>` : ''}<div class="cr">${[s.chart, s.chart2].filter(Boolean).map((c, i) => `<div class="cd" style="flex:${c.w || 1}" ${hit}><div class="ch"><b>${esc(c.title)}</b>${i === 0 && !s.chart2 ? legendHtml() : ''}</div>${chartSvg(c)}</div>`).join('')}</div>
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
    { k: 'idle', only: 2, t: 'คงคลังม้วนเต็ม — เลือกช่วงเดือน/ปีที่ซื้อ (ใช้กับทั้ง 2 ช่วง · แยกม้วนปกติ/ม้วนลูกค้าให้อัตโนมัติ)', f: [['m1', 'จากเดือน', 'mon'], ['m2', 'ถึงเดือน', 'mon'], ['y', 'ปี พ.ศ.', 'yr']] },
    { k: 'ncr', t: 'NCR (ม้วน)', f: [['inq', 'ขาเข้า · QC'], ['insp', 'ขาเข้า · ตรวจรับ'], ['sheet', 'ระหว่างกระบวนการ · ผลิตแผ่น'], ['ink', 'ระหว่างกระบวนการ · ไม่รับหมึก'], ['oth', 'ระหว่างกระบวนการ · อื่น ๆ'], ['note', 'ปัญหาที่พบ (ข้อความ)', 'text']] }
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
          if (i === 0) sd.addText([{ text: '● ', options: { color: '3A4DFF' } }, { text: `ก่อนหน้า · ${S.L1}   `, options: { color: 'FFFFFF' } }, { text: '● ', options: { color: 'FFA21A' } }, { text: `ปัจจุบัน · ${S.L2}`, options: { color: 'FFFFFF' } }], { x: X(cx0 + 12), y: X(cy + 30), w: X(wpx - 24), h: X(20), fontFace: F, fontSize: 9, align: 'left' });
          const z = v => v == null ? 0 : v, code = c.suf ? '0.00"%"' : (c.dd ? '#,##0.###' : (c.d ? '#,##0.' + '0'.repeat(c.d) : '#,##0'));
          sd.addChart(pres.charts.BAR, [{ name: `ก่อนหน้า ${S.L1}`, labels: c.cats, values: c.s1.map(z) }, { name: `ปัจจุบัน ${S.L2}`, labels: c.cats, values: c.s2.map(z) }], {
            x: X(cx0 + 6), y: X(cy + 50), w: X(wpx - 12), h: X(520 - cy - 56), barDir: 'col', barGapWidthPct: 160, chartColors: ['2A2FE8', 'FF8A00'], showLegend: false, showValue: true,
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
    ['A2', 'A' + b, 'A' + (b + 12)].forEach(a => { ws.getCell(a).alignment = { horizontal: 'left', vertical: 'middle', wrapText: false }; });
    ws.getColumn(1).width = 14; for (let c = 2; c <= 31; c++) ws.getColumn(c).width = 9.5; ws.getColumn(20).width = 11;
    ws.getRow(1).height = 24;
    return ws;
  }
  async function exportXlsx() {
    if (!S.D) { setMsg('ยังไม่มีข้อมูล', 1); return; }
    if (typeof ExcelJS === 'undefined') { setMsg('ไม่พบตัวสร้างไฟล์ Excel (ตรวจอินเทอร์เน็ต)', 1); return; }
    const btn = $('wkXls'); btn.disabled = true; setMsg('กำลังสร้างไฟล์ Excel...');
    try {
      const [s1, s2] = await Promise.all([dailyFull(S.p1), dailyFull(S.p2)]);
      const wb = new ExcelJS.Workbook();
      addSheet(wb, S.D[2], S.man[2], s2, rangeLabel(S.p2.from, S.p2.to));
      addSheet(wb, S.D[1], S.man[1], s1, rangeLabel(S.p1.from, S.p1.to) + ' ');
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
