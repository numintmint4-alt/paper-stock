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
  const tonS = kg => (Number(kg || 0) / 1000).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const MN = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const MFULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const COL = { EKP: '#ff9331', MKP: '#1fd18f', SCK: '#34a4ff' };
  const TXT = { EKP: '#c25f00', MKP: '#0b9a6a', SCK: '#1b7bd1' };
  const colOf = s => COL[s] || '#94a3b8';
  const txtOf = s => TXT[s] || '#64748b';
  const supName = s => String(s || '').replace(/^V1/i, '') || '-';

  let S = { mode: 'y', grp: 'ALL' };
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
  const totLabel = () => S.grp === 'ALL' ? 'รวมทุกเกรด' : S.grp === 'FSC' ? 'รวมกลุ่ม FSC' : 'รวมเกรด ' + S.grp;
  const chip = s => `<span class="ss-chip" style="background:${colOf(s)}22;border-color:${colOf(s)};color:${txtOf(s)}">${esc(s)}</span>`;
  const bar = (o, sups, h, lab) => {
    const t = sups.reduce((a, s) => a + val((o && o[s]) || { n: 0, kg: 0 }), 0) || 1;
    return `<div class="ss-bar" style="height:${h || 12}px">${sups.map(s => { const v = val((o && o[s]) || { n: 0, kg: 0 }); return v ? `<i style="width:${v / t * 100}%;background:${colOf(s)}">${lab && v / t >= .07 ? Math.round(v / t * 100) + '%' : ''}</i>` : ''; }).join('')}</div>`;
  };
  const top = (o, sups) => { let b = '', m = 0; sups.forEach(s => { const v = val((o && o[s]) || { n: 0, kg: 0 }); if (v > m) { m = v; b = s; } }); return b; };
  const legend = (sups, cards, yr) => `<div class="ss-leg">${sups.map(s => `<span><i style="background:${colOf(s)}"></i> ${esc(s)}</span>`).join('')}${cards ? `<small>· ความยาวแถบ = ${basis() === 'n' ? 'จำนวนม้วน' : 'น้ำหนัก (ตัน)'}ที่รับจากผู้ขายแต่ละราย (สเกลเดียวกันทุกการ์ด) · % = สัดส่วนในเกรดแกรมนั้น${yr ? ' · กราฟเส้นขวา = รับเข้ารายเดือนของผู้ขายแต่ละราย (มีตัวเลขตันทุกเดือน)' : ''}</small>` : `<small>· แถบ = สัดส่วน${basis() === 'n' ? 'จำนวนม้วน' : 'น้ำหนัก (ตัน)'}ที่รับจากผู้ขายแต่ละราย · ตัวเลขแสดงทั้งจำนวนม้วนและตัน</small>`}</div>`;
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
      + `<div class="ss-cards">${card(totLabel(), all, T, tp, Math.max(1, ...sups.map(s => val(all[s]))), 'all')}${info.map(d => card(d.gr, d.o, d.t, d.tp, gmax)).join('')}</div>`;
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
    const yAll = {}; sups.forEach(s => { yAll[s] = { n: 0, kg: 0 }; }); const mAll = {};   // รวมทุกเกรด รายเดือน
    const info = grades.map(gr => {
      const mo = gm[gr]; const yr = sumM(mo); const yt = tot(yr, sups);
      sups.forEach(s => { yAll[s].n += yr[s].n; yAll[s].kg += yr[s].kg; });
      MN.forEach((_, i) => { const c = mo[i]; if (!c) return; sups.forEach(s => { if (c[s]) { const a = ((mAll[i] = mAll[i] || {})[s] = mAll[i][s] || { n: 0, kg: 0 }); a.n += c[s].n; a.kg += c[s].kg; } }); });
      return { gr, mo, yr, yt, tp: top(yr, sups) };
    });
    const YT = tot(yAll, sups); const tpa = top(yAll, sups);
    const gmax = Math.max(1, ...info.flatMap(d => sups.map(s => val(d.yr[s]))));
    const chart = (mo) => {
      const unit = basis() === 'n' ? 'ม้วน' : 'ตัน';
      const W = 1040, H = 300, L = 46, R = 30, T = 34, B = 28;
      const vals = sups.map(s => MN.map((_, i) => { const c = mo[i]; return c ? (basis() === 'n' ? (c[s] || { n: 0 }).n : ((c[s] || { kg: 0 }).kg) / 1000) : null; }));
      const rawMax = Math.max(1, ...vals.flat().filter(v => v != null));
      const step = (() => { const p = Math.pow(10, Math.floor(Math.log10(rawMax / 3))); const r = rawMax / 3 / p; return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 5 ? 5 : 10) * p; })();
      const top = Math.ceil(rawMax / step) * step || step;
      const x = i => L + (W - L - R) * i / 11, y = v => T + (H - T - B) * (1 - v / top);
      const peaks = {};
      const smooth = (sg) => {   // เส้นโค้งสมูท (monotone cubic ไม่พุ่งเกินจุดข้อมูล)
        const n = sg.length, dx = [], m = [], t = []; for (let i = 0; i < n - 1; i++) { dx[i] = sg[i + 1][0] - sg[i][0]; m[i] = (sg[i + 1][1] - sg[i][1]) / dx[i]; }
        t[0] = m[0]; t[n - 1] = m[n - 2]; for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
        for (let i = 0; i < n - 1; i++) { if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; } else { const a = t[i] / m[i], b = t[i + 1] / m[i], h = Math.hypot(a, b); if (h > 3) { t[i] = 3 * a / h * m[i]; t[i + 1] = 3 * b / h * m[i]; } } }
        let d = 'M' + sg[0][0].toFixed(1) + ' ' + sg[0][1].toFixed(1); for (let i = 0; i < n - 1; i++) { const x1 = sg[i][0] + dx[i] / 3, y1 = sg[i][1] + t[i] * dx[i] / 3, x2 = sg[i + 1][0] - dx[i] / 3, y2 = sg[i + 1][1] - t[i + 1] * dx[i] / 3; d += ' C' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1) + ' ' + sg[i + 1][0].toFixed(1) + ' ' + sg[i + 1][1].toFixed(1); }
        return d;
      };
      let svg = `<svg class="ss-lsvg" viewBox="0 0 ${W} ${H}" role="img">`;
      for (let v = 0; v <= top + 1e-9; v += step) svg += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="ss-gl"/><text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" class="ss-ax" text-anchor="end">${f0(v)}</text>`;
      MN.forEach((m, i) => { svg += `<text x="${x(i).toFixed(1)}" y="${H - 8}" class="ss-ax" text-anchor="middle">${m}</text>`; });
      sups.forEach((sp, k) => {
        const pts = vals[k].map((v, i) => v == null ? null : [x(i), y(v), i]); const col = colOf(sp);
        let seg = [], segs = []; pts.forEach(p => { if (p) seg.push(p); else { if (seg.length) segs.push(seg); seg = []; } }); if (seg.length) segs.push(seg);
        segs.forEach(sg => { if (sg.length > 1) { const d = smooth(sg); svg += `<path d="${d} L${sg[sg.length - 1][0].toFixed(1)} ${y(0).toFixed(1)} L${sg[0][0].toFixed(1)} ${y(0).toFixed(1)}Z" fill="${col}" opacity=".10"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2.8" stroke-linecap="round"/>`; } });
        pts.forEach(p => { if (!p) return; const c = mo[p[2]][sp] || { n: 0, kg: 0 }; svg += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.8" fill="#fff" stroke="${col}" stroke-width="2.2"><title>${esc(sp)} · ${MN[p[2]]}: ${tonS(c.kg)} ตัน · ${f0(c.n)} ม้วน</title></circle>`; if (c.n || vals[k][p[2]] != null) (peaks[p[2]] = peaks[p[2]] || []).push({ x: p[0], y: p[1], t: basis() === 'n' ? f0(c.n) : tonS(c.kg), col }); });
      });
      const LH = 20, labs = [];   // ป้ายตัวเลขทุกเดือนทุกผู้ขาย: เรียงตามความสูง แล้วกันไม่ให้ซ้อนกันในแต่ละเดือน
      Object.values(peaks).forEach(col => {
        col.sort((a, b) => a.y - b.y); const n = col.length;
        col.forEach((o, i) => { o.ly = i === n - 1 && n > 1 ? o.y + 9 : o.y - LH - 8; });
        for (let it = 0; it < 6; it++) {
          const srt = col.slice().sort((a, b) => a.ly - b.ly);
          for (let i = 1; i < srt.length; i++) if (srt[i].ly < srt[i - 1].ly + LH + 2) srt[i].ly = srt[i - 1].ly + LH + 2;
        }
        col.forEach(o => { o.w = o.t.length * 7.4 + 14; labs.push(o); });
      });
      const LABMODE = 'soft';
      labs.forEach(o => { const lx = Math.min(Math.max(o.x - o.w / 2, 1), W - o.w - 1), ly = Math.min(Math.max(o.ly, 1), H - B - LH), solid = LABMODE === 'solid';
        svg += `<g><rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${o.w.toFixed(1)}" height="${LH}" rx="10" class="${solid ? 'ss-pks' : 'ss-pkf'}" style="--pc:${o.col}"/><text x="${(lx + o.w / 2).toFixed(1)}" y="${(ly + 14).toFixed(1)}" text-anchor="middle" class="ss-pk ${solid ? 'ss-pkw' : ''}" style="--pc:${o.col}">${o.t}</text></g>`; });
      svg += '</svg>';
      return `<div class="ss-lbox"><div class="ss-lh"><b>รับเข้ารายเดือน แยกผู้ขาย (${unit})</b><span>${sups.map(sp => `<i style="background:${colOf(sp)}"></i>${esc(sp)}`).join(' ')}</span></div>${svg}<div class="ss-lnote">แกนตั้ง = ${basis() === 'n' ? 'จำนวนม้วน' : 'น้ำหนักที่รับเข้า (ตัน)'} · 1 เส้น = ผู้ขาย 1 ราย · ชี้เมาส์ที่จุดเพื่อดูม้วน · ป้ายบนกราฟ = ตันที่รับเข้าของผู้ขายแต่ละรายในแต่ละเดือน · เดือนที่ไม่มีการรับเข้าจะไม่มีจุด · สเกลแกนตั้งปรับตามแต่ละเกรดแกรม</div></div>`;
    };
    const ycard = (name, yr, yt, top1, mo, mx, cls) => {
      const tv = val(yt) || 1;
      return `<div class="ss-card ss-yc ${cls || ''}"><div class="ss-ch"><div><b>${esc(name)}</b><small>รับทั้งปี ${f0(yt.n)} ม้วน · ${tonS(yt.kg)} ตัน</small></div><div class="ss-cl">สั่งซื้อมากที่สุด<br>${top1 ? chip(top1) : '-'}</div></div><div class="ss-yb"><div class="ss-cb">${sups.map(s => {
        const x = yr[s], v = val(x), w = v / mx * 44;
        return `<div class="ss-ln ${s === top1 ? 'ld' : ''}"><b>${esc(s)}</b><div class="ss-lt"><i style="width:${w}%;background:${colOf(s)}"></i><span style="left:${w}%">${x.n ? `${tonS(x.kg)} ตัน<small> · ${f0(x.n)} ม้วน</small>` : '-'}</span></div><em>${x.n ? Math.round(v / tv * 100) + '%' : ''}</em></div>`;
      }).join('')}</div>${chart(mo)}</div></div>`;
    };
    return subRow(`สรุปการรับเข้าแยกตามผู้ขาย ต่อเกรดแกรม : <b>ปี ${year + 543}</b> <small>(รับทั้งปี ${f0(YT.n)} ม้วน · ${tonS(YT.kg)} ตัน)</small>`) + legend(sups, true, true)
      + `<div class="ss-cards ss-ycards">${ycard(totLabel(), yAll, YT, tpa, mAll, Math.max(1, ...sups.map(s => val(yAll[s]))), 'all')}${info.map(d => ycard(d.gr, d.yr, d.yt, d.tp, d.mo, gmax)).join('')}</div>`;
  }


  // ---------- อันดับเกรดแกรมที่รับเข้า (รายปี + หน้าต่างเด้งรายเดือน) ----------
  const rankAgg = rows => { const { g, sups: ss } = agg(rows); const sups = supOrder(ss); const arr = Object.keys(g).map(k => { const o = { k, n: 0, kg: 0, s: {} }; sups.forEach(s => { const x = g[k][s] || { n: 0, kg: 0 }; o.n += x.n; o.kg += x.kg; o.s[s] = x.kg; }); return o; }).sort((a, b) => b.kg - a.kg); return { arr, sups }; };
  const rankHead = (arr, lab) => {
    const T = arr.reduce((a, b) => a + b.kg, 0), N = arr.reduce((a, b) => a + b.n, 0), t3 = arr.slice(0, 3).reduce((a, b) => a + b.kg, 0);
    return `<div class="ss-rk-k"><div class="top"><small>เกรดแกรมที่รับเข้ามากที่สุด${lab}</small><b>${esc(arr[0].k)}</b><small>${tonS(arr[0].kg)} ตัน · ${f0(arr[0].n)} ม้วน · ${(arr[0].kg / (T || 1) * 100).toFixed(1)}%</small></div><div><small>รับเข้ารวม</small><b>${tonS(T)} <em>ตัน</em></b><small>${f0(N)} ม้วน</small></div><div><small>จำนวนเกรดแกรมที่รับเข้า</small><b>${arr.length} <em>เกรด</em></b><small>อันดับ 1–3 รวม ${Math.round(t3 / (T || 1) * 100)}% ของทั้งหมด</small></div></div>`;
  };
  const rankList = (arr, sups) => {
    const T = arr.reduce((a, b) => a + b.kg, 0) || 1, mx = arr[0].kg || 1; let cum = 0;
    return `<div class="ss-rk-list"><div class="ss-rk-h"><div>อันดับ</div><div>เกรดแกรม</div><div>รับเข้า (แถบสี = สัดส่วนผู้ขาย · ความยาว = เทียบอันดับ 1)</div><div class="r">ตัน · ม้วน</div><div class="r">% ของทั้งหมด</div><div>สะสม</div></div>`
      + arr.map((o, i) => { cum += o.kg; return `<div class="ss-rk-r${i === 0 ? ' first' : ''}"><div><span class="ss-rk-n${i < 3 ? ' g' + (i + 1) : ''}">${i + 1}</span></div><div class="g">${esc(o.k)}</div><div><div class="ss-rk-b" style="width:${o.kg / mx * 100}%">${sups.map(s => o.s[s] ? `<i style="width:${o.s[s] / o.kg * 100}%;--c:${colOf(s)}" title="${esc(s)}: ${tonS(o.s[s])} ตัน">${o.s[s] / mx >= .06 ? Math.round(o.s[s] / o.kg * 100) + '%' : ''}</i>` : '').join('')}</div></div><div class="t"><b>${tonS(o.kg)}</b> <small>ตัน · ${f0(o.n)} ม้วน</small></div><div class="p">${(o.kg / T * 100).toFixed(1)}%</div><div class="c">${Math.round(cum / T * 100)}%</div></div>`; }).join('') + '</div>';
  };
  const rankLegend = sups => `<div class="ss-leg">${sups.map(s => `<span><i style="background:${colOf(s)}"></i> ${esc(s)}</span>`).join('')}</div>`;
  function renderRank(rows0, year) {
    const rows = rows0.filter(r => inGroup(r.grade));
    if (!rows.length) return subRow(`อันดับเกรดแกรมที่รับเข้า : <b>ปี ${year + 543}</b>`) + emptyMsg(rows0.length ? `ไม่มีข้อมูลของกลุ่ม ${S.grp} ในปีนี้` : `ยังไม่มีข้อมูลรับเข้าของปี ${year + 543} (ต้อง Import ที่หน้า รับม้วนกระดาษเข้าคลัง)`);
    const { arr, sups } = rankAgg(rows);
    const lab = S.grp === 'ALL' ? ' ทั้งปี' : ` กลุ่ม ${S.grp} ทั้งปี`;
    const mt = MN.map((nm, i) => { const mr = rows.filter(r => +String(r.rec_date).slice(5, 7) === i + 1); if (!mr.length) return `<div class="nil"><span class="mm">${nm}</span><b>-</b><small>ไม่มีข้อมูล</small></div>`; const a = rankAgg(mr).arr[0]; return `<div class="go" onclick="ssOpenMonth(${i})" title="คลิกเพื่อดูอันดับเกรดแกรมของเดือนนี้"><span class="mm">${nm}</span><b>${esc(a.k)}</b><small>${tonS(a.kg)} ตัน</small></div>`; }).join('');
    return subRow(`อันดับเกรดแกรมที่รับเข้า : <b>ปี ${year + 543}</b>`) + rankLegend(sups) + rankHead(arr, lab)
      + `<div class="ss-rk-sh">เกรดแกรมที่รับเข้ามากที่สุดของแต่ละเดือน <small>(คลิกที่เดือนเพื่อดูอันดับของเดือนนั้น)</small></div><div class="ss-rk-m">${mt}</div>`
      + `<div class="ss-rk-sh">อันดับเกรดแกรมทั้งปี</div>` + rankList(arr, sups);
  }
  let MD = { i: 0 };
  function mdClose() { const e = $('ssMdBg'); if (e) e.remove(); document.removeEventListener('keydown', mdKey); }
  function mdKey(e) { if (e.key === 'Escape') mdClose(); else if (e.key === 'ArrowLeft') mdStep(-1); else if (e.key === 'ArrowRight') mdStep(1); }
  const mdHas = i => (S.rows || []).some(r => inGroup(r.grade) && +String(r.rec_date).slice(5, 7) === i + 1);
  function mdStep(d) { let i = MD.i + d; while (i >= 0 && i < 12 && !mdHas(i)) i += d; if (i >= 0 && i < 12) ssOpenMonth(i); }
  window.ssOpenMonth = function (i) {
    if (!S.rows || !mdHas(i)) return; MD.i = i;
    const year = Number(($('ssYear') || {}).value || 0);
    const mr = S.rows.filter(r => inGroup(r.grade) && +String(r.rec_date).slice(5, 7) === i + 1);
    const { arr, sups } = rankAgg(mr); const T = arr.reduce((a, b) => a + b.kg, 0);
    const html = `<div class="ss-md"><div class="ss-md-h"><div><b>${MFULL[i]} ${year + 543}</b><small>อันดับเกรดแกรมที่รับเข้าในเดือนนี้${S.grp === 'ALL' ? '' : ' · กลุ่ม ' + S.grp} · รวม ${tonS(T)} ตัน</small></div><div class="ss-md-nav"><span role="button" tabindex="0" title="เดือนก่อน (ลูกศรซ้าย)" onclick="ssMdStep(-1)">‹</span><span role="button" tabindex="0" title="เดือนถัดไป (ลูกศรขวา)" onclick="ssMdStep(1)">›</span><span role="button" tabindex="0" class="cls" title="ปิด (Esc)" onclick="ssMdClose()"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M2 2l10 10M12 2L2 12"/></svg></span></div></div>`
      + `<div class="ss-md-b"><div class="ss-md-t">${MN.map((nm, k) => mdHas(k) ? `<span role="button" class="${k === i ? 'on' : ''}" onclick="ssOpenMonth(${k})">${nm}</span>` : `<span class="off">${nm}</span>`).join('')}</div>${rankLegend(sups)}${rankHead(arr, '')}${rankList(arr, sups)}</div></div>`;
    let bg = $('ssMdBg');
    if (!bg) { bg = document.createElement('div'); bg.id = 'ssMdBg'; bg.className = 'ss-md-bg'; bg.addEventListener('mousedown', e => { if (e.target === bg) mdClose(); }); $('tab-supshare').appendChild(bg); document.addEventListener('keydown', mdKey); }
    bg.innerHTML = html;
  };
  window.ssMdClose = mdClose; window.ssMdStep = mdStep;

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
    else if (S.mode === 'r') box.innerHTML = renderRank(S.rows, Number(($('ssYear') || {}).value || 0));
    else box.innerHTML = renderYear(S.rows, Number(($('ssYear') || {}).value || 0));
    const t = $('ssTitle');
    if (t) t.innerHTML = S.mode === 'm' ? 'สัดส่วนการรับม้วนกระดาษ แยกตามผู้ขาย<br>รายเดือน' : S.mode === 'r' ? 'อันดับเกรดแกรมที่รับเข้า<br>รายปี' : 'สัดส่วนการรับม้วนกระดาษ แยกตามผู้ขาย<br>รายปี';
  }

  function modeUI(m) {
    S.mode = m;
    $('ssMonthWrap').classList.toggle('hidden', m !== 'm'); $('ssYearWrap').classList.toggle('hidden', m === 'm');
    const bw = $('ssBasisWrap'); if (bw) bw.classList.toggle('hidden', m === 'r');
    ['M', 'Y', 'R'].forEach(k => { const b = $('ssBtn' + k); if (b) b.classList.toggle('primary', m === k.toLowerCase()); });
    mdClose();
  }
  window.ssMode = function (m) { modeUI(m); S.rows = null; load(); };
  window.ssGroup = function (x) { S.grp = x; if (S.rows) render(); };
  window.loadSupShare = load;
  window.ssRerender = () => { if (S.rows) render(); };

  window.initSupShareTab = async function () {
    modeUI('y'); S.rows = null;   // เข้าหน้านี้ให้แสดงรายปีก่อนเสมอ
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
