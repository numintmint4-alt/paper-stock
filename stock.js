// ═══════════════════════════════════════════════════════════════
//  STOCK V10.1 — stock.js — V.13.4 (Default Date: เมื่อวาน)
// ═══════════════════════════════════════════════════════════════

let stockSelectedGrades = [];
let stockAllGrades = [];

let stockSelectedCustomers = [];
let stockAllCustomers = [];

let stockSelectedLocs = [];
let stockAllLocs = [];

let stockSelectedStatuses = [];
const STOCK_ALL_STATUSES = ['full', 'scrap', 'waiting'];

const STOCK_STATUS_LABELS = {
  full: '✅ ม้วนเต็ม',
  scrap: '♻️ ม้วนเศษ',
  waiting: '⏳ รอกรอ'
};

let stockCache = [];
let stockLastMeta = null;   // เก็บวันที่/เงื่อนไขตัวกรองของรายงานที่แสดงอยู่ (ใช้ตอนบันทึก PDF)

function showSuccessModal(message) {
  let modal = document.getElementById('successModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'successModal';
    modal.className = 'modal-bg';
    modal.innerHTML = `
      <div class="modal" style="max-width:400px;text-align:center">
        <div style="font-size:48px;margin-bottom:10px">✅</div>
        <div id="successModalMsg" style="font-size:15px;color:#166534;margin-bottom:16px"></div>
        <button class="primary" onclick="document.getElementById('successModal').classList.remove('show')" style="width:100%">ตกลง</button>
      </div>`;
    document.body.appendChild(modal);
  }
  document.getElementById('successModalMsg').textContent = message;
  modal.classList.add('show');
}

async function initStockTab() {
  // 🔽 คำนวณหา "เมื่อวาน" (ข้ามวันอาทิตย์) 🔽
  const todayStr = getTodayISO();
  const target = new Date(todayStr);
  target.setDate(target.getDate() - 1);
  if (target.getDay() === 0) target.setDate(target.getDate() - 1); 
  
  const defaultDate = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;

  // 🔽 บังคับเขียนค่าลง Input และ Flatpickr 🔽
  const dateInput = $('stockDate');
  if (dateInput) dateInput.value = defaultDate; 
  
  if (window.flatpickrInstances['stockDate']) {
    window.flatpickrInstances['stockDate'].setDate(defaultDate, true); 
  }
  
  await loadStockGradeFilter();
  await loadStockCustomers();
  await loadStockLocs();
  loadStockStatusFilter();
  await renderStockMatrix();
}

function _attachDropdown(btnId, dropdownId, boxId, docKey) {
  const btn = $(btnId);
  const dropdown = $(dropdownId);
  const box = $(boxId);
  if (!btn || !dropdown || !box) return;

  if (btn.dataset.listenerAttached === '1') return;
  btn.dataset.listenerAttached = '1';

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdown.classList.toggle('hidden');
    btn.classList.toggle('open');
  });

  if (!window['_' + docKey + 'DocClick']) {
    window['_' + docKey + 'DocClick'] = (e) => {
      const b = $(btnId), d = $(dropdownId), bx = $(boxId);
      if (!b || !d || !bx) return;
      if (!bx.contains(e.target)) { d.classList.add('hidden'); b.classList.remove('open'); }
    };
    document.addEventListener('click', window['_' + docKey + 'DocClick']);
  }
}

async function loadStockGradeFilter() {
  stockAllGrades = [...new Set(
    masterCache.map(m => normalizeGrade(m.grade) + m.gram)
  )].sort();
  renderStockGradeList();
  updateStockGradeLabel();
  _attachDropdown('stockGradeFilterBtn', 'stockGradeDropdown', 'stockGradeFilterBox', 'stockGrade');
}

function renderStockGradeList() {
  const list = $('stockGradeList');
  if (!list) return;
  if (!stockAllGrades.length) {
    list.innerHTML = '<div style="padding:10px;text-align:center;color:#94a3b8;font-size:13px">ไม่มีข้อมูล</div>';
    return;
  }
  list.innerHTML = stockAllGrades.map(g => {
    const checked = stockSelectedGrades.includes(g);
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
        if (!stockSelectedGrades.includes(grade)) stockSelectedGrades.push(grade);
      } else {
        stockSelectedGrades = stockSelectedGrades.filter(g => g !== grade);
      }
      el.classList.toggle('checked', cb.checked);
      updateStockGradeLabel();
    });
  });
}

function updateStockGradeLabel() {
  const label = $('stockGradeFilterLabel');
  if (!label) return;
  if (stockSelectedGrades.length === 0) {
    label.textContent = 'ทั้งหมด'; label.style.color = '#1e293b';
  } else if (stockSelectedGrades.length === 1) {
    label.textContent = stockSelectedGrades[0]; label.style.color = '#1e40af';
  } else {
    label.textContent = `เลือก ${stockSelectedGrades.length} เกรด`; label.style.color = '#1e40af';
  }
}

function selectAllStockGrades() {
  stockSelectedGrades = [...stockAllGrades];
  renderStockGradeList(); updateStockGradeLabel();
}
function clearAllStockGrades() {
  stockSelectedGrades = [];
  renderStockGradeList(); updateStockGradeLabel();
}

async function loadStockCustomers() {
  try {
    const { data, error } = await supabase
      .from('stock_balance')
      .select('customer')
      .not('customer', 'is', null)
      .neq('customer', '');
    if (error) throw error;
    stockAllCustomers = [...new Set(data.map(d => d.customer))].filter(Boolean).sort();
  } catch (e) {
    console.warn('loadStockCustomers:', e);
    stockAllCustomers = [];
  }
  renderStockCustomerList();
  updateStockCustomerLabel();
  _attachDropdown('stockCustomerFilterBtn', 'stockCustomerDropdown', 'stockCustomerFilterBox', 'stockCustomer');
}

function renderStockCustomerList() {
  const list = $('stockCustomerList');
  if (!list) return;
  if (!stockAllCustomers.length) {
    list.innerHTML = '<div style="padding:10px;text-align:center;color:#94a3b8;font-size:13px">ไม่มีข้อมูล</div>';
    return;
  }
  list.innerHTML = stockAllCustomers.map(c => {
    const checked = stockSelectedCustomers.includes(c);
    return `<label class="item ${checked ? 'checked' : ''}" data-customer="${esc(c)}">
      <input type="checkbox" ${checked ? 'checked' : ''}>
      <span>${esc(c)}</span>
    </label>`;
  }).join('');

  list.querySelectorAll('.item').forEach(el => {
    const cb = el.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      const c = el.dataset.customer;
      if (cb.checked) {
        if (!stockSelectedCustomers.includes(c)) stockSelectedCustomers.push(c);
      } else {
        stockSelectedCustomers = stockSelectedCustomers.filter(x => x !== c);
      }
      el.classList.toggle('checked', cb.checked);
      updateStockCustomerLabel();
    });
  });
}

function updateStockCustomerLabel() {
  const label = $('stockCustomerFilterLabel');
  if (!label) return;
  if (stockSelectedCustomers.length === 0) {
    label.textContent = 'ทั้งหมด'; label.style.color = '#1e293b';
  } else if (stockSelectedCustomers.length === 1) {
    label.textContent = stockSelectedCustomers[0]; label.style.color = '#1e40af';
  } else {
    label.textContent = `เลือก ${stockSelectedCustomers.length} ลูกค้า`; label.style.color = '#1e40af';
  }
}

function selectAllStockCustomers() {
  stockSelectedCustomers = [...stockAllCustomers];
  renderStockCustomerList(); updateStockCustomerLabel();
}
function clearAllStockCustomers() {
  stockSelectedCustomers = [];
  renderStockCustomerList(); updateStockCustomerLabel();
}

async function loadStockLocs() {
  try {
    const { data, error } = await supabase
      .from('stock_balance')
      .select('loc')
      .not('loc', 'is', null)
      .neq('loc', '');
    if (error) throw error;
    stockAllLocs = [...new Set(data.map(d => d.loc))].filter(Boolean).sort();
  } catch (e) {
    console.warn('loadStockLocs:', e);
    stockAllLocs = ['LOC1', 'LOCF'];
  }
  renderStockLocList();
  updateStockLocLabel();
  _attachDropdown('stockLocFilterBtn', 'stockLocDropdown', 'stockLocFilterBox', 'stockLoc');
}

function renderStockLocList() {
  const list = $('stockLocList');
  if (!list) return;
  if (!stockAllLocs.length) {
    list.innerHTML = '<div style="padding:10px;text-align:center;color:#94a3b8;font-size:13px">ไม่มีข้อมูล</div>';
    return;
  }
  list.innerHTML = stockAllLocs.map(c => {
    const checked = stockSelectedLocs.includes(c);
    return `<label class="item ${checked ? 'checked' : ''}" data-loc="${esc(c)}">
      <input type="checkbox" ${checked ? 'checked' : ''}>
      <span>${esc(c)}</span>
    </label>`;
  }).join('');

  list.querySelectorAll('.item').forEach(el => {
    const cb = el.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      const c = el.dataset.loc;
      if (cb.checked) {
        if (!stockSelectedLocs.includes(c)) stockSelectedLocs.push(c);
      } else {
        stockSelectedLocs = stockSelectedLocs.filter(x => x !== c);
      }
      el.classList.toggle('checked', cb.checked);
      updateStockLocLabel();
    });
  });
}

function updateStockLocLabel() {
  const label = $('stockLocFilterLabel');
  if (!label) return;
  if (stockSelectedLocs.length === 0) {
    label.textContent = 'ทั้งหมด'; label.style.color = '#1e293b';
  } else if (stockSelectedLocs.length === 1) {
    label.textContent = stockSelectedLocs[0]; label.style.color = '#1e40af';
  } else {
    label.textContent = `เลือก ${stockSelectedLocs.length} Location`; label.style.color = '#1e40af';
  }
}

function selectAllStockLocs() {
  stockSelectedLocs = [...stockAllLocs];
  renderStockLocList(); updateStockLocLabel();
}
function clearAllStockLocs() {
  stockSelectedLocs = [];
  renderStockLocList(); updateStockLocLabel();
}

function loadStockStatusFilter() {
  renderStockStatusList();
  updateStockStatusLabel();
  _attachDropdown('stockStatusFilterBtn', 'stockStatusDropdown', 'stockStatusFilterBox', 'stockStatus');
}

function renderStockStatusList() {
  const list = $('stockStatusList');
  if (!list) return;
  list.innerHTML = STOCK_ALL_STATUSES.map(s => {
    const checked = stockSelectedStatuses.includes(s);
    return `<label class="item ${checked ? 'checked' : ''}" data-status="${s}">
      <input type="checkbox" ${checked ? 'checked' : ''}>
      <span>${STOCK_STATUS_LABELS[s]}</span>
    </label>`;
  }).join('');

  list.querySelectorAll('.item').forEach(el => {
    const cb = el.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      const s = el.dataset.status;
      if (cb.checked) {
        if (!stockSelectedStatuses.includes(s)) stockSelectedStatuses.push(s);
      } else {
        stockSelectedStatuses = stockSelectedStatuses.filter(x => x !== s);
      }
      el.classList.toggle('checked', cb.checked);
      updateStockStatusLabel();
    });
  });
}

function updateStockStatusLabel() {
  const label = $('stockStatusFilterLabel');
  if (!label) return;
  if (stockSelectedStatuses.length === 0) {
    label.textContent = 'ทั้งหมด'; label.style.color = '#1e293b';
  } else if (stockSelectedStatuses.length === 1) {
    label.textContent = STOCK_STATUS_LABELS[stockSelectedStatuses[0]] || stockSelectedStatuses[0];
    label.style.color = '#1e40af';
  } else {
    label.textContent = `เลือก ${stockSelectedStatuses.length} สถานะ`; label.style.color = '#1e40af';
  }
}

function selectAllStockStatuses() {
  stockSelectedStatuses = [...STOCK_ALL_STATUSES];
  renderStockStatusList(); updateStockStatusLabel();
}
function clearAllStockStatuses() {
  stockSelectedStatuses = [];
  renderStockStatusList(); updateStockStatusLabel();
}

async function renderStockMatrix() {
  const stockDate = getISODateFromInput('stockDate');
  if (!stockDate) { alert('กรุณาเลือกวันที่ Stock'); return; }

  const dateThai = thaiDateFull(stockDate);

  const custLabel = stockSelectedCustomers.length
    ? ` · ลูกค้า: ${stockSelectedCustomers.length === 1 ? stockSelectedCustomers[0] : stockSelectedCustomers.length + ' ราย'}`
    : '';
  const locLabel = stockSelectedLocs.length
    ? ` · ${stockSelectedLocs.join(', ')}`
    : '';
  const statusLabel = stockSelectedStatuses.length
    ? ` · ${stockSelectedStatuses.map(s => STOCK_STATUS_LABELS[s]).join(', ')}`
    : '';

  stockLastMeta = { iso: stockDate, dateThai, sub: (custLabel + locLabel + statusLabel).replace(/^ · /, '').replace(/[✅♻️⏳\uFE0F]/g, '').replace(/\s+/g, ' ').trim() };

  $('stockReportTitle').innerHTML = `
    รายงาน Stock คงเหลือ ม้วนกระดาษ<br>
    ประจำวันที่ ${dateThai}
    <div class="report-subtitle">(ทุกเกรด${custLabel}${locLabel}${statusLabel})</div>
  `;

  softLoad($('stockBody'), '<p class="ld-ph" style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>');

  try {
    const normalizedGrades = stockSelectedGrades.map(g => normalizeGrade(g));

    const rollStatusParam = stockSelectedStatuses.length > 0
      ? stockSelectedStatuses
      : null;

    const { data, error } = await supabase.rpc('get_stock_matrix', {
      p_stock_date: stockDate,
      p_grades: normalizedGrades.length > 0 ? normalizedGrades : null,
      p_customers: stockSelectedCustomers.length > 0 ? stockSelectedCustomers : null,
      p_locations: stockSelectedLocs.length > 0 ? stockSelectedLocs : null,
      p_roll_status: rollStatusParam
    });
    if (error) throw error;

    const rows = data || [];
    stockCache = rows;
    if (!rows.length) {
      $('stockBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:30px">ไม่มีข้อมูล Stock ในเงื่อนไขที่เลือก</p>';
      return;
    }

    const rowSet = new Map();
    const colSet = new Set();
    const cells = {};
    const rowTotals = {};
    const colTotals = {};

    rows.forEach(r => {
      const rk = r.gradegram || r.grade;
      const size = r.width;
      rowSet.set(rk, r.grade);
      colSet.add(size);

      const k = rk + '|' + size;
      if (!cells[k]) cells[k] = { full: 0, scrap: 0, waiting: 0, kgs: 0 };
      cells[k].full    += Number(r.full_count)    || 0;
      cells[k].scrap   += Number(r.scrap_count)   || 0;
      cells[k].waiting += Number(r.waiting_count) || 0;
      cells[k].kgs     += Number(r.total_kgs)     || 0;

      if (!rowTotals[rk]) rowTotals[rk] = { full: 0, scrap: 0, waiting: 0, kgs: 0 };
      rowTotals[rk].full    += Number(r.full_count)    || 0;
      rowTotals[rk].scrap   += Number(r.scrap_count)   || 0;
      rowTotals[rk].waiting += Number(r.waiting_count) || 0;
      rowTotals[rk].kgs     += Number(r.total_kgs)     || 0;

      if (!colTotals[size]) colTotals[size] = { full: 0, scrap: 0, waiting: 0, kgs: 0 };
      colTotals[size].full    += Number(r.full_count)    || 0;
      colTotals[size].scrap   += Number(r.scrap_count)   || 0;
      colTotals[size].waiting += Number(r.waiting_count) || 0;
      colTotals[size].kgs     += Number(r.total_kgs)     || 0;
    });

    const rowKeys = [...rowSet.keys()].sort();
    const colKeys = [...colSet].sort((a, b) => a - b);

    function buildCellText(v) {
      let h = '';
      if (v.full > 0)    h += `<b class="nf">${v.full}</b>`;
      if (v.scrap > 0)   h += `<b class="ns">${v.full > 0 ? '+' : '+'}${v.scrap}</b>`;
      if (v.waiting > 0) h += `<b class="nw">·${v.waiting}</b>`;
      return h;
    }

    function buildTotalText(v) {
      const total = (v.full || 0) + (v.scrap || 0) + (v.waiting || 0);
      return total > 0 ? `${total}` : '';
    }

    let html = '<div class="report-wrap"><table class="report-table"><thead><tr>';
    html += '<th class="grade-col">Gradegrams</th>';
    colKeys.forEach(s => html += `<th>${s}</th>`);
    html += '<th class="total-col">Total</th>';
    html += '</tr></thead><tbody>';

    rowKeys.forEach(rk => {
      html += '<tr>';
      html += `<td class="grade-col">${esc(rk)}</td>`;
      colKeys.forEach(s => {
        const v = cells[rk + '|' + s];
        if (!v || (v.full === 0 && v.scrap === 0 && v.waiting === 0)) {
          html += '<td class="empty">-</td>';
        } else {
          const cellTxt = buildCellText(v);
          html += `<td class="clickable" data-tip="Gradegrams ${esc(rk)} · Size ${s}" onclick="openStockDetail('${esc(rk)}', ${s})">
            <div class="cell-content">
              <div class="cell-main">${cellTxt}</div>
            </div>
          </td>`;
        }
      });
      const rt = rowTotals[rk];
      html += `<td class="total-col">${buildTotalText(rt)}</td>`;
      html += '</tr>';
    });

    html += '<tr class="total-row"><td class="grade-col">Total</td>';
    colKeys.forEach(s => {
      const ct = colTotals[s];
      html += `<td>${buildTotalText(ct)}</td>`;
    });
    const grand = { full: 0, scrap: 0, waiting: 0 };
    Object.values(colTotals).forEach(ct => {
      grand.full    += ct.full;
      grand.scrap   += ct.scrap;
      grand.waiting += ct.waiting;
    });
    html += `<td class="total-col">${buildTotalText(grand)}</td>`;
    html += '</tr></tbody></table></div>';

    const totalFull    = grand.full;
    const totalScrap   = grand.scrap;
    const totalWaiting = grand.waiting;
    const totalAll     = totalFull + totalScrap + totalWaiting;

    html += `<div class="report-foot">
      <b>📊 สรุป:</b>
      ม้วนเต็ม <b class="nf">${totalFull.toLocaleString()}</b> ·
      ม้วนเศษ <b class="ns">${totalScrap.toLocaleString()}</b> ·
      รอกรอ <b class="nw">${totalWaiting.toLocaleString()}</b> ·
      รวม <b style="color:#1e293b">${totalAll.toLocaleString()}</b> ม้วน
      <br>
      <span style="font-size:11px;color:#94a3b8">คลิก Cell เพื่อดู SN · วันที่: ${dateThai}</span>
    </div>`;

    $('stockBody').innerHTML = html;
  } catch (err) {
    console.error('renderStockMatrix error:', err);
    $('stockBody').innerHTML = `<div class="msg err">เกิดข้อผิดพลาด: ${esc(err.message)}</div>`;
  }
}

async function openStockDetail(gradegram, size) {
  const stockDate = getISODateFromInput('stockDate');
  if (!stockDate) return;

  $('stockDetailTitle').innerHTML = `
    ${esc(gradegram)} · Size ${size}
    <span class="stock-detail-sub">(วันที่ ${stockDate})</span>
  `;
  openModal('modalStockDetail');
  $('stockDetailBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>';

  try {
    const rollStatusParam = stockSelectedStatuses.length > 0
      ? stockSelectedStatuses
      : null;

    const { data, error } = await supabase.rpc('get_stock_detail', {
      p_stock_date: stockDate,
      p_grade: gradegram,
      p_width: size,
      p_roll_status: rollStatusParam
    });
    if (error) throw error;

    let rows = [];
    if (Array.isArray(data)) {
      rows = data;
    } else if (data && Array.isArray(data.data)) {
      rows = data.data;
    } else if (data && typeof data === 'object') {
      rows = [data];
    }

    if (!rows.length) {
      $('stockDetailBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">ไม่พบรายละเอียด</p>';
      return;
    }

    // วันที่รับม้วนเข้า (buy_date) — ถ้า RPC ไม่ส่งมา ดึงจาก stock_balance ด้วย SN
    if (rows.some(r => r.buy_date === undefined)) {
      try {
        const sns = rows.map(r => r.sn).filter(Boolean);
        const bd = {};
        for (let k = 0; k < sns.length; k += 200) {
          const { data: bdata } = await supabase.from('stock_balance').select('sn, buy_date').eq('stock_date', stockDate).in('sn', sns.slice(k, k + 200));
          (bdata || []).forEach(x => { bd[x.sn] = x.buy_date; });
        }
        rows.forEach(r => { r.buy_date = bd[r.sn]; });
      } catch (e) { console.warn('buy_date lookup failed', e); }
    }
    const fmtRecv = v => {
      if (!v) return '-';
      const t = String(v).trim();
      let d;
      if (/^\d{4,6}(\.\d+)?$/.test(t)) d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400000); // เลขวันที่แบบ Excel
      else d = new Date(t);
      if (isNaN(d)) return esc(t);
      if (/^\d{4,6}(\.\d+)?$/.test(t)) return String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + (d.getUTCFullYear() + 543);
      return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + (d.getFullYear() + 543);
    };

    const fullCount    = rows.filter(r => r.roll_status === 'full').length;
    const scrapCount   = rows.filter(r => r.roll_status === 'scrap').length;
    const waitingCount = rows.filter(r => r.roll_status === 'waiting').length;
    const totalKgs     = rows.reduce((s, r) => s + (Number(r.kgs) || 0), 0);

    let html = `<div class="pop-chips">
      <span class="pc">ทั้งหมด ${rows.length} ม้วน</span>
      <span class="pc pc-f">เต็ม ${fullCount}</span>
      <span class="pc pc-s">เศษ ${scrapCount}</span>
      <span class="pc pc-w">รอกรอ ${waitingCount}</span>
      <span class="pc pc-k">${totalKgs.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})} kg</span>
    </div>`;

    html += '<div class="pop-scroll"><table class="data-table pop-table"><thead><tr>';
    html += '<th>#</th><th>SN</th><th>Diameter</th><th>Kgs</th><th>Meter</th>';
    html += '<th>Supplier</th><th>QLT</th><th>Customer</th><th>Loc</th><th>วันที่รับเข้า</th><th>สถานะ</th>';
    html += '</tr></thead><tbody>';

    rows.forEach((r, i) => {
      const statusMap = {
        full:    { cls: 'full-row',    txt: '<span class="st st-f"><i></i>เต็ม</span>' },
        scrap:   { cls: 'scrap-row',   txt: '<span class="st st-s"><i></i>เศษ</span>' },
        waiting: { cls: 'waiting-row', txt: '<span class="st st-w"><i></i>รอกรอ</span>' }
      };
      const st = statusMap[r.roll_status] || { cls: '', txt: esc(r.roll_status || '-') };
      const custTxt = r.is_customer_roll ? `👤 ${esc(r.customer)}` : esc(r.customer) || '-';

      html += `<tr class="${st.cls}">
        <td>${i + 1}</td>
        <td><b>${esc(r.sn)}</b></td>
        <td>${Number(r.dimeter).toFixed(2)}</td>
        <td>${Number(r.kgs).toFixed(2)}</td>
        <td>${Number(r.meter || 0).toFixed(0)}</td>
        <td>${esc(r.supplier) || '-'}</td>
        <td>${esc(r.qlt) || '-'}</td>
        <td>${custTxt}</td>
        <td>${esc(r.loc) || '-'}</td>
        <td>${fmtRecv(r.buy_date)}</td>
        <td>${st.txt}</td>
      </tr>`;
    });

    html += '</tbody></table></div>';
    $('stockDetailBody').innerHTML = html;
  } catch (err) {
    console.error('openStockDetail error:', err);
    $('stockDetailBody').innerHTML = `<div class="msg err">${esc(err.message)}</div>`;
  }
}

function openStockImportModal() {
  // 🔽 ดึงวันปัจจุบัน (Local) แล้วถอยหลัง 1 วัน
  const todayStr = getTodayISO();
  const target = new Date(todayStr);
  target.setDate(target.getDate() - 1);
  if (target.getDay() === 0) target.setDate(target.getDate() - 1);
  const defaultDate = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
  
  if (flatpickrInstances['stockImportDate']) {
    flatpickrInstances['stockImportDate'].setDate(defaultDate, false);
  } else {
    $('stockImportDate').value = defaultDate;
  }
  
  $('stockImportError').innerHTML = '';
  openModal('modalStockImport');
}

function importStock(ev) {
  const f = ev.target.files[0];
  if (!f) return;
  closeModal('modalStockImport');

  const stockDate = getISODateFromInput('stockImportDate');
  if (!stockDate) { alert('กรุณาเลือกวันที่'); ev.target.value = ''; return; }

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      showProgress('stockProgress', 0, 1, 'กำลังอ่านไฟล์...');
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      showProgress('stockProgress', 0, rows.length, `อ่านได้ ${rows.length} แถว กำลังเตรียมข้อมูล...`);

      const payload = rows.map(row => ({
        grade:           normalizeGrade(row['grade'] || ''),
        width:           Number(row['width']) || '',
        supplier:        String(row['supplier'] || '').trim(),
        supplier_grade:  String(row['supplier_grade'] || '').trim(),
        sn:              String(row['sn'] || '').trim(),
        supplier_sn:     String(row['supplier_sn'] || '').trim(),
        dimeter:         Number(row['dimeter']) || '',
        kgs:             Number(row['kgs']) || '',
        meter:           Number(row['meter']) || '',
        supplier_doc_no: String(row['supplier_doc_no'] || '').trim(),
        buy_date:        String(row['buy_date'] || '').trim(),
        ageing:          Number(row['ageing']) || '',
        qlt:             String(row['qlt'] || '').trim(),
        customer:        String(row['customer'] || '').trim(),
        comp_no:         String(row['comp_no'] || '').trim(),
        loc:             String(row['loc'] || '').trim(),
        label_grade:     String(row['label_grade'] || '').trim(),
        created_by:      currentUser.id
      })).filter(r => r.sn && r.grade);

      if (!payload.length) {
        hideProgress('stockProgress');
        showMsg('stockImportMsg', '⚠ ไม่มีแถวที่บันทึกได้', 'err');
        return;
      }

      showProgress('stockProgress', 0, 1, `กำลังบันทึก ${payload.length} แถว...`);
      const { data, error } = await supabase.rpc('import_stock_balance', {
        rows: payload,
        p_stock_date: stockDate
      });

      if (error) {
        hideProgress('stockProgress');
        showMsg('stockImportMsg', '❌ บันทึกไม่สำเร็จ: ' + error.message, 'err');
        return;
      }

      hideProgress('stockProgress');
      showSuccessModal(`Import Stock สำเร็จ ${data.inserted} แถว · วันที่ ${stockDate}`);

      if (flatpickrInstances['stockDate']) {
        flatpickrInstances['stockDate'].setDate(stockDate, false);
      } else {
        $('stockDate').value = stockDate;
      }
      
      await loadStockCustomers();
      await loadStockLocs();
      await renderStockMatrix();
    } catch (ex) {
      hideProgress('stockProgress');
      showMsg('stockImportMsg', 'อ่านไฟล์ไม่สำเร็จ: ' + ex.message, 'err');
    }
  };
  reader.readAsArrayBuffer(f);
  ev.target.value = '';
}

/* =====================================================================
   บันทึกเป็น PDF — แบบฟอร์ม "รายงานสต๊อกลูกกระดาษ" (เลขเอกสารตั้งที่ config.js → docNo.stockReport)
   แสดงเฉพาะ ม้วนเต็ม (เกรด/ไซส์ที่ไม่มีม้วนเต็มจะไม่แสดง) ตามแบบฟอร์มเดิม
   ===================================================================== */
const SPDF_TYPES = [
  { k: 'full',    f: 'full_count',    n: 'ม้วนเต็ม',   d: 'Full roll',      ic: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>' },
  { k: 'scrap',   f: 'scrap_count',   n: 'ม้วนเศษ',    d: 'Scrap roll',     ic: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M12 3a9 9 0 0 1 9 9" stroke-dasharray="2 2"/>' },
  { k: 'waiting', f: 'waiting_count', n: 'ม้วนรอกรอ', d: 'Waiting rewind', ic: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' }
];
const SPDF_DEFAULT = ['full'];

// หน้าต่างเลือกประเภทม้วนก่อนสร้าง PDF
function saveStockPDF() {
  if (!stockCache || !stockCache.length || !stockLastMeta) { alert('กรุณากด "ค้นหา" เพื่อแสดงรายงานก่อน แล้วจึงบันทึกเป็น PDF'); return; }
  const old = document.getElementById('spdfSelRoot'); if (old) old.remove();
  const tot = {};
  SPDF_TYPES.forEach(t => tot[t.k] = stockCache.reduce((a, r) => a + (Number(r[t.f]) || 0), 0));
  const sel = new Set(SPDF_DEFAULT);
  const fmt = n => Number(n).toLocaleString('en-US');
  const root = document.createElement('div');
  root.id = 'spdfSelRoot';
  root.innerHTML = `<style>
    #spdfSelRoot{position:fixed;inset:0;z-index:99999;background:rgba(15,30,60,.45);display:flex;align-items:center;justify-content:center;font-family:'Noto Sans Thai','Segoe UI',sans-serif}
    #spdfSelRoot button{all:unset;box-sizing:border-box;cursor:pointer;font-family:inherit}
    #spdfSelRoot .m{width:520px;max-width:94vw;position:relative;color:#12284d;background:#fff;border:1px solid #c5d3ea;border-radius:6px}
    #spdfSelRoot .m:before,#spdfSelRoot .m:after{content:"";position:absolute;width:16px;height:16px;border:2px solid #ff7a1a}
    #spdfSelRoot .m:before{left:-2px;top:-2px;border-right:0;border-bottom:0}
    #spdfSelRoot .m:after{right:-2px;bottom:-2px;border-left:0;border-top:0}
    #spdfSelRoot .h{padding:16px 22px 12px;border-bottom:1px solid #e1e9f6;display:flex;align-items:center;gap:12px}
    #spdfSelRoot .t{font-weight:700;font-size:17px}
    #spdfSelRoot .s{font-size:11px;color:#7a8cab;letter-spacing:1.5px;margin-top:2px}
    #spdfSelRoot .x{margin-left:auto;color:#7a8cab;font-size:18px;padding:2px 6px}
    #spdfSelRoot .x:hover{color:#12284d}
    #spdfSelRoot .b{padding:18px 22px}
    #spdfSelRoot .lb{font-size:11px;letter-spacing:2px;color:#e8681a;margin-bottom:10px;font-weight:700}
    #spdfSelRoot .pre{display:flex;border:1px solid #c5d3ea;border-radius:4px;overflow:hidden;margin-bottom:18px}
    #spdfSelRoot .pre button{flex:1;text-align:center;padding:8px 0;font-size:13px;color:#4a638f;border-right:1px solid #c5d3ea}
    #spdfSelRoot .pre button:last-child{border-right:0}
    #spdfSelRoot .pre button.on{background:#1677ff;color:#fff;font-weight:700}
    #spdfSelRoot .tl{display:flex;flex-direction:column;gap:8px;margin-bottom:16px}
    #spdfSelRoot .tile{display:flex;align-items:center;gap:14px;padding:12px 16px;background:#f1f5fc;border-left:3px solid #c5d3ea;border-radius:3px;cursor:pointer;user-select:none}
    #spdfSelRoot .tile.on{background:#e8f0ff;border-left-color:#ff7a1a}
    #spdfSelRoot .tile .ic{color:#9fb0cc;display:flex}#spdfSelRoot .tile.on .ic{color:#ff7a1a}
    #spdfSelRoot .tile .n{font-size:15px;font-weight:700}
    #spdfSelRoot .tile .d{font-size:11.5px;color:#6b7e9e}
    #spdfSelRoot .tile .c{margin-left:auto;text-align:right;font-variant-numeric:tabular-nums;font-size:22px;font-weight:700;color:#9fb0cc}
    #spdfSelRoot .tile.on .c{color:#0b4fc4}
    #spdfSelRoot .tile .c small{display:block;font-size:10px;letter-spacing:1.5px;color:#7a8cab;font-weight:400}
    #spdfSelRoot .ck{width:20px;height:20px;border:1.5px solid #9fb0cc;border-radius:3px;display:flex;align-items:center;justify-content:center;flex:none;background:#fff}
    #spdfSelRoot .tile.on .ck{background:#ff7a1a;border-color:#ff7a1a}
    #spdfSelRoot .ck svg{display:none}#spdfSelRoot .tile.on .ck svg{display:block}
    #spdfSelRoot .sum{display:flex;justify-content:space-between;align-items:flex-end;padding:12px 0;border-top:1px solid #e1e9f6;border-bottom:1px solid #e1e9f6;margin-bottom:12px}
    #spdfSelRoot .k{font-size:11px;letter-spacing:2px;color:#7a8cab}
    #spdfSelRoot .v{font-size:30px;font-weight:700;color:#0a2a66;line-height:1}
    #spdfSelRoot .v i{font-style:normal;font-size:13px;color:#4a638f;margin-left:6px;font-weight:400}
    #spdfSelRoot .hd{font-size:12.5px;color:#4a638f;margin-bottom:16px}
    #spdfSelRoot .hd b{color:#d9650a;font-weight:600}
    #spdfSelRoot .f{display:flex;gap:10px;justify-content:flex-end}
    #spdfSelRoot .btn{padding:9px 22px;border-radius:3px;font-size:14px;border:1px solid #c5d3ea;color:#4a638f}
    #spdfSelRoot .btn:hover{background:#f1f5fc}
    #spdfSelRoot .go{background:linear-gradient(90deg,#ff7a1a,#ff9a3c);color:#fff;font-weight:700;border:0;display:flex;gap:8px;align-items:center}
    #spdfSelRoot .go:hover{background:linear-gradient(90deg,#f26d0e,#ff8f2e)}
    #spdfSelRoot .go:disabled{opacity:.4;cursor:not-allowed}
  </style>
  <div class="m">
    <div class="h">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ff7a1a" stroke-width="1.6"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 14h6M9 17h4"/></svg>
      <div><div class="t">บันทึกเป็น PDF</div><div class="s">MILL ROLL STOCK ONHAND · ${esc(stockLastMeta.dateThai)}</div></div>
      <button class="x" data-a="close">✕</button>
    </div>
    <div class="b">
      <div class="lb">QUICK SELECT</div>
      <div class="pre"><button data-p="full">ม้วนเต็ม</button><button data-p="fs">เต็ม + เศษ</button><button data-p="all">ทั้งหมด</button></div>
      <div class="lb">เลือกประเภทม้วน</div>
      <div class="tl">${SPDF_TYPES.map(t => `<div class="tile" data-k="${t.k}">
        <span class="ck"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg></span>
        <span class="ic"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">${t.ic}</svg></span>
        <div><div class="n">${t.n}</div><div class="d">${t.d}</div></div>
        <div class="c">${fmt(tot[t.k])}<small>ม้วน</small></div></div>`).join('')}</div>
      <div class="sum"><div><div class="k">TOTAL SELECTED</div><div class="v"><span id="spdfTot">0</span><i>ม้วน</i></div></div>
        <div class="k" style="text-align:right">ตารางเกรด × ไซส์<br>A4 แนวนอน</div></div>
      <div class="hd">หัวรายงาน: <b id="spdfLbl"></b></div>
      <div class="f"><button class="btn" data-a="close">ยกเลิก</button>
        <button class="btn go" data-a="go"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>สร้าง PDF</button></div>
    </div>
  </div>`;
  document.body.appendChild(root);

  const labelOf = () => SPDF_TYPES.filter(t => sel.has(t.k)).map(t => t.n).join(' + ');
  const refresh = () => {
    root.querySelectorAll('.tile').forEach(el => el.classList.toggle('on', sel.has(el.dataset.k)));
    const key = [...sel].sort().join(',');
    const presets = { full: 'full', 'full,scrap': 'fs', 'full,scrap,waiting': 'all' };
    root.querySelectorAll('.pre button').forEach(b => b.classList.toggle('on', presets[key] === b.dataset.p));
    root.querySelector('#spdfTot').textContent = fmt(SPDF_TYPES.reduce((a, t) => a + (sel.has(t.k) ? tot[t.k] : 0), 0));
    root.querySelector('#spdfLbl').textContent = sel.size ? '(' + labelOf() + ')' : 'ยังไม่ได้เลือก';
    root.querySelector('.go').disabled = !sel.size;
  };
  const close = () => { root.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.addEventListener('click', e => {
    const tile = e.target.closest('.tile');
    if (tile) { const k = tile.dataset.k; sel.has(k) ? sel.delete(k) : sel.add(k); refresh(); return; }
    const p = e.target.closest('[data-p]');
    if (p) { sel.clear(); (p.dataset.p === 'full' ? ['full'] : p.dataset.p === 'fs' ? ['full', 'scrap'] : ['full', 'scrap', 'waiting']).forEach(k => sel.add(k)); refresh(); return; }
    const a = e.target.closest('[data-a]');
    if (a && a.dataset.a === 'close') { close(); return; }
    if (a && a.dataset.a === 'go') { const types = SPDF_TYPES.filter(t => sel.has(t.k)); close(); buildStockPDF(types); return; }
    if (e.target === root) close();
  });
  refresh();
}

async function buildStockPDF(types) {
  const typeLabel = types.map(t => t.n).join(' + ');
  const fullOnly = types.length === 1 && types[0].k === 'full';
  const cfg = window.APP_CONFIG || {};
  const docNo = (cfg.docNo && cfg.docNo.stockReport) || '';
  const company = cfg.companyName || 'บริษัท เอสแอนด์ดี อินดัสทรี จำกัด';

  const cells = {}, rowTot = {}, colTot = {};
  stockCache.forEach(r => {
    const f = types.reduce((a, t) => a + (Number(r[t.f]) || 0), 0);
    if (f <= 0) return;
    const rk = r.gradegram || r.grade, sz = r.width;
    cells[rk + '|' + sz] = (cells[rk + '|' + sz] || 0) + f;
    rowTot[rk] = (rowTot[rk] || 0) + f;
    colTot[sz] = (colTot[sz] || 0) + f;
  });
  const rowKeys = Object.keys(rowTot).sort();
  const colKeys = Object.keys(colTot).sort((a, b) => a - b);
  if (!rowKeys.length) { alert('ไม่มี' + typeLabel + 'ในเงื่อนไขที่เลือก จึงไม่มีข้อมูลสำหรับรายงาน PDF'); return; }
  const grand = rowKeys.reduce((a, k) => a + rowTot[k], 0);

  // ขนาดแถว/ตัวอักษร ปรับตามจำนวนแถวให้พอดี 1 หน้า A4 แนวนอน (ถ้าเกินจะขึ้นหน้าใหม่และซ้ำหัวตาราง)
  const nRows = rowKeys.length + 2;
  const rowMm = Math.max(4.2, Math.min(6.2, 150 / nRows));
  const fontPt = Math.max(7, Math.min(10, rowMm * 1.7));
  const nCols = colKeys.length;

  let h = '<table class="spdf-t"><colgroup><col style="width:19mm">';
  colKeys.forEach(() => h += '<col>');
  h += '<col style="width:13mm"></colgroup><thead><tr><th class="g">เกรด</th>';
  colKeys.forEach(s => h += `<th>${esc(String(s))}</th>`);
  h += '<th class="t">รวม</th></tr></thead><tbody>';
  rowKeys.forEach(rk => {
    h += `<tr><td class="g">${esc(rk)}</td>`;
    colKeys.forEach(s => { const v = cells[rk + '|' + s]; h += `<td>${v ? v : ''}</td>`; });
    h += `<td class="t">${rowTot[rk]}</td></tr>`;
  });
  h += '</tbody><tfoot><tr><td class="g">รวม</td>';
  colKeys.forEach(s => h += `<td>${colTot[s]}</td>`);
  h += `<td class="t">${grand}</td></tr></tfoot></table>`;

  const root = document.createElement('div');
  root.id = 'stockPdfRoot';
  root.innerHTML = `<style>
    #stockPdfRoot { display: none; }
    @media print {
      @page { size: A4 landscape; margin: 8mm; }
      body.spdf-printing > *:not(#stockPdfRoot) { display: none !important; }
      html, body { background: #fff !important; background-image: none !important; height: auto !important; overflow: visible !important; }
      html:root[data-theme], html:root[data-theme] body, html:root[data-theme] body.spdf-printing { background: #fff !important; background-color: #fff !important; background-image: none !important; color: #000 !important; }
      body.spdf-printing { --bg: #fff; }
      :root:root:root, :root:root:root[data-theme], :root:root:root[data-theme="dark"], :root:root:root[data-theme="dark"] body { color-scheme: light !important; background: #fff !important; background-color: #fff !important; background-image: none !important; }
      :root:root:root[data-theme="dark"] body.spdf-printing { background: #fff !important; }
      body.spdf-printing::before, body.spdf-printing::after, html::before, html::after { display: none !important; content: none !important; }
      #stockPdfRoot { display: block !important; color: #000; font-family: Tahoma, Arial, 'Sarabun', sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      #stockPdfRoot .spdf-head { position: relative; height: 24mm; margin-bottom: 2mm; }
      #stockPdfRoot .spdf-logo { position: absolute; left: 6mm; top: 0; height: 17mm; }
      #stockPdfRoot .spdf-doc { position: absolute; right: 0; top: 0; font-size: 8pt; font-weight: 700; text-align: right; }
      #stockPdfRoot .spdf-date { position: fixed; right: 0; bottom: 0; font-size: 8pt; text-align: right; }
      #stockPdfRoot .spdf-title { position: absolute; left: 0; right: 0; top: 2mm; text-align: center; line-height: 1.45; }
      #stockPdfRoot .spdf-title b { display: block; }
      #stockPdfRoot .spdf-title .c { font-size: 11pt; } #stockPdfRoot .spdf-title .r { font-size: 11pt; } #stockPdfRoot .spdf-title .e { font-size: 9pt; letter-spacing: .3px; }
      #stockPdfRoot .spdf-title .s { font-size: 8pt; font-weight: 400; }
      #stockPdfRoot .spdf-t { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: ${fontPt}pt; }
      #stockPdfRoot .spdf-t thead { display: table-header-group; }
      #stockPdfRoot .spdf-t tr { page-break-inside: avoid; height: ${rowMm}mm; }
      #stockPdfRoot .spdf-t th, #stockPdfRoot .spdf-t td { padding: 0 1mm; text-align: center; border-bottom: .25pt solid #bcc7d4; border-right: .25pt solid #a3b3c6; line-height: 1; vertical-align: middle; overflow: hidden; white-space: nowrap; }
      #stockPdfRoot .spdf-t th { background: #dbe8f6; font-weight: 700; height: ${Math.round(rowMm * 1.5 * 10) / 10}mm; vertical-align: bottom; border-bottom: .5pt solid #9fb4cc; }
      #stockPdfRoot .spdf-t th.g { text-align: left; vertical-align: top; padding-top: 1mm; }
      #stockPdfRoot .spdf-t td.g { text-align: left; border-left: .25pt solid #a3b3c6; padding-left: 2mm; }
      #stockPdfRoot .spdf-t th:first-child { border-left: .25pt solid #a3b3c6; }
      #stockPdfRoot * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      html body #stockPdfRoot .spdf-t th, html body #stockPdfRoot .spdf-t td { color: #000 !important; background-color: transparent !important; background-image: none !important; text-shadow: none !important; box-shadow: none !important; opacity: 1 !important; }
      html body #stockPdfRoot .spdf-t th, html body #stockPdfRoot .spdf-t tfoot td { background-color: #dbe8f6 !important; }
      html body #stockPdfRoot .spdf-t td.zero, html body #stockPdfRoot .spdf-t td:empty { color: #888 !important; }
      #stockPdfRoot .spdf-t td.t, #stockPdfRoot .spdf-t th.t { font-weight: 700; }
      #stockPdfRoot .spdf-t tfoot td { background: #dbe8f6; font-weight: 700; border-top: .5pt solid #9fb4cc; border-bottom: .5pt solid #9fb4cc; }
      #stockPdfRoot .spdf-t tfoot td.g { text-align: left; }
    }</style>
    <div class="spdf-head">
      <img class="spdf-logo" src="img/logo-sd.png" alt="">
      <div class="spdf-title">
        <b class="c">${esc(company)}</b>
        <b class="r">รายงานสต๊อกลูกกระดาษ</b>
        <b class="e">MILL ROLL STOCK ONHAND</b>
      </div>
      <div class="spdf-doc">${esc(docNo)}</div>
    </div>${h}<div class="spdf-date">ข้อมูล ณ วันที่ ${esc(stockLastMeta.dateThai)}${(fullOnly && !stockLastMeta.sub) ? '' : ' (' + esc(typeLabel + (stockLastMeta.sub ? ' · ' + stockLastMeta.sub : '')) + ')'}</div>`;
  document.body.appendChild(root);

  const img = root.querySelector('.spdf-logo');
  if (img && !img.complete) await new Promise(r => { img.onload = img.onerror = r; setTimeout(r, 2000); });

  const oldTitle = document.title;
  document.title = 'รายงานสต๊อกลูกกระดาษ_' + stockLastMeta.iso + (fullOnly ? '' : '_' + types.map(t => t.k).join('-'));
  document.body.classList.add('spdf-printing');
  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    document.body.classList.remove('spdf-printing');
    document.title = oldTitle;
    root.remove();
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => window.print(), 50);
}
