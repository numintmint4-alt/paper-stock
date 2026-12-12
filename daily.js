// ═══════════════════════════════════════════════════════════════
//  บันทึกข้อมูลประจำวัน (คลังม้วนกระดาษ) — 9 หมวด
//  ตารางรายเดือนแสดงอย่างเดียว → กดปุ่ม "กรอกข้อมูล" เปิดหน้าต่างกรอก
//  วันที่ยังไม่มีข้อมูล: บันทึกได้เลย / วันที่บันทึกแล้ว: แก้ไข-ลบต้องใส่รหัส (ตรวจที่ฐานข้อมูล)
//  อ่านจาก daily_log / daily_scrap_trips / daily_po_lines  เขียนผ่านฟังก์ชัน daily_save_day / daily_delete_day
// ═══════════════════════════════════════════════════════════════
const DL = { inited: false, ym: '', sec: 'trips', cache: null, emps: null, msgT: 0 };
const DL_BUYERS = ['MKP', 'EKP'];
const DL_SUPS = ['MKP', 'EKP', 'SCK', 'ICP', 'PJP', 'UTP'];
const DL_TRUCKS = ['12 ล้อ', 'พ่วง', 'เทรลเลอร์'];
const dlF = (k, l, type, g) => ({ k, l, type: type || 'num', g });
const dlMany = (pre, arr, g, type) => arr.map(x => dlF(pre + x, x, type, g));
const DL_SECS = [
  { k: 'trips', t: 'ส่งเศษ', kind: 'trips' },
  { k: 'down', t: 'เวลาเสียเครื่องลูกฟูก', kind: 'grid', fields: [dlF('C1', 'C1', 'time'), dlF('C2', 'C2', 'time'), dlF('C3', 'C3', 'time')], hint: 'พิมพ์เวลาแบบ 16.40 (= 16 ชม. 40 นาที) หรือพิมพ์ข้อความ เช่น "เครื่อง PM" / "ไม่ได้ผลิต"' },
  { k: 'waste', t: 'กระดาษเสีย', kind: 'grid', fields: [dlF('w13', '1-3 ชิ้น'), dlF('w4', '4 ชิ้นขึ้นไป'), dlF('cut', 'ขาดกรอ'), dlF('crack', 'รอยสั้นบูน'), dlF('core', 'โคนแกน'), dlF('inb', 'ขาเข้า'), dlF('corep', 'โคนแกนผลิต')], hint: 'น้ำหนัก (กก.)' },
  { k: 'rewind', t: 'เบิกกรอ-รับกรอ', kind: 'grid', fields: [dlF('out_n', 'ม้วน', 'num', 'เบิกกรอ'), dlF('out_w', 'น้ำหนัก (กก.)', 'num', 'เบิกกรอ'), dlF('in_n', 'ม้วน', 'num', 'รับกรอ'), dlF('in_w', 'น้ำหนัก (กก.)', 'num', 'รับกรอ')] },
  { k: 'idle', t: 'จอดรอกระดาษ', kind: 'grid', fields: [dlF('work', 'เวลาทำงาน (นาที)'), dlF('wait', 'เวลาจอดรอ (นาที)'), dlF('mach', 'เครื่อง/กะ', 'text')],
    calc: [{ l: '%', fn: g => g('work') > 0 ? (g('wait') / g('work') * 100).toFixed(2) + '%' : '' }] },
  { k: 'conveyer', t: 'ลำเลียงราง Conveyer', kind: 'grid',
    fields: [...dlMany('full_', ['C1/1', 'C1/2', 'C2/1', 'C2/2'], 'ยอดเบิกม้วนเต็ม'), ...dlMany('part_', ['C1/1', 'C1/2', 'C2/1', 'C2/2'], 'ยอดเบิกม้วนเศษ'), ...dlMany('feed_', ['C1/1', 'C1/2', 'C2/1', 'C2/2'], 'ป้อนผ่านราง'), dlF('cnt', 'จำนวน', 'num', 'เครื่องนับ')],
    calc: ['C1/1', 'C1/2', 'C2/1', 'C2/2'].map(m => ({ l: m, g: '% การใช้ราง', fn: g => g('full_' + m) > 0 ? (g('feed_' + m) / g('full_' + m) * 100).toFixed(2) + '%' : '' })),
    hint: '% การใช้ราง = ป้อนผ่านราง ÷ ยอดเบิกม้วนเต็ม (คำนวณให้อัตโนมัติ)' },
  { k: 'fuel', t: 'เชื้อเพลิง', kind: 'grid',
    fields: [...dlMany('d', ['11', '14', '15', '2541', '2555', '5155', '5156', '21', '22', '23', '24', 'N3'], 'ดีเซล'), ...dlMany('b', ['16', '17', '18'], 'เบนซิน'), ...dlMany('g', ['16', '17', '18'], 'เบนซิน/แก๊ส')], hint: 'จำนวนลิตร แยกตามรหัสรถ' },
  { k: 'receive', t: 'Receive เที่ยวรถ', kind: 'grid', po: true, fields: DL_SUPS.map(s => dlF(s, s)),
    calc: [{ l: 'รวม', fn: g => { const t = DL_SUPS.reduce((a, s) => a + g(s), 0); return t ? dlFmtN(t) : ''; } }], hint: 'จำนวนคัน แยกตามผู้ขาย' },
  { k: 'hours', t: 'ชั่วโมงทำงาน', kind: 'hours' }
];
const DL_TH_M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const DL_ERR = {
  PIN_REQUIRED: 'ต้องใส่รหัสแก้ไข', PIN_WRONG: 'รหัสไม่ถูกต้อง ลองอีกครั้ง', PIN_LOCKED: 'ใส่รหัสผิดหลายครั้ง ถูกล็อกชั่วคราว 10 นาที',
  PIN_NOT_SET: 'ยังไม่ได้ตั้งรหัสแก้ไข ให้ admin ตั้งรหัสก่อน (ปุ่ม "ตั้งรหัสแก้ไข")', NO_PERMISSION: 'ไม่มีสิทธิ์กรอกข้อมูล', PIN_TOO_SHORT: 'รหัสต้องมีอย่างน้อย 4 ตัว', BAD_SECTION: 'ไม่รู้จักหมวดนี้'
};

const dlIc = {
  prev: '<path d="M15 5l-7 7 7 7"/>', save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>', user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-4 3.5-6 7-6s6.2 2 7 6"/>',
  key: '<circle cx="8" cy="14" r="3.5"/><path d="M10.5 11.5L19 3M15 7l3 3"/>'
};
function dlSvg(n, s) { s = s || 16; return `<svg class="dl-ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${dlIc[n]}</svg>`; }

const dlPad = n => String(n).padStart(2, '0');
const dlNum = v => { const n = Number(v); return isNaN(n) ? 0 : n; };
function dlFmtN(n) { return (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
const dlCanEdit = () => (typeof isAdmin === 'function' && isAdmin()) || !!(currentProfile && currentProfile.can_daily);
function dlThDate(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${Number(y) + 543}`; }
function dlDaysIn(ym) { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); }
function dlNowYm() { const d = new Date(); return `${d.getFullYear()}-${dlPad(d.getMonth() + 1)}`; }
const dlSec = k => DL_SECS.find(s => s.k === k);
const dlDays = () => [...Array(dlDaysIn(DL.ym))].map((_, i) => `${DL.ym}-${dlPad(i + 1)}`);

function dlParseTime(s) {
  s = String(s || '').trim();
  if (!s) return { num: null, text: null };
  const m = /^(\d{1,2})[.:](\d{1,2})$/.exec(s);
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
async function dlLoadMonth() {
  const ym = DL.ym, a = ym + '-01', b = `${ym}-${dlPad(dlDaysIn(ym))}`;
  const [log, trips, po] = await Promise.all([
    fetchAllRows(() => supabase.from('daily_log').select('id, log_date, section, item, sub, value_num, value_text').gte('log_date', a).lte('log_date', b).order('id')),
    fetchAllRows(() => supabase.from('daily_scrap_trips').select('id, log_date, buyer, trips, bundles, weight_kg, truck').gte('log_date', a).lte('log_date', b).order('id')),
    fetchAllRows(() => supabase.from('daily_po_lines').select('id, log_date, kind, po_no, sup, qty').gte('log_date', a).lte('log_date', b).order('id'))
  ]);
  const idx = {};
  log.forEach(r => { idx[`${r.log_date}|${r.section}|${r.item}|${r.sub}`] = r; });
  DL.cache = { log, trips, po, idx };
}
const dlGet = (sec, date, item, sub) => DL.cache.idx[`${date}|${sec}|${item}|${sub || ''}`];
const dlTripsOn = d => DL.cache.trips.filter(t => t.log_date === d);
const dlPoOn = d => DL.cache.po.filter(t => t.log_date === d);
function dlHasDay(sec, d) {
  if (sec === 'trips') return dlTripsOn(d).length > 0;
  if (sec === 'receive' && dlPoOn(d).length) return true;
  return DL.cache.log.some(r => r.log_date === d && r.section === sec);
}

// ───────────────── เริ่มต้น ─────────────────
async function initDailyTab() {
  if (!DL.inited) {
    DL.inited = true; DL.ym = dlNowYm();
    $('dlMonth').addEventListener('change', () => { DL.ym = $('dlMonth').value; dlRefresh(); });
    $('dlTabs').addEventListener('click', e => { const k = e.target.closest('[data-k]'); if (k) { DL.sec = k.dataset.k; dlRefresh(); } });
    $('dlBody').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) dlBodyAct(b.dataset.act, b.dataset.day); });
    $('dlExcel').addEventListener('click', dlExcel);
    $('dlWho').addEventListener('click', dlOpenWho);
    $('dlPinBtn').addEventListener('click', dlOpenSetPin);
    $('dlTabs').innerHTML = DL_SECS.map(s => `<span class="sub-tab dl-t" data-k="${s.k}">${s.t}</span>`).join('');
  }
  dlRefresh();
}
async function dlRefresh() {
  const isAd = typeof isAdmin === 'function' && isAdmin();
  $('dlWho').classList.toggle('hidden', !isAd); $('dlPinBtn').classList.toggle('hidden', !isAd);
  $('dlRoleNote').textContent = dlCanEdit() ? '' : 'คุณดูข้อมูลได้อย่างเดียว (ขอสิทธิ์กรอกจาก admin)';
  $('dlTabs').querySelectorAll('.dl-t').forEach(t => t.classList.toggle('active', t.dataset.k === DL.sec));
  $('dlBody').innerHTML = '<div class="dl-empty">กำลังโหลด...</div>';
  try { if (DL.sec === 'hours') await dlLoadEmps(); await dlLoadMonth(); }
  catch (e) { $('dlBody').innerHTML = `<div class="dl-empty">โหลดข้อมูลไม่สำเร็จ: ${esc(e.message || e)}<br><small>ถ้าเพิ่งเริ่มใช้งาน ให้รัน daily.sql และ daily2.sql ใน Supabase ก่อน</small></div>`; return; }
  dlFillMonths();
  const done = dlDays().filter(d => dlHasDay(DL.sec, d)).length;
  $('dlInfo').textContent = `${DL_TH_M[Number(DL.ym.slice(5)) - 1]} ${Number(DL.ym.slice(0, 4)) + 543}`;
  $('dlDone').textContent = `บันทึกแล้ว ${done}/${dlDaysIn(DL.ym)} วัน`;
  const M = dlModel();
  $('dlKpi').innerHTML = M.kpi.map(([c, l, v, u]) => `<div class="dl-kc" style="--c:${c}"><small>${l}</small><b>${v}<i>${u || ''}</i></b></div>`).join('');
  $('dlBody').innerHTML = dlTableHtml(M) + (DL.sec === 'receive' ? dlPoTableHtml() : '');
}
window.dailyChipText = () => { const el = $('dlInfo'); return el ? el.textContent : ''; };
function dlFillMonths() {
  const sel = $('dlMonth'), now = new Date(), opts = [];
  for (let i = 0; i < 30; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); opts.push(`${d.getFullYear()}-${dlPad(d.getMonth() + 1)}`); }
  if (!opts.includes(DL.ym)) opts.push(DL.ym);
  sel.innerHTML = opts.map(v => `<option value="${v}">${DL_TH_M[Number(v.slice(5)) - 1]} ${Number(v.slice(0, 4)) + 543}</option>`).join('');
  sel.value = DL.ym;
}

// ───────────────── โมเดลตารางรายเดือน ─────────────────
function dlModel() {
  const days = dlDays(), sec = dlSec(DL.sec), kc = (c, l, v, u) => [c, l, v, u];
  const daysDone = days.filter(d => dlHasDay(sec.k, d)).length;
  if (sec.kind === 'trips') {
    const T = DL.cache.trips, f = (b, k, d) => T.filter(t => t.buyer === b && (!d || t.log_date === d)).reduce((s, t) => s + dlNum(t[k]), 0);
    const sum = [0, 0, 0, 0, 0, 0];
    const rows = days.map(d => {
      const v = [f('MKP', 'trips', d), f('MKP', 'bundles', d), f('MKP', 'weight_kg', d), f('EKP', 'trips', d), f('EKP', 'bundles', d), f('EKP', 'weight_kg', d)];
      v.forEach((x, i) => { sum[i] += x; });
      return { d, cells: [...v.map(x => x ? dlFmtN(x) : ''), [...new Set(dlTripsOn(d).map(t => t.truck).filter(Boolean))].join(', ')] };
    });
    const tw = sum[2] + sum[5], p = x => tw ? (x / tw * 100).toFixed(2) + '%' : '-';
    return { head: [[['วันที่', 1, 2], ['MKP', 3, 1], ['EKP', 3, 1], ['ประเภทรถ', 1, 2]], ['คัน', 'มัด', 'น้ำหนัก', 'คัน', 'มัด', 'น้ำหนัก'].map(x => [x, 1, 1])], rows, total: ['รวม', ...sum.map(dlFmtN), ''],
      kpi: [kc('#1d6bea', 'MKP', dlFmtN(sum[0]), `คัน · ${p(sum[2])}`), kc('#6d4fd6', 'EKP', dlFmtN(sum[3]), `คัน · ${p(sum[5])}`), kc('#e8700a', 'น้ำหนักรวม', dlFmtN(sum[2] + sum[5]), 'กก.'), kc('#14935a', 'มัดรวม', dlFmtN(sum[1] + sum[4]), 'มัด')] };
  }
  if (sec.kind === 'hours') {
    const emps = DL.emps.filter(e => e.status === 'Active' || DL.cache.log.some(r => r.section === 'hours' && r.item === String(e.id)));
    const sums = emps.map(() => [0, 0]);
    const rows = days.map(d => {
      const cells = [];
      emps.forEach((e, i) => ['work', 'ot'].forEach((s, j) => { const r = dlGet('hours', d, String(e.id), s); const x = r && r.value_num != null ? Number(r.value_num) : null; if (x != null) sums[i][j] += x; cells.push(x == null ? '' : dlFmtN(x)); }));
      return { d, cells };
    });
    const w = sums.reduce((a, s) => a + s[0], 0), o = sums.reduce((a, s) => a + s[1], 0);
    return { head: [[['วันที่', 1, 2], ...emps.map(e => [e.full_name, 2, 1])], emps.flatMap(() => [['ทำงาน', 1, 1], ['OT', 1, 1]])], rows, total: ['รวม', ...sums.flatMap(s => s.map(dlFmtN))],
      kpi: [kc('#1d6bea', 'ชั่วโมงทำงานรวม', dlFmtN(w), 'ชม.'), kc('#e8700a', 'OT รวม', dlFmtN(o), 'ชม.'), kc('#6d4fd6', 'พนักงานในตาราง', emps.length, 'คน'), kc('#14935a', 'วันที่บันทึกแล้ว', daysDone, `/ ${days.length} วัน`)] };
  }
  // grid
  const F = sec.fields, calc = sec.calc || [], sums = {}, tsum = {};
  F.forEach(f => { sums[f.k] = 0; });
  const rows = days.map(d => {
    const g = k => { const r = dlGet(sec.k, d, k); return r && r.value_num != null ? Number(r.value_num) : 0; };
    const cells = F.map(f => {
      const r = dlGet(sec.k, d, f.k);
      if (f.type === 'time') { if (r && r.value_num != null) sums[f.k] += Number(r.value_num); const t = dlTimeStr(r); return t && !r.value_text ? t + ' น.' : t; }
      if (f.type === 'text') return r && r.value_text ? r.value_text : '';
      if (r && r.value_num != null) { sums[f.k] += Number(r.value_num); return dlFmtN(Number(r.value_num)); } return '';
    });
    calc.forEach(c => cells.push(dlHasDay(sec.k, d) ? c.fn(g) : ''));
    return { d, cells };
  });
  const gs = k => sums[k] || 0;
  const tcells = F.map(f => f.type === 'text' ? '' : f.type === 'time' ? dlHm(sums[f.k]) : dlFmtN(sums[f.k]));
  calc.forEach(c => tcells.push(c.fn(gs)));
  // หัวตาราง (แถวกลุ่ม + แถวช่อง)
  const cols = [...F.map(f => ({ l: f.l, g: f.g })), ...calc.map(c => ({ l: c.l, g: c.g }))];
  let head;
  if (cols.some(c => c.g)) {
    const r1 = [['วันที่', 1, 2]], r2 = []; let i = 0;
    while (i < cols.length) { const g = cols[i].g; if (!g) { r1.push([cols[i].l, 1, 2]); i++; continue; } let j = i; while (j < cols.length && cols[j].g === g) j++; r1.push([g, j - i, 1]); for (let x = i; x < j; x++) r2.push([cols[x].l, 1, 1]); i = j; }
    head = [r1, r2];
  } else head = [[['วันที่', 1, 1], ...cols.map(c => [c.l, 1, 1])]];
  return { head, rows, total: ['รวม', ...tcells], kpi: dlGridKpi(sec, sums, gs, daysDone, days.length) };
}
function dlGridKpi(sec, sums, gs, done, nd) {
  const kc = (c, l, v, u) => [c, l, v, u], dn = kc('#14935a', 'วันที่บันทึกแล้ว', done, `/ ${nd} วัน`), sm = ks => ks.reduce((a, k) => a + gs(k), 0);
  const all = pre => sec.fields.filter(f => f.k.startsWith(pre)).map(f => f.k);
  switch (sec.k) {
    case 'down': return [kc('#1d6bea', 'C1 รวม', dlHm(gs('C1'))), kc('#6d4fd6', 'C2 รวม', dlHm(gs('C2'))), kc('#0f3b94', 'C3 รวม', dlHm(gs('C3'))), dn];
    case 'waste': return [kc('#e8700a', 'น้ำหนักรวมทั้งหมด', dlFmtN(sm(sec.fields.map(f => f.k))), 'กก.'), kc('#1d6bea', '1-3 ชิ้น', dlFmtN(gs('w13')), 'กก.'), kc('#6d4fd6', 'ขาดกรอ', dlFmtN(gs('cut')), 'กก.'), dn];
    case 'rewind': return [kc('#1d6bea', 'เบิกกรอ', dlFmtN(gs('out_n')), 'ม้วน'), kc('#0f3b94', 'น้ำหนักเบิกกรอ', dlFmtN(gs('out_w')), 'กก.'), kc('#6d4fd6', 'รับกรอ', dlFmtN(gs('in_n')), 'ม้วน'), kc('#e8700a', 'น้ำหนักรับกรอ', dlFmtN(gs('in_w')), 'กก.')];
    case 'idle': return [kc('#1d6bea', 'เวลาทำงานรวม', dlFmtN(gs('work') / 60), 'ชม.'), kc('#e8700a', 'เวลาจอดรอรวม', dlFmtN(gs('wait')), 'นาที'), kc('#6d4fd6', '% จอดรอ', gs('work') ? (gs('wait') / gs('work') * 100).toFixed(2) : '-', '%'), dn];
    case 'conveyer': { const full = sm(all('full_')), feed = sm(all('feed_')); return [kc('#1d6bea', 'ยอดเบิกม้วนเต็ม', dlFmtN(full), 'ม้วน'), kc('#6d4fd6', 'ป้อนผ่านราง', dlFmtN(feed), 'ม้วน'), kc('#e8700a', '% การใช้ราง', full ? (feed / full * 100).toFixed(2) : '-', '%'), kc('#0f3b94', 'เครื่องนับจำนวน', dlFmtN(gs('cnt')), 'ม้วน')]; }
    case 'fuel': return [kc('#1d6bea', 'ดีเซล', dlFmtN(sm(all('d'))), 'ลิตร'), kc('#6d4fd6', 'เบนซิน', dlFmtN(sm(all('b'))), 'ลิตร'), kc('#e8700a', 'เบนซิน/แก๊ส', dlFmtN(sm(all('g'))), 'ลิตร'), dn];
    default: { const t = sm(DL_SUPS); return [kc('#1d6bea', 'MKP', dlFmtN(gs('MKP')), 'คัน'), kc('#6d4fd6', 'EKP', dlFmtN(gs('EKP')), 'คัน'), kc('#e8700a', 'รวมทุกผู้ขาย', dlFmtN(t), 'คัน'), dn]; }
  }
}
function dlActCell(d) {
  if (!dlCanEdit()) return '<td>-</td>';
  return dlHasDay(DL.sec, d)
    ? `<td><button type="button" class="dl-b lock" data-act="edit" data-day="${d}">${dlSvg('lock', 14)}แก้ไข</button></td>`
    : `<td><button type="button" class="dl-b fill" data-act="fill" data-day="${d}">${dlSvg('plus', 14)}กรอกข้อมูล</button></td>`;
}
function dlTableHtml(M) {
  const th = ([t, cs, rs]) => `<th${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${esc(t)}</th>`;
  const head = M.head.map((r, i) => `<tr${i === 1 ? ' class="dl-r2"' : ''}>${r.map(th).join('')}${i === 0 ? `<th rowspan="${M.head.length}" class="o">กรอกข้อมูล</th>` : ''}</tr>`).join('');
  const body = M.rows.map(r => `<tr><td><b>${Number(r.d.slice(8))}</b></td>${r.cells.map(c => `<td>${esc(c)}</td>`).join('')}${dlActCell(r.d)}</tr>`).join('');
  return `<div class="dl-wrap"><table class="data-table dl-mt"><thead>${head}</thead><tbody>${body}<tr class="tot">${M.total.map(c => `<td>${esc(c)}</td>`).join('')}<td></td></tr></tbody></table></div>${dlSec(DL.sec).hint ? `<div class="dl-hint">${esc(dlSec(DL.sec).hint)}</div>` : ''}`;
}
const DL_KIND = { recv: 'Receive เที่ยวรถ', pending: 'PO ค้างส่ง', closed: 'PO ตัดจบ' };
function dlPoTableHtml() {
  const rows = [...DL.cache.po].sort((a, b) => a.log_date.localeCompare(b.log_date) || a.id - b.id);
  return `<h4 class="dl-h4">รายการ PO ประจำเดือน</h4><div class="dl-wrap dl-wrap2"><table class="data-table"><thead><tr><th>วันที่</th><th>ประเภท</th><th>PO</th><th>SUP</th><th>จำนวน</th></tr></thead><tbody>${rows.length ? rows.map(r => `<tr><td>${Number(r.log_date.slice(8))}</td><td>${DL_KIND[r.kind] || r.kind}</td><td>${esc(r.po_no || '')}</td><td>${esc(r.sup || '')}</td><td>${r.qty == null ? '' : dlFmtN(Number(r.qty))}</td></tr>`).join('') : '<tr><td colspan="5" class="dl-empty">ยังไม่มีรายการ</td></tr>'}</tbody></table></div>`;
}

// ───────────────── หน้าต่าง / รหัส ─────────────────
function dlOverlay(html, w) {
  const ov = document.createElement('div'); ov.className = 'dl-ov';
  ov.innerHTML = `<div class="dl-md" style="width:${w || 640}px">${html}</div>`;
  document.body.appendChild(ov); return ov;
}
function dlBodyAct(act, day) {
  if (act === 'fill') dlOpenEntry(day, null);
  else if (act === 'edit') dlAskPin(day);
}
function dlAskPin(day) {
  const ov = dlOverlay(`<div class="dl-mh">ใส่รหัสเพื่อแก้ไขข้อมูล</div><div class="dl-mb" style="text-align:center"><div class="dl-sub">วันที่ ${dlThDate(day)} · ${esc(dlSec(DL.sec).t)} มีข้อมูลบันทึกไว้แล้ว</div>
    <input type="password" id="dlPinIn" class="dl-pin" inputmode="numeric" autocomplete="off" maxlength="20"><div id="dlPinErr" class="dl-perr"></div></div>
    <div class="dl-mf"><button type="button" data-x>ยกเลิก</button><button type="button" class="primary" id="dlPinOk">ยืนยัน</button></div>`, 420);
  const inp = ov.querySelector('#dlPinIn'), err = ov.querySelector('#dlPinErr'); inp.focus();
  const go = async () => {
    const pin = inp.value; if (!pin) { err.textContent = DL_ERR.PIN_REQUIRED; return; }
    ov.querySelector('#dlPinOk').disabled = true;
    const { data, error } = await supabase.rpc('daily_check_pin', { p_pin: pin });
    ov.querySelector('#dlPinOk').disabled = false;
    if (error) { err.textContent = 'ตรวจรหัสไม่สำเร็จ: ' + error.message + ' (ถ้ายังไม่ได้รัน daily2.sql ให้รันก่อน)'; return; }
    if (data !== 'OK') { err.textContent = DL_ERR[data] || data; inp.value = ''; inp.focus(); return; }
    ov.remove(); dlOpenEntry(day, pin);
  };
  ov.addEventListener('click', e => { if (e.target === ov || e.target.hasAttribute('data-x')) ov.remove(); });
  ov.querySelector('#dlPinOk').addEventListener('click', go);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
}

function dlFieldInput(f, val) {
  return `<label class="dl-fl"><span>${esc(f.l)}</span><input class="dl-in" data-k="${esc(f.k)}" value="${esc(val)}" ${f.type === 'num' ? 'inputmode="decimal"' : ''} placeholder="${f.type === 'time' ? 'เช่น 16.40' : ''}"></label>`;
}
async function dlOpenEntry(day, pin) {
  const sec = dlSec(DL.sec), editing = pin != null, ro = '';
  let body = '';
  if (sec.kind === 'grid') {
    const groups = []; sec.fields.forEach(f => { const g = f.g || ''; let o = groups.find(x => x.g === g); if (!o) { o = { g, fs: [] }; groups.push(o); } o.fs.push(f); });
    body = groups.map(o => `${o.g ? `<div class="dl-gh">${esc(o.g)}</div>` : ''}<div class="dl-fg">${o.fs.map(f => {
      const r = dlGet(sec.k, day, f.k); const v = f.type === 'time' ? dlTimeStr(r) : f.type === 'text' ? (r && r.value_text) || '' : (r && r.value_num != null ? r.value_num : '');
      return dlFieldInput(f, v);
    }).join('')}</div>`).join('');
    if (sec.hint) body += `<div class="dl-hint">${esc(sec.hint)}</div>`;
    if (sec.po) {
      const po = dlPoOn(day);
      body += ['recv', 'pending', 'closed'].map(k => `<div class="dl-gh">${DL_KIND[k]} <button type="button" class="dl-mini" data-addpo="${k}">${dlSvg('plus', 13)}เพิ่ม</button></div><table class="data-table dl-pot" data-kind="${k}"><thead><tr><th>PO</th><th>SUP</th>${k === 'recv' ? '' : '<th>จำนวน</th>'}<th></th></tr></thead><tbody>${po.filter(p => p.kind === k).map(p => dlPoRow(k, p)).join('')}</tbody></table>`).join('');
    }
  } else if (sec.kind === 'trips') {
    const rows = dlTripsOn(day); body = `<table class="data-table"><thead><tr><th>#</th><th>ผู้รับ</th><th>จำนวนคัน</th><th>มัด</th><th>น้ำหนัก (กก.)</th><th>ประเภทรถ</th><th></th></tr></thead><tbody id="dlTrips">${(rows.length ? rows : [{}]).map(dlTripRow).join('')}</tbody></table>
      <div class="dl-add"><button type="button" data-addtrip>${dlSvg('plus')}เพิ่มเที่ยว</button><span>วันเดียวมีหลายเที่ยวได้</span></div><datalist id="dlTruckList">${DL_TRUCKS.map(t => `<option value="${t}">`).join('')}</datalist>`;
  } else {
    await dlLoadEmps();
    const emps = DL.emps.filter(e => e.status === 'Active' || dlGet('hours', day, String(e.id), 'work') || dlGet('hours', day, String(e.id), 'ot'));
    const v = (e, s) => { const r = dlGet('hours', day, String(e.id), s); return r && r.value_num != null ? r.value_num : ''; };
    body = `<div class="dl-sub2"><input class="dl-q" id="dlQ" placeholder="ค้นหาชื่อ / รหัส"><span class="dl-sp"></span><button type="button" data-all8>${dlSvg('user')}ทุกคน 8 ชม.</button></div>
      <table class="data-table"><thead><tr><th>#</th><th>รหัส</th><th>ชื่อ-สกุล</th><th>ทำงาน (ชม.)</th><th class="o">OT (ชม.)</th></tr></thead><tbody id="dlHours">${emps.map((e, i) => `<tr data-e="${e.id}" data-q="${esc((e.full_name + ' ' + e.emp_code).toLowerCase())}"><td>${i + 1}</td><td>${esc(e.emp_code)}</td><td class="l"><b>${esc(e.full_name)}</b></td><td><input class="dl-in" data-s="work" inputmode="decimal" value="${v(e, 'work')}"></td><td><input class="dl-in" data-s="ot" inputmode="decimal" value="${v(e, 'ot')}"></td></tr>`).join('')}</tbody></table>`;
  }
  const wide = sec.kind === 'grid' && sec.fields.length > 8 ? 980 : sec.kind === 'grid' ? 760 : 860;
  const ov = dlOverlay(`<div class="dl-mh">${editing ? 'แก้ไขข้อมูล' : 'กรอกข้อมูล'} · ${esc(sec.t)} · ${dlThDate(day)}</div><div class="dl-mb">${body}<div id="dlErr" class="dl-perr" style="text-align:left"></div></div>
    <div class="dl-mf">${editing ? `<button type="button" class="dl-del" data-del>${dlSvg('trash')}ลบข้อมูลวันนี้</button>` : ''}<span class="dl-sp"></span><button type="button" data-x>ยกเลิก</button><button type="button" class="primary" data-save>${dlSvg('save')}บันทึก</button></div>`, wide);
  const err = m => { ov.querySelector('#dlErr').textContent = m; };
  ov.addEventListener('input', e => { if (e.target.id === 'dlQ') { const q = e.target.value.trim().toLowerCase(); ov.querySelectorAll('#dlHours tr').forEach(tr => { tr.style.display = !q || tr.dataset.q.includes(q) ? '' : 'none'; }); } });
  ov.addEventListener('click', async e => {
    if (e.target === ov) return;                       // คลิกพื้นหลังไม่ปิด (กันกรอกค้างหาย)
    const t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-x')) ov.remove();
    else if (t.dataset.addtrip !== undefined) { const tb = ov.querySelector('#dlTrips'); tb.insertAdjacentHTML('beforeend', dlTripRow({}, tb.rows.length)); }
    else if (t.dataset.deltrip !== undefined) { const tb = ov.querySelector('#dlTrips'), tr = t.closest('tr'); if (tb.rows.length === 1) tr.querySelectorAll('input,select').forEach(i => { i.value = ''; }); else { tr.remove(); [...tb.rows].forEach((r, i) => { r.cells[0].textContent = i + 1; }); } }
    else if (t.dataset.addpo) { const tb = ov.querySelector(`.dl-pot[data-kind="${t.dataset.addpo}"] tbody`); tb.insertAdjacentHTML('beforeend', dlPoRow(t.dataset.addpo, {})); }
    else if (t.dataset.delpo !== undefined) t.closest('tr').remove();
    else if (t.dataset.all8 !== undefined) ov.querySelectorAll('#dlHours tr').forEach(tr => { if (tr.style.display === 'none') return; const w = tr.querySelector('[data-s="work"]'); if (w && !w.value.trim()) w.value = '8'; });
    else if (t.dataset.save !== undefined) {
      let pay; try { pay = dlCollect(ov, sec); } catch (x) { err(x.message); return; }
      if (pay.empty) { err('ยังไม่ได้กรอกข้อมูล'); return; }
      t.disabled = true; err('');
      const { data, error } = await supabase.rpc('daily_save_day', { p_date: day, p_section: sec.k, p_log: pay.log, p_trips: pay.trips, p_po: pay.po, p_pin: pin });
      t.disabled = false;
      if (error) { err('บันทึกไม่สำเร็จ: ' + error.message + ' (ถ้ายังไม่ได้รัน daily2.sql ให้รันก่อน)'); return; }
      if (data !== 'OK') { err(data === 'PIN_REQUIRED' ? 'วันนี้มีข้อมูลบันทึกไว้แล้ว (อาจมีคนบันทึกไปก่อน) ให้ปิดหน้าต่างนี้แล้วกด "แก้ไข" ใส่รหัสใหม่' : (DL_ERR[data] || data)); return; }
      ov.remove(); await dlRefresh(); dlMsg('บันทึกแล้ว', false);
    } else if (t.dataset.del !== undefined) {
      if (!confirm(`ลบข้อมูล "${sec.t}" ของวันที่ ${dlThDate(day)} ทั้งหมด ?`)) return;
      const { data, error } = await supabase.rpc('daily_delete_day', { p_date: day, p_section: sec.k, p_pin: pin });
      if (error) { err('ลบไม่สำเร็จ: ' + error.message); return; }
      if (data !== 'OK') { err(DL_ERR[data] || data); return; }
      ov.remove(); await dlRefresh(); dlMsg('ลบข้อมูลแล้ว', false);
    }
  });
}
function dlTripRow(t, i) {
  const n = i == null ? 0 : i;
  return `<tr><td>${n + 1}</td><td><select class="dl-in" data-f="buyer"><option value="">เลือก</option>${DL_BUYERS.map(b => `<option${t.buyer === b ? ' selected' : ''}>${b}</option>`).join('')}</select></td>
    <td><input class="dl-in" data-f="trips" inputmode="numeric" value="${t.trips ?? ''}"></td><td><input class="dl-in" data-f="bundles" inputmode="numeric" value="${t.bundles ?? ''}"></td>
    <td><input class="dl-in" data-f="weight_kg" inputmode="decimal" value="${t.weight_kg ?? ''}"></td><td><input class="dl-in" data-f="truck" list="dlTruckList" value="${esc(t.truck || '')}"></td>
    <td><button type="button" class="dl-x" data-deltrip title="ลบแถว">${dlSvg('trash', 17)}</button></td></tr>`;
}
function dlPoRow(kind, p) {
  return `<tr><td><input class="dl-in" data-f="po_no" value="${esc(p.po_no || '')}"></td><td><select class="dl-in" data-f="sup"><option value="">เลือก</option>${DL_SUPS.map(s => `<option${p.sup === s ? ' selected' : ''}>${s}</option>`).join('')}</select></td>${kind === 'recv' ? '' : `<td><input class="dl-in" data-f="qty" inputmode="decimal" value="${p.qty ?? ''}"></td>`}<td><button type="button" class="dl-x" data-delpo title="ลบแถว">${dlSvg('trash', 17)}</button></td></tr>`;
}
// รวบรวมค่าจากหน้าต่างกรอก
function dlCollect(ov, sec) {
  const log = [], trips = [], po = [];
  const chkNum = (raw, label) => { raw = String(raw).trim(); if (raw === '') return null; const n = Number(raw.replace(/,/g, '')); if (isNaN(n)) throw new Error(`"${label}" ต้องเป็นตัวเลข`); return n; };
  if (sec.kind === 'grid') {
    sec.fields.forEach(f => {
      const raw = ov.querySelector(`.dl-in[data-k="${f.k}"]`).value;
      if (f.type === 'time') { const p = dlParseTime(raw); log.push({ item: f.k, sub: '', num: p.num, text: p.text }); }
      else if (f.type === 'text') log.push({ item: f.k, sub: '', num: null, text: raw.trim() || null });
      else log.push({ item: f.k, sub: '', num: chkNum(raw, f.g ? `${f.g} ${f.l}` : f.l), text: null });
    });
    if (sec.po) ov.querySelectorAll('.dl-pot').forEach(tb => [...tb.tBodies[0].rows].forEach(tr => {
      const g = f => { const el = tr.querySelector(`[data-f="${f}"]`); return el ? el.value.trim() : ''; };
      if (g('po_no') || g('sup') || g('qty')) po.push({ kind: tb.dataset.kind, po_no: g('po_no'), sup: g('sup'), qty: g('qty') === '' ? null : chkNum(g('qty'), 'จำนวน PO') });
    }));
    return { log: log.filter(x => x.num != null || x.text), trips: [], po, empty: !log.some(x => x.num != null || x.text) && !po.length };
  }
  if (sec.kind === 'trips') {
    [...ov.querySelector('#dlTrips').rows].forEach(tr => {
      const g = f => tr.querySelector(`[data-f="${f}"]`).value.trim();
      const r = { buyer: g('buyer'), trips: chkNum(g('trips'), 'จำนวนคัน') || 0, bundles: chkNum(g('bundles'), 'มัด') || 0, weight_kg: chkNum(g('weight_kg'), 'น้ำหนัก') || 0, truck: g('truck') };
      if (!r.buyer && (r.trips || r.bundles || r.weight_kg)) throw new Error('มีแถวที่ยังไม่ได้เลือกผู้รับ');
      if (r.buyer) trips.push(r);
    });
    return { log: [], trips, po: [], empty: !trips.length };
  }
  [...ov.querySelector('#dlHours').rows].forEach(tr => ['work', 'ot'].forEach(s => {
    const n = chkNum(tr.querySelector(`[data-s="${s}"]`).value, `ชั่วโมง (${tr.cells[2].textContent})`);
    if (n != null) log.push({ item: tr.dataset.e, sub: s, num: n, text: null });
  }));
  return { log, trips: [], po: [], empty: !log.length };
}

// ───────────────── Excel ─────────────────
function dlHeadAoa(head, n) {
  const rows = head.map(() => Array(n).fill('')), occ = head.map(() => Array(n).fill(false));
  head.forEach((r, ri) => { let c = 0; r.forEach(([t, cs, rs]) => { while (occ[ri][c]) c++; rows[ri][c] = t; for (let a = 0; a < (rs || 1); a++) for (let b = 0; b < cs; b++) occ[ri + a][c + b] = true; c += cs; }); });
  return rows;
}
function dlExcel() {
  const M = dlModel(), aoa = dlHeadAoa(M.head, M.total.length);
  M.rows.forEach(r => aoa.push([Number(r.d.slice(8)), ...r.cells]));
  aoa.push(M.total);
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), dlSec(DL.sec).t.slice(0, 31));
  if (DL.sec === 'receive') XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['วันที่', 'ประเภท', 'PO', 'SUP', 'จำนวน'], ...DL.cache.po.map(r => [Number(r.log_date.slice(8)), DL_KIND[r.kind], r.po_no, r.sup, r.qty])]), 'รายการ PO');
  XLSX.writeFile(wb, `บันทึกประจำวัน_${DL.sec}_${DL.ym}.xlsx`);
}

// ───────────────── admin: ตั้งรหัส / กำหนดผู้กรอก ─────────────────
function dlOpenSetPin() {
  const ov = dlOverlay(`<div class="dl-mh">ตั้งรหัสแก้ไขข้อมูลประจำวัน</div><div class="dl-mb"><div class="dl-sub" style="text-align:left">รหัสกลาง 1 รหัส ใช้ร่วมกันทุกคนที่แก้ไข/ลบข้อมูลที่บันทึกไปแล้ว (อย่างน้อย 4 ตัว) ตั้งใหม่แล้วรหัสเก่าใช้ไม่ได้</div>
    <label class="dl-fl"><span>รหัสใหม่</span><input type="password" class="dl-in" id="dlPin1" autocomplete="new-password"></label>
    <label class="dl-fl"><span>ยืนยันรหัสใหม่</span><input type="password" class="dl-in" id="dlPin2" autocomplete="new-password"></label><div id="dlPinErr" class="dl-perr" style="text-align:left"></div></div>
    <div class="dl-mf"><span class="dl-sp"></span><button type="button" data-x>ยกเลิก</button><button type="button" class="primary" id="dlPinSave">บันทึกรหัส</button></div>`, 460);
  const err = ov.querySelector('#dlPinErr');
  ov.addEventListener('click', async e => {
    if (e.target === ov || e.target.hasAttribute('data-x')) { ov.remove(); return; }
    if (e.target.id === 'dlPinSave') {
      const a = ov.querySelector('#dlPin1').value, b = ov.querySelector('#dlPin2').value;
      if (a.length < 4) { err.textContent = DL_ERR.PIN_TOO_SHORT; return; }
      if (a !== b) { err.textContent = 'รหัสสองช่องไม่ตรงกัน'; return; }
      const { data, error } = await supabase.rpc('daily_set_pin', { p_new: a });
      if (error) { err.textContent = 'ไม่สำเร็จ: ' + error.message + ' (ถ้ายังไม่ได้รัน daily2.sql ให้รันก่อน)'; return; }
      if (data !== 'OK') { err.textContent = DL_ERR[data] || data; return; }
      ov.remove(); dlMsg('ตั้งรหัสแล้ว', false);
    }
  });
}
async function dlOpenWho() {
  const { data, error } = await supabase.from('profiles').select('id, full_name, role, can_daily').order('full_name');
  if (error) { alert('โหลดรายชื่อไม่สำเร็จ: ' + error.message); return; }
  const ov = dlOverlay(`<div class="dl-mh">กำหนดผู้กรอกข้อมูลประจำวัน</div><div class="dl-mb"><div class="dl-sub" style="text-align:left">Admin กรอกได้อยู่แล้ว ติ๊กเพิ่มเฉพาะเจ้าหน้าที่ที่ให้กรอกได้</div>
    ${(data || []).map(p => { const adm = p.role === 'admin'; return `<label class="dl-chk"><input type="checkbox" data-id="${p.id}" ${adm || p.can_daily ? 'checked' : ''} ${adm ? 'disabled' : ''}><span>${esc(p.full_name || p.id)}${adm ? ' · Admin' : ''}</span></label>`; }).join('')}</div>
    <div class="dl-mf"><span class="dl-sp"></span><button type="button" data-x>ปิด</button></div>`, 460);
  ov.addEventListener('click', async e => {
    if (e.target === ov || e.target.hasAttribute('data-x')) { ov.remove(); return; }
    const cb = e.target.closest('input[data-id]'); if (!cb) return;
    const { error } = await supabase.from('profiles').update({ can_daily: cb.checked }).eq('id', cb.dataset.id);
    if (error) { cb.checked = !cb.checked; alert('บันทึกไม่สำเร็จ: ' + error.message); }
  });
}
