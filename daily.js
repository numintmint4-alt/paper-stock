// ═══════════════════════════════════════════════════════════════
//  บันทึกข้อมูลประจำวัน (คลังม้วนกระดาษ) — รอบ 1: ส่งเศษ / เวลาเครื่องลูกฟูก / ชั่วโมงทำงาน
//  ตาราง: daily_log (วันที่ x หมวด x ช่อง) / daily_scrap_trips (เที่ยวส่งเศษ) / mg_employees (รายชื่อพนักงาน)
//  สิทธิ์กรอก: admin หรือผู้ใช้ที่ profiles.can_daily = true (ผู้อื่นดูได้อย่างเดียว)
// ═══════════════════════════════════════════════════════════════
const DL = { inited: false, date: '', view: 'day', sec: 'trips', cache: null, cacheYm: '', emps: null, msgT: 0 };
const DL_SECS = [
  { k: 'trips', t: 'ส่งเศษ' },
  { k: 'down',  t: 'เวลาเสียเครื่องลูกฟูก' },
  { k: 'hours', t: 'ชั่วโมงทำงาน' }
];
const DL_MACH = ['C1', 'C2', 'C3'];
const DL_BUYERS = ['MKP', 'EKP'];
const DL_TRUCKS = ['12 ล้อ', 'พ่วง', 'เทรลเลอร์'];
const DL_TH_M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const DL_TH_D = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

const dlIc = {
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-4 3.5-6 7-6s6.2 2 7 6"/>'
};
function dlSvg(n, s) { s = s || 16; return `<svg class="dl-ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${dlIc[n]}</svg>`; }

const dlPad = n => String(n).padStart(2, '0');
const dlNum = v => { const n = Number(v); return isNaN(n) ? 0 : n; };
const dlFmt = n => Math.round(n).toLocaleString('en-US');
const dlFmt1 = n => (Math.round(n * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
const dlCanEdit = () => (typeof isAdmin === 'function' && isAdmin()) || !!(currentProfile && currentProfile.can_daily);
const dlYm = d => d.slice(0, 7);
function dlThDate(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${Number(y) + 543}`; }
function dlDow(iso) { const [y, m, d] = iso.split('-').map(Number); return DL_TH_D[new Date(y, m - 1, d).getDay()]; }
function dlDaysIn(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); }
function dlToday() { const d = new Date(); return `${d.getFullYear()}-${dlPad(d.getMonth() + 1)}-${dlPad(d.getDate())}`; }
function dlAddDays(iso, n) { const [y, m, d] = iso.split('-').map(Number); const t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${dlPad(t.getMonth() + 1)}-${dlPad(t.getDate())}`; }
function dlSetDate(iso) { DL.date = iso; const el = $('dlDate'); if (el._flatpickr) el._flatpickr.setDate(iso, false); else el.value = iso; }

// เวลา: พิมพ์ 16.40 หรือ 16:40 = 16 ชม. 40 นาที (เก็บเป็นนาที) / ข้อความอื่น (เช่น เครื่อง PM, ไม่ได้ผลิต) เก็บเป็นข้อความ
function dlParseTime(s) {
  s = String(s || '').trim();
  if (!s) return { num: null, text: null };
  let m = /^(\d{1,2})[.:](\d{1,2})$/.exec(s);
  if (m && Number(m[2]) < 60) return { num: Number(m[1]) * 60 + Number(m[2]), text: null };
  if (/^\d{1,2}$/.test(s)) return { num: Number(s) * 60, text: null };
  return { num: null, text: s };
}
function dlTimeStr(r) { if (!r) return ''; if (r.value_text) return r.value_text; if (r.value_num == null) return ''; const n = Math.round(Number(r.value_num)); return `${dlPad(Math.floor(n / 60))}.${dlPad(n % 60)}`; }
function dlHm(min) { min = Math.round(min); return `${Math.floor(min / 60).toLocaleString('en-US')} ชม. ${min % 60} นาที`; }

function dlMsg(t, bad) {
  const el = $('dlMsg'); if (!el) return;
  el.className = 'dl-msg ' + (bad ? 'bad' : 'ok'); el.textContent = t; el.style.display = t ? '' : 'none';
  clearTimeout(DL.msgT); if (t && !bad) DL.msgT = setTimeout(() => { el.style.display = 'none'; }, 3500);
}

// ───────────────── โหลดข้อมูล ─────────────────
async function dlLoadEmps() {
  if (DL.emps) return DL.emps;
  const { data, error } = await supabase.from('mg_employees').select('id, emp_code, full_name, status').order('emp_code');
  if (error) throw error;
  DL.emps = data || []; return DL.emps;
}
async function dlLoadMonth(ym, force) {
  if (!force && DL.cache && DL.cacheYm === ym) return DL.cache;
  const a = ym + '-01', b = `${ym}-${dlPad(dlDaysIn(ym))}`;
  const [log, trips] = await Promise.all([
    fetchAllRows(() => supabase.from('daily_log').select('id, log_date, section, item, sub, value_num, value_text').gte('log_date', a).lte('log_date', b).order('id')),
    fetchAllRows(() => supabase.from('daily_scrap_trips').select('id, log_date, buyer, trips, bundles, weight_kg, truck').gte('log_date', a).lte('log_date', b).order('id'))
  ]);
  const idx = {};
  log.forEach(r => { idx[`${r.log_date}|${r.section}|${r.item}|${r.sub}`] = r; });
  DL.cache = { log, trips, idx }; DL.cacheYm = ym; return DL.cache;
}
const dlGet = (sec, date, item, sub) => DL.cache.idx[`${date}|${sec}|${item}|${sub || ''}`];
const dlTripsOn = date => DL.cache.trips.filter(t => t.log_date === date);
function dlHasData(k, date) {
  if (k === 'trips') return dlTripsOn(date).length > 0;
  return DL.cache.log.some(r => r.log_date === date && r.section === k && (r.value_num != null || r.value_text));
}

// ───────────────── เริ่มต้น / โครงหน้า ─────────────────
async function initDailyTab() {
  if (!DL.inited) {
    DL.inited = true;
    $('dlDate').addEventListener('change', () => { if ($('dlDate').value) { DL.date = $('dlDate').value; dlRefresh(); } });
    $('dlPrev').addEventListener('click', () => { dlSetDate(dlAddDays(DL.date, -1)); dlRefresh(); });
    $('dlNext').addEventListener('click', () => { dlSetDate(dlAddDays(DL.date, 1)); dlRefresh(); });
    $('dlToday').addEventListener('click', () => { dlSetDate(dlToday()); dlRefresh(); });
    $('dlViewBtn').addEventListener('click', () => { DL.view = DL.view === 'day' ? 'month' : 'day'; dlRefresh(); });
    $('dlSave').addEventListener('click', dlSave);
    $('dlExcel').addEventListener('click', dlExcel);
    $('dlWho').addEventListener('click', dlOpenWho);
    $('dlMonth').addEventListener('change', () => { dlSetDate($('dlMonth').value + '-01'); dlRefresh(); });
    $('dlTabs').addEventListener('click', e => { const k = e.target.closest('[data-k]'); if (k) { DL.sec = k.dataset.k; dlRefresh(); } });
    $('dlBody').addEventListener('click', dlBodyClick);
    $('dlBody').addEventListener('input', dlBodyInput);
    dlSetDate(dlToday());
  }
  dlRefresh();
}

async function dlRefresh() {
  const edit = dlCanEdit();
  $('dlWho').classList.toggle('hidden', !(typeof isAdmin === 'function' && isAdmin()));
  $('dlSave').classList.toggle('hidden', !edit || DL.view !== 'day');
  $('dlExcel').classList.toggle('hidden', DL.view !== 'month');
  $('dlViewBtn').innerHTML = DL.view === 'day' ? dlSvg('cal') + 'มุมมองรายเดือน' : dlSvg('edit') + 'กลับไปกรอกรายวัน';
  $('dlDayCtl').classList.toggle('hidden', DL.view !== 'day');
  $('dlMonth').classList.toggle('hidden', DL.view !== 'month');
  $('dlRoleNote').textContent = edit ? '' : 'คุณดูข้อมูลได้อย่างเดียว (ขอสิทธิ์กรอกจาก admin)';
  $('dlBody').innerHTML = '<div class="dl-empty">กำลังโหลด...</div>';
  try {
    if (DL.sec === 'hours') await dlLoadEmps();
    await dlLoadMonth(dlYm(DL.date), true);
  } catch (e) {
    $('dlBody').innerHTML = `<div class="dl-empty">โหลดข้อมูลไม่สำเร็จ: ${esc(e.message || e)}<br><small>ถ้าเพิ่งเริ่มใช้งาน ให้รัน daily.sql ใน Supabase ก่อน</small></div>`;
    return;
  }
  dlFillMonths();
  $('dlTabs').innerHTML = DL_SECS.map(s => `<span class="sub-tab dl-t ${DL.sec === s.k ? 'active on' : ''}" data-k="${s.k}">${s.t}<i class="dl-dot ${dlHasData(s.k, DL.date) ? 'g' : 'o'}"></i></span>`).join('');
  $('dlInfo').textContent = DL.view === 'day' ? `${dlThDate(DL.date)} (${dlDow(DL.date)})` : `${DL_TH_M[Number(DL.date.slice(5, 7)) - 1]} ${Number(DL.date.slice(0, 4)) + 543}`;
  const done = DL_SECS.filter(s => dlHasData(s.k, DL.date)).length;
  $('dlDone').textContent = DL.view === 'day' ? `กรอกแล้ว ${done}/${DL_SECS.length} ส่วน` : '';
  $('dlKpi').innerHTML = dlKpiHtml();
  $('dlBody').innerHTML = DL.view === 'day' ? dlDayHtml() : dlMonthHtml();
  if (typeof window.uiBanner === 'function') try { window.uiBanner(); } catch (e) {}
}
window.dailyChipText = () => DL.date ? (DL.view === 'day' ? `วันที่ ${dlThDate(DL.date)}` : $('dlInfo') && $('dlInfo').textContent) : '';

function dlFillMonths() {
  const sel = $('dlMonth'), cur = dlYm(DL.date), now = new Date();
  const opts = [];
  for (let i = 0; i < 30; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); opts.push(`${d.getFullYear()}-${dlPad(d.getMonth() + 1)}`); }
  if (!opts.includes(cur)) opts.push(cur);
  sel.innerHTML = opts.map(v => `<option value="${v}">${DL_TH_M[Number(v.slice(5)) - 1]} ${Number(v.slice(0, 4)) + 543}</option>`).join('');
  sel.value = cur;
}

// ───────────────── การ์ดสรุป (ทั้งเดือนของวันที่เลือก) ─────────────────
function dlKpiHtml() {
  const kc = (c, l, v, u) => `<div class="dl-kc" style="--c:${c}"><small>${l}</small><b>${v}<i>${u || ''}</i></b></div>`;
  const ym = dlYm(DL.date), days = [...Array(dlDaysIn(ym))].map((_, i) => `${ym}-${dlPad(i + 1)}`);
  if (DL.sec === 'trips') {
    const T = DL.cache.trips, w = b => T.filter(t => t.buyer === b).reduce((s, t) => s + dlNum(t.weight_kg), 0), n = b => T.filter(t => t.buyer === b).reduce((s, t) => s + dlNum(t.trips), 0);
    const tot = w('MKP') + w('EKP'), p = b => tot ? (w(b) / tot * 100).toFixed(2) + '%' : '-';
    return kc('#1d6bea', 'MKP', n('MKP'), `คัน · ${p('MKP')}`) + kc('#6d4fd6', 'EKP', n('EKP'), `คัน · ${p('EKP')}`) + kc('#e8700a', 'น้ำหนักรวมทั้งเดือน', dlFmt(T.reduce((s, t) => s + dlNum(t.weight_kg), 0)), 'กก.') + kc('#14935a', 'มัดรวมทั้งเดือน', dlFmt(T.reduce((s, t) => s + dlNum(t.bundles), 0)), 'มัด');
  }
  if (DL.sec === 'down') {
    const sum = m => DL.cache.log.filter(r => r.section === 'down' && r.item === m && r.value_num != null).reduce((s, r) => s + Number(r.value_num), 0);
    return kc('#1d6bea', 'C1 รวมทั้งเดือน', dlHm(sum('C1'))) + kc('#6d4fd6', 'C2 รวมทั้งเดือน', dlHm(sum('C2'))) + kc('#0f3b94', 'C3 รวมทั้งเดือน', dlHm(sum('C3'))) + kc('#14935a', 'วันที่บันทึกแล้ว', days.filter(d => dlHasData('down', d)).length, `/ ${days.length} วัน`);
  }
  const sum = s => DL.cache.log.filter(r => r.section === 'hours' && r.sub === s).reduce((a, r) => a + dlNum(r.value_num), 0);
  return kc('#1d6bea', 'ชั่วโมงทำงานรวมทั้งเดือน', dlFmt1(sum('work')), 'ชม.') + kc('#e8700a', 'OT รวมทั้งเดือน', dlFmt1(sum('ot')), 'ชม.') + kc('#14935a', 'วันที่บันทึกแล้ว', days.filter(d => dlHasData('hours', d)).length, `/ ${days.length} วัน`);
}

// ───────────────── มุมมองรายวัน ─────────────────
function dlDayHtml() {
  const ro = dlCanEdit() ? '' : ' disabled';
  if (DL.sec === 'trips') {
    const rows = dlTripsOn(DL.date);
    const list = rows.length ? rows : [{}];
    const mk = (t, i) => `<tr data-id="${t.id || ''}"><td>${i + 1}</td>
      <td><select class="dl-in" data-f="buyer"${ro}><option value="">เลือก</option>${DL_BUYERS.map(b => `<option${t.buyer === b ? ' selected' : ''}>${b}</option>`).join('')}</select></td>
      <td><input class="dl-in" data-f="trips" inputmode="numeric" value="${t.trips ?? ''}"${ro}></td>
      <td><input class="dl-in" data-f="bundles" inputmode="numeric" value="${t.bundles ?? ''}"${ro}></td>
      <td><input class="dl-in" data-f="weight_kg" inputmode="decimal" value="${t.weight_kg ?? ''}"${ro}></td>
      <td><input class="dl-in" data-f="truck" list="dlTruckList" value="${esc(t.truck || '')}"${ro}></td>
      <td>${ro ? '' : `<button type="button" class="dl-x" data-act="delrow" title="ลบแถว">${dlSvg('trash', 17)}</button>`}</td></tr>`;
    return `<div class="dl-wrap"><table class="data-table"><thead><tr><th>#</th><th>ผู้รับ</th><th>จำนวนคัน</th><th>มัด</th><th>น้ำหนัก (กก.)</th><th>ประเภทรถ</th><th class="o">ลบ</th></tr></thead><tbody id="dlTrips">${list.map(mk).join('')}</tbody></table></div>
      <datalist id="dlTruckList">${DL_TRUCKS.map(t => `<option value="${t}">`).join('')}</datalist>
      ${ro ? '' : `<div class="dl-add"><button type="button" data-act="addrow">${dlSvg('plus')}เพิ่มเที่ยว</button><span>วันเดียวมีหลายเที่ยวได้ ยอดรวมและ % คำนวณให้อัตโนมัติ</span></div>`}`;
  }
  if (DL.sec === 'down') {
    const cell = m => `<td><input class="dl-in dl-wide" data-m="${m}" value="${esc(dlTimeStr(dlGet('down', DL.date, m)))}" placeholder="${m === 'C3' ? 'เช่น ไม่ได้ผลิต' : 'เช่น 16.40'}"${ro}></td>`;
    return `<div class="dl-wrap"><table class="data-table"><thead><tr><th>เครื่อง</th>${DL_MACH.map(m => `<th>${m}</th>`).join('')}</tr></thead><tbody><tr><td><b>${dlThDate(DL.date)}</b></td>${DL_MACH.map(cell).join('')}</tr></tbody></table></div>
      <div class="dl-hint">พิมพ์เวลาแบบ 16.40 (= 16 ชม. 40 นาที) หรือพิมพ์ข้อความ เช่น "เครื่อง PM" / "ไม่ได้ผลิต" ได้ ช่องว่าง = ไม่มีข้อมูล</div>`;
  }
  const emps = DL.emps.filter(e => e.status === 'Active' || dlGet('hours', DL.date, String(e.id), 'work') || dlGet('hours', DL.date, String(e.id), 'ot'));
  const v = (e, s) => { const r = dlGet('hours', DL.date, String(e.id), s); return r && r.value_num != null ? r.value_num : ''; };
  return `<div class="dl-sub"><input class="dl-q" id="dlQ" placeholder="ค้นหาชื่อ / รหัส"><span class="dl-sp"></span>${ro ? '' : `<button type="button" data-act="all8">${dlSvg('user')}ทุกคน 8 ชม.</button>`}</div>
    <div class="dl-wrap"><table class="data-table"><thead><tr><th>#</th><th>รหัส</th><th>ชื่อ-สกุล</th><th>ทำงาน (ชม.)</th><th class="o">OT (ชม.)</th></tr></thead><tbody id="dlHours">${emps.map((e, i) => `<tr data-e="${e.id}" data-q="${esc((e.full_name + ' ' + e.emp_code).toLowerCase())}"><td>${i + 1}</td><td>${esc(e.emp_code)}</td><td class="l"><b>${esc(e.full_name)}</b></td>
      <td><input class="dl-in" data-s="work" inputmode="decimal" value="${v(e, 'work')}"${ro}></td><td><input class="dl-in" data-s="ot" inputmode="decimal" value="${v(e, 'ot')}"${ro}></td></tr>`).join('')}</tbody></table></div>
    <div class="dl-hint">รายชื่อมาจากหน้า "บริหารจัดการคลัง › พนักงาน" (เฉพาะสถานะ Active) ช่องว่าง = ไม่มีข้อมูล</div>`;
}

function dlBodyInput(e) {
  if (e.target.id === 'dlQ') {
    const q = e.target.value.trim().toLowerCase();
    document.querySelectorAll('#dlHours tr').forEach(tr => { tr.style.display = !q || tr.dataset.q.includes(q) ? '' : 'none'; });
  }
}
function dlBodyClick(e) {
  const b = e.target.closest('[data-act]'); if (!b) {
    const tr = e.target.closest('tr[data-day]'); if (tr) { dlSetDate(tr.dataset.day); DL.view = 'day'; dlRefresh(); }
    return;
  }
  const act = b.dataset.act;
  if (act === 'addrow') {
    const tb = $('dlTrips'), n = tb.rows.length + 1, first = tb.rows[0];
    const tr = first.cloneNode(true); tr.dataset.id = '';
    tr.cells[0].textContent = n; tr.querySelectorAll('input').forEach(i => { i.value = ''; }); tr.querySelectorAll('select').forEach(s => { s.value = ''; });
    tb.appendChild(tr);
  } else if (act === 'delrow') {
    const tb = $('dlTrips'), tr = b.closest('tr');
    if (tb.rows.length === 1) { tr.querySelectorAll('input').forEach(i => { i.value = ''; }); tr.querySelectorAll('select').forEach(s => { s.value = ''; }); }
    else { tr.remove(); [...tb.rows].forEach((r, i) => { r.cells[0].textContent = i + 1; }); }
  } else if (act === 'all8') {
    document.querySelectorAll('#dlHours tr').forEach(tr => { if (tr.style.display === 'none') return; const w = tr.querySelector('[data-s="work"]'); if (w && !w.value.trim()) w.value = '8'; });
  } else if (act === 'edit') { dlSetDate(b.dataset.day); DL.view = 'day'; dlRefresh(); }
}

// ───────────────── บันทึก ─────────────────
async function dlSave() {
  if (!dlCanEdit()) { dlMsg('ไม่มีสิทธิ์กรอก', true); return; }
  const date = DL.date; $('dlSave').disabled = true;
  try {
    if (DL.sec === 'trips') await dlSaveTrips(date);
    else if (DL.sec === 'down') await dlSaveDown(date);
    else await dlSaveHours(date);
    await dlLoadMonth(dlYm(date), true);
    dlMsg('บันทึกแล้ว', false);
    const keep = $('dlMsg').textContent; await dlRefresh(); dlMsg(keep, false);
  } catch (e) { dlMsg('บันทึกไม่สำเร็จ: ' + (e.message || e), true); }
  $('dlSave').disabled = false;
}
async function dlSaveTrips(date) {
  const rows = [...$('dlTrips').rows].map(tr => {
    const g = f => (tr.querySelector(`[data-f="${f}"]`) || {}).value || '';
    return { id: tr.dataset.id ? Number(tr.dataset.id) : null, buyer: g('buyer'), trips: dlNum(g('trips')), bundles: dlNum(g('bundles')), weight_kg: dlNum(g('weight_kg')), truck: g('truck').trim() || null };
  });
  const keep = rows.filter(r => r.buyer && (r.trips || r.bundles || r.weight_kg));
  if (rows.some(r => !r.buyer && (r.trips || r.bundles || r.weight_kg))) throw new Error('มีแถวที่ยังไม่ได้เลือกผู้รับ');
  const oldIds = dlTripsOn(date).map(t => t.id), keepIds = keep.filter(r => r.id).map(r => r.id);
  const del = oldIds.filter(i => !keepIds.includes(i));
  if (del.length) { const { error } = await supabase.from('daily_scrap_trips').delete().in('id', del); if (error) throw error; }
  for (const r of keep.filter(r => r.id)) { const { error } = await supabase.from('daily_scrap_trips').update({ buyer: r.buyer, trips: r.trips, bundles: r.bundles, weight_kg: r.weight_kg, truck: r.truck }).eq('id', r.id); if (error) throw error; }
  const ins = keep.filter(r => !r.id).map(r => ({ log_date: date, buyer: r.buyer, trips: r.trips, bundles: r.bundles, weight_kg: r.weight_kg, truck: r.truck }));
  if (ins.length) { const { error } = await supabase.from('daily_scrap_trips').insert(ins); if (error) throw error; }
}
async function dlUpsertLog(date, section, entries) {
  // entries: [{item, sub, num, text}] ; ว่าง = ลบ
  const up = entries.filter(e => e.num != null || e.text).map(e => ({ log_date: date, section, item: e.item, sub: e.sub || '', value_num: e.num, value_text: e.text || null, updated_at: new Date().toISOString() }));
  const del = entries.filter(e => e.num == null && !e.text);
  if (up.length) { const { error } = await supabase.from('daily_log').upsert(up, { onConflict: 'log_date,section,item,sub' }); if (error) throw error; }
  for (const e of del) { if (!dlGet(section, date, e.item, e.sub)) continue; const { error } = await supabase.from('daily_log').delete().eq('log_date', date).eq('section', section).eq('item', e.item).eq('sub', e.sub || ''); if (error) throw error; }
}
async function dlSaveDown(date) {
  const en = DL_MACH.map(m => { const p = dlParseTime(document.querySelector(`[data-m="${m}"]`).value); return { item: m, sub: '', num: p.num, text: p.text }; });
  await dlUpsertLog(date, 'down', en);
}
async function dlSaveHours(date) {
  const en = [];
  for (const tr of $('dlHours').rows) {
    for (const s of ['work', 'ot']) {
      const raw = tr.querySelector(`[data-s="${s}"]`).value.trim();
      if (raw && isNaN(Number(raw))) throw new Error(`ชั่วโมงต้องเป็นตัวเลข (${tr.cells[2].textContent})`);
      en.push({ item: tr.dataset.e, sub: s, num: raw === '' ? null : Number(raw), text: null });
    }
  }
  await dlUpsertLog(date, 'hours', en);
}

// ───────────────── มุมมองรายเดือน ─────────────────
function dlMonthModel() {
  const ym = dlYm(DL.date), n = dlDaysIn(ym), days = [...Array(n)].map((_, i) => `${ym}-${dlPad(i + 1)}`);
  if (DL.sec === 'trips') {
    const head = ['วันที่', 'MKP คัน', 'MKP มัด', 'MKP น้ำหนัก', 'EKP คัน', 'EKP มัด', 'EKP น้ำหนัก', 'ประเภทรถ'];
    const sum = [0, 0, 0, 0, 0, 0];
    const rows = days.map(d => {
      const T = dlTripsOn(d), f = (b, k) => T.filter(t => t.buyer === b).reduce((s, t) => s + dlNum(t[k]), 0);
      const v = [f('MKP', 'trips'), f('MKP', 'bundles'), f('MKP', 'weight_kg'), f('EKP', 'trips'), f('EKP', 'bundles'), f('EKP', 'weight_kg')];
      v.forEach((x, i) => { sum[i] += x; });
      return { d, cells: [...v.map(x => x ? dlFmt(x) : ''), [...new Set(T.map(t => t.truck).filter(Boolean))].join(', ')], has: T.length > 0 };
    });
    const tw = sum[2] + sum[5], pc = x => tw ? ` (${(x / tw * 100).toFixed(2)}%)` : '';
    return { head1: head, rows, total: ['รวม', ...sum.map(dlFmt), ''], extra: `MKP ${pc(sum[2])} / EKP ${pc(sum[5])}` };
  }
  if (DL.sec === 'down') {
    const tot = { C1: 0, C2: 0, C3: 0 };
    const rows = days.map(d => {
      const cells = DL_MACH.map(m => { const r = dlGet('down', d, m); if (r && r.value_num != null) tot[m] += Number(r.value_num); const t = dlTimeStr(r); return t && !r.value_text ? t + ' น.' : t; });
      return { d, cells, has: DL_MACH.some(m => dlGet('down', d, m)) };
    });
    return { head1: ['วันที่', ...DL_MACH], rows, total: ['รวม', ...DL_MACH.map(m => dlHm(tot[m]))], extra: '' };
  }
  const emps = DL.emps.filter(e => e.status === 'Active' || DL.cache.log.some(r => r.section === 'hours' && r.item === String(e.id)));
  const sums = emps.map(() => [0, 0]);
  const rows = days.map(d => {
    const cells = []; let has = false;
    emps.forEach((e, i) => ['work', 'ot'].forEach((s, j) => { const r = dlGet('hours', d, String(e.id), s); const x = r && r.value_num != null ? Number(r.value_num) : null; if (x != null) { sums[i][j] += x; has = true; } cells.push(x == null ? '' : dlFmt1(x)); }));
    return { d, cells, has };
  });
  return { head1: ['วันที่'], emps, rows, total: ['รวม', ...sums.flatMap(s => s.map(dlFmt1))], extra: '' };
}
function dlMonthHtml() {
  const M = dlMonthModel(), edit = dlCanEdit();
  let thead;
  if (DL.sec === 'hours') {
    thead = `<tr><th rowspan="2" class="dl-d">วันที่</th>${M.emps.map(e => `<th colspan="2">${esc(e.full_name)}</th>`).join('')}<th rowspan="2" class="o">จัดการ</th></tr><tr>${M.emps.map(() => '<th class="dl-h2">ทำงาน</th><th class="dl-h2">OT</th>').join('')}</tr>`;
  } else thead = `<tr>${M.head1.map(h => `<th>${h}</th>`).join('')}<th class="o">จัดการ</th></tr>`;
  const body = M.rows.map(r => `<tr data-day="${r.d}" class="${r.d === DL.date ? 'dl-sel' : ''}"><td><b>${Number(r.d.slice(8))}</b></td>${r.cells.map(c => `<td>${esc(c)}</td>`).join('')}<td><button type="button" class="dl-lnk" data-act="edit" data-day="${r.d}">${dlSvg('edit', 14)}${edit ? 'แก้ไข' : 'ดู'}</button></td></tr>`).join('');
  const tot = `<tr class="tot"><td>${M.total[0]}</td>${M.total.slice(1).map(c => `<td>${c}</td>`).join('')}<td></td></tr>`;
  return `<div class="dl-wrap"><table class="data-table dl-mt"><thead>${thead}</thead><tbody>${body}${tot}</tbody></table></div>${M.extra ? `<div class="dl-hint">สัดส่วนตามน้ำหนัก: ${M.extra}</div>` : ''}`;
}
function dlExcel() {
  const M = dlMonthModel(), aoa = [];
  if (DL.sec === 'hours') { aoa.push(['วันที่', ...M.emps.flatMap(e => [e.full_name, ''])]); aoa.push(['', ...M.emps.flatMap(() => ['ทำงาน', 'OT'])]); }
  else aoa.push(M.head1);
  M.rows.forEach(r => aoa.push([Number(r.d.slice(8)), ...r.cells]));
  aoa.push(M.total);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), DL_SECS.find(s => s.k === DL.sec).t.slice(0, 31));
  XLSX.writeFile(wb, `บันทึกประจำวัน_${DL.sec}_${dlYm(DL.date)}.xlsx`);
}

// ───────────────── กำหนดผู้กรอก (admin) ─────────────────
async function dlOpenWho() {
  const { data, error } = await supabase.from('profiles').select('id, full_name, role, can_daily').order('full_name');
  if (error) { alert('โหลดรายชื่อไม่สำเร็จ: ' + error.message + '\n(ถ้ายังไม่ได้รัน daily.sql ให้รันก่อน)'); return; }
  const ov = document.createElement('div'); ov.className = 'idle-ov';
  ov.innerHTML = `<div class="idle-md"><div class="idle-mh">กำหนดผู้กรอกข้อมูลประจำวัน<button type="button" class="x" data-x>ปิด</button></div><div class="idle-mb">
    <div class="idle-mt"><span>Admin กรอกได้อยู่แล้ว ติ๊กเพิ่มเฉพาะเจ้าหน้าที่ที่ให้กรอกได้</span></div>
    ${(data || []).map(p => { const adm = p.role === 'admin'; return `<label class="idle-pr"><input type="checkbox" data-id="${p.id}" ${adm || p.can_daily ? 'checked' : ''} ${adm ? 'disabled' : ''}><span class="bx">✓</span><span>${esc(p.full_name || p.id)}${adm ? ' · Admin' : ''}</span></label>`; }).join('')}
    </div></div>`;
  document.body.appendChild(ov);
  ov.addEventListener('click', async e => {
    if (e.target === ov || e.target.hasAttribute('data-x')) { ov.remove(); return; }
    const cb = e.target.closest('input[data-id]'); if (!cb) return;
    const { error } = await supabase.from('profiles').update({ can_daily: cb.checked }).eq('id', cb.dataset.id);
    if (error) { cb.checked = !cb.checked; alert('บันทึกไม่สำเร็จ: ' + error.message); }
  });
}
