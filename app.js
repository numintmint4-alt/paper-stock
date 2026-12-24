// ═══════════════════════════════════════════════════════════════
//  STOCK ม้วนกระดาษ V6 — app.js (Core) — V.13.8 (Purchase Forecast V2)
// ═══════════════════════════════════════════════════════════════
const SUPABASE_URL      = 'https://gwwgycbqzdjlijsuxahx.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_rMoUE6tUsQZHnJu2ULDxFg_4NAiw6wg';
const EDGE_FUNCTION_URL = 'https://gwwgycbqzdjlijsuxahx.supabase.co/functions/v1/admin-users';

if (SUPABASE_URL.includes('xxxxx')) {
  document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif;color:#dc2626;background:#fee2e2;border-radius:8px;max-width:600px;margin:40px auto"><h2>⚠️ ยังไม่ได้ตั้งค่า</h2><p>กรุณาแก้ 3 ค่าด้านบนสุดของ app.js</p></div>';
  throw new Error('Config not set');
}

const HAS_EDGE_FUNCTION = !EDGE_FUNCTION_URL.includes('xxxxx');
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ================= GLOBAL STATE =================
let currentUser = null;
let currentProfile = null;
let masterCache = [];
let dataCache = [];
let matrixRange = { from: '', to: '' };

// 🔽 ประกาศ Global ทันที 🔽
window.flatpickrInstances = {};

// ═══════════════════════════════════════════════════════════════
//  UNIVERSAL DATE HELPERS
// ═══════════════════════════════════════════════════════════════

function getISODateFromInput(inputId) {
  const el = document.getElementById(inputId);
  if (!el) return '';

  if (window.flatpickrInstances[inputId] && window.flatpickrInstances[inputId].selectedDates.length > 0) {
    return toISODate(window.flatpickrInstances[inputId].selectedDates[0]);
  }

  return toISODate(el.value);
}

function getTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ================= V6: Normalize Grade =================
function normalizeGrade(g) {
  if (!g) return '';
  g = String(g).trim().toUpperCase();

  let m = g.match(/^([A-Z]+)F(\d+)$/);
  if (m) return m[1] + 'F' + m[2].padStart(3, '0');

  m = g.match(/^([A-Z]+)(\d+)F$/);
  if (m) return m[1] + 'F' + m[2].padStart(3, '0');

  if (/^[A-Z]+F$/.test(g)) return g;

  m = g.match(/^([A-Z]+)(\d+)$/);
  if (m) return m[1] + m[2].padStart(3, '0');

  return g;
}

// ================= V6: Parse Gradegram =================
function parseGradegram(gradegram) {
  if (!gradegram) return { grade: '', gram: null };
  const s = String(gradegram).trim().toUpperCase();

  let m = s.match(/^([A-Z]+F)(\d+)$/);
  if (m) return { grade: m[1], gram: m[2].padStart(3, '0') };

  m = s.match(/^([A-Z]+)(\d+)F$/);
  if (m) return { grade: m[1] + 'F', gram: m[2].padStart(3, '0') };

  if (/^[A-Z]+F$/.test(s)) return { grade: s, gram: null };

  m = s.match(/^([A-Z]+)(\d+)$/);
  if (m) return { grade: m[1], gram: m[2].padStart(3, '0') };

  return { grade: s, gram: null };
}

// ================= HELPERS =================
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const THAI_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const THAI_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

function openModal(id) { $(id).classList.add('show'); }
function closeModal(id) { $(id).classList.remove('show'); }
function showMsg(elId, html, type = 'ok') { $(elId).innerHTML = `<div class="msg ${type}">${html}</div>`; }
const isAdmin = () => currentProfile?.role === 'admin';
const GENERAL_CUSTOMER = '__GENERAL__';

function currentMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}`;
}
function thaiMonthTitle(monthStr) {
  if (!monthStr) return '(ทั้งหมด)';
  const [y, m] = monthStr.split('-').map(Number);
  return `เดือน ${THAI_MONTHS[m-1]} ${y + 543}`;
}
function thaiDateFull(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
}
function toISODate(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return d.toISOString().slice(0, 10);
  }
  if (v instanceof Date) return `${v.getFullYear()}-${pad(v.getMonth()+1)}-${pad(v.getDate())}`;
  const s = String(v).trim();
  if (!s) return '';
  let m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  return s.slice(0, 10);
}
function excelDateToThai(serial) {
  if (!serial && serial !== 0) return '';
  if (typeof serial !== 'number') return String(serial);
  const utcDays = serial - 25569;
  const msPerDay = 86400 * 1000;
  const d = new Date(utcDays * msPerDay);
  const day = d.getUTCDate();
  const month = d.getUTCMonth() + 1;
  const year = d.getUTCFullYear() + 543;
  return `${day}/${month}/${year}`;
}
function findColumn(row, aliases) {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const lower = String(alias).toLowerCase().trim();
    for (const k of keys) {
      if (String(k).toLowerCase().trim() === lower) return row[k];
    }
  }
  return undefined;
}
function esc(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

// ================= TOAST =================
function showToast(message, type = 'info', duration = 3000) {
  const colors = {
    info:    { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd' },
    ok:      { bg: '#dcfce7', color: '#166534', border: '#86efac' },
    warn:    { bg: '#fef3c7', color: '#b45309', border: '#fcd34d' },
    err:     { bg: '#fee2e2', color: '#dc2626', border: '#fca5a5' }
  };
  const c = colors[type] || colors.info;

  let toast = document.getElementById('__toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = '__toast';
    toast.style.cssText = `
      position:fixed; top:20px; left:50%; transform:translateX(-50%);
      padding:12px 22px; border-radius:8px; font-weight:600; font-size:14px;
      box-shadow:0 4px 16px rgba(0,0,0,.15); z-index:99999;
      transition:opacity .3s; opacity:0; pointer-events:none;
      font-family:'Sarabun',sans-serif;
    `;
    document.body.appendChild(toast);
  }
  toast.style.background = c.bg;
  toast.style.color = c.color;
  toast.style.border = `1px solid ${c.border}`;
  toast.textContent = message;
  toast.style.opacity = '1';

  clearTimeout(toast.__timer);
  toast.__timer = setTimeout(() => {
    toast.style.opacity = '0';
  }, duration);
}

// ================= PAGINATION =================
async function fetchAllRows(buildQuery, pageSize = 1000, onProgress = null) {
  const all = [];
  let from = 0;
  // เรียงตาม id ทุกครั้งที่ดึงเป็นหน้าๆ — ถ้าไม่เรียง Postgres อาจคืนแถวสลับลำดับระหว่างหน้า ทำให้บางแถวซ้ำ/บางแถวหาย ยอดรวมเลยเปลี่ยนทุกครั้งที่รีเฟรช
  // (ตารางที่ไม่มีคอลัมน์ id จะ fallback เป็นไม่เรียง)
  let useOrder = true;

  while (true) {
    let q = buildQuery();
    if (useOrder) q = q.order('id', { ascending: true });
    const { data, error } = await q.range(from, from + pageSize - 1);
    if (error) {
      if (useOrder && from === 0 && all.length === 0) { useOrder = false; continue; }
      throw error;
    }
    if (!data || data.length === 0) break;

    all.push(...data);
    if (onProgress) onProgress(all.length);

    if (data.length < pageSize) break;

    from += pageSize;
  }
  return all;
}

// ================= ตารางขนาด (มม. ↔ นิ้ว) =================
// ขนาดของงาน (เดินงาน): ค่า www ในไฟล์ผลผลิต (มม.) → Size (นิ้ว)
const JOB_MM_TABLE = {
  1016:40, 1067:42, 1118:44, 1168:46, 1219:48, 1270:50, 1321:52, 1372:54, 1422:56, 1473:58, 1524:60, 1575:62, 1626:64, 1676:66, 1728:68, 1778:70, 1829:72,
  1880:74, 1930:76, 1981:78, 2032:80, 2100:82, 2150:84, 2200:86, 2250:88, 2300:90, 2350:92, 2400:94, 2450:96, 2500:98,
  2083:82, 2184:86, 2438:96, 2286:90, 2235:88, 2489:98, 2388:94, 2336:92, 2134:84, 1727:68,
  914:36, 965:38, 864:34, 813:32   // 813 ในตารางต้นฉบับเขียน 36 แต่ 813 มม. = 32 นิ้ว (แก้ตามการคำนวณ)
};
// ขนาดของม้วน: Size (นิ้ว) → ความกว้างม้วน (มม.)
const ROLL_MM_BY_INCH = {
  32:830, 34:880, 36:930, 38:980, 40:1030, 42:1080, 44:1130, 46:1180, 48:1230, 50:1282, 52:1332, 54:1390, 56:1440, 58:1490, 60:1540, 62:1592, 64:1642,
  66:1692, 68:1742, 70:1800, 72:1850, 74:1900, 76:1950, 78:2000, 80:2050, 82:2100, 84:2155, 86:2205, 88:2255, 90:2305, 92:2360, 94:2410, 96:2460, 98:2510
};
// www (มม.) → นิ้ว : ตรงเป๊ะก่อน ถ้าไม่เจอยอมให้คลาดเคลื่อนไม่เกิน 2 มม. ถ้าไม่เจอเลยคืน 0
function jobMmToInch(mm) {
  mm = Math.round(Number(mm) || 0); if (!mm) return 0;
  if (JOB_MM_TABLE[mm]) return JOB_MM_TABLE[mm];
  for (let d = 1; d <= 2; d++) { if (JOB_MM_TABLE[mm - d]) return JOB_MM_TABLE[mm - d]; if (JOB_MM_TABLE[mm + d]) return JOB_MM_TABLE[mm + d]; }
  return 0;
}
// นิ้ว → ขนาดงาน (มม.) ทั้งหมดที่มีในตาราง: ค่าที่ตรงกับ นิ้ว×25.4 มาก่อน ที่เหลือเป็นค่าสำรอง
function jobMmsOfInch(inch) {
  inch = Number(inch); const own = Object.keys(JOB_MM_TABLE).map(Number).filter(m => JOB_MM_TABLE[m] === inch);
  const exact = Math.round(inch * 25.4);
  return own.sort((x, y) => Math.abs(x - exact) - Math.abs(y - exact));
}

// ---------- ตารางขนาด: โหลด/แก้ไขจากฐานข้อมูล (ตาราง size_map) ----------
// ถ้ายังไม่ได้รัน size_map.sql หรือตารางว่าง จะใช้ค่าในโค้ดด้านบนต่อไป
const SZ = { loaded: false, loading: null, fromDb: false, roll: [], job: [], origRoll: [], origJob: [], dirty: false, view: 'list' };
const SZ_DEFAULT_JOB = Object.assign({}, JOB_MM_TABLE), SZ_DEFAULT_ROLL = Object.assign({}, ROLL_MM_BY_INCH);
function szApply(rollRows, jobRows) {
  Object.keys(JOB_MM_TABLE).forEach(k => delete JOB_MM_TABLE[k]);
  Object.keys(ROLL_MM_BY_INCH).forEach(k => delete ROLL_MM_BY_INCH[k]);
  jobRows.forEach(r => { JOB_MM_TABLE[r.mm] = r.inch; });
  rollRows.forEach(r => { ROLL_MM_BY_INCH[r.inch] = r.mm; });
}
function szDefaults() {
  const roll = Object.keys(SZ_DEFAULT_ROLL).map(i => ({ id: null, inch: Number(i), mm: SZ_DEFAULT_ROLL[i] }));
  const job = Object.keys(SZ_DEFAULT_JOB).map(m => ({ id: null, mm: Number(m), inch: SZ_DEFAULT_JOB[m] }));
  return { roll, job };
}
function szSort() { SZ.roll.sort((x, y) => x.inch - y.inch); SZ.job.sort((x, y) => x.inch - y.inch || x.mm - y.mm); }
async function ensureSizeMap(force) {
  if (SZ.loaded && !force) return;
  if (SZ.loading) return SZ.loading;
  SZ.loading = (async () => {
    let rows = null;
    try {
      const r = await supabase.from('size_map').select('id,kind,mm,inch').order('inch').order('mm').limit(5000);
      if (!r.error && r.data && r.data.length) rows = r.data;
    } catch (e) { rows = null; }
    if (rows) {
      SZ.fromDb = true;
      SZ.roll = rows.filter(x => x.kind === 'roll').map(x => ({ id: x.id, mm: x.mm, inch: x.inch }));
      SZ.job = rows.filter(x => x.kind === 'job').map(x => ({ id: x.id, mm: x.mm, inch: x.inch }));
      szApply(SZ.roll, SZ.job);
    } else {
      SZ.fromDb = false; const d = szDefaults(); SZ.roll = d.roll; SZ.job = d.job;
    }
    szSort(); szSnap(); SZ.loaded = true; SZ.dirty = false; SZ.loading = null;
  })();
  return SZ.loading;
}
function szSnap() { SZ.origRoll = SZ.roll.map(x => ({ ...x })); SZ.origJob = SZ.job.map(x => ({ ...x })); }
function szChangeCount() {
  let n = 0;
  [['roll', 'origRoll'], ['job', 'origJob']].forEach(([k, o]) => {
    const cur = SZ[k], org = SZ[o], byId = new Map(org.map(x => [x.id, x]));
    cur.forEach(x => { if (x.id == null) { if (SZ.fromDb) n++; else n++; } else { const q = byId.get(x.id); if (!q || q.mm !== x.mm || q.inch !== x.inch) n++; } });
    const keep = new Set(cur.map(x => x.id)); org.forEach(x => { if (x.id != null && !keep.has(x.id)) n++; });
  });
  return n;
}
function szValidate() {
  const err = [];
  const chk = (rows, label, uniq) => {
    const seen = new Map();
    rows.forEach((r, i) => {
      if (!Number.isInteger(r.mm) || r.mm <= 0 || !Number.isInteger(r.inch) || r.inch <= 0) err.push(`${label} แถวที่ ${i + 1}: ต้องเป็นจำนวนเต็มมากกว่า 0 ทั้งสองช่อง`);
      const k = uniq(r); if (seen.has(k)) err.push(`${label}: ค่าซ้ำ ${k.startsWith('inch') ? k.slice(4) + ' นิ้ว' : k.slice(2) + ' มม.'}`); seen.set(k, 1);
    });
  };
  chk(SZ.roll, 'ขนาดม้วน', r => 'inch' + r.inch); chk(SZ.roll, 'ขนาดม้วน', r => 'mm' + r.mm);
  chk(SZ.job, 'ขนาดงาน', r => 'mm' + r.mm);
  return [...new Set(err)];
}
async function szSave() {
  if (!isAdmin()) return;
  const err = szValidate(); if (err.length) return alert('บันทึกไม่ได้:\n' + err.slice(0, 8).join('\n'));
  const n = szChangeCount(); if (!n) return;
  if (!confirm(`บันทึกตารางขนาด (${n} รายการที่เปลี่ยน) ?`)) return;
  try {
    const delIds = [];
    [['roll', 'origRoll'], ['job', 'origJob']].forEach(([k, o]) => { const keep = new Set(SZ[k].map(x => x.id)); SZ[o].forEach(x => { if (x.id != null && !keep.has(x.id)) delIds.push(x.id); }); });
    if (delIds.length) { const r = await supabase.from('size_map').delete().in('id', delIds); if (r.error) throw r.error; }
    const rows = [];
    [['roll', 'origRoll'], ['job', 'origJob']].forEach(([k, o]) => {
      const byId = new Map(SZ[o].map(x => [x.id, x]));
      SZ[k].forEach(x => { const q = byId.get(x.id); if (x.id == null || !q || q.mm !== x.mm || q.inch !== x.inch) rows.push({ id: x.id, kind: k, mm: x.mm, inch: x.inch, updated_at: new Date().toISOString() }); });
    });
    for (const r of rows.filter(x => x.id != null)) { const u = await supabase.from('size_map').update({ mm: r.mm, inch: r.inch, updated_at: r.updated_at }).eq('id', r.id); if (u.error) throw u.error; }
    const ins = rows.filter(x => x.id == null).map(({ id, ...rest }) => rest);
    for (let i = 0; i < ins.length; i += 200) { const r = await supabase.from('size_map').insert(ins.slice(i, i + 200)); if (r.error) throw r.error; }
  } catch (e) { console.error(e); return alert('บันทึกไม่สำเร็จ: ' + (e.message || e) + '\n(ถ้ายังไม่เคยรัน size_map.sql ใน Supabase ให้รันก่อน)'); }
  await ensureSizeMap(true); szRender(); if (typeof renderMaster === 'function') renderMaster();
  if (typeof showToast === 'function') showToast('บันทึกตารางขนาดแล้ว', 'ok', 2500);
}
function szExport() {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(SZ.roll.map(r => ({ size_inch: r.inch, roll_mm: r.mm }))), 'ขนาดม้วน');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(SZ.job.map(r => ({ www_mm: r.mm, size_inch: r.inch }))), 'ขนาดงาน');
  XLSX.writeFile(wb, `size_table_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
function szImport(ev) {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  const rd = new FileReader();
  rd.onload = e => {
    try {
      const wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
      const sh = n => wb.Sheets[wb.SheetNames.find(s => s.replace(/\s/g, '') === n)];
      const sr = sh('ขนาดม้วน'), sj = sh('ขนาดงาน');
      if (!sr || !sj) return alert('ไม่พบชีต "ขนาดม้วน" และ "ขนาดงาน" ในไฟล์\n(ให้ใช้ไฟล์ที่ Export จากหน้านี้ แล้วแก้ไข)');
      const num = v => { const x = Math.round(parseFloat(v)); return isNaN(x) ? 0 : x; };
      const pick = (r, ...ks) => { for (const k of ks) if (r[k] !== undefined && r[k] !== '') return r[k]; return ''; };
      const roll = XLSX.utils.sheet_to_json(sr, { defval: '' }).map(r => ({ inch: num(pick(r, 'size_inch', 'inch', 'Size')), mm: num(pick(r, 'roll_mm', 'mm', 'มม.'))})).filter(r => r.inch || r.mm);
      const job = XLSX.utils.sheet_to_json(sj, { defval: '' }).map(r => ({ mm: num(pick(r, 'www_mm', 'www', 'mm', 'มม.')), inch: num(pick(r, 'size_inch', 'inch', 'Size')) })).filter(r => r.inch || r.mm);
      // ผูก id เดิมตามคีย์ (ม้วน=นิ้ว, งาน=มม.) เพื่อให้รู้ว่าแก้/เพิ่ม/ลบ กี่แถว
      const idR = new Map(SZ.origRoll.map(x => [x.inch, x.id])), idJ = new Map(SZ.origJob.map(x => [x.mm, x.id]));
      const newRoll = roll.map(r => ({ id: idR.get(r.inch) ?? null, ...r })), newJob = job.map(r => ({ id: idJ.get(r.mm) ?? null, ...r }));
      const oldKeysR = new Set(SZ.origRoll.map(x => x.inch)), oldKeysJ = new Set(SZ.origJob.map(x => x.mm));
      const addR = newRoll.filter(r => !oldKeysR.has(r.inch)).length, addJ = newJob.filter(r => !oldKeysJ.has(r.mm)).length;
      const delR = SZ.origRoll.filter(x => !newRoll.some(r => r.inch === x.inch)).length, delJ = SZ.origJob.filter(x => !newJob.some(r => r.mm === x.mm)).length;
      if (!confirm(`ไฟล์นี้จะแทนที่ตารางขนาดทั้งหมด\n\nขนาดม้วน: ${newRoll.length} แถว (เพิ่ม ${addR} · ลบ ${delR})\nขนาดงาน: ${newJob.length} แถว (เพิ่ม ${addJ} · ลบ ${delJ})\n\nกด OK เพื่อนำเข้าไปที่หน้าจอ (ยังไม่บันทึกจนกว่าจะกด "บันทึก")`)) return;
      SZ.roll = newRoll; SZ.job = newJob; szSort(); szRender();
    } catch (er) { console.error(er); alert('อ่านไฟล์ไม่สำเร็จ: ' + (er.message || er)); }
  };
  rd.readAsArrayBuffer(f);
}
function szRows(kind) {
  const ed = isAdmin(); const rows = SZ[kind];
  const c1 = kind === 'roll' ? 'inch' : 'mm', c2 = kind === 'roll' ? 'mm' : 'inch';
  return rows.map((r, i) => `<tr><td><input type="number" ${ed ? '' : 'disabled'} value="${r[c1]}" data-k="${kind}" data-i="${i}" data-f="${c1}"></td><td><input class="e" type="number" ${ed ? '' : 'disabled'} value="${r[c2]}" data-k="${kind}" data-i="${i}" data-f="${c2}"></td><td class="a">${ed ? `<span class="d" onclick="szDel('${kind}',${i})">ลบ</span>` : ''}</td></tr>`).join('');
}
function szStatus() {
  const n = SZ.dirty ? szChangeCount() : 0, bar = document.getElementById('szStat'); if (!bar) return;
  bar.className = n ? 'sz-st on' : 'sz-st'; bar.innerHTML = n ? `<i></i>มีการแก้ไขที่ยังไม่บันทึก (${n} รายการ)` : 'ไม่มีการแก้ไขค้าง';
  const b = document.getElementById('szSaveBtn'), c = document.getElementById('szCancelBtn'); if (b) b.disabled = !n; if (c) c.disabled = !n;
}
function szAdd(kind) { SZ[kind].push({ id: null, mm: '', inch: '' }); SZ.dirty = true; szRender(); const t = document.querySelector(`#sizeTab tr:last-child input`); }
function szDel(kind, i) { SZ[kind].splice(i, 1); SZ.dirty = true; szRender(); }
function szCancel() { if (!confirm('ยกเลิกการแก้ไขตารางขนาดทั้งหมด?')) return; SZ.roll = SZ.origRoll.map(x => ({ ...x })); SZ.job = SZ.origJob.map(x => ({ ...x })); SZ.dirty = false; szRender(); }
function szRender() {
  const box = document.getElementById('sizeTab'); if (!box) return;
  const ed = isAdmin();
  const note = SZ.fromDb ? '' : '<div class="sz-warn">ยังไม่พบข้อมูลในตาราง size_map (ยังไม่ได้รัน size_map.sql ใน Supabase หรือตารางว่าง) — ตอนนี้ใช้ค่าในโค้ดไปก่อน</div>';
  box.innerHTML = `${note}<div class="sz-bar">${ed ? `<button type="button" onclick="document.getElementById('szFile').click()">📥 Import Excel</button><input type="file" id="szFile" accept=".xlsx,.xls" class="hidden" onchange="szImport(event)">` : ''}<button type="button" onclick="szExport()">📤 Export Excel</button>
    <span class="sz-sp"></span><span id="szStat" class="sz-st"></span>${ed ? `<button type="button" id="szCancelBtn" onclick="szCancel()">ยกเลิกการแก้ไข</button><button type="button" class="primary" id="szSaveBtn" onclick="szSave()">บันทึก</button>` : ''}</div>
    <div class="sz-grid"><div><h4>ขนาดม้วน ${ed ? '<button type="button" class="sz-add" onclick="szAdd(\'roll\')">+ เพิ่ม</button>' : ''}</h4><div class="sz-sub">Size (นิ้ว) → ความกว้างม้วน (มม.) · 1 นิ้วมีได้ค่าเดียว</div>
      <div class="sz-sc"><table class="sz-t"><thead><tr><th>Size (นิ้ว)</th><th>มม. (ม้วน)</th><th></th></tr></thead><tbody>${szRows('roll')}</tbody></table></div></div>
    <div><h4>ขนาดงาน ${ed ? '<button type="button" class="sz-add" onclick="szAdd(\'job\')">+ เพิ่ม</button>' : ''}</h4><div class="sz-sub">www ในไฟล์ผลผลิต (มม.) → Size (นิ้ว) · 1 นิ้วมีได้หลายค่า</div>
      <div class="sz-sc"><table class="sz-t"><thead><tr><th>www (มม.)</th><th>Size (นิ้ว)</th><th></th></tr></thead><tbody>${szRows('job')}</tbody></table></div></div></div>`;
  szStatus();
}
document.addEventListener('input', e => {
  const t = e.target; if (!t.matches || !t.matches('#sizeTab input[data-k]')) return;
  const r = SZ[t.dataset.k][+t.dataset.i]; if (!r) return;
  r[t.dataset.f] = t.value === '' ? '' : Math.round(Number(t.value)); SZ.dirty = true; szStatus();
});
// สวิตช์ "รายการ Master | ตารางขนาด" ในหน้า Data Master
function szEnsureSwitch() {
  const acc = document.getElementById('accMaster'); if (!acc || document.getElementById('szSwitch')) return;
  const sw = document.createElement('div'); sw.id = 'szSwitch'; sw.className = 'sz-sw';
  sw.innerHTML = '<span data-v="list" class="on">รายการ Master</span><span data-v="size">ตารางขนาด</span>';
  const tab = document.createElement('div'); tab.id = 'sizeTab'; tab.className = 'hidden';
  acc.insertBefore(sw, acc.firstChild); acc.appendChild(tab);
  sw.addEventListener('click', async e => {
    const s = e.target.closest('span[data-v]'); if (!s) return;
    if (s.dataset.v === SZ.view) return;
    if (SZ.view === 'size' && SZ.dirty && szChangeCount() && !confirm('มีการแก้ไขตารางขนาดที่ยังไม่บันทึก — ออกจากแท็บนี้จะไม่หาย (ยังเก็บไว้บนหน้าจอ) แต่ยังไม่ถูกบันทึกลงฐานข้อมูล\nไปต่อ?')) return;
    SZ.view = s.dataset.v; sw.querySelectorAll('span').forEach(x => x.classList.toggle('on', x === s));
    [...acc.children].forEach(c => { if (c !== sw && c !== tab) c.classList.toggle('hidden', SZ.view === 'size'); });
    tab.classList.toggle('hidden', SZ.view !== 'size');
    if (SZ.view === 'size') { await ensureSizeMap(); szRender(); }
  });
}
window.addEventListener('beforeunload', e => { if (SZ.dirty && szChangeCount()) { e.preventDefault(); e.returnValue = ''; } });

// ================= COLUMN ALIASES =================
const MASTER_COLS = {
  grade:         ['grade', 'เกรด'],
  gram:          ['gram', 'แกรม'],
  size:          ['size', 'ขนาด'],
  item_code:     ['item_code', 'item', 'รายการ'],
  std_weight_kg: ['std_weight_kg', 'std_weight', 'น้ำหนัก', 'weight_kg', 'weight']
};

const USAGE_COLS = {
  plant_code:        ['plant_code'],
  plant_desc:        ['plant_desc'],
  corrugator_no:     ['corrugator_no'],
  doc_date:          ['doc_date'],
  doc_shift:         ['doc_shift'],
  doc_no:            ['doc_no'],
  stand:             ['stand'],
  isn:               ['isn'],
  roll_ssn:          ['roll_ssn'],
  grade:             ['grade', 'gradegram', 'grade_gram'],
  width:             ['width'],
  quality:           ['quality'],
  supplier:          ['supplier'],
  dimeter:           ['dimeter'],
  kgs:               ['kgs'],
  return_dimeter:    ['return_dimeter'],
  return_kgs:        ['return_kgs'],
  used_kgs:          ['used_kgs'],
  roll_for_customer: ['roll_for_customer'],
  loc:               ['loc'],
  warehouse_no:      ['warehouse_no']
};

function findItemCode(grade, width) {
  const g = String(grade).trim().toUpperCase();
  const w = String(width).trim();
  const patterns = [];
  patterns.push(`${g}-${w}`);
  patterns.push(`${g}-${w.padStart(2, '0')}`);
  patterns.push(`${g}-${w.padStart(3, '0')}`);
  patterns.push(`${g}/${w}`);
  patterns.push(`${g}_${w}`);
  const m = g.match(/^([A-Z]+)(\d+)$/);
  if (m) {
    const p = m[1] + m[2].padStart(3, '0');
    patterns.push(`${p}-${w}`);
    patterns.push(`${p}-${w.padStart(2, '0')}`);
    patterns.push(`${p}-${w.padStart(3, '0')}`);
    patterns.push(`${p}/${w}`);
    patterns.push(`${p}_${w}`);
  }
  for (const code of patterns) {
    if (masterCache.find(x => x.item_code === code)) return code;
  }
  return null;
}

// ================= PROGRESS =================
function showProgress(elId, current, total, label = '') {
  const el = $(elId);
  if (!el) return;
  el.classList.remove('hidden');
  const pct = total > 0 ? Math.round(current / total * 100) : 0;
  el.innerHTML = `
    <div class="progress-wrap">
      <div class="progress-bar" style="width:${pct}%"></div>
      <div class="progress-text">${label || `กำลังประมวลผล... ${current.toLocaleString()} / ${total.toLocaleString()} (${pct}%)`}</div>
    </div>`;
}
function hideProgress(elId) {
  const el = $(elId);
  if (!el) return;
  el.classList.add('hidden');
  el.innerHTML = '';
}

// ================= ACCORDION =================
function toggleAcc(head, bodyId) {
  const body = $(bodyId);
  const isOpen = !body.classList.contains('hidden');
  if (isOpen) {
    body.classList.add('hidden');
    head.classList.remove('open');
  } else {
    body.classList.remove('hidden');
    head.classList.add('open');
    if (bodyId === 'accMaster') renderMaster();
    if (bodyId === 'accUsers' && HAS_EDGE_FUNCTION) loadUsers();
    if (bodyId === 'accPriceMaster' && typeof initPriceMaster === 'function') initPriceMaster();
  }
}

// ================= SESSION: ต่ออายุอัตโนมัติ (พักนานแล้วกลับมา) =================
// พักจอนานๆ โทเคนหมดอายุ -> ถ้าไม่ต่ออายุ ฐานข้อมูลจะตอบ "ว่าง" โดยไม่มี error (ตารางโล่ง)
// คืนค่า true = พร้อมใช้งาน, false = ต้องเข้าสู่ระบบใหม่
window.ensureFreshSession = async function () {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const expMs = session ? (session.expires_at || 0) * 1000 : 0;
    if (session && expMs - Date.now() > 60000) return true;       // ยังเหลือเกิน 1 นาที
    if (session && !session.expires_at) return true;              // ไม่มีข้อมูลหมดอายุ ถือว่าใช้ได้
    const { data, error } = await supabase.auth.refreshSession();
    if (data && data.session && !error) return true;
    return !!(session && expMs > Date.now());                     // ต่ออายุไม่สำเร็จ แต่โทเคนเดิมยังไม่หมด ใช้ต่อได้
  } catch (e) { console.warn('ensureFreshSession:', e); return false; }
};
// ================= ล็อกอัตโนมัติ: ปิด/ทิ้งหน้าเว็บนานเกิน 1 ชั่วโมง ต้องใส่รหัสใหม่ =================
const IDLE_LIMIT_MS = 60 * 60 * 1000;
const LAST_SEEN_KEY = 'rp_last_seen';
function stampSeen() { try { localStorage.setItem(LAST_SEEN_KEY, String(Date.now())); } catch (e) {} }
function seenGapMs() {
  try { const v = Number(localStorage.getItem(LAST_SEEN_KEY)); return v ? Date.now() - v : Infinity; } catch (e) { return 0; }
}
async function forceRelogin(reason) {
  try { await supabase.auth.signOut({ scope: 'local' }); } catch (e) { console.warn('forceRelogin:', e); }
  currentUser = null; currentProfile = null;
  try { localStorage.removeItem(LAST_SEEN_KEY); sessionStorage.removeItem('rp_last_tab'); } catch (e) {}
  showLogin();
  const m = $('loginMsg');
  if (m && reason) { m.className = 'login-msg err'; m.textContent = reason; }
}
// ขณะเปิดหน้าอยู่และมองเห็นอยู่ จะบันทึกเวลาล่าสุดทุก 15 วินาที (ถ้าปิดหน้า/ซ่อนแท็บ เวลาจะหยุดนับ)
setInterval(() => { if (!document.hidden && currentUser) stampSeen(); }, 15000);
window.addEventListener('pagehide', () => { if (currentUser) stampSeen(); });
// กลับมาเปิดหน้าเว็บหลังพัก -> ถ้านานเกิน 1 ชั่วโมง ให้ล็อกเอาท์ ไม่เช่นนั้นต่ออายุทันที
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (currentUser) stampSeen(); return; }
  if (!currentUser) return;
  if (seenGapMs() > IDLE_LIMIT_MS) { forceRelogin('ไม่ได้ใช้งานเกิน 1 ชั่วโมง กรุณาเข้าสู่ระบบใหม่'); return; }
  stampSeen(); window.ensureFreshSession();
});
window.addEventListener('online', () => { if (currentUser) window.ensureFreshSession(); });

// ================= AUTH =================
async function initSession() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session && seenGapMs() > IDLE_LIMIT_MS) {
    // เปิดเครื่องเดิมหลังปิดไปนานเกิน 1 ชั่วโมง -> ไม่ให้เข้าอัตโนมัติ
    await forceRelogin('ไม่ได้ใช้งานเกิน 1 ชั่วโมง กรุณาเข้าสู่ระบบใหม่');
    return;
  }
  if (session) {
    currentUser = session.user;
    await loadProfile();
    stampSeen();
    showApp(true);
  } else showLogin();
}
async function loadProfile() {
  const { data } = await supabase.from('profiles').select('*').eq('id', currentUser.id).single();
  currentProfile = data || { role: 'user', full_name: currentUser.email };
}
function showLogin() {
  $('loginScreen').classList.remove('hidden'); $('app').classList.add('hidden');
  // เบราว์เซอร์อาจเติมชื่อ/รหัสที่จำไว้ให้เอง -> ล้างช่องให้ว่าง (เว้นแต่กำลังพิมพ์อยู่)
  [150, 600, 1500].forEach(ms => setTimeout(() => {
    ['loginUser', 'loginPass'].forEach(id => { const el = $(id); if (el && document.activeElement !== el) el.value = ''; });
  }, ms));
}
function showApp(restore) {
  $('loginScreen').classList.add('hidden');
  $('app').classList.remove('hidden');
  $('userBadge').textContent = (currentProfile?.full_name || currentUser.email) + ' · ' + (isAdmin() ? 'Admin' : 'User');
  document.querySelectorAll('.admin-only').forEach(el => el.classList.toggle('hidden', !isAdmin()));
  if (!HAS_EDGE_FUNCTION) $('accUsersWrap').classList.add('hidden');
  refreshAll();
  if (typeof notifInit === 'function') notifInit();
  // เข้าสู่ระบบใหม่ → เริ่มที่หน้าหลัก · รีเฟรชหน้า (restore) → กลับหน้าที่เปิดค้างไว้
  let target = null;
  if (restore) {
    try {
      const sv = JSON.parse(sessionStorage.getItem('rp_last_tab') || 'null');
      if (sv && sv.tab) target = (sv.sec && document.querySelector('.sb-item[data-tab="' + sv.tab + '"][data-sec="' + sv.sec + '"]')) || document.querySelector('.sb-item[data-tab="' + sv.tab + '"]');
    } catch (e) {}
  }
  const homeBtn = document.querySelector('.sb-item[data-tab="home"]');
  if (target) target.click(); else if (homeBtn) homeBtn.click();
}

$('loginBtn').onclick = async () => {
  const username = $('loginUser').value.trim().toLowerCase();
  const password = $('loginPass').value;
  const msg = $('loginMsg');
  msg.className = 'login-msg hidden';
  if (!username || !password) { msg.className='login-msg err'; msg.textContent='กรอกชื่อผู้ใช้และรหัสผ่าน'; return; }
  $('loginBtn').disabled = true; $('loginBtn').textContent = 'กำลังเข้าสู่ระบบ...';
  const { data, error } = await supabase.auth.signInWithPassword({ email: username + '@paper.local', password });
  $('loginBtn').disabled = false; $('loginBtn').textContent = 'เข้าสู่ระบบ';
  if (error) { msg.className='login-msg err'; msg.textContent='ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'; return; }
  currentUser = data.user;
  await loadProfile();
  stampSeen();
  $('loginPass').value = '';
  showApp();
};
$('loginPass').addEventListener('keypress', e => { if (e.key === 'Enter') $('loginBtn').click(); });
$('loginUser').addEventListener('keypress', e => { if (e.key === 'Enter') $('loginPass').focus(); });
$('logoutBtn').onclick = async () => {
  if (!confirm('ออกจากระบบ?')) return;
  await supabase.auth.signOut();
  try { sessionStorage.removeItem('rp_last_tab'); } catch (e) {}
  currentUser = null; currentProfile = null; showLogin();
};

// ================= TABS =================
const TAB_LIST = ['home','dashboard','matrix','stock','receive','alert','purchase-order','data','settings','forecast','usage-pivot','reservations','usage-issue','fifo','rollin','supshare','sc','mgmt','idle','daily','weekly','d1'];

document.querySelectorAll('.nav button[data-tab]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.nav button[data-tab]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    TAB_LIST.forEach(t => $('tab-'+t).classList.toggle('hidden', t !== btn.dataset.tab));
    const t = btn.dataset.tab;
    try { sessionStorage.setItem('rp_last_tab', JSON.stringify({ tab: t, sec: btn.dataset.sec || '' })); } catch (e) {}   // จำหน้าล่าสุด (รีเฟรชแล้วกลับมาหน้าเดิม)
    if (t === 'matrix' && typeof renderMatrix === 'function') renderMatrix();
    if (t === 'stock' && typeof initStockTab === 'function') initStockTab();
    if (t === 'receive' && typeof initReceiveTab === 'function') initReceiveTab();
    if (t === 'alert' && typeof initAlertTab === 'function') initAlertTab();
    if (t === 'purchase-order' && typeof initPurchaseOrderTab === 'function') initPurchaseOrderTab();
    if (t === 'forecast' && typeof initForecastTab === 'function') initForecastTab();
    if (t === 'usage-pivot' && typeof initUsagePivotTab === 'function') {
      if (typeof switchPivotMode === 'function') { try { switchPivotMode('yearly'); } catch (e) { console.warn('pivot yearly', e); } }   // เข้าหน้านี้ให้แสดงรายปีก่อน
      initUsagePivotTab();
    }
    if (t === 'usage-issue' && typeof initUsageIssueTab === 'function') initUsageIssueTab();
    if (t === 'reservations' && typeof loadReservations === 'function') loadReservations();
    if (t === 'rollin' && typeof initRollInTab === 'function') initRollInTab();
    if (t === 'supshare' && typeof initSupShareTab === 'function') initSupShareTab();
    if (t === 'sc' && typeof initScTab === 'function') initScTab();
    if (t === 'mgmt' && typeof initMgmtTab === 'function') initMgmtTab();
    if (t === 'fifo' && typeof initFifoTab === 'function') initFifoTab();
    if (t === 'idle' && typeof initIdleTab === 'function') initIdleTab();
    if (t === 'daily' && typeof initDailyTab === 'function') initDailyTab();
    if (t === 'dashboard' && typeof initDashboardTab === 'function') initDashboardTab();
    if (t === 'weekly' && typeof initWeeklyTab === 'function') initWeeklyTab();
    if (t === 'd1' && typeof initD1Tab === 'function') initD1Tab();
    if (t === 'data') renderData();
    if (t === 'settings') applySettingsSection(btn.dataset.sec);
    if (typeof window.onShellNavigate === 'function') window.onShellNavigate(btn);
  };
});

// หน้าตั้งค่า: แสดงทีละส่วนตามเมนูซ้าย (Data Master / Price Master / รายงานการเบิกใช้ / ผู้ใช้งาน)
function applySettingsSection(sec) {
  const tab = $('tab-settings');
  tab.classList.toggle('single-sec', !!sec);
  tab.querySelectorAll('.acc-item').forEach(it => {
    const body = it.querySelector('.acc-body');
    const show = !sec || body.id === sec || (sec === 'accUsers' && body.id === 'accForecastPw');
    it.classList.toggle('sec-hidden', !show);
    if (show && body.classList.contains('hidden')) it.querySelector('.acc-head').click();
  });
}

// ================= MASTER =================
async function loadMaster(onProgress = null) {
  masterCache = await fetchAllRows(
    () => supabase.from('paper_specs').select('*').order('grade').order('gram').order('size'),
    undefined, onProgress
  );
  return masterCache;
}

async function refreshAll() {
  await loadMaster();
  if (typeof loadGradeFilter === 'function') await loadGradeFilter();
  if (typeof loadSizeFilter === 'function') await loadSizeFilter();
  if (typeof loadMonthFilter === 'function') loadMonthFilter();
  if (typeof loadStockGradeFilter === 'function') await loadStockGradeFilter();
  if (typeof loadReceiveGradeFilter === 'function') await loadReceiveGradeFilter();
  if (typeof loadAlertGradeFilter === 'function') await loadAlertGradeFilter();
  if (typeof loadStockLevelSnapshots === 'function') await loadStockLevelSnapshots();
  if (typeof updateReportTitle === 'function') updateReportTitle();
  renderMatrix();
}

// ================= V6: MATRIX GRADE FILTER =================
let selectedGrades = [];
let allGradesList = [];

async function loadGradeFilter() {
  allGradesList = [...new Set(
    masterCache.map(m => m.grade + m.gram)
  )].sort();

  renderGradeList();
  updateGradeFilterLabel();

  const btn = $('gradeFilterBtn');
  const dropdown = $('gradeDropdown');
  const box = $('gradeFilterBox');

  if (!btn || !dropdown || !box) return;

  // V.16.2 FIX: ผูก event ครั้งเดียว (เดิมผูกซ้ำทุกครั้งที่ถูกเรียก ทำให้ dropdown เปิดแล้วปิดทันที)
  if (btn.dataset.listenerAttached === '1') return;
  btn.dataset.listenerAttached = '1';

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isHidden = dropdown.classList.contains('hidden');
    if (isHidden) {
      dropdown.classList.remove('hidden');
      btn.classList.add('open');
    } else {
      dropdown.classList.add('hidden');
      btn.classList.remove('open');
    }
  });

  document.addEventListener('click', (e) => {
    if (!box.contains(e.target)) {
      dropdown.classList.add('hidden');
      btn.classList.remove('open');
    }
  });
}

function renderGradeList() {
  const list = $('gradeList');
  if (!list) return;
  if (!allGradesList.length) {
    list.innerHTML = '<div style="padding:10px;text-align:center;color:#94a3b8;font-size:13px">ไม่มีข้อมูล</div>';
    return;
  }
  list.innerHTML = allGradesList.map(g => {
    const checked = selectedGrades.includes(g);
    return `<label class="item ${checked ? 'checked' : ''}" data-grade="${esc(g)}">
      <input type="checkbox" ${checked ? 'checked' : ''}>
      <span>${esc(g)}</span>
    </label>`;
  }).join('');
  list.querySelectorAll('.item').forEach(el => {
    const cb = el.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      const grade = el.dataset.grade;
      if (cb.checked) {
        if (!selectedGrades.includes(grade)) selectedGrades.push(grade);
      } else {
        selectedGrades = selectedGrades.filter(g => g !== grade);
      }
      el.classList.toggle('checked', cb.checked);
      updateGradeFilterLabel();
    });
  });
}

function updateGradeFilterLabel() {
  const label = $('gradeFilterLabel');
  if (!label) return;
  if (selectedGrades.length === 0) {
    label.textContent = 'ทั้งหมด';
    label.style.color = '#1e293b';
  } else if (selectedGrades.length === 1) {
    label.textContent = selectedGrades[0];
    label.style.color = '#1e40af';
  } else {
    label.textContent = `เลือก ${selectedGrades.length} เกรด`;
    label.style.color = '#1e40af';
  }
}

function selectAllGrades() {
  selectedGrades = [...allGradesList];
  renderGradeList();
  updateGradeFilterLabel();
}

function clearAllGrades() {
  selectedGrades = [];
  renderGradeList();
  updateGradeFilterLabel();
}

function getSelectedGrades() {
  return selectedGrades;
}

// ================= DRILL MODAL =================
async function openDrill(gradegram, size) {
  const m = masterCache.find(r => (r.grade + r.gram) === gradegram && r.size === size);
  if (!m) return alert('ไม่พบ Item Code');
  $('drillTitle').innerHTML = `${m.item_code} <span style="font-weight:400;color:#64748b;font-size:14px">(Gradegrams ${gradegram} · Size ${size})</span>`;
  openModal('modalDrill');

  const usage = await fetchAllRows(() => {
    let q = supabase.from('usage_records').select('*').eq('item_code', m.item_code);
    if (matrixRange.from) q = q.gte('usage_date', matrixRange.from);
    if (matrixRange.to)   q = q.lte('usage_date', matrixRange.to);
    return q;
  });

  const customers = (typeof getSelectedCustomers === 'function') ? getSelectedCustomers() : [];
  let filtered = usage;
  if (customers.length > 0) {
    filtered = usage.filter(u => {
      const c = (u.roll_for_customer || '').trim();
      if (customers.includes(GENERAL_CUSTOMER) && !c) return true;
      return customers.includes(c);
    });
  }

  const mode = document.querySelector('input[name="mode"]:checked').value;
  const std = Number(m.std_weight_kg);

  const byDate = {};
  filtered.forEach(u => {
    if (!byDate[u.usage_date]) byDate[u.usage_date] = { kg: 0, records: [] };
    byDate[u.usage_date].kg += Number(u.used_kgs);
    byDate[u.usage_date].records.push(u);
  });
  const dates = Object.keys(byDate).sort();

  const totRolls = dates.reduce((a, d) => a + (mode === 'full' ? Math.ceil(byDate[d].kg / std) : byDate[d].kg / std), 0);
  const totKg = dates.reduce((a, d) => a + byDate[d].kg, 0);
  let html = `<div class="pop-chips"><span class="pc">${dates.length} วัน</span><span class="pc pc-f">รวม ${totRolls.toFixed(2)} ม้วน</span><span class="pc pc-k">${totKg.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})} kg</span></div>`;
  html += '<div class="pop-scroll"><table class="data-table pop-table"><thead><tr><th>วันที่</th><th>kg รวม</th><th>Std Weight</th><th>จำนวนม้วน</th><th>รายการ</th><th></th></tr></thead><tbody>';
  if (!dates.length) html += '<tr><td colspan="6" style="text-align:center;color:#94a3b8">ไม่มีข้อมูล</td></tr>';
  const _rollsOf = d => mode === 'full' ? Math.ceil(byDate[d].kg / std) : byDate[d].kg / std;
  const _maxRolls = dates.length ? Math.max(...dates.map(_rollsOf)) : 0;
  dates.forEach(d => {
    const info = byDate[d];
    const rolls = _rollsOf(d);
    const isMax = dates.length > 1 && rolls === _maxRolls && _maxRolls > 0;
    html += `<tr class="${isMax ? 'pop-max' : ''}"><td>${d}${isMax ? ' <span class="pop-maxtag">ใช้สูงสุด</span>' : ''}</td><td>${info.kg.toFixed(2)}</td><td>${std}</td>
      <td><b>${rolls.toFixed(2)}</b></td><td>${info.records.length}</td>
      <td><button type="button" class="pop-btn" onclick="toggleDate('${d}')">ดูรายการ</button></td></tr>
      <tr id="rec-${d}" class="hidden"><td colspan="6">
        <table class="data-table pop-sub"><thead><tr><th>Doc No</th><th>ลูกค้า</th><th style="text-align:right">kg</th></tr></thead>
        <tbody>${info.records.map(r => `<tr><td>${esc(r.doc_no)||'-'}</td>
          <td>${esc(r.roll_for_customer)||'ทั่วไป'}</td>
          <td style="text-align:right">${Number(r.used_kgs).toFixed(2)}</td></tr>`).join('')}
        </tbody></table></td></tr>`;
  });
  html += '</tbody></table></div>';
  $('drillBody').innerHTML = html;
}
function toggleDate(d) { $('rec-'+d).classList.toggle('hidden'); }

// ================= MASTER CRUD =================
function renderMaster() {
  szEnsureSwitch();
  if (!SZ.loaded && !SZ.loading) ensureSizeMap().then(() => renderMaster());
  const q = ($('masterSearch').value || '').toLowerCase();
  const rows = masterCache.filter(r => !q || (r.grade + r.gram + r.size + r.item_code).toLowerCase().includes(q));
  let html = '<div class="mst-lay"><div class="mst-tbl"><div class="set-scroll"><table class="data-table set-table"><thead><tr><th style="width:56px">#</th><th>Gradegrams</th><th>Gram</th><th>Size (นิ้ว)</th><th class="n">Size มม. (ม้วน)</th><th class="n">Size มม. (งาน)</th><th>Item Code</th><th>Std Weight</th><th style="width:190px;text-align:center">จัดการ</th></tr></thead><tbody>';
  if (!rows.length) html += '<tr><td colspan="9" style="text-align:center;color:#94a3b8;padding:20px">ไม่มีข้อมูล</td></tr>';
  rows.forEach((r, i) => {
    html += `<tr><td>${i+1}</td><td><b class="set-key">${r.grade}</b></td><td>${r.gram}</td><td>${r.size}</td>
      <td class="n mm">${ROLL_MM_BY_INCH[Number(r.size)] || '-'}</td><td class="n mm">${(() => { const j = jobMmsOfInch(r.size); return j.length ? j[0] + j.slice(1).map(x => ` <small class="alt" title="ขนาดงานอีกค่าที่ใช้กับนิ้วนี้">/ ${x}</small>`).join('') : '-'; })()}</td>
      <td>${r.item_code}</td><td class="n">${Number(r.std_weight_kg).toFixed(2)}</td>
      <td class="admin-only set-act">${isAdmin() ? `<button type="button" class="sb-btn" onclick="editMaster(${r.id})">✏️ แก้ไข</button><button type="button" class="sb-btn danger" onclick="delMaster(${r.id})">ลบ</button>` : '-'}</td></tr>`;
  });
  html += '</tbody></table></div>';
  html += `<div class="set-count">แสดง ${rows.length} / ${masterCache.length} แถว</div></div>`;
  const _gset = new Set(masterCache.map(r => r.grade)), _ggset = new Set(masterCache.map(r => r.grade + '|' + r.gram));
  const _zero = masterCache.filter(r => !(Number(r.std_weight_kg) > 0)).length;
  const _k = (n, u, l, c) => `<div class="mst-k" style="--c:${c}"><b>${n.toLocaleString('th-TH')}<small>${u}</small></b><span>${l}</span></div>`;
  html += `<aside class="mst-side">${_k(masterCache.length, 'รายการ', 'รายการทั้งหมด', '#1677ff')}${_k(_gset.size, 'เกรด', 'จำนวนเกรด (CA, KA, KI ...)', '#0f9d58')}${_k(_ggset.size, 'Gradegram', 'เกรด + แกรม', '#7c5cfc')}${_k(_zero, 'รายการ', 'Std Weight ยังเป็น 0', _zero ? '#dc2626' : '#0f9d58')}</aside></div>`;
  $('masterBody').innerHTML = html;
}
let editingMasterId = null;
function openMasterForm(row) {
  editingMasterId = row ? row.id : null;
  $('masterFormTitle').textContent = row ? 'แก้ไข Master Data' : 'เพิ่ม Master Data';
  $('masterFormError').innerHTML = '';
  ['Grade','Gram','Size','Item','Weight'].forEach(k => $('f'+k).value = '');
  if (row) {
    $('fGrade').value = row.grade; $('fGram').value = row.gram; $('fSize').value = row.size;
    $('fItem').value = row.item_code;
    $('fWeight').value = row.std_weight_kg;
  }
  openModal('modalMaster');
}
function editMaster(id) { openMasterForm(masterCache.find(r => r.id === id)); }

async function saveMaster() {
  const grade = $('fGrade').value.trim();
  const gram = Number($('fGram').value);
  const size = Number($('fSize').value);
  const item_code = $('fItem').value.trim();
  const std_weight_kg = Number($('fWeight').value);
  if (!grade || !gram || !size || !item_code || !std_weight_kg) {
    $('masterFormError').innerHTML = '<div class="msg err">กรอกให้ครบ (std_weight ต้อง > 0)</div>'; return;
  }
  const dup = masterCache.find(r => r.grade === grade && r.gram === gram && r.size === size && r.id !== editingMasterId);
  if (dup) { $('masterFormError').innerHTML = `<div class="msg err">⚠ ซ้ำกับ ${dup.item_code}</div>`; return; }
  const payload = { grade, gram, size, item_code, std_weight_kg };
  let error;
  if (editingMasterId) ({ error } = await supabase.from('paper_specs').update(payload).eq('id', editingMasterId));
  else ({ error } = await supabase.from('paper_specs').insert(payload));
  if (error) { $('masterFormError').innerHTML = `<div class="msg err">${error.message}</div>`; return; }
  closeModal('modalMaster');
  await loadMaster();
  await loadGradeFilter();
  if (typeof loadSizeFilter === 'function') await loadSizeFilter();
  if (typeof loadStockGradeFilter === 'function') await loadStockGradeFilter();
  if (typeof loadReceiveGradeFilter === 'function') await loadReceiveGradeFilter();
  if (typeof loadAlertGradeFilter === 'function') await loadAlertGradeFilter();
  renderMaster();
}
async function delMaster(id) {
  if (!confirm('ยืนยันลบ?')) return;
  const { error } = await supabase.from('paper_specs').delete().eq('id', id);
  if (error) return alert(error.message);
  await loadMaster(); renderMaster();
}
async function clearMaster() {
  if (!confirm('ลบ Master Data ทั้งหมด?')) return;
  const { error } = await supabase.from('paper_specs').delete().neq('id', 0);
  if (error) return alert(error.message);
  await loadMaster(); renderMaster();
}
function exportMaster() {
  if (!masterCache.length) return alert('ไม่มีข้อมูล');
  const data = masterCache.map(r => ({
    grade: r.grade, gram: r.gram, size: r.size,
    item_code: r.item_code, std_weight_kg: r.std_weight_kg,
    size_mm_roll: ROLL_MM_BY_INCH[Number(r.size)] || '', size_mm_job: jobMmsOfInch(r.size).join(' / ')   // ข้อมูลอ้างอิง (ตอน Import ไม่ใช้)
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Master');
  XLSX.writeFile(wb, `master_${new Date().toISOString().slice(0,10)}.xlsx`);
}

// ================= IMPORT MASTER =================
function importMaster(ev) {
  const f = ev.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = async e => {
    try {
      showProgress('masterProgress', 0, 1, 'กำลังอ่านไฟล์...');
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      showProgress('masterProgress', 0, rows.length, `อ่านได้ ${rows.length} แถว กำลังตรวจสอบ...`);

      const payload = [];
      const errors = [];
      const seenKeys = new Set();

      rows.forEach((row, i) => {
        const grade = String(findColumn(row, MASTER_COLS.grade) || '').trim();
        const gram = Number(findColumn(row, MASTER_COLS.gram));
        const size = Number(findColumn(row, MASTER_COLS.size));
        const item_code = String(findColumn(row, MASTER_COLS.item_code) || '').trim();
        const std_weight_kg = Number(findColumn(row, MASTER_COLS.std_weight_kg));

        if (!grade || !gram || !size || !item_code || !std_weight_kg) {
          errors.push(`แถว ${i+2}: ข้อมูลไม่ครบ`);
          return;
        }
        const key = `${grade}|${gram}|${size}`;
        if (seenKeys.has(key)) {
          errors.push(`แถว ${i+2} (${item_code}): ซ้ำในไฟล์`);
          return;
        }
        seenKeys.add(key);
        payload.push({ grade, gram, size, item_code, std_weight_kg });
      });

      if (!payload.length) {
        hideProgress('masterProgress');
        showMsg('importMasterMsg', `⚠ ไม่มีแถวที่บันทึกได้`, 'err');
        return;
      }

      showProgress('masterProgress', 0, 1, `กำลังบันทึก ${payload.length} แถว...`);
      const { data, error } = await supabase.rpc('import_master_batch', { rows: payload });
      if (error) {
        hideProgress('masterProgress');
        showMsg('importMasterMsg', '❌ บันทึกไม่สำเร็จ: ' + error.message, 'err');
        return;
      }

      hideProgress('masterProgress');
      let html = `✅ Master: เพิ่ม ${data.added} · อัปเดต ${data.updated}` + (errors.length ? ` · ⚠ ข้าม ${errors.length}` : '');
      showMsg('importMasterMsg', html, errors.length ? 'err' : 'ok');

      await loadMaster();
      await loadGradeFilter();
      if (typeof loadSizeFilter === 'function') await loadSizeFilter();
      if (typeof loadStockGradeFilter === 'function') await loadStockGradeFilter();
      if (typeof loadReceiveGradeFilter === 'function') await loadReceiveGradeFilter();
      if (typeof loadAlertGradeFilter === 'function') await loadAlertGradeFilter();
      renderMaster();
    } catch (ex) {
      hideProgress('masterProgress');
      showMsg('importMasterMsg', 'อ่านไฟล์ไม่สำเร็จ: ' + ex.message, 'err');
    }
  };
  r.readAsArrayBuffer(f);
  ev.target.value = '';
}

// ================= DATA TAB =================
const RAW_COLUMNS = [
  { key: 'id', label: 'id' },
  { key: 'error_msg', label: 'error' },
  { key: 'plant_code', label: 'plant_code' },
  { key: 'plant_desc', label: 'plant_desc' },
  { key: 'corrugator_no', label: 'corrugator_no' },
  { key: 'doc_date', label: 'doc_date', isExcelDate: true },
  { key: 'doc_shift', label: 'doc_shift' },
  { key: 'doc_no', label: 'doc_no' },
  { key: 'stand', label: 'stand' },
  { key: 'isn', label: 'isn' },
  { key: 'roll_ssn', label: 'roll_ssn' },
  { key: 'grade', label: 'grade' },
  { key: 'width', label: 'width' },
  { key: 'quality', label: 'quality' },
  { key: 'supplier', label: 'supplier' },
  { key: 'dimeter', label: 'dimeter' },
  { key: 'kgs', label: 'kgs' },
  { key: 'return_dimeter', label: 'return_dimeter' },
  { key: 'return_kgs', label: 'return_kgs' },
  { key: 'used_kgs', label: 'used_kgs' },
  { key: 'roll_for_customer', label: 'roll_for_customer' },
  { key: 'loc', label: 'loc' },
  { key: 'warehouse_no', label: 'warehouse_no' },
  { key: 'usage_date', label: 'usage_date' },
  { key: 'item_code', label: 'item_code' },
  { key: 'import_at', label: 'import_at' },
  { key: 'import_batch_id', label: 'batch' },
  { key: 'is_valid', label: 'สถานะ' }
];

async function renderData() {
  $('dataBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>';

  if (!$('dtBatch').dataset.loaded) {
    try {
      const batches = await fetchAllRows(() =>
        supabase.from('usage_records_raw').select('import_batch_id, import_at').order('import_at', { ascending: false })
      );
      const seen = new Map();
      batches.forEach(b => {
        if (b.import_batch_id && !seen.has(b.import_batch_id)) {
          seen.set(b.import_batch_id, b.import_at);
        }
      });
      const arr = [...seen.entries()];
      $('dtBatch').innerHTML = '<option value="">ทั้งหมด</option>' +
        arr.map(([id, at]) => `<option value="${id}">${new Date(at).toLocaleString('th-TH')}</option>`).join('');
      $('dtBatch').dataset.loaded = '1';
    } catch(e) { /* ignore */ }
  }

  const from = toISODate($('dtFrom').value);
  const to   = toISODate($('dtTo').value);
  const valid = $('dtValid').value;
  const batch = $('dtBatch').value;

  const rows = await fetchAllRows(() => {
    let q = supabase.from('usage_records_raw').select('*').order('id', { ascending: false });
    if (from)  q = q.gte('usage_date', from);
    if (to)    q = q.lte('usage_date', to);
    if (valid === 'valid')   q = q.eq('is_valid', true);
    if (valid === 'invalid') q = q.eq('is_valid', false);
    if (batch) q = q.eq('import_batch_id', batch);
    return q;
  });

  dataCache = rows;

  let html = '<div class="data-scroll"><table class="data-table"><thead><tr>';
  RAW_COLUMNS.forEach(c => html += `<th>${c.label}</th>`);
  html += '</tr></thead><tbody>';

  if (!rows.length) {
    html += `<tr><td colspan="${RAW_COLUMNS.length}" style="text-align:center;color:#94a3b8;padding:20px">ไม่มีข้อมูล</td></tr>`;
  } else {
    rows.slice(0, 2000).forEach(r => {
      const cls = r.is_valid === false ? 'invalid' : '';
      html += `<tr class="${cls}">`;
      RAW_COLUMNS.forEach(c => {
        let v = r[c.key];
        if (c.key === 'is_valid') {
          v = v ? '<span class="badge ok">✓</span>' : '<span class="badge bad">✗</span>';
        } else if (c.key === 'import_at' && v) {
          v = new Date(v).toLocaleString('th-TH');
        } else if (c.isExcelDate && v !== null && v !== undefined && v !== '') {
          v = excelDateToThai(Number(v));
        } else {
          v = esc(v);
        }
        html += `<td>${v ?? ''}</td>`;
      });
      html += '</tr>';
    });
  }
  html += '</tbody></table></div>';
  html += `<div style="margin-top:8px;font-size:13px;color:#64748b">แสดง ${Math.min(rows.length, 2000)} / ${rows.length} แถว</div>`;
  $('dataBody').innerHTML = html;
}

function exportData() {
  if (!dataCache.length) return alert('ไม่มีข้อมูล');
  const data = dataCache.map(r => {
    const o = {};
    RAW_COLUMNS.forEach(c => {
      let v = r[c.key];
      if (c.isExcelDate && v !== null && v !== undefined && v !== '') {
        v = excelDateToThai(Number(v));
      }
      o[c.label] = v;
    });
    return o;
  });
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'RawData');
  XLSX.writeFile(wb, `raw_usage_${new Date().toISOString().slice(0,10)}.xlsx`);
}

// ================= LATEST BATCH =================
async function renderLatestBatch() {
  const el = $('latestBatch');
  el.innerHTML = '<p style="color:#94a3b8;font-size:13px">กำลังโหลด...</p>';

  const { data: latest } = await supabase
    .from('usage_records_raw')
    .select('import_batch_id, import_at')
    .order('import_at', { ascending: false })
    .limit(1);

  if (!latest || !latest.length) {
    el.innerHTML = '<p style="color:#94a3b8;font-size:13px">ยังไม่มีข้อมูลที่ import</p>';
    return;
  }

  const batchId = latest[0].import_batch_id;
  const batchAt = new Date(latest[0].import_at).toLocaleString('th-TH');

  const validRows = await fetchAllRows(() =>
    supabase.from('usage_records_raw').select('*').eq('import_batch_id', batchId).eq('is_valid', true).limit(10)
  );
  const invalidRows = await fetchAllRows(() =>
    supabase.from('usage_records_raw').select('*').eq('import_batch_id', batchId).eq('is_valid', false)
  );
  const totalInBatch = await fetchAllRows(() =>
    supabase.from('usage_records_raw').select('id', { count: 'exact', head: false }).eq('import_batch_id', batchId)
  );

  let html = `<div class="msg info">
    <b>Batch ล่าสุด:</b> ${batchAt}<br>
    <b>ทั้งหมด:</b> ${totalInBatch.length} แถว · 
    <b style="color:#166534">ถูกต้อง:</b> ${totalInBatch.length - invalidRows.length} · 
    <b style="color:#dc2626">ไม่ผ่าน:</b> ${invalidRows.length}
  </div>`;

  html += '<h3 style="margin-top:16px">✅ ตัวอย่าง 10 แถวที่ถูกต้อง</h3>';
  html += '<div class="data-scroll" style="max-height:400px"><table class="data-table"><thead><tr>';
  ['id','doc_date','doc_no','grade','width','used_kgs','item_code','usage_date','roll_for_customer'].forEach(k => html += `<th>${k}</th>`);
  html += '</tr></thead><tbody>';
  if (!validRows.length) {
    html += '<tr><td colspan="9" style="text-align:center;color:#94a3b8">ไม่มีแถวที่ถูกต้อง</td></tr>';
  } else {
    validRows.forEach(r => {
      html += '<tr>';
      ['id','doc_date','doc_no','grade','width','used_kgs','item_code','usage_date','roll_for_customer'].forEach(k => {
        let v = r[k];
        if (k === 'doc_date' && v !== null && v !== undefined && v !== '') {
          v = excelDateToThai(Number(v));
        }
        html += `<td>${esc(v) ?? ''}</td>`;
      });
      html += '</tr>';
    });
  }
  html += '</tbody></table></div>';

  html += `<h3 style="margin-top:16px">❌ แถวที่ไม่ผ่านทั้งหมด (${invalidRows.length} แถว)</h3>`;
  html += '<div class="data-scroll" style="max-height:400px"><table class="data-table"><thead><tr>';
  ['id','doc_date','doc_no','grade','width','used_kgs','error_msg'].forEach(k => html += `<th>${k}</th>`);
  html += '</tr></thead><tbody>';
  if (!invalidRows.length) {
    html += '<tr><td colspan="7" style="text-align:center;color:#94a3b8">ไม่มีแถวที่ไม่ผ่าน 🎉</td></tr>';
  } else {
    invalidRows.forEach(r => {
      html += '<tr class="invalid">';
      ['id','doc_date','doc_no','grade','width','used_kgs'].forEach(k => {
        let v = r[k];
        if (k === 'doc_date' && v !== null && v !== undefined && v !== '') {
          v = excelDateToThai(Number(v));
        }
        html += `<td>${esc(v) ?? ''}</td>`;
      });
      html += `<td><b>${esc(r.error_msg) || 'ไม่ทราบสาเหตุ'}</b></td>`;
      html += '</tr>';
    });
  }
  html += '</tbody></table></div>';

  el.innerHTML = html;
}

// ข้อมูล "เบิกใช้" ใน usage_records_raw = แถวที่ไม่มี sbjob_no · ส่วน "ผลผลิต" (นำเข้าจากหน้ารายงานการใช้ม้วนตามผลผลิต) มี sbjob_no
// จึงแยกสองชนิดออกจากกัน: ตรวจซ้ำ/ลบ/Export ของเบิกใช้ ต้องไม่แตะข้อมูลผลผลิตของวันเดียวกัน
const onlyIssueRows = q => q.or('sbjob_no.is.null,sbjob_no.eq.');

// ================= IMPORT USAGE =================
function importUsage(ev) {
  const f = ev.target.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = async e => {
    try {
      showProgress('usageProgress', 0, 1, 'กำลังอ่านไฟล์...');
      const wb = XLSX.read(e.target.result, { type: 'array' });
      // ใช้ชีท "ข้อมูลเบิกผลิต" ถ้ามี (ไฟล์ใหม่มีหลายชีท) ไม่เช่นนั้นใช้ชีทแรก
      const sheetName = wb.SheetNames.find(n => String(n).trim() === 'ข้อมูลเบิกผลิต') || wb.SheetNames[0];
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName]);
      showProgress('usageProgress', 0, rows.length, `อ่านได้ ${rows.length} แถว กำลังเตรียมข้อมูล...`);

      const payload = [];
      let skippedJunk = 0;
      rows.forEach((row) => {
        // ข้ามแถวที่ไม่ใช่ข้อมูลเบิกใช้ (เช่น รายการรหัสลูกค้า/ผู้ขายที่อยู่ท้ายแผ่นงาน) — ไม่มีทั้งวันที่ เลขเอกสาร เกรด และเลขม้วน
        if (!findColumn(row, USAGE_COLS.doc_date) && !findColumn(row, USAGE_COLS.doc_no) && !findColumn(row, USAGE_COLS.grade) && !findColumn(row, USAGE_COLS.roll_ssn) && !findColumn(row, USAGE_COLS.isn)) { skippedJunk++; return; }
        const usage_date = toISODate(findColumn(row, USAGE_COLS.doc_date));
        const gradegram  = String(findColumn(row, USAGE_COLS.grade) || '').trim();
        const width      = Number(findColumn(row, USAGE_COLS.width));
        const used_kgs   = Number(findColumn(row, USAGE_COLS.used_kgs));

        const item_code = (usage_date && gradegram && width) ? findItemCode(gradegram, width) : null;

        payload.push({
          plant_code:        findColumn(row, USAGE_COLS.plant_code) || '',
          plant_desc:        findColumn(row, USAGE_COLS.plant_desc) || '',
          corrugator_no:     findColumn(row, USAGE_COLS.corrugator_no) || '',
          doc_date:          findColumn(row, USAGE_COLS.doc_date) || '',
          doc_shift:         findColumn(row, USAGE_COLS.doc_shift) || '',
          doc_no:            findColumn(row, USAGE_COLS.doc_no) || '',
          stand:             findColumn(row, USAGE_COLS.stand) || '',
          isn:               findColumn(row, USAGE_COLS.isn) || '',
          roll_ssn:          findColumn(row, USAGE_COLS.roll_ssn) || '',
          grade:             gradegram,
          width:             isNaN(width) ? '' : width,
          quality:           findColumn(row, USAGE_COLS.quality) || '',
          supplier:          findColumn(row, USAGE_COLS.supplier) || '',
          dimeter:           findColumn(row, USAGE_COLS.dimeter) ?? '',
          kgs:               findColumn(row, USAGE_COLS.kgs) ?? '',
          return_dimeter:    findColumn(row, USAGE_COLS.return_dimeter) ?? '',
          return_kgs:        findColumn(row, USAGE_COLS.return_kgs) ?? '',
          used_kgs:          isNaN(used_kgs) ? '' : used_kgs,
          roll_for_customer: findColumn(row, USAGE_COLS.roll_for_customer) || '',
          loc:               findColumn(row, USAGE_COLS.loc) || '',
          warehouse_no:      findColumn(row, USAGE_COLS.warehouse_no) || '',
          usage_date:        usage_date,
          item_code:         item_code || '',
          created_by:        currentUser.id
        });
      });

      // กันนำเข้าซ้ำ: ถ้าวันที่ (usage_date) ในไฟล์มีข้อมูลอยู่แล้ว ห้ามนำเข้า ต้องลบวันนั้นก่อน
      const fileDates = [...new Set(payload.map(p => p.usage_date).filter(Boolean))].sort();
      if (fileDates.length) {
        showProgress('usageProgress', 0, fileDates.length, 'กำลังตรวจสอบวันที่ที่มีข้อมูลแล้ว...');
        const dup = [];
        for (const d of fileDates) {
          const { count, error: ce } = await onlyIssueRows(supabase.from('usage_records_raw').select('id', { count: 'exact', head: true }).eq('usage_date', d));
          if (ce) { hideProgress('usageProgress'); showMsg('importUsageMsg', `❌ ตรวจสอบวันที่ซ้ำไม่สำเร็จ ยังไม่ได้นำเข้าอะไร<br><b>Error:</b> ${ce.message}`, 'err'); return; }
          if (count > 0) dup.push({ d, count });
        }
        hideProgress('usageProgress');
        if (dup.length) {
          const fmt = d => d.split('-').reverse().map((x, i) => i === 2 ? (+x + 543) : x).join('/');
          showMsg('importUsageMsg',
            `⛔ <b>ยังไม่ได้นำเข้า — ไม่มีการบันทึกข้อมูลใดๆ</b><br>ไฟล์นี้มีวันที่ที่มีข้อมูลในระบบแล้ว:<br>` +
            dup.slice(0, 10).map(x => `• ${fmt(x.d)} มีอยู่แล้ว ${x.count.toLocaleString()} แถว`).join('<br>') +
            (dup.length > 10 ? `<br>… และอีก ${dup.length - 10} วัน` : '') +
            `<br>ถ้าต้องการนำเข้าใหม่ ให้กด <b>🗑 ลบตามวัน</b> ของวันดังกล่าวก่อน แล้วนำเข้าอีกครั้ง`, 'err');
          return;
        }
      }

      const CHUNK_SIZE = 500;
      const batchId = crypto.randomUUID();
      const totalChunks = Math.ceil(payload.length / CHUNK_SIZE);

      let sumTotal = 0, sumValid = 0, sumInvalid = 0;

      for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
        const chunk = payload.slice(i, i + CHUNK_SIZE);
        const chunkNo = Math.floor(i / CHUNK_SIZE) + 1;

        showProgress('usageProgress', i + chunk.length, payload.length,
          `กำลังบันทึกชุดที่ ${chunkNo}/${totalChunks} (${i + chunk.length}/${payload.length} แถว)...`);

        const { data, error } = await supabase.rpc('import_usage_full', {
          rows: chunk,
          batch_id: batchId
        });

        if (error) {
          hideProgress('usageProgress');
          showMsg('importUsageMsg',
            `❌ บันทึกชุดที่ ${chunkNo}/${totalChunks} ไม่สำเร็จ<br><b>Error:</b> ${error.message}`,
            'err');
          await renderLatestBatch();
          return;
        }

        sumTotal   += data.total   || 0;
        sumValid   += data.valid   || 0;
        sumInvalid += data.invalid || 0;
      }

      hideProgress('usageProgress');
      let html = `✅ ทั้งหมด ${sumTotal} แถว · 
        <b style="color:#166534">ผ่าน ${sumValid}</b> · 
        <b style="color:#dc2626">ไม่ผ่าน ${sumInvalid}</b>`;
      if (skippedJunk) html += `<br><span style="color:#64748b">ข้าม ${skippedJunk} แถวที่ไม่ใช่ข้อมูลเบิกใช้ (ไม่มีวันที่/เลขเอกสาร/เกรด/เลขม้วน)</span>`;
      showMsg('importUsageMsg', html, sumInvalid ? 'info' : 'ok');

      await renderLatestBatch();
    } catch (ex) {
      hideProgress('usageProgress');
      showMsg('importUsageMsg', 'อ่านไฟล์ไม่สำเร็จ: ' + ex.message, 'err');
    }
  };
  r.readAsArrayBuffer(f);
  ev.target.value = '';
}

// ================= DELETE BY MONTH =================
function openDeleteMonth() {
  $('delMonth').value = currentMonthStr();
  $('deleteMonthMsg').innerHTML = '';
  openModal('modalDeleteMonth');
}

async function exportMonthBeforeDelete() {
  const m = $('delMonth').value;
  if (!m) return alert('เลือกเดือนก่อน');
  const [y, mo] = m.split('-').map(Number);

  $('deleteMonthMsg').innerHTML = '<div class="msg info">กำลังดึงข้อมูล...</div>';
  const rows = await fetchAllRows(() =>
    supabase.from('usage_records_raw').select('*')
      .gte('usage_date', `${m}-01`)
      .lte('usage_date', `${y}-${pad(mo)}-${pad(new Date(y, mo, 0).getDate())}`)
  );

  if (!rows.length) {
    $('deleteMonthMsg').innerHTML = '<div class="msg err">ไม่พบข้อมูลในเดือนนี้</div>';
    return;
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'RawData');
  XLSX.writeFile(wb, `raw_${m}.xlsx`);
  $('deleteMonthMsg').innerHTML = `<div class="msg ok">✅ Export ${rows.length} แถวแล้ว</div>`;
}

// แปลง 'YYYY-MM' → 'พ.ย. 2569' (V.16.1: เพิ่ม เพราะเดิมไม่มีฟังก์ชันนี้ ทำให้ "ลบตามเดือน" error)
function thaiMonthShort(ym) {
  const names = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const [y, m] = String(ym).split('-').map(Number);
  if (!y || !m) return String(ym);
  return `${names[m - 1]} ${y + 543}`;
}

async function confirmDeleteMonth() {
  const m = $('delMonth').value;
  if (!m) return;
  const [y, mo] = m.split('-').map(Number);
  const fromShort = thaiMonthShort(m);
  if (!confirm(`⚠️ ยืนยันลบข้อมูลของเดือน ${fromShort}?`)) return;

  $('deleteMonthMsg').innerHTML = '<div class="msg info">กำลังลบ...</div>';
  const { data, error } = await supabase.rpc('delete_usage_by_month', { p_year: y, p_month: mo });
  if (error) {
    $('deleteMonthMsg').innerHTML = `<div class="msg err">ลบไม่สำเร็จ: ${error.message}</div>`;
    return;
  }
  $('deleteMonthMsg').innerHTML = `<div class="msg ok">
    ✅ ลบแล้วทั้งหมด ${data.deleted} แถว<br>
    (usage_records: ${data.deleted_main} · raw: ${data.deleted_raw})
  </div>`;
  setTimeout(() => { closeModal('modalDeleteMonth'); renderLatestBatch(); }, 2000);
}

// ================= LATEST BATCH (modal) =================
function openLatestBatch() { openModal('modalLatestBatch'); renderLatestBatch(); }

// ================= DELETE BY DAY =================
function openDeleteDay() {
  const t = new Date(), iso = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  $('delDayFrom').value = iso; $('delDayTo').value = iso;
  $('deleteDayMsg').innerHTML = '';
  openModal('modalDeleteDay');
}
function dayRange() {
  const f = $('delDayFrom').value, t = $('delDayTo').value;
  if (!f || !t) { alert('เลือกวันที่ให้ครบ'); return null; }
  if (f > t) { alert('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด'); return null; }
  return { f, t };
}
async function exportDayBeforeDelete() {
  const r = dayRange(); if (!r) return;
  $('deleteDayMsg').innerHTML = '<div class="msg info">กำลังดึงข้อมูล...</div>';
  const rows = await fetchAllRows(() => onlyIssueRows(supabase.from('usage_records_raw').select('*').gte('usage_date', r.f).lte('usage_date', r.t)));
  if (!rows.length) { $('deleteDayMsg').innerHTML = '<div class="msg err">ไม่พบข้อมูลในช่วงวันที่นี้</div>'; return; }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'RawData');
  XLSX.writeFile(wb, `raw_${r.f}_${r.t}.xlsx`);
  $('deleteDayMsg').innerHTML = `<div class="msg ok">✅ Export ${rows.length} แถวแล้ว</div>`;
}
async function confirmDeleteDay() {
  const r = dayRange(); if (!r) return;
  const msg = $('deleteDayMsg');
  msg.innerHTML = '<div class="msg info">กำลังตรวจนับ...</div>';
  const cnt = async tb => { let q = supabase.from(tb).select('id', { count: 'exact', head: true }).gte('usage_date', r.f).lte('usage_date', r.t); if (tb === 'usage_records_raw') q = onlyIssueRows(q); const { count, error } = await q; if (error) throw error; return count || 0; };
  try {
    const nRaw = await cnt('usage_records_raw'), nMain = await cnt('usage_records');
    if (!nRaw && !nMain) { msg.innerHTML = '<div class="msg err">ไม่พบข้อมูลในช่วงวันที่นี้</div>'; return; }
    const th = d => d.split('-').reverse().map((x, i) => i === 2 ? (+x + 543) : x).join('/');
    const lbl = r.f === r.t ? th(r.f) : `${th(r.f)} ถึง ${th(r.t)}`;
    if (!confirm(`⚠️ ยืนยันลบข้อมูลเบิกใช้วันที่ ${lbl}?\n(ไม่ลบข้อมูลผลผลิต)\n\nusage_records_raw: ${nRaw} แถว\nusage_records: ${nMain} แถว\n\nไม่สามารถกู้คืนได้`)) { msg.innerHTML = ''; return; }
    msg.innerHTML = '<div class="msg info">กำลังลบ...</div>';
    // ลบ raw ก่อน แล้วตรวจว่าลบได้จริง (ถ้าสิทธิ์ไม่พอ จะหยุดก่อนแตะตารางหลัก)
    const d1 = await onlyIssueRows(supabase.from('usage_records_raw').delete().gte('usage_date', r.f).lte('usage_date', r.t));
    if (d1.error) throw d1.error;
    const left = await cnt('usage_records_raw');
    if (left > 0) { msg.innerHTML = `<div class="msg err">ลบ usage_records_raw ไม่ครบ (เหลือ ${left} แถว) อาจไม่มีสิทธิ์ลบ — ยังไม่ได้แตะ usage_records</div>`; return; }
    const d2 = await supabase.from('usage_records').delete().gte('usage_date', r.f).lte('usage_date', r.t);
    if (d2.error) throw d2.error;
    const left2 = await cnt('usage_records');
    msg.innerHTML = left2 > 0
      ? `<div class="msg err">ลบ raw แล้ว ${nRaw} แถว แต่ usage_records ยังเหลือ ${left2} แถว — ส่งข้อความนี้ให้ผู้ดูแลระบบ</div>`
      : `<div class="msg ok">✅ ลบแล้ว raw ${nRaw} แถว · usage_records ${nMain} แถว</div>`;
    setTimeout(() => { if (!left2) { closeModal('modalDeleteDay'); } renderLatestBatch(); if (typeof renderUsageIssue === 'function' && $('uiBody')) renderUsageIssue(); }, 1800);
  } catch (e) {
    msg.innerHTML = `<div class="msg err">ลบไม่สำเร็จ: ${e.message || e}</div>`;
  }
}

// ================= USERS =================
async function callAdmin(action, payload = {}) {
  let { data: { session } } = await supabase.auth.getSession();

  if (session && session.expires_at * 1000 < Date.now() + 60000) {
    const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
    if (refreshErr) {
      console.warn('refreshSession failed:', refreshErr);
      return handleSessionExpired();
    }
    session = refreshed?.session;
  }

  if (!session) return handleSessionExpired();

  try {
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) {
      console.warn('Session invalid at server:', userErr?.message);
      return handleSessionExpired();
    }
  } catch (e) {
    console.warn('getUser error:', e);
  }

  const res = await fetch(EDGE_FUNCTION_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
    body: JSON.stringify({ action, ...payload })
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'Edge function error');
  return json;
}

async function handleSessionExpired() {
  showToast('Session หมดอายุ กำลังกลับหน้า login...', 'warn', 2000);
  try {
    await supabase.auth.signOut({ scope: 'global' });
  } catch (e) {
    console.warn('signOut error:', e);
  }
  // V.16.2 FIX: ล้างเฉพาะข้อมูลล็อกอินของ Supabase (เดิม clear ทั้งหมด ทำให้ธง PO และการตั้งค่าอื่นหาย)
  try {
    [localStorage, sessionStorage].forEach(store => {
      Object.keys(store).filter(k => k.startsWith('sb-') || k.includes('supabase.auth')).forEach(k => store.removeItem(k));
    });
  } catch (e) { console.warn('clear auth storage error:', e); }
  setTimeout(() => location.reload(), 1500);
  throw new Error('Session หมดอายุ');
}

async function loadUsers() {
  if (!isAdmin() || !HAS_EDGE_FUNCTION) return;
  $('usersBody').innerHTML = '<p>กำลังโหลด...</p>';
  try {
    const { users } = await callAdmin('list');
    let html = '<div class="set-scroll"><table class="data-table set-table"><thead><tr><th style="width:56px">#</th><th>ชื่อผู้ใช้</th><th>ชื่อ-นามสกุล</th><th>สิทธิ์</th><th>เข้าใช้ล่าสุด</th><th style="width:300px;text-align:center">จัดการ</th></tr></thead><tbody>';
    users.forEach((u, i) => {
      const last = u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleString('th-TH') : '-';
      html += `<tr><td>${i+1}</td><td><b>${esc(u.username)}</b></td><td>${esc(u.full_name) || '-'}</td>
        <td><span class="set-role role-${esc(u.role)}">${esc(u.role)}</span></td>
        <td>${last}</td>
        <td class="set-act"><button type="button" class="sb-btn" onclick='openChangeRole(${JSON.stringify(u)})'>เปลี่ยน Role</button><button type="button" class="sb-btn" onclick='openResetPass(${JSON.stringify(u)})'>Reset รหัส</button>${u.id !== currentUser.id ? `<button type="button" class="sb-btn danger" onclick="delUser('${u.id}','${esc(u.username)}')">ลบ</button>` : ''}</td></tr>`;
    });
    html += '</tbody></table></div>';
    $('usersBody').innerHTML = html;
  } catch (e) {
    showMsg('usersMsg', 'โหลดไม่สำเร็จ: ' + e.message, 'err');
    $('usersBody').innerHTML = '';
  }
}

function openUserForm() {
  ['uName','uFullName','uPassword'].forEach(k => $(k).value = '');
  $('uRole').value = 'user';
  $('userFormError').innerHTML = '';
  openModal('modalUser');
}

async function saveUser() {
  const username = $('uName').value.trim();
  const full_name = $('uFullName').value.trim();
  const password = $('uPassword').value;
  const role = $('uRole').value;
  try {
    await callAdmin('create', { username, full_name, password, role });
    closeModal('modalUser');
    showMsg('usersMsg', `✅ สร้างผู้ใช้ ${username} สำเร็จ`, 'ok');
    loadUsers();
  } catch (e) { $('userFormError').innerHTML = `<div class="msg err">${e.message}</div>`; }
}

function openChangeRole(u) {
  const newRole = prompt(`เปลี่ยน role ของ "${u.username}" เป็น (admin/user):`, u.role);
  if (!newRole || !['admin','user'].includes(newRole)) return;
  const newName = prompt('ชื่อ-นามสกุล:', u.full_name || u.username) || u.full_name;
  callAdmin('updateRole', { id: u.id, role: newRole, full_name: newName })
    .then(() => { showMsg('usersMsg', `✅ เปลี่ยน role เป็น ${newRole}`, 'ok'); loadUsers(); })
    .catch(e => showMsg('usersMsg', 'ผิดพลาด: ' + e.message, 'err'));
}

function openResetPass(u) {
  const newPass = prompt(`รหัสผ่านใหม่สำหรับ "${u.username}" (อย่างน้อย 6 ตัว):`);
  if (!newPass || newPass.length < 6) return;
  callAdmin('resetPassword', { id: u.id, password: newPass })
    .then(() => showMsg('usersMsg', `✅ เปลี่ยนรหัสของ ${u.username} แล้ว`, 'ok'))
    .catch(e => showMsg('usersMsg', 'ผิดพลาด: ' + e.message, 'err'));
}

async function delUser(id, username) {
  if (!confirm(`ลบผู้ใช้ "${username}" ถาวร?`)) return;
  try {
    await callAdmin('delete', { id });
    showMsg('usersMsg', `✅ ลบ ${username} แล้ว`, 'ok');
    loadUsers();
  } catch (e) { showMsg('usersMsg', 'ผิดพลาด: ' + e.message, 'err'); }
}

// ═══════════════════════════════════════════════════════════════
//  INIT  — V.13.8
// ═══════════════════════════════════════════════════════════════

(function init() {
  const now = new Date();
  if ($('titleMonth')) $('titleMonth').value = now.getMonth() + 1;
  if ($('titleYear'))  $('titleYear').value = now.getFullYear() + 543;
  if ($('filterYear')) $('filterYear').value = now.getFullYear() + 543;
  
  document.querySelectorAll('.modal-bg').forEach(el => {
    el.onclick = e => { if (e.target === el) el.classList.remove('show'); };
  });

  const dateInputIds = [
    'alertDate',
    'alertStockDate',
    'alertReceiveDate',
    'alertHistoryDate',
    'stockDate',
    'fifoDate',
    'receiveDate',
    'stockImportDate',
    'dtFrom',
    'dtTo',
    'exportPoDateFrom',
    'exportPoDateTo',
    'firstReceiveDateInput',
    'reservationDate',   // ✅ หน้าแรก
    'addResDate'         // ✅ Modal
  ];

  dateInputIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.setAttribute('type', 'text');
      el.setAttribute('placeholder', 'YYYY-MM-DD');
      el.setAttribute('autocomplete', 'new-password');
      el.setAttribute('aria-autocomplete', 'none');
      el.setAttribute('readonly', true);

      el.value = '';

      flatpickrInstances[id] = flatpickr(el, {
        locale: "th",
        dateFormat: "Y-m-d",
        allowInput: false,
        disableMobile: true
      });

      setTimeout(() => {
        if (el) el.removeAttribute('readonly');
      }, 100);
    }
  });

  initSession();
})();

// =====================================================================
// 🔔 การแจ้งเตือน (กระดิ่งด้านบน) — ตาราง app_notifications / app_notification_state (notifications.sql)
//   window.pushNotification({kind,severity,audience,title,detail,link_tab,link_sec,link_label,dedupe_key})
//   severity: 'action' = ต้องดำเนินการ | 'info' = ทั่วไป · audience: 'all' | 'admin'
// =====================================================================
var NF = { rows: [], st: {}, tab: 'all', open: false, timer: null, err: '', built: false };
var NF_BELL = '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 19.5a2 2 0 0 0 4 0"/></svg>';
var NF_ICON = {
  order:  '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3.5h2.7l2.2 11.2a1.6 1.6 0 0 0 1.6 1.3h8.1a1.6 1.6 0 0 0 1.6-1.2L20.5 8H6.2"/>',
  count:  '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2 2 4-4"/>',
  import: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 10v10"/>',
  system: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16v.1"/>'
};
function nfVisible() { return NF.rows.filter(r => (r.audience !== 'admin' || isAdmin()) && !(NF.st[r.id] && NF.st[r.id].dismissed_at)); }
function nfUnread(r) { return !(NF.st[r.id] && NF.st[r.id].read_at); }
function nfWhen(iso) {
  const d = new Date(iso), n = new Date();
  const t = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false });
  const day0 = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day0(n) - day0(d)) / 864e5);
  if (diff <= 0) return 'วันนี้ ' + t;
  if (diff === 1) return 'เมื่อวาน ' + t;
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) + ' ' + t;
}
function nfIsToday(iso) { const d = new Date(iso), n = new Date(); return d.toDateString() === n.toDateString(); }

async function notifLoad() {
  if (!currentUser) return;
  try {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    const [a, b] = await Promise.all([
      supabase.from('app_notifications').select('*').gte('created_at', since).order('created_at', { ascending: false }).limit(100),
      supabase.from('app_notification_state').select('notification_id,read_at,dismissed_at').eq('user_id', currentUser.id)
    ]);
    if (a.error || b.error) {
      const e = a.error || b.error;
      NF.err = /does not exist|PGRST205|42P01/i.test((e.code || '') + (e.message || '')) ? 'missing' : (e.message || 'error');
      console.warn('notifLoad:', e); NF.rows = []; NF.st = {};
    } else {
      NF.err = ''; NF.rows = a.data || [];
      NF.st = {}; (b.data || []).forEach(s => { NF.st[s.notification_id] = s; });
    }
  } catch (e) { console.warn('notifLoad:', e); }
  notifRender();
}
async function notifMark(ids, patch) {
  ids = (ids || []).filter(Boolean); if (!ids.length) return;
  const now = new Date().toISOString();
  ids.forEach(id => { NF.st[id] = Object.assign({ notification_id: id }, NF.st[id] || {}, patch.read ? { read_at: now } : {}, patch.dismiss ? { dismissed_at: now, read_at: (NF.st[id] && NF.st[id].read_at) || now } : {}); });
  notifRender();
  const rows = ids.map(id => ({ user_id: currentUser.id, notification_id: id, read_at: NF.st[id].read_at || null, dismissed_at: NF.st[id].dismissed_at || null }));
  const { error } = await supabase.from('app_notification_state').upsert(rows, { onConflict: 'user_id,notification_id' });
  if (error) console.warn('notifMark:', error);
}
window.pushNotification = async function (n) {
  try {
    if (!currentUser || !n || !n.title) return;
    const row = { kind: n.kind || 'system', severity: n.severity || 'info', audience: n.audience || 'all', title: n.title, detail: n.detail || '',
      link_tab: n.link_tab || null, link_sec: n.link_sec || null, link_label: n.link_label || null, dedupe_key: n.dedupe_key || null, created_by: currentUser.id };
    const { error } = row.dedupe_key
      ? await supabase.from('app_notifications').upsert(row, { onConflict: 'dedupe_key', ignoreDuplicates: true })
      : await supabase.from('app_notifications').insert(row);
    if (error) console.warn('pushNotification:', error.message); else notifLoad();
  } catch (e) { console.warn('pushNotification:', e); }
};

function notifRender() {
  const vis = nfVisible(), unread = vis.filter(nfUnread), act = vis.filter(r => r.severity === 'action');
  const bd = $('notifBadge');
  if (bd) { bd.textContent = unread.length > 99 ? '99+' : String(unread.length); bd.classList.toggle('hidden', unread.length === 0); }
  const p = $('nfPanel'); if (!p || !NF.open) return;
  const list = NF.tab === 'action' ? act : NF.tab === 'unread' ? unread : vis;
  const item = r => {
    const ic = NF_ICON[r.kind] || NF_ICON.system, un = nfUnread(r);
    return '<div class="nf-it ' + (r.severity === 'action' ? 'act' : '') + '" data-id="' + r.id + '">' +
      '<div class="nf-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + ic + '</svg></div>' +
      '<div class="nf-bd"><div class="nf-t">' + esc(r.title) + (un ? '<i class="nf-dot"></i>' : '') + '</div>' +
      (r.detail ? '<div class="nf-d">' + esc(r.detail) + '</div>' : '') +
      (r.link_tab && r.link_label ? '<a class="nf-go" data-go="' + r.id + '">' + esc(r.link_label) + ' →</a>' : '') +
      '<div class="nf-m">' + nfWhen(r.created_at) + '</div></div>' +
      '<button type="button" class="nf-x" data-x="' + r.id + '" title="ซ่อนรายการนี้"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>';
  };
  const today = list.filter(r => nfIsToday(r.created_at)), older = list.filter(r => !nfIsToday(r.created_at));
  let body = '';
  if (NF.err === 'missing') body = '<div class="nf-empty">ยังไม่ได้ติดตั้งตารางแจ้งเตือน<br>ให้รันไฟล์ notifications.sql ใน Supabase</div>';
  else if (NF.err) body = '<div class="nf-empty">โหลดการแจ้งเตือนไม่สำเร็จ</div>';
  else if (!list.length) body = '<div class="nf-empty">ไม่มีการแจ้งเตือน</div>';
  else {
    if (today.length) body += '<div class="nf-grp">วันนี้</div>' + today.map(item).join('');
    if (older.length) body += '<div class="nf-grp">เมื่อวานและก่อนหน้า</div>' + older.map(item).join('');
  }
  p.innerHTML = '<div class="nf-h"><h3>การแจ้งเตือน</h3><a class="nf-all" id="nfAll">อ่านทั้งหมดแล้ว</a></div>' +
    '<div class="nf-tabs"><button data-nt="all" class="' + (NF.tab === 'all' ? 'a' : '') + '">ทั้งหมด</button>' +
    '<button data-nt="action" class="' + (NF.tab === 'action' ? 'a' : '') + '">ต้องดำเนินการ' + (act.length ? '<span class="o">' + act.length + '</span>' : '') + '</button>' +
    '<button data-nt="unread" class="' + (NF.tab === 'unread' ? 'a' : '') + '">ยังไม่อ่าน' + (unread.length ? '<span>' + unread.length + '</span>' : '') + '</button></div>' +
    '<div class="nf-list">' + body + '</div>';
}
function notifPlace() {
  const p = $('nfPanel'), b = $('notifBtn'); if (!p || !b) return;
  const r = b.getBoundingClientRect();
  p.style.top = (r.bottom + 8) + 'px';
  p.style.right = Math.max(10, window.innerWidth - r.right - 24) + 'px';
}
function notifToggle(force) {
  NF.open = force === undefined ? !NF.open : force;
  const p = $('nfPanel'); if (!p) return;
  p.classList.toggle('hidden', !NF.open);
  const b = $('notifBtn'); if (b) b.classList.toggle('on', NF.open);
  if (NF.open) { notifPlace(); notifRender(); notifLoad(); }
}
function notifInit() {
  if (!NF.built) {
    NF.built = true;
    const b = $('notifBtn'); if (!b) return;
    $('notifIcon').innerHTML = NF_BELL;
    const p = document.createElement('div'); p.id = 'nfPanel'; p.className = 'nf-panel hidden'; document.body.appendChild(p);
    b.addEventListener('click', e => { e.stopPropagation(); notifToggle(); });
    p.addEventListener('click', e => {
      e.stopPropagation();
      const t = e.target.closest('[data-nt]'); if (t) { NF.tab = t.dataset.nt; notifRender(); return; }
      if (e.target.closest('#nfAll')) { notifMark(nfVisible().filter(nfUnread).map(r => r.id), { read: true }); return; }
      const x = e.target.closest('[data-x]'); if (x) { notifMark([Number(x.dataset.x)], { dismiss: true }); return; }
      const g = e.target.closest('[data-go]');
      const it = e.target.closest('.nf-it');
      if (it) {
        const id = Number(it.dataset.id), r = NF.rows.find(z => z.id === id);
        if (nfUnread(r)) notifMark([id], { read: true });
        if (g && r && r.link_tab) {
          const sel = '.sb-item[data-tab="' + r.link_tab + '"]' + (r.link_sec ? '[data-sec="' + r.link_sec + '"]' : '');
          const nav = document.querySelector(sel) || document.querySelector('.sb-item[data-tab="' + r.link_tab + '"]');
          notifToggle(false); if (nav) nav.click();
        }
      }
    });
    document.addEventListener('click', () => { if (NF.open) notifToggle(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && NF.open) notifToggle(false); });
    window.addEventListener('resize', () => { if (NF.open) notifPlace(); });
  }
  notifLoad();
  if (!NF.timer) NF.timer = setInterval(() => { if (currentUser && !document.hidden) notifLoad(); else if (!currentUser) { clearInterval(NF.timer); NF.timer = null; } }, 60000);
}
