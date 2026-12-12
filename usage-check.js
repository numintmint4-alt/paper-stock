// ═══════════════════════════════════════════════════════════════
//  ตรวจสอบน้ำหนักเบิกใช้ในผลิต (ข้อมูลจาก usage_records_raw ของวันที่เลือก)
//  ปกติ = loc ไม่ใช่ LOCF / FSC = loc LOCF
//  รับคืนน้ำหนักเดิม = น้ำหนักเบิก 0 และ น้ำหนักรับคืน = นน.ก่อนเบิก
//  น้ำหนักใช้ไป = used_kgs / คงเหลือ = kgs − used_kgs
// ═══════════════════════════════════════════════════════════════
const UC = { rows: [], kind: 'normal', key: 'all', inited: false };

function ucNum(v) { const n = Number(v); return isNaN(n) ? 0 : n; }
function ucFmt(n) { return Math.round(n).toLocaleString('en-US'); }
function ucThDate(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${Number(y) + 543}`; }
function ucIsFsc(r) { return String(r.loc || '').trim().toUpperCase() === 'LOCF'; }
function ucStatus(r) {
  const k = ucNum(r.kgs);
  return (ucNum(r.used_kgs) === 0 && k > 0 && ucNum(r.return_kgs) === k) ? 'return' : 'issue';
}
function ucMach(r) { return `${String(r.corrugator_no || '').trim()} กะ ${String(r.doc_shift || '').trim()}`; }

// คืนโครงสร้าง [{size, lines:[{st,grade,rolls,times,before,used,remain}], sum:{...}}] และผลรวม
function ucCompute(rows, kind, key) {
  const sel = rows.filter(r => (kind === 'fsc') === ucIsFsc(r) && (key === 'all' || ucMach(r) === key));
  const map = new Map();
  sel.forEach(r => {
    const size = ucNum(r.width), st = ucStatus(r), g = String(r.grade || '').trim();
    if (!map.has(size)) map.set(size, new Map());
    const sm = map.get(size);
    const k = st + '|' + g;
    if (!sm.has(k)) sm.set(k, { st, grade: g, rolls: new Set(), times: 0, before: 0, used: 0 });
    const o = sm.get(k);
    o.rolls.add(String(r.roll_ssn)); o.times++;
    o.before += ucNum(r.kgs); o.used += ucNum(r.used_kgs);
  });
  const total = { rolls: 0, times: 0, before: 0, used: 0, remain: 0 };
  const sizes = [...map.keys()].sort((a, b) => b - a).map(size => {
    const lines = [...map.get(size).values()]
      .sort((a, b) => (a.st === b.st ? a.grade.localeCompare(b.grade) : (a.st === 'issue' ? -1 : 1)))
      .map(o => ({ st: o.st, grade: o.grade, rolls: o.rolls.size, times: o.times, before: o.before, used: o.used, remain: o.before - o.used }));
    const sum = { rolls: 0, times: 0, before: 0, used: 0, remain: 0 };
    lines.forEach(l => { for (const f in sum) { sum[f] += l[f]; total[f] += l[f]; } });
    return { size, lines, sum };
  });
  return { sizes, total, count: sel.length };
}

function ucTableHtml(c) {
  if (!c.count) return '<div class="uc-empty">ไม่มีข้อมูลในเงื่อนไขที่เลือก</div>';
  let h = '<table><thead><tr><th>ขนาด</th><th>สถานะ</th><th>เกรด</th><th>ม้วน (ป้าย)</th><th>เบิกกี่ครั้ง</th><th>นน.ก่อนเบิก</th><th>น้ำหนักใช้ไป</th><th class="o">น้ำหนักคงเหลือ</th></tr></thead><tbody>';
  c.sizes.forEach(s => {
    let prev = '';
    s.lines.forEach((l, i) => {
      h += '<tr>';
      if (i === 0) h += `<td class="sz" rowspan="${s.lines.length + 1}">${s.size}</td>`;
      const show = l.st !== prev; prev = l.st;
      h += `<td>${show ? (l.st === 'issue' ? '<span class="uc-ok">เบิกผลิต</span>' : '<span class="uc-rt">รับคืนน้ำหนักเดิม</span>') : ''}</td>`;
      h += `<td><b>${esc(l.grade)}</b></td><td>${l.rolls}</td><td>${l.times}</td><td class="n">${ucFmt(l.before)}</td><td class="n">${ucFmt(l.used)}</td><td class="n rm">${ucFmt(l.remain)}</td></tr>`;
    });
    h += `<tr class="tot"><td colspan="2">รวม ${s.size}</td><td>${s.sum.rolls}</td><td>${s.sum.times}</td><td class="n">${ucFmt(s.sum.before)}</td><td class="n">${ucFmt(s.sum.used)}</td><td class="n">${ucFmt(s.sum.remain)}</td></tr>`;
  });
  const t = c.total;
  h += `<tr class="tot"><td colspan="3">รวมทั้งหมด</td><td>${t.rolls}</td><td>${t.times}</td><td class="n">${ucFmt(t.before)}</td><td class="n">${ucFmt(t.used)}</td><td class="n">${ucFmt(t.remain)}</td></tr></tbody></table>`;
  return h;
}

function ucRender() {
  const kind = UC.kind;
  const mine = UC.rows.filter(r => (kind === 'fsc') === ucIsFsc(r));
  const keys = [...new Set(mine.map(ucMach))].sort();
  if (UC.key !== 'all' && !keys.includes(UC.key)) UC.key = 'all';
  $('ucTabs').innerHTML =
    `<span class="uc-t ${kind === 'normal' ? 'on' : ''}" data-k="normal">ปกติ</span><span class="uc-t f ${kind === 'fsc' ? 'on' : ''}" data-k="fsc">FSC</span>`;
  $('ucChips').innerHTML = ['all', ...keys].map(k => `<span class="uc-c ${UC.key === k ? 'on' : ''}" data-k="${esc(k)}">${k === 'all' ? 'ทุกเครื่อง' : esc(k)}</span>`).join('');
  const c = ucCompute(UC.rows, kind, UC.key);
  const t = c.total;
  $('ucKpi').innerHTML =
    `<div class="uc-kc"><small>ป้ายม้วนที่ต้องเก็บ</small><b>${t.rolls}</b></div>` +
    `<div class="uc-kc"><small>จำนวนครั้งที่เบิก</small><b>${t.times}</b></div>` +
    `<div class="uc-kc"><small>นน.ก่อนเบิก (กก.)</small><b>${ucFmt(t.before)}</b></div>` +
    `<div class="uc-kc o"><small>น้ำหนักใช้ไป (กก.)</small><b>${ucFmt(t.used)}</b></div>` +
    `<div class="uc-kc g"><small>น้ำหนักคงเหลือ (กก.)</small><b>${ucFmt(t.remain)}</b></div>`;
  $('ucBody').innerHTML = ucTableHtml(c);
}

async function ucLoad() {
  const d = $('ucDate').value;
  if (!d) { alert('กรุณาเลือกวันที่'); return; }
  $('ucBody').innerHTML = '<div class="uc-empty">กำลังโหลด...</div>';
  try {
    UC.rows = await fetchAllRows(() => supabase.from('usage_records_raw')
      .select('id, corrugator_no, doc_shift, loc, width, grade, roll_ssn, kgs, return_kgs, used_kgs')
      .eq('usage_date', d).order('id', { ascending: true }));
  } catch (e) { $('ucBody').innerHTML = `<div class="uc-empty">โหลดไม่สำเร็จ: ${esc(e.message || e)}</div>`; return; }
  ucRender();
}

async function openUsageCheck() {
  if (!UC.inited) {
    UC.inited = true;
    $('ucTabs').addEventListener('click', e => { const k = e.target.dataset && e.target.dataset.k; if (k) { UC.kind = k; UC.key = 'all'; ucRender(); } });
    $('ucChips').addEventListener('click', e => { const k = e.target.dataset && e.target.dataset.k; if (k) { UC.key = k; ucRender(); } });
    $('ucGo').addEventListener('click', ucLoad);
    $('ucExcel').addEventListener('click', ucExcel);
    $('ucPrint').addEventListener('click', ucPrint);
  }
  openModal('modalUsageCheck');
  if (!$('ucDate').value) {
    try {
      const { data } = await supabase.from('usage_records_raw').select('usage_date').order('usage_date', { ascending: false }).limit(1);
      if (data && data[0]) $('ucDate').value = data[0].usage_date;
    } catch (e) {}
  }
  if ($('ucDate').value) ucLoad(); else $('ucBody').innerHTML = '<div class="uc-empty">เลือกวันที่แล้วกดค้นหา</div>';
}

function ucAoa(c) {
  const a = [['ขนาด', 'สถานะ', 'เกรด', 'ม้วน (ป้าย)', 'เบิกกี่ครั้ง', 'นน.ก่อนเบิก', 'น้ำหนักใช้ไป', 'น้ำหนักคงเหลือ']];
  c.sizes.forEach(s => {
    s.lines.forEach(l => a.push([s.size, l.st === 'issue' ? 'เบิกผลิต' : 'รับคืนน้ำหนักเดิม', l.grade, l.rolls, l.times, l.before, l.used, l.remain]));
    a.push(['รวม ' + s.size, '', '', s.sum.rolls, s.sum.times, s.sum.before, s.sum.used, s.sum.remain]);
  });
  const t = c.total; a.push(['รวมทั้งหมด', '', '', t.rolls, t.times, t.before, t.used, t.remain]);
  return a;
}
function ucTitle() { return `${UC.kind === 'fsc' ? 'FSC' : 'ปกติ'} ${UC.key === 'all' ? 'ทุกเครื่อง' : UC.key}`; }

function ucExcel() {
  if (!UC.rows.length) { alert('ยังไม่มีข้อมูล'); return; }
  const wb = XLSX.utils.book_new();
  [['normal', 'ปกติ'], ['fsc', 'FSC']].forEach(([k, name]) => {
    const keys = [...new Set(UC.rows.filter(r => (k === 'fsc') === ucIsFsc(r)).map(ucMach))].sort();
    [['all', 'ทุกเครื่อง'], ...keys.map(x => [x, x])].forEach(([key, kn]) => {
      const c = ucCompute(UC.rows, k, key);
      if (!c.count) return;
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ucAoa(c)), `${name} ${kn}`.slice(0, 31));
    });
  });
  XLSX.writeFile(wb, `ตรวจสอบน้ำหนักเบิกใช้_${$('ucDate').value}.xlsx`);
}

function ucPrint() {
  if (!UC.rows.length) { alert('ยังไม่มีข้อมูล'); return; }
  const c = ucCompute(UC.rows, UC.kind, UC.key);
  const css = '@page{size:A4;margin:10mm}body{font-family:Sarabun,Tahoma,sans-serif;font-size:12px;color:#000}h2{margin:0 0 6px;font-size:16px}table{border-collapse:collapse;width:100%;text-align:center}th{background:#1d6bea;color:#fff;border:1px solid #0f3b94;padding:4px;-webkit-print-color-adjust:exact;print-color-adjust:exact}th.o{background:#e8700a}td{border:1px solid #999;padding:3px 6px}td.n{text-align:right}td.sz{font-weight:700;background:#e4e9f2;-webkit-print-color-adjust:exact;print-color-adjust:exact}tr.tot td{background:#fff3b0;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact}.uc-rt{color:#c0254a;font-weight:700}tr{page-break-inside:avoid}';
  const fr = document.createElement('iframe');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(fr);
  const doc = fr.contentWindow.document;
  doc.open();
  doc.write(`<html><head><meta charset="utf-8"><style>${css}</style></head><body><h2>ตรวจสอบน้ำหนักเบิกใช้ในผลิต · ${ucThDate($('ucDate').value)} · ${esc(ucTitle())}</h2>${ucTableHtml(c)}</body></html>`);
  doc.close();
  setTimeout(() => { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(() => fr.remove(), 2000); }, 400);
}
