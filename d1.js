(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const pad = n => String(n).padStart(2, '0');
  const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
  const fmt = (v, d = 0) => { v = num(v); if (d === 0 && S.yrFlag && !Number.isInteger(v) && Math.abs(v) < 100) d = 1; return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isFSC = g => { const m = String(g || '').match(/^([A-Za-z]+)/); return !!(m && m[1].toUpperCase().includes('F')); };
  const machOf = v => { const m = /([123])/.exec(String(v || '')); return m ? 'C' + m[1] : null; };
  const nowTxt = () => { const n = new Date(); return n.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + n.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }); };
  const dayTxt = iso => { if (iso === '0000-00-00') return 'ทั้งปี ' + (S.year + 543); const [y, m, d] = iso.split('-').map(Number); return `${d} ${TH_M[m - 1]} ${y + 543}`; };
  const lastDay = (y, m) => new Date(y, m, 0).getDate();
  const TH_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const WDN = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'], WDS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dowOf = iso => new Date(iso + 'T00:00:00').getDay();
  // วันเริ่มต้น = เมื่อวาน (ข้ามวันอาทิตย์)
  function defDay() { const d = new Date(); d.setDate(d.getDate() - 1); while (d.getDay() === 0) d.setDate(d.getDate() - 1); return isoOf(d); }
  const tonS = kg => fmt(kg / 1000, 3);
  const sgnT = kg => (kg > 0 ? '+' : '') + tonS(kg);
  async function ensureMaster() {
    try { if (typeof masterCache === 'undefined' || !masterCache.length) await loadMaster(); } catch (e) { console.warn('[wdash] master', e); }
    S.std = {}; try { masterCache.forEach(m => { S.std[m.item_code] = Number(m.std_weight_kg) || 0; }); } catch (e) { /* ไม่มี master */ }
  }

  const WASTE_NAMES = { w13: '1-3 ชิ้น', w4: '4 ชิ้นขึ้นไป', cut: 'ขาดกรอ', crack: 'รอยสั้นบูน', core: 'โคนแกน', inb: 'ขาเข้า', corep: 'โคนแกนผลิต' };
  const WASTE_COL = ['#ec4899', '#ff8a1f', '#a855f7', '#22d3ee', '#fde047', '#34d399', '#2563eb', '#f472b6'];
  const S = { lay: 'b', chartTab: 'roll', pendingDay: null, lastData: null, std: {}, mode: 'm', y: null, wasteNames: null, year: null, month: null, day: null, years: [], days: [], d: null, loading: false, inited: false, token: 0 };

  async function latestUsageDate() {
    try {
      const { data } = await supabase.from('usage_records_raw').select('usage_date').eq('is_valid', true).order('usage_date', { ascending: false }).limit(1);
      return data && data[0] ? data[0].usage_date : null;
    } catch (e) { return null; }
  }
  async function firstUsageDate() {
    try {
      const { data } = await supabase.from('usage_records_raw').select('usage_date').eq('is_valid', true).order('usage_date', { ascending: true }).limit(1);
      return data && data[0] ? data[0].usage_date : null;
    } catch (e) { return null; }
  }

  async function fetchMonth(y, m) { return fetchRange(`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(lastDay(y, m))}`); }
  // เบิกใช้ = usage_records (เหมือนรายงานการเบิกใช้ม้วนกระดาษ) · ถ้าไม่มีคอลัมน์ corrugator_no จะแยกเครื่องจาก usage_records_raw
  async function fetchIssued(a, b) {
    const q = cols => fetchAllRows(() => supabase.from('usage_records').select(cols).gte('usage_date', a).lte('usage_date', b));
    try { return { rows: await q('usage_date, item_code, used_kgs, corrugator_no'), mach: true }; }
    catch (e) { return { rows: await q('usage_date, item_code, used_kgs'), mach: false }; }
  }
  const fetchRaw = (a, b) => fetchAllRows(() => supabase.from('usage_records_raw').select('usage_date, corrugator_no, used_kgs, item_code, sbjob_no').eq('is_valid', true).gte('usage_date', a).lte('usage_date', b));
  async function fetchRange(a, b) {
    const [iss, raw, conv, rcv, trips] = await Promise.all([
      fetchIssued(a, b), fetchRaw(a, b),
      fetchAllRows(() => supabase.from('daily_log').select('log_date, section, item, sub, value_num, value_text').in('section', ['conveyer', 'down', 'idle', 'waste', 'fuel', 'rewind', 'weigh']).gte('log_date', a).lte('log_date', b)),
      fetchAllRows(() => supabase.from('receive_rolls').select('rec_date, supplier, kgs').gte('rec_date', a).lte('rec_date', b)).catch(e => { console.warn('[wdash] receive_rolls', e); return []; }),
      fetchAllRows(() => supabase.from('daily_scrap_trips').select('log_date, buyer, trips, bundles, weight_kg, truck').gte('log_date', a).lte('log_date', b)).catch(e => { console.warn('[wdash] scrap_trips', e); return []; })
    ]);
    return { usage: iss.rows, usageMach: iss.mach, raw, conv, rcv, trips };
  }
  async function fetchPrevUsage(y, m) {
    return (await fetchIssued(`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(lastDay(y, m))}`)).rows;
  }
  async function loadForks() {
    if (S.forks) return;
    try { const { data } = await supabase.from('mg_forklifts').select('id, name, fuel, sort_order').order('sort_order').order('id'); S.forks = data || []; } catch (e) { S.forks = []; }
  }
  const fuelGroup = f => { const t = String(f || ''); if (/ดีเซล/.test(t)) return 'D'; if (/แก๊ส|LPG/i.test(t)) return 'G'; if (/เบนซิน/.test(t)) return 'B'; return 'B'; };
  const supOf = x => { const u = String(x || '').toUpperCase(); return (u.includes('MKP') || u.includes('มหาชัย')) ? 'MKP' : (u.includes('EKP') || u.includes('เอลีท')) ? 'EKP' : (u.includes('SIAM') || u.includes('สยาม') || u.includes('SKP')) ? 'SK' : 'อื่น ๆ'; };

  function summarize(cur, prevUsage) {
    const day = S.day;
    const mon = { total: 0, C1: 0, C2: 0, C3: 0 }, dd = { total: 0, C1: 0, C2: 0, C3: 0 };
    const dates = new Set();
    cur.usage.forEach(r => {
      const kg = num(r.used_kgs);
      mon.total += kg; if (r.usage_date === day) dd.total += kg;
      dates.add(r.usage_date);
    });
    const machSrc = cur.usageMach && cur.usage.some(r => machOf(r.corrugator_no)) ? cur.usage : (cur.raw || []);
    machSrc.forEach(r => {
      const kg = num(r.used_kgs), mc = machOf(r.corrugator_no); if (!mc) return;
      mon[mc] += kg; if (r.usage_date === day) dd[mc] += kg;
    });
    // ม้วน = กก. ÷ น้ำหนักมาตรฐาน (Data Master) · เบิกใช้ = usage_records · ใช้ตามผลผลิต = raw ที่มี sbjob_no
    const rl = { iKg: {}, pKg: {}, iR: {}, pR: {}, noStd: 0 };
    const addR = (rows, kO, rO) => rows.forEach(r => {
      const d = Number(String(r.usage_date).slice(8, 10)), kg = num(r.used_kgs), std = S.std[r.item_code];
      kO[d] = (kO[d] || 0) + kg; if (std) rO[d] = (rO[d] || 0) + kg / std; else rl.noStd += kg;
    });
    addR(cur.usage, rl.iKg, rl.iR);
    addR((cur.raw || []).filter(r => String(r.sbjob_no || '').trim() !== ''), rl.pKg, rl.pR);
    const roll = { dayFull: 0, dayPart: 0, monFull: 0, monPart: 0, dayFeed: 0, monFeed: 0 };
    cur.conv.forEach(r => {
      if (r.section !== 'conveyer') return;
      const it = String(r.item || ''), v = num(r.value_num);
      const isF = it.startsWith('full_'), isP = it.startsWith('part_');
      if (it.startsWith('feed_')) { roll.monFeed += v; if (r.log_date === day) roll.dayFeed += v; return; }
      if (!isF && !isP) return;
      if (isF) roll.monFull += v; else roll.monPart += v;
      if (r.log_date === day) { if (isF) roll.dayFull += v; else roll.dayPart += v; }
      dates.add(r.log_date);
    });
    const prevTotal = prevUsage.reduce((s, r) => s + num(r.used_kgs), 0);
    // รายวัน (กก.) ปีนี้ / ปีก่อน
    const perDay = {}, prevPerDay = {};
    cur.usage.forEach(r => { const d = Number(String(r.usage_date).slice(8, 10)); perDay[d] = (perDay[d] || 0) + num(r.used_kgs); });
    prevUsage.forEach(r => { const d = Number(String(r.usage_date).slice(8, 10)); prevPerDay[d] = (prevPerDay[d] || 0) + num(r.used_kgs); });
    // เวลาเลิก / จอดรอ / สูญเสีย
    const down = { C1: [], C2: [], C3: [] }, downDay = {}, idle = { dayWork: 0, dayWait: 0, monWork: 0, monWait: 0, by: {} };
    const idHasLine = {}, idWait = {}, idMach = {};
    const idAdd = (k, date, v) => { const o = idle.by[k] || (idle.by[k] = { day: 0, mon: 0 }); o.mon += v; if (date === day) o.day += v; };
    const waste = { day: {}, mon: {}, dayTot: 0, monTot: 0 };
    cur.conv.forEach(r => {
      if (r.section === 'down' && down[r.item]) {
        if (r.value_num != null && r.value_num !== '') down[r.item].push({ d: r.log_date, m: num(r.value_num) });
        if (r.log_date === day) downDay[r.item] = r.value_num != null && r.value_num !== '' ? { m: num(r.value_num) } : { t: r.value_text || '' };
      } else if (r.section === 'idle' && r.item === 'line') {
        const [ms] = String(r.value_text || '').split('|'), v = num(r.value_num), k = String(ms || '').trim();
        if (v > 0) { idHasLine[r.log_date] = true; idAdd(/^C[123]\/[12]$/.test(k) ? k : '-', r.log_date, v); }
      } else if (r.section === 'idle' && r.item === 'mach') {
        idMach[r.log_date] = String(r.value_text || '').split(',').map(s => s.trim()).filter(Boolean);
      } else if (r.section === 'idle' && (r.item === 'work' || r.item === 'wait')) {
        if (r.item === 'wait') idWait[r.log_date] = num(r.value_num);
        const v = num(r.value_num), k = r.item === 'work' ? 'Work' : 'Wait';
        idle['mon' + k] += v; if (r.log_date === day) idle['day' + k] += v;
      } else if (r.section === 'waste') {
        const v = num(r.value_num); if (!v) return; dates.add(r.log_date);
        waste.mon[r.item] = (waste.mon[r.item] || 0) + v; waste.monTot += v;
        if (r.log_date === day) { waste.day[r.item] = (waste.day[r.item] || 0) + v; waste.dayTot += v; }
      }
    });
    Object.keys(idWait).forEach(dt => { const v = idWait[dt]; if (!(v > 0) || idHasLine[dt]) return; const ms = idMach[dt] || []; idAdd(ms.length === 1 && /^C[123]\/[12]$/.test(ms[0]) ? ms[0] : '-', dt, v); });
    const rc = { day: {}, mon: {} };
    (cur.rcv || []).forEach(r => {
      const k = supOf(r.supplier), kg = num(r.kgs);
      const m = rc.mon[k] = rc.mon[k] || { n: 0, kg: 0 }; m.n++; m.kg += kg;
      if (r.rec_date === day) { const d = rc.day[k] = rc.day[k] || { n: 0, kg: 0 }; d.n++; d.kg += kg; }
    });
    const fuel = { day: {}, mon: {}, days: new Set() };
    cur.conv.forEach(r => {
      if (r.section !== 'fuel' || !/^f\d+$/.test(r.item || '')) return;
      const v = num(r.value_num); fuel.days.add(r.log_date);
      fuel.mon[r.item] = (fuel.mon[r.item] || 0) + v; if (r.log_date === day) fuel.day[r.item] = (fuel.day[r.item] || 0) + v;
    });
    // เบิกกรอ-รับกรอ
    const rw = { day: { outN: 0, outW: 0, inN: 0, inW: 0 }, mon: { outN: 0, outW: 0, inN: 0, inW: 0 }, gDay: {}, gMon: {} };
    const gGroup = x => { const l = (String(x || '').toUpperCase().match(/^[A-Z]+/) || [''])[0].replace(/F/g, ''); return ['CA', 'KA', 'KI', 'KK', 'KW'].includes(l) ? l : 'อื่น ๆ'; };
    cur.conv.forEach(r => {
      if (r.section !== 'rewind') return;
      const v = num(r.value_num), isDay = r.log_date === day;
      const mk = { out_n: 'outN', out_w: 'outW', in_n: 'inN', in_w: 'inW' }[r.item];
      if (mk) { rw.mon[mk] += v; if (isDay) rw.day[mk] += v; }
      else if (r.item === 'out_g') { const g = gGroup(r.sub); rw.gMon[g] = (rw.gMon[g] || 0) + v; if (isDay) rw.gDay[g] = (rw.gDay[g] || 0) + v; }
      if (mk || r.item === 'out_g') dates.add(r.log_date);
    });
    // ส่งเศษขายออก
    const sc = { day: {}, mon: {}, truckDay: {}, truckMon: {} };
    (cur.trips || []).forEach(t => {
      const b = t.buyer || 'อื่น ๆ', n = num(t.trips) || 1;
      const add = (o, k) => { const x = o[k] = o[k] || { t: 0, bd: 0, kg: 0 }; x.t += n; x.bd += num(t.bundles); x.kg += num(t.weight_kg); };
      add(sc.mon, b); if (t.truck) sc.truckMon[t.truck] = (sc.truckMon[t.truck] || 0) + n;
      if (t.log_date === day) { add(sc.day, b); if (t.truck) sc.truckDay[t.truck] = (sc.truckDay[t.truck] || 0) + n; }
      dates.add(t.log_date);
    });
    // สุ่มชั่งน้ำหนักม้วน
    const wm = new Map();
    cur.conv.forEach(r => {
      if (r.section !== 'weigh') return;
      const k = r.log_date + '|' + r.item; let o = wm.get(k);
      if (!o) { o = { d: r.log_date, sn: r.item, sup: '', g: '', z: null, sys: null, real: null }; wm.set(k, o); }
      const vn = r.value_num == null ? null : Number(r.value_num);
      if (r.sub === 'real') o.real = vn; else if (r.sub === 'sys') o.sys = vn; else if (r.sub === 'grade') o.g = r.value_text || '';
      else if (r.sub === 'size') o.z = vn; else if (r.sub === 'sup') o.sup = r.value_text || '';
    });
    const wrows = [...wm.values()].filter(o => o.real != null).sort((a, b) => a.d.localeCompare(b.d) || String(a.sn).localeCompare(String(b.sn)));
    wrows.forEach(o => dates.add(o.d));
    const lastD = [...dates].sort().pop();
    return { rl, rw, sc, wrows, rc, fuel, fuelOf: lastD ? Number(lastD.slice(8, 10)) : 0, mon, dd, roll, prevTotal, perDay, prevPerDay, down, downDay, idle, waste, dates: [...dates].sort() };
  }

  async function loadWasteNames() {
    try {
      const { data } = await supabase.from('daily_items').select('item_key, label').eq('section', 'waste');
      if (data && data.length) { S.wasteNames = {}; data.forEach(r => { S.wasteNames[r.item_key] = r.label; }); }
    } catch (e) { /* ใช้ชื่อพื้นฐาน */ }
  }
  async function fetchStock(day) {
    let useDate = day;
    const call = async d => {
      const { data, error } = await supabase.rpc('get_stock_matrix', { p_stock_date: d, p_grades: null, p_customers: null, p_locations: null, p_roll_status: null });
      if (error) throw error; return data || [];
    };
    let rows = await call(useDate);
    if (!rows.length) {
      const { data } = await supabase.from('stock_balance').select('stock_date').lte('stock_date', day).order('stock_date', { ascending: false }).limit(1);
      if (data && data[0] && data[0].stock_date !== day) { useDate = data[0].stock_date; rows = await call(useDate); }
    }
    const t = { full: 0, scrap: 0, wait: 0, nf: 0, fsc: 0 };
    rows.forEach(r => {
      const f = num(r.full_count), s = num(r.scrap_count), w = num(r.waiting_count), n = f + s + w;
      t.full += f; t.scrap += s; t.wait += w;
      if (isFSC(r.grade)) t.fsc += n; else t.nf += n;
    });
    t.total = t.full + t.scrap + t.wait; t.date = useDate; t.empty = !rows.length;
    const bg = {}; rows.forEach(r => { const k = String(r.grade || '-'); const o = bg[k] || (bg[k] = { full: 0, scrap: 0, wait: 0 }); o.full += num(r.full_count); o.scrap += num(r.scrap_count); o.wait += num(r.waiting_count); });
    t.byGrade = bg;
    return t;
  }

  /* ============================ Dashboard 1 : วาดหน้า ============================ */
  const OK = (v, d) => v > 0 ? fmt(v, d || 0) : '-';
  const SUPS = { EKP: ['เอลีท', 'เอลีท คราฟท์ เปเปอร์', 'or2', '#f2b600'], MKP: ['มหาชัย', 'มหาชัย คราฟท์ เปเปอร์', 'gn', '#0fa84a'], SK: ['สยามคราฟท์', 'สยามคราฟท์ เปเปอร์', 'cy', '#1e90ff'], 'อื่น ๆ': ['อื่น ๆ', 'ผู้ขายอื่น ๆ', 'cy', '#8aa4d6'] };
  const pc2 = (v, t) => t > 0 ? fmt(v / t * 100, 2) + '%' : '-';
  const clk = m => `${Math.floor(Math.round(m) / 60) % 24}.${pad(Math.round(m) % 60)}`;
  const kgTxt = v => v > 0 ? fmt(v) : '-';

  function hdr() {
    const [y, m, d] = S.day.split('-').map(Number), today = isoOf(new Date());
    return `<div class="top"><div class="ttl"><i class="mk"></i><div><small class="tag">DASHBOARD</small><h1>PAPER ROLL <b>CONTROL</b></h1><small class="sub">ระบบรายงานและติดตามสถานะคลังม้วนกระดาษ</small></div></div>
      <div class="hint"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v10l2.6-2.2L14 17l2-1-2.4-5.2H17z"/></svg>คลิกที่ตัวเลขหรือการ์ดเพื่อดูที่มาของข้อมูล</div><div class="dt"><div class="lbl"><small>ข้อมูล ณ วันที่</small><em>วัน${WDN[dowOf(S.day)]}</em></div><button type="button" class="dnav" data-s="-1" title="วันก่อนหน้า">‹</button>
        <div class="cal" id="d1Cal" title="คลิกเพื่อเลือกวันที่"><b>${d}</b><span>${TH_FULL[m - 1]} ${y + 543}</span></div>
        <button type="button" class="dnav" data-s="1" title="วันถัดไป">›</button>
        <button type="button" class="dsave" id="d1Save" title="บันทึกหน้านี้เป็นรูปภาพ (PNG)"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg></button></div></div>`;
  }
  function kpRow(sm) {
    const { mon, dd, roll } = sm;
    const mc = (c, cls, img) => `<div class="c k ${cls}"><img src="img/d1_${img}.png" alt=""><div class="tx">เครื่องลูกฟูก : ${c.toLowerCase()}<div class="big">${kgTxt(dd[c])} <small>Kg.</small></div><div style="margin-top:6px">ยอดเบิกผลิตรวมทั้งเดือน<br><b style="font-size:21px">${kgTxt(mon[c])}</b> <small>Kg.</small></div></div></div>`;
    return `<div class="kp"><div class="c k p"><img src="img/d1_machine.png" style="width:230px;height:170px" alt=""><div class="tx">ยอดเบิกผลิต<div class="big">${kgTxt(dd.total)} <small>Kg.</small></div><div style="margin-top:6px">ยอดเบิกผลิตรวมทั้งเดือน<br><b style="font-size:21px">${kgTxt(mon.total)}</b> <small>Kg.</small></div></div></div>
      ${mc('C1', 'gr', 'c1')}${mc('C2', 'bl', 'c2')}${mc('C3', 'ye', 'c3')}
      <div class="c k or"><h4>ยอดเบิกกระดาษ (จำนวนม้วน)</h4><div style="display:flex;justify-content:space-around;align-items:baseline"><span>ม้วนเต็ม <b style="font-size:32px;font-style:italic">${OK(roll.dayFull)}</b> <small>Roll</small></span><span>ม้วนเศษ <b style="font-size:32px;font-style:italic">${OK(roll.dayPart)}</b> <small>Roll</small></span></div>
      <div style="border-top:1px dashed #fff6;margin-top:4px;padding-top:2px;display:flex;justify-content:space-around;align-items:baseline"><span>รวมทั้งเดือน ม้วนเต็ม <b style="font-size:21px">${OK(roll.monFull)}</b> <small>Roll</small></span><span>ม้วนเศษ <b style="font-size:21px">${OK(roll.monPart)}</b> <small>Roll</small></span></div></div></div>`;
  }
  function stockCard(st) {
    if (st.empty) return `<div class="c s1" style="zoom:1.2"><h3>Stock คงเหลือ</h3><div style="font-size:13px;opacity:.8;margin-top:8px">ไม่มีข้อมูล Stock ณ วันที่ ${dayTxt(S.day)}</div></div>`;
    const p = v => st.total > 0 ? v / st.total * 100 : 0;
    const row = (l, v) => `<div style="margin-top:4px">${l}</div><div class="bar"><i style="width:${p(v)}%;background:#1e90ff"></i></div>`;
    const val = (v, f) => `<div${f ? '' : ' style="margin-top:6px"'}><b style="font-size:19px">${fmt(v)}</b> Roll <span class="cy">${fmt(p(v), 2)}%</span></div>`;
    return `<div class="c s1" style="zoom:1.2"><h3>Stock คงเหลือ</h3><div style="display:flex;gap:10px"><div style="flex:1"><div style="font-size:13px">ม้วนทั้งหมด</div><div style="font-size:30px;font-weight:800">${fmt(st.total)} <small style="font-size:13px">Roll</small></div></div>
      <div style="border-left:1px dashed #5b8cff88;padding-left:10px;font-size:13px"><b class="cy" style="font-size:18px">Non-FSC</b><div class="cy" style="font-size:24px;font-weight:800">${fmt(st.nf)} <small>Roll</small></div><b class="gn" style="font-size:18px">FSC</b><div class="gn" style="font-size:24px;font-weight:800">${fmt(st.fsc)} <small>Roll</small></div></div></div>
      <div style="display:flex;gap:10px;margin-top:6px"><div style="flex:1;font-size:13px">${row('ม้วนเต็ม', st.full).replace('margin-top:4px', 'margin-top:0')}${row('ม้วนเศษ', st.scrap)}${row('ม้วนรอกรอ', st.wait)}</div>
      <div style="text-align:right;font-size:13px">${val(st.full, 1)}${val(st.scrap)}${val(st.wait)}</div></div></div>`;
  }
  function chartCard(sm) {
    const n = lastDay(S.year, S.month), selD = Number(S.day.slice(8, 10)), cur = sm.perDay, prev = sm.prevPerDay, HMAX = 150;
    let mx = 0; for (let d = 1; d <= n; d++) mx = Math.max(mx, cur[d] || 0, prev[d] || 0);
    const yy = x => String(x + 543).slice(2);
    let cols = '', dl = '', sa = 0, sb = 0;
    for (let d = 1; d <= n; d++) {
      const a = prev[d] || 0, b = cur[d] || 0, big = Math.max(a, b), h = mx > 0 ? big / mx * HMAX : 0, lab = b || a;
      const bar = (v, show) => show && v > 0 ? `<i style="height:${v / big * 100}%"></i>` : `<i style="visibility:hidden;height:1px"></i>`;
      cols += `<div style="flex-direction:column;justify-content:flex-end"><span style="font-size:8.5px;writing-mode:vertical-rl;transform:rotate(180deg);align-self:center;color:#9fe8ff;height:${lab ? 46 : 0}px${b ? '' : ';opacity:.55'}">${lab ? fmt(lab) : ''}</span><span style="display:flex;gap:1px;align-items:flex-end;flex:none;width:100%;height:${h}px">${bar(a, 1)}${bar(b, 1)}</span><span style="font-size:10px;text-align:center;margin-top:2px;font-weight:700${d === selD ? ';color:#ffb62e' : ''}">${d}</span></div>`;
      if (d <= selD) { const df = b - a; if (a || b) { sa += a; sb += b; } dl += `<div><span class="${df > 0 ? 'up' : df < 0 ? 'dn' : 'z'}">${(a || b) && df ? (df > 0 ? '+' : '−') + fmt(Math.abs(df)) : '-'}</span></div>`; }
      else dl += `<div><span class="z">-</span></div>`;
    }
    const dd = sb - sa, pc = sa > 0 ? dd / sa * 100 : null, col = dd >= 0 ? '#5dff9a' : '#ff7a7a';
    const sum = pc == null ? '' : `<div class="dsum" style="color:${col};border-color:${col}88;background:${col}14">ผลต่างสะสม 1–${selD} ${TH_M[S.month - 1]} ${dd >= 0 ? '+' : '−'}${fmt(Math.abs(dd))} Kg (${dd >= 0 ? '+' : '−'}${fmt(Math.abs(pc), 1)}%)</div>`;
    return `<div class="c" style="grid-column:auto"><h3>จำนวนเบิกผลิต (Kg.) ${TH_FULL[S.month - 1]} ปี ${S.year + 543}</h3>${sum}<div class="lg"><span><i style="background:#19d3ff"></i>ปี ${yy(S.year - 1)}</span><span><i style="background:#ff6a0f"></i>ปี ${yy(S.year)}</span></div>
      <div class="chart" id="ch">${cols}</div><div class="dlt"><b>ผลต่าง</b> = ยอดเบิกปี ${yy(S.year)} − ปี ${yy(S.year - 1)} ของวันเดียวกัน (Kg.) · <span class="up">เขียว = เพิ่มขึ้น</span> · <span class="dn">แดง = ลดลง</span> · วันที่ยังไม่ถึงแสดง "-"</div><div class="dl">${dl}</div></div>`;
  }
  function downIdle(sm) {
    const rows = ['C1', 'C2', 'C3'].map(c => {
      const o = sm.downDay[c]; let v;
      if (o && o.m != null) v = `<b class="gn">${clk(o.m)} น.</b>`;
      else if (o && o.t) v = `<b class="gn">${esc(o.t)}</b>`;
      else if (!(sm.dd[c] > 0)) v = '<b style="color:#ff4a4a">ไม่มีผลิต</b>';
      else v = '<b>-</b>';
      return `<div class="row"><span>เครื่องลูกฟูก : ${c.toLowerCase()}</span>${v}</div>`;
    }).join('');
    const id = sm.idle, mp = id.monWork > 0 ? id.monWait / id.monWork * 100 : null;
    return `<div style="display:flex;flex-direction:column;gap:10px;min-height:0"><div class="c" style="flex:none"><h3 style="text-align:center">เวลาเลิกเครื่องลูกฟูก</h3>${rows}</div>
      <div class="c" style="flex:1"><h3 style="text-align:center">เครื่องลูกฟูกจอดรอ</h3><div class="row"><span>เวลาทำงาน</span><b class="cy">${OK(id.dayWork)} นาที</b></div><div class="row"><span>เครื่องลูกฟูกจอด</span><b>${OK(id.dayWait)} นาที</b></div>
      <div style="font-weight:800;margin-top:8px;font-size:14px">เวลาสูญเสียรวม</div><div class="row"><span>เวลาทำงาน</span><b class="gn">${OK(id.monWork)} นาที</b></div><div class="row"><span>เครื่องลูกฟูกจอด</span><b class="gn">${OK(id.monWait)} นาที</b></div><div class="row"><span>เปอร์เซ็นการ</span><b class="gn">${mp == null ? '-' : fmt(mp, 2) + ' %'}</b></div></div></div>`;
  }
  function wasteCard(sm) {
    const w = sm.waste, keys = [...new Set([...Object.keys(w.mon), ...Object.keys(w.day)])].sort((a, b) => (w.mon[b] || 0) - (w.mon[a] || 0));
    const nm = k => (S.wasteNames && S.wasteNames[k]) || WASTE_NAMES[k] || k;
    const rows = keys.map(k => `<div class="row"><span>${esc(nm(k))}</span><b class="${w.day[k] > 0 ? 'cy' : ''}">${OK(w.day[k])}</b></div>`).join('') || '<div style="font-size:12px;opacity:.7;padding:6px 0">ยังไม่มีข้อมูลกระดาษเสียในเดือนนี้</div>';
    const pm = sm.mon.total > 0 ? w.monTot / sm.mon.total * 100 : null;
    return `<div class="c"><h3 style="text-align:center">น้ำหนักกระดาษสูญเสีย</h3><div style="text-align:center;font-size:26px;font-weight:800">${OK(w.dayTot)} <small style="font-size:14px">Kg.</small></div>
      <div style="font-size:12px;margin-top:2px">${rows}</div><div class="pill" style="margin-top:4px;border:1px solid #5b8cff;display:block;text-align:center">รวมทั้งเดือน <b class="ye2" style="font-size:16px">${OK(w.monTot)} Kg${pm == null ? '' : ' ' + fmt(pm, 2) + '%'}</b></div></div>`;
  }
  function convCard(sm) {
    const r = sm.roll, blk = (full, feed) => { const non = Math.max(0, full - feed), pp = full > 0 ? feed / full * 100 : 0, np = full > 0 ? non / full * 100 : 0;
      return `<div class="row"><span>ยอดเบิกม้วนเต็ม</span><b>${fmt(full)} ม้วน</b></div><div class="row"><span>ผ่านราง</span><b class="pu">${fmt(feed)} ม้วน</b></div><div class="row"><span>ไม่ผ่านราง</span><b>${fmt(non)} ม้วน</b></div>
      <div class="bar" style="margin:8px 0 2px"><i style="width:${pp}%;background:#8a63f0"></i><i style="width:${np}%;background:#d9ccff"></i></div>${full > 0 ? `<div style="display:flex;justify-content:space-between;font-size:11px"><i class="pu">ผ่านราง, ${fmt(pp, 2)}%</i><i>ไม่ผ่านราง, ${fmt(np, 2)}%</i></div>` : ''}`; };
    return `<div class="c"><div style="display:flex;justify-content:space-between;align-items:center"><h3>ลำเลียงราง<br><small style="font-size:12px">Conveyer เพื่อการผลิต</small></h3><img src="img/d1_conv.png" style="height:56px" alt=""></div>${blk(r.dayFull, r.dayFeed)}<h3 style="margin-top:10px;font-size:16px">รวมทั้งเดือน</h3>${blk(r.monFull, r.monFeed)}</div>`;
  }
  function recvCard(sm) {
    const rc = sm.rc, sum = o => Object.values(o).reduce((a, x) => ({ n: a.n + x.n, kg: a.kg + x.kg }), { n: 0, kg: 0 });
    const dt = sum(rc.day), mt = sum(rc.mon), keys = ['EKP', 'MKP', 'SK'].concat(rc.mon['อื่น ๆ'] || rc.day['อื่น ๆ'] ? ['อื่น ๆ'] : []);
    const z = { n: 0, kg: 0 };
    const rowD = k => { const o = rc.day[k] || z, c = SUPS[k][2]; return `<div class="row"><span class="${c}">${SUPS[k][1]}</span><b class="${c}">${o.n ? fmt(o.n) : '-'} Roll</b><b class="${c}">${o.kg ? fmt(o.kg) : '-'} Kg.</b></div>`; };
    const rowM = k => { const o = rc.mon[k] || z, c = SUPS[k][2]; return `<div class="row"><span class="${c}">${SUPS[k][0]}</span><b class="${c}">${o.n ? fmt(o.n) : '-'} Roll</b><b class="${c}">${o.kg ? fmt(o.kg) : '-'} Kg.</b></div>`; };
    const bar = (o, t) => `<div class="bar" style="margin-top:6px">${keys.map(k => `<i style="width:${t > 0 ? (o[k] || z).kg / t * 100 : 0}%;background:${SUPS[k][3]}"></i>`).join('')}</div>`;
    const pcs = (o, t) => `<div style="display:flex;justify-content:space-between;font-size:11px">${keys.map(k => `<span class="${SUPS[k][2]}">${t > 0 ? fmt((o[k] || z).kg / t * 100, 2) : '0.00'}%</span>`).join('')}</div>`;
    return `<div class="c s2"><div style="display:flex;justify-content:space-between;align-items:center"><h3>ยอดรับกระดาษเข้าคลัง</h3><img src="img/d1_target.png" style="height:44px" alt=""></div>
      <div style="font-size:13px">ณ วันที่ ${dayTxt(S.day)} <b style="font-size:22px">${dt.n ? fmt(dt.n) : '-'}</b> Roll</div>${keys.map(rowD).join('')}${bar(rc.day, dt.kg)}${pcs(rc.day, dt.kg)}
      <div style="font-size:13px;margin-top:10px">รวมทั้งเดือน <b style="font-size:22px">${mt.n ? fmt(mt.n) : '-'}</b> Roll</div>${keys.map(rowM).join('')}${bar(rc.mon, mt.kg)}</div>`;
  }
  function weighCard(sm) {
    const dayR = sm.wrows.filter(r => r.d === S.day);
    const tb = (sup, c) => { const rows = dayR.filter(r => (r.sup || '').toUpperCase().includes(sup));
      if (!rows.length) return `<div style="font-size:12px;opacity:.75;padding:14px 0;text-align:center">วันนี้ไม่มีรายการสุ่มชั่ง</div>`;
      return `<div class="wtw"><table style="color:${c}"><tr><th>Grade</th><th>GSM</th><th>เลขม้วน</th><th>นน.</th><th>ชั่งจริง</th><th>ต่าง</th></tr>${rows.map(r => { const d = r.sys != null ? r.real - r.sys : null;
        return `<tr><td>${esc(r.g || '-')}</td><td>${r.z != null ? r.z : '-'}</td><td>${esc(r.sn)}</td><td>${r.sys != null ? fmt(r.sys) : '-'}</td><td>${fmt(r.real)}</td><td>${d == null || d === 0 ? '-' : (d > 0 ? '' : '') + fmt(d)}</td></tr>`; }).join('')}</table></div>`; };
    return `<div class="c" style="padding:10px"><h3 style="text-align:center;font-size:19px">สุ่มชั่งน้ำหนักม้วนกระดาษจากการรับเข้า</h3><div style="display:flex;gap:14px"><div style="flex:1;min-width:0"><div class="gn" style="text-align:center;font-weight:800;margin:4px 0 2px">มหาชัย คราฟท์ เปเปอร์</div>${tb('MKP', '#7dff9a')}</div>
      <div style="flex:1;min-width:0"><div class="or2" style="text-align:center;font-weight:800;margin:4px 0 2px">เอลีท คราฟท์ เปเปอร์</div>${tb('EKP', '#ffd36a')}</div></div><img src="img/d1_fork.png" style="position:absolute;right:10px;bottom:8px;height:72px" alt=""></div>`;
  }
  function scrapCard(sm) {
    const sc = sm.sc, z = { t: 0, bd: 0, kg: 0 }, sum = o => Object.values(o).reduce((a, x) => ({ t: a.t + x.t, bd: a.bd + x.bd, kg: a.kg + x.kg }), { ...z });
    const dt = sum(sc.day), mt = sum(sc.mon), P = { MKP: ['มหาชัย คราฟท์ เปเปอร์', 'gn', '#0fa84a'], EKP: ['เอลีท คราฟท์ เปเปอร์', 'or2', '#ffa51a'] };
    const don = b => { const m = sc.mon[b] || z, pc = mt.kg > 0 ? m.kg / mt.kg * 100 : 0, [nm, cl, col] = P[b];
      return `<div style="display:flex;gap:12px;align-items:center;margin-top:8px"><div class="don" style="background:conic-gradient(${col} 0 ${pc}%,#3d86ee99 0)"><span>${fmt(pc, 2)}%</span></div><div style="font-size:12px"><b class="${cl}" style="font-size:12px">${nm}</b><div class="${cl}"><b style="font-size:22px">${m.bd ? fmt(m.bd) : '-'}</b> มัด</div><div class="${cl}"><b style="font-size:18px">${m.kg ? fmt(m.kg) : '-'}</b> Kg.</div></div></div>`; };
    return `<div class="c"><h3>ส่งเศษอัด</h3><div style="font-size:11px;white-space:nowrap">ณ วันที่ ${dayTxt(S.day)} <b style="font-size:19px">${dt.bd ? fmt(dt.bd) : '-'}</b> มัด <b style="font-size:19px">${dt.kg ? fmt(dt.kg) : '-'}</b> Kg.</div>
      <div style="font-size:11px;opacity:.8;margin-top:4px">รวมทั้งเดือน ${mt.bd ? fmt(mt.bd) : '-'} มัด · ${mt.kg ? fmt(mt.kg) : '-'} Kg.</div>${don('MKP')}${don('EKP')}</div>`;
  }
  function rewindCard(sm) {
    const rw = sm.rw, keys = ['CA', 'KA', 'KI', 'KK', 'KW'], mx = Math.max(1, ...keys.map(k => rw.gMon[k] || 0)), HB = 46;
    const bars = keys.map(k => { const v = rw.gMon[k] || 0; return `<div style="text-align:center;font-size:11px">${v ? fmt(v) : '-'}<i style="display:block;width:16px;height:${Math.max(v ? 4 : 1, v / mx * HB)}px;background:linear-gradient(#1e90ff,#0a3b9a);margin:auto"></i>${k}</div>`; }).join('');
    return `<div class="c"><div style="display:flex;justify-content:space-between;align-items:center"><h3>เบิกรอกรอ<br>– รับจากกรอ</h3><img src="img/d1_rewind.png" style="height:52px" alt=""></div>
      <table><tr><th></th><th>เบิกรอกรอ</th><th>รับจากกรอ</th></tr><tr><td style="text-align:left">จำนวน (Roll)</td><td>${OK(rw.day.outN)}</td><td>${OK(rw.day.inN)}</td></tr><tr><td style="text-align:left">น้ำหนัก (kg.)</td><td>${OK(rw.day.outW)}</td><td>${OK(rw.day.inW)}</td></tr></table>
      <h3 style="margin-top:8px;font-size:16px">รวมทั้งเดือน</h3><table><tr><td style="text-align:left">จำนวน (Roll)</td><td class="cy"><b>${OK(rw.mon.outN)}</b></td><td class="cy"><b>${OK(rw.mon.inN)}</b></td></tr><tr><td style="text-align:left">น้ำหนัก (kg.)</td><td class="cy"><b>${OK(rw.mon.outW)}</b></td><td class="cy"><b>${OK(rw.mon.inW)}</b></td></tr></table>
      <div style="display:flex;gap:18px;align-items:flex-end;height:78px;margin-top:8px;justify-content:space-around">${bars}</div></div>`;
  }
  function fuelCard(sm) {
    const f = sm.fuel, forks = (S.forks || []).slice(), numOf = n => { const m = String(n).match(/(\d+)\s*$/); return m ? Number(m[1]) : 1e9; };
    forks.sort((a, b) => numOf(a.name) - numOf(b.name) || String(a.name).localeCompare(String(b.name)));
    const T = { dD: 0, dM: 0, bM: 0, gD: 0, gM: 0 };
    const nm = n => { n = String(n); const i = n.lastIndexOf('-'); return i > 0 ? `#${esc(n.slice(i + 1).trim())} - ${esc(n.slice(0, i).trim())}` : esc(n); };
    const rows = forks.map(x => { const k = 'f' + x.id, d = f.day[k] || 0, m = f.mon[k] || 0, g = fuelGroup(x.fuel), c = [0, 0, 0, 0, 0];
      if (g === 'D') { c[0] = d; c[1] = m; T.dD += d; T.dM += m; } else if (g === 'B') { c[2] = m; T.bM += m; } else { c[3] = d; c[4] = m; T.gD += d; T.gM += m; }
      return `<tr><td style="text-align:left;font-weight:700">${nm(x.name)}</td><td class="or2">${OK(c[0])}</td><td class="gn">${OK(c[1])}</td><td>${OK(c[2])}</td><td class="gn">${OK(c[3])}</td><td class="gn">${OK(c[4])}</td></tr>`; }).join('');
    const tot = `<tr><td class="gn" style="text-align:left">TOTAL</td><td class="gn">${OK(T.dD)}</td><td class="gn">${OK(T.dM)}</td><td>${OK(T.bM)}</td><td class="gn">${OK(T.gD)}</td><td class="gn">${OK(T.gM)}</td></tr>`;
    return `<div class="c"><div style="display:flex;gap:8px;align-items:center;margin-bottom:4px"><h3 style="flex:1">เชื้อเพลิง<br><small style="font-size:11px;font-weight:400;opacity:.8">ด. = รวมทั้งเดือน</small></h3><img src="img/d1_fuel.png" style="height:44px" alt=""></div>
      <table style="font-size:11px"><tr><th>รถ</th><th>ดีเซล/วัน</th><th>ดีเซล/ด.</th><th>เบนซิน/ด.</th><th>แก๊ส/วัน</th><th>แก๊ส/ด.</th></tr>${rows}${tot}</table></div>`;
  }
  function page(sm, st) {
    return `${hdr()}${kpRow(sm)}<div class="main"><div class="lc">${stockCard(st)}${recvCard(sm)}</div>
      <div class="rc"><div class="g g1">${chartCard(sm)}${downIdle(sm)}${wasteCard(sm)}${convCard(sm)}</div>
      <div class="g g2">${weighCard(sm)}${scrapCard(sm)}${rewindCard(sm)}${fuelCard(sm)}</div></div></div>`;
  }


  /* ============================ แท็บข้าง: ที่มาของข้อมูล ============================ */
  const gradeOf = c => { const m = String(c || '').toUpperCase().match(/^([A-Z]+)\s*(\d{2,3})/); return m ? { k: m[1] + m[2], s: 'เกรด ' + m[1] + ' · ' + m[2] + ' แกรม' } : { k: String(c || '-'), s: '' }; };
  const rowsOf = (map, sub, unit) => { const tot = Object.values(map).reduce((a, b) => a + b, 0);
    return { rows: Object.entries(map).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k: typeof k === 'object' ? k : k, s: sub ? sub(k) : '', v })), total: tot, unit: unit || 'kg' }; };
  function usageMap(mc, onlyDay) {
    const cur = S.cache.cur, hasM = cur.usageMach && cur.usage.some(r => machOf(r.corrugator_no));
    const src = mc === 'all' ? cur.usage : (hasM ? cur.usage : (cur.raw || [])).filter(r => machOf(r.corrugator_no) === mc);
    const m = {}, sb = {}; src.forEach(r => { if (onlyDay && r.usage_date !== S.day) return; const g = gradeOf(r.item_code); m[g.k] = (m[g.k] || 0) + num(r.used_kgs); sb[g.k] = g.s; });
    return rowsOf(m, k => sb[k]);
  }
  const dayLbl = () => dayTxt(S.day), monLbl = () => TH_FULL[S.month - 1] + ' ' + (S.year + 543);
  const T2 = (a, b) => [Object.assign({ n: 'วันนี้' }, a), Object.assign({ n: 'ทั้งเดือน' }, b)];
  const SRC_USE = 'ที่มา: บันทึกเบิกใช้ม้วนกระดาษ (usage_records) · จัดกลุ่มตามเกรด + แกรมจากรหัสสินค้า';
  const mach = (c, name) => sm => ({ title: name + ' · เบิกผลิต', sub: `${kgTxt(c === 'all' ? sm.dd.total : sm.dd[c])} Kg. · ${dayLbl()}`, tabs: T2(usageMap(c, true), usageMap(c, false)), foot: SRC_USE + (c === 'all' ? '' : ' · แยกเครื่องจากเลขเครื่องลูกฟูก') });
  const convRows = (kinds, onlyDay) => { const m = {}, LB = { full_: 'ม้วนเต็ม', part_: 'ม้วนเศษ', feed_: 'ผ่านราง' };
    S.cache.cur.conv.forEach(r => { if (r.section !== 'conveyer') return; const p = Object.keys(LB).find(x => String(r.item || '').startsWith(x)); if (!p || !kinds.includes(p)) return; if (onlyDay && r.log_date !== S.day) return;
      const mc = String(r.item).slice(p.length).toUpperCase(); const k = mc + ' · ' + LB[p]; m[k] = (m[k] || 0) + num(r.value_num); });
    return Object.assign(rowsOf(m, null, 'ม้วน'), { sort: 'k' }); };
  const convSpec = (title, kinds) => sm => { const a = convRows(kinds, true), b = convRows(kinds, false); [a, b].forEach(x => x.rows.sort((p, q) => p.k.localeCompare(q.k)));
    return { title, sub: dayLbl(), tabs: T2(a, b), foot: 'ที่มา: บันทึกข้อมูลประจำวัน › ลำเลียงราง (daily_log)' }; };
  const supName = k => (SUPS[k] ? SUPS[k][1] : k);
  const tblHtml = (head, body) => `<table class="dtb"><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${body.map(r => `<tr>${r.map((c, i) => `<td${i === 0 ? ' class="l"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table>`;
  const DR = {
    tot: mach('all', 'ยอดเบิกผลิตรวม'), C1: mach('C1', 'เครื่องลูกฟูก C1'), C2: mach('C2', 'เครื่องลูกฟูก C2'), C3: mach('C3', 'เครื่องลูกฟูก C3'),
    roll: convSpec('ยอดเบิกกระดาษ (ม้วนเต็ม / ม้วนเศษ)', ['full_', 'part_']),
    conv: convSpec('ลำเลียงราง · แยกเครื่อง', ['full_', 'feed_']),
    stock: (sm, st) => { const m = {}, sb = {}; Object.entries(st.byGrade || {}).forEach(([g, o]) => { m[g] = o.full + o.scrap + o.wait; sb[g] = `เต็ม ${fmt(o.full)} · เศษ ${fmt(o.scrap)} · รอกรอ ${fmt(o.wait)}`; });
      return { title: 'Stock คงเหลือ · แยกตามเกรด', sub: `${fmt(st.total)} Roll · ณ ${st.date ? dayTxt(st.date) : dayLbl()}`, tabs: [Object.assign({ n: 'ทั้งหมด' }, rowsOf(m, k => sb[k], 'Roll'))], foot: 'ที่มา: ฟังก์ชัน get_stock_matrix (ตาราง stock_balance) · นับจำนวนม้วนตามเกรด' }; },
    recv: sm => { const f = o => { const m = {}, sb = {}; Object.entries(o).forEach(([k, x]) => { m[k] = x.kg; sb[k] = fmt(x.n) + ' ม้วน'; }); const r = rowsOf(m, null, 'kg'); r.rows.forEach(x => { x.s = sb[x.k]; x.k = supName(x.k); }); return r; };
      return { title: 'ยอดรับกระดาษเข้าคลัง · แยกผู้ขาย', sub: dayLbl(), tabs: T2(f(sm.rc.day), f(sm.rc.mon)), foot: 'ที่มา: รายการรับม้วนเข้าคลัง (receive_rolls) · นับ 1 แถว = 1 ม้วน' }; },
    chart: sm => { const n = lastDay(S.year, S.month), rows = []; for (let d = 1; d <= n; d++) { const a = sm.perDay[d] || 0, b = sm.prevPerDay[d] || 0; if (!a && !b) continue; const df = a ? a - b : null;
        rows.push([d, a ? fmt(a) : '-', b ? fmt(b) : '-', df == null ? '-' : `<b class="${df >= 0 ? 'up' : 'dn'}">${(df > 0 ? '+' : '') + fmt(df)}</b>`]); }
      return { title: 'จำนวนเบิกผลิต · รายวัน', sub: `${monLbl()} เทียบ ปี ${S.year + 542}`, tabs: [{ n: 'รายวัน (Kg.)', html: tblHtml(['วันที่', 'ปี ' + (S.year + 543), 'ปี ' + (S.year + 542), 'ผลต่าง'], rows) }], foot: SRC_USE }; },
    down: sm => { const days = {}; ['C1', 'C2', 'C3'].forEach(c => sm.down[c].forEach(x => { (days[x.d] = days[x.d] || {})[c] = x.m; }));
      const rows = Object.keys(days).sort().map(d => [Number(d.slice(8, 10)), ...['C1', 'C2', 'C3'].map(c => days[d][c] != null ? clk(days[d][c]) + ' น.' : '-')]);
      return { title: 'เวลาเลิกเครื่องลูกฟูก · รายวัน', sub: monLbl(), tabs: [{ n: 'รายวัน', html: tblHtml(['วันที่', 'C1', 'C2', 'C3'], rows) }], foot: 'ที่มา: บันทึกข้อมูลประจำวัน › เวลาเลิกเครื่อง (daily_log)' }; },
    idle: sm => { const f = k => { const m = {}; Object.entries(sm.idle.by).forEach(([n, o]) => { m[n === '-' ? 'ไม่ระบุสาย' : n] = o[k]; }); return rowsOf(m, null, 'นาที'); };
      return { title: 'เครื่องลูกฟูกจอดรอ · แยกสาย', sub: `ทำงาน ${fmt(sm.idle.monWork)} นาที · สูญเสีย ${fmt(sm.idle.monWait)} นาที (เดือนนี้)`, tabs: T2(f('day'), f('mon')), foot: 'ที่มา: บันทึกข้อมูลประจำวัน › จอดรอ (daily_log)' }; },
    waste: sm => { const nm = k => (S.wasteNames && S.wasteNames[k]) || WASTE_NAMES[k] || k; const f = o => { const r = rowsOf(o, null, 'kg'); r.rows.forEach(x => { x.k = nm(x.k); }); return r; };
      return { title: 'น้ำหนักกระดาษสูญเสีย · แยกรายการ', sub: dayLbl(), tabs: T2(f(sm.waste.day), f(sm.waste.mon)), foot: 'ที่มา: บันทึกข้อมูลประจำวัน › กระดาษเสีย (daily_log)' }; },
    weigh: sm => { const mk = rs => tblHtml(['วันที่', 'ผู้ขาย', 'Grade', 'GSM', 'เลขม้วน', 'นน.', 'ชั่งจริง', 'ต่าง'], rs.map(r => { const d = r.sys != null ? r.real - r.sys : null; return [Number(r.d.slice(8, 10)), esc(r.sup || '-'), esc(r.g || '-'), r.z != null ? r.z : '-', esc(r.sn), r.sys != null ? fmt(r.sys) : '-', fmt(r.real), d == null || d === 0 ? '-' : fmt(d)]; }));
      return { title: 'สุ่มชั่งน้ำหนักม้วนกระดาษ · รายการทั้งหมด', sub: dayLbl(), tabs: [{ n: 'วันนี้', html: mk(sm.wrows.filter(r => r.d === S.day)) }, { n: 'ทั้งเดือน', html: mk(sm.wrows) }], foot: 'ที่มา: บันทึกข้อมูลประจำวัน › สุ่มชั่ง (daily_log)' }; },
    scrap: sm => { const f = o => { const m = {}, sb = {}; Object.entries(o).forEach(([k, x]) => { m[k] = x.kg; sb[k] = `${fmt(x.t)} เที่ยว · ${fmt(x.bd)} มัด`; }); const r = rowsOf(m, k => sb[k], 'kg'); return r; };
      return { title: 'ส่งเศษอัด · แยกผู้ซื้อ', sub: dayLbl(), tabs: T2(f(sm.sc.day), f(sm.sc.mon)), foot: 'ที่มา: บันทึกการส่งเศษอัด (daily_scrap_trips)' }; },
    rewind: sm => { const f = o => rowsOf(o, null, 'kg');
      return { title: 'เบิกรอกรอ · แยกกลุ่มเกรด', sub: dayLbl(), tabs: T2(f(sm.rw.gDay), f(sm.rw.gMon)), foot: 'ที่มา: บันทึกข้อมูลประจำวัน › เบิกกรอ (daily_log)' }; },
    fuel: sm => { const f = o => { const m = {}, sb = {}; (S.forks || []).forEach(x => { const v = o['f' + x.id] || 0; m[x.name] = v; sb[x.name] = x.fuel || ''; }); return rowsOf(m, k => sb[k], ''); };
      return { title: 'เชื้อเพลิง · รายคัน', sub: dayLbl(), tabs: T2(f(sm.fuel.day), f(sm.fuel.mon)), foot: 'ที่มา: บันทึกข้อมูลประจำวัน › เชื้อเพลิง (daily_log) ร่วมกับรายชื่อรถ (mg_forklifts)' }; }
  };
  const CARD_MAP = [['.kp>:nth-child(1)', 'tot'], ['.kp>:nth-child(2)', 'C1'], ['.kp>:nth-child(3)', 'C2'], ['.kp>:nth-child(4)', 'C3'], ['.kp>:nth-child(5)', 'roll'], ['.lc .s1', 'stock'], ['.lc .s2', 'recv'],
    ['.g1>.c:nth-child(1)', 'chart'], ['.g1>div:nth-child(2)>.c:nth-child(1)', 'down'], ['.g1>div:nth-child(2)>.c:nth-child(2)', 'idle'], ['.g1>.c:nth-child(3)', 'waste'], ['.g1>.c:nth-child(4)', 'conv'],
    ['.g2>.c:nth-child(1)', 'weigh'], ['.g2>.c:nth-child(2)', 'scrap'], ['.g2>.c:nth-child(3)', 'rewind'], ['.g2>.c:nth-child(4)', 'fuel']];
  function tagCards() { CARD_MAP.forEach(([s, k]) => { const e = S.doc.querySelector(s); if (e) e.setAttribute('data-dr', k); }); }
  function closeDr() { const d = S.doc; if (!d) return; ['d1Ov', 'd1Dr'].forEach(i => { const e = d.getElementById(i); if (e) e.classList.remove('on'); }); S.dr = null; }
  function drawDr() {
    const d = S.doc, D = S.dr; if (!D) return;
    let o = d.getElementById('d1Ov'), p = d.getElementById('d1Dr');
    if (!o) { o = d.createElement('div'); o.id = 'd1Ov'; p = d.createElement('div'); p.id = 'd1Dr'; d.documentElement.appendChild(o); d.documentElement.appendChild(p); }
    const sp = D.spec, tb = sp.tabs[D.tab], many = tb.rows && tb.rows.length > 5;
    const chip = i => ['#ff8a00', '#8fa4cf', '#c9803a'][i] || '#e6ecf8';
    let body;
    if (tb.html) body = `<div class="dscr">${tb.html}</div>`;
    else {
      const rows = tb.rows.slice(0, D.top || 9999), mx = Math.max(1, ...rows.map(r => r.v));
      body = rows.length ? `<div class="dscr">${rows.map((r, i) => `<div class="dr"><span class="dn" style="background:${chip(i)};color:${i < 3 ? '#fff' : '#5a6b92'}">${i + 1}</span><div class="dk"><b>${esc(r.k)}</b><small>${esc(r.s || '')}</small></div><div class="db"><i style="width:${r.v / mx * 100}%"></i></div><div class="dv">${fmt(r.v)} <small>${tb.unit || ''}${tb.total > 0 && tb.unit ? ' · ' + fmt(r.v / tb.total * 100, 0) + '%' : ''}</small></div></div>`).join('')}
        <div class="dtot"><span>รวมทั้งหมด</span><span>${fmt(tb.total)} ${tb.unit || ''}</span></div></div>` : '<div class="dscr"><div class="dempty">ไม่มีข้อมูลในช่วงนี้</div></div>';
    }
    p.innerHTML = `<div class="dh"><div><div class="dt1">${esc(sp.title)}</div><div class="dt2">${esc(sp.sub || '')}</div></div><button type="button" class="dx" data-act="close" title="ปิด"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="dbar"><span class="dp">${sp.tabs.length > 1 ? sp.tabs.map((t, i) => `<span class="${i === D.tab ? 'on' : ''}" data-act="tab" data-i="${i}">${esc(t.n)}</span>`).join('') : ''}</span>
      <span class="dp">${many ? [[5, 'Top 5'], [10, 'Top 10'], [0, 'ทั้งหมด']].map(([n, l]) => `<span class="${(D.top || 0) === n ? 'on' : ''}" data-act="top" data-n="${n}">${l}</span>`).join('') : ''}</span></div>
      ${body}<div class="dfoot">${esc(sp.foot || '')}</div>`;
    requestAnimationFrame(() => { o.classList.add('on'); p.classList.add('on'); });
  }
  function openDr(key) { const f = DR[key]; if (!f || !S.sm) return; let spec; try { spec = f(S.sm, S.st || {}); } catch (e) { console.warn('[d1] drawer', e); return; } S.dr = { spec, tab: 0, top: 10 }; drawDr(); }
  const H2C = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
  function flattenDonuts(d, w) {                   // html2canvas ไม่รองรับ conic-gradient → วาดเป็น SVG แทน
    d.querySelectorAll('.don').forEach(el => {
      const bg = el.getAttribute('style') || '', m = bg.match(/conic-gradient\((.+?) 0 ([\d.]+)%\s*,\s*(.+?) 0\)/); if (!m) return;
      const col = m[1], pc = Math.min(100, parseFloat(m[2])), rest = m[3], R = 52, C = 2 * Math.PI * 40;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="104" height="104" viewBox="0 0 104 104"><circle cx="52" cy="52" r="40" fill="none" stroke="${rest}" stroke-width="24"/><circle cx="52" cy="52" r="40" fill="none" stroke="${col}" stroke-width="24" stroke-dasharray="${C * pc / 100} ${C}" transform="rotate(-90 52 52)"/></svg>`;
      el.style.background = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '") center/100% 100% no-repeat';
    });
  }
  function flattenVertical(d, w) {                 // html2canvas วาดตัวอักษรแนวตั้งไม่ได้ → แปลงเป็นภาพ SVG ก่อนถ่าย
    d.querySelectorAll('span').forEach(el => {
      const cs = w.getComputedStyle(el); if (!/vertical/.test(cs.writingMode)) return;
      const r = el.getBoundingClientRect(), txt = (el.textContent || '').trim(); if (!txt || !r.width || !r.height) return;
      const fs = parseFloat(cs.fontSize), wd = Math.ceil(r.width), ht = Math.ceil(r.height);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wd}" height="${ht}" viewBox="0 0 ${wd} ${ht}"><text transform="translate(${wd / 2 + fs * .35},${ht}) rotate(-90)" font-family="Sarabun,Noto Sans Thai,sans-serif" font-size="${fs}" font-weight="${cs.fontWeight}" fill="${cs.color}">${esc(txt)}</text></svg>`;
      el.style.cssText += `;writing-mode:horizontal-tb;transform:none;width:${wd}px;height:${ht}px`;
      el.innerHTML = `<img src="data:image/svg+xml;utf8,${encodeURIComponent(svg)}" width="${wd}" height="${ht}" style="display:block">`;
    });
  }
  async function saveImg() {
    if (!S.sm || S.saving) return;
    S.saving = true; closeDr(); closeCal();
    const W = Math.round(parseFloat(S.doc.body.style.getPropertyValue('--W'))), H = Math.round(parseFloat(S.doc.body.style.getPropertyValue('--H')));
    const f = document.createElement('iframe');     // ถ่ายจากหน้าต่างซ่อนที่ขนาดเต็ม 1:1 → ไม่ขึ้นกับสเกล/การเลื่อน/เมนูซ้าย
    f.style.cssText = `position:fixed;left:-30000px;top:0;width:${W}px;height:${H}px;border:0;opacity:0;pointer-events:none`; document.body.appendChild(f);
    try {
      await new Promise(res => { f.onload = res; f.srcdoc = frameHtml(); });
      const d = f.contentDocument, w = f.contentWindow, b = d.body;
      d.getElementById('r').innerHTML = page(S.sm, S.st || { empty: true }); setVars(b, W, H); b.style.zoom = 1;
      try { await d.fonts.ready; } catch (e) { /* ไม่รองรับ */ }
      await Promise.all([...d.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
      if (!w.html2canvas) await new Promise((ok, no) => { const s = d.createElement('script'); s.src = window.D1_H2C || H2C; s.onload = ok; s.onerror = () => no(new Error('โหลดตัวช่วยบันทึกรูปไม่สำเร็จ (ต้องต่ออินเทอร์เน็ต)')); d.head.appendChild(s); });
      flattenDonuts(d, w); flattenVertical(d, w); await new Promise(r => setTimeout(r, 150));
      const cv = await w.html2canvas(b, { backgroundColor: '#00266f', scale: 2, width: W, height: H, windowWidth: W, windowHeight: H, x: 0, y: 0, scrollX: 0, scrollY: 0, useCORS: true, logging: false });
      await new Promise(res => cv.toBlob(bl => { const a = document.createElement('a'); a.href = URL.createObjectURL(bl); a.download = `PaperRollControl_${S.day}.png`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); res(); }, 500); }, 'image/png'));
    } catch (e) { console.error('[d1] save', e); alert('บันทึกรูปไม่สำเร็จ: ' + (e.message || e)); }
    finally { f.remove(); S.saving = false; }
  }

  /* ============================ ปฏิทินเลือกวันที่ ============================ */
  const TH_MS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function closeCal() { const d = S.doc; if (!d) return; ['d1CalOv', 'd1Cal2'].forEach(i => { const e = d.getElementById(i); if (e) e.remove(); }); S.calOpen = false; }
  function toggleCal() { if (S.calOpen) { closeCal(); return; } closeDr(); const [y, m] = S.day.split('-').map(Number); S.cal = { y, m }; S.calOpen = true; drawCal(); }
  function drawCal() {
    const d = S.doc, { y, m } = S.cal; let ov = d.getElementById('d1CalOv'), p = d.getElementById('d1Cal2');
    const anchor = d.getElementById('d1Cal').getBoundingClientRect(), iw = S.fr.clientWidth;
    if (!ov) { ov = d.createElement('div'); ov.id = 'd1CalOv'; p = d.createElement('div'); p.id = 'd1Cal2'; d.documentElement.appendChild(ov); d.documentElement.appendChild(p); }
    const today = isoOf(new Date()), first = new Date(y, m - 1, 1).getDay(), n = lastDay(y, m), has = S.cache && S.cache.ym === `${y}-${pad(m)}` && S.sm ? new Set(S.sm.dates) : new Set();
    let cells = ''; for (let i = 0; i < first; i++) cells += '<i></i>';
    for (let dd = 1; dd <= n; dd++) { const iso = `${y}-${pad(m)}-${pad(dd)}`, fut = iso > today, sun = dowOf(iso) === 0;
      cells += `<button type="button" class="cd${iso === S.day ? ' sel' : ''}${iso === today ? ' td' : ''}${sun ? ' su' : ''}${has.has(iso) ? ' hv' : ''}" ${fut ? 'disabled' : `data-act="cd" data-iso="${iso}"`}>${dd}</button>`; }
    p.style.top = (anchor.bottom + 8) + 'px'; p.style.right = Math.max(8, iw - anchor.right - 40) + 'px';
    p.innerHTML = `<div class="ch"><button type="button" class="cn" data-act="cm" data-s="-1" title="เดือนก่อน">‹</button><b>${TH_FULL[m - 1]} ${y + 543}</b><button type="button" class="cn" data-act="cm" data-s="1" title="เดือนถัดไป">›</button></div>
      <div class="cw">${WDS.map((w, i) => `<span${i === 0 ? ' class="su"' : ''}>${w}</span>`).join('')}</div><div class="cg">${cells}</div>
      <div class="cf"><span><i class="dot"></i> มีข้อมูล</span><button type="button" data-act="ct">วันนี้</button></div>`;
  }

  /* ============================ iframe + ควบคุมหน้า ============================ */
  const HOST_CSS = `
html:has(#tab-d1:not(.hidden)),body:has(#tab-d1:not(.hidden)){overflow:hidden!important}
body:has(#tab-d1:not(.hidden)) .page-banner{display:none!important}
#tab-d1:not(.hidden){display:block;height:calc(100vh - var(--tb-h,62px) - 24px);min-height:420px}
#tab-d1 iframe{width:100%;height:100%;border:0;border-radius:14px;display:block;background:#00266f}`;
  function frameHtml() {
    const base = new URL('.', location.href).href;
    return `<!doctype html><html lang="th"><head><meta charset="utf-8"><base href="${base}"><link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700;800&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap" rel="stylesheet"><link rel="stylesheet" href="d1.css?v=6"></head><body class="vU7_3 vT3 vN2 bgA"><div id="r"></div></body></html>`;
  }
  const BASE_W = 2100, MIN_H = 1018, SIDE_RAIL = 116;                     // ความกว้างอ้างอิง = หน้าจอที่ซ่อนเมนูซ้าย
  const KP_H = 138;
  function setVars(b, W, H) {
    const g1h = (H - 24 - 108 - KP_H - 20 - 10) / 2;
    b.classList.toggle('rm', H - MIN_H > 60);
    b.style.setProperty('--W', W + 'px'); b.style.setProperty('--H', H + 'px'); b.style.setProperty('--g1h', g1h + 'px'); b.style.setProperty('--xg', Math.max(0, g1h - 359) + 'px');
  }
  function fit() {
    if (!S.fr || !S.doc || !S.doc.body) return;
    const iw = S.fr.clientWidth, ih = S.fr.clientHeight;
    if (!iw || !ih) return;
    const ref = Math.max(iw, (window.innerWidth || iw) - SIDE_RAIL);        // เมนูซ้ายเปิดอยู่ → iw แคบกว่า ref → ใช้สเกลเดิมแล้วเลื่อนแนวนอน
    const scroll = iw < ref - 2, hAvail = scroll ? ih - 14 : ih;
    const z = Math.max(.4, Math.min(ref / BASE_W, hAvail / MIN_H));
    const W = ref / z, H = hAvail / z, bd = S.doc.body;
    bd.style.zoom = z; setVars(bd, W, H);
    if (S.calOpen) closeCal();
  }
  function ensureFrame() {
    if (S.fr) return Promise.resolve();
    if (!document.getElementById('d1HostCss')) { const s = document.createElement('style'); s.id = 'd1HostCss'; s.textContent = HOST_CSS; document.head.appendChild(s); }
    const host = $('tab-d1'); host.innerHTML = '<iframe id="d1Frame" title="Dashboard 1"></iframe>';
    const f = $('d1Frame');
    return new Promise(res => {
      f.onload = () => {
        S.fr = f; S.doc = f.contentDocument;
        S.doc.addEventListener('click', e => { const n = e.target.closest && e.target.closest('.dnav'); if (n) { closeCal(); stepDay(Number(n.dataset.s)); return; } if (e.target.closest && e.target.closest('#d1Cal')) { toggleCal(); } });
        S.doc.addEventListener('change', e => { if (e.target && e.target.id === 'd1In' && e.target.value) gotoDay(e.target.value); });
        S.doc.addEventListener('click', e => {
          const t = e.target; if (!t || !t.closest) return;
          if (t.closest('#d1Save')) { saveImg(); return; }
          if (t.closest('#d1Ov')) { closeDr(); return; }
          if (t.closest('#d1CalOv')) { closeCal(); return; }
          const ca = t.closest('#d1Cal2 [data-act]');
          if (ca) { const k = ca.dataset.act; if (k === 'cd') { closeCal(); gotoDay(ca.dataset.iso); } else if (k === 'cm') { let { y, m } = S.cal; m += Number(ca.dataset.s); if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } S.cal = { y, m }; drawCal(); } else if (k === 'ct') { closeCal(); gotoDay(isoOf(new Date())); } return; }
          const a = t.closest('[data-act]');
          if (a && S.dr) { const k = a.dataset.act; if (k === 'close') closeDr(); else if (k === 'tab') { S.dr.tab = Number(a.dataset.i); drawDr(); } else if (k === 'top') { S.dr.top = Number(a.dataset.n); drawDr(); } return; }
          if (t.closest('.dnav,.cal,#d1Dr')) return;
          const c = t.closest('[data-dr]'); if (c) openDr(c.dataset.dr);
        });
        S.doc.addEventListener('keydown', e => { if (e.key === 'Escape') { closeDr(); closeCal(); } });
        window.addEventListener('resize', fit); try { new ResizeObserver(fit).observe(f); } catch (x) { /* เบราว์เซอร์เก่า */ } fit(); res();
      };
      f.srcdoc = frameHtml();
    });
  }
  function show(html) { const r = S.doc && S.doc.getElementById('r'); if (r) { r.innerHTML = html; tagCards(); fit(); } }
  const msg = t => `<div style="padding:40px;font-size:22px;font-weight:700">${t}</div>`;
  function gotoDay(iso) {
    if (!iso || iso > isoOf(new Date())) return;
    closeDr();
    S.day = iso; S.year = Number(iso.slice(0, 4)); S.month = Number(iso.slice(5, 7)); load(false);
  }
  function stepDay(dir) {
    const d = new Date(S.day + 'T00:00:00'); do { d.setDate(d.getDate() + dir); } while (d.getDay() === 0);
    gotoDay(isoOf(d));
  }
  async function load(first) {
    const tk = ++S.token, ym = `${S.year}-${pad(S.month)}`;
    try {
      if (!S.cache || S.cache.ym !== ym || first === 'force') {
        if (!S.doc.getElementById('r').innerHTML) show(msg('กำลังโหลดข้อมูล…'));
        const [cur, prevU] = await Promise.all([fetchMonth(S.year, S.month), fetchPrevUsage(S.year - 1, S.month), loadForks(), ensureMaster(), loadWasteNames()]);
        S.cache = { ym, cur, prevU, at: Date.now() };
      }
      let sm = summarize(S.cache.cur, S.cache.prevU);
      if (first === true && !sm.dates.includes(S.day)) {                         // วันตั้งต้นไม่มีข้อมูล → ใช้วันล่าสุดที่มีข้อมูลในเดือนนั้น
        const c = sm.dates.filter(d => d <= isoOf(new Date()) && dowOf(d) !== 0); if (c.length) { S.day = c[c.length - 1]; sm = summarize(S.cache.cur, S.cache.prevU); }
      }
      let st; try { st = await fetchStock(S.day); } catch (e) { console.warn('[d1] stock', e); st = { empty: true }; }
      if (tk !== S.token) return;
      S.sm = sm; S.st = st; S.last = Date.now(); show(page(sm, st));
    } catch (e) { console.error('[d1]', e); show(msg('โหลดข้อมูลไม่สำเร็จ: ' + esc(e.message || e))); }
  }
  window.initD1Tab = async function () {
    await ensureFrame();
    if (!S.inited) {
      S.inited = true; S.day = defDay(); S.year = Number(S.day.slice(0, 4)); S.month = Number(S.day.slice(5, 7));
      await load(true);
    } else { fit(); if (Date.now() - (S.last || 0) > 60000) { S.cache = null; load(false); } }
  };
})();
