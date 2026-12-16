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
  const fmt = (v, d = 0) => num(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isFSC = g => { const m = String(g || '').match(/^([A-Za-z]+)/); return !!(m && m[1].toUpperCase().includes('F')); };
  const machOf = v => { const m = /([123])/.exec(String(v || '')); return m ? 'C' + m[1] : null; };
  const dayTxt = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${TH_M[m - 1]} ${y + 543}`; };
  const lastDay = (y, m) => new Date(y, m, 0).getDate();

  const WASTE_NAMES = { w13: '1-3 ชิ้น', w4: '4 ชิ้นขึ้นไป', cut: 'ขาดกรอ', crack: 'รอยสั้นบูน', core: 'โคนแกน', inb: 'ขาเข้า', corep: 'โคนแกนผลิต' };
  const WASTE_COL = ['#ec4899', '#ff8a1f', '#a855f7', '#22d3ee', '#fde047', '#34d399', '#2563eb', '#f472b6'];
  const S = { wasteNames: null, year: null, month: null, day: null, years: [], days: [], d: null, loading: false, inited: false, token: 0 };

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

  async function fetchMonth(y, m) {
    const a = `${y}-${pad(m)}-01`, b = `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
    const [usage, conv, rcv] = await Promise.all([
      fetchAllRows(() => supabase.from('usage_records_raw').select('usage_date, corrugator_no, used_kgs').eq('is_valid', true).gte('usage_date', a).lte('usage_date', b)),
      fetchAllRows(() => supabase.from('daily_log').select('log_date, section, item, value_num, value_text').in('section', ['conveyer', 'down', 'idle', 'waste', 'fuel']).gte('log_date', a).lte('log_date', b)),
      fetchAllRows(() => supabase.from('receive_rolls').select('rec_date, supplier, kgs').gte('rec_date', a).lte('rec_date', b)).catch(e => { console.warn('[wdash] receive_rolls', e); return []; })
    ]);
    return { usage, conv, rcv };
  }
  async function fetchPrevUsage(y, m) {
    const a = `${y}-${pad(m)}-01`, b = `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
    return fetchAllRows(() => supabase.from('usage_records_raw').select('usage_date, corrugator_no, used_kgs').eq('is_valid', true).gte('usage_date', a).lte('usage_date', b));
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
      const kg = num(r.used_kgs), mc = machOf(r.corrugator_no);
      mon.total += kg; if (mc) mon[mc] += kg;
      if (r.usage_date === day) { dd.total += kg; if (mc) dd[mc] += kg; }
      dates.add(r.usage_date);
    });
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
    const down = { C1: [], C2: [], C3: [] }, downDay = {}, idle = { dayWork: 0, dayWait: 0, monWork: 0, monWait: 0 };
    const waste = { day: {}, mon: {}, dayTot: 0, monTot: 0 };
    cur.conv.forEach(r => {
      if (r.section === 'down' && down[r.item]) {
        if (r.value_num != null && r.value_num !== '') down[r.item].push({ d: r.log_date, m: num(r.value_num) });
        if (r.log_date === day) downDay[r.item] = r.value_num != null && r.value_num !== '' ? { m: num(r.value_num) } : { t: r.value_text || '' };
      } else if (r.section === 'idle' && (r.item === 'work' || r.item === 'wait')) {
        const v = num(r.value_num), k = r.item === 'work' ? 'Work' : 'Wait';
        idle['mon' + k] += v; if (r.log_date === day) idle['day' + k] += v;
      } else if (r.section === 'waste') {
        const v = num(r.value_num); if (!v) return; dates.add(r.log_date);
        waste.mon[r.item] = (waste.mon[r.item] || 0) + v; waste.monTot += v;
        if (r.log_date === day) { waste.day[r.item] = (waste.day[r.item] || 0) + v; waste.dayTot += v; }
      }
    });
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
    const lastD = [...dates].sort().pop();
    return { rc, fuel, fuelOf: lastD ? Number(lastD.slice(8, 10)) : 0, mon, dd, roll, prevTotal, perDay, prevPerDay, down, downDay, idle, waste, dates: [...dates].sort() };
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
      return kpi(cls, 'เครื่องลูกฟูก : ' + c, has ? fmt(dd[c]) : '-', 'กก.',
        has ? `<div class="wd-ks">รวมทั้งเดือน <b>${fmt(mon[c])}</b></div>` : `<div class="wd-ks">ไม่มีการผลิต · รวมทั้งเดือน <b>-</b></div>`,
        shareBar(has ? pct(mon[c]) : 0, has ? `สัดส่วนของยอดเบิกผลิตรวม ${fmt(pct(mon[c]), 0)}%` : 'ไม่มีข้อมูลในเดือนนี้'));
    };
    const tot = roll.dayFull + roll.dayPart, monT = roll.monFull + roll.monPart;
    const fp = monT > 0 ? roll.monFull / monT * 100 : 0;
    return `<div class="wd-kp">
      ${kpi('o', 'ยอดเบิกผลิต', fmt(dd.total), 'กก.', `<div class="wd-ks">รวมทั้งเดือน <b>${fmt(mon.total)}</b> ${yoyTxt}</div>`, shareBar(mon.total > 0 ? 100 : 0, 'ทุกเครื่องรวมกัน'))}
      ${mach('C1', 'p')}${mach('C2', 'c')}${mach('C3', 'g')}
      <div class="wd-k y"><div class="wd-kt">ยอดเบิกกระดาษ (จำนวนม้วน)</div>
        <div class="wd-sb dk"><i style="width:${fp}%"></i></div>
        <div class="wd-3"><div><span>ม้วนเต็ม</span><b>${fmt(roll.dayFull)}</b></div><div><span>ม้วนเศษ</span><b>${fmt(roll.dayPart)}</b></div><div><span>รวมวันนี้</span><b>${fmt(tot)}</b></div></div>
        <div class="wd-ks dk">รวมทั้งเดือน เต็ม <b>${fmt(roll.monFull)}</b> · เศษ <b>${fmt(roll.monPart)}</b></div></div>
    </div>`;
  }
  function renderStock(st) {
    if (st.empty) return `<div class="wd-card wd-s4"><h3>Stock คงเหลือ</h3><div class="wd-empty">ไม่มีข้อมูล Stock ณ วันที่ ${dayTxt(S.day)}</div></div>`;
    const p = v => st.total > 0 ? v / st.total * 100 : 0;
    const row = (lbl, v, cls) => `<div class="wd-sr"><span>${lbl}</span><b>${fmt(v)} <small>${fmt(p(v), 2)}%</small></b></div><div class="wd-tr"><i class="${cls}" style="width:${p(v)}%"></i></div>`;
    return `<div class="wd-card wd-s4"><h3>Stock คงเหลือ <small>ณ วันที่ ${dayTxt(st.date)}</small></h3>
      <div class="wd-big">${fmt(st.total)}<small>ม้วน</small></div>
      ${row('ม้วนเต็ม', st.full, 'b1')}${row('ม้วนเศษ', st.scrap, 'b2')}${row('ม้วนรอกรอ', st.wait, 'b3')}
      <div class="wd-chips"><div><span>Non-FSC</span><b>${fmt(st.nf)} ม้วน</b></div><div><span>FSC</span><b>${fmt(st.fsc)} ม้วน</b></div></div></div>`;
  }


  // ---------- หัวข้อ 3: กราฟเบิกผลิตรายวัน ----------
  function renderDaily(sm) {
    const n = lastDay(S.year, S.month), W = 880, H = 330, L = 44, R = 10, T = 14, B = 28, ph = H - T - B, pw = W - L - R;
    const cur = sm.perDay, prev = sm.prevPerDay;
    let mx = 0; for (let d = 1; d <= n; d++) mx = Math.max(mx, cur[d] || 0, prev[d] || 0);
    const stepT = mx > 0 ? Math.pow(10, Math.floor(Math.log10(mx / 1000))) : 1;   // ตัน
    let top = Math.ceil(mx / 1000 / stepT) * stepT * 1000 || 1000;
    const slot = pw / n, bw = Math.min(14, slot * .36);
    const y = v => T + ph - v / top * ph;
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = top / 4 * i, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" class="wd-gl"/><text x="${L - 6}" y="${yy + 3}" text-anchor="end" class="wd-ax">${fmt(v / 1000, 0)}</text>`; }
    const selD = Number(S.day.slice(8, 10));
    for (let d = 1; d <= n; d++) {
      const cx = L + slot * (d - .5), a = prev[d], c = cur[d];
      if (a) g += `<rect x="${cx - bw - 1}" y="${y(a)}" width="${bw}" height="${T + ph - y(a)}" rx="3" class="wd-bp"/><text transform="translate(${cx - bw / 2 - 1},${y(a) - 4}) rotate(-90)" class="wd-bl p">${fmt(a / 1000, 3)}</text>`;
      if (c) g += `<rect x="${cx + 1}" y="${y(c)}" width="${bw}" height="${T + ph - y(c)}" rx="3" class="wd-bc ${d === selD ? 'sel' : ''}"/><text transform="translate(${cx + bw / 2 + 1},${y(c) - 4}) rotate(-90)" class="wd-bl ${d === selD ? 'sel' : ''}">${fmt(c / 1000, 3)}</text>`;
      g += `<rect x="${cx - slot / 2}" y="${T}" width="${slot}" height="${ph + B}" class="wd-hit" data-d="${d}"/>`;
      if (d % 2 === 1) g += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="wd-ax">${d}</text>`;
    }
    const yy = n => String(n + 543).slice(2);
    return `<div class="wd-card wd-s8"><h3>จำนวนเบิกผลิต (ตัน) <small>${TH_M[S.month - 1]} ${S.year + 543}</small>
      <span class="wd-lg"><i style="background:#b9b3e0;opacity:.5"></i>ปี ${yy(S.year - 1)}<i style="background:linear-gradient(#fde047,#ec4899)"></i>ปี ${yy(S.year)}</span></h3>
      <svg viewBox="0 0 ${W} ${H}" class="wd-svg" id="wdDaily"><defs><linearGradient id="wdG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde047"/><stop offset=".5" stop-color="#ff8a1f"/><stop offset="1" stop-color="#ec4899"/></linearGradient></defs>${g}</svg></div>`;
  }

  // ---------- หัวข้อ 4: เวลาเลิกเครื่อง + จอดรอ ----------
  function clockTxt(m) { m = Math.round(m); return `${pad(Math.floor(m / 60))}.${pad(m % 60)}`; }
  function renderDown(sm) {
    const all = [].concat(sm.down.C1, sm.down.C2, sm.down.C3).map(x => x.m);
    let lo = 720, hi = 1560;
    if (all.length) { lo = Math.min(lo, Math.floor(Math.min(...all) / 60) * 60); hi = Math.max(hi, Math.ceil(Math.max(...all) / 60) * 60); }
    const W = 640, L = 64, R = 24, rowH = 50, H = rowH * 3 + 30, pw = W - L - R;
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
    return `<div class="wd-card wd-s6"><h3>เวลาเลิกเครื่องลูกฟูก · เครื่องจอดรอ <small>จุด = วันที่เลือก · แถบ = ช่วงของเดือน</small></h3>
      <svg viewBox="0 0 ${W} ${H}" class="wd-svg" id="wdDown">${g}</svg>
      <div class="wd-ms">${c3('b', fmt(id.dayWork) + ' นาที', 'เวลาทำงาน', 'รวมเดือน ' + fmt(id.monWork))}${c3('p', fmt(id.dayWait) + ' นาที', 'เครื่องลูกฟูกจอดรอ', 'รวมเดือน ' + fmt(id.monWait))}${c3('y', dp == null ? '-' : fmt(dp, 2) + '%', 'จอดรอ', 'รวมเดือน ' + (mp == null ? '-' : fmt(mp, 2) + '%'))}</div></div>`;
  }

  // ---------- หัวข้อ 5: น้ำหนักกระดาษสูญเสีย ----------
  function renderWaste(sm) {
    const w = sm.waste, keys = [...new Set([...Object.keys(w.mon), ...Object.keys(w.day)])].sort((a, b) => (w.mon[b] || 0) - (w.mon[a] || 0));
    const nm = k => (S.wasteNames && S.wasteNames[k]) || WASTE_NAMES[k] || k;
    const col = k => WASTE_COL[keys.indexOf(k) % WASTE_COL.length];
    const bar = (map, tot, thin) => tot > 0 ? `<div class="wd-stk ${thin ? 'thin' : ''}">${keys.filter(k => map[k]).map(k => `<i style="width:${map[k] / tot * 100}%;background:${col(k)}"></i>`).join('')}</div>` : `<div class="wd-stk ${thin ? 'thin' : ''}"><i style="width:100%;background:var(--wd-track)"></i></div>`;
    const pm = sm.mon.total > 0 ? w.monTot / sm.mon.total * 100 : null;
    const legend = keys.map(k => `<span><i style="background:${col(k)}"></i>${esc(nm(k))} <b>${fmt(w.day[k] || 0)}</b>${w.dayTot ? ` (${fmt((w.day[k] || 0) / w.dayTot * 100, 0)}%)` : ''} <em>เดือน ${fmt(w.mon[k] || 0)}</em></span>`).join('');
    return `<div class="wd-card wd-s6"><h3>น้ำหนักกระดาษสูญเสีย <small>วันที่ ${dayTxt(S.day)}</small></h3>
      <div class="wd-big o">${fmt(w.dayTot)}<small>กก.</small></div>
      ${bar(w.day, w.dayTot, false)}
      <div class="wd-cap">รวมทั้งเดือน</div>${bar(w.mon, w.monTot, true)}
      <div class="wd-lgd">${legend || '<span>ยังไม่มีข้อมูลกระดาษเสียในเดือนนี้</span>'}</div>
      <div class="wd-tot"><span>รวมทั้งเดือน</span><b>${fmt(w.monTot)} กก.${pm == null ? '' : ' · ' + fmt(pm, 2) + '% ของยอดผลิต'}</b></div></div>`;
  }


  // ---------- หัวข้อ 6: ยอดรับกระดาษเข้าคลัง ----------
  const tonS = kg => fmt(kg / 1000, 3);
  function renderReceive(sm) {
    const rc = sm.rc, sum = o => Object.values(o).reduce((a, x) => ({ n: a.n + x.n, kg: a.kg + x.kg }), { n: 0, kg: 0 });
    const dt = sum(rc.day), mt = sum(rc.mon);
    const COL = { MKP: '#34d399', EKP: '#ff8a1f', 'อื่น ๆ': '#22d3ee' };
    const bars = ['MKP', 'EKP'].map(k => { const d = rc.day[k] || { n: 0, kg: 0 }, p = dt.kg > 0 ? d.kg / dt.kg * 100 : 0;
      return `<div class="wd-hb"><span>${k}</span><div class="wd-tr"><i style="width:${p}%;background:${COL[k]}"></i></div><b>${fmt(d.n)} ม้วน · ${tonS(d.kg)} ตัน</b></div>`; }).join('');
    const mrows = ['MKP', 'EKP', 'อื่น ๆ'].map(k => { const m = rc.mon[k] || { n: 0, kg: 0 };
      return `<div class="wd-mr"><span><i style="background:${COL[k]}"></i>${k}</span><b>${fmt(m.n)} · ${tonS(m.kg)}</b></div>`; }).join('');
    return `<div class="wd-card wd-s7"><h3>ยอดรับกระดาษเข้าคลัง <small>ม้วน + ตัน</small></h3>
      <div class="wd-cap">ณ วันที่ ${dayTxt(S.day)}</div>
      <div class="wd-big2"><span class="o">${fmt(dt.n)}<small>ม้วน</small></span><span class="o">${tonS(dt.kg)}<small>ตัน</small></span></div>
      ${bars}<div class="wd-cap">รวมทั้งเดือน</div>
      <div class="wd-tot"><span>${fmt(mt.n)} ม้วน</span><b>${tonS(mt.kg)} ตัน</b></div>${mrows}</div>`;
  }

  // ---------- หัวข้อ 7: เชื้อเพลิง ----------
  function renderFuel(sm) {
    const forks = S.forks || [], f = sm.fuel;
    const G = [['D', 'ดีเซล', 'ลิตร', 'wd-fd'], ['B', 'เบนซิน', 'ลิตร', 'wd-fb'], ['G', 'แก๊ส', 'ถัง', 'wd-fg']];
    if (!forks.length) return `<div class="wd-card wd-s5"><h3>เชื้อเพลิง</h3><div class="wd-empty">ยังไม่มีรายชื่อรถโฟล์คลิฟท์ (ตั้งที่ บริหารจัดการคลัง)</div></div>`;
    const colMax = {}; G.forEach(([g]) => { colMax[g] = Math.max(0, ...forks.filter(x => fuelGroup(x.fuel) === g).map(x => f.mon['f' + x.id] || 0)); });
    const tot = {}; G.forEach(([g]) => { tot[g] = { d: 0, m: 0 }; });
    let rows = '';
    forks.forEach(x => {
      const g = fuelGroup(x.fuel), k = 'f' + x.id, d = f.day[k] || 0, m = f.mon[k] || 0;
      tot[g].d += d; tot[g].m += m; rows += `<div class="wd-fr"><span class="wd-fn">#${esc(x.name)}</span>`;
      G.forEach(([gg]) => {
        if (gg !== g) { rows += '<span class="wd-fc z">-</span><span class="wd-fc z">-</span>'; return; }
        rows += `<span class="wd-fc ${d ? 'dy' : 'z'}">${d ? fmt(d) : '-'}</span><span class="wd-fc ${m ? '' : 'z'}">${m ? `<i style="width:${colMax[g] ? m / colMax[g] * 100 : 0}%"></i><u>${fmt(m)}</u>` : '-'}</span>`;
      });
      rows += '</div>';
    });
    const head = G.map(([g, n, u, c]) => `<div class="wd-fh ${c}">${n}</div>`).join('');
    const sub = G.map(([g, n, u]) => `<span>${u}/วัน</span><span>${u}/เดือน</span>`).join('');
    const totRow = G.map(([g]) => `<span class="wd-fc t">${tot[g].d ? fmt(tot[g].d) : '-'}</span><span class="wd-fc t">${tot[g].m ? fmt(tot[g].m) : '-'}</span>`).join('');
    return `<div class="wd-card wd-s5"><h3>เชื้อเพลิง <small>/วัน = ${dayTxt(S.day)} · /เดือน = ทั้งเดือน</small></h3>
      <div class="wd-badge">● บันทึกแล้ว ${f.days.size} / ${sm.fuelOf} วัน</div>
      <div class="wd-ft"><div class="wd-fhr"><span></span>${head}</div><div class="wd-fsub"><span>รถ</span>${sub}</div>${rows}
      <div class="wd-fr tot"><span class="wd-fn">TOTAL</span>${totRow}</div></div></div>`;
  }

  // ---------- หัวข้อ 8: ลำเลียงราง ----------
  function renderConv(sm) {
    const r = sm.roll;
    const blk = (cls, ttl, full, feed) => {
      const non = Math.max(0, full - feed), pp = full > 0 ? feed / full * 100 : null, np = full > 0 ? non / full * 100 : null;
      return `<div class="wd-cv ${cls}"><div class="wd-kt">${ttl}</div><div class="wd-kv">${fmt(full)}<small>ม้วน</small></div>
        <div class="wd-sb"><i style="width:${pp == null ? 0 : Math.min(100, pp)}%"></i></div>
        <div class="wd-cvl"><span>ผ่านราง ${fmt(feed)}${pp == null ? '' : ' (' + fmt(pp, 2) + '%)'}</span><span>ไม่ผ่าน ${fmt(non)}${np == null ? '' : ' (' + fmt(np, 2) + '%)'}</span></div></div>`;
    };
    return `<div class="wd-card wd-s7"><h3>ลำเลียงราง <small>ยอดเบิกม้วนเต็ม</small></h3>
      <div class="wd-cvs">${blk('d', 'ณ วันที่ ' + dayTxt(S.day), r.dayFull, r.dayFeed)}${blk('m', 'รวมทั้งเดือน', r.monFull, r.monFeed)}</div></div>`;
  }

  function renderAll(sm, st) {
    return renderKpi(sm) + `<div class="wd-grid">${renderStock(st)}${renderDaily(sm)}${renderDown(sm)}${renderWaste(sm)}${renderReceive(sm)}${renderFuel(sm)}${renderConv(sm)}</div>`;
  }

  function fillFilters() {
    $('wdYear').innerHTML = S.years.map(y => `<option value="${y}" ${y === S.year ? 'selected' : ''}>${y + 543}</option>`).join('');
    $('wdMonths').innerHTML = TH_M.map((t, i) => `<span data-m="${i + 1}" class="${i + 1 === S.month ? 'on' : ''}">${t}</span>`).join('');
    fillDays();
  }
  function fillDays() {
    const n = lastDay(S.year, S.month);
    const opts = [];
    for (let d = n; d >= 1; d--) {
      const iso = `${S.year}-${pad(S.month)}-${pad(d)}`;
      opts.push(`<option value="${iso}" ${iso === S.day ? 'selected' : ''}>${d} ${TH_M[S.month - 1]}${S.days.includes(iso) ? '' : ' (ไม่มีข้อมูล)'}</option>`);
    }
    $('wdDay').innerHTML = opts.join('');
  }

  async function load(keepDay) {
    const tk = ++S.token, body = $('wdBody');
    body.innerHTML = '<div class="wd-loading">⏳ กำลังโหลดข้อมูล…</div>';
    try {
      const [cur, prevU] = await Promise.all([fetchMonth(S.year, S.month), fetchPrevUsage(S.year - 1, S.month), loadForks()]);
      if (tk !== S.token) return;
      const prev = { usage: prevU }, tmp = summarize(cur, prev.usage);
      S.days = tmp.dates;
      if (!keepDay || !S.day || S.day.slice(0, 7) !== `${S.year}-${pad(S.month)}`) {
        S.day = S.days.length ? S.days[S.days.length - 1] : `${S.year}-${pad(S.month)}-01`;
      }
      fillDays();
      const sm = summarize(cur, prev.usage);
      let st; try { st = await fetchStock(S.day); } catch (e) { console.warn('[wdash] stock', e); st = { empty: true }; }
      if (tk !== S.token) return;
      S.d = { sm, st, cur, prev: prev.usage };
      body.innerHTML = renderAll(sm, st);
      const latest = S.days.length ? dayTxt(S.days[S.days.length - 1]) : '-';
      $('wdUpdated').textContent = 'ข้อมูลล่าสุด · ' + latest;
    } catch (e) {
      console.error('[wdash]', e);
      body.innerHTML = `<div class="wd-loading">โหลดข้อมูลไม่สำเร็จ: ${esc(e.message || e)}</div>`;
    }
  }

  async function onDayChange() {
    S.day = $('wdDay').value;
    const tk = ++S.token;
    const sm = summarize(S.d.cur, S.d.prev);
    let st; try { st = await fetchStock(S.day); } catch (e) { st = { empty: true }; }
    if (tk !== S.token) return;
    S.d.sm = sm; S.d.st = st;
    $('wdBody').innerHTML = renderAll(sm, st);
  }

  window.initWdashTab = async function () {
    if (!S.inited) {
      S.inited = true;
      const [last, first] = await Promise.all([latestUsageDate(), firstUsageDate()]);
      const now = new Date();
      const ly = last ? Number(last.slice(0, 4)) : now.getFullYear();
      const fy = first ? Number(first.slice(0, 4)) : ly;
      S.years = []; for (let y = ly; y >= Math.min(fy, ly); y--) S.years.push(y);
      S.year = ly; S.month = last ? Number(last.slice(5, 7)) : now.getMonth() + 1; S.day = last;
      await loadWasteNames();
      fillFilters();
      $('wdYear').onchange = () => { S.year = Number($('wdYear').value); fillFilters(); load(false); };
      $('wdMonths').onclick = e => { const t = e.target.closest('span[data-m]'); if (!t) return; S.month = Number(t.dataset.m); fillFilters(); load(false); };
      $('wdDay').onchange = onDayChange;
      $('wdBody').onclick = e => { const h = e.target.closest('.wd-hit'); if (!h) return; const iso = `${S.year}-${pad(S.month)}-${pad(Number(h.dataset.d))}`; $('wdDay').value = iso; onDayChange(); };
      $('wdRefresh').onclick = () => load(true);
      await load(true);
    }
  };
})();
