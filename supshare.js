// ════════════════════════════════════════════════════
//  สัดส่วนผู้ขาย — supshare.js
//  แต่ละเกรดแกรม รับจากผู้ขายรายไหนมากกว่ากัน (รายเดือน / รายปี)
//  ข้อมูลจากตาราง receive_rolls (ที่ Import ไว้ในหน้ารับม้วนกระดาษเข้าคลัง) — แสดงทั้งจำนวนม้วนและตัน
// ════════════════════════════════════════════════════
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const f0 = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const tonS = kg => (Number(kg || 0) / 1000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const MN = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const MFULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const COL = { EKP: '#ff9331', MKP: '#1fd18f', SCK: '#34a4ff' };
  const TXT = { EKP: '#c25f00', MKP: '#0b9a6a', SCK: '#1b7bd1' };
  const colOf = s => COL[s] || '#94a3b8';
  const txtOf = s => TXT[s] || '#64748b';
  const supName = s => String(s || '').replace(/^V1/i, '') || '-';

  let S = { mode: 'm', grp: 'ALL' };
  const GROUPS = ['ALL', 'CA', 'KA', 'KI', 'KK', 'KW', 'FSC'];
  const inGroup = g => {      // เหมือนหน้าอื่น: FSC = เกรดที่มี F · กลุ่มอื่น = ขึ้นต้นด้วยรหัสและไม่มี F
    const gn = String(g || '').toUpperCase(); const grp = S.grp;
    if (grp === 'ALL') return true;
    if (grp === 'FSC') return gn.includes('F');
    return gn.startsWith(grp) && !gn.includes('F');
  };
  const chipsHtml = () => `<div class="sub-tabs ss-chips">${GROUPS.map(x => `<button type="button" class="sub-tab${S.grp === x ? ' active' : ''}${x === 'FSC' ? ' ss-fsc' : ''}" onclick="ssGroup('${x}')">${x}</button>`).join('')}</div>`;
  const subRow = inner => `<div class="ss-subrow"><div class="ss-sub">${inner}</div>${chipsHtml()}</div>`;

  const basis = () => (($('ssBasis') || {}).value) || 'kg';
  const val = (o) => (basis() === 'n' ? o.n : o.kg);

  function agg(rows) {            // → {grade: {sup: {n,kg}}}
    const g = {}; const sups = new Set();
    rows.forEach(r => {
      const gr = String(r.grade || '-').trim() || '-'; const sp = supName(r.supplier); sups.add(sp);
      const o = (g[gr] || (g[gr] = {}))[sp] || (g[gr][sp] = { n: 0, kg: 0 }); o.n++; o.kg += Number(r.kgs) || 0;
    });
    return { g, sups };
  }
  const supOrder = sups => { const a = [...sups]; const pre = ['EKP', 'MKP', 'SCK'].filter(x => a.includes(x)); return pre.concat(a.filter(x => !pre.includes(x)).sort()); };
  const tot = (o, sups) => sups.reduce((a, s) => { const x = (o && o[s]) || { n: 0, kg: 0 }; a.n += x.n; a.kg += x.kg; return a; }, { n: 0, kg: 0 });
  const chip = s => `<span class="ss-chip" style="background:${colOf(s)}22;border-color:${colOf(s)};color:${txtOf(s)}">${esc(s)}</span>`;
  const bar = (o, sups, h, lab) => {
    const t = sups.reduce((a, s) => a + val((o && o[s]) || { n: 0, kg: 0 }), 0) || 1;
    return `<div class="ss-bar" style="height:${h || 12}px">${sups.map(s => { const v = val((o && o[s]) || { n: 0, kg: 0 }); return v ? `<i style="width:${v / t * 100}%;background:${colOf(s)}">${lab && v / t >= .07 ? Math.round(v / t * 100) + '%' : ''}</i>` : ''; }).join('')}</div>`;
  };
  const top = (o, sups) => { let b = '', m = 0; sups.forEach(s => { const v = val((o && o[s]) || { n: 0, kg: 0 }); if (v > m) { m = v; b = s; } }); return b; };
  const legend = (sups, cards) => `<div class="ss-leg">${sups.map(s => `<span><i style="background:${colOf(s)}"></i> ${esc(s)}</span>`).join('')}${cards ? `<small>· ความยาวแถบ = ${basis() === 'n' ? 'จำนวนม้วน' : 'น้ำหนัก (ตัน)'}ที่รับจากผู้ขายแต่ละราย (สเกลเดียวกันทุกการ์ด) · % = สัดส่วนในเกรดแกรมนั้น</small>` : `<small>· แถบ = สัดส่วน${basis() === 'n' ? 'จำนวนม้วน' : 'น้ำหนัก (ตัน)'}ที่รับจากผู้ขายแต่ละราย · ตัวเลขแสดงทั้งจำนวนม้วนและตัน</small>`}</div>`;
  const cellTxt = (x, pct) => x && x.n ? `${f0(x.n)} ม้วน<div class="ss-t">${tonS(x.kg)} ตัน</div>${pct != null ? `<div class="ss-p">${pct}%</div>` : ''}` : '<span class="ss-nil">-</span>';
  const pctOf = (o, s, t) => { const tv = val(t); return tv ? Math.round(val(o) / tv * 100) : 0; };

  function renderMonth(rows0, mon) {
    const rows = rows0.filter(r => inGroup(r.grade));
    const { g, sups: ss } = agg(rows); const sups = supOrder(ss); const grades = Object.keys(g).sort();
    const [y, m] = mon.split('-').map(Number);
    if (!grades.length) return subRow(`สัดส่วนการรับเข้า แยกตามผู้ขาย ต่อเกรดแกรม : <b>${MFULL[m - 1]} ${y + 543}</b>`) + emptyMsg(rows0.length ? `ไม่มีข้อมูลของกลุ่ม ${S.grp} ในเดือนนี้` : `ยังไม่มีข้อมูลรับเข้าของเดือน ${MFULL[m - 1]} ${y + 543} (ต้อง Import ไฟล์รับเข้าคลังก่อน)`);
    const all = {}; sups.forEach(s => { all[s] = { n: 0, kg: 0 }; });
    let h = '';
    const info = grades.map(gr => { const o = g[gr]; const t = tot(o, sups); sups.forEach(s => { const x = o[s]; if (x) { all[s].n += x.n; all[s].kg += x.kg; } }); return { gr, o, t, tp: top(o, sups) }; });
    const T = tot(all, sups); const tp = top(all, sups);
    const gmax = Math.max(1, ...info.flatMap(d => sups.map(s => val(d.o[s] || { n: 0, kg: 0 }))));
    const card = (name, o, t, top1, mx, cls) => {
      const tv = val(t) || 1;
      return `<div class="ss-card ${cls || ''}"><div class="ss-ch"><div><b>${esc(name)}</b><small>${f0(t.n)} ม้วน · ${tonS(t.kg)} ตัน</small></div><div class="ss-cl">สั่งซื้อมากที่สุด<br>${top1 ? chip(top1) : '-'}</div></div><div class="ss-cb">${sups.map(s => {
        const x = o[s] || { n: 0, kg: 0 }, v = val(x), w = v / mx * 62;
        return `<div class="ss-ln ${s === top1 ? 'ld' : ''}"><b>${esc(s)}</b><div class="ss-lt"><i style="width:${w}%;background:${colOf(s)}"></i><span style="left:${w}%">${x.n ? `${tonS(x.kg)} ตัน<small> · ${f0(x.n)} ม้วน</small>` : '-'}</span></div><em>${x.n ? Math.round(v / tv * 100) + '%' : ''}</em></div>`;
      }).join('')}</div></div>`;
    };
    h += subRow(`สัดส่วนการรับเข้า แยกตามผู้ขาย ต่อเกรดแกรม : <b>${MFULL[m - 1]} ${y + 543}</b> <small>(รับทั้งเดือน ${f0(T.n)} ม้วน · ${tonS(T.kg)} ตัน)</small>`) + legend(sups, true)
      + `<div class="ss-cards">${card('รวมทั้งหมด', all, T, tp, Math.max(1, ...sups.map(s => val(all[s]))), 'all')}${info.map(d => card(d.gr, d.o, d.t, d.tp, gmax)).join('')}</div>`;
    return h;
  }

  function renderYear(rows0, year) {
    const rows = rows0.filter(r => inGroup(r.grade));
    const sups = supOrder(new Set(rows.map(r => supName(r.supplier)))); const grades = [...new Set(rows.map(r => String(r.grade || '-').trim() || '-'))].sort();
    if (!grades.length) return subRow(`สรุปการรับเข้าแยกตามผู้ขาย ต่อเกรดแกรม : <b>ปี ${year + 543}</b>`) + emptyMsg(rows0.length ? `ไม่มีข้อมูลของกลุ่ม ${S.grp} ในปีนี้` : `ยังไม่มีข้อมูลรับเข้าของปี ${year + 543} (ต้อง Import ไฟล์รับเข้าคลังก่อน)`);
    const gm = {};   // grade -> month -> sup -> {n,kg}
    rows.forEach(r => {
      const gr = String(r.grade || '-').trim() || '-'; const mi = +String(r.rec_date).slice(5, 7) - 1; const sp = supName(r.supplier);
      const o = (((gm[gr] || (gm[gr] = {}))[mi] || (gm[gr][mi] = {}))[sp] || (gm[gr][mi][sp] = { n: 0, kg: 0 })); o.n++; o.kg += Number(r.kgs) || 0;
    });
    const sumM = (mo) => { const o = {}; sups.forEach(s => { o[s] = { n: 0, kg: 0 }; }); Object.values(mo || {}).forEach(mm => sups.forEach(s => { if (mm[s]) { o[s].n += mm[s].n; o[s].kg += mm[s].kg; } })); return o; };
    const colAll = {}; for (let i = 0; i < 12; i++) colAll[i] = {}; const yAll = {}; sups.forEach(s => { yAll[s] = { n: 0, kg: 0 }; });
    const body = grades.map(gr => {
      const mo = gm[gr]; const yr = sumM(mo); const yt = tot(yr, sups); const tp = top(yr, sups);
      sups.forEach(s => { yAll[s].n += yr[s].n; yAll[s].kg += yr[s].kg; });
      const cells = MN.map((_, i) => {
        const c = mo[i]; if (!c) return '<td class="ss-nil">-</td>';
        const t = tot(c, sups); sups.forEach(s => { if (c[s]) { (colAll[i][s] || (colAll[i][s] = { n: 0, kg: 0 })); colAll[i][s].n += c[s].n; colAll[i][s].kg += c[s].kg; } });
        return `<td class="ss-mc"><b>${f0(t.n)}</b><div class="ss-t">${tonS(t.kg)}t</div>${bar(c, sups, 8)}</td>`;
      }).join('');
      return `<tr><td class="grade-col">${esc(gr)}</td>${cells}<td class="ss-tot">${f0(yt.n)} ม้วน<div class="ss-t">${tonS(yt.kg)} ตัน</div></td>${sups.map(s => `<td>${cellTxt(yr[s], pctOf(yr[s], s, yt))}</td>`).join('')}<td>${tp ? chip(tp) : '-'}</td></tr>`;
    }).join('');
    const YT = tot(yAll, sups); const tpa = top(yAll, sups);
    const footCells = MN.map((_, i) => { const c = colAll[i]; const t = tot(c, sups); return t.n ? `<td class="ss-mc"><b>${f0(t.n)}</b><div class="ss-t">${tonS(t.kg)}t</div>${bar(c, sups, 8)}</td>` : '<td class="ss-nil">-</td>'; }).join('');
    return subRow(`สรุปการรับเข้าแยกตามผู้ขาย ต่อเกรดแกรม : <b>ปี ${year + 543}</b> <small>(รับทั้งปี ${f0(YT.n)} ม้วน · ${tonS(YT.kg)} ตัน)</small>`) + legend(sups)
      + `<div class="ss-note">ช่องรายเดือน: เลขบน = ม้วน · ล่าง = ตัน (t) · แถบ = สัดส่วนผู้ขาย</div>`
      + `<div class="report-wrap"><table class="report-table ss-year"><thead><tr><th class="grade-col">Gradegrams</th>${MN.map(x => `<th>${x}</th>`).join('')}<th>รวมปี</th>${sups.map(s => `<th>${esc(s)}</th>`).join('')}<th>รับมากสุด</th></tr></thead><tbody>${body}`
      + `<tr class="total-row"><td class="grade-col">รวมทั้งหมด</td>${footCells}<td class="ss-tot">${f0(YT.n)} ม้วน<div class="ss-t">${tonS(YT.kg)} ตัน</div></td>${sups.map(s => `<td>${cellTxt(yAll[s], pctOf(yAll[s], s, YT))}</td>`).join('')}<td>${tpa ? chip(tpa) : '-'}</td></tr></tbody></table></div>`;
  }

  const emptyMsg = t => `<div class="ss-empty">${esc(t)}</div>`;

  async function load() {
    const box = $('ssBody'); if (!box) return;
    box.innerHTML = '<div class="ss-empty">กำลังโหลด...</div>';
    try {
      if (window.ensureFreshSession) await window.ensureFreshSession();
      let from, to, mon, year;
      if (S.mode === 'm') {
        mon = ($('ssMonth') || {}).value; if (!mon) { box.innerHTML = emptyMsg('เลือกเดือนก่อน'); return; }
        const [y, m] = mon.split('-').map(Number); from = `${y}-${pad(m)}-01`; to = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
      } else {
        year = Number((($('ssYear') || {}).value) || 0); if (!year) { box.innerHTML = emptyMsg('เลือกปีก่อน'); return; } from = `${year}-01-01`; to = `${year}-12-31`;
      }
      S.rows = await fetchAllRows(() => supabase.from('receive_rolls').select('rec_date,supplier,grade,width,kgs').gte('rec_date', from).lte('rec_date', to).order('rec_date'));
      render();
    } catch (e) {
      console.error('supshare load', e);
      const hint = /relation|does not exist|42P01/.test(e.message || '') ? ' (ยังไม่ได้รัน receive_rolls.sql)' : '';
      box.innerHTML = `<div class="msg err">โหลดไม่สำเร็จ: ${esc(e.message || e)}${hint}</div>`;
    }
  }

  function render() {
    const box = $('ssBody'); if (!box || !S.rows) return;
    if (S.mode === 'm') box.innerHTML = renderMonth(S.rows, ($('ssMonth') || {}).value || '');
    else box.innerHTML = renderYear(S.rows, Number(($('ssYear') || {}).value || 0));
    const t = $('ssTitle');
    if (t) t.innerHTML = S.mode === 'm' ? 'สัดส่วนการรับม้วนกระดาษ แยกตามผู้ขาย<br>รายเดือน' : 'สัดส่วนการรับม้วนกระดาษ แยกตามผู้ขาย<br>สรุปรายปี';
  }

  window.ssMode = function (m) {
    S.mode = m; S.rows = null;
    $('ssMonthWrap').classList.toggle('hidden', m !== 'm'); $('ssYearWrap').classList.toggle('hidden', m !== 'y');
    $('ssBtnM').classList.toggle('primary', m === 'm'); $('ssBtnY').classList.toggle('primary', m === 'y');
    load();
  };
  window.ssGroup = function (x) { S.grp = x; if (S.rows) render(); };
  window.loadSupShare = load;
  window.ssRerender = () => { if (S.rows) render(); };

  window.initSupShareTab = async function () {
    const now = new Date();
    const mi = $('ssMonth'); if (mi && !mi.value) mi.value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const ys = $('ssYear'); if (ys && !ys.options.length) { for (let y = now.getFullYear() + 1; y >= now.getFullYear() - 5; y--) ys.add(new Option(String(y + 543), String(y))); ys.value = String(now.getFullYear()); }
    // เดือนล่าสุดที่มีข้อมูล
    try {
      if (window.ensureFreshSession) await window.ensureFreshSession();
      const r = await supabase.from('receive_rolls').select('rec_date').order('rec_date', { ascending: false }).limit(1);
      const d = r && r.data && r.data[0] && r.data[0].rec_date;
      if (d) { if (mi) mi.value = String(d).slice(0, 7); if (ys) ys.value = String(d).slice(0, 4); }
    } catch (e) { /* ใช้เดือนปัจจุบัน */ }
    load();
  };
})();
