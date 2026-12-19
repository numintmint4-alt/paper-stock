// ═══════════════════════════════════════════════════════════════
//  บันทึกข้อมูลประจำวัน (คลังม้วนกระดาษ) — 9 หมวด
//  ตารางรายเดือนแสดงอย่างเดียว → กดปุ่ม "กรอกข้อมูล" เปิดหน้าต่างกรอก
//  ตารางสลับ: วันที่เป็นหัวคอลัมน์ รายการเป็นแถว / ไอคอน + ต่อท้ายวันที่ว่าง = กรอก / ไอคอนปากกาต่อท้ายวันที่ที่บันทึกแล้ว = แก้ไข
//  สิทธิ์ "กรอก" = profiles.can_daily  สิทธิ์ "แก้ไข" = profiles.can_daily_edit (admin มีทั้งสอง) ตรวจที่ฐานข้อมูล
//  อ่านจาก daily_log / daily_scrap_trips / daily_po_lines  เขียนผ่านฟังก์ชัน daily_save_day / daily_delete_day
// ═══════════════════════════════════════════════════════════════
const DL = { inited: false, ym: '', sec: 'hours', cache: null, emps: null, forks: null, items: null, itemsErr: false, grades: null, poList: [], msgT: 0 };
const DL_BUYERS = ['MKP', 'EKP'];
const DL_SUPS_DEFAULT = ['MKP', 'EKP', 'SCK', 'ICP', 'PJP', 'UTP'];
let DL_SUPS = DL_SUPS_DEFAULT.slice();   // รายชื่อผู้ขายของ "เที่ยวรถรับม้วน" — โหลดจากผู้ขายที่เปิด PO ได้ (paper_suppliers) ใน dlLoadSups()
const DL_TRUCKS = ['12 ล้อ', 'พ่วง', 'เทรลเลอร์'];
const dlF = (k, l, type, g) => ({ k, l, type: type || 'num', g });
const dlMany = (pre, arr, g, type) => arr.map(x => dlF(pre + x, x, type, g));
const DL_SECS = [
  { k: 'hours', t: 'ชั่วโมงทำงาน', kind: 'hours' },
  { k: 'down', t: 'เวลาเลิกเครื่องลูกฟูก', kind: 'grid', totLabel: 'เฉลี่ย', fields: [dlF('C1', 'C1', 'time'), dlF('C2', 'C2', 'time'), dlF('C3', 'C3', 'time')], hint: 'พิมพ์เวลาเลิกแบบ 16.40 (= 16:40 น.) หรือพิมพ์ข้อความ เช่น "เครื่อง PM" / "ไม่ได้ผลิต" ช่อง "เฉลี่ย" คือเวลาเลิกเฉลี่ยของวันที่มีเวลา' },
  { k: 'idle', t: 'จอดรอกระดาษ', kind: 'grid', fields: [dlF('work', 'เวลาทำงาน (นาที)'), dlF('wait', 'เวลาจอดรอ (นาที)'), dlF('mach', 'เครื่อง/กะ', 'text')],
    calc: [{ l: '%', fn: g => g('work') > 0 ? (g('wait') / g('work') * 100).toFixed(2) + '%' : '' }] },
  { k: 'waste', t: 'กระดาษเสีย', kind: 'grid', fields: [dlF('w13', '1-3 ชิ้น'), dlF('w4', '4 ชิ้นขึ้นไป'), dlF('cut', 'ขาดกรอ'), dlF('crack', 'รอยสั้นบูน'), dlF('core', 'โคนแกน'), dlF('inb', 'ขาเข้า'), dlF('corep', 'โคนแกนผลิต')] , hint: 'น้ำหนัก (กก.)' },
  { k: 'conveyer', t: 'จำนวนม้วนป้อนราง', kind: 'grid',
    fields: [...dlMany('full_', ['C1/1', 'C1/2', 'C2/1', 'C2/2'], 'ยอดเบิกม้วนเต็ม'), ...dlMany('part_', ['C1/1', 'C1/2', 'C2/1', 'C2/2'], 'ยอดเบิกม้วนเศษ'), ...dlMany('feed_', ['C1/1', 'C1/2', 'C2/1', 'C2/2'], 'ป้อนผ่านราง'), dlF('cnt', 'จำนวน', 'num', 'เครื่องนับ')],
    calc: ['C1/1', 'C1/2', 'C2/1', 'C2/2'].map(m => ({ l: m, g: '% การใช้ราง', fn: g => g('full_' + m) > 0 ? (g('feed_' + m) / g('full_' + m) * 100).toFixed(2) + '%' : '' })),
    hint: '% การใช้ราง = ป้อนผ่านราง ÷ ยอดเบิกม้วนเต็ม (คำนวณให้อัตโนมัติ)' },
  { k: 'receive', t: 'เที่ยวรถรับม้วน', kind: 'grid', po: true, fields: [],
    calc: [{ l: 'รวม', fn: g => { const t = DL_SUPS.reduce((a, s) => a + g(s), 0); return t ? dlFmtN(t) : ''; } }], hint: 'จำนวนเที่ยวรถ (คัน) แยกตามผู้ขาย' },
  { k: 'weigh', t: 'สุ่มชั่งน้ำหนักรับม้วน', kind: 'weigh' },
  { k: 'trips', t: 'ส่งเศษ', kind: 'trips' },
  { k: 'rewind', t: 'เบิกกรอ-รับกรอ', kind: 'grid', fields: [dlF('out_n', 'ม้วน', 'num', 'เบิกกรอ'), dlF('out_w', 'น้ำหนัก (กก.)', 'num', 'เบิกกรอ'), dlF('in_n', 'ม้วน', 'num', 'รับกรอ'), dlF('in_w', 'น้ำหนัก (กก.)', 'num', 'รับกรอ')] },
  { k: 'fuel', t: 'เชื้อเพลิง', kind: 'grid',
    fields: [], hint: 'จำนวนลิตร รายชื่อรถมาจากบริหารจัดการคลัง › ทะเบียนรถโฟล์คลิฟท์' }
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


const DL_TAB_IC = {
  hours: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  down: '<path d="M12 3v8"/><path d="M6.8 6.6a8 8 0 1 0 10.4 0"/>',
  idle: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>',
  waste: '<path d="M6 4h9l3 3v13H6z"/><path d="M9 12h6M9 16h4"/>',
  conveyer: '<rect x="3" y="9" width="18" height="6" rx="3"/><circle cx="7" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="17" cy="12" r="1"/>',
  receive: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.7"/><circle cx="17" cy="17.5" r="1.7"/>',
  weigh: '<path d="M12 4v16M7 20h10M5 8h14"/><path d="M5 8l-2.5 6a2.8 2.8 0 0 0 5 0zM19 8l-2.5 6a2.8 2.8 0 0 0 5 0z"/>',
  trips: '<path d="M4 8l8-4 8 4-8 4zM4 8v8l8 4 8-4V8M12 12v8"/>',
  rewind: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
  fuel: '<path d="M12 3c3 4 5 6.5 5 9.5a5 5 0 0 1-10 0C7 9.5 9 7 12 3z"/>'
};
const dlTabIc = k => `<svg class="dl-tic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${DL_TAB_IC[k] || ''}</svg>`;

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
async function dlLoadForks() {
  if (DL.forks) return DL.forks;
  const { data, error } = await supabase.from('mg_forklifts').select('id, name, fuel, sort_order').order('sort_order').order('id');
  if (error) throw error; DL.forks = data || []; return DL.forks;
}
const dlFuelGroup = f => { const t = String(f || ''); if (/ดีเซล/.test(t)) return 'ดีเซล'; if (/แก๊ส|LPG/i.test(t)) return 'เบนซิน/แก๊ส'; if (/เบนซิน/.test(t)) return 'เบนซิน'; return t.trim() || 'ไม่ระบุ'; };
async function dlLoadItems() {
  const { data, error } = await supabase.from('daily_items').select('item_key, label, sort_no, active').eq('section', 'waste').order('sort_no').order('id');
  DL.itemsErr = !!error || !data || !data.length; DL.items = DL.itemsErr ? null : data;
}
const dlWasteBase = () => DL.items || dlSec('waste').fields.map((f, i) => ({ item_key: f.k, label: f.l, sort_no: i + 1, active: true }));
// ฟิลด์จริงของหมวด (กระดาษเสีย = จากหัวข้อที่ Admin จัดการ, เชื้อเพลิง = จากทะเบียนรถโฟล์คลิฟท์)
function dlFields(sec, activeOnly) {
  if (sec.k === 'waste') {
    const has = k => DL.cache && DL.cache.log.some(r => r.section === 'waste' && r.item === k);
    return dlWasteBase().filter(i => i.active || (!activeOnly && has(i.item_key))).map(i => dlF(i.item_key, i.label));
  }
  if (sec.k === 'fuel') {
    const order = ['ดีเซล', 'เบนซิน', 'เบนซิน/แก๊ส'], fs = (DL.forks || []).map(f => ({ f, g: dlFuelGroup(f.fuel) }));
    fs.sort((a, b) => { const x = order.indexOf(a.g), y = order.indexOf(b.g); return (x < 0 ? 99 : x) - (y < 0 ? 99 : y) || a.g.localeCompare(b.g); });
    return fs.map(o => dlF('f' + o.f.id, o.f.name, 'num', o.g));
  }
  if (sec.k === 'receive') return DL_SUPS.map(x => dlF(x, x));
  return sec.fields || [];
}
async function dlLoadGrades() {
  if (DL.grades) return DL.grades;
  const base = ['CA097', 'CA105', 'CA112', 'CA125', 'CA150', 'CA185', 'KA125', 'KA150', 'KA185', 'KA230', 'KI125', 'KI150', 'KI185', 'KK125', 'KK150', 'KK185', 'TG105', 'CA230/085', 'KW140', 'KW170'];
  let more = [];
  try { const { data } = await supabase.from('price_master').select('gradegram'); more = (data || []).map(r => String(r.gradegram || '').trim()).filter(Boolean); } catch (e) { /* ใช้รายการพื้นฐาน */ }
  DL.grades = [...new Set([...base, ...more])].sort(); return DL.grades;
}

// ผู้ขายของ "เที่ยวรถรับม้วน" = ผู้ขายที่เปิด PO สั่งม้วนกระดาษได้ (paper_suppliers ที่ active) + ผู้ขายที่มีข้อมูลบันทึกไว้แล้วในเดือนนี้ (ข้อมูลเก่าไม่หาย)
async function dlLoadSups() {
  if (!DL.supBase) {
    let codes = [];
    try {
      const { data, error } = await supabase.from('paper_suppliers').select('code').eq('is_active', true).order('code');
      if (!error && data) codes = data.map(r => String(r.code || '').trim()).filter(Boolean);
    } catch (e) { /* ใช้รายการเริ่มต้น */ }
    DL.supBase = codes.length ? [...new Set(codes)] : DL_SUPS_DEFAULT.slice();
  }
  const used = DL.cache ? DL.cache.log.filter(r => r.section === 'receive').map(r => String(r.item || '').trim()).filter(Boolean) : [];
  DL_SUPS = [...new Set([...DL.supBase, ...used])];
}
async function dlLoadPoList() {
  DL.poList = [];
  try {
    const a = DL.ym + '-01', b = `${DL.ym}-${dlPad(dlDaysIn(DL.ym))}`;
    const { data } = await supabase.from('po_receive').select('po_no').gte('po_date', a).lte('po_date', b);
    DL.poList = [...new Set((data || []).map(r => String(r.po_no || '').trim()).filter(Boolean))].sort();
  } catch (e) { /* พิมพ์เองได้ */ }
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
    $('dlMonths').addEventListener('click', e => { const m = e.target.closest('[data-m]'); if (m && !m.classList.contains('dis')) { DL.ym = m.dataset.m; dlRefresh(); } });
    $('dlYear').addEventListener('click', dlYearOpen);
    document.addEventListener('click', e => { if (!e.target.closest('#dlYear') && !e.target.closest('.dl-ypop') && !e.target.closest('[data-act="pick"]')) document.querySelectorAll('.dl-ypop').forEach(p => p.remove()); });
    $('dlTabs').addEventListener('click', e => { const k = e.target.closest('[data-k]'); if (k) { DL.sec = k.dataset.k; dlRefresh(); } });
    $('dlBody').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) dlBodyAct(b.dataset.act, b.dataset.day, b); });
    $('dlExcel').addEventListener('click', dlExcel);
    $('dlWho').addEventListener('click', dlOpenWho);
    $('dlItems').addEventListener('click', dlOpenItems);
    $('dlDetail').addEventListener('click', dlOpenDetail);
    $('dlTabs').innerHTML = DL_SECS.map(s => `<span class="sub-tab dl-t" data-k="${s.k}">${dlTabIc(s.k)}${s.t}</span>`).join('');
  }
  dlRefresh();
}
async function dlRefresh() {
  $('dlWho').classList.toggle('hidden', !dlIsAdmin());
  $('dlRoleNote').textContent = !dlCanEdit() ? 'คุณดูข้อมูลได้อย่างเดียว (ขอสิทธิ์กรอกจาก admin)' : (!dlCanModify() ? 'คุณกรอกวันที่ว่างได้ ส่วนการแก้ไขข้อมูลที่บันทึกแล้วต้องมีสิทธิ์แก้ไข' : '');
  $('dlTabs').querySelectorAll('.dl-t').forEach(t => t.classList.toggle('active', t.dataset.k === DL.sec));
  $('dlBody').innerHTML = '<div class="dl-empty">กำลังโหลด...</div>';
  try { if (DL.sec === 'hours') await dlLoadEmps(); if (DL.sec === 'fuel') { DL.forks = null; await dlLoadForks(); } if (DL.sec === 'waste') await dlLoadItems(); await dlLoadMonth(); if (DL.sec === 'receive') await dlLoadSups(); }
  catch (e) { $('dlBody').innerHTML = `<div class="dl-empty">โหลดข้อมูลไม่สำเร็จ: ${esc(e.message || e)}<br><small>ถ้าเพิ่งเริ่มใช้งาน ให้รัน daily.sql และ daily2.sql ใน Supabase ก่อน</small></div>`; return; }
  dlFillMonths();
  $('dlItems').classList.toggle('hidden', !(dlIsAdmin() && DL.sec === 'waste'));
  $('dlDetail').classList.toggle('hidden', DL.sec !== 'rewind');
  const done = dlDays().filter(d => dlHasDay(DL.sec, d)).length;
  $('dlInfo').textContent = `${DL_TH_M[Number(DL.ym.slice(5)) - 1]} ${Number(DL.ym.slice(0, 4)) + 543}`;
  $('dlDone').textContent = `บันทึกแล้ว ${done}/${dlDaysIn(DL.ym)} วัน`;
  const M = dlModel();
  const kIc = l => /วันที่บันทึก/.test(l) ? '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M9 15l2 2 4-4"/>' : '<path d="M5 20V10M12 20V4M19 20v-7"/>';
  $('dlKpi').innerHTML = M.kpi.map(([c, l, v, u], i) => `<div class="dl-kc${i === 0 ? ' hero' : ''}" style="--c:${c}"><span class="dl-arc"></span><small><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${kIc(l)}</svg>${l}</small><b>${v}<i>${u || ''}</i></b></div>`).join('');
  $('dlBody').innerHTML = DL.sec === 'weigh' ? dlWeighHtml() : dlTableHtml(M) + (DL.sec === 'receive' ? dlPoTableHtml() : '');
}
window.dailyChipText = () => { const el = $('dlInfo'); return el ? el.textContent : ''; };
function dlFillMonths() {
  const now = new Date(), cy = now.getFullYear(), cm = now.getMonth() + 1, y = Number(DL.ym.slice(0, 4));
  $('dlYear').innerHTML = `${y + 543}<span class="dl-yc"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>`;
  const MS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  $('dlMonths').innerHTML = MS.map((t, i) => { const v = `${y}-${dlPad(i + 1)}`, fut = y > cy || (y === cy && i + 1 > cm); return `<span class="dl-mch${v === DL.ym ? ' on' : ''}${fut ? ' dis' : ''}" data-m="${v}">${t}</span>`; }).join('');
}
function dlYearOpen() {
  const was = document.querySelector('.dl-ypop'); document.querySelectorAll('.dl-ypop').forEach(p => p.remove()); if (was) return;
  const btn = $('dlYear'), r = btn.getBoundingClientRect(), cy = new Date().getFullYear(), cur = Number(DL.ym.slice(0, 4));
  const ys = []; for (let y = cy; y >= cy - 6; y--) ys.push(y); if (!ys.includes(cur)) ys.push(cur);
  const pop = document.createElement('div'); pop.className = 'dl-pop dl-ypop';
  pop.innerHTML = ys.map(y => `<div class="dl-po${y === cur ? ' on' : ''}" data-y="${y}">${y + 543}</div>`).join('');
  pop.style.minWidth = Math.max(r.width, 110) + 'px'; pop.style.left = r.left + 'px'; pop.style.top = (r.bottom + 4) + 'px';
  document.body.appendChild(pop);
  pop.addEventListener('click', e => {
    const o = e.target.closest('[data-y]'); if (!o) return;
    const y = Number(o.dataset.y), now = new Date(); let m = Number(DL.ym.slice(5));
    if (y === now.getFullYear() && m > now.getMonth() + 1) m = now.getMonth() + 1;
    DL.ym = `${y}-${dlPad(m)}`; pop.remove(); dlRefresh();
  });
}

// ───────────────── โมเดลตารางรายเดือน (วันที่เป็นหัวคอลัมน์ รายการเป็นแถว) ─────────────────
// คืน { grouped, rows:[{g,l,vals:[ต่อวัน],tot}], kpi }
function dlModel() {
  const days = dlDays(), sec = dlSec(DL.sec), kc = (c, l, v, u) => [c, l, v, u];
  const daysDone = days.filter(d => dlHasDay(sec.k, d)).length;
  if (sec.kind === 'weigh') return { grouped: false, rows: [], kpi: dlWeighKpi(daysDone, days.length) };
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
    const rows = []; let w = 0, o = 0, os = 0;
    const hasS = (e, k) => DL.cache.log.some(r => r.section === 'hours' && r.item === String(e.id) && r.sub === k);
    emps.forEach(e => [['work', 'ทำงาน'], ['ot', 'OT ปกติ'], ['ots', 'OT สนับสนุน'], ...[1, 2, 3, 4].map(i => ['ot' + i, 'OT' + i])].forEach(([k, l]) => {
      if (/^ot\d$/.test(k) && !hasS(e, k)) return;
      let sum = 0;
      const vals = days.map(d => { const r = dlGet('hours', d, String(e.id), k); const x = r && r.value_num != null ? Number(r.value_num) : null; if (x != null) sum += x; return x == null ? '' : dlFmtN(x); });
      if (k === 'work') w += sum; else if (k === 'ots') os += sum; else o += sum;
      rows.push({ g: e.full_name, l, vals, tot: sum ? dlFmtN(sum) : '' });
    }));
    return { grouped: true, rows, kpi: [kc('#1d6bea', 'ชั่วโมงทำงานรวม', dlFmtN(w), 'ชม.'), kc('#e8700a', 'OT รวม (ปกติ + OT1-4)', dlFmtN(o), 'ชม.'), kc('#6d4fd6', 'OT สนับสนุนรวม', dlFmtN(os), 'ชม.'), kc('#14935a', 'วันที่บันทึกแล้ว', daysDone, `/ ${days.length} วัน`)] };
  }
  // grid
  const F = dlFields(sec), calc = sec.calc || [], sums = {}, cnts = {}, rows = [];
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
  const all = pre => dlFields(sec).filter(f => f.k.startsWith(pre)).map(f => f.k);
  switch (sec.k) {
    case 'down': { const av = k => cnts[k] ? dlClock(sums[k] / cnts[k]) : '-', c3 = DL.cache.log.filter(r => r.section === 'down' && r.item === 'C3' && r.value_text).length; return [kc('#1d6bea', 'C1 เวลาเลิกเฉลี่ย', av('C1'), 'น.'), kc('#6d4fd6', 'C2 เวลาเลิกเฉลี่ย', av('C2'), 'น.'), kc('#0f3b94', 'C3 มีข้อความ (เช่น ไม่ได้ผลิต)', c3, 'วัน'), dn]; }
    case 'waste': { const fs = dlFields(sec), top = fs.map(f => [f.l, gs(f.k)]).sort((a, b) => b[1] - a[1]).slice(0, 2); return [kc('#e8700a', 'น้ำหนักรวมทั้งหมด', dlFmtN(sm(fs.map(f => f.k))), 'กก.'), ...top.map((t, i) => kc(['#1d6bea', '#6d4fd6'][i], t[0], dlFmtN(t[1]), 'กก.')), dn]; }
    case 'rewind': return [kc('#1d6bea', 'เบิกกรอ', dlFmtN(gs('out_n')), 'ม้วน'), kc('#0f3b94', 'น้ำหนักเบิกกรอ', dlFmtN(gs('out_w')), 'กก.'), kc('#6d4fd6', 'รับกรอ', dlFmtN(gs('in_n')), 'ม้วน'), kc('#e8700a', 'น้ำหนักรับกรอ', dlFmtN(gs('in_w')), 'กก.')];
    case 'idle': return [kc('#1d6bea', 'เวลาทำงานรวม', dlFmtN(gs('work') / 60), 'ชม.'), kc('#e8700a', 'เวลาจอดรอรวม', dlFmtN(gs('wait')), 'นาที'), kc('#6d4fd6', '% จอดรอ', gs('work') ? (gs('wait') / gs('work') * 100).toFixed(2) : '-', '%'), dn];
    case 'conveyer': { const full = sm(all('full_')), feed = sm(all('feed_')); return [kc('#1d6bea', 'ยอดเบิกม้วนเต็ม', dlFmtN(full), 'ม้วน'), kc('#6d4fd6', 'ป้อนผ่านราง', dlFmtN(feed), 'ม้วน'), kc('#e8700a', '% การใช้ราง', full ? (feed / full * 100).toFixed(2) : '-', '%'), kc('#0f3b94', 'เครื่องนับจำนวน', dlFmtN(gs('cnt')), 'ม้วน')]; }
    case 'fuel': { const tot = {}; dlFields(sec).forEach(f => { tot[f.g] = (tot[f.g] || 0) + gs(f.k); }); return [...Object.entries(tot).slice(0, 3).map(([g, v], i) => kc(['#1d6bea', '#6d4fd6', '#e8700a'][i], g, dlFmtN(v), 'ลิตร')), dn]; }
    default: { const t = sm(DL_SUPS), top = DL_SUPS.map(x => [x, gs(x)]).sort((a, b) => b[1] - a[1]).slice(0, 2), cl = ['#1d6bea', '#6d4fd6']; return [...top.map(([x, v], i) => kc(cl[i], x, dlFmtN(v), 'คัน')), kc('#e8700a', 'รวมทุกผู้ขาย', dlFmtN(t), 'คัน'), dn];}
  }
}
function dlDayHead(d) {
  const n = Number(d.slice(8)), has = dlHasDay(DL.sec, d);
  if (has) return dlCanModify() ? `<th class="dl-dh">${n}<button type="button" class="dl-ib" data-act="edit" data-day="${d}" title="แก้ไขข้อมูลวันที่ ${dlThDate(d)}">${dlSvg('pen', 14)}</button></th>` : `<th class="dl-dh">${n}</th>`;
  return dlCanEdit() ? `<th class="dl-dh">${n}<button type="button" class="dl-ib add" data-act="fill" data-day="${d}" title="กรอกข้อมูลวันที่ ${dlThDate(d)}">${dlSvg('plus', 14)}</button></th>` : `<th class="dl-dh">${n}</th>`;
}
function dlTableHtml(M) {
  const g = M.grouped, W2 = g ? 150 : 170, W3 = g ? 84 : 100, days = dlDays(), L3 = W2, NC = 2 + days.length;
  const head = `<tr><th class="dl-s" style="left:0;min-width:${W2}px;max-width:${W2}px">รายการ</th><th class="dl-s o" style="left:${L3}px;min-width:${W3}px;max-width:${W3}px">${esc(dlSec(DL.sec).totLabel || 'รวม')}</th>${days.map(dlDayHead).join('')}</tr>`;
  const DOT = ['#1d6bea', '#e8700a', '#6d4fd6', '#14935a', '#0891b2', '#c026d3'];
  let last = null, k = 0;
  const body = M.rows.map(r => {
    let h = '';
    if (g && r.g !== last) { last = r.g; k = 0; h += `<tr class="dl-bandr"><td class="dl-band" colspan="${NC}"><span class="dl-bn">${esc(r.g)}</span></td></tr>`; }
    const dot = g ? `<span class="dl-dot2" style="background:${DOT[k % DOT.length]}"></span>` : '';
    k++;
    h += `<tr><td class="dl-s dl-it" style="left:0;min-width:${W2}px;max-width:${W2}px">${dot}${esc(r.l)}</td><td class="dl-s dl-tt" style="left:${L3}px;min-width:${W3}px;max-width:${W3}px">${esc(r.tot)}</td>`;
    return h + r.vals.map(v => `<td>${esc(v)}</td>`).join('') + '</tr>';
  }).join('');
  return `<div class="dl-wrap"><table class="data-table dl-mt${g ? ' dl-grp' : ''}"><thead>${head}</thead><tbody>${body}</tbody></table></div>${dlSec(DL.sec).hint ? `<div class="dl-hint">${esc(dlSec(DL.sec).hint)}</div>` : ''}`;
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
function dlBodyAct(act, day, btn) {
  if (act === 'fill') dlOpenEntry(day, false);
  else if (act === 'edit') dlOpenEntry(day, true);
  else if (act === 'pick') dlWeighPick(btn);
}

// ───────────────── รายการเลือกแบบกำหนดเอง (ไม่ใช้ select ของเบราว์เซอร์) ─────────────────
function dlDd(attr, list, cur, ph) {
  const arr = cur && !list.includes(cur) ? [...list, cur] : list, p = ph || 'เลือก';
  return `<div class="dl-dd" data-opts="${esc(JSON.stringify(arr))}" data-ph="${esc(p)}"><input type="hidden" ${attr} value="${esc(cur || '')}"><button type="button" class="dl-in dl-sel dl-ddb${cur ? '' : ' ph'}" data-dd>${esc(cur || p)}</button></div>`;
}
function dlDdSet(dd, v, fire) {
  const hv = dd.querySelector('input'), b = dd.querySelector('[data-dd]');
  hv.value = v || ''; b.textContent = v || dd.dataset.ph; b.classList.toggle('ph', !v);
  if (fire) hv.dispatchEvent(new Event('change', { bubbles: true }));
}
function dlDdClose() { document.querySelectorAll('.dl-pop').forEach(p => p.remove()); }
function dlDdOpen(ov, btn) {
  const was = document.querySelector('.dl-pop'); dlDdClose(); if (was && was._for === btn) return;
  const dd = btn.closest('.dl-dd'), opts = JSON.parse(dd.dataset.opts), cur = dd.querySelector('input').value, r = btn.getBoundingClientRect();
  const pop = document.createElement('div'); pop._for = btn; pop.className = 'dl-pop';
  pop.innerHTML = [['', dd.dataset.ph], ...opts.map(o => [o, o])].map(([v, t]) => `<div class="dl-po${v === cur ? ' on' : ''}${v === '' ? ' ph' : ''}" data-v="${esc(v)}">${esc(t)}${v === cur && v !== '' ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>' : ''}</div>`).join('');
  pop.style.minWidth = Math.max(r.width, 130) + 'px'; pop.style.left = r.left + 'px';
  ov.appendChild(pop);
  const h = pop.offsetHeight; pop.style.top = (r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, r.top - 4 - h) : r.bottom + 4) + 'px';
  pop.addEventListener('click', e => { const o = e.target.closest('.dl-po'); if (!o) return; dlDdSet(dd, o.dataset.v, true); dlDdClose(); });
}

// ───────────────── ตัวช่วยสร้างช่องกรอก ─────────────────
const DL_SIZES = [...Array(30)].map((_, i) => String(40 + i * 2));
const DL_DOWN_CHIPS = ['ไม่ได้ผลิต', 'เครื่อง PM', 'หยุดยาว'];
const dlIn = (f, val, ro) => `<label class="dl-fl"><span>${esc(f.l)}</span><input class="dl-in${ro ? ' dl-lock' : ''}" data-k="${esc(f.k)}" value="${esc(val)}"${ro ? ' readonly' : ''} ${f.type === 'num' ? 'inputmode="decimal"' : ''}></label>`;
const dlVal = (sec, day, f) => { const r = dlGet(sec, day, f.k); return f.type === 'time' ? dlTimeStr(r) : f.type === 'text' ? (r && r.value_text) || '' : (r && r.value_num != null ? r.value_num : ''); };
const dlDel = (a, t) => `<button type="button" class="dl-x" ${a} title="${t || 'ลบ'}">${dlSvg('trash', 18)}</button>`;

function dlTimeCard(f, day) {
  const r = dlGet('down', day, f.k), raw = dlTimeStr(r), m = /^(\d{2})\.(\d{2})$/.exec(raw), txt = r && r.value_text ? r.value_text : '';
  const chips = [...DL_DOWN_CHIPS, ...(txt && !DL_DOWN_CHIPS.includes(txt) ? [txt] : [])];
  return `<div class="dl-tc dl-tm" data-tk="${f.k}"><div class="dl-th"><span class="dl-tn">${esc(f.l)}</span></div>
    <div class="dl-time">${dlDd('data-h="1"', [...Array(24)].map((_, i) => dlPad(i)), m ? m[1] : '', 'ชม.')}<b>:</b>${dlDd('data-m="1"', [...Array(60)].map((_, i) => dlPad(i)), m ? m[2] : '', 'นาที')}</div>
    <div class="dl-chips">${chips.map(c => `<button type="button" class="dl-chip${c === txt ? ' on' : ''}" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <input type="hidden" data-k="${f.k}" value="${esc(raw)}"></div>`;
}
function dlTimeSync(card) {
  const on = card.querySelector('.dl-chip.on'), h = card.querySelector('[data-h]').value, m = card.querySelector('[data-m]').value;
  card.querySelector('input[data-k]').value = on ? on.dataset.chip : (h || m) ? `${h || '00'}.${m || '00'}` : '';
}
function dlTripRow(t, i) {
  return `<div class="dl-tc"><div class="dl-th"><span class="dl-tn">เที่ยวที่ ${(i || 0) + 1}</span><span class="dl-sub3">1 เที่ยว = 1 คัน</span><span class="dl-sp"></span>${dlDel('data-deltrip', 'ลบเที่ยวนี้')}</div>
    <div class="dl-g2"><label><span>ผู้รับ</span>${dlDd('data-f="buyer"', DL_BUYERS, t.buyer)}</label><label><span>ประเภทรถ</span>${dlDd('data-f="truck"', DL_TRUCKS, t.truck)}</label>
    <label><span>มัด</span><input class="dl-in" data-f="bundles" inputmode="numeric" value="${t.bundles ?? ''}"></label><label><span>น้ำหนัก (กก.)</span><input class="dl-in" data-f="weight_kg" inputmode="decimal" value="${t.weight_kg ?? ''}"></label></div></div>`;
}
function dlPoRow(kind, p) {
  return `<div class="dl-por c2"><label><span>PO</span><input class="dl-in" data-f="po_no" list="dlPoList" value="${esc(p.po_no || '')}"></label><label><span>SUP</span>${dlDd('data-f="sup"', DL_SUPS, p.sup)}</label>${dlDel('data-delpo', 'ลบรายการ')}</div>`;
}
function dlIdleLine(l, i) {
  return `<div class="dl-tc dl-il"><div class="dl-th"><span class="dl-tn">รายการที่ ${i + 1}</span><span class="dl-sp"></span>${dlDel('data-delidle', 'ลบรายการนี้')}</div>
    <div class="dl-g3"><label><span>เครื่อง</span>${dlDd('data-f="m"', ['C1', 'C2', 'C3'], l.m)}</label><label><span>กะ</span>${dlDd('data-f="s"', ['1', '2'], l.s)}</label><label><span>จอดรอ (นาที)</span><input class="dl-in" data-f="min" inputmode="decimal" value="${l.min ?? ''}"></label></div>
    <label class="dl-w"><span>สาเหตุ (ถ้ามี)</span><input class="dl-in" data-f="why" value="${esc(l.why || '')}"></label></div>`;
}
function dlIdleLinesOn(day) {
  const rows = DL.cache.log.filter(r => r.log_date === day && r.section === 'idle' && r.item === 'line').sort((a, b) => Number(a.sub) - Number(b.sub));
  if (rows.length) return rows.map(r => { const [ms, why] = String(r.value_text || '').split('|'), [m, s] = (ms || '').split('/'); return { m, s, min: r.value_num, why }; });
  const w = dlGet('idle', day, 'wait'), mc = dlGet('idle', day, 'mach');
  if (w && w.value_num != null) { const [m, s] = String((mc && mc.value_text) || '').split(',')[0].trim().split('/'); return [{ m, s, min: w.value_num }]; }
  return [{}];
}
function dlRwLine(kind, g, q) {
  return `<div class="dl-ln">${kind === 'g' ? dlDd('data-f="k"', DL.grades || [], g, 'เกรด') : dlDd('data-f="k"', DL_SIZES, g, 'Size')}<input class="dl-in" data-f="q" inputmode="numeric" placeholder="จำนวน" value="${q ?? ''}">${dlDel('data-delln', 'ลบแถว')}</div>`;
}
function dlRwBlock(b, title, day) {
  const get = k => DL.cache.log.filter(r => r.log_date === day && r.section === 'rewind' && r.item === `${b}_${k}`).sort((x, y) => x.id - y.id);
  const gl = get('g'), sl = get('s'), w = dlGet('rewind', day, `${b}_w`);
  const col = (k, h, add, rows) => `<div class="dl-rc"><div class="dl-lb"><b>${h}</b> · จำนวน (ม้วน)</div><div data-lines="${k}">${(rows.length ? rows : [{}]).map(r => dlRwLine(k, r.sub, r.value_num)).join('')}</div><button type="button" class="dl-mini" data-addln="${k}">${dlSvg('plus', 13)}${add}</button></div>`;
  return `<div class="dl-tc dl-rw" data-b="${b}"><div class="dl-th"><b class="dl-rwt">${title}</b><span class="dl-auto" data-tot>รวม 0 ม้วน</span></div>
    <div class="dl-g2" style="gap:14px">${col('g', 'เกรด-แกรม', 'เพิ่มเกรด', gl)}${col('s', 'Size', 'เพิ่ม Size', sl)}</div><div class="dl-chk" data-chk></div>
    <label class="dl-w" style="max-width:230px"><span>น้ำหนักรวม (กก.)</span><input class="dl-in" data-k="${b}_w" inputmode="decimal" value="${w && w.value_num != null ? w.value_num : ''}"></label></div>`;
}
function dlRwSums(blk) {
  const sum = k => [...blk.querySelectorAll(`[data-lines="${k}"] .dl-ln`)].reduce((a, ln) => a + (ln.querySelector('[data-f="k"]').value ? dlNum(ln.querySelector('[data-f="q"]').value) : 0), 0);
  return [sum('g'), sum('s')];
}
function dlRwRefresh(blk) {
  const [g, s] = dlRwSums(blk), c = blk.querySelector('[data-chk]');
  blk.querySelector('[data-tot]').textContent = `รวม ${dlFmtN(g)} ม้วน`;
  if (!g && !s) { c.textContent = ''; c.className = 'dl-chk'; }
  else if (g === s) { c.textContent = `รวมเกรด ${dlFmtN(g)} = รวม Size ${dlFmtN(s)} ✓`; c.className = 'dl-chk ok'; }
  else { c.textContent = `รวมเกรด ${dlFmtN(g)} ไม่เท่ากับ รวม Size ${dlFmtN(s)}`; c.className = 'dl-chk bad'; }
}
function dlIdleRefresh(ov) {
  const sum = [...ov.querySelectorAll('.dl-il [data-f="min"]')].reduce((a, i) => a + dlNum(i.value), 0), w = dlNum((ov.querySelector('[data-k="work"]') || {}).value);
  const el = ov.querySelector('#dlIdleSum'); if (el) el.textContent = `รวมจอดรอ ${dlFmtN(sum)} นาที${w > 0 && sum ? ` · ${(sum / w * 100).toFixed(2)} % ของเวลาทำงาน` : ''}`;
}

// ดึงยอดเบิกม้วนเต็ม/เศษ ต่อเครื่อง/กะ จากรายงานเบิกใช้ (usage_records_raw) + สถานะม้วนจากสต๊อก (stock_balance)
const DL_MACHS = ['C1/1', 'C1/2', 'C2/1', 'C2/2'];
// เกณฑ์ม้วนเต็ม: Dia. ก่อนใช้งาน >= ค่านี้ = ม้วนเต็ม, ต่ำกว่า = ม้วนเศษ  (ค่าชั่วคราว — ปรับให้ตรงกับเกณฑ์ Stock ได้ที่นี่ที่เดียว)
const DL_FULL_DIA = 111;   // Dia.ก่อนใช้งาน ตั้งแต่ค่านี้ = ม้วนเต็ม (ค่าที่ตรงกับ Excel วันที่ 1/12/2569 — ปรับได้ที่เดียว)
async function dlConvAuto(day) {
  const rows = await fetchAllRows(() => supabase.from('usage_records_raw').select('id, corrugator_no, doc_shift, roll_ssn, dimeter, used_kgs').eq('usage_date', day).eq('is_valid', true).order('id'));
  // 1 ม้วนที่นับ = เลขม้วน + Dia.ก่อนใช้งาน ที่ต่างกัน (เบิกใหม่หลังรับคืนที่ Dia. เล็กลง = นับเป็นอีกม้วน)
  // ตัดซ้ำเฉพาะเลขม้วน + Dia. เท่ากัน ในเครื่อง/กะเดียวกัน
  const seen = {}, v = {}; DL_MACHS.forEach(m => { seen[m] = new Set(); v['full_' + m] = 0; v['part_' + m] = 0; });
  let noDia = 0, unused = 0;
  rows.forEach(r => {
    const m = `${String(r.corrugator_no || '').trim()}/${String(r.doc_shift || '').trim()}`;
    if (!seen[m]) return;
    if (r.used_kgs != null && r.used_kgs !== '' && Number(r.used_kgs) === 0) { unused++; return; }   // เบิกแล้วรับคืนเท่าเดิม (ไม่ได้ใช้) ไม่นับ
    const d = Number(r.dimeter); if (r.dimeter == null || r.dimeter === '' || isNaN(d)) { noDia++; return; }
    const key = String(r.roll_ssn || r.id) + '|' + d; if (seen[m].has(key)) return; seen[m].add(key);
    v[(d >= DL_FULL_DIA ? 'full_' : 'part_') + m]++;
  });
  return { rows: rows.length, noDia, unused, v };
}

// ───────────────── หน้าต่างกรอก ─────────────────
async function dlOpenEntry(day, editing) {
  if (DL.sec === 'weigh') return dlWeighEntry(day, editing);
  const sec = dlSec(DL.sec), F = dlFields(sec, true);
  let body = '', wide = 600;
  if (sec.k === 'rewind') await dlLoadGrades();
  if (sec.k === 'receive') await dlLoadPoList();
  if (sec.k === 'trips') {
    const rows = dlTripsOn(day); body = `<div id="dlTrips">${(rows.length ? rows : [{}]).map(dlTripRow).join('')}</div>
      <div class="dl-add"><button type="button" data-addtrip>${dlSvg('plus')}เพิ่มเที่ยว</button><span>วันเดียวมีหลายเที่ยวได้</span></div>`;
  } else if (sec.k === 'down') {
    wide = 580; body = `<div class="dl-sub">เลือก ชั่วโมง : นาที ที่เลิกเครื่อง หรือกดปุ่มสถานะแทน (ถ้าเลือกสถานะ จะไม่ใช้เวลา)</div>` + sec.fields.map(f => dlTimeCard(f, day)).join('');
  } else if (sec.k === 'idle') {
    const w = dlGet('idle', day, 'work');
    body = `<div style="max-width:250px"><label class="dl-fl"><span>เวลาทำงานรวม (นาที)</span><input class="dl-in" data-k="work" inputmode="decimal" value="${w && w.value_num != null ? w.value_num : ''}"></label></div>
      <div class="dl-gh">รายการจอดรอ <span class="dl-sub3">ถ้าจอดรอหลายเครื่อง/หลายกะ ให้เพิ่มทีละรายการ</span></div><div id="dlIdle">${dlIdleLinesOn(day).map(dlIdleLine).join('')}</div>
      <div class="dl-add"><button type="button" data-addidle>${dlSvg('plus')}เพิ่มรายการ</button></div><div class="dl-chk" id="dlIdleSum" style="margin-top:12px"></div>`;
  } else if (sec.k === 'rewind') {
    wide = 700; body = dlRwBlock('out', 'เบิกกรอ', day) + dlRwBlock('in', 'รับกรอ', day);
  } else if (sec.k === 'conveyer') {
    wide = 640;
    body = `<div class="dl-sub" id="dlConvNote">กำลังดึงยอดเบิกม้วนเต็ม/เศษจากรายงานเบิกใช้...</div>` + DL_MACHS.map(m => { const [c, s] = m.split('/');
      return `<div class="dl-tc"><div class="dl-th"><span class="dl-tn">${c} กะ ${s}</span></div><div class="dl-g3">${dlIn({ k: 'full_' + m, l: 'เบิกม้วนเต็ม (อัตโนมัติ)', type: 'num' }, dlVal('conveyer', day, { k: 'full_' + m, type: 'num' }), true)}${dlIn({ k: 'part_' + m, l: 'เบิกม้วนเศษ (อัตโนมัติ)', type: 'num' }, dlVal('conveyer', day, { k: 'part_' + m, type: 'num' }), true)}${dlIn({ k: 'feed_' + m, l: 'ป้อนผ่านราง (กรอก)', type: 'num' }, dlVal('conveyer', day, { k: 'feed_' + m, type: 'num' }))}</div></div>`; }).join('')
      + `<div style="max-width:250px">${dlIn({ k: 'cnt', l: 'เครื่องนับ จำนวน (ม้วน)', type: 'num' }, dlVal('conveyer', day, { k: 'cnt', type: 'num' }))}</div>`;
  } else if (sec.kind === 'grid') {
    const groups = []; F.forEach(f => { const g = f.g || ''; let o = groups.find(x => x.g === g); if (!o) { o = { g, fs: [] }; groups.push(o); } o.fs.push(f); });
    if (sec.k === 'fuel') wide = 680;
    body = (F.length ? groups.map(o => `${o.g ? `<div class="dl-gh">${esc(o.g)}</div>` : ''}<div class="dl-fg${sec.k === 'fuel' ? ' dl-fg3' : ''}">${o.fs.map(f => dlIn(f, dlVal(sec.k, day, f))).join('')}</div>`).join('') : '<div class="dl-empty">ยังไม่มีหัวข้อ</div>');
    if (sec.hint) body += `<div class="dl-hint">${esc(sec.hint)}</div>`;
    if (sec.po) {
      const po = dlPoOn(day).filter(p => p.kind === 'recv');
      body += `<datalist id="dlPoList">${DL.poList.map(p => `<option value="${esc(p)}">`).join('')}</datalist><div class="dl-gh">${DL_KIND.recv} <span class="dl-sub3">PO ที่รับเข้าในเดือนนี้เลือกจากรายการได้ หรือพิมพ์เอง</span> <button type="button" class="dl-mini" data-addpo="recv">${dlSvg('plus', 13)}เพิ่ม</button></div><div class="dl-pot" data-kind="recv">${po.map(p => dlPoRow('recv', p)).join('')}</div>`;
    }
  } else {
    await dlLoadEmps();
    const emps = DL.emps.filter(e => e.status === 'Active' || DL.cache.log.some(r => r.log_date === day && r.section === 'hours' && r.item === String(e.id)));
    const v = (e, s) => { const r = dlGet('hours', day, String(e.id), s); return r && r.value_num != null ? r.value_num : ''; };
    body = `<div class="dl-sub2"><input class="dl-q" id="dlQ" placeholder="ค้นหาชื่อ / รหัส"><span class="dl-sp"></span><button type="button" data-all8>${dlSvg('user')}ทุกคน 8 ชม.</button></div>
      <div class="dl-er dl-erh"><span>พนักงาน</span><span>ทำงาน (ชม.)</span><span>OT ปกติ</span><span>OT สนับสนุน</span><span></span></div>
      <div id="dlHours">${emps.map(e => { const more = [1, 2, 3, 4].some(i => v(e, 'ot' + i) !== '');
        return `<div class="dl-ee" data-e="${e.id}" data-name="${esc(e.full_name)}" data-q="${esc((e.full_name + ' ' + e.emp_code).toLowerCase())}"><div class="dl-er"><div class="dl-en"><b>${esc(e.full_name)}</b><small>${esc(e.emp_code)}</small></div>
          <input class="dl-in" data-s="work" inputmode="decimal" value="${v(e, 'work')}"><input class="dl-in" data-s="ot" inputmode="decimal" value="${v(e, 'ot')}"><input class="dl-in" data-s="ots" inputmode="decimal" value="${v(e, 'ots')}">
          <button type="button" class="dl-mt2${more ? ' open' : ''}" data-more title="OT1-OT4 (ปกติไม่ใช้)"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button></div>
          <div class="dl-more${more ? '' : ' hidden'}"><div class="dl-lb">OT พิเศษ (ปกติไม่ใช้)</div><div class="dl-g4">${[1, 2, 3, 4].map(i => `<label><span>OT${i}</span><input class="dl-in" data-s="ot${i}" inputmode="decimal" value="${v(e, 'ot' + i)}"></label>`).join('')}</div></div></div>`; }).join('')}</div>`;
  }
  const ov = dlOverlay(`<div class="dl-mh">${editing ? 'แก้ไขข้อมูล' : 'กรอกข้อมูล'} · ${esc(sec.t)} · ${dlThDate(day)}</div><div class="dl-mb">${body}<div id="dlErr" class="dl-perr" style="text-align:left"></div></div>
    <div class="dl-mf">${editing && dlCanModify() ? `<button type="button" class="dl-del" data-del>${dlSvg('trash')}ลบข้อมูลวันนี้</button>` : ''}<span class="dl-sp"></span><button type="button" data-x>ยกเลิก</button><button type="button" class="primary" data-save>${dlSvg('save')}บันทึก</button></div>`, wide);
  const err = m => { ov.querySelector('#dlErr').textContent = m; };
  ov.querySelectorAll('.dl-rw').forEach(dlRwRefresh); if (sec.k === 'idle') dlIdleRefresh(ov);
  if (sec.k === 'conveyer') dlConvAuto(day).then(o => {
    const n = ov.querySelector('#dlConvNote'); if (!n || !ov.isConnected) return;
    Object.entries(o.v).forEach(([k, val]) => { const i = ov.querySelector(`[data-k="${k}"]`); if (i) i.value = val; });
    if (!o.rows) { ov.querySelectorAll('.dl-lock').forEach(i => { i.readOnly = false; i.classList.remove('dl-lock'); }); n.textContent = 'ไม่พบข้อมูลเบิกใช้ของวันนี้ในรายงานเบิกใช้ — กรอกเองได้ (ถ้านำเข้ารายงานแล้วให้ปิดแล้วเปิดใหม่)'; }
    else n.textContent = `ดึงจากรายงานเบิกใช้ ${dlThDate(day)} แล้ว (${o.rows} รายการ) · แยกเต็ม/เศษจาก Dia.ก่อนใช้งาน (เต็ม = ตั้งแต่ ${DL_FULL_DIA})` + (o.unused ? ` · ไม่นับ ${o.unused} ม้วนที่เบิกแล้วรับคืนเท่าเดิม` : '') + (o.noDia ? ` · ${o.noDia} รายการไม่มี Dia. จึงไม่ถูกนับ` : '');
  }).catch(e => { const n = ov.querySelector('#dlConvNote'); if (n) n.textContent = 'ดึงจากรายงานเบิกใช้ไม่สำเร็จ (' + (e.message || e) + ') — กรอกเองได้'; ov.querySelectorAll('.dl-lock').forEach(i => { i.readOnly = false; i.classList.remove('dl-lock'); }); });
  ov.addEventListener('input', e => {
    if (e.target.id === 'dlQ') { const q = e.target.value.trim().toLowerCase(); ov.querySelectorAll('#dlHours .dl-ee').forEach(tr => { tr.style.display = !q || tr.dataset.q.includes(q) ? '' : 'none'; }); }
    const blk = e.target.closest('.dl-rw'); if (blk) dlRwRefresh(blk);
    if (e.target.closest('#dlIdle') || e.target.dataset.k === 'work') dlIdleRefresh(ov);
  });
  ov.addEventListener('change', e => {
    const card = e.target.closest('.dl-tm'); if (card) { const h = card.querySelector('[data-h]').value, m = card.querySelector('[data-m]').value; if (h || m) card.querySelectorAll('.dl-chip.on').forEach(c => c.classList.remove('on')); dlTimeSync(card); }
    const blk = e.target.closest('.dl-rw'); if (blk) dlRwRefresh(blk);
  });
  ov.addEventListener('click', async e => {
    if (!e.target.closest('.dl-pop') && !e.target.closest('[data-dd]')) dlDdClose();
    if (e.target === ov) return;                       // คลิกพื้นหลังไม่ปิด (กันกรอกค้างหาย)
    const dd = e.target.closest('[data-dd]'); if (dd) { dlDdOpen(ov, dd); return; }
    const t = e.target.closest('button'); if (!t) return;
    const chip = t.dataset.chip;
    if (chip !== undefined) { const card = t.closest('.dl-tm'), was = t.classList.contains('on'); card.querySelectorAll('.dl-chip.on').forEach(c => c.classList.remove('on')); if (!was) { t.classList.add('on'); card.querySelectorAll('.dl-dd').forEach(d => dlDdSet(d, '')); } dlTimeSync(card); return; }
    if (t.hasAttribute('data-x')) ov.remove();
    else if (t.dataset.addtrip !== undefined) { const tb = ov.querySelector('#dlTrips'); tb.insertAdjacentHTML('beforeend', dlTripRow({}, tb.children.length)); }
    else if (t.dataset.deltrip !== undefined) { const tb = ov.querySelector('#dlTrips'), tr = t.closest('.dl-tc'); if (tb.children.length === 1) { tr.querySelectorAll('.dl-dd').forEach(d => dlDdSet(d, '')); tr.querySelectorAll('input.dl-in').forEach(i => { i.value = ''; }); } else { tr.remove(); [...tb.children].forEach((r, i) => { r.querySelector('.dl-tn').textContent = 'เที่ยวที่ ' + (i + 1); }); } }
    else if (t.dataset.addidle !== undefined) { const tb = ov.querySelector('#dlIdle'); tb.insertAdjacentHTML('beforeend', dlIdleLine({}, tb.children.length)); }
    else if (t.dataset.delidle !== undefined) { const tb = ov.querySelector('#dlIdle'), tr = t.closest('.dl-il'); if (tb.children.length === 1) { tr.querySelectorAll('.dl-dd').forEach(d => dlDdSet(d, '')); tr.querySelectorAll('input.dl-in').forEach(i => { i.value = ''; }); } else { tr.remove(); [...tb.children].forEach((r, i) => { r.querySelector('.dl-tn').textContent = 'รายการที่ ' + (i + 1); }); } dlIdleRefresh(ov); }
    else if (t.dataset.addln) { const box = t.closest('.dl-rw').querySelector(`[data-lines="${t.dataset.addln}"]`); box.insertAdjacentHTML('beforeend', dlRwLine(t.dataset.addln)); }
    else if (t.dataset.delln !== undefined) { const ln = t.closest('.dl-ln'), box = ln.parentElement, blk = t.closest('.dl-rw'); if (box.children.length === 1) { dlDdSet(ln.querySelector('.dl-dd'), ''); ln.querySelector('[data-f="q"]').value = ''; } else ln.remove(); dlRwRefresh(blk); }
    else if (t.dataset.addpo) { ov.querySelector('.dl-pot').insertAdjacentHTML('beforeend', dlPoRow('recv', {})); }
    else if (t.dataset.delpo !== undefined) t.closest('.dl-por').remove();
    else if (t.dataset.more !== undefined) { const ee = t.closest('.dl-ee'); ee.querySelector('.dl-more').classList.toggle('hidden'); t.classList.toggle('open'); }
    else if (t.dataset.all8 !== undefined) ov.querySelectorAll('#dlHours .dl-ee').forEach(tr => { if (tr.style.display === 'none') return; const w = tr.querySelector('[data-s="work"]'); if (w && !w.value.trim()) w.value = '8'; });
    else if (t.dataset.save !== undefined) {
      let pay; try { pay = dlCollect(ov, sec, day); } catch (x) { err(x.message); return; }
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

// ═══════════════ สุ่มชั่งน้ำหนักม้วนรับเข้า (เก็บใน daily_log: item = เลขม้วน, sub = real/sys/grade/size/sup) ═══════════════
const dlSupOf = x => { const u = String(x || '').toUpperCase(); return u.includes('MKP') ? 'MKP' : u.includes('EKP') ? 'EKP' : (String(x || '').trim() || 'อื่น ๆ'); };
function dlWeighRows() {
  const m = new Map();
  DL.cache.log.filter(r => r.section === 'weigh').forEach(r => {
    const k = r.log_date + '|' + r.item; let o = m.get(k);
    if (!o) { o = { d: r.log_date, sn: r.item, sup: '', g: '', z: null, sys: null, real: null }; m.set(k, o); }
    if (r.sub === 'real') o.real = r.value_num == null ? null : Number(r.value_num);
    else if (r.sub === 'sys') o.sys = r.value_num == null ? null : Number(r.value_num);
    else if (r.sub === 'grade') o.g = r.value_text || '';
    else if (r.sub === 'size') o.z = r.value_num == null ? null : Number(r.value_num);
    else if (r.sub === 'sup') o.sup = r.value_text || '';
  });
  return [...m.values()].filter(o => o.real != null).sort((a, b) => a.d.localeCompare(b.d));
}
const dlDiff = (real, sys) => { if (real == null || sys == null || real === '' || isNaN(real)) return '<span class="dl-df none">—</span>'; const v = Math.round((real - sys) * 100) / 100; return v < 0 ? `<span class="dl-df neg">- ${dlFmtN(Math.abs(v))}</span>` : v > 0 ? `<span class="dl-df pos">+ ${dlFmtN(v)}</span>` : '<span class="dl-df zer">0</span>'; };
function dlWeighKpi(done, nd) {
  const rows = dlWeighRows(), n = s => rows.filter(r => r.sup === s).length, neg = rows.filter(r => r.sys != null && r.real < r.sys).length;
  return [['#0f9d6b', 'สุ่มชั่ง MKP', n('MKP'), 'ม้วน'], ['#e8700a', 'สุ่มชั่ง EKP', n('EKP'), 'ม้วน'], ['#c62828', 'ระบบมากกว่าชั่งจริง', neg, 'ม้วน'], ['#1d6bea', 'วันที่บันทึกแล้ว', done, `/ ${nd} วัน`]];
}
function dlWeighHtml() {
  const rows = dlWeighRows(), canFill = dlCanEdit(), canMod = dlCanModify();
  const groups = [{ n: 'MKP', c: 'm', rows: rows.filter(r => r.sup === 'MKP') }, { n: 'EKP', c: 'e', rows: rows.filter(r => r.sup === 'EKP') }];
  const oth = rows.filter(r => r.sup !== 'MKP' && r.sup !== 'EKP'); if (oth.length) groups.push({ n: 'อื่น ๆ', c: 'o', rows: oth });
  const blk = g => {
    const neg = g.rows.filter(r => r.sys != null && r.real < r.sys).length, tot = g.rows.reduce((a, r) => a + (r.sys == null ? 0 : r.real - r.sys), 0);
    let h = `<div class="dl-wblk"><div class="dl-wsh ${g.c}">${g.n}<em>สุ่มชั่ง ${g.rows.length} ม้วน · ระบบมากกว่า ${neg} ม้วน · ผลต่างรวม ${tot > 0 ? '+' : ''}${dlFmtN(tot)} กก.</em></div>
      <div class="dl-wrap dl-wrap2"><table class="data-table dl-wt"><thead><tr><th class="l">เลขม้วน</th><th>เกรด</th><th>ขนาด</th><th>นน.ในระบบ</th><th>ชั่งจริง</th><th>ผลต่าง</th></tr></thead><tbody>`;
    if (!g.rows.length) h += '<tr><td colspan="6" class="dl-empty" style="padding:22px">ยังไม่มีข้อมูล</td></tr>';
    let last = '';
    g.rows.forEach(r => {
      if (r.d !== last) { last = r.d; const c = g.rows.filter(x => x.d === r.d).length;
        h += `<tr class="dl-bandr"><td class="dl-band" colspan="6"><span class="dl-bn">วันที่ ${Number(r.d.slice(8))} <em>${c} ม้วน</em></span>${canMod ? `<button type="button" class="dl-ib2" data-act="edit" data-day="${r.d}" title="แก้ไขข้อมูลวันที่ ${dlThDate(r.d)}">${dlSvg('pen', 14)}</button>` : ''}</td></tr>`; }
      h += `<tr><td class="l dl-wsn2">${esc(r.sn)}</td><td>${esc(r.g)}</td><td>${r.z == null ? '' : r.z}</td><td class="r">${r.sys == null ? '' : dlFmtN(r.sys)}</td><td class="r"><b>${dlFmtN(r.real)}</b></td><td>${dlDiff(r.real, r.sys)}</td></tr>`;
    });
    return h + '</tbody></table></div></div>';
  };
  return `<div class="dl-wbar">${canFill ? `<button type="button" class="dl-b fill" data-act="pick">${dlSvg('plus')}กรอกข้อมูลสุ่มชั่ง</button>` : ''}<span class="dl-hint" style="margin:0">เลือกวันที่ แล้วพิมพ์เลขม้วนทีละบรรทัด · ผลต่าง = ชั่งจริง − น้ำหนักในระบบ (ระบบมากกว่า = สีแดง)</span></div><div class="dl-wgrid">${groups.map(blk).join('')}</div>`;
}
function dlWeighPick(btn) {
  const was = document.querySelector('.dl-ypop'); document.querySelectorAll('.dl-ypop').forEach(p => p.remove()); if (was) return;
  const r = btn.getBoundingClientRect(), days = dlDays(), today = new Date().toISOString().slice(0, 10), off = (new Date(DL.ym + '-01').getDay() + 6) % 7;
  const pop = document.createElement('div'); pop.className = 'dl-pop dl-ypop dl-dpick';
  pop.innerHTML = '<div class="dl-dph">เลือกวันที่ต้องการกรอก / แก้ไข</div><div class="dl-dpg">' + ['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map(x => `<b>${x}</b>`).join('') + '<i></i>'.repeat(off) +
    days.map(d => { const has = dlHasDay('weigh', d), fut = d > today; return `<span class="dl-dpd${has ? ' has' : ''}${fut ? ' dis' : ''}" data-d="${d}">${Number(d.slice(8))}</span>`; }).join('') + '</div><div class="dl-dpn"><i class="has"></i> บันทึกแล้ว</div>';
  pop.style.left = Math.min(r.left, window.innerWidth - 300) + 'px'; pop.style.top = (r.bottom + 4) + 'px';
  document.body.appendChild(pop);
  pop.addEventListener('click', e => {
    const o = e.target.closest('[data-d]'); if (!o || o.classList.contains('dis')) return;
    const d = o.dataset.d, has = dlHasDay('weigh', d); pop.remove();
    if (has && !dlCanModify()) { dlMsg(DL_ERR.NO_EDIT_PERMISSION, true); return; }
    dlOpenEntry(d, has);
  });
}
async function dlWeighEntry(day, editing) {
  const sec = dlSec('weigh');
  let rolls = [];
  try { rolls = await fetchAllRows(() => supabase.from('receive_rolls').select('sn,supplier,grade,width,kgs').eq('rec_date', day).order('sn')); }
  catch (e) { dlMsg('ดึงรายการรับเข้าของวันนี้ไม่สำเร็จ: ' + (e.message || e), true); return; }
  const key = x => String(x || '').trim().toUpperCase(), idx = new Map();
  rolls.forEach(r => { const sn = String(r.sn || '').trim(); if (sn) idx.set(key(sn), { sn, sup: dlSupOf(r.supplier), g: r.grade || '', z: r.width == null ? '' : Number(r.width), sys: r.kgs == null ? null : Number(r.kgs) }); });
  const old = editing ? dlWeighRows().filter(r => r.d === day) : [];
  old.forEach(r => { if (!idx.has(key(r.sn))) idx.set(key(r.sn), { sn: r.sn, sup: r.sup, g: r.g, z: r.z == null ? '' : r.z, sys: r.sys }); });
  const all = [...idx.values()];
  const supChip = s => s ? `<span class="dl-sc ${s === 'MKP' ? 'm' : s === 'EKP' ? 'e' : 'o'}">${esc(s)}</span>` : '';
  const rowHtml = (o, i) => {
    o = o || {};
    return `<tr class="dl-wr" data-sn="${esc(o.sn || '')}" data-ok="${o.sn ? 1 : ''}" data-sup="${esc(o.sup || '')}" data-g="${esc(o.g || '')}" data-z="${o.z == null ? '' : o.z}" data-sys="${o.sys == null ? '' : o.sys}">
      <td class="dl-wn">${i + 1}</td><td class="l"><input class="dl-in dl-wi" data-wsn autocomplete="off" placeholder="พิมพ์เลขม้วน…" value="${esc(o.sn || '')}"></td>
      <td data-c="sup">${supChip(o.sup)}</td><td data-c="g">${esc(o.g || '')}</td><td data-c="z">${o.z == null ? '' : o.z}</td><td class="r" data-c="sys">${o.sys == null ? '' : dlFmtN(o.sys)}</td>
      <td><input class="dl-in dl-wi r" data-wreal inputmode="decimal" placeholder="กรอก" value="${o.real == null ? '' : o.real}"></td><td data-c="df">${o.real != null ? dlDiff(o.real, o.sys) : '<span class="dl-df none">—</span>'}</td>
      <td><button type="button" class="dl-x" data-delw title="ลบบรรทัด">${dlSvg('trash', 15)}</button></td></tr>`;
  };
  const init = old.length ? old.map((r, i) => rowHtml(r, i)).join('') + rowHtml(null, old.length) : [0, 1, 2].map(i => rowHtml(null, i)).join('');
  const body = `<div class="dl-sub" style="text-align:left">พิมพ์เลขม้วนทีละบรรทัด — พิมพ์ไม่กี่ตัวระบบจะแสดงเลขที่ตรงจากรายการรับเข้า ${dlThDate(day)} ให้เลือก (รับเข้าวันนี้ ${all.length} ม้วน) แล้ว ผู้ขาย / เกรด / ขนาด / นน.ในระบบ จะขึ้นเอง กด <b>Enter</b> เพื่อไปกรอก "ชั่งจริง" และ Enter อีกครั้งเพื่อขึ้นบรรทัดใหม่</div>
    ${all.length ? '' : '<div class="dl-chk bad">ไม่พบรายการรับเข้าของวันที่นี้ในหน้ารับม้วนกระดาษเข้าคลัง — เลขม้วนจะเลือกไม่ได้ (นำเข้าไฟล์รับเข้าวันนั้นก่อน)</div>'}
    <div class="dl-wscroll"><table class="data-table dl-wtab"><thead><tr><th style="width:34px">#</th><th class="l" style="width:190px">เลขม้วน</th><th style="width:76px">ผู้ขาย</th><th>เกรด</th><th>ขนาด</th><th>นน.ในระบบ (กก.)</th><th style="width:130px">ชั่งจริง (กก.)</th><th style="width:90px">ผลต่าง</th><th style="width:34px"></th></tr></thead><tbody id="dlWRows">${init}</tbody></table></div>
    <div class="dl-add"><button type="button" data-waddrow>${dlSvg('plus')}เพิ่มบรรทัด</button><button type="button" data-wpaste>วางเลขม้วนหลายเลขพร้อมกัน</button><span id="dlWSum"></span></div>
    <div id="dlWPaste" class="hidden"><textarea class="dl-in dl-wta" id="dlWTa" placeholder="วางเลขม้วนที่นี่ (คั่นด้วยเว้นวรรค จุลภาค หรือขึ้นบรรทัดใหม่)"></textarea><div class="dl-add"><button type="button" class="primary" data-wpadd>เพิ่มลงตาราง</button><span id="dlWPMsg"></span></div></div>`;
  const ov = dlOverlay(`<div class="dl-mh">${editing ? 'แก้ไขข้อมูล' : 'กรอกข้อมูล'} · ${esc(sec.t)} · ${dlThDate(day)}</div><div class="dl-mb">${body}<div id="dlErr" class="dl-perr" style="text-align:left"></div></div>
    <div class="dl-mf">${editing && dlCanModify() ? `<button type="button" class="dl-del" data-del>${dlSvg('trash')}ลบข้อมูลวันนี้</button>` : ''}<span class="dl-sp"></span><button type="button" data-x>ยกเลิก</button><button type="button" class="primary" data-save>${dlSvg('save')}บันทึก</button></div>`, 1000);
  const err = m => { ov.querySelector('#dlErr').textContent = m; };
  const tb = ov.querySelector('#dlWRows'), num = v => { const n = Number(String(v).replace(/,/g, '').trim()); return String(v).trim() === '' || isNaN(n) ? null : n; };
  const renum = () => [...tb.children].forEach((r, i) => { r.querySelector('.dl-wn').textContent = i + 1; });
  const closeSg = () => ov.querySelectorAll('.dl-sg').forEach(x => x.remove());
  const apply = (tr, rec) => {
    tr.dataset.sn = rec.sn; tr.dataset.ok = '1'; tr.dataset.sup = rec.sup; tr.dataset.g = rec.g; tr.dataset.z = rec.z; tr.dataset.sys = rec.sys == null ? '' : rec.sys;
    tr.querySelector('[data-wsn]').value = rec.sn; tr.querySelector('[data-wsn]').classList.remove('bad');
    tr.querySelector('[data-c="sup"]').innerHTML = supChip(rec.sup); tr.querySelector('[data-c="g"]').textContent = rec.g; tr.querySelector('[data-c="z"]').textContent = rec.z;
    tr.querySelector('[data-c="sys"]').textContent = rec.sys == null ? '' : dlFmtN(rec.sys); refresh(tr);
  };
  const clear = tr => { tr.dataset.ok = ''; tr.dataset.sn = ''; ['sup', 'g', 'z', 'sys'].forEach(k => { tr.querySelector(`[data-c="${k}"]`).innerHTML = ''; tr.dataset[k] = ''; }); tr.querySelector('[data-c="df"]').innerHTML = '<span class="dl-df none">—</span>'; };
  const refresh = tr => {
    const real = num(tr.querySelector('[data-wreal]').value), sys = tr.dataset.sys === '' ? null : Number(tr.dataset.sys);
    tr.querySelector('[data-c="df"]').innerHTML = tr.dataset.ok ? dlDiff(real, sys) : '<span class="dl-df none">—</span>';
    tr.classList.toggle('dl-wneg', !!(tr.dataset.ok && real != null && sys != null && real < sys)); sum();
  };
  const sum = () => {
    const rs = [...tb.children], n = rs.filter(r => r.dataset.ok && num(r.querySelector('[data-wreal]').value) != null).length, neg = rs.filter(r => r.classList.contains('dl-wneg')).length;
    ov.querySelector('#dlWSum').innerHTML = `กรอกแล้ว <b>${n}</b> ม้วน${neg ? ` · <span class="dl-df neg">ระบบมากกว่าชั่งจริง ${neg} ม้วน</span>` : ''}`;
  };
  const addRow = (focus) => { tb.insertAdjacentHTML('beforeend', rowHtml(null, tb.children.length)); const tr = tb.lastElementChild; if (focus) tr.querySelector('[data-wsn]').focus(); return tr; };
  const used = (exceptTr) => new Set([...tb.children].filter(r => r !== exceptTr && r.dataset.ok).map(r => key(r.dataset.sn)));
  let sgIdx = -1;
  const showSg = inp => {
    closeSg(); const tr = inp.closest('tr'), q = key(inp.value); if (!q) return;
    const u = used(tr), hit = all.filter(r => key(r.sn).includes(q) && !u.has(key(r.sn))).slice(0, 8); sgIdx = hit.length ? 0 : -1;
    const b = inp.getBoundingClientRect(), box = document.createElement('div'); box.className = 'dl-sg';
    box.innerHTML = hit.length ? hit.map((r, i) => `<div class="dl-sgi${i === 0 ? ' h' : ''}" data-sn="${esc(r.sn)}"><b>${esc(r.sn)}</b><span>${esc(r.g)} · ${r.z}</span>${supChip(r.sup)}<i>${r.sys == null ? '' : dlFmtN(r.sys)}</i></div>`).join('') : '<div class="dl-sgn">ไม่พบเลขม้วนนี้ในรับเข้าวันนี้</div>';
    box.style.left = b.left + 'px'; box.style.top = (b.bottom + 3) + 'px'; ov.appendChild(box);
    box.addEventListener('mousedown', e => { e.preventDefault(); const it = e.target.closest('.dl-sgi'); if (!it) return; apply(tr, idx.get(key(it.dataset.sn))); closeSg(); tr.querySelector('[data-wreal]').focus(); });
  };
  const settle = inp => {   // เมื่อออกจากช่องเลขม้วน: ถ้าตรงเป๊ะให้ใช้เลย ไม่ตรงให้ขึ้นแดง
    const tr = inp.closest('tr'), v = inp.value.trim();
    if (!v) { clear(tr); inp.classList.remove('bad'); sum(); return; }
    if (tr.dataset.ok && key(tr.dataset.sn) === key(v)) return;
    const rec = idx.get(key(v)); if (rec && !used(tr).has(key(rec.sn))) { apply(tr, rec); inp.classList.remove('bad'); } else { clear(tr); inp.classList.add('bad'); }
  };
  ov.addEventListener('input', e => {
    const t = e.target;
    if (t.matches('[data-wsn]')) { const tr = t.closest('tr'); if (tr.dataset.ok && key(tr.dataset.sn) !== key(t.value)) clear(tr); t.classList.remove('bad'); showSg(t); sum(); }
    else if (t.matches('[data-wreal]')) refresh(t.closest('tr'));
  });
  ov.addEventListener('keydown', e => {
    const t = e.target;
    if (t.matches('[data-wsn]')) {
      const items = [...ov.querySelectorAll('.dl-sgi')];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!items.length) return; e.preventDefault(); sgIdx = (sgIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items.forEach((x, i) => x.classList.toggle('h', i === sgIdx)); }
      else if (e.key === 'Enter') {
        e.preventDefault(); const tr = t.closest('tr');
        if (items.length && sgIdx >= 0) apply(tr, idx.get(key(items[sgIdx].dataset.sn))); else settle(t);
        closeSg(); if (tr.dataset.ok) tr.querySelector('[data-wreal]').focus();
      } else if (e.key === 'Escape') closeSg();
    } else if (t.matches('[data-wreal]') && e.key === 'Enter') {
      e.preventDefault(); const tr = t.closest('tr'), nx = tr.nextElementSibling; (nx || addRow(false)).querySelector('[data-wsn]').focus();
    }
  });
  ov.addEventListener('focusout', e => { if (e.target.matches('[data-wsn]')) { closeSg(); settle(e.target); } });
  ov.addEventListener('click', async e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-x')) ov.remove();
    else if (t.dataset.waddrow !== undefined) addRow(true);
    else if (t.dataset.delw !== undefined) { const tr = t.closest('tr'); if (tb.children.length === 1) { clear(tr); tr.querySelector('[data-wsn]').value = ''; tr.querySelector('[data-wreal]').value = ''; refresh(tr); } else { tr.remove(); renum(); sum(); } }
    else if (t.dataset.wpaste !== undefined) ov.querySelector('#dlWPaste').classList.toggle('hidden');
    else if (t.dataset.wpadd !== undefined) {
      const toks = [...new Set((ov.querySelector('#dlWTa').value || '').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean))], miss = [], u = used(null); let ok = 0;
      toks.forEach(tk => { const rec = idx.get(key(tk)); if (!rec) { miss.push(tk); return; } if (u.has(key(rec.sn))) return; u.add(key(rec.sn));
        let tr = [...tb.children].find(r => !r.dataset.ok && !r.querySelector('[data-wsn]').value.trim()); if (!tr) tr = addRow(false); apply(tr, rec); ok++; });
      renum(); ov.querySelector('#dlWPMsg').innerHTML = `<span style="color:#14935a;font-weight:700">เพิ่ม ${ok} ม้วน</span>${miss.length ? ` · <span style="color:#c62828;font-weight:700">ไม่พบ ${miss.length} เลข: ${esc(miss.slice(0, 6).join(', '))}${miss.length > 6 ? ' …' : ''}</span>` : ''}`;
      if (ok) ov.querySelector('#dlWTa').value = miss.join('\n'); const first = [...tb.children].find(r => r.dataset.ok && num(r.querySelector('[data-wreal]').value) == null); if (first && ok) first.querySelector('[data-wreal]').focus();
    }
    else if (t.dataset.save !== undefined) {
      const log = [], seen = new Set();
      for (const tr of tb.children) {
        const inp = tr.querySelector('[data-wsn]'), v = inp.value.trim(), rawReal = tr.querySelector('[data-wreal]').value;
        if (!v && String(rawReal).trim() === '') continue;
        if (!tr.dataset.ok) { err(`เลขม้วน "${v || '(ว่าง)'}" ไม่พบในรายการรับเข้าวันที่ ${dlThDate(day)}`); inp.focus(); return; }
        const real = num(rawReal);
        if (String(rawReal).trim() !== '' && real == null) { err(`"ชั่งจริง" ของ ${tr.dataset.sn} ต้องเป็นตัวเลข`); return; }
        if (real == null) continue;
        if (real <= 0) { err(`"ชั่งจริง" ของ ${tr.dataset.sn} ต้องมากกว่า 0`); return; }
        if (seen.has(key(tr.dataset.sn))) { err(`เลขม้วน ${tr.dataset.sn} ซ้ำกันในตาราง`); return; } seen.add(key(tr.dataset.sn));
        const sn = tr.dataset.sn;
        log.push({ item: sn, sub: 'real', num: real, text: null }, { item: sn, sub: 'sup', num: null, text: tr.dataset.sup || null }, { item: sn, sub: 'grade', num: null, text: tr.dataset.g || null });
        if (tr.dataset.sys !== '') log.push({ item: sn, sub: 'sys', num: Number(tr.dataset.sys), text: null });
        if (tr.dataset.z !== '' && !isNaN(Number(tr.dataset.z))) log.push({ item: sn, sub: 'size', num: Number(tr.dataset.z), text: null });
      }
      if (!log.length) { err('ยังไม่ได้กรอกน้ำหนักชั่งจริงของม้วนใดเลย'); return; }
      t.disabled = true; err('');
      const { data, error } = await supabase.rpc('daily_save_day', { p_date: day, p_section: 'weigh', p_log: log, p_trips: [], p_po: [] });
      t.disabled = false;
      if (error) { err('บันทึกไม่สำเร็จ: ' + error.message); return; }
      if (data !== 'OK') { err(data === 'BAD_SECTION' ? 'ฐานข้อมูลยังไม่รู้จักหมวดนี้ — ต้องรันไฟล์ daily5.sql ใน Supabase ก่อน' : (DL_ERR[data] || data)); return; }
      ov.remove(); await dlRefresh(); dlMsg('บันทึกแล้ว', false);
    } else if (t.dataset.del !== undefined) {
      if (!confirm(`ลบข้อมูล "${sec.t}" ของวันที่ ${dlThDate(day)} ทั้งหมด ?`)) return;
      const { data, error } = await supabase.rpc('daily_delete_day', { p_date: day, p_section: 'weigh' });
      if (error) { err('ลบไม่สำเร็จ: ' + error.message); return; }
      if (data !== 'OK') { err(DL_ERR[data] || data); return; }
      ov.remove(); await dlRefresh(); dlMsg('ลบข้อมูลแล้ว', false);
    }
  });
  sum(); const f0 = [...tb.children].find(r => !r.dataset.ok); if (f0) f0.querySelector('[data-wsn]').focus();
}

// รวบรวมค่าจากหน้าต่างกรอก
function dlCollect(ov, sec, day) {
  const log = [], trips = [], po = [];
  const chkNum = (raw, label) => { raw = String(raw).trim(); if (raw === '') return null; const n = Number(raw.replace(/,/g, '')); if (isNaN(n)) throw new Error(`"${label}" ต้องเป็นตัวเลข`); return n; };
  const fin = () => ({ log: log.filter(x => x.num != null || x.text), trips, po, empty: !log.some(x => x.num != null || x.text) && !trips.length && !po.length });
  const gridF = fs => fs.forEach(f => {
    const el = ov.querySelector(`[data-k="${f.k}"]`); if (!el) return; const raw = el.value;
    if (f.type === 'time') { const p = dlParseTime(raw); log.push({ item: f.k, sub: '', num: p.num, text: p.text }); }
    else if (f.type === 'text') log.push({ item: f.k, sub: '', num: null, text: raw.trim() || null });
    else log.push({ item: f.k, sub: '', num: chkNum(raw, f.g ? `${f.g} ${f.l}` : f.l), text: null });
  });
  if (sec.k === 'idle') {
    const lines = []; let tot = 0;
    [...ov.querySelector('#dlIdle').children].forEach(tr => {
      const g = f => tr.querySelector(`[data-f="${f}"]`).value.trim(), min = chkNum(g('min'), 'จอดรอ (นาที)');
      if (min == null && !g('m') && !g('s')) return;
      if (!g('m') || !g('s')) throw new Error('มีรายการที่ยังไม่ได้เลือกเครื่องหรือกะ');
      if (min == null) throw new Error('มีรายการที่ยังไม่ได้ใส่เวลาจอดรอ (นาที)');
      lines.push({ m: g('m'), s: g('s'), min, why: g('why') }); tot += min;
    });
    const w = chkNum(ov.querySelector('[data-k="work"]').value, 'เวลาทำงานรวม');
    log.push({ item: 'work', sub: '', num: w, text: null });
    if (lines.length) {
      log.push({ item: 'wait', sub: '', num: tot, text: null }, { item: 'mach', sub: '', num: null, text: [...new Set(lines.map(l => `${l.m}/${l.s}`))].join(', ') });
      lines.forEach((l, i) => log.push({ item: 'line', sub: String(i + 1), num: l.min, text: `${l.m}/${l.s}|${l.why}` }));
    }
    return fin();
  }
  if (sec.k === 'rewind') {
    ov.querySelectorAll('.dl-rw').forEach(blk => {
      const b = blk.dataset.b, agg = k => { const m = new Map(); blk.querySelectorAll(`[data-lines="${k}"] .dl-ln`).forEach(ln => { const key = ln.querySelector('[data-f="k"]').value, q = chkNum(ln.querySelector('[data-f="q"]').value, k === 'g' ? 'จำนวน (เกรด)' : 'จำนวน (Size)'); if (!key && q == null) return; if (!key) throw new Error(`มีแถวที่ยังไม่ได้เลือก${k === 'g' ? 'เกรด' : ' Size'} (${b === 'out' ? 'เบิกกรอ' : 'รับกรอ'})`); if (q == null) throw new Error(`"${key}" ยังไม่ได้ใส่จำนวน`); m.set(key, (m.get(key) || 0) + q); }); return m; };
      const g = agg('g'), s = agg('s'), gs = [...g.values()].reduce((a, x) => a + x, 0), ss = [...s.values()].reduce((a, x) => a + x, 0);
      if (gs !== ss) throw new Error(`${b === 'out' ? 'เบิกกรอ' : 'รับกรอ'}: รวมเกรด ${dlFmtN(gs)} ไม่เท่ากับ รวม Size ${dlFmtN(ss)}`);
      const w = chkNum(blk.querySelector(`[data-k="${b}_w"]`).value, 'น้ำหนักรวม');
      if (gs) log.push({ item: `${b}_n`, sub: '', num: gs, text: null });
      log.push({ item: `${b}_w`, sub: '', num: w, text: null });
      g.forEach((q, k) => log.push({ item: `${b}_g`, sub: k, num: q, text: null })); s.forEach((q, k) => log.push({ item: `${b}_s`, sub: k, num: q, text: null }));
    });
    return fin();
  }
  if (sec.kind === 'grid') {
    gridF(sec.k === 'conveyer' ? [...DL_MACHS.flatMap(m => ['full_', 'part_', 'feed_'].map(p => dlF(p + m, m, 'num', p))), dlF('cnt', 'เครื่องนับ', 'num')] : dlFields(sec, true));
    if (sec.po) {
      ov.querySelectorAll('.dl-pot').forEach(tb => [...tb.children].forEach(tr => {
        const g = f => tr.querySelector(`[data-f="${f}"]`).value.trim();
        if (g('po_no') || g('sup')) po.push({ kind: 'recv', po_no: g('po_no'), sup: g('sup'), qty: null });
      }));
      dlPoOn(day).filter(p => p.kind !== 'recv').forEach(p => po.push({ kind: p.kind, po_no: p.po_no, sup: p.sup, qty: p.qty }));   // รายการค้างส่ง/ตัดจบเดิม คงไว้
    }
    return fin();
  }
  if (sec.kind === 'trips') {
    [...ov.querySelector('#dlTrips').children].forEach(tr => {
      const g = f => tr.querySelector(`[data-f="${f}"]`).value.trim();
      const r = { buyer: g('buyer'), trips: 1, bundles: chkNum(g('bundles'), 'มัด') || 0, weight_kg: chkNum(g('weight_kg'), 'น้ำหนัก') || 0, truck: g('truck') };
      if (!r.buyer && (r.bundles || r.weight_kg || r.truck)) throw new Error('มีเที่ยวที่ยังไม่ได้เลือกผู้รับ');
      if (r.buyer) trips.push(r);
    });
    return fin();
  }
  ov.querySelectorAll('#dlHours .dl-ee').forEach(tr => ['work', 'ot', 'ots', 'ot1', 'ot2', 'ot3', 'ot4'].forEach(s => {
    const n = chkNum(tr.querySelector(`[data-s="${s}"]`).value, `ชั่วโมง (${tr.dataset.name})`);
    if (n != null) log.push({ item: tr.dataset.e, sub: s, num: n, text: null });
  }));
  return fin();
}

// ───────────────── ดูแยกเกรด/Size (เบิกกรอ-รับกรอ) ─────────────────
function dlOpenDetail() {
  const st = { b: 'out', d: '' };
  const ov = dlOverlay('<div id="dlDet"></div>', 760);
  const draw = () => {
    const agg = k => { const m = new Map(); DL.cache.log.filter(r => r.section === 'rewind' && r.item === `${st.b}_${k}` && (!st.d || r.log_date === st.d)).forEach(r => m.set(r.sub, (m.get(r.sub) || 0) + Number(r.value_num || 0))); return m; };
    const g = agg('g'), s = agg('s'), gt = [...g.values()].reduce((a, x) => a + x, 0), stt = [...s.values()].reduce((a, x) => a + x, 0);
    const tbl = (h, m, tot) => `<table class="data-table"><thead><tr><th>${h}</th><th class="o">จำนวน (ม้วน)</th></tr></thead><tbody>${[...m.entries()].sort((a, b) => k2(a[0]) - k2(b[0]) || a[0].localeCompare(b[0])).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${dlFmtN(v)}</td></tr>`).join('') || '<tr><td colspan="2" class="dl-empty">ไม่มีข้อมูล</td></tr>'}</tbody><tfoot><tr><td>รวม</td><td>${dlFmtN(tot)}</td></tr></tfoot></table>`;
    const k2 = k => /^\d+$/.test(k) ? Number(k) : 0;
    ov.querySelector('#dlDet').innerHTML = `<div class="dl-mh">เบิกกรอ-รับกรอ · แยกเกรด / Size · ${DL_TH_M[Number(DL.ym.slice(5)) - 1]} ${Number(DL.ym.slice(0, 4)) + 543}</div>
      <div class="dl-mb"><div class="dl-sub2"><span class="dl-seg"><button type="button" data-b="out" class="${st.b === 'out' ? 'on' : ''}">เบิกกรอ</button><button type="button" data-b="in" class="${st.b === 'in' ? 'on' : ''}">รับกรอ</button></span><span class="dl-sp"></span>
        <div class="dl-dd" data-opts='${esc(JSON.stringify(dlDays().filter(d => dlHasDay('rewind', d)).map(d => String(Number(d.slice(8))))))}' data-ph="ทั้งเดือน" style="width:150px"><input type="hidden" data-day value="${st.d ? String(Number(st.d.slice(8))) : ''}"><button type="button" class="dl-in dl-sel dl-ddb${st.d ? '' : ' ph'}" data-dd>${st.d ? 'วันที่ ' + Number(st.d.slice(8)) : 'ทั้งเดือน'}</button></div></div>
        <div class="dl-g2" style="gap:14px;align-items:start">${tbl('เกรด-แกรม', g, gt)}${tbl('Size', s, stt)}</div></div>
      <div class="dl-mf"><span class="dl-sp"></span><button type="button" data-x>ปิด</button></div>`;
  };
  draw();
  ov.addEventListener('click', e => {
    if (!e.target.closest('.dl-pop') && !e.target.closest('[data-dd]')) dlDdClose();
    const dd = e.target.closest('[data-dd]'); if (dd) { dlDdOpen(ov, dd); return; }
    if (e.target === ov) { ov.remove(); return; }
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-x')) ov.remove(); else if (b.dataset.b) { st.b = b.dataset.b; draw(); }
  });
  ov.addEventListener('change', e => { if (e.target.hasAttribute('data-day')) { const v = e.target.value; st.d = v ? `${DL.ym}-${dlPad(Number(v))}` : ''; draw(); } });
}

// ───────────────── จัดการหัวข้อ (กระดาษเสีย) — Admin ─────────────────
async function dlOpenItems() {
  if (DL.itemsErr) { alert('ยังไม่มีตาราง daily_items — ให้รัน daily4.sql ใน Supabase ก่อน แล้วกด Ctrl+F5'); return; }
  const ov = dlOverlay('<div id="dlIt"></div>', 540);
  const draw = () => {
    ov.querySelector('#dlIt').innerHTML = `<div class="dl-mh">จัดการหัวข้อ · กระดาษเสีย</div><div class="dl-mb"><div class="dl-sub" style="text-align:left">เพิ่ม / เปลี่ยนชื่อ / ซ่อนหัวข้อได้เอง ซ่อน = ไม่แสดงในหน้ากรอก ข้อมูลเก่ายังดูย้อนหลังในตารางได้ ไม่หาย</div>
      ${DL.items.map((i, n) => `<div class="dl-itr" data-key="${esc(i.item_key)}"><b>${n + 1}</b><input class="dl-in" data-name value="${esc(i.label)}"><button type="button" class="dl-tg${i.active ? '' : ' off'}" data-tg title="${i.active ? 'ซ่อนหัวข้อนี้' : 'แสดงหัวข้อนี้'}"></button></div>`).join('')}
      <div class="dl-itr add"><input class="dl-in" id="dlItNew" placeholder="ชื่อหัวข้อใหม่"><button type="button" class="dl-mini" data-addit>${dlSvg('plus', 13)}เพิ่มหัวข้อ</button></div><div id="dlErr" class="dl-perr" style="text-align:left"></div></div>
      <div class="dl-mf"><span class="dl-sp"></span><button type="button" data-x>ปิด</button></div>`;
  };
  draw();
  const err = m => { const e = ov.querySelector('#dlErr'); if (e) e.textContent = m; };
  ov.addEventListener('change', async e => {
    if (!e.target.hasAttribute('data-name')) return;
    const row = e.target.closest('.dl-itr'), it = DL.items.find(i => i.item_key === row.dataset.key), v = e.target.value.trim();
    if (!v) { e.target.value = it.label; return; }
    const { error } = await supabase.from('daily_items').update({ label: v }).eq('section', 'waste').eq('item_key', it.item_key);
    if (error) { err('บันทึกไม่สำเร็จ: ' + error.message); e.target.value = it.label; } else { it.label = v; err(''); }
  });
  ov.addEventListener('click', async e => {
    if (e.target === ov) return;
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-x')) { ov.remove(); dlRefresh(); }
    else if (b.dataset.tg !== undefined) {
      const it = DL.items.find(i => i.item_key === b.closest('.dl-itr').dataset.key), nv = !it.active;
      const { error } = await supabase.from('daily_items').update({ active: nv }).eq('section', 'waste').eq('item_key', it.item_key);
      if (error) { err('บันทึกไม่สำเร็จ: ' + error.message); return; } it.active = nv; draw();
    } else if (b.dataset.addit !== undefined) {
      const name = ov.querySelector('#dlItNew').value.trim(); if (!name) { err('พิมพ์ชื่อหัวข้อก่อน'); return; }
      if (DL.items.some(i => i.label === name)) { err('มีหัวข้อชื่อนี้อยู่แล้ว'); return; }
      const row = { section: 'waste', item_key: 'x' + Date.now().toString(36), label: name, sort_no: DL.items.reduce((m, i) => Math.max(m, i.sort_no || 0), 0) + 1, active: true };
      const { error } = await supabase.from('daily_items').insert(row);
      if (error) { err('เพิ่มไม่สำเร็จ: ' + error.message); return; } DL.items.push(row); draw();
    }
  });
}

// ───────────────── Excel ─────────────────
function dlExcel() {
  if (DL.sec === 'weigh') { const rows = dlWeighRows(), aoa = [['วันที่', 'ผู้ขาย', 'เลขม้วน', 'เกรด', 'ขนาด', 'นน.ในระบบ (กก.)', 'ชั่งจริง (กก.)', 'ผลต่าง (ชั่งจริง-ระบบ)']]; rows.forEach(r => aoa.push([Number(r.d.slice(8)), r.sup, r.sn, r.g, r.z, r.sys, r.real, r.sys == null ? '' : r.real - r.sys])); const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'สุ่มชั่งน้ำหนักม้วนรับเข้า'); XLSX.writeFile(wb, `บันทึกประจำวัน_weigh_${DL.ym}.xlsx`); return; }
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
