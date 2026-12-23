// ═══════════════════════════════════════════════════════════════
//  STOCK V10.1 — purchase-order.js — V.15.1
//  V.14 NEW: คืนยอดจอง (roll_reservations → reserved) เมื่อลบ PO
//  V.15.0 FIX: ย้ายจุดหักยอดจอง (deductReservationOnPO)
//  V.15.2 FIX: autoGroupPOItems รวมจำนวนรายการซ้ำ (เดิมทิ้งทำให้ม้วนหาย) + เพิ่ม deductReservationOnPO/returnReservationOnDeletePO + backfill
//  V.15.1 NEW: markPOSaved — บันทึก Audit Log (roll_reservation_logs)
// ═══════════════════════════════════════════════════════════════

let poCache = [];
let poSuppliers = [];
let poSuppliersFull = [];
let poPriceMaster = [];
let poSelectedMonth = '';
let poEditingId = null;

let poFilterPONo = '';
let poFilterDateFrom = '';
let poFilterDateTo = '';
let poFilterSup = [];
let poFilterStatus = [];

let _editItemsRows = [];
let _editPOHeader = null;
let _editHeaderDirty = false;
let _editOriginalOrder = [];

let _poItemsSortable = null;
let _addItemsRows = [];

function getStdWeight(gradegram, size) {
  const match = String(gradegram).match(/^([A-Z]+F?)(\d+)$/);
  if (!match) return 0;

  const grade = match[1];
  const gram = match[2];

  const spec = masterCache.find(m =>
    normalizeGrade(m.grade) === grade &&
    String(m.gram) === gram &&
    Number(m.size) === Number(size)
  );

  return spec ? Number(spec.std_weight_kg) || 0 : 0;
}

function calcKgTotal(gradegram, size, quantity) {
  const std = getStdWeight(gradegram, size);
  return Number((std * Number(quantity)).toFixed(2));
}

function fmtDateTH(d) {
  if (!d) return '-';
  const dObj = new Date(d);
  if (isNaN(dObj.getTime())) return String(d);
  const dd = String(dObj.getDate()).padStart(2, '0');
  const mm = String(dObj.getMonth() + 1).padStart(2, '0');
  const yyyy = dObj.getFullYear() + 543;
  return `${dd}/${mm}/${yyyy}`;
}

function getMonthFromDate(dateStr) {
  if (!dateStr) {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  }
  const s = String(dateStr).slice(0, 7);
  return s || (() => {
    const now = new Date();
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  })();
}

async function initPurchaseOrderTab() {
  const today = new Date();
  if (!poSelectedMonth) {
    poSelectedMonth = `${today.getFullYear()}-${pad(today.getMonth() + 1)}`;
  }
  const monthEl = $('poMonth');
  if (monthEl && !monthEl.value) monthEl.value = poSelectedMonth;

  await loadPOSuppliers();
  await loadPriceMaster();
  await renderPOList();

  const fromAlert = sessionStorage.getItem('alert_to_po');
  if (fromAlert) {
    try {
      const data = JSON.parse(fromAlert);
      sessionStorage.removeItem('alert_to_po');
      await openPOFormFromAlert(data);
    } catch (e) {
      console.warn('parse alert_to_po:', e);
    }
  }
}

async function loadPOSuppliers() {
  try {
    const { data, error } = await supabase
      .from('paper_suppliers')
      .select('code, name')
      .eq('is_active', true)
      .order('code');
    if (error) throw error;

    poSuppliersFull = (data || []).map(s => ({
      code: s.code,
      name: s.name || s.code
    }));
    poSuppliers = poSuppliersFull.map(s => s.code);
  } catch (e) {
    console.warn('loadPOSuppliers:', e);
    poSuppliersFull = [
      { code: 'EKP', name: 'EKP' },
      { code: 'MKP', name: 'MKP' },
      { code: 'SCK', name: 'SCK' }
    ];
    poSuppliers = poSuppliersFull.map(s => s.code);
  }
}

async function loadPriceMasterForMonth(month) {
  try {
    console.log('[PriceMaster] → ดึงราคาเดือน: ' + month);

    const { data, error } = await supabase
      .from('price_master')
      .select('*')
      .eq('month', month)
      .eq('is_active', true);
    if (error) throw error;

    poPriceMaster = (data || []).filter(p => Number(p.price_normal) > 0);

    console.log('[PriceMaster] ✅ ใช้ราคาเดือน ' + month + ' (' + poPriceMaster.length + ' รายการ)');
    return poPriceMaster;
  } catch (e) {
    console.warn('loadPriceMasterForMonth:', e);
    poPriceMaster = [];
    return [];
  }
}

async function loadPriceMaster() {
  return await loadPriceMasterForMonth(poSelectedMonth);
}

function getPriceFromMaster(gradegram, customerRoll, qualityB) {
  const m = poPriceMaster.find(p => p.gradegram === gradegram);
  if (!m) return 0;

  let base = Number(m.price_normal) || 0;

  if (customerRoll === 'pump_f'   && m.price_f)   base = Number(m.price_f);
  if (customerRoll === 'pump_bt'  && m.price_bt)  base = Number(m.price_bt);
  if (customerRoll === 'pump_ktp' && m.price_ktp) base = Number(m.price_ktp);

  if (qualityB === 'nc') {
    base = base - (Number(m.nc_discount) || 0);
  }

  return Number(base.toFixed(2));
}

async function renderPOList() {
  const listEl = $('poListBody');
  if (!listEl) return;
  listEl.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>';

  try {
    const { data, error } = await supabase.rpc('get_purchase_orders', {
      p_month: poSelectedMonth,
      p_sup: null,
      p_status: null
    });
    if (error) throw error;

    poCache = data || [];
    if (!poCache.length) {
      listEl.innerHTML = '<p style="text-align:center;color:#94a3b8;padding:30px">ยังไม่มี PO ในเดือนนี้</p>';
      return;
    }

    let html = '<div class="data-scroll po-list-scroll"><table class="data-table po-list-table"><thead><tr>';

    html += `<th class="th-with-filter">
      <div class="th-filter-wrap po-filter-stack">
        <span class="po-filter-label">PO No.</span>
        <input type="text" id="poFilterPONoInput" class="po-filter-input"
               value="${esc(poFilterPONo)}"
               oninput="onPOFilterChange()">
      </div>
    </th>`;

    html += `<th class="th-with-filter">
      <div class="th-filter-wrap po-filter-stack">
        <span class="po-filter-label">วันที่ออก</span>
        <input type="date" id="poFilterDateFrom" class="po-filter-input"
               value="${esc(poFilterDateFrom)}"
               onchange="onPOFilterChange()">
      </div>
    </th>`;

    html += `<th class="th-with-filter">
      <div class="th-filter-wrap po-filter-stack">
        <span class="po-filter-label">วันที่รับ</span>
        <input type="date" id="poFilterDateTo" class="po-filter-input"
               value="${esc(poFilterDateTo)}"
               onchange="onPOFilterChange()">
      </div>
    </th>`;

    const supList = [...new Set(poCache.map(p => p.sup_code))].sort();
    html += `<th class="th-with-filter">
      <div class="th-filter-wrap" id="poFilterSupBox">
        <button type="button" class="th-filter-btn" id="poFilterSupBtn">
          <span id="poFilterSupLabel">Sup.</span>
          <span class="arrow">▼</span>
        </button>
        <div class="grade-dropdown hidden" id="poFilterSupDropdown" style="min-width:160px">
          <div class="grade-actions">
            <button type="button" onclick="selectAllPOSups()">✓ เลือกทั้งหมด</button>
            <button type="button" onclick="clearAllPOSups()">✗ ล้างทั้งหมด</button>
          </div>
          <div class="grade-list" id="poFilterSupList"></div>
        </div>
      </div>
    </th>`;

    html += '<th style="text-align:right">จำนวน</th>';
    html += '<th style="text-align:right">KG รวม</th>';

    html += `<th class="th-with-filter">
      <div class="th-filter-wrap" id="poFilterStatusBox">
        <button type="button" class="th-filter-btn" id="poFilterStatusBtn">
          <span id="poFilterStatusLabel">สถานะ</span>
          <span class="arrow">▼</span>
        </button>
        <div class="grade-dropdown hidden" id="poFilterStatusDropdown" style="min-width:180px">
          <div class="grade-actions">
            <button type="button" onclick="selectAllPOStatuses()">✓ เลือกทั้งหมด</button>
            <button type="button" onclick="clearAllPOStatuses()">✗ ล้างทั้งหมด</button>
          </div>
          <div class="grade-list" id="poFilterStatusList"></div>
        </div>
      </div>
    </th>`;

    html += '<th></th>';
    html += '</tr></thead><tbody id="poListTbody"></tbody></table></div>';
    listEl.innerHTML = html;

    renderPOListRows(poCache);
    renderPOSupFilterList(supList);
    renderPOStatusFilterList();

  } catch (e) {
    console.error('renderPOList:', e);
    listEl.innerHTML = `<div class="msg err">โหลดไม่สำเร็จ: ${esc(e.message)}</div>`;
  }
}

function renderPOListRows(rows) {
  const tbody = $('poListTbody');
  if (!tbody) return;

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#94a3b8;padding:30px">ไม่พบ PO ที่ตรงเงื่อนไข 🎉</td></tr>';
    return;
  }

  let html = '';
  rows.forEach(po => {
    const statusBadge = {
      draft: '<span class="badge" style="background:#fef3c7;color:#b45309">📝 Draft</span>',
      saved: '<span class="badge ok">✅ Saved</span>',
      sent:  '<span class="badge" style="background:#dbeafe;color:#1e40af">📤 Sent</span>'
    }[po.status] || po.status;

    const saveBtn = po.status === 'draft'
      ? `<button class="primary" onclick="markPOSaved('${po.id}')">✅ บันทึกเป็น Saved</button>`
      : '';

    html += `<tr>
      <td><b>${esc(po.po_no)}</b></td>
      <td>${fmtDateTH(po.po_date)}</td>
      <td>${fmtDateTH(po.ref_receive)}</td>
      <td>${esc(po.sup_code)}</td>
      <td style="text-align:right;font-weight:700;color:#1e40af">${Number(po.total_rolls || 0).toLocaleString()}</td>
      <td style="text-align:right">${Number(po.total_kg || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
      <td>${statusBadge}</td>
      <td>
        <button onclick="openPODetail('${po.id}')">📄 ดู</button>
        <button onclick="openPOFormWithVerify('${po.id}')">✏️ แก้ไข</button>
        ${saveBtn}
        <button class="danger" onclick="deletePO('${po.id}')">🗑 ลบ</button>
      </td>
    </tr>`;
  });
  tbody.innerHTML = html;
}

function onPOFilterChange() {
  const ponoEl = $('poFilterPONoInput');
  const fromEl = $('poFilterDateFrom');
  const toEl = $('poFilterDateTo');

  poFilterPONo = ponoEl ? ponoEl.value.trim() : '';
  poFilterDateFrom = fromEl ? fromEl.value : '';
  poFilterDateTo = toEl ? toEl.value : '';

  applyPOFiltersAndRender();
}

function applyPOFiltersAndRender() {
  let result = [...poCache];

  if (poFilterPONo) {
    result = result.filter(p => String(p.po_no).toLowerCase().includes(poFilterPONo.toLowerCase()));
  }
  if (poFilterDateFrom) {
    result = result.filter(p => p.po_date && p.po_date.slice(0, 10) === poFilterDateFrom);
  }
  if (poFilterDateTo) {
    result = result.filter(p => p.ref_receive && p.ref_receive.slice(0, 10) === poFilterDateTo);
  }
  if (poFilterSup.length > 0) {
    result = result.filter(p => poFilterSup.includes(p.sup_code));
  }
  if (poFilterStatus.length > 0) {
    result = result.filter(p => poFilterStatus.includes(p.status));
  }

  renderPOListRows(result);
}

function renderPOSupFilterList(supList) {
  const list = $('poFilterSupList');
  if (!list) return;
  list.innerHTML = supList.map(s => {
    const checked = poFilterSup.includes(s);
    return `<label class="item ${checked ? 'checked' : ''}" data-sup="${esc(s)}">
      <input type="checkbox" ${checked ? 'checked' : ''}>
      <span>${esc(s)}</span>
    </label>`;
  }).join('');
  list.querySelectorAll('.item').forEach(el => {
    const cb = el.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      const val = el.dataset.sup;
      if (cb.checked) {
        if (!poFilterSup.includes(val)) poFilterSup.push(val);
      } else {
        poFilterSup = poFilterSup.filter(x => x !== val);
      }
      el.classList.toggle('checked', cb.checked);
      updatePOSupFilterLabel();
      applyPOFiltersAndRender();
    });
  });

  _attachPOFilterDropdown('poFilterSupBtn', 'poFilterSupDropdown', 'poFilterSupBox', 'poSup');
  updatePOSupFilterLabel();
}

function updatePOSupFilterLabel() {
  const label = $('poFilterSupLabel');
  if (!label) return;
  if (poFilterSup.length === 0) label.textContent = 'Sup.';
  else if (poFilterSup.length === 1) label.textContent = poFilterSup[0];
  else label.textContent = `Sup. (${poFilterSup.length})`;
}

function selectAllPOSups() {
  const list = $('poFilterSupList');
  if (!list) return;
  poFilterSup = [...list.querySelectorAll('.item')].map(el => el.dataset.sup);
  renderPOSupFilterList(poFilterSup.map(s => s));
  applyPOFiltersAndRender();
}

function clearAllPOSups() {
  poFilterSup = [];
  const list = $('poFilterSupList');
  if (list) {
    list.querySelectorAll('.item').forEach(el => {
      el.classList.remove('checked');
      const cb = el.querySelector('input[type="checkbox"]');
      if (cb) cb.checked = false;
    });
  }
  updatePOSupFilterLabel();
  applyPOFiltersAndRender();
}

function renderPOStatusFilterList() {
  const list = $('poFilterStatusList');
  if (!list) return;
  const statuses = [
    { value: 'draft', label: '📝 Draft' },
    { value: 'saved', label: '✅ Saved' },
    { value: 'sent',  label: '📤 Sent' }
  ];
  list.innerHTML = statuses.map(s => {
    const checked = poFilterStatus.includes(s.value);
    return `<label class="item ${checked ? 'checked' : ''}" data-status="${s.value}">
      <input type="checkbox" ${checked ? 'checked' : ''}>
      <span>${s.label}</span>
    </label>`;
  }).join('');
  list.querySelectorAll('.item').forEach(el => {
    const cb = el.querySelector('input[type="checkbox"]');
    cb.addEventListener('change', () => {
      const val = el.dataset.status;
      if (cb.checked) {
        if (!poFilterStatus.includes(val)) poFilterStatus.push(val);
      } else {
        poFilterStatus = poFilterStatus.filter(x => x !== val);
      }
      el.classList.toggle('checked', cb.checked);
      updatePOStatusFilterLabel();
      applyPOFiltersAndRender();
    });
  });

  _attachPOFilterDropdown('poFilterStatusBtn', 'poFilterStatusDropdown', 'poFilterStatusBox', 'poStatus');
  updatePOStatusFilterLabel();
}

function updatePOStatusFilterLabel() {
  const label = $('poFilterStatusLabel');
  if (!label) return;
  if (poFilterStatus.length === 0) label.textContent = 'สถานะ';
  else if (poFilterStatus.length === 1) {
    const s = { draft: '📝 Draft', saved: '✅ Saved', sent: '📤 Sent' }[poFilterStatus[0]];
    label.textContent = s || poFilterStatus[0];
  } else label.textContent = `สถานะ (${poFilterStatus.length})`;
}

function selectAllPOStatuses() {
  poFilterStatus = ['draft', 'saved', 'sent'];
  renderPOStatusFilterList();
  applyPOFiltersAndRender();
}

function clearAllPOStatuses() {
  poFilterStatus = [];
  renderPOStatusFilterList();
  applyPOFiltersAndRender();
}

function _attachPOFilterDropdown(btnId, dropdownId, boxId, docKey) {
  const btn = $(btnId);
  const dropdown = $(dropdownId);
  const box = $(boxId);
  if (!btn || !dropdown || !box) return;

  if (btn._poDropdownClick) btn.removeEventListener('click', btn._poDropdownClick);
  btn._poDropdownClick = (e) => {
    e.stopPropagation();
    dropdown.classList.toggle('hidden');
    btn.classList.toggle('open');
  };
  btn.addEventListener('click', btn._poDropdownClick);

  if (!window['_' + docKey + 'DocClick']) {
    window['_' + docKey + 'DocClick'] = (e) => {
      const b = $(btnId), d = $(dropdownId), bx = $(boxId);
      if (!b || !d || !bx) return;
      if (!bx.contains(e.target)) { d.classList.add('hidden'); b.classList.remove('open'); }
    };
    document.addEventListener('click', window['_' + docKey + 'DocClick']);
  }
}

async function openCreatePOModal() {
  try {
    const today = new Date();
    const yy = String(today.getFullYear()).slice(-2);
    const mm = pad(today.getMonth() + 1);

    let nextPoNo = null;
    try {
      const { data: nextNo, error: rpcError } = await supabase.rpc('get_next_po_no', {
        p_yy: yy, p_mm: mm
      });
      if (rpcError) throw rpcError;
      nextPoNo = nextNo;
    } catch (e) {
      console.warn('[Create PO] get_next_po_no ล้มเหลว:', e.message);
      nextPoNo = `PO${yy}${mm}0001`;
    }

    await loadPriceMasterForMonth(poSelectedMonth);

    const todayISO = getTodayISO();
    const emptyHeader = {
      id: null,
      po_no: nextPoNo || '',
      po_no_auto: nextPoNo || '',
      po_date: todayISO,
      sup_code: poSuppliers[0] || 'EKP',
      status: 'draft',
      ref_snapshot: null,
      ref_stock: null,
      ref_receive: todayISO,
      remark: '',
      total_items: 0,
      total_kg: 0,
      created_by: currentUser?.id
    };

    poEditingId = null;
    _editItemsRows = [];
    _editPOHeader = emptyHeader;
    _editHeaderDirty = false;
    _editOriginalOrder = [];
    window._isCreateMode = true;

    $('poFormTitle').textContent = '🧾 สร้าง PO ใหม่';
    renderPOFormTable();
    openModal('modalPOForm');

  } catch (err) {
    console.error('openCreatePOModal:', err);
    alert('❌ ' + err.message);
  }
}

async function openPOForm(poId) {
  poEditingId = poId || null;
  window._isCreateMode = false;
  $('poFormTitle').textContent = poId ? '✏️ แก้ไข PO' : '🧾 สร้าง PO ใหม่';
  $('poFormBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>';
  openModal('modalPOForm');

  if (poId) {
    try {
      const { data, error } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poId });
      if (error) throw error;

      const poMonth = getMonthFromDate(data.header.ref_receive || data.header.po_date);
      console.log('[POForm] โหลดราคาเดือน ' + poMonth + ' (จาก ref_receive: ' + data.header.ref_receive + ')');
      await loadPriceMasterForMonth(poMonth);

      renderPOFormContent(data.header, data.items);
    } catch (e) {
      $('poFormBody').innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
    }
  } else {
    renderPOFormContent(null, []);
  }
}

async function openPOFormWithVerify(poId) {
  const po = poCache.find(p => p.id === poId);
  if (!po) return;

  if (po.status === 'saved' || po.status === 'sent') {
    const username = (currentUser?.email || '').split('@')[0] || '';
    openVerifyModal({
      username,
      title: `🔒 ยืนยันการแก้ไข PO ${po.po_no}`,
      message: `PO นี้สถานะ ${po.status.toUpperCase()} — ต้องยืนยันรหัสผ่าน + ใส่หมายเหตุก่อนแก้ไข`,
      onConfirm: (password, note) => verifyAndOpen(po, password, note)
    });
    return;
  }

  openPOForm(poId);
}

// V.15.4: เตือนเมื่อมีรายการที่ราคา = 0 (ไม่มีใน Price Master หรือกรอกเป็น 0)
//   คืน true = ไปต่อได้, false = ผู้ใช้เลือกกลับไปแก้
function confirmIfZeroPrice(rows) {
  const zero = (rows || []).filter(r => {
    const p = r._strictPrice ? Number(r.price) : (Number(r.price) || getPriceFromMaster(r.gradegram, r.customer_roll, r.quality_b));
    return !(p > 0);
  });
  // ม้วนลูกค้า (ปั้ม F/BT/KTP) ที่ Price Master ไม่มีราคาปั้มนั้น → ระบบจะใช้ราคาปกติแทนแบบเงียบๆ ให้เตือนก่อน
  const SPECIAL = { pump_f: ['price_f', 'ปั้ม F'], pump_bt: ['price_bt', 'ปั้ม BT'], pump_ktp: ['price_ktp', 'ปั้ม KTP'] };
  const fb = (rows || []).filter(r => {
    const sp = SPECIAL[r.customer_roll];
    if (!sp || r._strictPrice || Number(r.price) > 0) return false;
    const m = poPriceMaster.find(x => x.gradegram === r.gradegram);
    return !!m && !(Number(m[sp[0]]) > 0);
  });
  if (fb.length) {
    const fl = fb.slice(0, 8).map(r => `• ${r.gradegram} ${r.size || ''} (${SPECIAL[r.customer_roll][1]})`.trim()).join('\n');
    if (!confirm(`⚠️ พบ ${fb.length} รายการที่ Price Master ยังไม่มีราคาปั้มนั้น ระบบจะใช้ "ราคาปกติ" แทน\n\n${fl}${fb.length > 8 ? '\n...' : ''}\n\nตรวจสอบ/เพิ่มราคาปั้มใน Price Master ก่อน\n\nกด OK = ใช้ราคาปกติต่อ\nกด Cancel = กลับไปแก้ไข`)) return false;
  }
  if (!zero.length) return true;
  const list = zero.slice(0, 8).map(r => `• ${r.gradegram || '-'} ${r.size || ''}`.trim()).join('\n');
  return confirm(`⚠️ พบ ${zero.length} รายการที่ไม่มีราคา (ราคา = 0)\n\n${list}${zero.length > 8 ? '\n...' : ''}\n\nตรวจสอบ Price Master ของเดือนนี้ก่อน\n\nกด OK = บันทึกต่อทั้งที่ราคาเป็น 0\nกด Cancel = กลับไปแก้ไข`);
}

// V.15.4: บันทึกประวัติ po_change_log และแจ้งเตือนถ้าบันทึกไม่สำเร็จ
//   (เดิม supabase ไม่ throw error จึงไม่เข้า catch ประวัติที่ไม่ครบจึงเงียบหาย)
async function logPOChange(poId, action, note) {
  try {
    const { error } = await supabase.from('po_change_log').insert({
      po_id: poId,
      changed_by: currentUser?.id,
      action: action,
      note: note || '(ไม่ระบุ)'
    });
    if (error) throw error;
    return true;
  } catch (e) {
    console.error('po_change_log insert failed:', e);
    if (typeof showToast === 'function') showToast('⚠️ บันทึกประวัติการแก้ไขไม่สำเร็จ (' + (e.message || e) + ') — การทำรายการยังดำเนินต่อ', 'warn', 6000);
    return false;
  }
}

async function verifyAndOpen(po, password, note) {
  try {
    const email = currentUser?.email || '';

    if (!email) {
      return { ok: false, error: 'ไม่พบ email ผู้ใช้' };
    }

    const tempClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      }
    });

    const { data, error } = await tempClient.auth.signInWithPassword({
      email: email,
      password: password
    });

    if (error || !data.user) {
      console.warn('[Verify] Auth error:', error?.message);
      return { ok: false, error: 'รหัสผ่านไม่ถูกต้อง' };
    }

    try {
      await tempClient.auth.signOut();
    } catch (e) {
      console.warn('[Verify] tempClient signOut error:', e);
    }

    await logPOChange(po.id, 'edit_verified', note);

    openPOForm(po.id);
    return { ok: true };
  } catch (e) {
    console.error('[Verify] Unexpected error:', e);
    return { ok: false, error: e.message };
  }
}

// V.15.4: ตัวช่วยจัดการข้อผิดพลาดจากฟังก์ชันใน DB (RPC)
function isRpcMissing(e) {
  const m = String(e?.message || e || '');
  return e?.code === 'PGRST202' || /Could not find the function|schema cache/i.test(m);
}

function poRpcErrorText(e) {
  const m = String(e?.message || e || '');
  if (m.includes('WRONG_PASSWORD'))  return 'รหัสผ่านไม่ถูกต้อง';
  if (m.includes('NOT_AUTHORIZED'))  return 'คุณไม่มีสิทธิ์ทำรายการนี้';
  if (m.includes('PO_NOT_DRAFT'))    return 'PO นี้ไม่ใช่ Draft (อาจถูกบันทึกไปแล้ว) กรุณารีเฟรชหน้าจอ';
  if (m.includes('PO_NOT_FOUND'))    return 'ไม่พบ PO นี้ (อาจถูกลบไปแล้ว)';
  if (m.includes('reservation_id_fkey') || m.includes('roll_reservation_logs')) return 'PO นี้อ้างอิงรายการจองที่ถูกลบ/รีเซ็ตไปแล้ว — ตัดยอดจองไม่ได้ (กด บันทึกเป็น Saved อีกครั้ง ระบบจะถามว่าจะข้ามส่วนนั้นหรือไม่)';
  return m;
}

// ═══════════════════════════════════════════════════════════════
//  🎯 markPOSaved — หักยอดจอง + บันทึก Audit Log (ป้องกันซ้ำ)
// ═══════════════════════════════════════════════════════════════
async function markPOSaved(poId) {
  const po = poCache.find(p => p.id === poId);
  if (!po) return;
  if (po.status !== 'draft') {
    alert('PO นี้ไม่ใช่ draft');
    return;
  }

  if (!confirm(`ยืนยันบันทึก PO ${po.po_no} เป็น Saved?\n\n⚠️ หลังจากนี้จะแก้ไขไม่ได้โดยไม่ต้องใส่รหัสผ่าน\n(ยอดจองจะถูกหัก ณ ตอนนี้)`)) return;

  try {
    // V.15.4: เรียกฟังก์ชันใน DB ที่ทำทุกขั้นในรอบเดียว (เปลี่ยนสถานะ + ตัดยอดจอง + log) — พลาดแล้วย้อนกลับทั้งหมด
    //          ถ้ายังไม่ได้รัน SQL รอบ 4 (ไม่พบฟังก์ชัน) จะใช้วิธีเดิมแทนอัตโนมัติ
    let usedRpc = false;

    // 🛡 ตรวจก่อนว่ารายการจองที่ PO อ้างถึงยังมีอยู่ไหม (ถ้าถูก "รีเซ็ตการจอง" ไปแล้ว ฐานข้อมูลจะปฏิเสธการตัดยอด: foreign key violation)
    const missingRes = new Set();
    try {
      const { data: pd } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poId });
      const ids = [...new Set(((pd && pd.items) || []).filter(it => it.status !== 'cancelled' && it.reservation_id).map(it => it.reservation_id))];
      if (ids.length) {
        const { data: found } = await supabase.from('roll_reservations').select('id').in('id', ids);
        const have = new Set((found || []).map(r => String(r.id)));
        ids.forEach(id => { if (!have.has(String(id))) missingRes.add(id); });
      }
    } catch (e) { console.warn('[markPOSaved] ตรวจรายการจองไม่สำเร็จ (ข้ามการตรวจ):', e); }
    if (missingRes.size) {
      const ok = confirm(`⚠️ PO ${po.po_no} อ้างอิงรายการจอง ${missingRes.size} รายการที่ถูกลบ/รีเซ็ตไปแล้ว จึงตัดยอดจองส่วนนั้นไม่ได้\n\nต้องการบันทึกเป็น Saved ต่อไหม?\n• ตกลง = บันทึก และข้ามการตัดยอดจองของรายการที่หายไป\n• ยกเลิก = ไม่บันทึก`);
      if (!ok) return;
    }

    if (!missingRes.size) {
      const { error: rpcErr } = await supabase.rpc('mark_po_saved', { p_po_id: poId });
      if (!rpcErr) usedRpc = true;
      else if (!isRpcMissing(rpcErr)) throw new Error(poRpcErrorText(rpcErr));
      else console.warn('[markPOSaved] ยังไม่มี mark_po_saved ใน DB → ใช้วิธีเดิม');
    }

    if (!usedRpc) {
    // 1. อัปเดตสถานะ PO เป็น Saved
    const { error } = await supabase
      .from('purchase_orders')
      .update({ status: 'saved', updated_at: new Date().toISOString() })
      .eq('id', poId);
    if (error) throw error;

    // 2. ดึงรายการ items ของ PO นี้ เพื่อเอา reservation_id ไปหักยอด
    const { data: detail, error: detailErr } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poId });
    if (detailErr) throw detailErr;

    const activeItems = (detail.items || []).filter(it => it.status !== 'cancelled');

    // 3. สั่งหักยอดจอง + บันทึก Audit Log
    if (activeItems.length > 0) {
      // ตัดยอดจริงทำผ่าน Audit Log 'complete' ด้านล่าง (หน้า Roll Reservations คำนวณยอดจากล็อกนี้)
      // deductReservationOnPO เดิมไม่มีในระบบแล้ว → เรียกเฉพาะเมื่อมีฟังก์ชันนี้อยู่
      if (typeof deductReservationOnPO === 'function') {
        try { await deductReservationOnPO(po.po_no, activeItems); } catch (e) { console.warn('[markPOSaved] deductReservationOnPO:', e); }
      }

      // 🔥 บันทึก Audit Log ว่าถูกตัดยอดไปสร้าง PO (ป้องกันซ้ำทีละรายการ)
      // ✅ รวมจำนวนต่อ reservation_id ก่อน (PO เดียวอาจมีหลายบรรทัดที่ใช้รายการจองเดียวกัน
      //    ไม่รวม = บรรทัดที่ 2 ถูกข้ามเพราะเช็กซ้ำด้วย reservation_id + po_no → ตัดยอดขาด)
      const qtyByRes = new Map();
      for (const item of activeItems) {
        if (!item.reservation_id) continue; // ข้ามถ้าไม่มี ID จอง (Stock กลาง)
        if (missingRes.has(item.reservation_id)) continue; // รายการจองถูกลบ/รีเซ็ตไปแล้ว → ข้าม
        const q = Number(item.quantity) || 0;
        if (q <= 0) continue;
        qtyByRes.set(item.reservation_id, (qtyByRes.get(item.reservation_id) || 0) + q);
      }

      for (const [resId, qty] of qtyByRes) {
        const item = { reservation_id: resId, quantity: qty };

        try {
          // 🔒 เช็กทีละตัวว่ามี Log ของ PO นี้ + reservation_id นี้แล้วหรือยัง
          const { data: existing } = await supabase
            .from('roll_reservation_logs')
            .select('id')
            .eq('reservation_id', item.reservation_id)
            .eq('reference_po', po.po_no)
            .eq('action_type', 'complete')
            .maybeSingle();

          if (existing) {
            console.log(`[markPOSaved] Log มีอยู่แล้ว: res=${item.reservation_id} po=${po.po_no} — ข้าม`);
            continue;
          }

          // ยังไม่มี → Insert Log
          const { error: logErr } = await supabase.from('roll_reservation_logs').insert({
            reservation_id: item.reservation_id,
            action_type: 'complete',
            qty_change: -Math.abs(qty),
            reference_po: po.po_no,
            reason: `ตัดยอดเพื่อสร้าง PO ${po.po_no}`,
            created_by: currentUser?.id || null
          });
          if (logErr) console.warn('[markPOSaved] log insert failed:', logErr);

        } catch (logErr) {
          console.warn('[markPOSaved] log exception:', logErr);
        }
      }
    }

    } // end legacy (ไม่มี mark_po_saved)

    alert(`✅ บันทึก ${po.po_no} เป็น Saved สำเร็จ\n(หักยอดจองเรียบร้อย)`);

    await renderPOList();

    // อัปเดตหน้า Alert (ถ้าเปิดอยู่)
    if (typeof loadAlertReservations === 'function') {
      try { await loadAlertReservations(); } catch (e) { console.warn(e); }
    }
  } catch (e) {
    console.error('markPOSaved error:', e);
    alert('❌ ' + e.message);
  }
}
function openVerifyModal({ username, title, message, onConfirm }) {
  $('verifyPasswordTitle').textContent = title || '🔒 ยืนยันรหัสผ่าน';
  $('verifyPasswordMessage').textContent = message || '';
  $('verifyPasswordUsername').value = username || '';
  $('verifyPasswordInput').value = '';
  $('verifyPasswordNote').value = '';
  $('verifyPasswordError').innerHTML = '';

  window._verifyOnConfirm = onConfirm;

  openModal('modalVerifyPassword');

  setTimeout(() => $('verifyPasswordInput')?.focus(), 100);
}

async function confirmVerifyPassword() {
  const password = $('verifyPasswordInput').value;
  const note = $('verifyPasswordNote').value.trim();

  if (!password) {
    $('verifyPasswordError').innerHTML = '<div class="msg err">กรุณากรอกรหัสผ่าน</div>';
    return;
  }
  if (!note) {
    $('verifyPasswordError').innerHTML = '<div class="msg err">กรุณากรอกหมายเหตุ</div>';
    return;
  }

  const btn = $('verifyPasswordConfirmBtn');
  btn.disabled = true;
  btn.textContent = 'กำลังตรวจสอบ...';

  try {
    const onConfirm = window._verifyOnConfirm;
    if (typeof onConfirm !== 'function') {
      throw new Error('ไม่พบ callback');
    }
    const result = await onConfirm(password, note);

    if (result && result.ok === false) {
      $('verifyPasswordError').innerHTML = `<div class="msg err">${esc(result.error)}</div>`;
      btn.disabled = false;
      btn.textContent = '✅ ยืนยัน';
      return;
    }

    closeModal('modalVerifyPassword');
    window._verifyOnConfirm = null;
  } catch (e) {
    $('verifyPasswordError').innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
  }

  btn.disabled = false;
  btn.textContent = '✅ ยืนยัน';
}

async function openPOFormFromAlert(alertData) {
  poEditingId = null;
  window._isCreateMode = false;

  const items = alertData.items || [];
  const byDate = {};
  items.forEach(it => {
    const d = it.receive_date || alertData.ref_receive || 'unknown';
    if (!byDate[d]) byDate[d] = [];
    byDate[d].push(it);
  });

  const firstDate = Object.keys(byDate).sort()[0];
  const poMonth = getMonthFromDate(firstDate);
  console.log('[POForm] สร้าง PO จาก Alert → โหลดราคาเดือน ' + poMonth);
  await loadPriceMasterForMonth(poMonth);

  const sortedDates = Object.keys(byDate).sort();

  const pos = [];
  sortedDates.forEach(dateKey => {
    const dayItems = byDate[dateKey];
    const dayPOs = autoGroupPOItems(dayItems);
    dayPOs.forEach(po => {
      po.receive_date = dateKey;
      pos.push(po);
    });
  });

  $('poFormTitle').textContent = `🧾 สร้าง PO (${pos.length} ฉบับ · ${sortedDates.length} วันรับ)`;
  $('poFormBody').innerHTML = '<p>กำลังสร้าง...</p>';
  openModal('modalPOForm');

  renderMultiPOForm(pos, alertData);
}

function autoGroupPOItems(items) {
  const supOrder = { EKP: 1, MKP: 2, SCK: 3 };

  function isFSC(gradegram) {
    if (!gradegram) return false;
    const match = String(gradegram).match(/^([A-Z]+)/);
    if (!match) return false;
    return match[1].includes('F');
  }

  // 🔧 V.15.2: เดิมรายการที่ซ้ำกัน (เกรดแกรม+Size+ม้วนลูกค้า+คุณภาพ+หมายเหตุ) ถูก "ทิ้ง" ทำให้จำนวนม้วนหาย
  //    ตอนนี้ "รวมจำนวน" แทน (เฉพาะที่ใช้ใบจองเดียวกัน/ไม่มีใบจอง) · ถ้าคนละใบจองให้แยกบรรทัด เพื่อให้ตัดยอดจองถูกใบ
  const seen = new Map();
  const uniqueItems = [];
  let _inQty = 0, _outQty = 0;
  items.forEach(it => {
    _inQty += Number(it.quantity) || 0;
    const key = `${it.sup || ''}|${it.gradegram}|${Number(it.size)}|${it.customer_roll || 'normal'}|${it.quality_b || 'normal'}|${it.note || ''}|${it.reservation_id || ''}`;
    if (seen.has(key)) {
      const base = seen.get(key);
      base.quantity = (Number(base.quantity) || 0) + (Number(it.quantity) || 0);
      if (base.kg_total != null || it.kg_total != null) base.kg_total = (Number(base.kg_total) || 0) + (Number(it.kg_total) || 0);
      return;
    }
    const copy = Object.assign({}, it);
    seen.set(key, copy);
    uniqueItems.push(copy);
  });
  uniqueItems.forEach(it => { _outQty += Number(it.quantity) || 0; });
  if (_inQty !== _outQty) console.warn(`[autoGroupPOItems] จำนวนไม่ตรง: เข้า ${_inQty} ออก ${_outQty}`);
  else console.log(`[autoGroupPOItems] ${items.length} → ${uniqueItems.length} รายการ · รวม ${_outQty} ม้วน`);

  const bySup = {};
  uniqueItems.forEach(it => {
    if (!bySup[it.sup]) bySup[it.sup] = [];
    bySup[it.sup].push(it);
  });

  const sortedSups = Object.keys(bySup).sort((a, b) => (supOrder[a] || 99) - (supOrder[b] || 99));

  const pos = [];

  sortedSups.forEach(sup => {
    const supItems = bySup[sup];

    const groups = {
      fsc_normal:    supItems.filter(i => isFSC(i.gradegram) && i.quality_b === 'normal'),
      fsc_nc:        supItems.filter(i => isFSC(i.gradegram) && i.quality_b === 'nc'),
      nonfsc_normal: supItems.filter(i => !isFSC(i.gradegram) && i.quality_b === 'normal'),
      nonfsc_nc:     supItems.filter(i => !isFSC(i.gradegram) && i.quality_b === 'nc')
    };

    ['fsc_normal', 'fsc_nc', 'nonfsc_normal', 'nonfsc_nc'].forEach(grp => {
      const grpItems = groups[grp];
      if (!grpItems.length) return;

      for (let i = 0; i < grpItems.length; i += 15) {
        const chunk = grpItems.slice(i, i + 15);
        pos.push({
          sup_code: sup,
          items: chunk,
          group: grp
        });
      }
    });
  });

  return pos;
}

function renderMultiPOForm(posList, alertData) {
  const analyzedDate = alertData.analyzed_date || getTodayISO();

  let html = '';

  html += `<div class="msg info" style="margin-bottom:14px">
    <b>📋 ข้อมูลอ้างอิงจาก Alert</b><br>
    วันที่วิเคราะห์: <b>${analyzedDate}</b> (ล็อก)<br>
    Stock Level: ${alertData.ref_snapshot} · Stock: ${alertData.ref_stock} · Receive: ${alertData.ref_receive}
  </div>`;

  html += `<div class="msg warn" style="margin-bottom:14px">
    ⚠️ ระบบแยกเป็น <b>${posList.length} PO</b> ตามเงื่อนไข (วันรับ + Sup + กลุ่ม + 15 รายการ/PO)
  </div>`;

  posList.forEach((po, idx) => {
    const groupLabel = {
      fsc_normal:    '🟢 FSC · ปกติ',
      fsc_nc:        '🟢 FSC · 🔴 NC',
      nonfsc_normal: '⚪ Non-FSC · ปกติ',
      nonfsc_nc:     '⚪ Non-FSC · 🔴 NC'
    }[po.group] || po.group;

    html += `<div class="po-form-group" style="border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <div>
          <b>PO #${idx + 1}</b> · Sup: <b>${esc(po.sup_code)}</b> · ${groupLabel} · ${po.items.length} รายการ
          ${po.receive_date ? `<br><span style="color:#1e40af;font-size:12px">📅 วันที่รับ: <b>${fmtDateTH(po.receive_date)}</b></span>` : ''}
        </div>
        <div>
          PO No.: <input type="text" class="po-input-po-no" value="" placeholder="auto" style="width:150px">
        </div>
      </div>

      <table class="alert-flat-table" style="font-size:12px">
        <thead>
          <tr>
            <th>#</th>
            <th>PC.</th>
            <th>Gradegram</th>
            <th>Size</th>
            <th>Quantity</th>
            <th>KG. รวม</th>
            <th>Price</th>
            <th>ม้วนลูกค้า</th>
            <th>คุณภาพ B</th>
            <th>หมายเหตุ</th>
          </tr>
        </thead>
        <tbody>`;

    po.items.forEach((it, i) => {
      const price = getPriceFromMaster(it.gradegram, it.customer_roll, it.quality_b);
      const custLabel = { normal: 'ปกติ', pump_f: 'ปั้ม F', pump_bt: 'ปั้ม BT', pump_ktp: 'ปั้ม KTP' }[it.customer_roll] || it.customer_roll;
      const qualLabel = { normal: 'ปกติ', nc: 'NC' }[it.quality_b] || it.quality_b;

      const kgTotal = calcKgTotal(it.gradegram, it.size, it.quantity);

      html += `<tr data-gradegram="${esc(it.gradegram)}" data-size="${it.size}">
        <td>${i + 1}</td>
        <td><input type="text" value="SDPC.01" style="width:80px"></td>
        <td>${esc(it.gradegram)}</td>
        <td>${it.size}</td>
        <td>${it.quantity}</td>
        <td>${kgTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
        <td>${price.toFixed(2)}</td>
        <td>${custLabel}</td>
        <td>${qualLabel}</td>
        <td>${esc(it.note) || '-'}</td>
      </tr>`;
    });

    html += `</tbody></table></div>`;
  });

  html += `<div class="form-actions" style="margin-top:16px">
    <button onclick="cancelPOForm()">ยกเลิก</button>
    <button class="primary" onclick="saveAllPOs(this)">💾 บันทึกทั้งหมด</button>
  </div>`;

  window._pendingPOs = posList;
  window._pendingAlertData = alertData;

  $('poFormBody').innerHTML = html;
}

async function saveAllPOs(btnEl) {
  const posList = window._pendingPOs || [];
  const alertData = window._pendingAlertData || {};

  if (!posList.length) {
    alert('ไม่มี PO ให้บันทึก');
    return;
  }

  // V.15.4: เตือนถ้ามีรายการราคา 0
  if (!confirmIfZeroPrice(posList.flatMap(p => p.items || []))) return;

  if (poEditingId) {
    const po = poCache.find(p => p.id === poEditingId);
    if (po && (po.status === 'saved' || po.status === 'sent')) {
      const username = (currentUser?.email || '').split('@')[0] || '';
      openVerifyModal({
        username,
        title: `🔒 ยืนยันการบันทึก PO ${po.po_no}`,
        message: 'PO นี้ Saved แล้ว — ต้องยืนยันรหัสผ่าน + หมายเหตุ',
        onConfirm: async (password, note) => {
          const email = currentUser?.email || '';

          const tempClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false
            }
          });

          const { data, error } = await tempClient.auth.signInWithPassword({
            email: email,
            password: password
          });

          if (error || !data.user) {
            return { ok: false, error: 'รหัสผ่านไม่ถูกต้อง' };
          }

          try {
            await tempClient.auth.signOut();
          } catch (e) {
            console.warn('[Verify] tempClient signOut error:', e);
          }

          await logPOChange(po.id, 'save_verified', note);

          await _doSaveAllPOs(posList, alertData, btnEl);
          return { ok: true };
        }
      });
      return;
    }
  }

  if (!confirm(`ยืนยันบันทึก ${posList.length} PO?`)) return;
  await _doSaveAllPOs(posList, alertData, btnEl);
}

// ═══════════════════════════════════════════════════════════════
//  🎯 _doSaveAllPOs (ไม่หักยอดจองตรงนี้ — ไปหักตอน markPOSaved)
// ═══════════════════════════════════════════════════════════════
async function _doSaveAllPOs(posList, alertData, btnEl) {
  const btn = btnEl || document.querySelector('#modalPOForm .form-actions .primary');

  if (btn && btn.disabled) return;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'กำลังบันทึก...';
  }

  let successCount = 0;
  let errorMsg = '';
  const savedPOs = [];

  for (let i = 0; i < posList.length; i++) {
    const po = posList[i];

    const today = new Date();
    const yy = String(today.getFullYear()).slice(-2);
    const mm = pad(today.getMonth() + 1);

    let poNo;
    try {
      const { data: nextNo, error: errNext } = await supabase.rpc('get_next_po_no', {
        p_yy: yy, p_mm: mm
      });
      if (errNext) throw errNext;
      poNo = nextNo;
    } catch (e) {
      errorMsg += `PO #${i + 1}: ${e.message}; `;
      continue;
    }

    const items = po.items.map((it, idx) => {
      const price = getPriceFromMaster(it.gradegram, it.customer_roll, it.quality_b);
      const custLabel = { normal: '', pump_f: 'ปั้ม F', pump_bt: 'ปั้ม BT', pump_ktp: 'ปั้ม KTP' }[it.customer_roll] || '';
      const qualLabel = { normal: '', nc: 'NC' }[it.quality_b] || '';

      const remarkParts = [custLabel, qualLabel, it.note].filter(x => x && x.trim());
      const remarkCombined = remarkParts.join(',');

      return {
        seq: idx + 1,
        pc_code: 'SDPC.01',
        gradegram: it.gradegram,
        size: it.size,
        gradegram_size: it.gradegram_size,
        quantity: it.quantity,
        kg_total: calcKgTotal(it.gradegram, it.size, it.quantity),
        price: price,
        customer_roll: it.customer_roll || 'normal',
        quality_b: it.quality_b || 'normal',
        note: it.note || '',
        remark_combined: remarkCombined,
        reservation_id: it.reservation_id || it.res_id || null
      };
    });

    const header = {
      po_no: poNo,
      po_date: alertData.analyzed_date || getTodayISO(),
      sup_code: po.sup_code,
      status: 'draft',
      ref_snapshot: alertData.ref_snapshot,
      ref_stock: alertData.ref_stock,
      ref_receive: po.receive_date || alertData.ref_receive,
      remark: '',
      created_by: currentUser?.id
    };

    try {
      const { error } = await supabase.rpc('save_purchase_order', {
        p_header: header,
        p_items: items
      });
      if (error) throw error;
      successCount++;

      savedPOs.push({ poNo, items });
    } catch (e) {
      errorMsg += `PO #${i + 1}: ${e.message}; `;
    }
  }

  // ❌ ไม่หักยอดจองตรงนี้ (จะหักตอน markPOSaved)

  if (btn) {
    btn.disabled = false;
    btn.textContent = '💾 บันทึกทั้งหมด';
  }

  if (errorMsg) {
    alert(`✅ สำเร็จ ${successCount}/${posList.length}\n❌ Error: ${errorMsg}`);
  } else {
    alert(`✅ บันทึกสำเร็จ ${successCount} PO\n(สถานะ Draft — ยอดจองจะถูกหักเมื่อกด "บันทึกเป็น Saved" ในหน้า PO)`);
  }

  closeModal('modalPOForm');

  const poBtn = document.querySelector('.nav button[data-tab="purchase-order"]');
  if (poBtn) poBtn.click();

  await renderPOList();

  window._pendingPOs = null;
  window._pendingAlertData = null;
  window._isCreateMode = false;
}

function initPOItemsSortable() {
  const tbody = document.getElementById('poItemsTbody');
  if (!tbody) return;

  if (_poItemsSortable) {
    try { _poItemsSortable.destroy(); } catch (e) { /* ignore */ }
    _poItemsSortable = null;
  }

  if (typeof Sortable === 'undefined') {
    console.warn('[PO Sort] ยังไม่ได้โหลด Sortable.js — ข้ามการ drag & drop');
    return;
  }

  _poItemsSortable = new Sortable(tbody, {
    animation: 150,
    handle: '.drag-handle',
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    dragClass: 'sortable-drag',
    onEnd: function (evt) {
      const draggedEl = evt.item;
      const draggedUid = draggedEl?.dataset?.rowUid;

      if (!draggedUid) {
        console.warn('[PO Sort] ไม่พบ data-row-uid ใน element ที่ลาก');
        return;
      }

      const fromIdx = _editItemsRows.findIndex(r => r.uid === draggedUid);
      if (fromIdx === -1) {
        console.warn('[PO Sort] ไม่พบ uid ใน _editItemsRows:', draggedUid);
        return;
      }

      const [movedRow] = _editItemsRows.splice(fromIdx, 1);

      const prevEl = draggedEl.previousElementSibling;
      const nextEl = draggedEl.nextElementSibling;

      let toIdx;

      if (prevEl && prevEl.dataset.rowUid) {
        const prevIdx = _editItemsRows.findIndex(r => r.uid === prevEl.dataset.rowUid);
        toIdx = prevIdx === -1 ? _editItemsRows.length : prevIdx + 1;
      } else if (nextEl && nextEl.dataset.rowUid) {
        const nextIdx = _editItemsRows.findIndex(r => r.uid === nextEl.dataset.rowUid);
        toIdx = nextIdx === -1 ? 0 : nextIdx;
      } else {
        toIdx = _editItemsRows.length;
      }

      _editItemsRows.splice(toIdx, 0, movedRow);

      console.log('[PO Sort] ✅ ย้าย uid=' + draggedUid + ' จาก index ' + fromIdx + ' → ' + toIdx);

      console.log('[PO Sort] ลำดับใหม่:', _editItemsRows
        .filter(r => !r.isNew && !r.removed)
        .map(r => r.id)
      );
      console.log('[PO Sort] ลำดับเดิม:', _editOriginalOrder);
      console.log('[PO Sort] isOrderChanged:', isOrderChanged());

      renderPOFormTable();
    }
  });
}

function isOrderChanged() {
  const currentOrder = _editItemsRows
    .filter(r => !r.isNew && !r.removed)
    .map(r => r.id);

  if (currentOrder.length !== _editOriginalOrder.length) return false;

  return currentOrder.some((id, idx) => id !== _editOriginalOrder[idx]);
}

function renderPOFormContent(header, items) {
  if (!header) {
    $('poFormBody').innerHTML = '<p style="text-align:center;color:#94a3b8">ไม่มีข้อมูล</p>';
    return;
  }

  _editPOHeader = header;
  _editHeaderDirty = false;

  const activeItems = (items || []).filter(it => it.status !== 'cancelled');
  _editItemsRows = activeItems.map((it, idx) => ({
    uid: `old_${it.id}`,
    id: it.id,
    isNew: false,
    original: { ...it },
    gradegram: it.gradegram,
    size: it.size,
    quantity: Number(it.quantity),
    price: Number(it.price || 0),
    customer_roll: it.customer_roll || 'normal',
    quality_b: it.quality_b || 'normal',
    note: it.note || '',
    removed: false,
    reservation_id: it.reservation_id || null
  }));

  _editOriginalOrder = _editItemsRows
    .filter(r => !r.isNew && !r.removed)
    .map(r => r.id);

  renderPOFormTable();
}

function renderPOFormTable() {
  const container = $('poFormBody');
  if (!container) return;

  const scrollWrap = container.querySelector('.report-wrap');
  const savedScrollTop = scrollWrap ? scrollWrap.scrollTop : 0;

  const header = _editPOHeader;
  if (!header) {
    container.innerHTML = '<p style="text-align:center;color:#94a3b8">ไม่มีข้อมูล</p>';
    return;
  }

  const activeRows = _editItemsRows.filter(r => !r.removed);
  const totalCount = activeRows.length;
  const remaining = 15 - totalCount;

  const priceMonth = getMonthFromDate(header.ref_receive || header.po_date);

  const supOptions = poSuppliersFull.map(s =>
    `<option value="${esc(s.code)}" ${s.code === header.sup_code ? 'selected' : ''}>${esc(s.code)} — ${esc(s.name)}</option>`
  ).join('');

  const isCreate = window._isCreateMode === true;

  const poNoField = isCreate
    ? `<div class="po-info-field" style="flex:1;min-width:200px">
         <label>เลขที่ PO (เว้นว่าง = Auto):</label>
         <input type="text" id="editPoNo" class="po-info-input"
                value="${esc(header.po_no || '')}"
                placeholder="${esc(header.po_no_auto || 'PO...')}"
                onchange="onEditHeaderChange('po_no', this.value.trim())"
                style="font-weight:700;color:#1e40af">
       </div>`
    : '';

  let html = `<div class="po-info-bar">
    <div class="po-info-row">
      <b>${isCreate ? '🧾 สร้าง PO ใหม่' : '✏️ แก้ไข PO'} — ${esc(header.po_no || '(auto)')}</b>
      <span class="po-info-badge">สถานะ: <b>${header.status || 'draft'}</b></span>
    </div>

    ${isCreate ? `<div class="po-info-grid">${poNoField}</div>` : ''}

    <div class="po-info-grid">
      <div class="po-info-field">
        <label>ผู้ขาย (Supplier):</label>
        <select id="editPOSup" class="po-info-input" onchange="onEditHeaderChange('sup_code', this.value)">
          ${supOptions}
        </select>
      </div>

      <div class="po-info-field">
        <label>วันที่รับ (Receive Date):</label>
        <input type="date" id="editPORefReceive" class="po-info-input"
               value="${header.ref_receive ? String(header.ref_receive).slice(0,10) : ''}"
               onchange="onEditHeaderChange('ref_receive', this.value)">
      </div>

      <div class="po-info-field">
        <label>วันที่ออก (PO Date):</label>
        <input type="date" id="editPOPoDate" class="po-info-input"
               value="${header.po_date ? String(header.po_date).slice(0,10) : ''}"
               onchange="onEditHeaderChange('po_date', this.value)">
      </div>
    </div>

    <div class="po-info-meta">
      📦 มีอยู่ <b>${totalCount}</b> รายการ · เพิ่มได้อีก <b style="color:#dc2626">${remaining > 0 ? remaining : 0}</b> รายการ
      · 💰 ราคาเดือน <b style="color:#b45309">${priceMonth}</b> · โหลด <b>${poPriceMaster.length}</b> รายการ
      ${_editHeaderDirty ? '<span class="po-info-dirty">● มีการแก้ไข</span>' : ''}
    </div>
  </div>`;

  html += `<div class="report-wrap" style="max-height:55vh;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px">
    <table class="add-items-table">
      <thead>
        <tr>
          <th style="width:32px" title="ลากเพื่อจัดลำดับ">⋮⋮</th>
          <th style="width:40px">#</th>
          <th style="width:130px">Gradegram</th>
          <th style="width:80px">Size</th>
          <th style="width:80px">Quantity</th>
          <th style="width:80px;text-align:right">Price</th>
          <th style="width:100px">ม้วนลูกค้า</th>
          <th style="width:90px">คุณภาพ B</th>
          <th>หมายเหตุ</th>
          <th style="width:50px"></th>
        </tr>
      </thead>
      <tbody id="poItemsTbody">`;

  const uniqueGradegrams = [...new Set(masterCache.map(m => normalizeGrade(m.grade) + m.gram))].sort();

  activeRows.forEach((row, idx) => {
    const autoPrice = row.gradegram
      ? getPriceFromMaster(row.gradegram, row.customer_roll, row.quality_b)
      : 0;

    const displayPrice = row.isNew ? autoPrice : row.price;

    const availableSizes = getAvailableSizesFor(row.gradegram);
    const gradegramOpts = uniqueGradegrams.map(g =>
      `<option value="${esc(g)}" ${row.gradegram === g ? 'selected' : ''}>${esc(g)}</option>`
    ).join('');
    const sizeOpts = availableSizes.map(s =>
      `<option value="${s}" ${Number(row.size) === s ? 'selected' : ''}>${s}</option>`
    ).join('');

    const gradegramCell = row.isNew
      ? `<select data-uid="${row.uid}" data-field="gradegram"
                 onchange="onEditRowChange('${row.uid}', 'gradegram', this.value)">
           <option value="">-- เลือก --</option>${gradegramOpts}
         </select>`
      : `<b style="color:#1e293b">${esc(row.gradegram)}</b>`;

    const sizeCell = row.isNew
      ? `<select data-uid="${row.uid}" data-field="size"
                 onchange="onEditRowChange('${row.uid}', 'size', this.value)"
                 style="width:80px" ${!row.gradegram ? 'disabled' : ''}>
           <option value="">--</option>${sizeOpts}
         </select>`
      : `<b>${row.size}</b>`;

    const resTag = row.reservation_id
      ? '<span style="color:#38bdf8;font-weight:600;font-size:10px;margin-left:4px">(Reserved)</span>'
      : '';

    html += `<tr data-row-uid="${row.uid}" ${row.isNew ? 'style="background:#eff6ff"' : ''}>
      <td class="drag-handle" style="text-align:center;cursor:grab;user-select:none;color:#94a3b8;font-size:16px" title="ลากเพื่อจัดลำดับ">⋮⋮</td>
      <td style="text-align:center">${idx + 1}</td>
      <td>${gradegramCell}${resTag}</td>
      <td>${sizeCell}</td>
      <td>
        <input type="number" value="${row.quantity || ''}" min="1" step="1"
               data-uid="${row.uid}" data-field="quantity"
               onchange="onEditRowChange('${row.uid}', 'quantity', this.value)"
               style="width:70px;text-align:center">
      </td>
      <td style="text-align:right;color:#dc2626;font-weight:700">
        <input type="number" value="${Number(displayPrice).toFixed(2)}" step="0.01"
               data-uid="${row.uid}" data-field="price"
               onchange="onEditRowChange('${row.uid}', 'price', this.value)"
               style="width:80px;text-align:right;color:#dc2626;font-weight:700">
      </td>
      <td>
        <select data-uid="${row.uid}" data-field="customer_roll"
                onchange="onEditRowChange('${row.uid}', 'customer_roll', this.value)">
          <option value="normal" ${row.customer_roll === 'normal' ? 'selected' : ''}>ปกติ</option>
          <option value="pump_f" ${row.customer_roll === 'pump_f' ? 'selected' : ''}>ปั้ม F</option>
          <option value="pump_bt" ${row.customer_roll === 'pump_bt' ? 'selected' : ''}>ปั้ม BT</option>
          <option value="pump_ktp" ${row.customer_roll === 'pump_ktp' ? 'selected' : ''}>ปั้ม KTP</option>
        </select>
      </td>
      <td>
        <select data-uid="${row.uid}" data-field="quality_b"
                onchange="onEditRowChange('${row.uid}', 'quality_b', this.value)">
          <option value="normal" ${row.quality_b === 'normal' ? 'selected' : ''}>ปกติ</option>
          <option value="nc" ${row.quality_b === 'nc' ? 'selected' : ''}>NC</option>
        </select>
      </td>
      <td>
        <input type="text" value="${esc(row.note || '')}"
               data-uid="${row.uid}" data-field="note"
               onchange="onEditRowChange('${row.uid}', 'note', this.value)"
               style="width:100%;min-width:100px">
      </td>
      <td style="text-align:center">
        <button class="danger" onclick="removeEditRow('${row.uid}')"
                style="padding:4px 10px;font-size:12px">✕</button>
      </td>
    </tr>`;
  });

  html += `</tbody></table></div>`;

  html += `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:8px;flex-wrap:wrap">
    <button type="button" onclick="addEditRow()" ${remaining <= 0 ? 'disabled' : ''}
            style="border:1px dashed #2563eb;color:#1e40af;background:#eff6ff;padding:8px 18px;border-radius:6px;cursor:pointer;font-size:13px;font-weight:600">
      ➕ เพิ่มแถว
    </button>
    <div style="font-size:13px;color:${remaining <= 0 ? '#dc2626' : '#475569'}">
      ${remaining <= 0 ? '⚠️ <b>ครบ 15 รายการ</b> — ไม่สามารถเพิ่มได้' : `สามารถเพิ่มได้อีก <b>${remaining}</b> รายการ`}
    </div>
  </div>`;

  html += `<div class="form-actions" style="margin-top:16px;border-top:1px solid #e2e8f0;padding-top:14px">
    <button onclick="closePOForm()">ยกเลิก</button>
    ${!isCreate ? `<button onclick="repricePO()" 
            style="background:#fef3c7;color:#b45309;border:1px solid #fcd34d;padding:8px 14px;border-radius:6px;cursor:pointer;font-weight:600">
      🔄 Re-price (ดึงราคาใหม่)
    </button>` : ''}
    <button class="primary" onclick="savePOFormInline(this)">💾 ${isCreate ? 'บันทึก PO ใหม่' : 'บันทึกการแก้ไข'}</button>
  </div>`;

  container.innerHTML = html;

  initPOItemsSortable();

  const newScrollWrap = container.querySelector('.report-wrap');
  if (newScrollWrap) {
    newScrollWrap.scrollTop = savedScrollTop;
  }
}

async function savePOFormInline(btnEl) {
  const isCreate = window._isCreateMode === true;
  if (isCreate) {
    await saveCreatePO(btnEl);
  } else {
    await saveEditPOItems(btnEl);
  }
}

async function saveCreatePO(btnEl) {
  const header = _editPOHeader;
  const activeRows = _editItemsRows.filter(r => !r.removed);

  if (!header.sup_code) {
    alert('⚠️ กรุณาเลือกผู้ขาย');
    return;
  }
  if (!header.ref_receive) {
    alert('⚠️ กรุณาเลือกวันที่รับ');
    return;
  }
  if (!activeRows.length) {
    alert('⚠️ กรุณาเพิ่มรายการอย่างน้อย 1 รายการ');
    return;
  }

  for (const row of activeRows) {
    if (!row.gradegram || !row.size || !row.quantity) {
      alert('⚠️ กรุณากรอกรายการให้ครบ (Gradegram / Size / Quantity)');
      return;
    }
    if (Number(row.quantity) <= 0) {
      alert(`⚠️ จำนวนต้อง > 0 (${row.gradegram} ${row.size})`);
      return;
    }
  }

  if (!confirmIfZeroPrice(activeRows)) return;

  if (!confirm(`ยืนยันสร้าง PO ใหม่?\n\nSup: ${header.sup_code}\nวันที่รับ: ${header.ref_receive}\nจำนวน: ${activeRows.length} รายการ`)) return;

  const btn = btnEl || document.querySelector('#poFormBody .form-actions .primary');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'กำลังบันทึก...';
  }

  try {
    let poNo = (header.po_no || '').trim();

    if (!poNo) {
      const today = new Date();
      const yy = String(today.getFullYear()).slice(-2);
      const mm = pad(today.getMonth() + 1);

      try {
        const { data: nextNo, error: errNext } = await supabase.rpc('get_next_po_no', {
          p_yy: yy, p_mm: mm
        });
        if (errNext) throw errNext;
        poNo = nextNo;
      } catch (e) {
        throw new Error('ขอเลข PO ไม่สำเร็จ: ' + e.message);
      }
    } else {
      const { data: existing } = await supabase
        .from('purchase_orders')
        .select('id')
        .eq('po_no', poNo)
        .maybeSingle();

      if (existing) {
        throw new Error(`⚠️ เลข PO "${poNo}" มีอยู่แล้วในระบบ กรุณาใช้เลขอื่น`);
      }

      if (!/^PO\d{9}$/.test(poNo)) {
        throw new Error(`⚠️ รูปแบบเลข PO ไม่ถูกต้อง\n\nต้องเป็น PO + ตัวเลข 9 หลัก เช่น PO226100055\n(กรอก: ${poNo})`);
      }
    }

    const items = activeRows.map((row, idx) => {
      const price = Number(row.price) || getPriceFromMaster(row.gradegram, row.customer_roll, row.quality_b);
      const kgTotal = calcKgTotal(row.gradegram, row.size, row.quantity);

      const custLabel = { normal: '', pump_f: 'ปั้ม F', pump_bt: 'ปั้ม BT', pump_ktp: 'ปั้ม KTP' }[row.customer_roll] || '';
      const qualLabel = { normal: '', nc: 'NC' }[row.quality_b] || '';
      const remarkParts = [custLabel, qualLabel, row.note].filter(x => x && String(x).trim());

      return {
        seq: idx + 1,
        pc_code: 'SDPC.01',
        gradegram: row.gradegram,
        size: Number(row.size),
        gradegram_size: `${row.gradegram}-${Number(row.size).toFixed(2)}`,
        quantity: Number(row.quantity),
        kg_total: kgTotal,
        price: price,
        customer_roll: row.customer_roll || 'normal',
        quality_b: row.quality_b || 'normal',
        note: row.note || '',
        remark_combined: remarkParts.join(','),
        reservation_id: row.reservation_id || null
      };
    });

    const newHeader = {
      po_no: poNo,
      po_date: header.po_date || getTodayISO(),
      sup_code: header.sup_code,
      status: 'draft',
      ref_snapshot: header.ref_snapshot || null,
      ref_stock: header.ref_stock || null,
      ref_receive: header.ref_receive,
      remark: header.remark || '',
      created_by: currentUser?.id
    };

    const { error } = await supabase.rpc('save_purchase_order', {
      p_header: newHeader,
      p_items: items
    });
    if (error) throw error;

    alert(`✅ สร้าง PO ใหม่สำเร็จ: ${poNo}\n(${items.length} รายการ)\n\n(สถานะ Draft — ยอดจองจะถูกหักเมื่อกด "บันทึกเป็น Saved")`);

    closeModal('modalPOForm');
    window._isCreateMode = false;
    poEditingId = null;
    _editItemsRows = [];
    _editPOHeader = null;
    _editHeaderDirty = false;
    _editOriginalOrder = [];

    await renderPOList();

  } catch (e) {
    console.error('saveCreatePO:', e);
    alert('❌ ' + e.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '💾 บันทึก';
    }
  }
}

function onEditHeaderChange(field, value) {
  if (!_editPOHeader) return;

  _editPOHeader[field] = value;

  if (field === 'ref_receive') {
    const newMonth = getMonthFromDate(value);
    console.log('[PO Edit] เปลี่ยน ref_receive → โหลดราคาเดือน ' + newMonth);
    loadPriceMasterForMonth(newMonth).then(() => {
      _editHeaderDirty = true;
      renderPOFormTable();
    });
    return;
  }

  if (field === 'po_no') {
    _editHeaderDirty = true;
    return;
  }

  if (field === 'sup_code' || field === 'po_date') {
    _editHeaderDirty = true;
    renderPOFormTable();
  }
}

async function saveEditPOHeader() {
  if (!poEditingId || !_editPOHeader) return { ok: true, changed: false };
  if (!_editHeaderDirty) return { ok: true, changed: false };

  const header = _editPOHeader;

  try {
    const { data: detail } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poEditingId });
    const orig = detail?.header || {};

    const newSup = header.sup_code;
    const newReceive = header.ref_receive ? String(header.ref_receive).slice(0,10) : null;
    const newPoDate = header.po_date ? String(header.po_date).slice(0,10) : null;

    const origReceive = orig.ref_receive ? String(orig.ref_receive).slice(0,10) : null;
    const origPoDate = orig.po_date ? String(orig.po_date).slice(0,10) : null;

    const supChanged = newSup !== orig.sup_code;
    const receiveChanged = newReceive !== origReceive;
    const poDateChanged = newPoDate !== origPoDate;

    if (!supChanged && !receiveChanged && !poDateChanged) {
      _editHeaderDirty = false;
      return { ok: true, changed: false };
    }

    const { data, error } = await supabase.rpc('update_po_header', {
      p_po_id: poEditingId,
      p_sup_code: newSup,
      p_ref_receive: newReceive,
      p_po_date: newPoDate,
      p_user_id: currentUser?.id
    });

    if (error) throw error;
    if (data && data.success === false) {
      throw new Error(data.error || 'บันทึก header ไม่สำเร็จ');
    }

    _editHeaderDirty = false;
    return { ok: true, changed: true };
  } catch (e) {
    console.error('saveEditPOHeader:', e);
    return { ok: false, error: e.message };
  }
}

async function repricePO() {
  if (!_editItemsRows || !_editItemsRows.length) {
    alert('ไม่มีรายการใน PO');
    return;
  }

  const poMonth = getMonthFromDate(_editPOHeader?.ref_receive || _editPOHeader?.po_date);

  if (!confirm(
    `🔄 Re-price ทุกรายการใน PO นี้?\n\n` +
    `ระบบจะดึงราคาจาก Price Master เดือน ${poMonth}\n` +
    `และอัปเดตราคาในตาราง (ยังไม่บันทึก)\n\n` +
    `ยืนยัน?`
  )) return;

  console.log('[Re-price] ดึงราคาเดือน ' + poMonth);
  await loadPriceMasterForMonth(poMonth);

  let updatedCount = 0;
  let notFoundCount = 0;
  const changes = [];

  _editItemsRows.forEach(row => {
    if (row.removed) return;

    const newPrice = getPriceFromMaster(
      row.gradegram,
      row.customer_roll || 'normal',
      row.quality_b || 'normal'
    );

    if (newPrice > 0) {
      if (Number(row.price) !== Number(newPrice)) {
        changes.push({
          gradegram: row.gradegram,
          size: row.size,
          old: row.price,
          new: newPrice
        });
        row.price = newPrice;
        updatedCount++;
      }
    } else {
      notFoundCount++;
    }
  });

  renderPOFormTable();

  let msg = `✅ พบการเปลี่ยนแปลง ${updatedCount} รายการ`;
  if (changes.length > 0 && changes.length <= 10) {
    msg += '\n\n';
    changes.forEach(c => {
      msg += `${c.gradegram}-${c.size}: ${Number(c.old).toFixed(2)} → ${Number(c.new).toFixed(2)}\n`;
    });
  }
  if (notFoundCount > 0) {
    msg += `\n⚠️ ${notFoundCount} รายการไม่พบราคาใน Price Master เดือน ${poMonth}`;
  }
  msg += `\n\n⚠️ ยังไม่บันทึก — กด "💾 บันทึก" เพื่อยืนยัน`;

  alert(msg);
}

function addEditRow() {
  const activeCount = _editItemsRows.filter(r => !r.removed).length;
  if (activeCount >= 15) {
    alert('⚠️ ครบ 15 รายการแล้ว');
    return;
  }
  _editItemsRows.push({
    uid: `new_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    id: null,
    isNew: true,
    gradegram: '',
    size: '',
    quantity: '',
    price: 0,
    customer_roll: 'normal',
    quality_b: 'normal',
    note: '',
    removed: false,
    reservation_id: null
  });
  renderPOFormTable();
}

function onEditRowChange(uid, field, value) {
  const row = _editItemsRows.find(r => r.uid === uid);
  if (!row) return;

  row[field] = value;

  if (field === 'gradegram') {
    row.size = '';
  }

  const activeEl = document.activeElement;
  const activeField = activeEl?.dataset?.field;
  const activeUid = activeEl?.dataset?.uid;

  renderPOFormTable();

  if (activeField && activeUid) {
    const newEl = document.querySelector(
      `[data-uid="${activeUid}"][data-field="${activeField}"]`
    );
    if (newEl) {
      newEl.focus();
      if (newEl.setSelectionRange) {
        const len = newEl.value?.length || 0;
        newEl.setSelectionRange(len, len);
      }
    }
  }
}

async function removeEditRow(uid) {
  const row = _editItemsRows.find(r => r.uid === uid);
  if (!row) return;

  if (row.isNew || window._isCreateMode) {
    _editItemsRows = _editItemsRows.filter(r => r.uid !== uid);
    renderPOFormTable();
    return;
  }

  if (!confirm(`⚠️ ต้องการลบรายการ ${row.gradegram} ${row.size} ออกจาก PO?\n(จะถูกบันทึกเป็น "ยกเลิก")`)) return;

  const note = prompt('📝 หมายเหตุการยกเลิก:');
  if (note === null) return;
  if (!note.trim()) {
    alert('กรุณาใส่หมายเหตุ');
    return;
  }

  try {
    const { error } = await supabase.rpc('cancel_po_item', {
      p_item_id: row.id,
      p_note: note,
      p_user_id: currentUser?.id
    });
    if (error) throw error;

    row.removed = true;
    renderPOFormTable();
    alert('✅ ยกเลิกรายการสำเร็จ');
  } catch (e) {
    alert('❌ ' + e.message);
  }
}

async function saveEditPOItems(btnEl) {
  if (!poEditingId) {
    alert('ไม่พบ PO ที่กำลังแก้ไข');
    return;
  }

  const activeRows = _editItemsRows.filter(r => !r.removed);

  for (const row of activeRows) {
    if (row.isNew) {
      if (!row.gradegram || !row.size || !row.quantity) {
        alert('⚠️ กรุณากรอกรายการใหม่ให้ครบ (Gradegram / Size / Quantity)');
        return;
      }
      if (Number(row.quantity) <= 0) {
        alert(`⚠️ จำนวนต้อง > 0 (${row.gradegram} ${row.size})`);
        return;
      }
    }
  }

  const updatedOld = [];
  const newRows = [];

  activeRows.forEach(row => {
    if (row.isNew) {
      newRows.push(row);
    } else {
      const orig = row.original;
      const changed =
        Number(row.quantity) !== Number(orig.quantity) ||
        Number(row.price) !== Number(orig.price) ||
        row.customer_roll !== (orig.customer_roll || 'normal') ||
        row.quality_b !== (orig.quality_b || 'normal') ||
        (row.note || '') !== (orig.note || '');

      if (changed) {
        updatedOld.push(row);
      }
    }
  });

  const headerChanged = _editHeaderDirty;
  const orderChanged = isOrderChanged();

  if (!updatedOld.length && !newRows.length && !headerChanged && !orderChanged) {
    alert('ไม่มีการเปลี่ยนแปลง');
    return;
  }

  const totalMsg = [];
  if (headerChanged) totalMsg.push('แก้ไขข้อมูล Header');
  if (updatedOld.length) totalMsg.push(`แก้ไข ${updatedOld.length} รายการ`);
  if (newRows.length) totalMsg.push(`เพิ่ม ${newRows.length} รายการ`);
  if (orderChanged) totalMsg.push(`จัดลำดับใหม่ ${activeRows.filter(r => !r.isNew).length} รายการ`);

  if (!confirmIfZeroPrice([...updatedOld.map(r => ({ ...r, _strictPrice: true })), ...newRows])) return;

  if (!confirm(`ยืนยันบันทึก?\n\n${totalMsg.join(' · ')}`)) return;

  const btn = btnEl || document.querySelector('#poFormBody .form-actions .primary');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'กำลังบันทึก...';
  }

  let errorMsg = '';

  for (const row of updatedOld) {
    try {
      const payload = {
        quantity: Number(row.quantity),
        price: Number(row.price),
        customer_roll: row.customer_roll,
        quality_b: row.quality_b,
        note: row.note || '',
        kg_total: calcKgTotal(row.gradegram, row.size, row.quantity)
      };

      const { error } = await supabase.rpc('update_po_item', {
        p_item_id: row.id,
        p_data: payload,
        p_user_id: currentUser?.id
      });
      if (error) throw error;
    } catch (e) {
      errorMsg += `แก้ไข ${row.gradegram} ${row.size}: ${e.message}; `;
    }
  }

  if (newRows.length) {
    try {
      const itemsPayload = newRows.map(r => {
        const price = Number(r.price) || getPriceFromMaster(r.gradegram, r.customer_roll, r.quality_b);
        const kgTotal = calcKgTotal(r.gradegram, r.size, r.quantity);

        const custLabel = { normal: '', pump_f: 'ปั้ม F', pump_bt: 'ปั้ม BT', pump_ktp: 'ปั้ม KTP' }[r.customer_roll] || '';
        const qualLabel = { normal: '', nc: 'NC' }[r.quality_b] || '';
        const remarkParts = [custLabel, qualLabel, r.note].filter(x => x && String(x).trim());
        const remarkCombined = remarkParts.join(',');

        return {
          pc_code: 'SDPC.01',
          gradegram: r.gradegram,
          size: Number(r.size),
          gradegram_size: `${r.gradegram}-${Number(r.size).toFixed(2)}`,
          quantity: Number(r.quantity),
          kg_total: kgTotal,
          price: price,
          customer_roll: r.customer_roll,
          quality_b: r.quality_b,
          note: r.note || '',
          remark_combined: remarkCombined,
          reservation_id: r.reservation_id || null
        };
      });

      const { data, error } = await supabase.rpc('add_po_items', {
        p_po_id: poEditingId,
        p_items: itemsPayload,
        p_user_id: currentUser?.id
      });
      if (error) throw error;

      if (!data || !data.success) {
        throw new Error(data?.error || 'เพิ่มรายการไม่สำเร็จ');
      }
    } catch (e) {
      errorMsg += `เพิ่มรายการใหม่: ${e.message}; `;
    }
  }

  if (orderChanged) {
    try {
      const orderedIds = _editItemsRows
        .filter(r => !r.isNew && !r.removed)
        .map(r => r.id);

      const { data, error } = await supabase.rpc('reorder_po_items', {
        p_po_id: poEditingId,
        p_item_ids: orderedIds,
        p_user_id: currentUser?.id
      });
      if (error) throw error;

      if (data && data.success === false) {
        throw new Error(data.error || 'จัดลำดับไม่สำเร็จ');
      }
    } catch (e) {
      errorMsg += `จัดลำดับ: ${e.message}; `;
    }
  }

  if (headerChanged) {
    const headerResult = await saveEditPOHeader();
    if (!headerResult.ok) {
      errorMsg += `Header: ${headerResult.error}; `;
    }
  }

  if (btn) {
    btn.disabled = false;
    btn.textContent = '💾 บันทึกการแก้ไข';
  }

  if (errorMsg) {
    alert(`⚠️ มีข้อผิดพลาด:\n${errorMsg}`);
  } else {
    const summary = [];
    if (headerChanged) summary.push('Header');
    if (updatedOld.length) summary.push(`แก้ไข ${updatedOld.length}`);
    if (newRows.length) summary.push(`เพิ่ม ${newRows.length}`);
    if (orderChanged) summary.push(`จัดลำดับใหม่`);
    alert(`✅ บันทึกสำเร็จ (${summary.join(' · ')})`);
  }

  try {
    const { data: detail } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poEditingId });
    if (detail) {
      const poMonth = getMonthFromDate(detail.header.ref_receive || detail.header.po_date);
      await loadPriceMasterForMonth(poMonth);
      renderPOFormContent(detail.header, detail.items);
    }
  } catch (e) {
    console.warn('refresh after save:', e);
  }

  await renderPOList();
}
async function onPOItemEdit(itemId, field, value) {
  try {
    const payload = {};
    payload[field] = value;

    const { error } = await supabase.rpc('update_po_item', {
      p_item_id: itemId,
      p_data: payload,
      p_user_id: currentUser?.id
    });
    if (error) throw error;
  } catch (e) {
    alert('❌ ' + e.message);
  }
}

async function cancelPOItem(itemId) {
  const note = prompt('❓ หมายเหตุการยกเลิกรายการ:');
  if (note === null) return;
  if (!note.trim()) {
    alert('กรุณาใส่หมายเหตุ');
    return;
  }

  try {
    const { error } = await supabase.rpc('cancel_po_item', {
      p_item_id: itemId,
      p_note: note,
      p_user_id: currentUser?.id
    });
    if (error) throw error;

    const poId = poEditingId;
    if (poId) {
      const { data } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poId });
      renderPOFormContent(data.header, data.items);
    }
    alert('✅ ยกเลิกรายการสำเร็จ');
  } catch (e) {
    alert('❌ ' + e.message);
  }
}

// รวมบรรทัดที่เหมือนกันทุกอย่าง (เกรด/ไซส์/ม้วนลูกค้า/คุณภาพ/หมายเหตุ/ราคา/สถานะ) เพื่อ "แสดงผล" เท่านั้น
// ข้อมูลใน DB ยังแยกบรรทัดตามใบจอง (reservation_id) เหมือนเดิม เพื่อให้ตัดยอดจองถูกต้อง
function poMergeView(items) {
  const seen = new Map(), out = [];
  (items || []).forEach(it => {
    const key = [it.pc_code, it.gradegram, Number(it.size), it.customer_roll || 'normal', it.quality_b || 'normal', it.note || '', Number(it.price || 0), it.status || '', it.cancel_note || ''].join('|');
    if (seen.has(key)) {
      const b = seen.get(key);
      b.quantity = (Number(b.quantity) || 0) + (Number(it.quantity) || 0);
      if (b.kg_total != null || it.kg_total != null) b.kg_total = (Number(b.kg_total) || 0) + (Number(it.kg_total) || 0);
      return;
    }
    const c = Object.assign({}, it); seen.set(key, c); out.push(c);
  });
  return out;
}

async function openPODetail(poId) {
  $('poDetailTitle').textContent = '📄 รายละเอียด PO';
  $('poDetailBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>';
  openModal('modalPODetail');

  try {
    const { data, error } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poId });
    if (error) throw error;

    const header = data.header || {};
    const rawItems = data.items || [];
    const items = poMergeView(rawItems);
    const logs = data.logs || [];

    $('poDetailTitle').innerHTML = `📄 ${esc(header.po_no)} · ${esc(header.sup_code)}`;

    const statusBadge = {
      draft: '<span class="badge" style="background:#fef3c7;color:#b45309">📝 Draft</span>',
      saved: '<span class="badge ok">✅ Saved</span>',
      sent:  '<span class="badge" style="background:#dbeafe;color:#1e40af">📤 Sent</span>'
    }[header.status] || header.status;

    let html = `<div class="msg info" style="margin-bottom:14px">
      <b>${esc(header.po_no)}</b> · ${statusBadge}<br>
      วันที่ออก: <b>${fmtDateTH(header.po_date)}</b> · วันที่รับ: <b>${fmtDateTH(header.ref_receive)}</b> · Sup: <b>${esc(header.sup_code)}</b><br>
      อ้างอิง: Stock Level <b>${header.ref_snapshot || '-'}</b> · Stock <b>${header.ref_stock || '-'}</b> · Receive <b>${header.ref_receive || '-'}</b><br>
      รวม: <b>${items.length}</b> รายการ · <b>${Number(header.total_kg || 0).toLocaleString()}</b> kg
    </div>`;

    html += '<h4>📦 รายการ</h4>';
    html += '<div class="data-scroll"><table class="data-table"><thead><tr>';
    html += '<th>#</th><th>PC.</th><th>Gradegram</th><th>Size</th><th>Qty</th><th>KG รวม</th>';
    html += '<th>Price</th><th>ม้วนลูกค้า</th><th>คุณภาพ B</th><th>FSC</th><th>หมายเหตุ</th><th>สถานะ</th>';
    html += '</tr></thead><tbody>';

    items.forEach((it, i) => {
      const isCancelled = it.status === 'cancelled';
      const custLabel = { normal: 'ปกติ', pump_f: 'ปั้ม F', pump_bt: 'ปั้ม BT', pump_ktp: 'ปั้ม KTP' }[it.customer_roll] || 'ปกติ';
      const qualLabel = { normal: 'ปกติ', nc: 'NC' }[it.quality_b] || 'ปกติ';
      const isFSC = /^([A-Z]+)/.test(it.gradegram) && it.gradegram.match(/^([A-Z]+)/)[1].includes('F');
      const rowStyle = isCancelled ? 'style="opacity:0.5;text-decoration:line-through"' : '';

      html += `<tr ${rowStyle}>
        <td>${i + 1}</td>
        <td>${esc(it.pc_code) || 'SDPC.01'}</td>
        <td><b>${esc(it.gradegram)}</b></td>
        <td>${it.size}</td>
        <td style="text-align:right">${it.quantity}</td>
        <td style="text-align:right">${Number(it.kg_total || 0).toLocaleString()}</td>
        <td style="text-align:right">${Number(it.price || 0).toFixed(2)}</td>
        <td>${custLabel}</td>
        <td>${qualLabel}</td>
        <td>${isFSC ? '🟢' : '⚪'}</td>
        <td>${esc(it.note) || '-'}</td>
        <td>${isCancelled ? `❌ ยกเลิก: ${esc(it.cancel_note)}` : '✅ ปกติ'}</td>
      </tr>`;
    });

    html += '</tbody></table></div>';

    if (logs.length) {
      html += '<h4 style="margin-top:16px">📜 ประวัติการแก้ไข</h4>';
      html += '<div class="data-scroll" style="max-height:200px"><table class="data-table"><thead><tr>';
      html += '<th>วันที่</th><th>การกระทำ</th><th>รายการ</th><th>หมายเหตุ</th>';
      html += '</tr></thead><tbody>';
      logs.forEach(l => {
        html += `<tr>
          <td>${new Date(l.changed_at).toLocaleString('th-TH')}</td>
          <td>${esc(l.action)}</td>
          <td>${esc(l.field_name || '-')}</td>
          <td>${esc(l.note || '-')}</td>
        </tr>`;
      });
      html += '</tbody></table></div>';
    }

    $('poDetailBody').innerHTML = html;
  } catch (e) {
    $('poDetailBody').innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
  }
}

async function openDeletedPOList() {
  $('poDetailTitle').textContent = '📜 ประวัติ PO ที่ถูกลบ';
  $('poDetailBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>';
  openModal('modalPODetail');

  try {
    const { data, error } = await supabase
      .from('purchase_orders')
      .select('id, po_no, po_date, ref_receive, sup_code, total_items, total_kg, status, deleted_at, deleted_by, delete_note')
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false });

    if (error) throw error;

    if (!data || !data.length) {
      $('poDetailBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:30px">ไม่มีประวัติ PO ที่ถูกลบ 🎉</p>';
      return;
    }

    let html = `<div class="msg warn" style="margin-bottom:14px">
      📜 PO ที่ถูกลบทั้งหมด <b>${data.length}</b> รายการ
    </div>`;

    html += '<div class="data-scroll"><table class="data-table"><thead><tr>';
    html += '<th>PO No.</th><th>วันที่ออก</th><th>วันที่รับ</th><th>Sup.</th><th>จำนวน</th><th>KG รวม</th><th>วันที่ลบ</th><th>หมายเหตุ</th><th></th>';
    html += '</tr></thead><tbody>';

    data.forEach(po => {
      html += `<tr>
        <td><b>${esc(po.po_no)}</b></td>
        <td>${fmtDateTH(po.po_date)}</td>
        <td>${fmtDateTH(po.ref_receive)}</td>
        <td>${esc(po.sup_code)}</td>
        <td style="text-align:right">${po.total_items || 0}</td>
        <td style="text-align:right">${Number(po.total_kg || 0).toLocaleString('en-US', {minimumFractionDigits:2})}</td>
        <td>${po.deleted_at ? new Date(po.deleted_at).toLocaleString('th-TH') : '-'}</td>
        <td>${esc(po.delete_note) || '-'}</td>
        <td>
          <button onclick="openDeletedPODetail('${po.id}')">📄 ดูรายละเอียด</button>
        </td>
      </tr>`;
    });

    html += '</tbody></table></div>';

    $('poDetailBody').innerHTML = html;
  } catch (e) {
    console.error('openDeletedPOList:', e);
    $('poDetailBody').innerHTML = `<div class="msg err">โหลดไม่สำเร็จ: ${esc(e.message)}</div>`;
  }
}

async function openDeletedPODetail(poId) {
  $('poDetailTitle').textContent = '📄 รายละเอียด PO ที่ถูกลบ';
  $('poDetailBody').innerHTML = '<p style="text-align:center;color:#94a3b8;padding:20px">กำลังโหลด...</p>';

  try {
    const { data, error } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poId });
    if (error) throw error;

    const header = data.header || {};
    const items = poMergeView(data.items || []);
    const logs = data.logs || [];

    $('poDetailTitle').innerHTML = `📄 ${esc(header.po_no)} · ${esc(header.sup_code)} <span style="color:#dc2626;font-weight:400;font-size:14px">(ถูกลบ)</span>`;

    let html = `<div class="msg err" style="margin-bottom:14px">
      <b>⚠️ PO นี้ถูกลบแล้ว</b><br>
      <b>PO No.:</b> ${esc(header.po_no)}<br>
      <b>วันที่ออก:</b> ${fmtDateTH(header.po_date)} · 
      <b>วันที่รับ:</b> ${fmtDateTH(header.ref_receive)}<br>
      <b>Sup.:</b> ${esc(header.sup_code)} · 
      <b>รวม:</b> ${header.total_items || 0} รายการ · ${Number(header.total_kg || 0).toLocaleString()} kg<br>
      <b>ลบเมื่อ:</b> ${header.deleted_at ? new Date(header.deleted_at).toLocaleString('th-TH') : '-'}<br>
      <b>หมายเหตุการลบ:</b> ${esc(header.delete_note) || '-'}
    </div>`;

    html += '<h4>📦 รายการ</h4>';
    html += '<div class="data-scroll"><table class="data-table"><thead><tr>';
    html += '<th>#</th><th>PC.</th><th>Gradegram</th><th>Size</th><th>Qty</th><th>KG รวม</th><th>Price</th><th>หมายเหตุ</th>';
    html += '</tr></thead><tbody>';

    items.forEach((it, i) => {
      const isCancelled = it.status === 'cancelled';
      const rowStyle = isCancelled ? 'style="opacity:0.5;text-decoration:line-through"' : '';
      html += `<tr ${rowStyle}>
        <td>${i + 1}</td>
        <td>${esc(it.pc_code) || 'SDPC.01'}</td>
        <td><b>${esc(it.gradegram)}</b></td>
        <td>${it.size}</td>
        <td style="text-align:right">${it.quantity}</td>
        <td style="text-align:right">${Number(it.kg_total || 0).toLocaleString('en-US', {minimumFractionDigits:2})}</td>
        <td style="text-align:right">${Number(it.price || 0).toFixed(2)}</td>
        <td>${esc(it.remark_combined || it.note) || '-'}</td>
      </tr>`;
    });

    html += '</tbody></table></div>';

    if (logs.length) {
      html += '<h4 style="margin-top:16px">📜 ประวัติการแก้ไข</h4>';
      html += '<div class="data-scroll" style="max-height:300px"><table class="data-table"><thead><tr>';
      html += '<th>วันที่</th><th>การกระทำ</th><th>รายการ</th><th>หมายเหตุ</th>';
      html += '</tr></thead><tbody>';
      logs.forEach(l => {
        html += `<tr>
          <td>${new Date(l.changed_at).toLocaleString('th-TH')}</td>
          <td>${esc(l.action)}</td>
          <td>${esc(l.field_name || '-')}</td>
          <td>${esc(l.note || '-')}</td>
        </tr>`;
      });
      html += '</tbody></table></div>';
    }

    html += `<div class="form-actions" style="margin-top:16px">
      <button onclick="openDeletedPOList()">◀ กลับไปประวัติ</button>
    </div>`;

    $('poDetailBody').innerHTML = html;
  } catch (e) {
    $('poDetailBody').innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
  }
}

// V.15.3: ตรวจรหัสผ่านของผู้ใช้ที่ล็อกอินอยู่ (ไม่กระทบ session ปัจจุบัน)
async function verifyOwnPassword(password) {
  const email = currentUser?.email || '';
  if (!email) return { ok: false, error: 'ไม่พบ email ผู้ใช้' };
  try {
    const tempClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    const { data, error } = await tempClient.auth.signInWithPassword({ email, password });
    if (error || !data?.user) return { ok: false, error: 'รหัสผ่านไม่ถูกต้อง' };
    try { await tempClient.auth.signOut(); } catch (e) { /* ignore */ }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'ตรวจรหัสผ่านไม่สำเร็จ: ' + e.message };
  }
}

async function deletePO(poId) {
  const po = poCache.find(p => p.id === poId);
  if (!po) return;

  let password = null;

  if (po.status === 'saved' || po.status === 'sent') {
    password = prompt(`🔒 PO นี้สถานะ ${po.status.toUpperCase()}\nกรุณาใส่รหัสผ่านของคุณเพื่อยืนยัน:`);
    if (!password) return;

    // V.15.3 FIX: ตรวจรหัสผ่านที่หน้าเว็บก่อน (ฟังก์ชัน delete_purchase_order ใน DB ไม่ได้ตรวจรหัสจริง)
    const v = await verifyOwnPassword(password);
    if (!v.ok) {
      alert('❌ ' + v.error + ' — ยกเลิกการลบ');
      return;
    }
  }

  const note = prompt('📝 หมายเหตุการลบ:');
  if (note === null) return;

  if (!confirm(`⚠️ ยืนยันลบ PO ${po.po_no}?\n\n(ไม่สามารถกู้คืนได้ — แต่ยอดจองจะถูกคืนกลับเป็น reserved)`)) return;

  try {
    let poItems = [];
    try {
      const { data: detail, error: detailErr } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poId });
      if (detailErr) throw detailErr;
      poItems = (detail.items || []).filter(it => it.status !== 'cancelled');
      console.log(`[Delete PO] พบ ${poItems.length} รายการใน PO ${po.po_no}`);
    } catch (e) {
      console.warn('[Delete PO] ดึงรายการ PO ไม่สำเร็จ:', e);
    }

    // V.15.3 FIX: ลบ PO ให้สำเร็จก่อน แล้วค่อยคืนยอดจอง
    // (เดิมคืนยอดก่อน ถ้ารหัสผิด/ลบไม่ผ่าน ยอดจองจะถูกคืนไปแล้วทั้งที่ PO ยังอยู่)
    const { data: delRes, error } = await supabase.rpc('delete_purchase_order', {
      p_po_id: poId,
      p_user_id: currentUser?.id,
      p_password: password,
      p_note: note
    });
    if (error) throw new Error(poRpcErrorText(error));
    if (delRes && delRes.success === false) throw new Error(delRes.error || 'ลบ PO ไม่สำเร็จ');

    // V.15.4: DB ฟังก์ชันใหม่คืนยอดจองให้แล้ว (reservation_returned) — ไม่ต้องคืนซ้ำที่หน้าเว็บ
    const dbReturned = !!(delRes && delRes.reservation_returned);

    let returnFailed = false;
    if (poItems.length > 0 && !dbReturned) {
      try {
        await returnReservationOnDeletePO(po.po_no, poItems);
      } catch (e) {
        returnFailed = true;
        console.warn('[Delete PO] คืนยอดจองไม่สำเร็จ:', e);
      }
    }

    alert(`✅ ลบ PO ${po.po_no} สำเร็จ\n` +
      (returnFailed
        ? '⚠️ แต่คืนยอดจองไม่สำเร็จ กรุณาตรวจหน้า Roll Reservations'
        : (dbReturned
            ? (delRes.restored_reservations > 0 ? `(คืนยอดจอง ${delRes.restored_reservations} รายการ)` : '')
            : (poItems.length > 0 ? `(คืนยอดจอง ${poItems.length} รายการ)` : ''))));

    await renderPOList();

    if (typeof loadReservations === 'function') {
      try { await loadReservations(); } catch (e) { console.warn(e); }
    }

    if (typeof loadAlertReservations === 'function') {
      try { await loadAlertReservations(); } catch (e) { console.warn(e); }
    }

  } catch (e) {
    console.error('deletePO error:', e);
    alert('❌ ' + e.message);
  }
}

async function onPOMonthChange() {
  const monthEl = $('poMonth');
  if (!monthEl) return;
  poSelectedMonth = monthEl.value;
  await loadPriceMaster();
  await renderPOList();
}

function cancelPOForm() {
  closeModal('modalPOForm');

  window._pendingPOs = null;
  window._pendingAlertData = null;
  window._isCreateMode = false;

  _editItemsRows = [];
  _editPOHeader = null;
  _editHeaderDirty = false;
  _editOriginalOrder = [];

  if (typeof loadPurchaseOrders === 'function') {
    loadPurchaseOrders();
  }
}

function closePOForm() {
  closeModal('modalPOForm');
  poEditingId = null;
  _editItemsRows = [];
  _editPOHeader = null;
  _editHeaderDirty = false;
  _editOriginalOrder = [];
  window._isCreateMode = false;
  renderPOList();
}

// ═══════════════════════════════════════════════════════════════
//  🎯 EXPORT PO TO EXCEL (แก้ไขบั๊ก flatpickrInstances แล้ว)
// ═══════════════════════════════════════════════════════════════
function exportPOToExcel() {
  if (!poCache || !poCache.length) {
    alert('ไม่มีข้อมูล PO');
    return;
  }

  let modal = document.getElementById('modalExportPO');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalExportPO';
    modal.className = 'modal-bg';
    modal.innerHTML = `
      <div class="modal" style="max-width:480px">
        <div class="modal-head">
          <h3>📤 Export Excel (Purchase Order)</h3>
          <button onclick="closeModal('modalExportPO')">ปิด</button>
        </div>
        <div class="form-grid" style="grid-template-columns:1fr">
          <label>📅 จากวันที่รับ (Receive Date)
            <input type="date" id="exportPoDateFrom">
          </label>
          <label>📅 ถึงวันที่รับ (Receive Date)
            <input type="date" id="exportPoDateTo">
          </label>
        </div>
        <div class="hint">เว้นว่างเพื่อ Export ทั้งหมดในเดือนที่เลือก</div>
        <div class="form-actions" style="margin-top:16px">
          <button onclick="closeModal('modalExportPO')">ยกเลิก</button>
          <button class="primary" onclick="runExportPOExcel()">📤 Export</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
  }

  const todayStr = getTodayISO();
  const tomorrow = new Date(todayStr);
  tomorrow.setDate(tomorrow.getDate() + 1);

  // ข้ามเฉพาะวันอาทิตย์ (วันเสาร์ใช้ได้)
  if (tomorrow.getDay() === 0) {
    tomorrow.setDate(tomorrow.getDate() + 1);
  }

  const defaultDateISO = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  
  // 🟢 ป้องกัน Error: ตรวจสอบว่ามี flatpickrInstances หรือไม่ก่อนเรียกใช้
  if (typeof flatpickrInstances !== 'undefined' && flatpickrInstances['exportPoDateFrom']) {
    flatpickrInstances['exportPoDateFrom'].setDate(defaultDateISO, false);
  } else {
    const fromEl = document.getElementById('exportPoDateFrom');
    if (fromEl) fromEl.value = defaultDateISO;
  }
  
  if (typeof flatpickrInstances !== 'undefined' && flatpickrInstances['exportPoDateTo']) {
    flatpickrInstances['exportPoDateTo'].setDate(defaultDateISO, false);
  } else {
    const toEl = document.getElementById('exportPoDateTo');
    if (toEl) toEl.value = defaultDateISO;
  }

  openModal('modalExportPO');
}

async function runExportPOExcel() {
  const fromDate = getISODateFromInput('exportPoDateFrom'); 
  const toDate = getISODateFromInput('exportPoDateTo');     

  closeModal('modalExportPO');

  const loadingEl = document.createElement('div');
  loadingEl.id = 'exportLoading';
  loadingEl.style.cssText = 'position:fixed;inset:0;background:rgba(255,255,255,0.85);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:18px;font-weight:bold;color:#1e40af;';
  loadingEl.innerHTML = `
    <div style="border: 4px solid #f3f3f3; border-top: 4px solid #3b82f6; border-radius: 50%; width: 40px; height: 40px; animation: spin 1s linear infinite; margin-bottom: 16px;"></div>
    <div>⏳ กำลังสร้างไฟล์ Excel...</div>
    <style>@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }</style>
  `;
  document.body.appendChild(loadingEl);

  try {
    const posWithItems = [];

    for (const po of poCache) {
      const { data, error } = await supabase.rpc('get_purchase_order_detail', { p_po_id: po.id });
      if (error) throw error;

      const items = (data.items || []).filter(it => it.status !== 'cancelled');
      const poReceiveDate = data.header.ref_receive ? String(data.header.ref_receive).slice(0, 10) : '';
      
      if (fromDate && poReceiveDate < fromDate) continue;
      if (toDate && poReceiveDate > toDate) continue;
      if (items.length === 0) continue;

      posWithItems.push({ po: data.header, items: items });
    }

    if (!posWithItems.length) {
      alert('ไม่มีรายการที่จะ export');
      return;
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('PO');

    worksheet.columns = [
      { width: 10 }, { width: 8 }, { width: 20 }, { width: 16 }, { width: 16 },
      { width: 10 }, { width: 12 }, { width: 5 }, { width: 12 }, { width: 10 }, { width: 30 }
    ];

    const headerRow = worksheet.addRow([
      'PC.', 'SUP.', 'วันที่รับเข้า', 'เลขที่ PO', 'Gradegram-Size',
      'Quantity', 'KG. รวม', 'BU', 'Department', 'Price', 'หมายเหตุ'
    ]);
    
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3B82F6' } }; 
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });

    let grandTotalQty = 0;
    let grandTotalKg = 0;
    let currentRowIndex = 2; 

    posWithItems.forEach((p) => {
      const startRow = currentRowIndex;

      poMergeView(p.items).forEach((it, itemIdx) => {
        grandTotalQty += Number(it.quantity) || 0;
        grandTotalKg += Number(it.kg_total) || 0;

        const price = Number(it.price) || 0;
        const custLabel = { normal: '', pump_f: 'ปั้ม F', pump_bt: 'ปั้ม BT', pump_ktp: 'ปั้ม KTP' }[it.customer_roll] || '';
        const qualLabel = { normal: '', nc: 'NC' }[it.quality_b] || '';
        const noteParts = [custLabel, qualLabel, it.note].filter(x => x && x.trim());
        const remarkCombined = noteParts.join(',');

        const isFirstRow = itemIdx === 0;

        const row = worksheet.addRow([
          it.pc_code || 'SDPC.01',
          p.po.sup_code || '',
          isFirstRow ? (p.po.ref_receive ? new Date(p.po.ref_receive) : '') : '', 
          isFirstRow ? p.po.po_no : '', 
          it.gradegram_size,
          Number(it.quantity) || 0,
          Number(it.kg_total) || 0,
          1,
          '13110',
          price,
          remarkCombined
        ]);

        row.eachCell((cell) => {
          cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
        });

        if (isFirstRow) {
          const dateCell = row.getCell(3);
          if (dateCell.value) dateCell.numFmt = 'yyyy-mm-dd hh:mm:ss';
        }
        
        row.getCell(10).numFmt = '0.00';
        currentRowIndex++;
      });

      const endRow = currentRowIndex - 1;

      const totalRow = worksheet.addRow([
        '', '', '', '', '', 
        { formula: `SUM(F${startRow}:F${endRow})` }, 
        { formula: `SUM(G${startRow}:G${endRow})` }, 
        '', '', '', ''
      ]);
      
      totalRow.eachCell((cell) => {
        cell.font = { bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } }; 
        cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
      });
      
      currentRowIndex++; 
    });

    const grandTotalRow = worksheet.addRow([
      'รวม', '', '', '', '', grandTotalQty, grandTotalKg, '', '', '', ''
    ]);
    grandTotalRow.eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCBD5E1' } }; 
      cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = window.URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    const month = poSelectedMonth || new Date().toISOString().slice(0, 7);
    a.download = `PO_${month}.xlsx`;
    a.click();
    
    window.URL.revokeObjectURL(url);
    alert(`✅ Export ${posWithItems.length} PO สำเร็จ`);

  } catch (e) {
    console.error('runExportPOExcel:', e);
    alert('❌ ' + e.message);
  } finally {
    const el = document.getElementById('exportLoading');
    if (el) el.remove();
  }
}

async function openAddPOItemsModal() {
  if (!poEditingId) {
    alert('ไม่พบ PO ที่กำลังแก้ไข');
    return;
  }

  try {
    const { data, error } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poEditingId });
    if (error) throw error;

    const header = data.header || {};
    const items = (data.items || []).filter(it => it.status !== 'cancelled');
    const remaining = 15 - items.length;

    if (remaining <= 0) {
      alert('⚠️ PO นี้มี 15 รายการแล้ว — ไม่สามารถเพิ่มได้');
      return;
    }

    _addItemsRows = [createEmptyAddRow()];

    renderAddPOItemsModal(header, items.length, remaining);

    openModal('modalAddPOItems');

  } catch (e) {
    alert('❌ ' + e.message);
  }
}

function createEmptyAddRow() {
  return {
    uid: `row_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    pc_code: 'SDPC.01',
    gradegram: '',
    size: '',
    quantity: '',
    price: 0,
    customer_roll: 'normal',
    quality_b: 'normal',
    note: ''
  };
}

function renderAddPOItemsModal(header, currentCount, remaining) {
  const titleEl = $('addPOItemsTitle');
  if (titleEl) titleEl.innerHTML = `➕ เพิ่มรายการ — ${esc(header.po_no)}`;

  const infoBar = $('addPOItemsInfo');
  if (infoBar) {
    infoBar.innerHTML = `
      <div>📦 มีอยู่ <b>${currentCount}</b> รายการ · เพิ่มได้อีก <b style="color:#dc2626">${remaining}</b> รายการ</div>
      <div>Sup: <b>${esc(header.sup_code)}</b> · วันที่รับ: <b>${fmtDateTH(header.ref_receive)}</b></div>
    `;
  }

  renderAddPOItemsTable();
}

function renderAddPOItemsTable() {
  const tbody = $('addPOItemsTbody');
  if (!tbody) return;

  const gradegramOptions = masterCache.map(m => normalizeGrade(m.grade) + m.gram);
  const uniqueGradegrams = [...new Set(gradegramOptions)].sort();

  let html = '';
  _addItemsRows.forEach((row, idx) => {
    const availableSizes = getAvailableSizesFor(row.gradegram);

    const autoPrice = row.gradegram 
      ? getPriceFromMaster(row.gradegram, row.customer_roll, row.quality_b) 
      : 0;

    const gradegramOpts = uniqueGradegrams.map(g => 
      `<option value="${esc(g)}" ${row.gradegram === g ? 'selected' : ''}>${esc(g)}</option>`
    ).join('');

    const sizeOpts = availableSizes.map(s => 
      `<option value="${s}" ${Number(row.size) === s ? 'selected' : ''}>${s}</option>`
    ).join('');

    const canRemove = _addItemsRows.length > 1;

    html += `<tr data-row-uid="${row.uid}">
      <td style="text-align:center">${idx + 1}</td>
      <td>
        <select onchange="onAddRowChange('${row.uid}', 'gradegram', this.value)" style="width:100%;max-width:120px">
          <option value="">-- เลือก --</option>
          ${gradegramOpts}
        </select>
      </td>
      <td>
        <select onchange="onAddRowChange('${row.uid}', 'size', this.value)" style="width:80px" ${!row.gradegram ? 'disabled' : ''}>
          <option value="">--</option>
          ${sizeOpts}
        </select>
      </td>
      <td>
        <input type="number" value="${row.quantity || ''}" min="1" step="1"
               onchange="onAddRowChange('${row.uid}', 'quantity', this.value)"
               style="width:70px;text-align:center">
      </td>
      <td style="text-align:right;color:#dc2626;font-weight:700">
        ${autoPrice > 0 ? autoPrice.toFixed(2) : '-'}
      </td>
      <td>
        <select onchange="onAddRowChange('${row.uid}', 'customer_roll', this.value)" style="width:100%">
          <option value="normal"   ${row.customer_roll === 'normal' ? 'selected' : ''}>ปกติ</option>
          <option value="pump_f"   ${row.customer_roll === 'pump_f' ? 'selected' : ''}>ปั้ม F</option>
          <option value="pump_bt"  ${row.customer_roll === 'pump_bt' ? 'selected' : ''}>ปั้ม BT</option>
          <option value="pump_ktp" ${row.customer_roll === 'pump_ktp' ? 'selected' : ''}>ปั้ม KTP</option>
        </select>
      </td>
      <td>
        <select onchange="onAddRowChange('${row.uid}', 'quality_b', this.value)" style="width:100%">
          <option value="normal" ${row.quality_b === 'normal' ? 'selected' : ''}>ปกติ</option>
          <option value="nc"     ${row.quality_b === 'nc' ? 'selected' : ''}>NC</option>
        </select>
      </td>
      <td>
        <input type="text" value="${esc(row.note || '')}" 
               onchange="onAddRowChange('${row.uid}', 'note', this.value)"
               style="width:100%;min-width:100px">
      </td>
      <td style="text-align:center">
        <button class="danger" onclick="removeAddRow('${row.uid}')" 
                ${!canRemove ? 'disabled title="ต้องมีอย่างน้อย 1 แถว"' : ''}
                style="padding:4px 8px">✕</button>
      </td>
    </tr>`;
  });

  tbody.innerHTML = html;

  const remaining = 15 - (getCurrentPOItemCount() + _addItemsRows.length);
  updateAddItemsRemaining(remaining);
}

function getAvailableSizesFor(gradegram) {
  if (!gradegram) return [];

  const targetNorm = normalizeGrade(gradegram);
  const targetRaw  = String(gradegram).toUpperCase();

  return [...new Set(
    masterCache
      .filter(m => {
        const mGrade = normalizeGrade(m.grade);
        const mGram  = String(m.gram);
        const mFull  = mGrade + mGram;
        return mFull === targetNorm || mFull === targetRaw;
      })
      .map(m => Number(m.size))
  )].sort((a, b) => a - b);
}

function getCurrentPOItemCount() {
  const tbody = document.querySelector('#poFormBody table tbody');
  if (!tbody) return 0;
  return tbody.querySelectorAll('tr[data-row-uid]').length;
}

function updateAddItemsRemaining(remaining) {
  const label = $('addPOItemsRemaining');
  if (label) {
    if (remaining <= 0) {
      label.innerHTML = '⚠️ <b>ครบ 15 รายการ</b> — ไม่สามารถเพิ่มได้';
      label.style.color = '#dc2626';
    } else {
      label.innerHTML = `สามารถเพิ่มได้อีก <b>${remaining}</b> รายการ`;
      label.style.color = '#475569';
    }
  }
}

function onAddRowChange(uid, field, value) {
  const row = _addItemsRows.find(r => r.uid === uid);
  if (!row) return;

  row[field] = value;

  if (field === 'gradegram') {
    row.size = '';
  }

  if (field === 'customer_roll' || field === 'quality_b' || field === 'gradegram' || field === 'size') {
    row.price = getPriceFromMaster(row.gradegram, row.customer_roll, row.quality_b);
  }

  renderAddPOItemsTable();
}

function removeAddRow(uid) {
  if (_addItemsRows.length <= 1) return;
  _addItemsRows = _addItemsRows.filter(r => r.uid !== uid);
  renderAddPOItemsTable();
}

function addEmptyRow() {
  const currentCount = getCurrentPOItemCount();
  const remaining = 15 - (currentCount + _addItemsRows.length);

  if (remaining <= 0) {
    alert('⚠️ ครบ 15 รายการแล้ว');
    return;
  }

  _addItemsRows.push(createEmptyAddRow());
  renderAddPOItemsTable();
}

function closeAddPOItemsModal() {
  closeModal('modalAddPOItems');
  _addItemsRows = [];
}

async function saveAddPOItems(btnEl) {
  if (!poEditingId) {
    alert('ไม่พบ PO ที่กำลังแก้ไข');
    return;
  }

  const validRows = _addItemsRows.filter(r => r.gradegram && r.size && r.quantity);

  if (!validRows.length) {
    alert('⚠️ กรุณากรอกรายการให้ครบอย่างน้อย 1 รายการ');
    return;
  }

  for (const row of validRows) {
    if (Number(row.quantity) <= 0) {
      alert(`⚠️ จำนวนต้อง > 0 (${row.gradegram} ${row.size})`);
      return;
    }
  }

  if (!confirmIfZeroPrice(validRows)) return;

  const btn = btnEl || document.getElementById('addPOItemsSaveBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'กำลังบันทึก...';
  }

  try {
    const itemsPayload = validRows.map(r => {
      const price = Number(r.price) || getPriceFromMaster(r.gradegram, r.customer_roll, r.quality_b);
      const kgTotal = calcKgTotal(r.gradegram, r.size, r.quantity);

      const custLabel = { normal: '', pump_f: 'ปั้ม F', pump_bt: 'ปั้ม BT', pump_ktp: 'ปั้ม KTP' }[r.customer_roll] || '';
      const qualLabel = { normal: '', nc: 'NC' }[r.quality_b] || '';
      const remarkParts = [custLabel, qualLabel, r.note].filter(x => x && String(x).trim());
      const remarkCombined = remarkParts.join(',');

      return {
        pc_code: r.pc_code || 'SDPC.01',
        gradegram: r.gradegram,
        size: Number(r.size),
        gradegram_size: `${r.gradegram}-${Number(r.size).toFixed(2)}`,
        quantity: Number(r.quantity),
        kg_total: kgTotal,
        price: price,
        customer_roll: r.customer_roll,
        quality_b: r.quality_b,
        note: r.note || '',
        remark_combined: remarkCombined,
        reservation_id: r.reservation_id || null
      };
    });

    const { data, error } = await supabase.rpc('add_po_items', {
      p_po_id: poEditingId,
      p_items: itemsPayload,
      p_user_id: currentUser?.id
    });
    if (error) throw error;

    if (!data || !data.success) {
      throw new Error(data?.error || 'เพิ่มรายการไม่สำเร็จ');
    }

    alert(`✅ เพิ่ม ${validRows.length} รายการสำเร็จ`);
    closeAddPOItemsModal();

    const { data: detail } = await supabase.rpc('get_purchase_order_detail', { p_po_id: poEditingId });
    if (detail) {
      const poMonth = getMonthFromDate(detail.header.ref_receive || detail.header.po_date);
      await loadPriceMasterForMonth(poMonth);
      renderPOFormContent(detail.header, detail.items);
    }

    await renderPOList();

  } catch (e) {
    console.error('saveAddPOItems:', e);
    alert('❌ ' + e.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '💾 บันทึก';
    }
  }
}


// ═══════════════════════════════════════════════════════════════
//  หักยอดจอง / คืนยอดจอง (ตาม Developer Guide ข้อ 6.1)
//   Save PO  → roll_reservations.status = 'completed'  (+ Audit Log 'complete' เขียนใน markPOSaved)
//   ลบ PO    → roll_reservations.status = 'reserved'   (+ ลบ Log 'complete' ของ PO นั้น แล้วบันทึก Log 'restore')
//  หน้า Roll Reservations คำนวณยอดจาก Log 'complete' จึงต้องลบ Log ตอนคืนยอด
// ═══════════════════════════════════════════════════════════════
async function deductReservationOnPO(poNo, items) {
  const ids = [...new Set((items || []).map(it => it.reservation_id).filter(Boolean))];
  if (!ids.length) return;
  const { error } = await supabase.from('roll_reservations').update({ status: 'completed' }).in('id', ids);
  if (error) throw error;
  console.log(`[deductReservationOnPO] ${poNo}: status=completed ${ids.length} รายการจอง`);
}

async function returnReservationOnDeletePO(poNo, items) {
  const rows = (items || []).filter(it => it.reservation_id);
  const ids = [...new Set(rows.map(it => it.reservation_id))];
  if (!ids.length) return;
  const { error } = await supabase.from('roll_reservations').update({ status: 'reserved' }).in('id', ids);
  if (error) throw error;
  // ลบ Log 'complete' ของ PO นี้ → ตารางจองจะคืนยอดกลับ
  const { error: delErr } = await supabase.from('roll_reservation_logs').delete()
    .eq('reference_po', poNo).eq('action_type', 'complete').in('reservation_id', ids);
  if (delErr) console.warn('[returnReservationOnDeletePO] ลบ Log complete ไม่สำเร็จ:', delErr);
  // Audit: restore (ไม่นับในตาราง เพราะตารางอ่านเฉพาะ 'complete')
  for (const it of rows) {
    const qty = Number(it.quantity) || 0; if (qty <= 0) continue;
    const { error: lErr } = await supabase.from('roll_reservation_logs').insert({
      reservation_id: it.reservation_id, action_type: 'restore', qty_change: Math.abs(qty),
      reference_po: poNo, reason: `คืนยอดจองจากการลบ PO ${poNo}`, created_by: (typeof currentUser !== 'undefined' && currentUser?.id) || null
    });
    if (lErr) console.warn('[returnReservationOnDeletePO] log restore:', lErr);
  }
  console.log(`[returnReservationOnDeletePO] ${poNo}: status=reserved ${ids.length} รายการจอง`);
}


// ═══════════════════════════════════════════════════════════════
//  🛠 ซ่อมย้อนหลัง: PO ที่เป็น Saved แต่ยังไม่ถูกตัดยอดจอง (Audit Log 'complete' ไม่มี)
//  วิธีใช้: เปิดหน้า Purchase Order → กด F12 → Console → พิมพ์  backfillPOReservationLogs()
//  ปลอดภัยเรียกซ้ำได้ (ข้ามรายการที่มี Log แล้ว) · ใส่เลข PO เพื่อซ่อมเฉพาะใบ เช่น backfillPOReservationLogs('PO226110097')
// ═══════════════════════════════════════════════════════════════
async function backfillPOReservationLogs(onlyPoNo) {
  const { data: pos, error } = await supabase.from('purchase_orders').select('id, po_no, status').eq('status', 'saved');
  if (error) { console.error(error); alert('❌ ' + error.message); return; }
  let added = 0, skipped = 0, checked = 0;
  for (const po of (pos || [])) {
    if (onlyPoNo && po.po_no !== onlyPoNo) continue;
    const { data: detail, error: dErr } = await supabase.rpc('get_purchase_order_detail', { p_po_id: po.id });
    if (dErr) { console.warn('detail fail', po.po_no, dErr); continue; }
    checked++;
    try { await deductReservationOnPO(po.po_no, (detail.items || []).filter(i => i.status !== 'cancelled')); } catch (e) { console.warn('status update fail', po.po_no, e); }
    const qtyByRes = new Map();
    for (const it of (detail.items || [])) {
      if (it.status === 'cancelled' || !it.reservation_id) continue;
      const q = Number(it.quantity) || 0; if (q <= 0) continue;
      qtyByRes.set(it.reservation_id, (qtyByRes.get(it.reservation_id) || 0) + q);
    }
    for (const [resId, qty] of qtyByRes) {
      const it = { reservation_id: resId, quantity: qty };
      const { data: ex } = await supabase.from('roll_reservation_logs').select('id')
        .eq('reservation_id', it.reservation_id).eq('reference_po', po.po_no).eq('action_type', 'complete').maybeSingle();
      if (ex) { skipped++; continue; }
      const { error: iErr } = await supabase.from('roll_reservation_logs').insert({
        reservation_id: it.reservation_id, action_type: 'complete', qty_change: -Math.abs(qty),
        reference_po: po.po_no, reason: `ตัดยอดเพื่อสร้าง PO ${po.po_no} (ซ่อมย้อนหลัง)`, created_by: (typeof currentUser !== 'undefined' && currentUser?.id) || null
      });
      if (iErr) console.warn('insert fail', po.po_no, iErr); else added++;
    }
  }
  const msg = `ตรวจ ${checked} PO · เพิ่ม Log ตัดยอด ${added} รายการ · มีอยู่แล้ว ${skipped}`;
  console.log('[backfill]', msg); alert('✅ ' + msg);
  if (typeof loadReservations === 'function') { try { await loadReservations(); } catch (e) {} }
}
window.backfillPOReservationLogs = backfillPOReservationLogs;
