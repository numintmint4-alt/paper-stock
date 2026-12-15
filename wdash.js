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

  const S = { year: null, month: null, day: null, years: [], days: [], d: null, loading: false, inited: false, token: 0 };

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
    const [usage, conv] = await Promise.all([
      fetchAllRows(() => supabase.from('usage_records_raw').select('usage_date, corrugator_no, used_kgs').eq('is_valid', true).gte('usage_date', a).lte('usage_date', b)),
      fetchAllRows(() => supabase.from('daily_log').select('log_date, item, value_num').eq('section', 'conveyer').gte('log_date', a).lte('log_date', b))
    ]);
    return { usage, conv };
  }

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
    const roll = { dayFull: 0, dayPart: 0, monFull: 0, monPart: 0 };
    cur.conv.forEach(r => {
      const it = String(r.item || ''), v = num(r.value_num);
      const isF = it.startsWith('full_'), isP = it.startsWith('part_');
      if (!isF && !isP) return;
      if (isF) roll.monFull += v; else roll.monPart += v;
      if (r.log_date === day) { if (isF) roll.dayFull += v; else roll.dayPart += v; }
      dates.add(r.log_date);
    });
    const prevTotal = prevUsage.reduce((s, r) => s + num(r.used_kgs), 0);
    return { mon, dd, roll, prevTotal, dates: [...dates].sort() };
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
    if (st.empty) return `<div class="wd-card"><h3>Stock คงเหลือ</h3><div class="wd-empty">ไม่มีข้อมูล Stock ณ วันที่ ${dayTxt(S.day)}</div></div>`;
    const p = v => st.total > 0 ? v / st.total * 100 : 0;
    const row = (lbl, v, cls) => `<div class="wd-sr"><span>${lbl}</span><b>${fmt(v)} <small>${fmt(p(v), 2)}%</small></b></div><div class="wd-tr"><i class="${cls}" style="width:${p(v)}%"></i></div>`;
    return `<div class="wd-card"><h3>Stock คงเหลือ <small>ณ วันที่ ${dayTxt(st.date)}</small></h3>
      <div class="wd-big">${fmt(st.total)}<small>ม้วน</small></div>
      ${row('ม้วนเต็ม', st.full, 'b1')}${row('ม้วนเศษ', st.scrap, 'b2')}${row('ม้วนรอกรอ', st.wait, 'b3')}
      <div class="wd-chips"><div><span>Non-FSC</span><b>${fmt(st.nf)} ม้วน</b></div><div><span>FSC</span><b>${fmt(st.fsc)} ม้วน</b></div></div></div>`;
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
      const [cur, prev] = await Promise.all([fetchMonth(S.year, S.month), fetchMonth(S.year - 1, S.month)]);
      if (tk !== S.token) return;
      const tmp = summarize({ usage: cur.usage, conv: cur.conv }, prev.usage);
      S.days = tmp.dates;
      if (!keepDay || !S.day || S.day.slice(0, 7) !== `${S.year}-${pad(S.month)}`) {
        S.day = S.days.length ? S.days[S.days.length - 1] : `${S.year}-${pad(S.month)}-01`;
      }
      fillDays();
      const sm = summarize(cur, prev.usage);
      let st; try { st = await fetchStock(S.day); } catch (e) { console.warn('[wdash] stock', e); st = { empty: true }; }
      if (tk !== S.token) return;
      S.d = { sm, st, cur };
      body.innerHTML = renderKpi(sm) + `<div class="wd-grid">${renderStock(st)}</div>`;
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
    const sm = summarize(S.d.cur, []);
    sm.prevTotal = S.d.sm.prevTotal;
    let st; try { st = await fetchStock(S.day); } catch (e) { st = { empty: true }; }
    if (tk !== S.token) return;
    S.d.sm = sm; S.d.st = st;
    $('wdBody').innerHTML = renderKpi(sm) + `<div class="wd-grid">${renderStock(st)}</div>`;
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
      fillFilters();
      $('wdYear').onchange = () => { S.year = Number($('wdYear').value); fillFilters(); load(false); };
      $('wdMonths').onclick = e => { const t = e.target.closest('span[data-m]'); if (!t) return; S.month = Number(t.dataset.m); fillFilters(); load(false); };
      $('wdDay').onchange = onDayChange;
      $('wdRefresh').onclick = () => load(true);
      await load(true);
    }
  };
})();
