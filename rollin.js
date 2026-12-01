// ════════════════════════════════════════════════════
//  รับม้วนกระดาษเข้าคลัง — rollin.js
//  Import ไฟล์รับ SAP ทุกวัน · เลขม้วน + วันที่รับ ห้ามซ้ำ
//  (ตาราง receive_rolls — สร้างด้วย receive_rolls.sql)
// ════════════════════════════════════════════════════
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f0 = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const f2 = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pad = n => String(n).padStart(2, '0');
  const thai = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${+p[0] + 543}` : '-'; };
  const SUP = { V1EKP: ['e', 'EKP', '#ff9331'], V1MKP: ['m', 'MKP', '#1fd18f'], V1SCK: ['s', 'SCK', '#34a4ff'] };
  const supInfo = s => SUP[s] || ['s', s || '-', '#94a3b8'];
  const dif = d => d === 0 ? '<span class="rdf ok">ตรง</span>' : `<span class="rdf bad">${d > 0 ? '+' : ''}${f0(d)} กก.</span>`;

  let R = { rows: [], day: '', tab: 'mx', q: '' };

  function serialToISO(v) {
    if (v == null || v === '') return '';
    const t = String(v).trim();
    if (/^\d{4,6}(\.\d+)?$/.test(t)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; }
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (m) { let y = +m[3]; if (y > 2400) y -= 543; return `${y}-${pad(m[2])}-${pad(m[1])}`; }
    return '';
  }

  // ───────── โหลด + แสดงผล ─────────
  async function load() {
    const mon = ($('rrMonth') || {}).value;
    const body = $('rrBody'); if (!body) return;
    if (!mon) { body.innerHTML = '<div class="rempty">เลือกเดือนก่อน</div>'; return; }
    body.innerHTML = '<div class="rempty">กำลังโหลด...</div>';
    try {
      if (window.ensureFreshSession) await window.ensureFreshSession();
      const [y, m] = mon.split('-').map(Number);
      const from = `${y}-${pad(m)}-01`, to = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
      R.rows = await fetchAllRows(() => supabase.from('receive_rolls').select('*').gte('rec_date', from).lte('rec_date', to).order('rec_date'));
      const tt = $('rrTitle'); if (tt) tt.innerHTML = `รับม้วนกระดาษเข้าคลัง<br>ประจำเดือน ${mon.slice(5)}/${+mon.slice(0, 4) + 543}`;
      const sup = $('rrSup'); if (sup) { const cur = sup.value; const ss = [...new Set(R.rows.map(r => r.supplier).filter(Boolean))].sort(); sup.innerHTML = '<option value="">ทั้งหมด</option>' + ss.map(s => `<option value="${esc(s)}">${esc(supInfo(s)[1])}</option>`).join(''); sup.value = ss.includes(cur) ? cur : ''; }
      render(true);
    } catch (e) {
      console.error('rollin load', e);
      const hint = /relation|does not exist|42P01/.test(e.message || '') ? ' (ยังไม่ได้รัน receive_rolls.sql)' : '';
      body.innerHTML = `<div class="msg err">โหลดไม่สำเร็จ: ${esc(e.message || e)}${hint}</div>`;
    }
  }

  const filtered = () => { const s = ($('rrSup') || {}).value || ''; return s ? R.rows.filter(r => r.supplier === s) : R.rows; };

  function render(resetDay) {
    const body = $('rrBody'); if (!body) return;
    const rows = filtered();
    if (!rows.length) { body.innerHTML = '<div class="rempty">ไม่มีข้อมูลรับเข้าในเดือนนี้ — กด “Import ไฟล์รับเข้าคลัง” เพื่อนำเข้า</div>'; return; }
    const byDay = {};
    rows.forEach(r => { const o = byDay[r.rec_date] || (byDay[r.rec_date] = { d: r.rec_date, n: 0, kg: 0, doc: 0, docs: new Set(), sup: {}, diff: 0 }); o.n++; o.kg += +r.kgs || 0; o.doc += +r.doc_kgs || 0; o.docs.add(r.rec_no); o.sup[r.supplier] = (o.sup[r.supplier] || 0) + 1; if ((+r.kgs || 0) !== (+r.doc_kgs || 0)) o.diff++; });
    const days = Object.values(byDay).sort((a, b) => b.d.localeCompare(a.d));
    if (resetDay || !byDay[R.day]) R.day = days[0].d;
    const mx = Math.max(...days.map(d => d.n));
    const list = days.map(d => `<div class="rday ${d.d === R.day ? 'act' : ''}" onclick="rrPickDay('${d.d}')"><div class="rdt"><b>${thai(d.d)}</b><span>${f0(d.n)} ม้วน · ${d.docs.size} ใบ</span></div><div class="rbar">${Object.keys(d.sup).sort().map(s => `<u style="width:${d.sup[s] / mx * 100}%;background:${supInfo(s)[2]}"></u>`).join('')}</div><div class="rkg">${f0(d.kg)} กก. ${d.diff ? `<em>⚠ ${d.diff} ม้วนต่าง</em>` : '<em class="o">ตรง</em>'}</div></div>`).join('');

    const cur = byDay[R.day], dr = rows.filter(r => r.rec_date === R.day);
    const grades = [...new Set(dr.map(r => r.grade))].sort(), sizes = [...new Set(dr.map(r => +r.width))].sort((a, b) => a - b);
    const cnt = {}, rt = {}, ct = {};
    dr.forEach(r => { const k = r.grade + '|' + (+r.width); cnt[k] = (cnt[k] || 0) + 1; rt[r.grade] = (rt[r.grade] || 0) + 1; ct[+r.width] = (ct[+r.width] || 0) + 1; });
    let mx2 = '<div class="report-wrap"><table class="report-table"><thead><tr><th class="grade-col">Gradegrams</th>' + sizes.map(s => `<th>${s}</th>`).join('') + '<th class="total-col">Total</th></tr></thead><tbody>';
    grades.forEach(g => { mx2 += `<tr><td class="grade-col">${esc(g)}</td>` + sizes.map(s => { const v = cnt[g + '|' + s]; return v ? `<td class="clickable" onclick="rrOpenCell('${esc(g)}', ${s})"><b>${v}</b></td>` : '<td class="empty">-</td>'; }).join('') + `<td class="total-col">${rt[g]}</td></tr>`; });
    mx2 += '<tr class="total-row"><td class="grade-col">Total</td>' + sizes.map(s => `<td>${ct[s]}</td>`).join('') + `<td class="total-col">${dr.length}</td></tr></tbody></table></div>`;

    const nRecAll = new Set(rows.map(r => r.supplier_dp || r.rec_no)).size;
    const chips = Object.keys(cur.sup).sort().map(s => `<span class="rc ${supInfo(s)[0]}">${supInfo(s)[1]} ${cur.sup[s]}</span>`).join('');
    const kpi = `<div class="rk"><div class="rkc"><i>📦</i><div><small>ม้วนที่รับ</small><b>${f0(cur.n)} ม้วน</b></div></div><div class="rkc g"><i>⚖</i><div><small>น้ำหนักจริง</small><b>${f0(cur.kg)} กก.</b></div></div><div class="rkc r"><i>Δ</i><div><small>ส่วนต่างจากมาตรฐาน</small><b>${cur.kg - cur.doc > 0 ? '+' : ''}${f0(cur.kg - cur.doc)} กก.</b></div></div></div>`;
    const tabs = `<div class="rtabs"><button class="${R.tab === 'mx' ? 'on' : ''}" onclick="rrTab('mx')">📊 สรุปเกรดแกรม × ไซส์</button><button class="${R.tab === 'rc' ? 'on' : ''}" onclick="rrTab('rc')">🧾 ใบรับกระดาษ <span class="rtn">${f0(nRecAll)}</span></button></div>`;
    let pane;
    if (R.tab === 'mx') {
      pane = kpi + `<h4 class="rh">สรุป Gradegrams × Size <small>(จำนวนม้วนที่รับเข้า · คลิกช่องเพื่อดู SN)</small></h4>` + mx2;
    } else {
      pane = `<div class="rsearch"><span>🔍</span><input type="text" id="rrQ" value="${esc(R.q)}" placeholder="ค้นหา Invoice/DP · เลขที่ใบรับ SAP · เลขม้วน (SN)" autocomplete="off"><small>ค้นในทั้งเดือน</small><button type="button" onclick="rrClearQ()">ล้าง</button></div><div id="rrRecRes"></div>`;
    }
    body.innerHTML = `<div class="rsplit"><div class="rlist">${list}</div><div class="rdet">
      <div class="rdh"><b>รับเข้า ${thai(R.day)}</b><span>${chips}</span></div>${tabs}${pane}</div></div>`;
    if (R.tab === 'rc') renderRec();
  }

  // ───────── Tab ใบรับกระดาษ + ค้นหา ─────────
  const hl = (t, q) => { t = esc(t); if (!q) return t; const i = t.toLowerCase().indexOf(esc(q).toLowerCase()); return i < 0 ? t : t.slice(0, i) + '<mark>' + t.slice(i, i + esc(q).length) + '</mark>' + t.slice(i + esc(q).length); };
  function renderRec() {
    const box = $('rrRecRes'); if (!box) return;
    const q = R.q.trim(), ql = q.toLowerCase();
    let pool = filtered();
    if (!q) pool = pool.filter(r => r.rec_date === R.day);
    else pool = pool.filter(r => String(r.supplier_dp || '').toLowerCase().includes(ql) || String(r.rec_no || '').toLowerCase().includes(ql) || String(r.sn || '').toLowerCase().includes(ql));
    const recs = {};
    pool.forEach(r => { const k = (r.supplier_dp || '') + '|' + r.rec_no + '|' + r.rec_date; const o = recs[k] || (recs[k] = { dp: r.supplier_dp, no: r.rec_no, d: r.rec_date, sup: r.supplier, n: 0, kg: 0, doc: 0, sn: [] }); o.n++; o.kg += +r.kgs || 0; o.doc += +r.doc_kgs || 0; if (q && String(r.sn).toLowerCase().includes(ql)) o.sn.push(r.sn); });
    const list = Object.values(recs).sort((a, b) => b.d.localeCompare(a.d) || String(a.dp).localeCompare(String(b.dp)));
    const MAXR = 200, shown = list.slice(0, MAXR);
    const info = q ? `พบ <b style="color:#1d4fd8">${f0(list.length)}</b> ใบรับ${list.length > MAXR ? ` (แสดง ${MAXR} ใบแรก — พิมพ์ให้เจาะจงขึ้น)` : ''}` : `ใบรับของวันที่ ${thai(R.day)} <b style="color:#1d4fd8">${f0(list.length)}</b> ใบ — พิมพ์ค้นหาเพื่อดูทั้งเดือน`;
    if (!list.length) { box.innerHTML = `<div class="rempty">ไม่พบใบรับที่ตรงกับ “${esc(q)}”</div>`; return; }
    box.innerHTML = `<div class="rinfo">${info}</div><div class="report-wrap"><table class="report-table"><thead><tr><th>Invoice / DP</th><th>วันที่รับ</th><th>ผู้ขาย</th><th>เลขที่ใบรับ SAP</th><th>ม้วน</th><th>น้ำหนักจริง</th><th>มาตรฐาน</th><th>ส่วนต่าง</th></tr></thead><tbody>` +
      shown.map(r => `<tr class="clickable" onclick="rrOpenRec('${esc(r.dp)}','${esc(r.no)}','${r.d}')"><td class="grade-col">${hl(r.dp || '-', q)}${r.sn.length ? `<br><small style="color:#64748b">SN: ${r.sn.slice(0, 3).map(x => hl(x, q)).join(', ')}${r.sn.length > 3 ? ' …' : ''}</small>` : ''}</td><td>${thai(r.d)}</td><td>${esc(supInfo(r.sup)[1])}</td><td style="color:#64748b">${hl(r.no, q)}</td><td>${r.n}</td><td>${f0(r.kg)}</td><td>${f0(r.doc)}</td><td>${dif(r.kg - r.doc)}</td></tr>`).join('') + '</tbody></table></div>';
  }
  window.rrTab = t => { R.tab = t; render(false); if (t === 'rc') { const i = $('rrQ'); if (i) i.focus(); } };
  window.rrClearQ = () => { R.q = ''; const i = $('rrQ'); if (i) { i.value = ''; i.focus(); } renderRec(); };
  document.addEventListener('input', e => { if (e.target && e.target.id === 'rrQ') { R.q = e.target.value; renderRec(); } });

  // ───────── ป๊อปอัป รายการม้วน ─────────
  function openRolls(title, list) {
    const nb = list.filter(r => (+r.kgs || 0) !== (+r.doc_kgs || 0)).length;
    $('rrDetailTitle').innerHTML = `${esc(title)} <span class="stock-detail-sub">(${thai(R.day)})</span>`;
    let h = `<div class="pop-chips"><span class="pc">ทั้งหมด ${list.length} ม้วน</span><span class="pc">${f0(list.reduce((a, r) => a + (+r.kgs || 0), 0))} กก.</span>${nb ? `<span class="pc pc-s">น้ำหนักไม่ตรง ${nb}</span>` : ''}</div>`;
    h += '<div class="pop-scroll"><table class="data-table pop-table"><thead><tr><th>#</th><th>SN</th><th>เกรด</th><th>Size</th><th>QLT</th><th>Diameter</th><th>Kgs จริง</th><th>Kgs มาตรฐาน</th><th>ส่วนต่าง</th><th>LOC</th></tr></thead><tbody>';
    list.forEach((r, i) => { const d = (+r.kgs || 0) - (+r.doc_kgs || 0); h += `<tr class="${d ? 'rr-bad' : ''}"><td>${i + 1}</td><td><b>${esc(r.sn)}</b></td><td>${esc(r.grade)}</td><td>${r.width}</td><td>${esc(r.quality || '')}</td><td>${r.dimeter ?? ''}</td><td>${f2(r.kgs)}</td><td>${f2(r.doc_kgs)}</td><td>${d ? (d > 0 ? '+' : '') + d : '-'}</td><td>${esc(r.loc || '')}</td></tr>`; });
    $('rrDetailBody').innerHTML = h + '</tbody></table></div>';
    openModal('modalRollInDetail');
  }
  window.rrPickDay = d => { R.day = d; render(false); };
  window.rrOpenCell = (g, w) => openRolls(`${g} · Size ${w}`, filtered().filter(r => r.rec_date === R.day && r.grade === g && +r.width === +w));
  window.rrOpenRec = (dp, no, d) => { const old = R.day; R.day = d; openRolls(`ใบรับ ${dp || no}`, filtered().filter(r => r.rec_date === d && r.rec_no === no)); R.day = old; };

  // ───────── Import ─────────
  window.rrImport = async function (ev) {
    const file = ev.target.files[0]; if (!file) return;
    const input = ev.target;
    try {
      showToast('กำลังอ่านไฟล์...', 'info');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      let rows = null;
      for (const n of wb.SheetNames) {
        const arr = XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '' });
        if (arr.length && ('rec_no' in arr[0]) && ('rec_date' in arr[0])) { rows = arr; break; }
      }
      if (!rows) { alert('ไม่พบชีตข้อมูลรับม้วน (ต้องมีคอลัมน์ rec_no, rec_date ฯลฯ)'); return; }
      const batch = crypto.randomUUID();
      let cancelled = 0, bad = 0;
      const payload = [];
      rows.forEach(r => {
        if (String(r.cancel_flag || '').trim().toUpperCase() === 'Y') { cancelled++; return; }
        const sn = String(r.ssn || r.isn || '').trim(), date = serialToISO(r.rec_date);
        if (!sn || !date) { bad++; return; }
        payload.push({
          rec_date: date, rec_no: String(r.rec_no || '').trim(), supplier: String(r.supplier || '').trim(), supplier_dp: String(r.supplier_dp || '').trim(),
          sn, grade: normalizeGrade(r.grade || ''), width: Number(r.width) || null, quality: String(r.quality || '').trim(),
          dimeter: Number(r.dimeter) || null, kgs: Number(r.kgs) || 0, doc_kgs: Number(r.doc_kgs) || 0,
          loc: String(r.loc || '').trim(), warehouse_no: String(r.warehouse_no || '').trim(), import_batch_id: batch, created_by: currentUser ? currentUser.id : null
        });
      });
      if (!payload.length) { alert('ไม่มีแถวที่นำเข้าได้'); return; }
      if (window.ensureFreshSession) await window.ensureFreshSession();
      let inserted = 0; const CH = 500;
      for (let i = 0; i < payload.length; i += CH) {
        showToast(`กำลังบันทึก ${Math.min(i + CH, payload.length)}/${payload.length} แถว...`, 'info', 1500);
        const { data, error } = await supabase.from('receive_rolls').upsert(payload.slice(i, i + CH), { onConflict: 'sn,rec_date', ignoreDuplicates: true }).select('id');
        if (error) throw error;
        inserted += (data || []).length;
      }
      const dup = payload.length - inserted;
      const dates = payload.map(p => p.rec_date).sort();
      const nb = payload.filter(p => p.kgs !== p.doc_kgs).length;
      alert(`✅ Import เสร็จ\n\nแถวในไฟล์: ${rows.length}\nนำเข้าใหม่: ${inserted}\nซ้ำ (ข้าม): ${dup}${cancelled ? `\nยกเลิก (ข้าม): ${cancelled}` : ''}${bad ? `\nข้อมูลไม่ครบ (ข้าม): ${bad}` : ''}\nน้ำหนักจริง ≠ มาตรฐาน: ${nb} ม้วน\nช่วงวันที่รับ: ${thai(dates[0])} – ${thai(dates[dates.length - 1])}`);
      const last = dates[dates.length - 1].slice(0, 7);
      if ($('rrMonth')) { if (window.flatpickrInstances && window.flatpickrInstances.rrMonth) window.flatpickrInstances.rrMonth.setDate(last, true); $('rrMonth').value = last; }
      await load();
    } catch (e) {
      console.error('rollin import', e);
      const hint = /relation|does not exist|42P01/.test(e.message || '') ? '\n(ยังไม่ได้รัน receive_rolls.sql)' : '';
      alert('Import ไม่สำเร็จ: ' + (e.message || e) + hint);
    } finally { input.value = ''; }
  };

  window.loadRollIn = load;
  window.renderRollIn = () => render(false);
  window.initRollInTab = async function () {
    if (!$('tab-rollin')) return;
    if (!$('rrMonth').value) {
      let ym = '';
      try { const { data } = await supabase.from('receive_rolls').select('rec_date').order('rec_date', { ascending: false }).limit(1); if (data && data[0]) ym = data[0].rec_date.slice(0, 7); } catch (e) {}
      if (!ym) { const d = new Date(); ym = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
      $('rrMonth').value = ym;
    }
    load();
  };
  document.addEventListener('change', e => { if (e.target && e.target.id === 'rrSup') render(true); if (e.target && e.target.id === 'rrMonth') load(); });
})();
