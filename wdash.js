/* =====================================================================
   wdash.js — หน้า "Dashboard : Paper Roll Stock Management" (คลังม้วนกระดาษ)
   รอบ 1: โครงหน้า + ตัวกรอง + หัวข้อ 1 (KPI) + หัวข้อ 2 (Stock คงเหลือ)
   ข้อมูล: usage_records_raw (is_valid, แยกเครื่องด้วย corrugator_no) · daily_log (conveyer full_/part_) · get_stock_matrix
   ===================================================================== */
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
  const supOf = x => { const u = String(x || '').toUpperCase(); return u.includes('MKP') ? 'MKP' : u.includes('EKP') ? 'EKP' : 'อื่น ๆ'; };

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
    return t;
  }

  // ---------- วาด ----------
  function kpi(cls, title, big, unit, sub, share) {
    return `<div class="wd-k ${cls}"><div class="wd-kt">${title}</div><div class="wd-kv">${big}<small>${unit}</small></div>${sub}${share || ''}</div>`;
  }
  function shareBar(p, label) {
    return `<div class="wd-sb"><i style="width:${Math.max(0, Math.min(100, p))}%"></i></div><div class="wd-ks">${label}</div>`;
  }
  function renderKpi(sm) {
    const { mon, dd, roll, prevTotal } = sm;
    const pct = (v) => mon.total > 0 ? v / mon.total * 100 : 0;
    const yoy = prevTotal > 0 ? (mon.total - prevTotal) / prevTotal * 100 : null;
    const yoyTxt = yoy == null ? '' : `<span class="wd-yoy ${yoy >= 0 ? 'up' : 'dn'}">${yoy >= 0 ? '▲' : '▼'} ${fmt(Math.abs(yoy), 1)}% จากปีก่อน</span>`;
    const mach = (c, cls) => {
      const has = mon[c] > 0;
      return kpi(cls, 'เครื่องลูกฟูก : ' + c, has ? tonS(dd[c]) : '-', 'ตัน',
        has ? `<div class="wd-ks">รวมทั้งเดือน <b>${tonS(mon[c])}</b></div>` : `<div class="wd-ks">ไม่มีการผลิต · รวมทั้งเดือน <b>-</b></div>`,
        shareBar(has ? pct(mon[c]) : 0, has ? `สัดส่วนของยอดเบิกผลิตรวม ${fmt(pct(mon[c]), 0)}%` : 'ไม่มีข้อมูลในเดือนนี้'));
    };
    const tot = roll.dayFull + roll.dayPart, monT = roll.monFull + roll.monPart;
    const fp = monT > 0 ? roll.monFull / monT * 100 : 0;
    return `<div class="wd-kp">
      ${kpi('o', 'ยอดเบิกผลิต', tonS(dd.total), 'ตัน', `<div class="wd-ks">รวมทั้งเดือน <b>${tonS(mon.total)}</b> ${yoyTxt}</div>`, shareBar(mon.total > 0 ? 100 : 0, 'ทุกเครื่องรวมกัน'))}
      ${mach('C1', 'p')}${mach('C2', 'c')}${mach('C3', 'g')}
      <div class="wd-k y"><div class="wd-kt">ยอดเบิกกระดาษ (จำนวนม้วน)</div>
        <div class="wd-sb dk"><i style="width:${fp}%"></i></div>
        <div class="wd-3"><div><span>ม้วนเต็ม</span><b>${fmt(roll.dayFull)}</b></div><div><span>ม้วนเศษ</span><b>${fmt(roll.dayPart)}</b></div><div><span>รวมวันนี้</span><b>${fmt(tot)}</b></div></div>
        <div class="wd-ks dk">รวมทั้งเดือน เต็ม <b>${fmt(roll.monFull)}</b> · เศษ <b>${fmt(roll.monPart)}</b></div></div>
    </div>`;
  }
  function renderStock(st) {
    if (st.empty) return `<div class="wd-card wd-s4"><h3>Stock คงเหลือ</h3><div class="wd-empty">ไม่มีข้อมูล Stock ณ วันที่ ${dayTxt(S.day)}</div></div>`;
    const p = v => st.total > 0 ? v / st.total * 100 : 0, p2 = v => (st.nf + st.fsc) > 0 ? v / (st.nf + st.fsc) * 100 : 0;
    const seg = [['ม้วนเต็ม', st.full, 'b1', 'full'], ['ม้วนเศษ', st.scrap, 'b2', 'scrap'], ['ม้วนรอกรอ', st.wait, 'b3', 'waiting']];
    const col = ([l, v, c, k]) => `<div class="wd-sc3 ${c}"><span>${l}</span><b>${fmt(p(v), 1)}<small>%</small></b><em>${fmt(v)} ม้วน</em>
      <div class="lv"><i style="width:0%"></i></div><div class="mx" data-mk="${k}" data-cnt="${v}">สูงสุด …</div></div>`;
    return `<div class="wd-card wd-s4"><h3>Stock คงเหลือ</h3>
      <div class="wd-stt"><div class="wd-big o">${fmt(st.total)}<small>ม้วน</small></div>
        </div>
      <div class="wd-sc3s">${seg.map(col).join('')}</div><div class="wd-fsb"><div class="bar"><i class="nf" style="width:${p2(st.nf)}%"></i><i class="fs" style="width:${p2(st.fsc)}%"></i></div><div class="lg"><span class="nf"><u></u>Non-FSC <b>${fmt(p2(st.nf), 1)}%</b><em>${fmt(st.nf)} ม้วน</em></span><span class="fs"><u></u>FSC <b>${fmt(p2(st.fsc), 1)}%</b><em>${fmt(st.fsc)} ม้วน</em></span></div></div></div>`;
  }
  // Stock สูงสุดของเดือน แยกตามสถานะ (เต็ม/เศษ/รอกรอ): นับแถวใน stock_balance รายวัน (1 แถว = 1 ม้วน) แล้วเลือกวันที่มากสุด · เก็บผลไว้ไม่ดึงซ้ำ
  async function loadStkMax() {
    const ym = `${S.year}-${pad(S.month)}`, tk = S.token, ST = ['full', 'scrap', 'waiting'];
    const set = r => document.querySelectorAll('#tab-wdash .wd-sc3 .mx').forEach(el => { const o = r && r[el.dataset.mk]; el.textContent = o && o.d ? `สูงสุด ${fmt(o.v)}` : 'สูงสุด -'; const li = el.parentNode.querySelector('.lv i'); if (li) li.style.width = o && o.v ? Math.min(100, Number(el.dataset.cnt) / o.v * 100) + '%' : '0%'; if (o && o.d) el.title = `สูงสุดในเดือนนี้ เมื่อวันที่ ${Number(o.d.slice(8, 10))} ${TH_M[S.month - 1]}`; });
    S.stkMax = S.stkMax || {};
    try {
      let r = S.stkMax[ym];
      if (!r) {
        const n = lastDay(S.year, S.month), jobs = [];
        for (let d = 1; d <= n; d++) { const ds = `${ym}-${pad(d)}`; ST.forEach(s => jobs.push((async () => { const x = await supabase.from('stock_balance').select('id', { count: 'exact', head: true }).eq('stock_date', ds).eq('roll_status', s); return [s, ds, x.error ? null : (x.count || 0)]; })())); }
        const res = await Promise.all(jobs); r = { full: { v: 0, d: null }, scrap: { v: 0, d: null }, waiting: { v: 0, d: null } };
        res.forEach(([s, ds, c]) => { if (c != null && c > r[s].v) r[s] = { v: c, d: ds }; });
        S.stkMax[ym] = r;
      }
      if (tk !== S.token) return;
      set(r);
    } catch (e) { console.warn('[wdash] stkmax', e); set(null); }
  }

  // ---------- หัวข้อ 3: กราฟเบิกผลิตรายวัน ----------
  function renderDailyTon(sm) {
    const n = lastDay(S.year, S.month), W = 1500, H = 228, L = 48, R = 12, T = 14, B = 28, ph = H - T - B, pw = W - L - R;
    const cur = sm.perDay, prev = sm.prevPerDay;
    let mx = 0; for (let d = 1; d <= n; d++) mx = Math.max(mx, cur[d] || 0, prev[d] || 0);
    const stepT = mx > 0 ? Math.pow(10, Math.floor(Math.log10(mx / 1000))) : 1;   // ตัน
    let top = Math.ceil(mx / 1000 / stepT) * stepT * 1000 || 1000;
    const slot = pw / n, bw = Math.min(20, slot * .36);
    const y = v => T + ph - v / top * ph;
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = top / 4 * i, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="wd-gl"/><text x="${L - 6}" y="${yy + 3}" text-anchor="end" class="wd-ax">${fmt(v / 1000, 0)}</text>`; }
    const selD = Number(S.day.slice(8, 10));
    for (let d = 1; d <= n; d++) {
      const cx = L + slot * (d - .5), a = prev[d], c = cur[d];
      if (a) g += `<rect x="${cx - bw - 1}" y="${y(a)}" width="${bw}" height="${T + ph - y(a)}" rx="3" class="wd-bp"/><text transform="translate(${cx - bw / 2 - 1},${y(a) - 4}) rotate(-90)" class="wd-bl r p">${fmt(a / 1000, 3)}</text>`;
      if (c) g += `<rect x="${cx + 1}" y="${y(c)}" width="${bw}" height="${T + ph - y(c)}" rx="3" class="wd-bc ${d === selD ? 'sel' : ''}"/><text transform="translate(${cx + bw / 2 + 1},${y(c) - 4}) rotate(-90)" class="wd-bl ${d === selD ? 'sel' : ''}">${fmt(c / 1000, 3)}</text>`;
      g += `<rect x="${cx - slot / 2}" y="${T}" width="${slot}" height="${ph + B}" class="wd-hit" data-d="${d}"/>`;
      if (d % 2 === 1) g += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="wd-ax">${d}</text>`;
    }
    const yy = n => String(n + 543).slice(2);
    return `<div class="wd-card wd-s8"><div class="wd-chd"><h3>จำนวนเบิกผลิต (ตัน) <small>${TH_M[S.month - 1]} ${S.year + 543}</small>
      <span class="wd-lg"><i style="background:#b9b3e0;opacity:.5"></i>ปี ${yy(S.year - 1)}<i style="background:linear-gradient(#fde047,#ec4899)"></i>ปี ${yy(S.year)}</span></h3>${ctabs()}</div>
      <svg viewBox="0 0 ${W} ${H}" class="wd-svg" id="wdDaily"><defs><linearGradient id="wdG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde047"/><stop offset=".5" stop-color="#ff8a1f"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs>${g}</svg></div>`;
  }

  const ctabs = () => `<div class="wd-ctw"><span class="wd-ctab"><b data-t="roll" class="${S.chartTab === 'roll' ? 'on' : ''}">ม้วน · เบิกใช้ เทียบ ใช้ตามผลผลิต</b><b data-t="ton" class="${S.chartTab === 'ton' ? 'on' : ''}">ตัน · เทียบปีก่อน</b></span></div>`;
  const niceStep = mx => { if (mx <= 0) return 10; const raw = mx / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };
  const smoothPath = pts => { let d = `M${pts[0][0]},${pts[0][1]}`; for (let i = 1; i < pts.length; i++) { const [xa, ya] = pts[i - 1], [xb, yb] = pts[i], cx = (xa + xb) / 2; d += ` C${cx},${ya} ${cx},${yb} ${xb},${yb}`; } return d; };
  function renderDaily(sm) {
    if (S.chartTab === 'ton') return renderDailyTon(sm);
    const rl = sm.rl, n = lastDay(S.year, S.month), selD = Number(S.day.slice(8, 10));
    const sum = o => Object.values(o).reduce((a, v) => a + v, 0);
    const mI = sum(rl.iR), mP = sum(rl.pR), kI = sum(rl.iKg), kP = sum(rl.pKg), dI = rl.iR[selD] || 0, dP = rl.pR[selD] || 0, dkI = rl.iKg[selD] || 0, dkP = rl.pKg[selD] || 0;
    const pct = (i, p) => i > 0 ? (i - p) / i * 100 : null;
    const W = 1500, H = 300, L = 48, R = 12, T = 60, B = 28, ph = H - T - B, pw = W - L - R, slot = pw / n, bw = Math.min(18, slot * .32);
    let mx = 0; for (let d = 1; d <= n; d++) mx = Math.max(mx, rl.iR[d] || 0, rl.pR[d] || 0);
    const step = niceStep(mx), top = Math.max(step, Math.ceil(mx / step) * step), y = v => T + ph - v / top * ph;
    let g = `<defs><linearGradient id="wdRo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffa24a"/><stop offset="1" stop-color="#f472b6"/></linearGradient><linearGradient id="wdRc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#818cf8"/></linearGradient><linearGradient id="wdRs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ec4899" stop-opacity=".20"/><stop offset="1" stop-color="#ec4899" stop-opacity=".04"/></linearGradient></defs>`;
    for (let v = 0; v <= top + 1e-9; v += step) { const yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="wd-gl"/><text x="${L - 6}" y="${yy + 3}" text-anchor="end" class="wd-ax">${fmt(v, 0)}</text>`; }
    const cxOf = d => L + slot * (d - .5);
    g += `<rect x="${cxOf(selD) - slot / 2 + 1}" y="${T - 46}" width="${slot - 2}" height="${ph + 46}" rx="${Math.min(14, slot / 2)}" fill="url(#wdRs)"/>`;
    for (let d = 1; d <= n; d++) {
      const cx = cxOf(d), i = rl.iR[d] || 0, p = rl.pR[d] || 0, ki = rl.iKg[d] || 0, kp = rl.pKg[d] || 0, sel = d === selD;
      if (ki) g += `<rect x="${cx - bw - 1.5}" y="${y(i)}" width="${bw}" height="${Math.max(2, T + ph - y(i))}" rx="${bw / 2}" fill="url(#wdRo)" class="wd-rbar ${sel ? 'sel' : ''}"/><text transform="translate(${cx - bw / 2 - 1.5},${y(i) - 4}) rotate(-90)" class="wd-bl r ${sel ? 'sel' : ''}">${tonS(ki)}</text>`;
      if (kp) g += `<rect x="${cx + 1.5}" y="${y(p)}" width="${bw}" height="${Math.max(2, T + ph - y(p))}" rx="${bw / 2}" fill="url(#wdRc)" class="wd-rbar ${sel ? 'sel' : ''}"/><text transform="translate(${cx + bw / 2 + 1.5},${y(p) - 4}) rotate(-90)" class="wd-bl r c ${sel ? 'sel' : ''}">${tonS(kp)}</text>`;
      g += `<rect x="${cx - slot / 2}" y="${T - 46}" width="${slot}" height="${ph + 46 + B}" class="wd-hit" data-d="${d}"/>`;
      g += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="wd-ax ${dowOf(`${S.year}-${pad(S.month)}-${pad(d)}`) === 0 ? 'sun' : ''} ${sel ? 'sel' : ''}">${d}</text>`;
    }
    // เส้นโค้งส่วนต่าง %
    const SH = 84, ST = 18, SB = 22, sph = SH - ST - SB, pts = [], vals = [];
    for (let d = 1; d <= n; d++) { const v = pct(rl.iKg[d] || 0, rl.pKg[d] || 0); if (v != null && (rl.iKg[d] || 0) > 0) vals.push([d, v]); }
    const vmax = Math.max(1, ...vals.map(v => v[1])), vmin = Math.min(0, ...vals.map(v => v[1])), sy = v => ST + sph - (v - vmin) / (vmax - vmin) * sph;
    let sg = `<line x1="${L}" x2="${W - R}" y1="${sy(0)}" y2="${sy(0)}" class="wd-gl"/><text x="2" y="${ST + 4}" class="wd-ax">ส่วนต่าง</text><text x="2" y="${ST + 16}" class="wd-ax">(%)</text>`;
    vals.forEach(([d, v]) => pts.push([cxOf(d), sy(v)]));
    if (pts.length > 1) { const sp = smoothPath(pts); sg += `<defs><linearGradient id="wdRw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff8a1f" stop-opacity=".35"/><stop offset="1" stop-color="#ff8a1f" stop-opacity="0"/></linearGradient></defs><path d="${sp} L${pts[pts.length - 1][0]},${sy(0)} L${pts[0][0]},${sy(0)} Z" fill="url(#wdRw)"/><path d="${sp}" fill="none" stroke="#ea580c" stroke-width="2.2" stroke-linecap="round"/>`; }
    vals.forEach(([d, v], k) => { const sel = d === selD; sg += `<circle cx="${pts[k][0]}" cy="${pts[k][1]}" r="${sel ? 4.4 : 2.8}" fill="var(--wd-card)" stroke="#ea580c" stroke-width="${sel ? 2.4 : 1.6}"/><text x="${pts[k][0]}" y="${pts[k][1] - 7}" text-anchor="middle" class="wd-pl ${sel ? 'sel' : ''}">${fmt(v, 1)}</text>`; });
    for (let d = 1; d <= n; d++) sg += `<rect x="${cxOf(d) - slot / 2}" y="0" width="${slot}" height="${SH}" class="wd-hit" data-d="${d}"/>`;
    const q = (cls, ttl, a, b) => `<div class="wd-qk ${cls}"><span>${ttl}</span><b>${a}</b><em>${b}</em></div>`;
    const dm = pct(kI, kP), dd = pct(dkI, dkP);
    const note = rl.noStd > 0 ? `<div class="wd-cap">⚠ มี ${tonS(rl.noStd)} ตัน ที่ไม่พบน้ำหนักมาตรฐานใน Data Master — แสดงเป็นตัน แต่นับเป็นม้วนไม่ได้</div>` : '';
    return `<div class="wd-card wd-s8"><div class="wd-chd"><h3>จำนวนม้วน เบิกใช้ เทียบ ใช้ตามผลผลิต <small>${TH_M[S.month - 1]} ${S.year + 543} · ม้วน = กก. ÷ น้ำหนักมาตรฐาน (Data Master)</small></h3>${ctabs()}</div>
      <div class="wd-cbody"><div class="wd-qks">${q('o', 'เบิกใช้', `${fmt(dI)}<small>ม้วน · ${tonS(dkI)} ตัน</small>`, `รวมทั้งเดือน ${fmt(mI)} ม้วน · ${tonS(kI)} ตัน`)}${q('c', 'ใช้ตามผลผลิต', `${fmt(dP)}<small>ม้วน · ${tonS(dkP)} ตัน</small>`, `รวมทั้งเดือน ${fmt(mP)} ม้วน · ${tonS(kP)} ตัน`)}${q('w', 'ส่วนต่าง (ของเสีย)', `${dd == null ? '-' : fmt(dd, 2) + '%'}`, `รวมทั้งเดือน ${dm == null ? '-' : fmt(dm, 2) + '%'} · ${fmt(mI - mP)} ม้วน · ${tonS(kI - kP)} ตัน`)}</div>
      <div class="wd-cmain"><div class="wd-lgr"><span><i style="background:#f97316"></i>เบิกใช้</span><span><i style="background:#6366f1"></i>ใช้ตามผลผลิต</span><span class="m">ตัวเลขบนแท่ง = ตัน</span></div>
      <svg viewBox="0 0 ${W} ${H}" class="wd-svg" id="wdDaily">${g}</svg>
      <svg viewBox="0 0 ${W} ${SH}" class="wd-svg wd-sstrip">${sg}</svg></div></div>${note}</div>`;
  }

  // ---------- หัวข้อ 4: เวลาเลิกเครื่อง + จอดรอ ----------
  function clockTxt(m) { m = Math.round(m); return `${pad(Math.floor(m / 60))}.${pad(m % 60)}`; }
  function renderDown(sm) {
    const all = [].concat(sm.down.C1, sm.down.C2, sm.down.C3).map(x => x.m);
    let lo = 720, hi = 1560;
    if (all.length) { lo = Math.min(lo, Math.floor(Math.min(...all) / 60) * 60); hi = Math.max(hi, Math.ceil(Math.max(...all) / 60) * 60); }
    const W = 640, L = 64, R = 24, rowH = 32, H = rowH * 3 + 24, pw = W - L - R;
    const X = m => L + (m - lo) / (hi - lo) * pw;
    const cols = { C1: '#22d3ee', C2: '#ec4899', C3: '#34d399' };
    let g = '';
    ['C1', 'C2', 'C3'].forEach((c, i) => {
      const cy = 26 + i * rowH, arr = sm.down[c].map(x => x.m), dd = sm.downDay[c];
      g += `<text x="0" y="${cy + 4}" class="wd-tl">${c}</text><line x1="${L}" x2="${W - R}" y1="${cy}" y2="${cy}" class="wd-gl"/>`;
      if (!arr.length) { g += `<text x="${L + 6}" y="${cy + 4}" class="wd-ax">ไม่มีเวลาเลิกในเดือนนี้</text>`; return; }
      g += `<line x1="${X(Math.min(...arr))}" x2="${X(Math.max(...arr))}" y1="${cy}" y2="${cy}" stroke="${cols[c]}" stroke-width="7" stroke-linecap="round" opacity=".45"/>`;
      if (dd && dd.m != null) g += `<circle cx="${X(dd.m)}" cy="${cy}" r="8" fill="${cols[c]}" stroke="#fff" stroke-width="3"/><text x="${Math.min(X(dd.m), W - 40)}" y="${cy - 14}" text-anchor="middle" class="wd-dl">${clockTxt(dd.m)} น.</text>`;
      else if (dd && dd.t) g += `<text x="${L + 6}" y="${cy - 12}" class="wd-dl">${esc(dd.t)}</text>`;
      else g += `<text x="${W - R}" y="${cy - 12}" text-anchor="end" class="wd-ax">วันนี้ไม่มีเวลา</text>`;
    });
    const step = Math.max(60, Math.ceil((hi - lo) / 4 / 60) * 60);
    for (let m = lo; m <= hi; m += step) g += `<text x="${X(m)}" y="${H - 4}" text-anchor="middle" class="wd-ax">${pad(Math.floor(m / 60) % 24)}:00</text>`;
    const id = sm.idle, dp = id.dayWork > 0 ? id.dayWait / id.dayWork * 100 : null, mp = id.monWork > 0 ? id.monWait / id.monWork * 100 : null;
    const c3 = (cls, v, l, sub) => `<div class="wd-m ${cls}"><b>${v}</b><span>${l}</span><em>${sub}</em></div>`;
    const yr = S.mode === 'y';
    const by = id.by || {}, cell = (k, ttl) => { const o = by[k] || { day: 0, mon: 0 }; return `<div class="${o.mon > 0 ? 'on' : ''}"><span>${ttl}</span><b>${o.day > 0 ? fmt(o.day) : '-'}</b><em>เดือน ${o.mon > 0 ? fmt(o.mon) : '-'}</em></div>`; };
    const nm = k => k === '-' ? 'ไม่ระบุ' : k.replace('/', ' กะ'), ent = f => Object.keys(by).filter(k => by[k][f] > 0).sort().map(k => `${nm(k)} ${fmt(by[k][f])} น.`);
    const dEnt = ent('day'), mEnt = ent('mon');
    const idleTxt = yr ? '' : `<span class="wd-ibx">${dEnt.length ? 'วันนี้ ' + dEnt.join(' · ') : 'วันนี้ไม่มีจอดรอ'}</span><span class="wd-ibx m">${mEnt.length ? 'เดือน ' + mEnt.join(' · ') : ''}</span>`;
    const idleBy = '';
    return `<div class="wd-card wd-s6"><h3>${yr ? 'เครื่องจอดรอ' : 'เวลาเลิกเครื่องลูกฟูก · เครื่องจอดรอ'}</h3>
      ${yr ? '' : `<svg viewBox="0 0 ${W} ${H}" class="wd-svg" id="wdDown">${g}</svg>`}
      <div class="wd-ms">${c3('b', fmt(id.dayWork) + ' นาที', 'เวลาทำงาน', 'รวมเดือน ' + fmt(id.monWork))}${c3('p', fmt(id.dayWait) + ' นาที', 'เครื่องลูกฟูกจอดรอ', 'รวมเดือน ' + fmt(id.monWait) + idleTxt)}${c3('y', dp == null ? '-' : fmt(dp, 2) + '%', 'จอดรอ', 'รวมเดือน ' + (mp == null ? '-' : fmt(mp, 2) + '%'))}</div>${idleBy}</div>`;
  }

  // ---------- หัวข้อ 5: น้ำหนักกระดาษสูญเสีย ----------
  function renderWaste(sm) {
    const w = sm.waste, keys = [...new Set([...Object.keys(w.mon), ...Object.keys(w.day)])].sort((a, b) => (w.mon[b] || 0) - (w.mon[a] || 0));
    const nm = k => (S.wasteNames && S.wasteNames[k]) || WASTE_NAMES[k] || k;
    const col = k => WASTE_COL[keys.indexOf(k) % WASTE_COL.length];
    const mx = Math.max(1, ...keys.map(k => Math.max(w.day[k] || 0, w.mon[k] || 0)));
    const pm = sm.mon.total > 0 ? w.monTot / sm.mon.total * 100 : null;
    const rows = keys.map(k => { const d = w.day[k] || 0, m = w.mon[k] || 0;
      return `<div class="wd-wr"><span class="wd-wn"><i style="background:${col(k)}"></i>${esc(nm(k))}</span><div class="wd-tr"><i class="f" style="width:${m / mx * 100}%;background:${col(k)}"></i><i style="width:${d / mx * 100}%;background:${col(k)}"></i></div><span class="wd-wv">${fmt(d)} <em>เดือน ${fmt(m)}</em></span></div>`; }).join('');
    return `<div class="wd-card wd-s6"><h3>น้ำหนักกระดาษสูญเสีย (กก.)</h3>
      <div class="wd-wb2"><span class="d">${fmt(w.dayTot)}<small>กก.</small></span><span class="m">รวมทั้งเดือน · <b>${fmt(w.monTot)}</b> กก.${pm == null ? '' : ' <b>' + fmt(pm, 2) + '%</b>'}</span></div>
      ${rows || '<div class="wd-empty">ยังไม่มีข้อมูลกระดาษเสียในเดือนนี้</div>'}</div>`;
  }

  // ---------- หัวข้อ 6: ยอดรับกระดาษเข้าคลัง ----------
  function renderReceive(sm) {
    const rc = sm.rc, sum = o => Object.values(o).reduce((a, x) => ({ n: a.n + x.n, kg: a.kg + x.kg }), { n: 0, kg: 0 });
    const dt = sum(rc.day), mt = sum(rc.mon);
    const COL = { MKP: '#34d399', EKP: '#ff8a1f', 'อื่น ๆ': '#22d3ee' };
    const bars = ['MKP', 'EKP'].map(k => { const d = rc.day[k] || { n: 0, kg: 0 }, p = dt.kg > 0 ? d.kg / dt.kg * 100 : 0;
      return `<div class="wd-hb"><span>${k}</span><div class="wd-tr"><i style="width:${p}%;background:${COL[k]}"></i></div><b>${fmt(d.n)} ม้วน · ${tonS(d.kg)} ตัน</b></div>`; }).join('');
    const mrows = ['MKP', 'EKP', 'อื่น ๆ'].map(k => { const m = rc.mon[k] || { n: 0, kg: 0 };
      return `<div class="wd-mr"><span><i style="background:${COL[k]}"></i>${k}</span><b>${fmt(m.n)} · ${tonS(m.kg)}</b></div>`; }).join('');
    return `<div class="wd-card wd-s7"><h3>ยอดรับกระดาษเข้าคลัง</h3>
      <div class="wd-big2"><span class="o">${fmt(dt.n)}<small>ม้วน</small></span><span class="o">${tonS(dt.kg)}<small>ตัน</small></span></div>
      ${bars}<div class="wd-cap">รวมทั้งเดือน</div>
      <div class="wd-tot"><span>${fmt(mt.n)} ม้วน</span><b>${tonS(mt.kg)} ตัน</b></div>${mrows}</div>`;
  }

  // ---------- หัวข้อ 7: เชื้อเพลิง ----------
  function renderFuel(sm) {
    const forks = S.forks || [], f = sm.fuel;
    const G = { D: ['ดีเซล', 'ลิตร', 'gD'], B: ['เบนซิน', 'ลิตร', 'gB'], G: ['แก๊ส', 'ถัง', 'gG'] };
    const rows = forks.map(x => { const k = 'f' + x.id; return { n: String(x.name), g: fuelGroup(x.fuel), d: f.day[k] || 0, m: f.mon[k] || 0 }; });
    const numOf = n => { const m = String(n).match(/(\d+)\s*$/); return m ? Number(m[1]) : 1e9; };
    const act = rows.filter(r => r.m > 0 || r.d > 0).sort((a, b) => numOf(a.n) - numOf(b.n) || String(a.n).localeCompare(String(b.n))), idle = rows.filter(r => !(r.m > 0 || r.d > 0)).sort((a, b) => numOf(a.n) - numOf(b.n));
    const tot = {}; Object.keys(G).forEach(g => { tot[g] = { d: 0, m: 0 }; }); rows.forEach(r => { if (tot[r.g]) { tot[r.g].d += r.d; tot[r.g].m += r.m; } });
    if (!act.length) return `<div class="wd-card wd-s5"><h3>เชื้อเพลิง <small>${dayTxt(S.day)}</small></h3><div class="wd-empty">ยังไม่มีข้อมูลเชื้อเพลิงในเดือนนี้</div></div>`;
    const sp = n => { const i = n.lastIndexOf('-'); return i > 0 ? [n.slice(0, i), n.slice(i + 1)] : ['', n]; };
    const gg = r => G[r.g] || G.D;
    const col = (cls, inner) => act.map(r => `<div class="${cls} ${gg(r)[2]}">${inner(r)}</div>`).join('');
    const sum = Object.keys(G).filter(g => tot[g].m > 0 || tot[g].d > 0).map(g => `<span class="${G[g][2]}"><i></i>${G[g][0]} <b>${tot[g].d ? fmt(tot[g].d) : '-'}</b> / เดือน <b>${fmt(tot[g].m)}</b> ${G[g][1]}</span>`).join('');
    return `<div class="wd-card wd-s5"><h3>เชื้อเพลิง <small>${dayTxt(S.day)}</small></h3>
      <div class="wd-fy" style="--n:${act.length}">
        <div class="lb">รถ</div>${col('nm', r => { const s = sp(r.n); return `<small>${esc(s[0])}</small><b>${esc(s[1])}</b>`; })}
        <div class="lb">ชนิด</div>${col('ty', r => `<u>${gg(r)[0]}</u>`)}
        <div class="lb">วันนี้</div>${col('dv', r => `${r.d ? fmt(r.d) : '-'}<small>${gg(r)[1]}</small>`)}
        <div class="lb">รวมเดือน</div>${col('mv', r => `${fmt(r.m)}<small>${gg(r)[1]}</small>`)}
      </div>
      <div class="wd-fsum">${sum}</div>
      ${idle.length ? `<div class="wd-fidle">ไม่มีการเติมในเดือนนี้: ${idle.map(r => '#' + esc(r.n)).join(' · ')}</div>` : ''}</div>`;
  }

  // ---------- หัวข้อ 8: ลำเลียงราง ----------
  function renderConv(sm) {
    const r = sm.roll;
    const blk = (cls, ttl, full, feed) => {
      const non = Math.max(0, full - feed), pp = full > 0 ? feed / full * 100 : null, np = full > 0 ? non / full * 100 : null;
      return `<div class="wd-cv wd-cvp ${cls}">${ttl ? `<div class="wd-kt">${ttl}</div>` : ''}
        <div class="wd-cvh"><div class="wd-kv">${fmt(full)}<small>ม้วน</small></div><div class="wd-pp"><b>${pp == null ? '-' : fmt(pp, 1) + '%'}</b><span>ผ่านราง</span></div></div>
        <div class="wd-pbar"><i class="y" style="width:${pp == null ? 0 : Math.min(100, pp)}%"></i><i class="n" style="width:${np == null ? 0 : Math.min(100, np)}%"></i></div>
        <div class="wd-cvl"><span class="y"><i></i>ผ่านราง ${fmt(feed)}${pp == null ? '' : ' (' + fmt(pp, 2) + '%)'}</span><span class="n"><i></i>ไม่ผ่าน ${fmt(non)}${np == null ? '' : ' (' + fmt(np, 2) + '%)'}</span></div></div>`;
    };
    return `<div class="wd-card wd-s7"><h3>ลำเลียงราง <small>ยอดเบิกม้วนเต็ม</small></h3>
      <div class="wd-cvs">${blk('d', '', r.dayFull, r.dayFeed)}${blk('m', 'รวมทั้งเดือน', r.monFull, r.monFeed)}</div></div>`;
  }

  // ---------- หัวข้อ 9: เบิกกรอ - รับจากกรอ ----------
  const GCOL = { CA: '#ec4899', KA: '#ff8a1f', KI: '#a855f7', KK: '#22d3ee', KW: '#34d399', 'อื่น ๆ': '#94a3b8' };
  function renderRewind(sm) {
    const rw = sm.rw;
    const box = (cls, ttl, o) => `<div class="wd-rb ${cls}">${ttl ? `<div class="wd-kt">${ttl}</div>` : ''}<div class="wd-rg"><div><span>เบิกกรอ</span><b>${fmt(o.outN)}<small>ม้วน</small></b><em>${tonS(o.outW)} ตัน</em></div><div><span>รับจากกรอ</span><b>${fmt(o.inN)}<small>ม้วน</small></b><em>${tonS(o.inW)} ตัน</em></div></div></div>`;
    const keys = ['CA', 'KA', 'KI', 'KK', 'KW'].concat(rw.gMon['อื่น ๆ'] || rw.gDay['อื่น ๆ'] ? ['อื่น ๆ'] : []);
    const mx = Math.max(1, ...keys.map(k => rw.gMon[k] || 0)), W = 380, H = 150, T = 20, B = 30, ph = H - T - B, slot = W / keys.length, bw = Math.min(40, slot * .6);
    let g = '';
    keys.forEach((k, i) => {
      const v = rw.gMon[k] || 0, h = v / mx * ph, x = slot * (i + .5) - bw / 2;
      g += `<rect x="${x}" y="${T + ph - Math.max(h, v ? 3 : 2)}" width="${bw}" height="${Math.max(h, v ? 3 : 2)}" rx="6" fill="${v ? GCOL[k] : 'var(--wd-track)'}"/><text x="${x + bw / 2}" y="${T + ph - h - 6}" text-anchor="middle" class="wd-dl">${v ? fmt(v) : '-'}</text><text x="${x + bw / 2}" y="${H - 10}" text-anchor="middle" class="wd-tl">${k}</text>`;
    });
    return `<div class="wd-card wd-s5"><h3>เบิกกรอ - รับจากกรอ</h3><div class="wd-rwx"><div class="wd-rbs">${box('d', '', rw.day)}${box('m', 'รวมทั้งเดือน', rw.mon)}</div>
      <div class="wd-rch"><div class="wd-cap">เบิกกรอ แยกเกรด · รวมทั้งเดือน (ม้วน)</div><svg viewBox="0 0 ${W} ${H}" class="wd-svg">${g}</svg></div></div></div>`;
  }

  // ---------- หัวข้อ 10: ส่งเศษขายออก ----------
  function renderScrap(sm) {
    const sc = sm.sc, NAME = { MKP: ['มหาชัย คราฟท์ เปเปอร์', '#19c28b'], EKP: ['เอลีท คราฟท์ เปเปอร์', '#ff8a1f'] };
    const buyers = ['MKP', 'EKP'].concat(Object.keys(sc.mon).concat(Object.keys(sc.day)).filter((b, i, a) => !NAME[b] && a.indexOf(b) === i));
    const z = { t: 0, bd: 0, kg: 0 }, sum = o => Object.values(o).reduce((a, x) => ({ t: a.t + x.t, bd: a.bd + x.bd, kg: a.kg + x.kg }), { ...z });
    const dt = sum(sc.day), mt = sum(sc.mon), pc = (v, t) => t > 0 && v > 0 ? fmt(v / t * 100, 1) + '%' : '-';
    const colr = b => NAME[b] ? NAME[b][1] : '#94a3b8';
    const panel = b => { const d = sc.day[b] || z, m = sc.mon[b] || z;
      return `<div class="wd-sp" style="--c:${colr(b)}"><div class="wd-sph"><b>${esc(b)}</b><span>${NAME[b] ? NAME[b][0] : ''}</span></div>
        <div class="wd-spd"><b>${d.kg ? tonS(d.kg) : '-'}</b><small>ตัน</small><em>${d.bd ? fmt(d.bd) + ' มัด' : ''}${d.t ? ' · ' + fmt(d.t) + ' เที่ยว' : ''}</em></div>
        <div class="wd-spm"><span>รวมทั้งเดือน</span><b>${m.kg ? tonS(m.kg) : '-'} ตัน</b><span>${m.bd ? fmt(m.bd) + ' มัด' : '-'} · ${fmt(m.t)} เที่ยว</span><u>${pc(m.kg, mt.kg)}</u></div></div>`; };
    const bar = mt.kg > 0 ? `<div class="wd-stk">${buyers.filter(b => sc.mon[b]).map(b => `<i style="width:${sc.mon[b].kg / mt.kg * 100}%;background:${colr(b)}"></i>`).join('')}</div>` : '';
    const trk = o => ['12 ล้อ', 'พ่วง', 'เทรลเลอร์'].filter(k => o[k]).map(k => `${k} ${fmt(k && o[k])}`).join(' · ') || '-';
    return `<div class="wd-card wd-s12"><h3>ส่งเศษขายออก <small>รวมวันนี้ ${tonS(dt.kg)} ตัน · ${fmt(dt.bd)} มัด · ${fmt(dt.t)} เที่ยว</small></h3>
      <div class="wd-sps" style="--n:${buyers.length}">${buyers.map(panel).join('')}</div>
      <div class="wd-spb">${bar}<div class="wd-sbl"><span>สัดส่วนผู้ซื้อ รวมทั้งเดือน ${tonS(mt.kg)} ตัน</span><span>${buyers.filter(b => sc.mon[b]).map(b => `<b style="color:${colr(b)}">${esc(b)} ${pc(sc.mon[b].kg, mt.kg)}</b>`).join(' ')}</span></div></div>
      <div class="wd-strk"><span>เที่ยววันนี้ <b>${trk(sc.truckDay)}</b></span><span>เที่ยวเดือนนี้ <b>${trk(sc.truckMon)}</b></span></div></div>`;
  }

  // ---------- หัวข้อ 11: สุ่มชั่งน้ำหนักม้วนกระดาษจากการรับเข้า ----------
  function renderWeigh(sm) {
    const yr = S.mode === 'y', all = sm.wrows, dayR = yr ? all : all.filter(r => r.d === S.day);
    const dcls = d => d < 0 ? 'n' : d > 0 ? 'p' : 'z', dtx = d => (d > 0 ? '+' : '') + fmt(d);
    const side = (sup, grad) => {
      const mon = all.filter(r => r.sup === sup), day = dayR.filter(r => r.sup === sup);
      const neg = mon.filter(r => r.sys != null && r.real < r.sys).length, dsum = mon.reduce((a, r) => a + (r.sys != null ? r.real - r.sys : 0), 0);
      const list = day.map(r => { const d = r.sys != null ? r.real - r.sys : null;
        return `<div class="wd-wi"><b>${esc(r.sn)}</b><span class="c">${esc(r.g || '-')}${r.z != null ? ' · ' + r.z : ''}</span><span class="s">${r.sys != null ? fmt(r.sys) : '-'}</span><span class="ar">→</span><span class="r">${fmt(r.real)}</span><span class="d ${d == null ? 'z' : dcls(d)}">${d == null ? '-' : dtx(d)}</span></div>`; }).join('');
      return `<div><div class="wd-sup" style="background:${grad}">${sup}</div>
        <div class="wd-mc"><div><span>วันนี้</span><b>${fmt(day.length)}</b></div><div><span>เดือน</span><b>${fmt(yr ? mon.length / (S.yrN || 1) : mon.length)}</b></div><div class="n"><span>ระบบมากกว่า</span><b>${fmt(neg)}</b></div><div><span>ผลต่าง</span><b>${mon.length ? dtx(dsum) + ' กก.' : '-'}</b></div></div>
        <div class="wd-wi hd"><span>เลขม้วน</span><span style="text-align:center">เกรด · ขนาด</span><span style="text-align:right">ระบบ (กก.)</span><span></span><span style="text-align:right">ชั่งจริง (กก.)</span><span style="text-align:center">ผลต่าง</span></div>
        ${list || '<div class="wd-empty" style="padding:12px">วันนี้ไม่มีรายการสุ่มชั่ง</div>'}</div>`;
    };
    return `<div class="wd-card wd-s12"><h3>สุ่มชั่งน้ำหนักม้วนกระดาษจากการรับเข้า <small>ผลต่าง = ชั่งจริง − ระบบ</small></h3>
      <div class="wd-wg">${side('MKP', 'linear-gradient(90deg,#0f9d6b,#19c28b)')}${side('EKP', 'linear-gradient(90deg,#d97a00,#f5a623)')}</div></div>`;
  }

  // จัดวางการ์ด: A = แถวสมดุล (เชื้อเพลิงสูงคู่กับรับเข้า+ลำเลียงราง) · B = 2 คอลัมน์เรียงต่อกัน
  const sp = (h, c) => h.replace(/wd-s\d+/, c);
  function place(c) {
    if (S.lay === 'b') {
      const L = [c.stock, c.waste, c.receive, c.weigh], R = [c.down, c.rewind, c.conv, c.fuel, c.scrap];
      return `<div class="wd-flow">${sp(c.chart, 'wd-sx')}<div class="wd-cols"><div class="wd-colw">${L.map(h => sp(h, 'wd-sx')).join('')}</div><div class="wd-colw">${R.map(h => sp(h, 'wd-sx')).join('')}</div></div></div>`;
    }
    return `<div class="wd-grid">${sp(c.stock, 'wd-s4')}${sp(c.chart, 'wd-s8')}${sp(c.down, 'wd-s6')}${sp(c.waste, 'wd-s6')}<div class="wd-stack wd-s7">${sp(c.receive, 'wd-sx')}${sp(c.conv, 'wd-sx')}</div>${sp(c.fuel, 'wd-s5')}${sp(c.rewind, 'wd-s6')}${sp(c.scrap, 'wd-s6')}${sp(c.weigh, 'wd-s12')}</div>`;
  }
  function renderAll(sm, st) {
    setTimeout(loadStkMax, 0);
    return renderKpi(sm) + place({ stock: renderStock(st), chart: renderDaily(sm), down: renderDown(sm), waste: renderWaste(sm), receive: renderReceive(sm), fuel: renderFuel(sm), conv: renderConv(sm), rewind: renderRewind(sm), scrap: renderScrap(sm), weigh: renderWeigh(sm) });
  }

  function fillFilters() {
    $('wdYear').innerHTML = S.years.map(y => `<option value="${y}" ${y === S.year ? 'selected' : ''}>${y + 543}</option>`).join('');
    $('wdMonthSel').innerHTML = TH_FULL.map((t, i) => `<option value="${i + 1}" ${i + 1 === S.month ? 'selected' : ''}>${t}</option>`).join('');
    fillDayBtn(); buildDd('wdYear', 'ปี'); buildDd('wdMonthSel', 'เดือน');
  }
  // ตัวเลือกปี/เดือนแบบกำหนดเอง (ซ่อน <select> เดิมไว้ ใช้ค่าและ onchange เดิม)
  function buildDd(id, ttl) {
    const sel = $(id); if (!sel) return;
    let w = sel.parentNode.querySelector(`.wd-dd[data-for="${id}"]`);
    if (!w) {
      w = document.createElement('span'); w.className = 'wd-dd' + (sel.classList.contains('wd-mf') ? ' wd-mf' : ''); w.dataset.for = id;
      w.innerHTML = '<button type="button" class="wd-ddb"><b></b><i>▾</i></button><div class="wd-ddp hidden"></div>';
      sel.style.display = 'none'; sel.parentNode.insertBefore(w, sel.nextSibling);
      w.querySelector('.wd-ddb').onclick = e => { e.stopPropagation(); const p = w.querySelector('.wd-ddp'), was = p.classList.contains('hidden'); closeDds(); if (was) p.classList.remove('hidden'); };
      w.querySelector('.wd-ddp').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; e.stopPropagation(); closeDds(); sel.value = b.dataset.v; if (sel.onchange) sel.onchange(); };
      if (!window.__wdDdClose) { window.__wdDdClose = 1; document.addEventListener('click', closeDds); }
    }
    const cur = sel.value, opts = [...sel.options];
    w.querySelector('.wd-ddb b').textContent = (opts.find(o => o.value === cur) || {}).textContent || ttl;
    const p = w.querySelector('.wd-ddp'); p.className = 'wd-ddp hidden ' + (id === 'wdMonthSel' ? 'mon' : 'yr');
    p.innerHTML = `<div class="wd-ddg">${opts.map(o => `<button type="button" data-v="${o.value}" title="${o.textContent}" class="${o.value === cur ? 'on' : ''}">${id === 'wdMonthSel' ? TH_M[Number(o.value) - 1] : o.textContent}</button>`).join('')}</div>`;
  }
  function closeDds() { document.querySelectorAll('#tab-wdash .wd-ddp').forEach(p => p.classList.add('hidden')); }
  function fillDayBtn() {
    const b = $('wdDayBtn'); if (!b || !S.day || S.day.startsWith('0000')) return;
    b.innerHTML = `<span>ณ วันที่</span><b>${WDS[dowOf(S.day)]} ${dayTxt(S.day)}</b><i>▾</i>`;
  }
  function updDayBar() {
    const el = $('wdDayBar'); if (!el) return;
    if (S.mode === 'y') { el.innerHTML = `<span class="k">ข้อมูล</span><b>ทั้งปี ${S.year + 543}</b><span class="wd-dp ok">รวมทั้งปี · เฉลี่ยต่อเดือน</span>`; return; }
    const has = S.days.includes(S.day);
    el.innerHTML = `<span class="k">ข้อมูล ณ วันที่</span><b>วัน${WDN[dowOf(S.day)]} ${dayTxt(S.day)}</b><span class="wd-dp ${has ? 'ok' : 'no'}">${has ? 'บันทึกแล้ว' : 'ไม่มีข้อมูล'}</span>`;
  }
  function pickDay() {
    const dflt = defDay(), ym = `${S.year}-${pad(S.month)}`;
    if (dflt.slice(0, 7) === ym) return dflt;
    const c = S.days.filter(d => dowOf(d) !== 0);
    return c.length ? c[c.length - 1] : (S.days.length ? S.days[S.days.length - 1] : ym + '-01');
  }
  // ปฏิทินเลือกวัน
  function calHtml() {
    const y = S.year, m = S.month, n = lastDay(y, m), first = (new Date(y, m - 1, 1).getDay() + 6) % 7, today = isoOf(new Date());
    let cells = ''; for (let i = 0; i < first; i++) cells += '<i></i>';
    for (let d = 1; d <= n; d++) {
      const iso = `${y}-${pad(m)}-${pad(d)}`, fu = iso > today, cls = [iso === S.day ? 'on' : '', fu ? 'fu' : (S.days.includes(iso) ? 'dd' : 'nd'), dowOf(iso) === 0 ? 'sun' : ''].join(' ');
      cells += `<button type="button" data-iso="${iso}" class="${cls}" ${fu ? 'disabled' : ''}>${d}</button>`;
    }
    return `<div class="wd-calh"><button type="button" data-nav="-1">‹</button><b>${TH_FULL[m - 1]} ${y + 543}</b><button type="button" data-nav="1">›</button></div>
      <div class="wd-calg">${['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map(x => `<u>${x}</u>`).join('')}${cells}</div>
      <div class="wd-calf">ตัวเลขเข้ม = มีข้อมูล · จาง = ไม่มีข้อมูล/ยังไม่ถึง · แดง = วันอาทิตย์</div>`;
  }
  function renderCal() { const c = $('wdCal'); if (c && !c.classList.contains('hidden')) c.innerHTML = calHtml(); }
  function toggleCal(show) { const c = $('wdCal'); const want = show == null ? c.classList.contains('hidden') : show; c.classList.toggle('hidden', !want); if (want) c.innerHTML = calHtml(); }
  function gotoDay(iso) {
    if (!iso) return; const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
    if (!S.years.includes(y)) return;
    if (y !== S.year || m !== S.month) { S.year = y; S.month = m; S.pendingDay = iso; fillFilters(); return load(false); }
    S.day = iso; return onDayChange();
  }
  function stepDay(dir) {
    const d = new Date(S.day + 'T00:00:00'); do { d.setDate(d.getDate() + dir); } while (d.getDay() === 0);
    const iso = isoOf(d); if (iso > isoOf(new Date())) return; gotoDay(iso);
  }

  async function load(keepDay) {
    const tk = ++S.token, body = $('wdBody');
    body.innerHTML = '<div class="wd-loading">⏳ กำลังโหลดข้อมูล…</div>';
    try {
      const [cur, prevU] = await Promise.all([fetchMonth(S.year, S.month), fetchPrevUsage(S.year - 1, S.month), loadForks(), ensureMaster()]);
      if (tk !== S.token) return;
      const prev = { usage: prevU }, tmp = summarize(cur, prev.usage);
      S.days = tmp.dates;
      if (S.pendingDay) { S.day = S.pendingDay; S.pendingDay = null; }
      else if (!keepDay || !S.day || S.day.slice(0, 7) !== `${S.year}-${pad(S.month)}`) S.day = pickDay();
      fillDayBtn(); updDayBar(); renderCal();
      const sm = summarize(cur, prev.usage);
      let st; try { st = await fetchStock(S.day); } catch (e) { console.warn('[wdash] stock', e); st = { empty: true }; }
      if (tk !== S.token) return;
      S.d = { sm, st, cur, prev: prev.usage };
      body.innerHTML = renderAll(sm, st);
      const latest = S.days.length ? dayTxt(S.days[S.days.length - 1]) : '-';
      $('wdUpdated').textContent = 'ข้อมูลล่าสุด · ' + nowTxt(); $('wdUpdated').title = 'วันที่มีข้อมูลเบิกใช้ล่าสุด ' + latest;
    } catch (e) {
      console.error('[wdash]', e);
      body.innerHTML = `<div class="wd-loading">โหลดข้อมูลไม่สำเร็จ: ${esc(e.message || e)}</div>`;
    }
  }

  // ---------- โหมดรายปี ----------
  async function fetchYear(y) {
    const a = `${y}-01-01`, b = `${y}-12-31`;
    const [cur, prevI] = await Promise.all([fetchRange(a, b), fetchIssued(`${y - 1}-01-01`, `${y - 1}-12-31`)]);
    const prev = prevI.rows, usage = cur.usage, conv = cur.conv.filter(r => r.section === 'conveyer');
    const machSrc = cur.usageMach && usage.some(r => machOf(r.corrugator_no)) ? usage : (cur.raw || []);
    const mt = Array.from({ length: 13 }, () => 0), pm = Array.from({ length: 13 }, () => 0), mach = { C1: 0, C2: 0, C3: 0 };
    let last = null;
    usage.forEach(r => { const m = Number(String(r.usage_date).slice(5, 7)); mt[m] += num(r.used_kgs); if (!last || r.usage_date > last) last = r.usage_date; });
    machSrc.forEach(r => { const c = machOf(r.corrugator_no); if (c) mach[c] += num(r.used_kgs); });
    prev.forEach(r => { pm[Number(String(r.usage_date).slice(5, 7))] += num(r.used_kgs); });
    const roll = { full: 0, part: 0 };
    conv.forEach(r => { const it = String(r.item || ''); if (it.startsWith('full_')) roll.full += num(r.value_num); else if (it.startsWith('part_')) roll.part += num(r.value_num); });
    let st; try { st = await fetchStock(last || b); } catch (e) { console.warn('[wdash] stock', e); st = { empty: true }; }
    return { mt, pm, mach, roll, last, st, cur, prev };
  }
  function renderYearKpi(d) {
    const act = []; for (let m = 1; m <= 12; m++) if (d.mt[m] > 0) act.push(m);
    const tot = d.mt.reduce((a, x) => a + x, 0), n = act.length || 1, avg = tot / n;
    const prevSame = act.reduce((a, m) => a + d.pm[m], 0), yoy = prevSame > 0 ? (tot - prevSame) / prevSame * 100 : null;
    const yoyTxt = yoy == null ? '' : `<span class="wd-yoy ${yoy >= 0 ? 'up' : 'dn'}">${yoy >= 0 ? '▲' : '▼'} ${fmt(Math.abs(yoy), 1)}% จากปีก่อน</span>`;
    const mach = (c, cls) => { const v = d.mach[c], has = v > 0, p = tot > 0 ? v / tot * 100 : 0;
      return kpi(cls, 'เครื่องลูกฟูก : ' + c, has ? tonS(v) : '-', 'ตัน', has ? `<div class="wd-ks">เฉลี่ย <b>${tonS(v / n)}</b> ตัน/เดือน</div>` : `<div class="wd-ks">ไม่มีการผลิตในปีนี้</div>`, shareBar(has ? p : 0, has ? `สัดส่วนของยอดเบิกผลิตรวม ${fmt(p, 0)}%` : 'ไม่มีข้อมูลในปีนี้')); };
    const rt = d.roll.full + d.roll.part, fp = rt > 0 ? d.roll.full / rt * 100 : 0;
    return `<div class="wd-kp">
      ${kpi('o', 'ยอดเบิกผลิตทั้งปี', tonS(tot), 'ตัน', `<div class="wd-ks">เฉลี่ย <b>${tonS(avg)}</b> ตัน/เดือน (${act.length} เดือน) ${yoyTxt}</div>`, shareBar(tot > 0 ? 100 : 0, 'ทุกเครื่องรวมกัน · เทียบเดือนเดียวกันของปีก่อน'))}
      ${mach('C1', 'p')}${mach('C2', 'c')}${mach('C3', 'g')}
      <div class="wd-k y"><div class="wd-kt">ยอดเบิกกระดาษทั้งปี (จำนวนม้วน)</div><div class="wd-sb dk"><i style="width:${fp}%"></i></div>
        <div class="wd-3"><div><span>ม้วนเต็ม</span><b>${fmt(d.roll.full)}</b></div><div><span>ม้วนเศษ</span><b>${fmt(d.roll.part)}</b></div><div><span>รวมทั้งปี</span><b>${fmt(rt)}</b></div></div>
        <div class="wd-ks dk">เฉลี่ย ${fmt(rt / n)} ม้วน/เดือน</div></div></div>`;
  }
  function renderYearChart(d) {
    const W = 1500, H = 270, L = 48, R = 12, T = 14, B = 28, ph = H - T - B, pw = W - L - R, slot = pw / 12, bw = Math.min(44, slot * .36);
    let mx = 0; for (let m = 1; m <= 12; m++) mx = Math.max(mx, d.mt[m], d.pm[m]);
    const stepT = mx > 0 ? Math.pow(10, Math.floor(Math.log10(mx / 1000))) : 1, top = Math.ceil(mx / 1000 / stepT) * stepT * 1000 || 1000, y = v => T + ph - v / top * ph;
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = top / 4 * i, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="wd-gl"/><text x="${L - 6}" y="${yy + 3}" text-anchor="end" class="wd-ax">${fmt(v / 1000, 0)}</text>`; }
    for (let m = 1; m <= 12; m++) {
      const cx = L + slot * (m - .5), a = d.pm[m], c = d.mt[m];
      if (a) g += `<rect x="${cx - bw - 1}" y="${y(a)}" width="${bw}" height="${T + ph - y(a)}" rx="4" class="wd-bp"/><text transform="translate(${cx - bw / 2 - 1},${y(a) - 4}) rotate(-90)" class="wd-bl p">${fmt(a / 1000, 3)}</text>`;
      if (c) g += `<rect x="${cx + 1}" y="${y(c)}" width="${bw}" height="${T + ph - y(c)}" rx="4" class="wd-bc"/><text transform="translate(${cx + bw / 2 + 1},${y(c) - 4}) rotate(-90)" class="wd-bl">${fmt(c / 1000, 3)}</text>`;
      g += `<rect x="${cx - slot / 2}" y="${T}" width="${slot}" height="${ph + B}" class="wd-hit" data-m="${m}"/><text x="${cx}" y="${H - 8}" text-anchor="middle" class="wd-ax">${TH_M[m - 1]}</text>`;
    }
    const yy = n => String(n + 543).slice(2);
    return `<div class="wd-card wd-s8"><h3>จำนวนเบิกผลิต (ตัน) รายเดือน <small>ปี ${S.year + 543} · คลิกแท่งเพื่อดูรายเดือน</small>
      <span class="wd-lg"><i style="background:#b9b3e0;opacity:.5"></i>ปี ${yy(S.year - 1)}<i style="background:linear-gradient(#fde047,#ec4899)"></i>ปี ${yy(S.year)}</span></h3>
      <svg viewBox="0 0 ${W} ${H}" class="wd-svg" id="wdYearSvg"><defs><linearGradient id="wdG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde047"/><stop offset=".5" stop-color="#ff8a1f"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs>${g}</svg></div>`;
  }
  // แปลงสรุปทั้งปี: "วัน" = รวมทั้งปี · "เดือน" = เฉลี่ยต่อเดือน
  function yearSm(d) {
    const n = Math.max(1, d.mt.filter(v => v > 0).length), keepDay = S.day;
    S.day = '0000-00-00'; S.yrFlag = true; S.yrN = n;
    let sm; try { sm = summarize(d.cur, d.prev); } finally { S.day = keepDay; }
    const cp = o => JSON.parse(JSON.stringify(o)), avg = o => { const r = {}; Object.keys(o).forEach(k => { const v = o[k]; r[k] = (v && typeof v === 'object') ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, b / n])) : v / n; }); return r; };
    const avgMap = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, b / n])) : v / n]));
    const r = sm.roll; ['Full', 'Part', 'Feed'].forEach(k => { r['day' + k] = r['mon' + k]; r['mon' + k] = r['mon' + k] / n; });
    const i = sm.idle; ['Work', 'Wait'].forEach(k => { i['day' + k] = i['mon' + k]; i['mon' + k] = i['mon' + k] / n; });
    const w = sm.waste; w.day = cp(w.mon); w.dayTot = w.monTot; w.mon = avgMap(w.mon); w.monTot = w.monTot / n;
    sm.mon = avgMap(sm.mon);
    sm.rc.day = cp(sm.rc.mon); sm.rc.mon = avgMap(sm.rc.mon);
    const f = sm.fuel; f.day = cp(f.mon); f.mon = avgMap(f.mon); sm.fuelOf = new Set(sm.dates).size;
    sm.rw.day = cp(sm.rw.mon); sm.rw.gDay = {}; sm.rw.mon = avgMap(sm.rw.mon);
    sm.sc.day = cp(sm.sc.mon); sm.sc.mon = avgMap(sm.sc.mon); sm.sc.truckDay = cp(sm.sc.truckMon); sm.sc.truckMon = avgMap(sm.sc.truckMon);
    return sm;
  }
  function yearGrid(d) {
    const sm = yearSm(d), keep = S.day; let html;
    S.day = '0000-00-00';
    try { html = place({ stock: renderStock(d.st), chart: renderYearChart(d), down: renderDown(sm), waste: renderWaste(sm), receive: renderReceive(sm), fuel: renderFuel(sm), conv: renderConv(sm), rewind: renderRewind(sm), scrap: renderScrap(sm), weigh: renderWeigh(sm) }); }
    finally { S.day = keep; S.yrFlag = false; }
    const R = [
      ['เบิกกรอ แยกเกรด · รวมทั้งเดือน (ม้วน)', 'เบิกกรอ แยกกลุ่มเกรด · รวมทั้งปี (ม้วน)'],
      [/\/วัน = ทั้งปี \d+ · \/เดือน = ทั้งเดือน/, '/ปี = รวมทั้งปี · /เดือน = เฉลี่ยต่อเดือน'],
      [/ณ วันที่ ทั้งปี/g, 'ทั้งปี'], [/วันที่ ทั้งปี/g, 'ทั้งปี'], [/ลิตร\/วัน/g, 'ลิตร/ปี'], [/ถัง\/วัน/g, 'ถัง/ปี'],
      [/รวมทั้งเดือน/g, 'เฉลี่ยต่อเดือน'], [/รวมเดือน/g, 'เฉลี่ย/เดือน'], [/เที่ยววันนี้/g, 'เที่ยวทั้งปี'], [/เที่ยวเดือนนี้/g, 'เที่ยวเฉลี่ย/เดือน'],
      [/<span>วันนี้<\/span>/g, '<span>ทั้งปี</span>'], [/<span>เดือน<\/span>/g, '<span>เฉลี่ย/เดือน</span>'], [/วันนี้ (\d)/g, 'ทั้งปี $1'],
      [/<em>เดือน /g, '<em>เฉลี่ย/เดือน '], [/วันนี้ไม่มีรายการสุ่มชั่ง/g, 'ปีนี้ไม่มีรายการสุ่มชั่ง']
    ];
    R.forEach(([a, b]) => { html = html.replace(a, b); });
    return html;
  }

  async function loadYear() {
    const tk = ++S.token, body = $('wdBody');
    body.innerHTML = '<div class="wd-loading">⏳ กำลังโหลดข้อมูลทั้งปี…</div>';
    try {
      const d = await fetchYear(S.year); if (tk !== S.token) return;
      S.y = d;
      body.innerHTML = renderYearKpi(d) + yearGrid(d); updDayBar();
      $('wdUpdated').textContent = 'ข้อมูลล่าสุด · ' + nowTxt(); $('wdUpdated').title = 'วันที่มีข้อมูลเบิกใช้ล่าสุด ' + (d.last ? dayTxt(d.last) : '-');
    } catch (e) { console.error('[wdash] year', e); body.innerHTML = `<div class="wd-loading">โหลดข้อมูลไม่สำเร็จ: ${esc(e.message || e)}</div>`; }
  }
  function setMode(m) {
    S.mode = m; $('tab-wdash').classList.toggle('wd-ymode', m === 'y'); toggleCal(false); updDayBar();
    $('wdModeM').classList.toggle('on', m === 'm'); $('wdModeY').classList.toggle('on', m === 'y');
    if (m === 'y') loadYear(); else load(false);
  }
  const LIB = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
  function loadLib() {
    return new Promise((res, rej) => {
      if (window.htmlToImage) return res();
      const sc = document.createElement('script'); sc.src = LIB;
      sc.onload = () => window.htmlToImage ? res() : rej(new Error('โหลดตัวสร้างรูปไม่สำเร็จ'));
      sc.onerror = () => rej(new Error('โหลดตัวสร้างรูปไม่สำเร็จ (ตรวจอินเทอร์เน็ต)'));
      document.head.appendChild(sc);
    });
  }
  // ฝังฟอนต์ (Google Fonts) เป็น data URL ก่อนสร้างรูป · ถ้าฝังไม่ได้ ตัวอักษรจะกลายเป็นฟอนต์สำรองที่กว้างกว่า แล้วขึ้นบรรทัดใหม่ทับกัน
  async function embedFonts() {
    if (S.fontCss != null) return S.fontCss;
    const toData = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = () => r(null); f.readAsDataURL(blob); });
    let out = '';
    try {
      const hrefs = [...document.querySelectorAll('link[rel="stylesheet"]')].map(l => l.href).filter(h => /fonts\.googleapis\.com/.test(h));
      for (const h of hrefs) {
        let css = await (await fetch(h)).text();
        const urls = [...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]))];
        const datas = await Promise.all(urls.map(async u => { try { return await toData(await (await fetch(u)).blob()); } catch (e) { return null; } }));
        urls.forEach((u, i) => { if (datas[i]) css = css.split(u).join(datas[i]); });
        out += css + '\n';
      }
    } catch (e) { console.warn('[wdash] embed fonts', e); out = ''; }
    S.fontCss = out; return out;
  }
  async function exportImage() {
    const btn = $('wdImg'), node = $('tab-wdash'); if (!btn || !node) return;
    const old = btn.textContent; btn.disabled = true; btn.textContent = 'กำลังสร้างรูป…';
    const sy = window.scrollY; node.classList.add('wd-exporting');
    try {
      await loadLib();
      const fontCss = await embedFonts(); if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} }
      const dark = document.documentElement.getAttribute('data-theme') === 'dark', PAD = 24, w = node.offsetWidth, h = node.offsetHeight;
      const url = await window.htmlToImage.toPng(node, Object.assign({ pixelRatio: 2, cacheBust: true, backgroundColor: dark ? '#0e0a24' : '#fbf7ff', width: w + PAD * 2, height: h + PAD * 2,
        style: { boxSizing: 'content-box', width: w + 'px', margin: '0', padding: PAD + 'px', transform: 'none' }, filter: n => !(n.classList && n.classList.contains('wd-btns')) }, fontCss ? { fontEmbedCSS: fontCss } : {}));
      const a = document.createElement('a'), d = new Date();
      a.download = 'Dashboard_Warehouse_' + S.year + (S.mode === 'm' ? pad(S.month) : '') + '_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.png';
      a.href = url; document.body.appendChild(a); a.click(); a.remove();
      if (typeof showToast === 'function') showToast('✅ บันทึกรูป Dashboard แล้ว', 'ok', 2500);
    } catch (e) {
      console.error('[wdash] export', e);
      if (typeof showToast === 'function') showToast('❌ สร้างรูปไม่สำเร็จ: ' + (e.message || e), 'err', 4000); else alert('สร้างรูปไม่สำเร็จ: ' + (e.message || e));
    } finally { node.classList.remove('wd-exporting'); btn.disabled = false; btn.textContent = old; window.scrollTo(0, sy); }
  }

  async function onDayChange() {
    fillDayBtn(); updDayBar(); renderCal();
    const tk = ++S.token;
    const sm = summarize(S.d.cur, S.d.prev);
    let st; try { st = await fetchStock(S.day); } catch (e) { st = { empty: true }; }
    if (tk !== S.token) return;
    S.d.sm = sm; S.d.st = st;
    $('wdBody').innerHTML = renderAll(sm, st);
  }

  window.wdSetLayout = function (l) { S.lay = l; if (S.mode === 'y' && S.y) $('wdBody').innerHTML = renderYearKpi(S.y) + yearGrid(S.y); else if (S.d) $('wdBody').innerHTML = renderAll(S.d.sm, S.d.st); };
  window.initWdashTab = async function () {
    if (!S.inited) {
      S.inited = true;
      const [last, first] = await Promise.all([latestUsageDate(), firstUsageDate()]);
      const now = new Date();
      const ly = last ? Number(last.slice(0, 4)) : now.getFullYear();
      const fy = first ? Number(first.slice(0, 4)) : ly;
      S.years = []; for (let y = ly; y >= Math.min(fy, ly); y--) S.years.push(y);
      S.lastData = last; const df = defDay(), useDf = S.years.includes(Number(df.slice(0, 4)));
      S.year = useDf ? Number(df.slice(0, 4)) : ly; S.month = useDf ? Number(df.slice(5, 7)) : (last ? Number(last.slice(5, 7)) : now.getMonth() + 1); S.day = useDf ? df : last;
      await loadWasteNames();
      fillFilters(); updDayBar();
      const reload = () => { S.mode === 'y' ? loadYear() : load(false); };
      $('wdYear').onchange = () => { S.year = Number($('wdYear').value); fillFilters(); reload(); };
      $('wdMonthSel').onchange = () => { S.month = Number($('wdMonthSel').value); fillFilters(); load(false); };
      $('wdModeM').onclick = () => { if (S.mode !== 'm') setMode('m'); };
      $('wdModeY').onclick = () => { if (S.mode !== 'y') setMode('y'); };
      $('wdImg').onclick = exportImage;
      $('tab-wdash').classList.add('wd-sa');
      $('wdDayBtn').onclick = e => { e.stopPropagation(); toggleCal(); };
      $('wdPrev').onclick = () => stepDay(-1); $('wdNext').onclick = () => stepDay(1);
      $('wdYest').onclick = () => gotoDay(defDay()); $('wdLast').onclick = () => gotoDay(S.lastData);
      $('wdCal').onclick = e => {
        e.stopPropagation(); const n = e.target.closest('[data-nav]'), d = e.target.closest('[data-iso]');
        if (d && !d.disabled) { toggleCal(false); gotoDay(d.dataset.iso); return; }
        if (n) { let y = S.year, m = S.month + Number(n.dataset.nav); if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; } if (!S.years.includes(y)) return; S.year = y; S.month = m; fillFilters(); load(false); renderCal(); }
      };
      document.addEventListener('click', () => { const c = $('wdCal'); if (c) c.classList.add('hidden'); });
      $('wdBody').onclick = e => {
        const t = e.target.closest('.wd-ctab b'); if (t) { S.chartTab = t.dataset.t; if (S.d) $('wdBody').innerHTML = renderAll(S.d.sm, S.d.st); return; }
        const h = e.target.closest('.wd-hit'); if (!h) return;
        if (h.dataset.m) { S.month = Number(h.dataset.m); fillFilters(); setMode('m'); return; }
        gotoDay(`${S.year}-${pad(S.month)}-${pad(Number(h.dataset.d))}`);
      };
      $('wdRefresh').onclick = () => S.mode === 'y' ? loadYear() : load(true);
      await load(true);
    }
  };
})();
