// ==========================================
// usage-pivot.js - Roll Paper Usage
// Pivot รายเดือน / รายปี / Snapshot / Import / Drill-down
// Standalone: ไม่พึ่งพา forecast.js
//
// พึ่งพาจาก app.js:
// supabase, fetchAllRows, showToast, normalizeGrade,
// toISODate, currentUser, currentProfile
//
// พึ่งพา XLSX สำหรับ Import Excel
// ==========================================

// State เฉพาะของ Roll Paper Usage
const usagePivotState = {
    masterData: [],
    pivotData: null,
    pivotWidths: [],
    pivotMonth: '',
    pivotCustomer: 'ALL',
    pivotCustomers: [],
    pivotGradeFilter: 'ALL',
    _loadingPivot: false,
    _savingSnapshot: false
};

// เดือนปัจจุบัน
function usageCurrentMonthStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Escape HTML เฉพาะใน Usage Pivot
function usageEscHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, c =>
        ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c])
    );
}

function usageEscAttr(s) {
    return usageEscHtml(s);
}

// โหลด Master Data สำหรับคำนวณจำนวน Rolls
async function loadUsageMasterData() {
    const buildQuery = (cols) => () => supabase
        .from('paper_specs')
        .select(cols)
        .order('item_code', { ascending: true })
        .order('size', { ascending: true });

    let rows = null;

    try {
        rows = await fetchAllRows(
            buildQuery('grade, size, gram, item_code, std_weight_kg')
        );
    } catch (err) {
        console.warn(
            'loadUsageMasterData (with gram) error:',
            err?.message,
            '→ retry without gram'
        );

        try {
            rows = await fetchAllRows(
                buildQuery('grade, size, item_code, std_weight_kg')
            );
        } catch (err2) {
            console.error('loadUsageMasterData error:', err2);
        }
    }

    if (!rows || rows.length === 0) {
        console.warn('ไม่พบ Master Data จาก paper_specs');
        showToast('ไม่พบข้อมูล Master Data', 'err');
        return;
    }

    const seen = new Map();
    const unique = [];
    const conflicts = new Set();

    for (const item of rows) {
        const key = (
            item.item_code
                ? String(item.item_code)
                : `${item.grade || ''}|${item.gram || ''}|${item.size || ''}`
        ).toUpperCase().replace(/\s+/g, '');

        const exist = seen.get(key);

        if (!exist) {
            seen.set(key, item);
            unique.push(item);
        } else if (
            Number(exist.std_weight_kg) !== Number(item.std_weight_kg)
        ) {
            conflicts.add(item.item_code || `${item.grade}-${item.size}`);
        }
    }

    if (conflicts.size > 0) {
        const list = Array.from(conflicts).slice(0, 5).join(', ');

        console.warn(
            'paper_specs มีรายการซ้ำที่ std_weight_kg ไม่เท่ากัน:',
            Array.from(conflicts)
        );

        showToast(
            `Master มีรายการซ้ำที่น้ำหนักไม่เท่ากัน เช่น ${list}`,
            'warn',
            6000
        );
    }

    usagePivotState.masterData = unique;

    console.log(
        `โหลด Usage Master Data สำเร็จ: ${rows.length} แถว → ${unique.length} รายการ`
    );
}

// ==========================================
// 0. Date helpers
// ==========================================
function usageLastDayOfMonth(y, mo) {
    const last = new Date(y, mo, 0).getDate();
    return `${y}-${String(mo).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
}

// ฟังก์ชันหาเดือนล่าสุดที่มีข้อมูลใน Database
async function getLatestMonthWithData() {
    try {
        const { data, error } = await supabase
            .from('usage_records_raw')
            .select('usage_date')
            .not('sbjob_no', 'is', null).neq('sbjob_no', '')
            .order('usage_date', { ascending: false })
            .limit(1);

        if (error || !data || data.length === 0) {
            return usageCurrentMonthStr();
        }

        return data[0].usage_date.slice(0, 7);
    } catch (e) {
        console.warn('getLatestMonthWithData error:', e);
        return usageCurrentMonthStr();
    }
}

// ฟังก์ชันค้นหาลูกค้าใน Dropdown (ดึงจาก span เพื่อความแม่นยำ)
function filterCustomerList(searchText, mode) {
    const listId = mode === 'monthly' ? 'pivotCustomerList' : 'yearlyCustomerList';
    const list = document.getElementById(listId);
    if (!list) return;

    const text = String(searchText || '').toLowerCase().trim();
    const items = list.querySelectorAll('.item');

    items.forEach(item => {
        const span = item.querySelector('span');
        const labelText = span ? span.textContent.toLowerCase() : '';
        item.style.display = labelText.includes(text) ? 'flex' : 'none';
    });
}

// ==========================================
// 2. Usage Pivot & Snapshot
// ==========================================

async function initUsagePivotTab() {
    const monthInput = document.getElementById('pivot-month');
    if (monthInput && !monthInput.value) {
        const latestMonth = await getLatestMonthWithData();
        monthInput.value = latestMonth;
    }

    await loadUsageMasterData();
    pivotLiveInit();

    // ✅ โหลดตารางทันที (ไม่รอรายชื่อลูกค้าที่ดึงทั้งตารางจึงช้า) — รายชื่อลูกค้าโหลดคู่ขนานด้านล่าง
    renderSnapshotHistory();
    const _pivotFirstLoad = loadUsagePivot();

    // แสดงรายชื่อลูกค้าในหน้ารายเดือนเป็น Code (Name)
    const list = document.getElementById('pivotCustomerList');
    if (list && usagePivotState.pivotCustomers.length === 0) {
        try {
            const data = await fetchAllRows(() =>
                supabase.from('usage_records_raw').select('customer_code, customer_name')
            );

            const uniqueSet = new Set();
            (data || []).forEach(d => {
                const code = (d.customer_code || '').trim();
                const name = (d.customer_name || '').trim();

                let display = '';
                if (code && name) display = `${code} (${name})`;
                else if (code) display = code;
                else if (name) display = name;

                if (display) uniqueSet.add(display);
            });

            const unique = [...uniqueSet].sort();
            usagePivotState.pivotCustomers = unique;

            list.innerHTML = unique.map(c => `
                <label class="item" data-customer="${usageEscAttr(c)}">
                    <input type="checkbox" value="${usageEscAttr(c)}">
                    <span>${usageEscHtml(c)}</span>
                </label>
            `).join('');

            list.querySelectorAll('.item input[type="checkbox"]').forEach(cb => {
                cb.addEventListener('change', () => {
                    cb.closest('.item').classList.toggle('checked', cb.checked);
                    updatePivotCustomerLabel();
                });
            });
        } catch (e) {
            console.warn('load pivot customers error:', e);
        }
    }

    await _pivotFirstLoad;
}

// ===== helpers: Customer dropdown (monthly) =====
function getSelectedPivotCustomers() {
    const list = document.getElementById('pivotCustomerList');
    if (!list) return [];
    return [...list.querySelectorAll('.item input[type="checkbox"]:checked')]
        .map(cb => cb.value);
}

function updatePivotCustomerLabel() {
    const label = document.getElementById('pivotCustomerFilterLabel');
    if (!label) return;
    const sel = getSelectedPivotCustomers();
    if (sel.length === 0)      { label.textContent = 'ทั้งหมด'; label.style.color = '#1e293b'; }
    else if (sel.length === 1) { label.textContent = sel[0]; label.style.color = '#1e40af'; }
    else                       { label.textContent = `เลือก ${sel.length} ลูกค้า`; label.style.color = '#1e40af'; }
}

function selectAllPivotCustomers() {
    document.querySelectorAll('#pivotCustomerList .item input[type="checkbox"]')
        .forEach(cb => { cb.checked = true; cb.closest('.item').classList.add('checked'); });
    updatePivotCustomerLabel();
}
function clearAllPivotCustomers() {
    document.querySelectorAll('#pivotCustomerList .item input[type="checkbox"]')
        .forEach(cb => { cb.checked = false; cb.closest('.item').classList.remove('checked'); });
    updatePivotCustomerLabel();
}

document.addEventListener('click', (e) => {
    const btn = document.getElementById('pivotCustomerFilterBtn');
    const dd  = document.getElementById('pivotCustomerDropdown');
    const box = document.getElementById('pivotCustomerFilterBox');
    if (!btn || !dd || !box) return;
    if (btn.contains(e.target)) {
        e.stopPropagation();
        dd.classList.toggle('hidden');
        btn.classList.toggle('open');
    } else if (!box.contains(e.target)) {
        dd.classList.add('hidden');
        btn.classList.remove('open');
    }
});

// เรียก get_usage_agg ทีละ 1,000 แถวจนครบ (Supabase ตัดผลลัพธ์ที่ 1,000 แถวต่อครั้ง)
async function usageAggPaged(from, to, codes) {
    const out = [], PAGE = 1000;
    for (let off = 0; off < 200000; off += PAGE) {
        const r = await supabase.rpc('get_usage_agg', { p_from: from, p_to: to, p_customer_codes: codes }).range(off, off + PAGE - 1);
        if (r.error) throw r.error;
        const d = r.data || [];
        out.push(...d);
        if (d.length < PAGE) break;
    }
    return out;
}
window.usageAggPaged = usageAggPaged;

function findMasterForUsageRow(rowGrade, rowSize, rowItemCode) {
    const master = usagePivotState.masterData;
    const clean = (v) => String(v ?? '').replace(/[\s\-_]/g, '').toUpperCase();

    const rCode  = clean(rowItemCode);
    const rGrade = clean(rowGrade);
    const rSize  = Number(rowSize);

    if (rCode) {
        const hit = master.find(m => clean(m.item_code) === rCode);
        if (hit) return hit;
    }

    const composed = `${rGrade}${rSize}`;
    let hit = master.find(m => clean(m.item_code) === composed);
    if (hit) return hit;

    const gradeMatch = rGrade.match(/^([A-Z]+)(\d+)$/);
    if (gradeMatch) {
        const baseGrade = gradeMatch[1];
        const baseGram  = gradeMatch[2];

        hit = master.find(m => {
            if (Number(m.size) !== rSize) return false;
            const mGrade = clean(m.grade);
            const mGram  = String(Number(m.gram));
            return mGrade === baseGrade && mGram === baseGram;
        });
        if (hit) return hit;
    }

    hit = master.find(m => clean(m.grade) === rGrade && Number(m.size) === rSize);
    return hit || null;
}

function isFscGrade(grade) {
    return String(grade || '').toUpperCase().includes('F');
}

function pivotGradeMatches(grade, group) {
    const g = String(grade || '').trim().toUpperCase();
    if (!group || group === 'ALL') return true;
    if (group === 'FSC') return isFscGrade(g);
    return g.startsWith(group);
}

function renderUsagePivotTable() {
    const tbody = document.getElementById('pivot-tbody');
    const thead = document.getElementById('pivot-thead');
    const pivotData = usagePivotState.pivotData;
    if (!tbody || !thead || !pivotData) return;

    const group  = usagePivotState.pivotGradeFilter || 'ALL';
    const grades = Object.keys(pivotData)
        .filter(g => pivotGradeMatches(g, group))
        .sort();

    const widths = group === 'ALL'
        ? usagePivotState.pivotWidths
        : usagePivotState.pivotWidths.filter(w => grades.some(g => pivotData[g][w] !== undefined));

    let headerHtml = '<tr><th>Grade</th>';
    widths.forEach(w => headerHtml += `<th>${usageEscHtml(w)}</th>`);
    headerHtml += '<th>Grand Total</th></tr>';
    thead.innerHTML = headerHtml;

    let bodyHtml = '';
    if (grades.length === 0) {
        const msg = Object.keys(pivotData).length === 0
            ? 'ไม่มีข้อมูลในเดือนนี้'
            : `ไม่มีข้อมูลเกรดกลุ่ม ${usageEscHtml(group)} ในเดือนนี้`;
        bodyHtml = `<tr><td colspan="${widths.length + 2}" style="text-align:center;">${msg}</td></tr>`;
    } else {
        grades.forEach(grade => {
            const row = pivotData[grade];
            bodyHtml += `<tr><td><strong>${usageEscHtml(grade)}</strong></td>`;
            widths.forEach(w => {
                const val = row[w] || 0;
                const tipAttr = val > 0 ? `onclick="openMonthlyDrillDown('${usageEscAttr(grade)}', '${usageEscAttr(w)}')" class="clickable" data-tip="Gradegrams ${usageEscAttr(grade)} · Size ${usageEscAttr(w)}"` : '';
                bodyHtml += `<td ${tipAttr}>${val > 0 ? val.toFixed(2) : ''}</td>`;
            });
            bodyHtml += `<td style="background:#e6f2ff;font-weight:bold;">${row.total > 0 ? row.total.toFixed(2) : '0.00'}</td></tr>`;
        });
    }
    tbody.innerHTML = bodyHtml;
}

function filterPivotByGrade(gradeGroup, btnElement) {
    usagePivotState.pivotGradeFilter = gradeGroup;

    document.querySelectorAll('#pivot-sub-tabs .sub-tab').forEach(btn => {
        btn.classList.remove('active');
        btn.style.backgroundColor = '';
        btn.style.color = (btn.id === 'btn-tab-fsc') ? '#10b981' : '';
    });

    if (btnElement) {
        btnElement.classList.add('active');
        if (gradeGroup === 'FSC') {
            btnElement.style.backgroundColor = '#10b981';
            btnElement.style.color = '#ffffff';
        }
    }

    renderUsagePivotTable();
}

async function loadUsagePivot() {
    if (usagePivotState._loadingPivot) return;

    const btnLoad = document.querySelector('button[onclick="loadUsagePivot()"]')
                 || document.getElementById('btnLoadPivot');

    if (btnLoad && btnLoad.disabled) return;

    usagePivotState._loadingPivot = true;

    const originalBtnText = btnLoad ? btnLoad.innerHTML : '';
    if (btnLoad) {
        btnLoad.disabled = true;
        btnLoad.innerHTML = '⏳ กำลังโหลด...';
    }

    try {
        await _loadUsagePivotImpl();
    } finally {
        usagePivotState._loadingPivot = false;
        if (btnLoad) {
            btnLoad.disabled = false;
            btnLoad.innerHTML = originalBtnText || '🔍 โหลดข้อมูล Pivot';
        }
    }
}

// ดึงจาก Raw Data (คำนวณสด)
async function _loadUsagePivotImpl() {
    const month = document.getElementById('pivot-month')?.value;
    if (!month) return showToast('กรุณาเลือกเดือน', 'warn');

    const selectedCustomers = getSelectedPivotCustomers();
    const tbody = document.getElementById('pivot-tbody');
    const thead = document.getElementById('pivot-thead');

    if (!tbody || !thead) return;

    if (!usagePivotState._silent) { if (typeof softLoad === 'function' && tbody.rows.length) softLoad(tbody.closest('table') || tbody, ''); else tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;">กำลังโหลด...</td></tr>'; }

    const [y, mo] = month.split('-').map(Number);
    const firstDay = `${month}-01`;
    const lastDay  = usageLastDayOfMonth(y, mo);

    try {
        if (!usagePivotState.masterData || usagePivotState.masterData.length === 0) {
            await loadUsageMasterData();
        }

        if (!usagePivotState.masterData || usagePivotState.masterData.length === 0) {
            tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:red;">ไม่พบข้อมูล Master Data กรุณารีเฟรชหน้าเว็บ</td></tr>`;
            return showToast('ไม่พบ Master Data', 'err');
        }

        // ให้ฐานข้อมูลรวมยอดให้ (get_usage_agg) — เร็วกว่าดึงข้อมูลดิบทั้งเดือน · ถ้ายังไม่ได้รัน usage_live.sql จะใช้วิธีเดิม
        const custCodes = selectedCustomers.length > 0
            ? selectedCustomers.map(c => { const match = c.match(/^([^\(]+)/); return match ? match[1].trim() : c; })
            : null;
        let data = null;
        try {
            data = await usageAggPaged(firstDay, lastDay, custCodes);
        } catch (aggErr) {
            console.warn('get_usage_agg ใช้ไม่ได้ ใช้วิธีดึงข้อมูลดิบแทน:', aggErr && aggErr.message);
            data = await fetchAllRows(() => {
                let q = supabase
                    .from('usage_records_raw')
                    .select('grade, width, used_kgs, item_code, usage_date, customer_code, customer_name')
                    .eq('is_valid', true)
                    .not('sbjob_no', 'is', null).neq('sbjob_no', '')
                    .gte('usage_date', firstDay)
                    .lte('usage_date', lastDay);
                if (custCodes) q = q.in('customer_code', custCodes);
                return q;
            });
        }

        const pivotData = {};
        const allWidths = new Set();
        const missingMasterSet = new Set();

        (data || []).forEach(row => {
            const rowGrade    = String(row.grade || '').trim().toUpperCase();
            const rowSize     = Number(row.width);
            const rowItemCode = String(row.item_code || '').trim().toUpperCase();

            const masterItem = findMasterForUsageRow(rowGrade, rowSize, rowItemCode);

            let finalGrade = rowGrade;
            let rolls = null;

            if (!masterItem || !masterItem.std_weight_kg || Number(masterItem.std_weight_kg) <= 0) {
                console.warn('❌ หา Master ไม่เจอ:', row.grade, row.width, row.item_code);
                missingMasterSet.add(rowItemCode || `${rowGrade}-${rowSize}`);
            } else {
                rolls = Number(row.used_kgs) / Number(masterItem.std_weight_kg);

                if (masterItem.gram) {
                    finalGrade = `${masterItem.grade}${masterItem.gram}`;
                } else {
                    finalGrade = masterItem.grade;
                }
            }

            if (rolls !== null) {
                if (!pivotData[finalGrade]) pivotData[finalGrade] = { total: 0 };
                if (!pivotData[finalGrade][rowSize]) pivotData[finalGrade][rowSize] = 0;

                pivotData[finalGrade][rowSize] += rolls;
                pivotData[finalGrade].total     += rolls;

                allWidths.add(rowSize);
            }
        });

        const historyHeader = document.querySelector('#tab-usage-pivot h3');
        const alertBox = document.getElementById('pivot-missing-alert');

        if (historyHeader) {
            if (missingMasterSet.size > 0) {
                const missingList = Array.from(missingMasterSet).sort().map(usageEscHtml).join(', ');
                const alertHtml = `<div id="pivot-missing-alert" class="msg err" style="margin-bottom: 10px; border-left: 4px solid #dc2626; background: #fee2e2; color: #991b1b; padding: 10px; border-radius: 4px; font-size: 14px;">
                    ❌ <b>พบรายการที่ไม่มีใน Master Data (ไม่สามารถคำนวณได้):</b><br>
                    <span style="word-break: break-all;">${missingList}</span>
                </div>`;

                if (alertBox) {
                    alertBox.outerHTML = alertHtml;
                } else {
                    historyHeader.insertAdjacentHTML('beforebegin', alertHtml);
                }
            } else {
                if (alertBox) alertBox.remove();
            }
        }

        usagePivotState.pivotData     = pivotData;
        PIVOT_LIVE.lastOk = new Date(); PIVOT_LIVE.failed = false; pivotLiveRender();
        usagePivotState.pivotWidths   = Array.from(allWidths).sort((a, b) => a - b);
        usagePivotState.pivotMonth    = month;
        usagePivotState.pivotCustomer = selectedCustomers.length === 0 ? 'ALL' : selectedCustomers.join(',');

        renderUsagePivotTable();

        // อัปเดตข้อความหัวข้อบอกเดือน
        const monthLabel = document.getElementById('pivotCurrentMonthLabel');
        if (monthLabel) {
            const [yyyy, mm] = month.split('-');
            const thaiMonths = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
            const thaiYear = Number(yyyy) + 543;
            monthLabel.innerHTML = `ตารางแสดงผลการใช้งานม้วนกระดาษเดือน : <span style="color: var(--primary);">${thaiMonths[Number(mm) - 1]} ${thaiYear}</span>`;
        }

        if (usagePivotState._silent) { /* อัปเดตอัตโนมัติ: ไม่เด้งข้อความ */ }
        else if (missingMasterSet.size === 0) {
            showToast(`โหลด Pivot สำเร็จ (${Object.keys(pivotData).length} grade)`, 'ok');
        } else {
            showToast(`โหลด Pivot แล้ว แต่มี ${missingMasterSet.size} รายการที่ไม่มีใน Master`, 'warn');
        }

    } catch (err) {
        console.error(err);
        PIVOT_LIVE.failed = true; pivotLiveRender();
        if (usagePivotState._silent) return;   // อัปเดตอัตโนมัติล้มเหลว: คงตารางเดิมไว้ แจ้งที่ป้ายสถานะเท่านั้น
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center;color:red;">Error: ${usageEscHtml(err.message)}</td></tr>`;
        showToast('Error loading pivot', 'err');
    }
}

async function saveUsageSnapshot() {
    if (usagePivotState._savingSnapshot) return;
    usagePivotState._savingSnapshot = true;
    try {
        await _saveUsageSnapshotImpl();
    } finally {
        usagePivotState._savingSnapshot = false;
    }
}

// สรุปลูกค้าที่กรอง: แสดงฝั่งที่น้อยกว่า (เลือก หรือ ไม่ได้เลือก)
function usageCustomerSummary(selected) {
    const all = [...document.querySelectorAll('#pivotCustomerList .item input[type="checkbox"]')].map(cb => cb.value);
    if (!selected.length) return { text: 'ลูกค้าทั้งหมด (ALL)', stored: null, excluded: [] };
    const sel = new Set(selected);
    const excluded = all.filter(v => !sel.has(v));
    if (excluded.length && excluded.length < selected.length) {
        return {
            text: `เลือก ${selected.length} ราย · <span style="color:#b42318">ไม่ได้เลือก ${excluded.length} ราย:</span> ${excluded.map(usageEscHtml).join(', ')}`,
            stored: `ไม่ได้เลือก ${excluded.length} ราย (เลือกที่เหลือ ${selected.length} ราย): ` + excluded.join(', '),
            excluded
        };
    }
    return { text: `${selected.length} ราย: ${selected.map(usageEscHtml).join(', ')}`, stored: selected.join(', '), excluded };
}

// หน้าต่างยืนยันก่อนบันทึก Snapshot — แสดงตัวกรองที่เลือกไว้
function usageConfirmSnapshot(o) {
    return new Promise(resolve => {
        const [y, m] = String(o.month).split('-').map(Number);
        const mn = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
        const monthTxt = y && m ? `${mn[m - 1]} ${y + 543}` : o.month;
        const cust = usageCustomerSummary(o.selectedCustomers).text;
        const row = (k, v, hi) => `<div style="display:flex;gap:12px;padding:9px 0;border-bottom:1px solid #e2e8f0"><div style="width:150px;color:#64748b">${k}</div><div style="flex:1;font-weight:700;${hi ? 'color:#1d4fd8' : ''}">${v}</div></div>`;
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px';
        ov.innerHTML = `<div style="background:#fff;color:#14224d;border-radius:18px;width:520px;max-width:100%;box-shadow:0 20px 50px rgba(0,0,0,.35);overflow:hidden;font-size:15px">
            <div style="background:linear-gradient(120deg,#0b2a8a,#1d6cf0);color:#fff;padding:14px 20px;font-size:18px;font-weight:700">💾 ยืนยันการบันทึก Snapshot</div>
            <div style="padding:8px 20px 4px">
                ${row('เดือน', usageEscHtml(monthTxt))}
                ${row('ลูกค้าที่กรอง', `<div style="max-height:150px;overflow:auto;font-weight:600;line-height:1.5">${cust}</div>`)}
                ${row('บันทึกเป็นชุด', usageEscHtml(o.customerFilter), true)}
                ${row('เกรดแกรมที่บันทึก', `${o.gradeCount} เกรด: ${usageEscHtml(o.gradeList || '')}`)}
                ${row('Size ที่บันทึก', `${o.sizeCount} ไซส์: ${usageEscHtml(o.sizeList || '')}`)}
                ${row('ตัวกรองเกรดบนหน้าจอ', usageEscHtml(o.gradeFilter) + (o.gradeFilter !== 'ALL' ? ' <span style="color:#a86b00;font-weight:500">(ใช้แสดงผลเท่านั้น ไม่มีผลต่อการบันทึก)</span>' : ''))}
                ${row('จำนวนที่บันทึก', `${o.rows.toLocaleString()} รายการ · รวม ${o.rollTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })} ม้วน`)}
            </div>
            <div style="padding:6px 20px 0;color:#a86b00;font-size:13.5px">⚠ ถ้าเดือนและชุดลูกค้านี้เคยบันทึกไว้แล้ว จะถูกเขียนทับ</div>
            <div style="display:flex;gap:10px;justify-content:flex-end;padding:14px 20px 18px">
                <button type="button" id="_snCancel" style="padding:9px 20px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;font:inherit;cursor:pointer">ยกเลิก</button>
                <button type="button" id="_snOk" style="padding:9px 22px;border-radius:12px;border:0;background:#1d6cf0;color:#fff;font:inherit;font-weight:700;cursor:pointer">ยืนยันบันทึก</button>
            </div></div>`;
        const done = v => { ov.remove(); resolve(v); };
        ov.addEventListener('click', e => { if (e.target === ov) done(false); });
        document.body.appendChild(ov);
        ov.querySelector('#_snCancel').onclick = () => done(false);
        ov.querySelector('#_snOk').onclick = () => done(true);
        ov.querySelector('#_snOk').focus();
    });
}

// ดึงเดือนจาก input จริง (ไม่ใช้ usagePivotState.pivotMonth ที่อาจค้าง)
async function _saveUsageSnapshotImpl() {
    const month = document.getElementById('pivot-month')?.value;
    if (!month) return showToast('กรุณาเลือกเดือนก่อนบันทึก', 'warn');

    if (!usagePivotState.pivotData) {
        return showToast('กรุณากดโหลดข้อมูล Pivot ก่อนบันทึก', 'warn');
    }

    if (!document.querySelector('#pivotCustomerList .item input[type="checkbox"]')) return showToast('รายชื่อลูกค้ายังโหลดไม่เสร็จ รอสักครู่แล้วกดบันทึกใหม่', 'warn');
    const selectedCustomers = getSelectedPivotCustomers();
    let customerFilter = 'ALL';

    if (selectedCustomers.length === 1) {
        customerFilter = selectedCustomers[0];
    } else if (selectedCustomers.length > 1) {
        const isGeneral = confirm(`คุณเลือก ${selectedCustomers.length} ลูกค้า\n\nต้องการบันทึกเป็นยอดรวมของ "ลูกค้าทั่วไป" ใช่หรือไม่?`);

        if (isGeneral) {
            customerFilter = 'ลูกค้าทั่วไป';
        } else {
            let groupName = prompt('กรุณากรอกชื่อกลุ่ม (ภาษาอังกฤษหรือตัวเลข 5 ตัวอักษร):');
            if (!groupName) return showToast('ยกเลิกการบันทึก', 'warn');

            const regex = /^[A-Z0-9]{5}$/;
            if (!regex.test(groupName)) {
                return showToast('❌ ชื่อกลุ่มต้องเป็นภาษาอังกฤษหรือตัวเลข 5 ตัวอักษรเท่านั้น', 'err', 5000);
            }
            customerFilter = groupName;
        }
    } else {
        customerFilter = 'ALL';
    }

    let createdBy = 'Unknown';
    if (typeof currentProfile !== 'undefined' && currentProfile && currentProfile.full_name) {
        createdBy = currentProfile.full_name;
    } else if (typeof currentUser !== 'undefined' && currentUser && currentUser.email) {
        createdBy = currentUser.email;
    }

    const pivotData = usagePivotState.pivotData;
    const payloads = [];

    Object.keys(pivotData).forEach(grade => {
        const row = pivotData[grade];
        usagePivotState.pivotWidths.forEach(width => {
            const rolls = row[width] || 0;
            if (rolls > 0) {
                payloads.push({
                    snapshot_month: month,
                    customer_filter: customerFilter,
                    grade: grade,
                    width: Number(width),
                    total_rolls: rolls,
                    created_by: createdBy,
                    customer_list: usageCustomerSummary(selectedCustomers).stored
                });
            }
        });
    });

    if (payloads.length === 0) return showToast('ไม่มีข้อมูลให้บันทึก Snapshot', 'warn');

    // แสดงตัวกรองที่ใช้อยู่ให้ตรวจก่อนบันทึก
    const okSave = await usageConfirmSnapshot({
        month, selectedCustomers, customerFilter,
        gradeFilter: usagePivotState.pivotGradeFilter || 'ALL',
        gradeCount: Object.keys(pivotData).length,
        gradeList: Object.keys(pivotData).sort().join(', '),
        sizeCount: [...new Set(payloads.map(p => p.width))].length,
        sizeList: [...new Set(payloads.map(p => p.width))].sort((a, b) => a - b).join(', '),
        rollTotal: payloads.reduce((a, p) => a + (Number(p.total_rolls) || 0), 0),
        rows: payloads.length
    });
    if (!okSave) return showToast('ยกเลิกการบันทึก', 'warn');

    showToast(`กำลังบันทึก Snapshot เดือน ${month}...`, 'info');

    const { error: delErr } = await supabase.from('usage_snapshots')
        .delete()
        .eq('snapshot_month', month)
        .eq('customer_filter', customerFilter);

    if (delErr) {
        console.warn('ไม่สามารถลบ Snapshot เก่าได้:', delErr.message);
    }

    let { error } = await supabase.from('usage_snapshots').insert(payloads);
    if (error && /customer_list/.test(error.message || '')) {
        // ยังไม่ได้รัน usage_snapshots_customer_list.sql → บันทึกแบบไม่เก็บรายชื่อลูกค้า
        const plain = payloads.map(({ customer_list, ...rest }) => rest);
        ({ error } = await supabase.from('usage_snapshots').insert(plain));
        if (!error) showToast('บันทึกแล้ว แต่ยังไม่เก็บรายชื่อลูกค้า (ต้องรัน usage_snapshots_customer_list.sql)', 'warn', 7000);
    }

    if (error) {
        console.error(error);
        showToast('บันทึก Snapshot ไม่สำเร็จ: ' + error.message, 'err');
    } else {
        showToast(`บันทึก Snapshot เดือน ${month} สำเร็จ (${payloads.length} รายการ)`, 'ok');
        document.getElementById('pivot-stale-notice')?.remove();
        renderSnapshotHistory();
    }
}

// ==========================================
// 2.1 Snapshot History (มี Dropdown เลือกปี + ปุ่มยกเลิก + RPC fallback)
// ==========================================
async function renderSnapshotHistory(selectedYear = null) {
    const wrap = document.getElementById('snapshot-history-list');
    const yearSelect = document.getElementById('snapshotYearFilter');
    if (!wrap) return;

    if (yearSelect && yearSelect.options.length === 0) {
        const currentYear = new Date().getFullYear();
        for (let i = 0; i < 5; i++) {
            const y = currentYear - i;
            const opt = document.createElement('option');
            opt.value = y;
            opt.text = `ปี ${y + 543} (${y})`;
            yearSelect.appendChild(opt);
        }
        yearSelect.value = currentYear;
    }

    const yearToFetch = selectedYear || (yearSelect ? yearSelect.value : new Date().getFullYear());
    if (!yearToFetch) return;

    wrap.innerHTML = '<div style="text-align:center; padding: 10px; color: var(--text-muted);">กำลังโหลดประวัติ...</div>';

    try {
        let data = null;

        try {
            const rpcResult = await supabase.rpc('get_snapshot_history_summary', { p_year: String(yearToFetch) });
            if (rpcResult.error) throw rpcResult.error;
            data = rpcResult.data;
        } catch (e) {
            console.warn('RPC get_snapshot_history_summary ใช้ไม่ได้ → fallback:', e.message);
        }

        if (!data) {
            const yearPrefix = `${yearToFetch}-`;
            const { data: rawData, error: rawErr } = await supabase
                .from('usage_snapshots')
                .select('snapshot_month, customer_filter, total_rolls, created_by')
                .gte('snapshot_month', `${yearPrefix}01`)
                .lte('snapshot_month', `${yearPrefix}12`)
                .order('snapshot_month', { ascending: false });

            if (rawErr) throw rawErr;

            const groups = new Map();
            (rawData || []).forEach(row => {
                const key = `${row.snapshot_month}__${row.customer_filter}`;
                if (!groups.has(key)) {
                    groups.set(key, {
                        snapshot_month: row.snapshot_month,
                        customer_filter: row.customer_filter,
                        item_count: 0,
                        total_rolls: 0,
                        created_by: row.created_by || null,
                        created_at: null
                    });
                }
                const g = groups.get(key);
                g.item_count += 1;
                g.total_rolls += Number(row.total_rolls || 0);
                if (!g.created_by && row.created_by) g.created_by = row.created_by;
            });

            data = Array.from(groups.values());
        }

        if (!data || data.length === 0) {
            wrap.innerHTML = `<div style="text-align:center; padding: 20px; color: var(--text-muted);">ไม่พบประวัติการบันทึกในปี ${Number(yearToFetch)+543}</div>`;
            return;
        }

        let html = `<table class="data-table" style="width:100%">
            <thead>
                <tr>
                    <th>เดือน</th>
                    <th>ลูกค้า</th>
                    <th style="text-align:right">จำนวนรายการ</th>
                    <th style="text-align:right">รวม Rolls</th>
                    <th>บันทึกโดย</th>
                    <th style="text-align:center; width:150px;">จัดการ</th>
                </tr>
            </thead>
            <tbody>`;

        data.forEach(g => {
            const cfLabel = g.customer_filter === 'ALL'
                ? '<span style="color:#1e40af;font-weight:600;">ALL</span>'
                : usageEscHtml(g.customer_filter);

            const dateStr = g.created_at ? new Date(g.created_at).toLocaleString('th-TH') : '';

            html += `<tr>
                <td><strong>${usageEscHtml(g.snapshot_month)}</strong></td>
                <td>${cfLabel}</td>
                <td style="text-align:right">${g.item_count}</td>
                <td style="text-align:right;font-weight:600;">${Number(g.total_rolls).toFixed(2)}</td>
                <td style="font-size:12px; color:#64748b;">${usageEscHtml(g.created_by || '-')}${dateStr ? `<br><span style="font-size:10px;">${dateStr}</span>` : ''}</td>
                <td style="text-align:center; white-space:nowrap;">
                    <button type="button" class="btn-view-snapshot"
                        data-month="${usageEscAttr(g.snapshot_month)}"
                        data-customer="${usageEscAttr(g.customer_filter)}"
                        style="padding:4px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;cursor:pointer;margin-right:4px;">
                        👁 ดู
                    </button>
                    <button type="button" class="btn-delete-snapshot"
                        data-month="${usageEscAttr(g.snapshot_month)}"
                        data-customer="${usageEscAttr(g.customer_filter)}"
                        style="padding:4px 10px;border-radius:6px;border:1px solid #fca5a5;background:#fee2e2;color:#dc2626;cursor:pointer;">
                        ❌ ยกเลิก
                    </button>
                </td>
            </tr>`;
        });

        html += `</tbody></table>`;
        wrap.innerHTML = html;

        wrap.querySelectorAll('.btn-view-snapshot').forEach(btn => {
            btn.addEventListener('click', () => {
                viewSnapshotDetail(btn.dataset.month, btn.dataset.customer);
            });
        });

        wrap.querySelectorAll('.btn-delete-snapshot').forEach(btn => {
            btn.addEventListener('click', async () => {
                const month = btn.dataset.month;
                const customer = btn.dataset.customer;
                const confirmDelete = confirm(`⚠️ ต้องการยกเลิก (ลบ) Snapshot ของเดือน ${month} / ${customer} ใช่หรือไม่?`);

                if (confirmDelete) {
                    btn.disabled = true;
                    btn.textContent = '⏳...';
                    const { error } = await supabase.from('usage_snapshots')
                        .delete()
                        .eq('snapshot_month', month)
                        .eq('customer_filter', customer);

                    if (error) {
                        showToast('ลบไม่สำเร็จ: ' + error.message, 'err');
                        btn.disabled = false;
                        btn.textContent = '❌ ยกเลิก';
                    } else {
                        showToast('ลบ Snapshot สำเร็จ', 'ok');
                        renderSnapshotHistory(selectedYear);
                    }
                }
            });
        });

    } catch (err) {
        console.error('renderSnapshotHistory error:', err);
        wrap.innerHTML = `<div style="text-align:center; padding: 20px; color: red;">โหลดประวัติไม่สำเร็จ: ${usageEscHtml(err.message)}</div>`;
    }
}

async function viewSnapshotDetail(month, customer) {
    const modalBody = document.getElementById('snapshotViewBody');
    const modalTitle = document.getElementById('snapshotViewTitle');
    if (!modalBody) return;

    if (modalTitle) modalTitle.textContent = `รายละเอียด Snapshot — ${month} / ${customer}`;
    modalBody.innerHTML = '<div style="text-align:center; padding: 20px;">กำลังโหลด...</div>';

    const modal = document.getElementById('modalSnapshot');
    if (modal) modal.classList.add('show');

    try {
        const { data, error } = await supabase
            .from('usage_snapshots')
            .select('*')
            .eq('snapshot_month', month)
            .eq('customer_filter', customer)
            .order('grade', { ascending: true })
            .order('width', { ascending: true });

        if (error) throw error;

        if (!data || data.length === 0) {
            modalBody.innerHTML = '<div style="text-align:center; padding: 20px;">ไม่พบข้อมูล</div>';
            return;
        }

        const grades = [];
        const widths = new Set();
        const map = new Map();

        data.forEach(row => {
            const g = row.grade;
            const w = Number(row.width);
            widths.add(w);
            if (!map.has(g)) { map.set(g, {}); grades.push(g); }
            map.get(g)[w] = (map.get(g)[w] || 0) + Number(row.total_rolls);
        });

        const sortedWidths = Array.from(widths).sort((a, b) => a - b);
        grades.sort();

        // ───── ข้อมูลประวัติการบันทึก ─────
        const first = data[0] || {};
        const totalRolls = data.reduce((a, r) => a + (Number(r.total_rolls) || 0), 0);
        let savedAt = '-';
        if (first.created_at) {
            try { savedAt = new Date(first.created_at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' น.'; } catch (e) { savedAt = String(first.created_at); }
        }
        let custTxt;
        if (customer === 'ALL') custTxt = 'ลูกค้าทั้งหมด';
        else if (first.customer_list) custTxt = first.customer_list;
        else if (customer !== 'ALL' && !first.customer_list && (customer === 'ลูกค้าทั่วไป' || /^[A-Z0-9]{5}$/.test(customer))) {
            window._snapView = { month, customer, cells: {} };
            data.forEach(r => { const k = r.grade + '|' + Number(r.width); window._snapView.cells[k] = (window._snapView.cells[k] || 0) + Number(r.total_rolls); });
            custTxt = `<span style="color:#94a3b8">ไม่ได้บันทึกรายชื่อไว้ (บันทึกก่อนเพิ่มการเก็บรายชื่อ)</span>
                <div style="margin-top:6px"><button type="button" onclick="inferSnapshotCustomers()" style="padding:6px 14px;border-radius:10px;border:1px solid #1d6cf0;background:#fff;color:#1d4fd8;font-weight:700;cursor:pointer">🔎 หาลูกค้าจากข้อมูลย้อนหลัง</button></div><div id="snInferRes" style="margin-top:8px"></div>`;
        }
        else custTxt = usageEscHtml(customer);
        const [yy, mm] = String(month).split('-').map(Number);
        const mnames = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
        const cell = (k, v) => `<div style="background:#f1f6ff;border:1px solid #dbe6fb;border-radius:12px;padding:8px 12px;min-width:150px"><div style="font-size:12.5px;color:#64748b">${k}</div><div style="font-weight:700;font-size:15px">${v}</div></div>`;
        const infoBar = `<div style="display:flex;flex-wrap:wrap;gap:10px;margin:0 0 12px">
            ${cell('เดือน', usageEscHtml(yy && mm ? `${mnames[mm - 1]} ${yy + 543}` : month))}
            ${cell('ชุดลูกค้า', usageEscHtml(customer))}
            ${cell('บันทึกโดย', usageEscHtml(first.created_by || '-'))}
            ${cell('บันทึกเมื่อ', usageEscHtml(savedAt))}
            ${cell('จำนวน', `${data.length.toLocaleString()} รายการ · ${grades.length} เกรด`)}
            ${cell('รวม', `${totalRolls.toLocaleString(undefined, { maximumFractionDigits: 2 })} ม้วน`)}
            <div style="flex:1 1 100%;background:#fff8e1;border:1px solid #fde68a;border-radius:12px;padding:8px 12px"><span style="font-size:12.5px;color:#a86b00">ลูกค้าที่เลือกตอนบันทึก</span><div style="font-weight:700">${custTxt}</div></div>
            <div style="flex:1 1 100%;background:#f1f6ff;border:1px solid #dbe6fb;border-radius:12px;padding:8px 12px"><span style="font-size:12.5px;color:#64748b">เกรดแกรมที่บันทึก (${grades.length} เกรด)</span><div style="font-weight:700">${grades.map(usageEscHtml).join(', ')}</div></div>
            <div style="flex:1 1 100%;background:#f1f6ff;border:1px solid #dbe6fb;border-radius:12px;padding:8px 12px"><span style="font-size:12.5px;color:#64748b">Size ที่บันทึก (${sortedWidths.length} ไซส์)</span><div style="font-weight:700">${sortedWidths.join(', ')}</div></div>
        </div>`;

        let html = infoBar + '<table class="data-table" style="width:100%"><thead><tr><th>Grade</th>';
        sortedWidths.forEach(w => html += `<th style="text-align:right">${w}</th>`);
        html += '<th style="text-align:right">Total</th></tr></thead><tbody>';

        grades.forEach(g => {
            let total = 0;
            html += `<tr><td><strong>${usageEscHtml(g)}</strong></td>`;
            sortedWidths.forEach(w => {
                const v = map.get(g)[w] || 0;
                total += v;
                html += `<td style="text-align:right">${v > 0 ? v.toFixed(2) : ''}</td>`;
            });
            html += `<td style="text-align:right;font-weight:700;">${total.toFixed(2)}</td></tr>`;
        });

        html += '</tbody></table>';
        modalBody.innerHTML = html;

    } catch (err) {
        console.error('viewSnapshotDetail error:', err);
        modalBody.innerHTML = `<div style="text-align:center; padding: 20px; color: red;">${usageEscHtml(err.message)}</div>`;
    }
}


// ──────────────────────────────────────────────
// หาว่า Snapshot เก่า (ที่ไม่ได้เก็บรายชื่อ) ใช้ลูกค้ารายไหนรวมกัน
// วิธี: คำนวณยอดรายลูกค้าจากข้อมูลดิบของเดือนนั้น แล้วหาชุดลูกค้าที่รวมกันได้เท่ากับ Snapshot ทุกช่อง
// ──────────────────────────────────────────────
async function inferSnapshotCustomers() {
    const sv = window._snapView; const box = document.getElementById('snInferRes');
    if (!sv || !box) return;
    box.innerHTML = '<span style="color:#64748b">⏳ กำลังคำนวณจากข้อมูลย้อนหลัง...</span>';
    try {
        if (!usagePivotState.masterData || usagePivotState.masterData.length === 0) await loadUsageMasterData();
        const [y, mo] = sv.month.split('-').map(Number);
        const rows = await fetchAllRows(() => supabase.from('usage_records_raw')
            .select('grade, width, used_kgs, item_code, customer_code, customer_name')
            .eq('is_valid', true).not('sbjob_no', 'is', null).neq('sbjob_no', '')
            .gte('usage_date', `${sv.month}-01`).lte('usage_date', usageLastDayOfMonth(y, mo)));
        const per = new Map(); // code -> {label, cells}
        (rows || []).forEach(r => {
            const g = String(r.grade || '').trim().toUpperCase(), w = Number(r.width), ic = String(r.item_code || '').trim().toUpperCase();
            const m = findMasterForUsageRow(g, w, ic);
            if (!m || !m.std_weight_kg || Number(m.std_weight_kg) <= 0) return;
            const fg = m.gram ? `${m.grade}${m.gram}` : m.grade, key = fg + '|' + w;
            const code = String(r.customer_code || '').trim() || '(ไม่ระบุ)';
            if (!per.has(code)) per.set(code, { label: code + (r.customer_name ? ` (${String(r.customer_name).trim()})` : ''), cells: {} });
            const c = per.get(code); c.cells[key] = (c.cells[key] || 0) + Number(r.used_kgs) / Number(m.std_weight_kg);
        });
        const snap = sv.cells, EPS = 0.011;
        // ผู้สมัคร: ทุกช่องของลูกค้าต้องไม่เกินยอด Snapshot
        let cands = [...per.values()].filter(c => Object.keys(c.cells).every(k => (snap[k] || 0) + EPS >= c.cells[k]));
        const keys = Object.keys(snap).filter(k => snap[k] > 0);
        const total = {}; keys.forEach(k => total[k] = 0);
        // เรียงให้ DFS เร็ว: ลูกค้ายอดมากก่อน
        cands.forEach(c => c._sum = Object.values(c.cells).reduce((a, b) => a + b, 0));
        cands.sort((a, b) => b._sum - a._sum);
        const sols = []; let nodes = 0;
        const cur = {}; const chosen = [];
        const matches = () => keys.every(k => Math.abs((cur[k] || 0) - snap[k]) <= EPS);
        // ยอดคงเหลือที่ผู้สมัครที่เหลือจะเติมได้ (ตัดกิ่ง)
        const suffix = new Array(cands.length + 1).fill(null).map(() => ({}));
        for (let i = cands.length - 1; i >= 0; i--) { suffix[i] = { ...suffix[i + 1] }; Object.keys(cands[i].cells).forEach(k => suffix[i][k] = (suffix[i][k] || 0) + cands[i].cells[k]); }
        (function dfs(i) {
            if (sols.length >= 2 || nodes++ > 300000) return;
            if (!keys.every(k => (cur[k] || 0) + (suffix[i][k] || 0) + EPS >= snap[k])) return; // เหลือไม่พอเติม
            if (i === cands.length) { if (matches()) sols.push(chosen.slice()); return; }
            const c = cands[i];
            if (Object.keys(c.cells).every(k => (cur[k] || 0) + c.cells[k] <= (snap[k] || 0) + EPS)) {
                Object.keys(c.cells).forEach(k => cur[k] = (cur[k] || 0) + c.cells[k]); chosen.push(c);
                dfs(i + 1);
                chosen.pop(); Object.keys(c.cells).forEach(k => cur[k] -= c.cells[k]);
            }
            dfs(i + 1);
        })(0);
        const row = a => a.map(c => usageEscHtml(c.label)).join(', ');
        if (sols.length === 1) {
            box.innerHTML = `<div style="background:#dcfce7;border:1px solid #86efac;border-radius:10px;padding:8px 12px"><b style="color:#15803d">✅ พบชุดลูกค้าที่รวมกันได้เท่ากับ Snapshot ทุกช่อง (${sols[0].length} ราย)</b><div style="margin-top:4px;font-weight:700">${row(sols[0])}</div>
              <div style="margin-top:8px"><button type="button" id="snInferSave" style="padding:6px 14px;border-radius:10px;border:0;background:#15803d;color:#fff;font-weight:700;cursor:pointer">💾 บันทึกรายชื่อนี้ไว้กับ Snapshot</button> <span style="font-size:12.5px;color:#64748b">คำนวณจากข้อมูลปัจจุบัน ถ้าเคยแก้ข้อมูลหลังบันทึก ผลอาจต่างได้</span></div></div>`;
            const names = sols[0].map(c => c.label).join(', ');
            document.getElementById('snInferSave').onclick = async () => {
                const { error } = await supabase.from('usage_snapshots').update({ customer_list: names }).eq('snapshot_month', sv.month).eq('customer_filter', sv.customer);
                if (error) return showToast('บันทึกรายชื่อไม่สำเร็จ: ' + error.message + ' (ต้องรัน usage_snapshots_customer_list.sql และอนุญาต update)', 'err', 7000);
                showToast('บันทึกรายชื่อลูกค้าให้ Snapshot นี้แล้ว', 'ok'); viewSnapshotDetail(sv.month, sv.customer);
            };
        } else if (sols.length > 1) {
            box.innerHTML = `<div style="background:#fff8e1;border:1px solid #fde68a;border-radius:10px;padding:8px 12px"><b style="color:#a86b00">พบหลายชุดที่เป็นไปได้ — ระบุไม่ได้แน่ชัด</b><div style="margin-top:4px">ชุดที่ 1: ${row(sols[0])}</div><div>ชุดที่ 2: ${row(sols[1])}</div></div>`;
        } else {
            box.innerHTML = `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:8px 12px"><b style="color:#b91c1c">หาชุดลูกค้าที่ตรงกับ Snapshot ไม่ได้</b><div style="margin-top:4px;color:#64748b">อาจเพราะข้อมูลดิบของเดือนนี้ถูก Import ใหม่/แก้ไขหลังบันทึก หรือ Master Data เปลี่ยน</div>${cands.length ? `<div style="margin-top:4px">ลูกค้าที่ยอดไม่เกิน Snapshot (${cands.length} ราย): ${row(cands.slice(0, 15))}${cands.length > 15 ? ' …' : ''}</div>` : ''}</div>`;
        }
    } catch (e) {
        console.error('inferSnapshotCustomers', e);
        box.innerHTML = `<span style="color:red">คำนวณไม่สำเร็จ: ${usageEscHtml(e.message || e)}</span>`;
    }
}

// ==========================================
// แจ้งเตือนหลัง Import: ผลสรุปรายปี/Forecast ยังเป็นค่าเดิมจนกว่าจะกด "บันทึก"
// ==========================================
function showSnapshotStaleNotice(months) {
    try {
        const old = document.getElementById('pivot-stale-notice');
        if (old) old.remove();

        const monthText = (months || []).map(m => (typeof thaiMonthShort === 'function' ? thaiMonthShort(m) : m)).join(', ');
        const html = `<div id="pivot-stale-notice" class="msg ok" style="margin:10px 0;border-left:4px solid #1677ff;display:flex;gap:10px;align-items:flex-start;justify-content:space-between">
            <div><b>Import เดือน ${usageEscHtml(monthText)} สำเร็จแล้ว</b><br>
            ผลสรุปรายปีและหน้าประมาณการใช้ข้อมูลใหม่นี้ทันที (ไม่ต้องกดบันทึก) — ประมาณการที่ยังเป็นร่างให้กด "อัปเดตข้อมูล" อีกครั้ง</div>
            <button type="button" onclick="document.getElementById('pivot-stale-notice')?.remove()" style="flex:none">ปิด</button>
        </div>`;

        const host = document.getElementById('pivot-monthly-container') || document.getElementById('tab-usage-pivot');
        if (host) host.insertAdjacentHTML('afterbegin', html);

        showToast('Import แล้ว — ผลสรุปรายปีและ Forecast ยังเป็นค่าเดิม กด โหลดข้อมูล Pivot แล้ว บันทึก เพื่ออัปเดต', 'warn', 10000);
    } catch (e) {
        console.warn('showSnapshotStaleNotice:', e);
    }
}

// ==========================================
// 3. Import Excel (Usage Pivot)
// ==========================================
async function handleUsageImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            showToast('กำลังอ่านไฟล์ Excel...', 'info');
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
            const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

            if (rows.length === 0) return showToast('ไม่พบข้อมูลในไฟล์ Excel', 'warn');

            const sbjobCounts = {};
            let missingJobNoCount = 0;

            rows.forEach(row => {
                const jobNo = String(row['sbjob_no'] || row['SBJOB_NO'] || row['job_no'] || '').trim();
                if (!jobNo) {
                    missingJobNoCount++;
                } else {
                    sbjobCounts[jobNo] = (sbjobCounts[jobNo] || 0) + 1;
                }
            });

            const invalidJobs = Object.keys(sbjobCounts).filter(jobNo => sbjobCounts[jobNo] > 6);

            if (missingJobNoCount > 0) {
                return showToast(`❌ ไฟล์มีปัญหา: พบ ${missingJobNoCount} แถวที่ไม่มี sbjob_no`, 'err', 5000);
            }

            if (invalidJobs.length > 0) {
                const exampleJobs = invalidJobs.slice(0, 3).join(', ');
                const moreText = invalidJobs.length > 3 ? ' และอื่นๆ' : '';
                return showToast(`❌ บล็อกการ Import: พบ ${invalidJobs.length} sbjob_no ที่มีแถวเกิน 6 แถว (เช่น ${exampleJobs}${moreText})`, 'err', 6000);
            }

            const uniqueJobsCount = Object.keys(sbjobCounts).length;
            showToast(`✅ ไฟล์ปกติ: พบ ${rows.length} แถว (มี ${uniqueJobsCount} sbjob_no) กำลังเตรียมบันทึก...`, 'info', 4000);

            if (!usagePivotState.masterData || usagePivotState.masterData.length === 0) {
                await loadUsageMasterData();
            }

            const batchId = crypto.randomUUID();
            const importData = [];
            const monthsToDelete = new Set();

            // Size (นิ้ว) ให้เว็บคำนวณจาก www (ความกว้างงาน มม.) ตามตาราง JOB_MM_TABLE (app.js)
            // ถ้าไฟล์ไม่มีคอลัมน์ www จะใช้คอลัมน์ Size ในไฟล์เหมือนเดิม
            if (typeof ensureSizeMap === 'function') { try { await ensureSizeMap(); } catch (e) { /* ใช้ค่าในโค้ด */ } }
            const wwwUnknown = new Map(), wwwUnknownKeep = new Map(), sizeMismatch = [];
            let wwwUsed = 0;
            rows.forEach(row => {
                const www = parseFloat(row['www'] || row['WWW'] || row['Www'] || 0) || 0;
                const fileSize = parseFloat(row['Size'] || row['size'] || row['Width'] || row['width'] || 0) || 0;
                if (!www) return;
                const inch = (typeof jobMmToInch === 'function') ? jobMmToInch(www) : 0;
                if (inch) {
                    wwwUsed++;
                    if (fileSize && fileSize !== inch && sizeMismatch.length < 2000) sizeMismatch.push({ job: String(row['sbjob_no'] || '').trim(), www, fileSize, inch });
                    row.__sizeFromWww = inch;
                } else if (!fileSize) {
                    wwwUnknown.set(www, (wwwUnknown.get(www) || 0) + 1);
                } else {
                    wwwUnknownKeep.set(www, (wwwUnknownKeep.get(www) || 0) + 1);
                }
            });
            const fmtUnknown = (m) => [...m.entries()].sort((a, b) => a[0] - b[0]).slice(0, 20).map(([w, n]) => `  • www ${w} มม.  (${n} แถว)`).join('\n') + (m.size > 20 ? `\n  … และอื่นๆ อีก ${m.size - 20} ขนาด` : '');
            if (wwwUnknown.size) {
                showToast('❌ บล็อกการ Import: มีขนาดงานที่ไม่อยู่ในมาสเตอร์', 'err', 8000);
                if (typeof pushNotification === 'function') {
                    const ws = [...wwwUnknown.keys()].sort((a, b) => a - b);
                    pushNotification({ kind: 'import', severity: 'action', audience: 'admin', title: 'ขนาดงานไม่อยู่ในมาสเตอร์',
                        detail: 'www ' + ws.slice(0, 6).join(', ') + (ws.length > 6 ? ' และอื่นๆ' : '') + ' มม. ทำให้ Import ผลผลิตถูกบล็อก',
                        link_tab: 'settings', link_sec: 'accMaster', link_label: 'ไปเพิ่มในตารางขนาด',
                        dedupe_key: 'size_unknown:' + ws.join(',') + ':' + new Date().toISOString().slice(0, 10) });
                }
                alert(`❌ ไม่สามารถ Import ได้ — พบขนาดงาน (www) ที่ไม่มีในตารางขนาดของมาสเตอร์ ${wwwUnknown.size} ขนาด\n\n${fmtUnknown(wwwUnknown)}\n\nวิธีแก้: ไปที่ ตั้งค่า > Data Master > ตารางขนาด > ตารางขนาดงาน เพิ่มขนาดเหล่านี้ แล้วกดบันทึก จากนั้น Import ใหม่\n(ยังไม่มีข้อมูลถูกเปลี่ยนแปลง)`);
                return;
            }
            if (wwwUnknownKeep.size && typeof pushNotification === 'function') {
                const wk = [...wwwUnknownKeep.keys()].sort((a, b) => a - b);
                pushNotification({ kind: 'import', severity: 'info', audience: 'admin', title: 'พบขนาดงานที่ไม่มีในมาสเตอร์',
                    detail: 'www ' + wk.slice(0, 6).join(', ') + (wk.length > 6 ? ' และอื่นๆ' : '') + ' มม. (ใช้ Size ในไฟล์แทน)',
                    link_tab: 'settings', link_sec: 'accMaster', link_label: 'ไปเพิ่มในตารางขนาด',
                    dedupe_key: 'size_unknown_keep:' + wk.join(',') + ':' + new Date().toISOString().slice(0, 10) });
            }
            if (wwwUnknownKeep.size) {
                if (!confirm(`⚠️ พบขนาดงาน (www) ที่ไม่มีในมาสเตอร์ ${wwwUnknownKeep.size} ขนาด\n\n${fmtUnknown(wwwUnknownKeep)}\n\nแถวเหล่านี้จะใช้ค่า Size (นิ้ว) ที่อยู่ในไฟล์แทน\nแนะนำให้เพิ่มขนาดเหล่านี้ในตารางขนาดของมาสเตอร์\n\nกด OK เพื่อ Import ต่อ / Cancel เพื่อยกเลิก`)) return showToast('ยกเลิกการ Import', 'warn');
            }
            if (sizeMismatch.length) {
                const ex = sizeMismatch.slice(0, 5).map(m => `${m.job || '-'}: www ${m.www} → ${m.inch}" (ไฟล์ใส่ ${m.fileSize}")`).join('\n');
                if (!confirm(`พบ ${sizeMismatch.length} แถวที่ Size ในไฟล์ไม่ตรงกับ www\nระบบจะใช้ค่าที่คำนวณจาก www\n\nตัวอย่าง:\n${ex}\n\nกด OK เพื่อ Import ต่อ / Cancel เพื่อยกเลิก`)) return showToast('ยกเลิกการ Import', 'warn');
            }
            if (wwwUsed) showToast(`คำนวณ Size จาก www แล้ว ${wwwUsed} แถว`, 'info', 3000);

            rows.forEach(row => {
                const rawDate  = row['prod_date'] || row['doc_date'] || row['Date'] || row['usage_date'];
                const rawWidth = row.__sizeFromWww || row['Size'] || row['size'] || row['Width'] || row['width'];
                const rawKgs   = row['used_kgs'] || row['kgs'] || row['Kgs'];
                const rawGrade = row['grade'] || row['Grade'];
                const customerCode = row['customer_code'] || row['Customer'] || '';
                const customerName = row['customer_name'] || '';
                const jobNo    = String(row['sbjob_no'] || row['SBJOB_NO'] || row['job_no'] || '').trim();

                const width = parseFloat(rawWidth) || 0;
                const www   = parseFloat(row['www'] || row['WWW'] || row['Www'] || 0) || 0;
                const kgs   = parseFloat(rawKgs) || 0;
                const grade = typeof normalizeGrade === 'function' ? normalizeGrade(rawGrade || '') : String(rawGrade || '').toUpperCase();
                const dateISO = typeof toISODate === 'function' ? toISODate(rawDate) : rawDate;

                if (dateISO && dateISO.length >= 7) {
                    monthsToDelete.add(dateISO.slice(0, 7));
                }

                const item = findMasterForUsageRow(String(grade || '').trim().toUpperCase(), width, '');

                importData.push({
                    usage_date: dateISO,
                    doc_date:   dateISO,
                    sbjob_no:   jobNo,
                    grade:      grade,
                    width:      width,
                    www:        www || null,
                    used_kgs:   kgs,
                    kgs:        kgs,
                    roll_for_customer: customerCode || customerName, // เก็บไว้เพื่อ backward compat
                    customer_code: customerCode,
                    customer_name: customerName,
                    item_code:  item ? (item.item_code || '') : '',
                    is_valid:   true,
                    import_batch_id: batchId,
                    created_by: (typeof currentUser !== 'undefined' && currentUser?.id) || null
                });
            });

            const validData = importData.filter(d => d.usage_date && d.grade && d.width > 0);
            if (validData.length === 0) return showToast('ไม่พบข้อมูลที่ถูกต้อง', 'warn');

            // Import ผ่านฟังก์ชันฐานข้อมูล import_usage_production (ธุรกรรมเดียว)
            // ลบผลผลิตเก่าของเดือนในไฟล์ + ใส่ใหม่ ถ้าพังกลางทางระบบย้อนกลับทั้งหมด ข้อมูลเดิมยังอยู่ครบ
            // (ต้องรัน import_usage_production.sql ใน Supabase ก่อน)
            showToast(`กำลังบันทึก ${validData.length} รายการ...`, 'info');

            const payload = validData.map(d => ({
                usage_date: d.usage_date, sbjob_no: d.sbjob_no, grade: d.grade,
                www: d.www, width: d.width, kgs: d.kgs,
                customer_code: d.customer_code, customer_name: d.customer_name, item_code: d.item_code
            }));
            const { data: res, error: rpcErr } = await supabase.rpc('import_usage_production', {
                p_rows: payload,
                p_created_by: (typeof currentUser !== 'undefined' && currentUser?.id) || null
            });
            if (rpcErr) {
                console.error('import_usage_production:', rpcErr);
                const notFound = rpcErr.code === 'PGRST202' || /Could not find the function|does not exist/i.test(rpcErr.message || '');
                showToast('❌ Import ไม่สำเร็จ — ข้อมูลเดิมยังอยู่ครบ', 'err', 8000);
                alert(notFound
                    ? 'ยังไม่ได้ติดตั้งฟังก์ชัน import_usage_production ในฐานข้อมูล\n\nให้รันไฟล์ import_usage_production.sql ใน Supabase (SQL Editor) ก่อน แล้วลอง Import ใหม่'
                    : `Import ไม่สำเร็จ ระบบไม่ได้เปลี่ยนแปลงข้อมูลเดิม\n\nสาเหตุ: ${rpcErr.message}`);
                return;
            }
            const ok = (res && res.inserted) || 0;
            if (res && res.months) { res.months.split(',').forEach(m => monthsToDelete.add(m)); }

            showToast(`Import สำเร็จ ${ok} รายการ`, 'ok');
            showSnapshotStaleNotice([...monthsToDelete].sort());

            const fileInput = document.getElementById('pivot-file-upload');
            if (fileInput) fileInput.value = '';

            loadUsagePivot();

        } catch (err) {
            console.error(err);
            showToast('เกิดข้อผิดพลาด: ' + err.message, 'err');
        }
    };
    reader.readAsArrayBuffer(file);
}

// ==========================================
// 5. Pivot รายปี
// ==========================================

let yearlyPivotCustomers = [];
let yearlyPivotDataCache = null;
let yearlyPivotSizesCache = [];

function switchPivotMode(mode) {
    const btnMonthly = document.getElementById('btn-mode-monthly');
    const btnYearly = document.getElementById('btn-mode-yearly');
    const containerMonthly = document.getElementById('pivot-monthly-container');
    const containerYearly = document.getElementById('pivot-yearly-container');

    if (mode === 'monthly') {
        btnMonthly.classList.add('primary');
        btnYearly.classList.remove('primary');
        containerMonthly.classList.remove('hidden');
        containerYearly.classList.add('hidden');

        loadUsagePivot();

    } else {
        btnYearly.classList.add('primary');
        btnMonthly.classList.remove('primary');
        containerYearly.classList.remove('hidden');
        containerMonthly.classList.add('hidden');

        initYearlyPivot();
        if (yearlyPivotDataCache) {
            renderYearlyPivotTable('CA');
        } else {
            loadYearlyPivot();
        }
    }
}

async function initYearlyPivot() {
    const yearSelect = document.getElementById('yearly-pivot-year');
    if (yearSelect && yearSelect.options.length === 0) {
        const currentYear = new Date().getFullYear() + 543;
        for (let i = 0; i < 3; i++) {
            const opt = document.createElement('option');
            opt.value = currentYear - i - 543;
            opt.text = `ปี ${currentYear - i}`;
            yearSelect.appendChild(opt);
        }
    }

    if (yearlyPivotCustomers.length === 0) {
        await loadYearlyCustomers();
    }
}

// แสดงรายชื่อลูกค้าเป็น Code (Name)
async function loadYearlyCustomers() {
    try {
        const data = await fetchAllRows(() =>
            supabase.from('usage_records_raw').select('customer_code, customer_name')
        );

        const uniqueSet = new Set();
        (data || []).forEach(d => {
            const code = (d.customer_code || '').trim();
            const name = (d.customer_name || '').trim();

            let display = '';
            if (code && name) display = `${code} (${name})`;
            else if (code) display = code;
            else if (name) display = name;

            if (display) uniqueSet.add(display);
        });

        const unique = [...uniqueSet].sort();
        yearlyPivotCustomers = unique;

        const list = document.getElementById('yearlyCustomerList');
        if (!list) return;
        list.innerHTML = unique.map(c => `
            <label class="item" data-customer="${usageEscAttr(c)}">
                <input type="checkbox" value="${usageEscAttr(c)}">
                <span>${usageEscHtml(c)}</span>
            </label>
        `).join('');

        list.querySelectorAll('.item input[type="checkbox"]').forEach(cb => {
            cb.addEventListener('change', () => {
                cb.closest('.item').classList.toggle('checked', cb.checked);
                updateYearlyCustomerLabel();
            });
        });
    } catch (e) {
        console.warn('load yearly customers error:', e);
    }
}

function toggleYearlyCustomerDropdown(e) {
    e.stopPropagation();
    const dd = document.getElementById('yearlyCustomerDropdown');
    const btn = document.getElementById('yearlyCustomerFilterBtn');
    dd.classList.toggle('hidden');
    btn.classList.toggle('open');
}

function updateYearlyCustomerLabel() {
    const label = document.getElementById('yearlyCustomerFilterLabel');
    if (!label) return;
    const sel = document.querySelectorAll('#yearlyCustomerList input:checked');
    if (sel.length === 0) label.textContent = 'ลูกค้า: ทั้งหมด';
    else if (sel.length === 1) label.textContent = `ลูกค้า: ${sel[0].value}`;
    else label.textContent = `ลูกค้า: เลือก ${sel.length} ราย`;
}

function selectAllYearlyCustomers() {
    document.querySelectorAll('#yearlyCustomerList input').forEach(cb => {
        cb.checked = true; cb.closest('.item').classList.add('checked');
    });
    updateYearlyCustomerLabel();
}

function clearAllYearlyCustomers() {
    document.querySelectorAll('#yearlyCustomerList input').forEach(cb => {
        cb.checked = false; cb.closest('.item').classList.remove('checked');
    });
    updateYearlyCustomerLabel();
}

document.addEventListener('click', (e) => {
    const box = document.getElementById('yearlyCustomerDropdown');
    const btn = document.getElementById('yearlyCustomerFilterBtn');
    if (box && !box.contains(e.target) && btn && !btn.contains(e.target)) {
        box.classList.add('hidden');
        btn.classList.remove('open');
    }
});

async function loadYearlyPivot() {
    const btn = document.getElementById('btnLoadYearlyPivot');
    if (btn && btn.disabled) return;

    const year = document.getElementById('yearly-pivot-year')?.value;
    if (!year) return showToast('กรุณาเลือกปี', 'warn');

    const selectedCustomers = [...document.querySelectorAll('#yearlyCustomerList input:checked')].map(cb => cb.value);

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '⏳ กำลังโหลด...';
    }
    const container = document.getElementById('yearly-pivot-result');
    const setPct = (pct, label) => {
        pct = Math.max(0, Math.min(100, Math.round(pct)));
        container.innerHTML = `<div style="max-width:420px;margin:28px auto;text-align:center;color:var(--primary)">
            <div style="font-weight:700;font-size:15px;margin-bottom:10px">${label || 'กำลังโหลดข้อมูล'} ${pct}%</div>
            <div style="height:8px;border-radius:999px;background:#dbe9ff;overflow:hidden"><div style="height:100%;width:${pct}%;background:linear-gradient(90deg,#0b3f95,#4da3ff);transition:width .2s"></div></div></div>`;
    };
    setPct(0, 'กำลังเตรียมข้อมูล');

    try {
        const firstMonth = `${year}-01`;
        const lastMonth = `${year}-12`;

        // รายปีคำนวณสดจากข้อมูลดิบ (ไม่ใช้ Snapshot แล้ว): ดึงยอดรวม → แปลงเป็นม้วนด้วย Master เหมือนรายเดือน
        if (!usagePivotState.masterData || !usagePivotState.masterData.length) await loadUsageMasterData();
        const custCodes = selectedCustomers.length > 0
            ? selectedCustomers.map(c => { const mt = c.match(/^([^\(]+)/); return mt ? mt[1].trim() : c; })
            : null;
        // ดึงทีละเดือน เพื่อแสดง % ความคืบหน้าจริง (เดือนในอนาคตข้าม)
        const now = new Date(), lastM = Number(year) < now.getFullYear() ? 12 : (Number(year) > now.getFullYear() ? 0 : now.getMonth() + 1);
        const agg = [];
        setPct(5, 'กำลังโหลดข้อมูล');
        for (let mo = 1; mo <= lastM; mo++) {
            const mm = String(mo).padStart(2, '0'), ld = new Date(Number(year), mo, 0).getDate();
            const part = await usageAggPaged(`${year}-${mm}-01`, `${year}-${mm}-${String(ld).padStart(2, '0')}`, custCodes);
            part.forEach(r => agg.push(r));
            setPct(5 + (mo / Math.max(lastM, 1)) * 85, 'กำลังโหลดข้อมูล');
        }
        setPct(92, 'กำลังคำนวณ');
        const data = [], missY = new Set();
        agg.forEach(r => {
            const g = String(r.grade || '').trim().toUpperCase(), sz = Number(r.width), ic = String(r.item_code || '').trim().toUpperCase();
            const m = findMasterForUsageRow(g, sz, ic);
            if (!m || !m.std_weight_kg || Number(m.std_weight_kg) <= 0) { missY.add(ic || `${g}-${sz}`); return; }
            data.push({ snapshot_month: r.usage_month, grade: m.gram ? `${m.grade}${m.gram}` : m.grade, width: sz, total_rolls: Number(r.used_kgs) / Number(m.std_weight_kg) });
        });
        if (missY.size) console.warn('รายปี: ไม่พบ Master ของ', [...missY]);

        if (!data || data.length === 0) {
            yearlyPivotDataCache = null;
            yearlyPivotSizesCache = [];
            const tabsContainer = document.getElementById('yearly-grade-tabs-container');
            if (tabsContainer) tabsContainer.classList.add('hidden');
            container.innerHTML = '<div style="text-align:center; padding: 20px; color: var(--orange-dark);">ไม่พบข้อมูลการใช้ม้วนในปีที่เลือก (กรุณา Import ข้อมูลก่อน)</div>';
            return;
        }

        const pivotData = {};
        const allSizesSet = new Set();

        data.forEach(row => {
            const monthIndex = Number(row.snapshot_month.split('-')[1]) - 1;
            const gradeKey = String(row.grade || '').trim().toUpperCase().replace(/\s+/g, '');
            const rowSize = Number(row.width);
            const rolls = Number(row.total_rolls);

            if (!gradeKey) return;
            if (isNaN(monthIndex) || monthIndex < 0 || monthIndex > 11) return;

            if (!pivotData[gradeKey]) {
                pivotData[gradeKey] = { data: {} };
                for (let m = 0; m < 12; m++) pivotData[gradeKey].data[m] = {};
            }

            allSizesSet.add(rowSize);

            if (!pivotData[gradeKey].data[monthIndex][rowSize]) {
                pivotData[gradeKey].data[monthIndex][rowSize] = 0;
            }
            pivotData[gradeKey].data[monthIndex][rowSize] += rolls;
        });

        const sortedSizes = Array.from(allSizesSet).sort((a, b) => a - b);
        const sortedGrades = Object.keys(pivotData).sort();

        console.log('✅ loadYearlyPivot:', {
            year,
            customersSelected: selectedCustomers.length === 0 ? 'ALL' : selectedCustomers,
            rowsFromDB: data.length,
            gradesInCache: sortedGrades,
            sizes: sortedSizes
        });

        if (sortedGrades.length === 0) {
            yearlyPivotDataCache = null;
            yearlyPivotSizesCache = [];
            const tabsContainer = document.getElementById('yearly-grade-tabs-container');
            if (tabsContainer) tabsContainer.classList.add('hidden');
            container.innerHTML = '<div style="text-align:center; padding: 20px; color: red;">ไม่พบข้อมูลที่สามารถคำนวณได้</div>';
            return;
        }

        yearlyPivotDataCache = pivotData;
        yearlyPivotSizesCache = sortedSizes;

        const tabsContainer = document.getElementById('yearly-grade-tabs-container');
        if (tabsContainer) tabsContainer.classList.remove('hidden');

        renderYearlyPivotTable('CA');

        // อัปเดตข้อความหัวข้อบอกปี
        const yearTitle = document.getElementById('yearlyPivotTitle');
        if (yearTitle) {
            const thaiYear = Number(year) + 543;
            yearTitle.innerHTML = `ตารางแสดงผลการใช้งานม้วนกระดาษปี : <span style="color: var(--primary);">${thaiYear}</span>`;
        }

        showToast(`โหลด Pivot รายปีสำเร็จ (ข้อมูลสด)`, 'ok');

    } catch (err) {
        console.error(err);
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: red;">เกิดข้อผิดพลาด: ${usageEscHtml(err.message)}</div>`;
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = '🔍 โหลดข้อมูล Pivot รายปี';
        }
    }
}

// ==========================================
// 6. Yearly Pivot: Tabs & Render จาก Cache
// ==========================================

function renderYearlyPivotTable(gradeGroup) {
    const container = document.getElementById('yearly-pivot-result');
    if (!container || !yearlyPivotDataCache) return;

    const monthNames = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];
    const sortedSizes = yearlyPivotSizesCache || [];

    const groupNorm = String(gradeGroup || '').trim().toUpperCase();

    const filteredGrades = Object.keys(yearlyPivotDataCache)
        .filter(g => {
            const gn = String(g || '').trim().toUpperCase().replace(/\s+/g, '');
            if (!gn) return false;
            if (groupNorm === 'FSC') return gn.includes('F');
            if (groupNorm === 'ALL') return true;
            return gn.startsWith(groupNorm) && !gn.includes('F');
        })
        .sort();

    if (filteredGrades.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding: 20px; color: var(--text-muted);">ไม่พบข้อมูลเกรดกลุ่ม ${usageEscHtml(gradeGroup)} ในปีนี้</div>`;
        return;
    }

    let html = '';
    filteredGrades.forEach(grade => {
        const gradeData = (yearlyPivotDataCache[grade] && yearlyPivotDataCache[grade].data) || {};

        html += `<div class="yearly-pivot-scroll" style="overflow-x:auto;margin-bottom:24px;padding-bottom:4px"><table class="yearly-pivot-table" style="margin-bottom:0">
            <thead>
                <tr>
                    <th class="yearly-pivot-header-grade" colspan="${sortedSizes.length + 2}">${usageEscHtml(grade)}</th>
                </tr>
                <tr>
                    <th class="yearly-pivot-month-col">เดือน / Size</th>
                    ${sortedSizes.map(s => `<th>${s}</th>`).join('')}
                    <th class="yearly-pivot-total-col">Total</th>
                </tr>
            </thead>
            <tbody>`;

        for (let m = 0; m < 12; m++) {
            let monthTotal = 0;
            html += `<tr><td class="yearly-pivot-month-col">${monthNames[m]}</td>`;

            const monthData = gradeData[m] || {};

            sortedSizes.forEach(size => {
                const val = monthData[size] || 0;
                monthTotal += val;
                const cellAttr = val > 0
                    ? `onclick="openCustomerDrillDown('${usageEscAttr(grade)}', ${size}, ${m + 1})" class="clickable" data-tip="Gradegrams ${usageEscAttr(grade)} · Size ${size}"`
                    : '';
                html += `<td ${cellAttr}>${val > 0 ? val.toFixed(2) : ''}</td>`;
            });

            html += `<td class="yearly-pivot-total-col">${monthTotal > 0 ? monthTotal.toFixed(2) : ''}</td></tr>`;
        }

        html += `<tr class="yearly-pivot-row-total">
            <td class="yearly-pivot-month-col">Total</td>`;

        let grandTotal = 0;
        sortedSizes.forEach(size => {
            let sizeTotal = 0;
            for (let m = 0; m < 12; m++) {
                sizeTotal += ((gradeData[m] || {})[size] || 0);
            }
            grandTotal += sizeTotal;
            html += `<td>${sizeTotal > 0 ? sizeTotal.toFixed(2) : ''}</td>`;
        });

        html += `<td class="yearly-pivot-total-col">${grandTotal > 0 ? grandTotal.toFixed(2) : ''}</td></tr>`;
        html += `</tbody></table></div>`;
    });

    container.innerHTML = html;
}

function filterYearlyPivot(gradeGroup, btnElement) {
    document.querySelectorAll('#yearly-grade-tabs-container .sub-tab').forEach(btn => {
        btn.classList.remove('active');
        if (btn.id === 'btn-tab-fsc-yearly') {
            btn.style.backgroundColor = '';
            btn.style.color = 'var(--green-dark)';
        }
    });

    if (btnElement) {
        btnElement.classList.add('active');
        if (gradeGroup === 'FSC') {
            btnElement.style.backgroundColor = 'var(--green)';
            btnElement.style.color = '#fff';
        }
    }

    renderYearlyPivotTable(gradeGroup);
}

// ==========================================
// 7. Drill-down ลูกค้า (Customer Ranking & Detail)
// ==========================================
// เรียกจากตารางรายเดือน: ใช้เดือน/ปีและตัวกรองลูกค้าของหน้ารายเดือน
function openMonthlyDrillDown(grade, size) {
    const ym = document.getElementById('pivot-month')?.value || usagePivotState.pivotMonth;
    if (!ym) return;
    const [y, m] = ym.split('-').map(Number);
    let codes = null;
    const pc = usagePivotState.pivotCustomer;
    if (pc && pc !== 'ALL') {
        codes = pc.split(',').map(c => { const mt = c.match(/^([^\(]+)/); return (mt ? mt[1] : c).trim(); }).filter(Boolean);
        if (!codes.length) codes = null;
    }
    return openCustomerDrillDown(grade, Number(size), m, y, codes);
}

async function openCustomerDrillDown(grade, size, monthNum, yearOverride, custCodes) {
    const year = yearOverride || document.getElementById('yearly-pivot-year')?.value;
    if (!year) return;

    const modal = document.getElementById('modalSnapshot');
    const modalTitle = document.getElementById('snapshotViewTitle');
    const modalBody = document.getElementById('snapshotViewBody');

    if (!modal || !modalBody) return;

    const startDate = `${year}-${String(monthNum).padStart(2, '0')}-01`;
    const lastDay = new Date(year, monthNum, 0).getDate();
    const endDate = `${year}-${String(monthNum).padStart(2, '0')}-${lastDay}`;
    const monthNames = ["มกราคม","กุมภาพันธ์","มีนาคม","เมษายน","พฤษภาคม","มิถุนายน","กรกฎาคม","สิงหาคม","กันยายน","ตุลาคม","พฤศจิกายน","ธันวาคม"];

    const gradeNorm = String(grade || '').trim().toUpperCase().replace(/\s+/g, '');

    if (modalTitle) modalTitle.innerHTML = `📊 รายละเอียด: <span style="color:#2563eb;">${gradeNorm} (Size ${size})</span> - ${monthNames[monthNum-1]} ${Number(year)+543}`;
    modalBody.innerHTML = '<div style="text-align:center; padding: 40px; color:#64748b;"><div class="spinner"></div>กำลังประมวลผลข้อมูล...</div>';
    modal.classList.add('show');

    try {
        let _q = supabase
            .from('usage_records_raw')
            .select('grade, width, used_kgs, item_code, usage_date, customer_code, customer_name')
            .eq('is_valid', true)
            .not('sbjob_no', 'is', null).neq('sbjob_no', '')
            .gte('usage_date', startDate)
            .lte('usage_date', endDate)
            .eq('width', size);
        if (custCodes && custCodes.length) _q = _q.in('customer_code', custCodes);
        const { data, error } = await _q;

        if (error) throw error;

        const customerStats = {};
        const productStats = {};
        const timelineStats = {};
        let totalRollsAll = 0;
        let totalKgsAll = 0;

        data.forEach(row => {
            const masterItem = findMasterForUsageRow(row.grade, row.width, row.item_code);
            if (!masterItem) return;

            const masterGradeName = (masterItem.gram ? `${masterItem.grade}${masterItem.gram}` : masterItem.grade)
                .trim().toUpperCase().replace(/\s+/g, '');
            if (masterGradeName !== gradeNorm) return;

            const rolls = Number(row.used_kgs) / Number(masterItem.std_weight_kg);
            const kgs = Number(row.used_kgs);

            const cCode = (row.customer_code || '').trim() || 'ไม่ระบุ';
            const cName = (row.customer_name || '').trim() || '';
            const cKey = `${cCode}_${cName}`;

            if (!customerStats[cKey]) customerStats[cKey] = { code: cCode, name: cName, rolls: 0, kgs: 0 };
            customerStats[cKey].rolls += rolls;
            customerStats[cKey].kgs += kgs;

            // หมายเหตุ: select ไม่ได้ดึง description/product_name มา จึง fallback เป็น customer_name
            const product = row.description || row.product_name || row.customer_name || 'ไม่ระบุสินค้า';
            const date = row.usage_date;

            if (!productStats[product]) productStats[product] = { rolls: 0, kgs: 0 };
            productStats[product].rolls += rolls;
            productStats[product].kgs += kgs;

            if (!timelineStats[date]) timelineStats[date] = { rolls: 0, kgs: 0 };
            timelineStats[date].rolls += rolls;
            timelineStats[date].kgs += kgs;

            totalRollsAll += rolls;
            totalKgsAll += kgs;
        });

        if (totalRollsAll === 0) {
            modalBody.innerHTML = '<div style="text-align:center; padding: 40px; color:#94a3b8;">ไม่พบข้อมูลการใช้งานในเดือนนี้</div>';
            return;
        }

        let html = `
        <div style="background: linear-gradient(135deg, #eff6ff, #dbeafe); border: 1px solid #93c5fd; border-radius: 10px; padding: 16px; margin-bottom: 20px; display: flex; justify-content: space-around; text-align: center;">
            <div>
                <div style="font-size: 13px; color: #1e40af; font-weight: 600; margin-bottom: 4px;">จำนวนม้วนรวม</div>
                <div style="font-size: 24px; font-weight: 800; color: #1e3a8a;">${totalRollsAll.toFixed(2)}</div>
            </div>
            <div style="border-left: 1px solid #bfdbfe;"></div>
            <div>
                <div style="font-size: 13px; color: #1e40af; font-weight: 600; margin-bottom: 4px;">น้ำหนักรวม (KG)</div>
                <div style="font-size: 24px; font-weight: 800; color: #1e3a8a;">${totalKgsAll.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</div>
            </div>
            <div style="border-left: 1px solid #bfdbfe;"></div>
            <div>
                <div style="font-size: 13px; color: #1e40af; font-weight: 600; margin-bottom: 4px;">จำนวนลูกค้า</div>
                <div style="font-size: 24px; font-weight: 800; color: #1e3a8a;">${Object.keys(customerStats).length} ราย</div>
            </div>
        </div>`;

        const sortedCustomers = Object.keys(customerStats).map(c => ({
            key: c,
            code: customerStats[c].code,
            name: customerStats[c].name,
            rolls: customerStats[c].rolls,
            kgs: customerStats[c].kgs,
            percent: (customerStats[c].rolls / totalRollsAll) * 100
        })).sort((a, b) => b.rolls - a.rolls);

        html += `<div class="drill-section">
            <div class="drill-title"><span>🏆</span> อันดับลูกค้าที่ใช้งานสูงสุด (Top Customers)</div>
            <table class="data-table" style="width:100%;">
                <thead style="background:#f8fafc; color:#334155;">
                    <tr>
                        <th style="width:60px; text-align:center;">อันดับ</th>
                        <th>ชื่อลูกค้า</th>
                        <th style="text-align:right;">จำนวน (ม้วน)</th>
                        <th style="text-align:right;">น้ำหนัก (KG)</th>
                        <th style="width:200px;">สัดส่วน</th>
                    </tr>
                </thead>
                <tbody>`;

        sortedCustomers.forEach((c, index) => {
            const rank = index + 1;
            let rankClass = 'rank-other';
            if (rank === 1) rankClass = 'rank-1';
            else if (rank === 2) rankClass = 'rank-2';
            else if (rank === 3) rankClass = 'rank-3';

            const displayStr = c.name ? `${usageEscHtml(c.code)} (${usageEscHtml(c.name)})` : usageEscHtml(c.code);

            html += `<tr>
                <td style="text-align:center;"><span class="rank-badge ${rankClass}">${rank}</span></td>
                <td style="font-weight:600; color:#1e293b;">${displayStr}</td>
                <td style="text-align:right; font-weight:700; color:#2563eb;">${c.rolls.toFixed(2)}</td>
                <td style="text-align:right; color:#64748b;">${c.kgs.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
                <td>
                    <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:2px;"><span>${c.percent.toFixed(1)}%</span></div>
                    <div class="customer-bar-wrap"><div class="customer-bar" style="width: ${c.percent}%;"></div></div>
                </td>
            </tr>`;
        });
        html += `</tbody></table></div>`;

        const sortedProducts = Object.keys(productStats).map(p => ({
            name: p,
            rolls: productStats[p].rolls,
            kgs: productStats[p].kgs
        })).sort((a, b) => b.rolls - a.rolls);

        html += `<div class="drill-section">
            <div class="drill-title"><span>📦</span> สินค้าที่ผลิต (Top Products)</div>
            <div style="max-height: 250px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 8px;">
                <table class="data-table" style="width:100%; margin:0;">
                    <thead style="background:#f8fafc; color:#334155; position:sticky; top:0;">
                        <tr>
                            <th>รายละเอียดสินค้า (Description)</th>
                            <th style="text-align:right; width:100px;">จำนวน (ม้วน)</th>
                            <th style="text-align:right; width:120px;">น้ำหนัก (KG)</th>
                        </tr>
                    </thead>
                    <tbody>`;

        sortedProducts.slice(0, 10).forEach(p => {
            html += `<tr>
                <td style="font-size:12.5px; color:#334155;">${usageEscHtml(p.name)}</td>
                <td style="text-align:right; font-weight:600; color:#2563eb;">${p.rolls.toFixed(2)}</td>
                <td style="text-align:right; color:#64748b;">${p.kgs.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>
            </tr>`;
        });
        html += `</tbody></table></div></div>`;

        // กราฟไทม์ไลน์แสดงครบทุกวันของเดือน
        const lastDayOfMonth = new Date(year, monthNum, 0).getDate();
        const allDays = [];
        for (let d = 1; d <= lastDayOfMonth; d++) {
            allDays.push(`${year}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
        }
        const maxDailyRolls = Math.max(...allDays.map(d => (timelineStats[d]?.rolls || 0)), 1);

        html += `<div class="drill-section">
            <div class="drill-title"><span>📅</span> ไทม์ไลน์การใช้งานรายวัน</div>
            <div style="display:flex; gap:8px; align-items:flex-end; height:150px; padding-top:10px; overflow-x:auto; overflow-y:hidden;">
                ${allDays.map(d => {
                    const stat = timelineStats[d] || { rolls: 0, kgs: 0 };
                    const heightPercent = (stat.rolls / maxDailyRolls) * 100;
                    const day = Number(d.split('-')[2]);
                    return `
                        <div style="display:flex; flex-direction:column; align-items:center; min-width:30px;" title="วันที่ ${day}: ${stat.rolls.toFixed(2)} ม้วน">
                            <div style="font-size:10px; color:#64748b; margin-bottom:4px;">${stat.rolls > 0 ? stat.rolls.toFixed(1) : ''}</div>
                            <div style="width:20px; background:${stat.rolls > 0 ? '#3b82f6' : '#e2e8f0'}; height:${stat.rolls > 0 ? Math.max(4, heightPercent * 0.9) : 2}px; border-radius:4px 4px 0 0; transition:height 0.3s;"></div>
                            <div style="font-size:11px; font-weight:700; color:#475569; margin-top:6px;">${day}</div>
                        </div>`;
                }).join('')}
            </div>
        </div>`;

        modalBody.innerHTML = html;

    } catch (err) {
        console.error('openCustomerDrillDown error:', err);
        modalBody.innerHTML = `<div style="text-align:center; padding: 40px; color:#ef4444;">เกิดข้อผิดพลาด: ${usageEscHtml(err.message)}</div>`;
    }
}


// ==========================================
// 🔄 อัปเดตอัตโนมัติ (หน้ารายงานการใช้ม้วนตามผลผลิต รายเดือน) ทุก 5 นาที
// ==========================================
var PIVOT_LIVE = { timer: null, lastOk: null, failed: false };
function pivotLiveChip() {
    let el = document.getElementById('pivotLiveChip');
    if (!el) {
        const btn = document.querySelector('button[onclick="loadUsagePivot()"]') || document.getElementById('btnLoadPivot');
        if (!btn || !btn.parentNode) return null;
        el = document.createElement('span');
        el.id = 'pivotLiveChip';
        el.style.cssText = 'display:inline-flex;align-items:center;gap:8px;margin-left:auto;padding:7px 14px;border-radius:18px;font-size:12.5px;font-weight:600;background:#e0ecff;color:#0f55d6;white-space:nowrap';
        btn.parentNode.appendChild(el);
    }
    return el;
}
function pivotLiveRender() {
    const el = pivotLiveChip(); if (!el) return;
    const t = PIVOT_LIVE.lastOk ? PIVOT_LIVE.lastOk.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '-';
    const dot = '<i style="width:8px;height:8px;border-radius:50%;background:#1d6fff;display:inline-block"></i>';
    el.innerHTML = PIVOT_LIVE.failed
        ? dot + 'ดึงข้อมูลไม่สำเร็จ · แสดงข้อมูลเมื่อ ' + t + ' น.'
        : dot + 'อัปเดตอัตโนมัติทุก 5 นาที · ข้อมูลล่าสุด ' + t + ' น.';
}
function pivotLiveVisible() {
    const tab = document.getElementById('tab-usage-pivot');
    const mon = document.getElementById('pivot-monthly-container');
    return !document.hidden && tab && !tab.classList.contains('hidden') && mon && !mon.classList.contains('hidden');
}
async function pivotLiveTick() {
    if (!pivotLiveVisible() || usagePivotState._loadingPivot) return;
    usagePivotState._silent = true;
    try { await loadUsagePivot(); } catch (e) { PIVOT_LIVE.failed = true; pivotLiveRender(); }
    finally { usagePivotState._silent = false; }
}
function pivotLiveInit() {
    if (PIVOT_LIVE.timer) return;
    PIVOT_LIVE.timer = setInterval(pivotLiveTick, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
        // กลับมาเปิดหน้าหลังพักนานกว่า 5 นาที → อัปเดตทันที
        if (!document.hidden && PIVOT_LIVE.lastOk && Date.now() - PIVOT_LIVE.lastOk.getTime() > 5 * 60 * 1000) pivotLiveTick();
    });
    pivotLiveRender();
}
