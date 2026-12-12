// ═══════════════════════════════════════════════════════════════
//  บันทึกข้อมูลประจำวัน (คลังม้วนกระดาษ) — 9 หมวด
//  ตารางรายเดือนแสดงอย่างเดียว → กดปุ่ม "กรอกข้อมูล" เปิดหน้าต่างกรอก
//  ตารางสลับ: วันที่เป็นหัวคอลัมน์ รายการเป็นแถว / ไอคอน + ต่อท้ายวันที่ว่าง = กรอก / ไอคอนปากกาต่อท้ายวันที่ที่บันทึกแล้ว = แก้ไข
//  สิทธิ์ "กรอก" = profiles.can_daily  สิทธิ์ "แก้ไข" = profiles.can_daily_edit (admin มีทั้งสอง) ตรวจที่ฐานข้อมูล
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
  { k: 'down', t: 'เวลาเลิกเครื่องลูกฟูก', kind: 'grid', totLabel: 'เฉลี่ย', fields: [dlF('C1', 'C1', 'time'), dlF('C2', 'C2', 'time'), dlF('C3', 'C3', 'time')], hint: 'พิมพ์เวลาเลิกแบบ 16.40 (= 16:40 น.) หรือพิมพ์ข้อความ เช่น "เครื่อง PM" / "ไม่ได้ผลิต" ช่อง "เฉลี่ย" คือเวลาเลิกเฉลี่ยของวันที่มีเวลา' },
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
  NO_PERMISSION: 'ไม่มีสิทธิ์กรอกข้อมูล', NO_EDIT_PERMISSION: 'ไม่มีสิทธิ์แก้ไขข้อมูลที่บันทึกแล้ว (ขอสิทธิ์แก้ไขจาก admin)', BAD_SECTION: 'ไม่รู้จักหมวดนี้'
};

const dlIc = {
  prev: '<path d="M15 5l-7 7 7 7"/>', save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>', user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-4 3.5-6 7-6s6.2 2 7 6"/>',
  pen: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>'
};
function dlSvg(n, s) { s = s || 16; return `<svg class="dl-ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${dlIc[n]}</svg>`; }

const dlPad = n => String(n).padStart(2, '0');
const dlNum = v => { const n = Number(v); return isNaN(n) ? 0 : n; };
function dlFmtN(n) { return (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
const dlIsAdmin = () => typeof isAdmin === 'function' && isAdmin();
const dlCanEdit = () => dlIsAdmin() || !!(currentProfile && (currentProfile.can_daily || currentProfile.can_daily_edit));   // กรอกวันที่ว่าง
const dlCanModify = () => dlIsAdmin() || !!(currentProfile && currentProfile.can_daily_edit);                                  // แก้/ลบที่บันทึกแล้ว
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
function dlClock(min) { min = Math.round(min) % 1440; return `${dlPad(Math.floor(min / 60))}.${dlPad(min % 60)}`; }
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
    $('dlTabs').innerHTML = DL_SECS.map(s => `<span class="sub-tab dl-t" data-k="${s.k}">${s.t}</span>`).join('');
  }
  dlRefresh();
}
async function dlRefresh() {
  $('dlWho').classList.toggle('hidden', !dlIsAdmin());
  $('dlRoleNote').textContent = !dlCanEdit() ? 'คุณดูข้อมูลได้อย่างเดียว (ขอสิทธิ์กรอกจาก admin)' : (!dlCanModify() ? 'คุณกรอกวันที่ว่างได้ ส่วนการแก้ไขข้อมูลที่บันทึกแล้วต้องมีสิทธิ์แก้ไข' : '');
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

// ───────────────── โมเดลตารางรายเดือน (วันที่เป็นหัวคอลัมน์ รายการเป็นแถว) ─────────────────
// คืน { grouped, rows:[{g,l,vals:[ต่อวัน],tot}], kpi }
function dlModel() {
  const days = dlDays(), sec = dlSec(DL.sec), kc = (c, l, v, u) => [c, l, v, u];
  const daysDone = days.filter(d => dlHasDay(sec.k, d)).length;
  if (sec.kind === 'trips') {
    const T = DL.cache.trips, f = (b, k, d) => T.filter(t => t.buyer === b && (!d || t.log_date === d)).reduce((s, t) => s + dlNum(t[k]), 0);
    const rows = [];
    DL_BUYERS.forEach(b => [['trips', 'คัน'], ['bundles', 'มัด'], ['weight_kg', 'น้ำหนัก (กก.)']].forEach(([k, l]) => {
      rows.push({ g: b, l, vals: days.map(d => { const x = f(b, k, d); return x ? dlFmtN(x) : ''; }), tot: dlFmtN(f(b, k)) });
    }));
    rows.push({ g: 'ประเภทรถ', l: 'ประเภท', vals: days.map(d => [...new Set(dlTripsOn(d).map(t => t.truck).filter(Boolean))].join(', ')), tot: '' });
    const w = b => f(b, 'weight_kg'), tw = w('MKP') + w('EKP'), p = b => tw ? (w(b) / tw * 100).toFixed(2) + '%' : '-';
    return { grouped: true, rows, kpi: [kc('#1d6bea', 'MKP', dlFmtN(f('MKP', 'trips')), `คัน · ${p('MKP')}`), kc('#6d4fd6', 'EKP', dlFmtN(f('EKP', 'trips')), `คัน · ${p('EKP')}`), kc('#e8700a', 'น้ำหนักรวม', dlFmtN(tw), 'กก.'), kc('#14935a', 'มัดรวม', dlFmtN(f('MKP', 'bundles') + f('EKP', 'bundles')), 'มัด')] };
  }
  if (sec.kind === 'hours') {
    const emps = DL.emps.filter(e => e.status === 'Active' || DL.cache.log.some(r => r.section === 'hours' && r.item === String(e.id)));
    const rows = []; let w = 0, o = 0;
    emps.forEach(e => [['work', 'ทำงาน'], ['ot', 'OT']].forEach(([s, l]) => {
      let sum = 0;
      const vals = days.map(d => { const r = dlGet('hours', d, String(e.id), s); const x = r && r.value_num != null ? Number(r.value_num) : null; if (x != null) sum += x; return x == null ? '' : dlFmtN(x); });
      if (s === 'work') w += sum; else o += sum;
      rows.push({ g: e.full_name, l, vals, tot: sum ? dlFmtN(sum) : '' });
    }));
    return { grouped: true, rows, kpi: [kc('#1d6bea', 'ชั่วโมงทำงานรวม', dlFmtN(w), 'ชม.'), kc('#e8700a', 'OT รวม', dlFmtN(o), 'ชม.'), kc('#6d4fd6', 'พนักงานในตาราง', emps.length, 'คน'), kc('#14935a', 'วันที่บันทึกแล้ว', daysDone, `/ ${days.length} วัน`)] };
  }
  // grid
  const F = sec.fields, calc = sec.calc || [], sums = {}, cnts = {}, rows = [];
  F.forEach(f => {
    sums[f.k] = 0;
    const vals = days.map(d => {
      const r = dlGet(sec.k, d, f.k);
      if (f.type === 'time') { if (r && r.value_num != null) { sums[f.k] += Number(r.value_num); cnts[f.k] = (cnts[f.k] || 0) + 1; } const t = dlTimeStr(r); return t && !r.value_text ? t + ' น.' : t; }
      if (f.type === 'text') return r && r.value_text ? r.value_text : '';
      if (r && r.value_num != null) { sums[f.k] += Number(r.value_num); return dlFmtN(Number(r.value_num)); } return '';
    });
    rows.push({ g: f.g || '', l: f.l, vals, tot: f.type === 'text' ? '' : f.type === 'time' ? (cnts[f.k] ? dlClock(sums[f.k] / cnts[f.k]) + ' น.' : '') : (sums[f.k] ? dlFmtN(sums[f.k]) : '') });
  });
  const gs = k => sums[k] || 0;
  calc.forEach(c => {
    const vals = days.map(d => { const g = k => { const r = dlGet(sec.k, d, k); return r && r.value_num != null ? Number(r.value_num) : 0; }; return dlHasDay(sec.k, d) ? c.fn(g) : ''; });
    rows.push({ g: c.g || '', l: c.l, vals, tot: c.fn(gs) });
  });
  return { grouped: rows.some(r => r.g), rows, kpi: dlGridKpi(sec, sums, gs, daysDone, days.length, cnts) };
}
function dlGridKpi(sec, sums, gs, done, nd, cnts) {
  const kc = (c, l, v, u) => [c, l, v, u], dn = kc('#14935a', 'วันที่บันทึกแล้ว', done, `/ ${nd} วัน`), sm = ks => ks.reduce((a, k) => a + gs(k), 0);
  const all = pre => sec.fields.filter(f => f.k.startsWith(pre)).map(f => f.k);
  switch (sec.k) {
    case 'down': { const av = k => cnts[k] ? dlClock(sums[k] / cnts[k]) : '-', c3 = DL.cache.log.filter(r => r.section === 'down' && r.item === 'C3' && r.value_text).length; return [kc('#1d6bea', 'C1 เวลาเลิกเฉลี่ย', av('C1'), 'น.'), kc('#6d4fd6', 'C2 เวลาเลิกเฉลี่ย', av('C2'), 'น.'), kc('#0f3b94', 'C3 มีข้อความ (เช่น ไม่ได้ผลิต)', c3, 'วัน'), dn]; }
    case 'waste': return [kc('#e8700a', 'น้ำหนักรวมทั้งหมด', dlFmtN(sm(sec.fields.map(f => f.k))), 'กก.'), kc('#1d6bea', '1-3 ชิ้น', dlFmtN(gs('w13')), 'กก.'), kc('#6d4fd6', 'ขาดกรอ', dlFmtN(gs('cut')), 'กก.'), dn];
    case 'rewind': return [kc('#1d6bea', 'เบิกกรอ', dlFmtN(gs('out_n')), 'ม้วน'), kc('#0f3b94', 'น้ำหนักเบิกกรอ', dlFmtN(gs('out_w')), 'กก.'), kc('#6d4fd6', 'รับกรอ', dlFmtN(gs('in_n')), 'ม้วน'), kc('#e8700a', 'น้ำหนักรับกรอ', dlFmtN(gs('in_w')), 'กก.')];
    case 'idle': return [kc('#1d6bea', 'เวลาทำงานรวม', dlFmtN(gs('work') / 60), 'ชม.'), kc('#e8700a', 'เวลาจอดรอรวม', dlFmtN(gs('wait')), 'นาที'), kc('#6d4fd6', '% จอดรอ', gs('work') ? (gs('wait') / gs('work') * 100).toFixed(2) : '-', '%'), dn];
    case 'conveyer': { const full = sm(all('full_')), feed = sm(all('feed_')); return [kc('#1d6bea', 'ยอดเบิกม้วนเต็ม', dlFmtN(full), 'ม้วน'), kc('#6d4fd6', 'ป้อนผ่านราง', dlFmtN(feed), 'ม้วน'), kc('#e8700a', '% การใช้ราง', full ? (feed / full * 100).toFixed(2) : '-', '%'), kc('#0f3b94', 'เครื่องนับจำนวน', dlFmtN(gs('cnt')), 'ม้วน')]; }
    case 'fuel': return [kc('#1d6bea', 'ดีเซล', dlFmtN(sm(all('d'))), 'ลิตร'), kc('#6d4fd6', 'เบนซิน', dlFmtN(sm(all('b'))), 'ลิตร'), kc('#e8700a', 'เบนซิน/แก๊ส', dlFmtN(sm(all('g'))), 'ลิตร'), dn];
    default: { const t = sm(DL_SUPS); return [kc('#1d6bea', 'MKP', dlFmtN(gs('MKP')), 'คัน'), kc('#6d4fd6', 'EKP', dlFmtN(gs('EKP')), 'คัน'), kc('#e8700a', 'รวมทุกผู้ขาย', dlFmtN(t), 'คัน'), dn];}
  }
}
function dlDayHead(d) {
  const n = Number(d.slice(8)), has = dlHasDay(DL.sec, d);
  if (has) return dlCanModify() ? `<th class="dl-dh">${n}<button type="button" class="dl-ib" data-act="edit" data-day="${d}" title="แก้ไขข้อมูลวันที่ ${dlThDate(d)}">${dlSvg('pen', 14)}</button></th>` : `<th class="dl-dh">${n}</th>`;
  return dlCanEdit() ? `<th class="dl-dh">${n}<button type="button" class="dl-ib add" data-act="fill" data-day="${d}" title="กรอกข้อมูลวันที่ ${dlThDate(d)}">${dlSvg('plus', 14)}</button></th>` : `<th class="dl-dh">${n}</th>`;
}
function dlTableHtml(M) {
  const g = M.grouped, W1 = g ? 130 : 0, W2 = g ? 104 : 150, W3 = 104;
  const L2 = W1, L3 = W1 + W2, days = dlDays();
  const head = `<tr>${g ? `<th class="dl-s" style="left:0;min-width:${W1}px;max-width:${W1}px">หมวด</th>` : ''}<th class="dl-s" style="left:${L2}px;min-width:${W2}px;max-width:${W2}px">รายการ</th><th class="dl-s o" style="left:${L3}px;min-width:${W3}px;max-width:${W3}px">${esc(dlSec(DL.sec).totLabel || 'รวม')}</th>${days.map(dlDayHead).join('')}</tr>`;
  const cnt = {}; M.rows.forEach(r => { cnt[r.g] = (cnt[r.g] || 0) + 1; });
  const seen = new Set();
  const body = M.rows.map(r => {
    let h = '<tr>';
    if (g) { if (!seen.has(r.g)) { seen.add(r.g); h += `<td class="dl-s dl-g" rowspan="${cnt[r.g]}" style="left:0;min-width:${W1}px;max-width:${W1}px">${esc(r.g)}</td>`; } }
    h += `<td class="dl-s dl-it" style="left:${L2}px;min-width:${W2}px;max-width:${W2}px">${esc(r.l)}</td><td class="dl-s dl-tt" style="left:${L3}px;min-width:${W3}px;max-width:${W3}px">${esc(r.tot)}</td>`;
    return h + r.vals.map(v => `<td>${esc(v)}</td>`).join('') + '</tr>';
  }).join('');
  return `<div class="dl-wrap"><table class="data-table dl-mt"><thead>${head}</thead><tbody>${body}</tbody></table></div>${dlSec(DL.sec).hint ? `<div class="dl-hint">${esc(dlSec(DL.sec).hint)}</div>` : ''}`;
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
  if (act === 'fill') dlOpenEntry(day, false);
  else if (act === 'edit') dlOpenEntry(day, true);
}

function dlFieldInput(f, val) {
  return `<label class="dl-fl"><span>${esc(f.l)}</span><input class="dl-in" data-k="${esc(f.k)}" value="${esc(val)}" ${f.type === 'num' ? 'inputmode="decimal"' : ''} placeholder="${f.type === 'time' ? 'เช่น 16.40' : ''}"></label>`;
}
async function dlOpenEntry(day, editing) {
  const sec = dlSec(DL.sec);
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
    <div class="dl-mf">${editing && dlCanModify() ? `<button type="button" class="dl-del" data-del>${dlSvg('trash')}ลบข้อมูลวันนี้</button>` : ''}<span class="dl-sp"></span><button type="button" data-x>ยกเลิก</button><button type="button" class="primary" data-save>${dlSvg('save')}บันทึก</button></div>`, wide);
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
      const { data, error } = await supabase.rpc('daily_save_day', { p_date: day, p_section: sec.k, p_log: pay.log, p_trips: pay.trips, p_po: pay.po });
      t.disabled = false;
      if (error) { err('บันทึกไม่สำเร็จ: ' + error.message + ' (ถ้ายังไม่ได้รัน daily3.sql ให้รันก่อน)'); return; }
      if (data !== 'OK') { err(data === 'NO_EDIT_PERMISSION' ? 'วันนี้มีข้อมูลบันทึกไว้แล้ว (อาจมีคนบันทึกไปก่อน) และคุณไม่มีสิทธิ์แก้ไขข้อมูลที่บันทึกแล้ว' : (DL_ERR[data] || data)); return; }
      ov.remove(); await dlRefresh(); dlMsg('บันทึกแล้ว', false);
    } else if (t.dataset.del !== undefined) {
      if (!confirm(`ลบข้อมูล "${sec.t}" ของวันที่ ${dlThDate(day)} ทั้งหมด ?`)) return;
      const { data, error } = await supabase.rpc('daily_delete_day', { p_date: day, p_section: sec.k });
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
function dlExcel() {
  const M = dlModel(), days = dlDays(), g = M.grouped;
  const aoa = [[...(g ? ['หมวด'] : []), 'รายการ', dlSec(DL.sec).totLabel || 'รวม', ...days.map(d => Number(d.slice(8)))]];
  M.rows.forEach(r => aoa.push([...(g ? [r.g] : []), r.l, r.tot, ...r.vals]));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), dlSec(DL.sec).t.slice(0, 31));
  if (DL.sec === 'receive') XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['วันที่', 'ประเภท', 'PO', 'SUP', 'จำนวน'], ...DL.cache.po.map(r => [Number(r.log_date.slice(8)), DL_KIND[r.kind], r.po_no, r.sup, r.qty])]), 'รายการ PO');
  XLSX.writeFile(wb, `บันทึกประจำวัน_${DL.sec}_${DL.ym}.xlsx`);
}

// ───────────────── admin: ตั้งรหัส / กำหนดผู้กรอก ─────────────────
async function dlOpenWho() {
  const { data, error } = await supabase.from('profiles').select('id, full_name, role, can_daily, can_daily_edit').order('full_name');
  if (error) { alert('โหลดรายชื่อไม่สำเร็จ: ' + error.message + ' (ถ้ายังไม่ได้รัน daily3.sql ให้รันก่อน)'); return; }
  const ov = dlOverlay(`<div class="dl-mh">กำหนดสิทธิ์ข้อมูลประจำวัน</div><div class="dl-mb"><div class="dl-sub" style="text-align:left">Admin มีทุกสิทธิ์อยู่แล้ว<br><b>กรอก</b> = กรอกวันที่ยังว่างได้ · <b>แก้ไข</b> = แก้/ลบข้อมูลที่บันทึกแล้วได้ (ให้สิทธิ์แก้ไขจะกรอกได้ด้วย)</div>
    <table class="data-table"><thead><tr><th>ชื่อ</th><th>กรอก</th><th>แก้ไข</th></tr></thead><tbody>${(data || []).map(p => { const adm = p.role === 'admin'; return `<tr><td class="l">${esc(p.full_name || p.id)}${adm ? ' · Admin' : ''}</td>
      <td><input type="checkbox" data-id="${p.id}" data-f="can_daily" ${adm || p.can_daily || p.can_daily_edit ? 'checked' : ''} ${adm || p.can_daily_edit ? 'disabled' : ''}></td>
      <td><input type="checkbox" data-id="${p.id}" data-f="can_daily_edit" ${adm || p.can_daily_edit ? 'checked' : ''} ${adm ? 'disabled' : ''}></td></tr>`; }).join('')}</tbody></table></div>
    <div class="dl-mf"><span class="dl-sp"></span><button type="button" data-x>ปิด</button></div>`, 520);
  ov.addEventListener('click', async e => {
    if (e.target === ov || e.target.hasAttribute('data-x')) { ov.remove(); return; }
    const cb = e.target.closest('input[data-id]'); if (!cb) return;
    const id = cb.dataset.id, f = cb.dataset.f, patch = {};
    if (f === 'can_daily_edit') { patch.can_daily_edit = cb.checked; if (cb.checked) patch.can_daily = true; }
    else patch.can_daily = cb.checked;
    const { error } = await supabase.from('profiles').update(patch).eq('id', id);
    if (error) { cb.checked = !cb.checked; alert('บันทึกไม่สำเร็จ: ' + error.message); return; }
    const row = cb.closest('tr'), cf = row.querySelector('[data-f="can_daily"]'), ce = row.querySelector('[data-f="can_daily_edit"]');
    if (f === 'can_daily_edit') { cf.checked = cb.checked || cf.checked; cf.disabled = cb.checked; }
  });
}
