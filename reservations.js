// ==========================================
// reservations.js - ระบบจองม้วนกระดาษ (Roll Reservations)
// + ระบบปรับลด/คืนยอดจอง (Decrease / Return)
// + Export Form / Export Data / Import Excel
// + Audit Log — logReservationAction + Timeline ใน openReservationDetail
// + openReservationDetail — รวมประวัติการเคลื่อนไหวไว้ในตารางเดียว
// + V.6: loadReservations ดึงแบบ CUMULATIVE (สะสมตั้งแต่อดีตถึงวันที่เลือก)
// + V.6.1: เปลี่ยนชื่อ fetchAllRows → fetchAllRowsResv (กันชนกับ app.js)
// + V.6.2: แก้ไข Timezone ของ log ให้ดึงตามเวลาประเทศไทย (+07:00)
// + V.6.3: แก้ไข openReservationDetail ให้ดึงประวัติทั้งหมด (ไม่ติด status='reserved')
//          และแก้ปัญหา Size Type Mismatch เพื่อให้แสดงประวัติที่ถูกตัดยอดสร้าง PO แล้วได้
// + V.6.4: loadReservations ดึงทุกสถานะ (เอา status='reserved' ออก)
//          เพื่อให้ย้อนดูอดีตได้ถูกต้องตามหลัก Historical State
// ==========================================

// 🔽 สร้าง fcState รอไว้เลย ป้องกัน ReferenceError
window.fcState = window.fcState || { masterData: [] };

let resState = {
    data: [],
    logs: [],          // เก็บ Audit Log (complete) เพื่อหักลบยอดใน Matrix
    gradeFilter: 'ALL',
    customers: [],     // V.6.5: ลูกค้าที่เลือกกรอง (ว่าง = ทั้งหมด)
    allCustomers: []   // รายชื่อลูกค้าทั้งหมดที่พบในข้อมูลการจอง
};

// ==========================================
// V.6.5: ตัวกรองลูกค้า (customer_mark) ของหน้า Reservations
// ==========================================
function refreshResCustomerList() {
    const set = new Set((resState.data || []).map(r => (r.customer_mark || '-').trim() || '-'));
    resState.customers.forEach(c => set.add(c));
    resState.allCustomers = [...set].sort((a, b) => a.localeCompare(b, 'th'));
    renderResCustomerList();
    updateResCustomerLabel();
    attachResCustomerListeners();
}

function renderResCustomerList() {
    const list = document.getElementById('resCustomerList');
    if (!list) return;
    if (!resState.allCustomers.length) {
        list.innerHTML = '<div style="padding:10px;text-align:center;color:#94a3b8;font-size:13px">ไม่มีข้อมูล</div>';
        return;
    }
    list.innerHTML = resState.allCustomers.map(c => {
        const checked = resState.customers.includes(c);
        return `<label class="item ${checked ? 'checked' : ''}" data-customer="${escAttr(c)}">
            <input type="checkbox" ${checked ? 'checked' : ''}>
            <span>${escHtml(c === '-' ? '— ไม่ระบุลูกค้า —' : c)}</span>
        </label>`;
    }).join('');

    list.querySelectorAll('.item').forEach(el => {
        const cb = el.querySelector('input[type="checkbox"]');
        const val = el.dataset.customer;
        el.addEventListener('click', (e) => {
            if (e.target.tagName === 'INPUT') return;
            e.preventDefault();
            cb.checked = !cb.checked;
            toggleResCustomer(val, cb.checked);
            el.classList.toggle('checked', cb.checked);
        });
        cb.addEventListener('change', () => {
            toggleResCustomer(val, cb.checked);
            el.classList.toggle('checked', cb.checked);
        });
    });
}

function toggleResCustomer(val, isChecked) {
    if (isChecked) {
        if (!resState.customers.includes(val)) resState.customers.push(val);
    } else {
        resState.customers = resState.customers.filter(x => x !== val);
    }
    updateResCustomerLabel();
    renderReservationsTable();
}

function updateResCustomerLabel() {
    const label = document.getElementById('resCustomerFilterLabel');
    if (!label) return;
    const n = resState.customers.length;
    if (n === 0) { label.textContent = 'ทั้งหมด'; label.style.color = '#1e293b'; }
    else if (n === 1) { label.textContent = resState.customers[0] === '-' ? 'ไม่ระบุลูกค้า' : resState.customers[0]; label.style.color = '#1e40af'; }
    else { label.textContent = `เลือก ${n} ลูกค้า`; label.style.color = '#1e40af'; }
}

function selectAllResCustomers() {
    resState.customers = [...resState.allCustomers];
    renderResCustomerList();
    updateResCustomerLabel();
    renderReservationsTable();
}

function clearAllResCustomers() {
    resState.customers = [];
    renderResCustomerList();
    updateResCustomerLabel();
    renderReservationsTable();
}

function attachResCustomerListeners() {
    const btn = document.getElementById('resCustomerFilterBtn');
    const dropdown = document.getElementById('resCustomerDropdown');
    const box = document.getElementById('resCustomerFilterBox');
    if (!btn || !dropdown || !box) return;
    if (btn.dataset.listenerAttached === '1') return;
    btn.dataset.listenerAttached = '1';

    btn.onclick = (e) => {
        e.preventDefault(); e.stopPropagation();
        dropdown.classList.toggle('hidden');
        btn.classList.toggle('open');
    };

    document.addEventListener('click', (e) => {
        if (!box.contains(e.target)) {
            dropdown.classList.add('hidden');
            btn.classList.remove('open');
        }
    });
}

// ==========================================
// Fallback helpers (ถ้าโปรเจกต์ยังไม่มี escHtml/escAttr)
// ==========================================
if (typeof window.escHtml !== 'function') {
    window.escHtml = function (s) {
        if (s == null) return '';
        return String(s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    };
}
if (typeof window.escAttr !== 'function') {
    window.escAttr = function (s) {
        return window.escHtml(s).replace(/`/g, '&#96;');
    };
}

// ==========================================
// Fallback getTodayISO (ถ้า app.js ไม่มี)
// ==========================================
if (typeof window.getTodayISO !== 'function') {
    window.getTodayISO = function () {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
}

// ==========================================
// ฟังก์ชันบันทึกประวัติการเคลื่อนไหว (Audit Log)
// ==========================================
async function logReservationAction(reservationId, actionType, qtyChange, referencePo, reason) {
    try {
        const { error } = await supabase.from('roll_reservation_logs').insert({
            reservation_id: reservationId,
            action_type: actionType,    // 'reserve', 'decrease', 'complete', 'restore'
            qty_change: qtyChange,      // +6, -2, etc.
            reference_po: referencePo || null,
            reason: reason || null,
            created_by: currentUser?.id || null
        });
        if (error) console.warn('Log Error:', error);
    } catch (err) {
        console.error('logReservationAction Exception:', err);
    }
}

// ==========================================
// Helper: ดึงข้อมูลทั้งหมดจาก Supabase (ข้าม Limit 1000)
// 🔥 เปลี่ยนชื่อเป็น fetchAllRowsResv เพื่อไม่ให้ชนกับ app.js
// ==========================================
async function fetchAllRowsResv(queryBuilder, pageSize = 1000) {
    let allData = [];
    let from = 0;
    let hasMore = true;

    while (hasMore) {
        const { data, error } = await queryBuilder().range(from, from + pageSize - 1);
        if (error) throw error;

        if (data && data.length > 0) {
            allData = allData.concat(data);
            from += pageSize;
            if (data.length < pageSize) hasMore = false;
        } else {
            hasMore = false;
        }
    }
    return allData;
}

// ==========================================
// ฟังก์ชันสำหรับโหลด Master Data
// ==========================================
async function ensureMasterDataLoaded() {
    // ถ้ามีข้อมูลอยู่แล้ว ไม่ต้องโหลดซ้ำ
    if (window.fcState.masterData && window.fcState.masterData.length > 0) {
        return;
    }

    try {
        console.log("⏳ กำลังโหลด Master Data สำหรับหน้า Reservations...");

        const data = await fetchAllRowsResv(() =>
            supabase.from('paper_specs').select('*')
        );

        window.fcState.masterData = data || [];
        console.log("✅ โหลด Master Data สำเร็จ:", window.fcState.masterData.length, "รายการ");
    } catch (err) {
        console.error("❌ โหลด Master Data ล้มเหลว:", err.message);
        if (typeof showToast === 'function') {
            showToast('ไม่สามารถโหลด Master Data ได้', 'err');
        }
    }
}

// ==========================================
// 8.1 ฟังก์ชันโหลดข้อมูลหลัก
// 🔥 CUMULATIVE: ดึงข้อมูลสะสมตั้งแต่อดีตถึงวันที่เลือก (ทุกสถานะ)
// ==========================================
let resLoadSeq = 0;   // กันผลของการโหลดเก่ามาทับผลใหม่ (เปลี่ยนวันที่เร็วๆ)
async function loadReservations() {
    const mySeq = ++resLoadSeq;
    const tbody = document.getElementById('res-tbody');
    const thead = document.getElementById('res-thead');
    const dateInput = document.getElementById('reservationDate');

    if (!tbody || !thead) return;

    if (typeof softLoad === 'function' && tbody.rows.length) softLoad(tbody.closest('table') || tbody, ''); else tbody.innerHTML = '<tr><td colspan="100%" style="text-align:center;padding:40px;color:#1677ff;font-weight:700;">⏳ กำลังโหลดข้อมูลการจอง... (ข้อมูลเยอะอาจใช้เวลาสักครู่)</td></tr>';

    try {
        // 1. จัดการเรื่องวันที่: ถ้า Input ว่าง ให้ดีฟอลต์เป็น "วันปัจจุบัน"
        let filterDate = dateInput?.value;
        if (!filterDate) {
            filterDate = getTodayISO();
            if (dateInput) dateInput.value = filterDate;
        }

        // 1.1 อัปเดตหัวข้อให้ตรงกับวันที่ที่เลือกทันที (ไม่ต้องรอโหลดเสร็จ)
        const _lb = document.getElementById('resCurrentDateLabel');
        if (_lb) _lb.innerHTML = `ตารางการจองม้วนกระดาษ ณ วันที่ : <span style="color: var(--primary);">${new Date(filterDate + 'T00:00:00').toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' })}</span>`;

        // 2. คำนวณวันถัดไป (สำหรับใช้เป็นขอบเขตเวลา)
        const d = new Date(filterDate + 'T00:00:00');
        d.setDate(d.getDate() + 1);
        const nextDayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

        // 2.5 ต่ออายุเซสชันก่อน (พักนานแล้วกลับมา โทเคนหมดอายุ ฐานข้อมูลจะตอบว่างเปล่า)
        if (window.ensureFreshSession) {
            const ok = await window.ensureFreshSession();
            if (mySeq !== resLoadSeq) return;
            if (!ok) {
                tbody.innerHTML = '<tr><td colspan="100%" style="text-align:center;color:#dc2626;padding:30px;">เซสชันหมดอายุ (พักหน้าจอนาน) กรุณาเข้าสู่ระบบใหม่<br><button type="button" class="primary" style="margin-top:12px;padding:8px 18px" onclick="location.reload()">🔄 โหลดหน้าใหม่</button></td></tr>';
                return;
            }
        }

        // 3. ดึง Master + การจอง + Audit Log "พร้อมกัน" (เดิมดึงทีละชุด ช้ากว่า)
        //    การจอง: สะสมทุกสถานะ ตั้งแต่อดีตถึงวันที่เลือก (แบ่งหน้าละ 1,000 แถว เรียงด้วย id)
        //    Log: ใช้ .lt กับ 00:00 ของ "วันถัดไป" ตามเวลาไทย (+07:00)
        const [, resData, logData] = await Promise.all([
            ensureMasterDataLoaded(),
            fetchAllRowsResv(() => supabase
                .from('roll_reservations')
                .select('*')
                .lte('reservation_date', filterDate)   // เอาเฉพาะที่จองก่อนหรือในวันที่เลือก
                .order('id', { ascending: true })),
            fetchAllRowsResv(() => supabase
                .from('roll_reservation_logs')
                .select('*')
                .eq('action_type', 'complete')
                .lt('created_at', `${nextDayStr}T00:00:00+07:00`)
                .order('id', { ascending: true }))
        ]);

        // ถ้าระหว่างรอมีการสั่งโหลดรอบใหม่ (เปลี่ยนวันที่) ให้ทิ้งผลรอบเก่า
        if (mySeq !== resLoadSeq) return;

        // 5. เก็บข้อมูลลง State
        resState.data = resData || [];
        resState.logs = logData || [];
        refreshResCustomerList();

        // 6. อัปเดตข้อความบรรทัดใหญ่กลางจอ
        const dateLabel = document.getElementById('resCurrentDateLabel');
        if (dateLabel) {
            const dLabel = new Date(filterDate + 'T00:00:00');
            const dateStr = dLabel.toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });
            dateLabel.innerHTML = `ตารางการจองม้วนกระดาษ ณ วันที่ : <span style="color: var(--primary);">${dateStr}</span>` +
                ` <small style="font-size:12px;color:#94a3b8;font-weight:500;margin-left:8px">(โหลดแล้ว: การจอง ${resState.data.length} แถว · ตัดยอด ${resState.logs.length} แถว)</small>`;
        }
        console.log('[reservations] filterDate=', filterDate, 'จอง=', resState.data.length, 'log=', resState.logs.length, 'master=', (window.fcState.masterData || []).length);

        renderReservationsTable();

    } catch (err) {
        console.error('loadReservations error:', err);
        if (mySeq !== resLoadSeq) return;
        tbody.innerHTML = `<tr><td colspan="100%" style="text-align:center;color:#dc2626;padding:30px;">โหลดข้อมูลไม่สำเร็จ: ${escHtml(err.message || err)}<br><button type="button" class="primary" style="margin-top:12px;padding:8px 18px" onclick="loadReservations()">🔄 ลองใหม่</button></td></tr>`;
    }
}

// ==========================================
// 8.2 ฟังก์ชันวาดตาราง Matrix (หักลบยอดจาก Log)
// ==========================================
function renderReservationsTable() {
    const thead = document.getElementById('res-thead');
    const tbody = document.getElementById('res-tbody');
    if (!thead || !tbody) return;

    if (!window.fcState.masterData || window.fcState.masterData.length === 0) {
        thead.innerHTML = '';
        tbody.innerHTML = '<tr><td colspan="100%" style="text-align:center;color:#94a3b8;padding:30px;">กำลังโหลด Master Data...</td></tr>';
        return;
    }

    const group = resState.gradeFilter;
    // V.6.5: กรองตามลูกค้าที่เลือก (ว่าง = ทั้งหมด) — log หักลบจะตามแถวแม่ที่ผ่านฟิลเตอร์อัตโนมัติ
    const data = resState.customers.length
        ? resState.data.filter(r => resState.customers.includes((r.customer_mark || '-').trim() || '-'))
        : resState.data;

    // 1. Gradegrams ทั้งหมดจาก Master
    const masterGrades = [...new Set(window.fcState.masterData.map(m => m.grade + m.gram))].sort();

    // 2. กรองตาม Tab
    const filteredGrades = masterGrades.filter(g => {
        const gn = String(g).toUpperCase();
        if (group === 'ALL') return true;
        if (group === 'FSC') return gn.includes('F');
        return gn.startsWith(group) && !gn.includes('F');
    });

    // 3. Size ทั้งหมด
    const allSizes = [...new Set(window.fcState.masterData.map(m => Number(m.size)))].sort((a, b) => a - b);

    // 4. Header
    let headerHtml = '<tr><th class="grade-col">Grade</th>';
    allSizes.forEach(s => headerHtml += `<th>${s}</th>`);
    headerHtml += '<th>Total</th>';
    const canReset = typeof isAdmin === 'function' && isAdmin();   // รีเซ็ตรายเกรดแกรม: เฉพาะผู้ดูแลระบบ
    if (canReset) headerHtml += '<th class="res-reset-h">รีเซ็ต</th>';
    headerHtml += '</tr>';
    thead.innerHTML = headerHtml;

    // 5. รวมยอดจอง: Grade|Size -> Total Qty
    const cellMap = {};

    // 5.1 🔥 บวกยอดจากการจองปกติ (ทุกสถานะ) — resState.data ถูกกรองมาถึงวันที่เลือกแล้ว
    data.forEach(r => {
        const key = `${r.grade}|${r.size}`;
        if (!cellMap[key]) cellMap[key] = 0;
        cellMap[key] += Number(r.quantity) || 0;
    });

    // 5.2 🔥 หักลบยอดจาก Audit Log (ที่ถูกตัดยอดไปแล้ว)
    //     resState.logs ถูกกรองมาเฉพาะ log ที่เกิดก่อนหรือเท่ากับวันที่เลือกแล้ว
    //     (created_at < nextDayStr) จึงหักลบได้ตรงตาม Historical State
    if (resState.logs && resState.logs.length > 0) {
        const parentById = new Map(data.map(r => [r.id, r]));
        resState.logs.forEach(log => {
            const parentRes = parentById.get(log.reservation_id);
            if (parentRes) {
                const key = `${parentRes.grade}|${parentRes.size}`;
                if (!cellMap[key]) cellMap[key] = 0;
                cellMap[key] += Number(log.qty_change) || 0;
            }
        });
    }

    // 6. Body
    let bodyHtml = '';
    let grandTotal = 0;

    if (!filteredGrades.length) {
        bodyHtml = `<tr><td colspan="${allSizes.length + 3}" style="text-align:center;color:#94a3b8;padding:30px;">ไม่พบข้อมูลใน Master Data</td></tr>`;
    } else {
        filteredGrades.forEach(grade => {
            // Size ที่มีจริงของเกรดนี้
            const gradeSizes = [...new Set(
                window.fcState.masterData
                    .filter(m => (m.grade + m.gram) === grade)
                    .map(m => Number(m.size))
            )].sort((a, b) => a - b);

            let rowTotal = 0;
            bodyHtml += '<tr>';
            bodyHtml += `<td class="grade-col">${escHtml(grade)}</td>`;

            allSizes.forEach(size => {
                if (!gradeSizes.includes(size)) {
                    bodyHtml += '<td class="empty"></td>';
                    return;
                }

                const val = cellMap[`${grade}|${size}`] || 0;
                rowTotal += val;

                const clickAttr = `onclick="openReservationDetail('${escAttr(grade)}', ${size})" class="clickable" data-tip="Gradegrams ${escHtml(grade)} · Size ${size} · ${val} ม้วน"`;

                // แสดงค่าติดลบด้วย (val !== 0)
                const valDisplay = val !== 0 ? val : '';
                const valStyle = val < 0 ? 'color:#dc2626;font-weight:700;' : '';

                bodyHtml += `<td ${clickAttr} style="${valStyle}">${valDisplay}</td>`;
            });

            bodyHtml += `<td style="font-weight:700;background:#f1f5f9;">${rowTotal !== 0 ? rowTotal : ''}</td>`;
            if (canReset) bodyHtml += `<td class="res-reset-c"><button type="button" class="res-reset-btn" onclick="resetReservationGrade('${escAttr(grade)}')" title="รีเซ็ตการจองของ ${escHtml(grade)} ทุก Size">↺ รีเซ็ต</button></td>`;
            bodyHtml += '</tr>';
        });

        // Total Row (🔥 คำนวณจาก cellMap เพื่อให้ตรงกับยอดในเซลล์)
        bodyHtml += '<tr class="total-row"><td class="grade-col" style="text-align:right;">รวมทั้งหมด</td>';
        allSizes.forEach(size => {
            let sizeTotal = 0;
            filteredGrades.forEach(g => {
                sizeTotal += cellMap[`${g}|${size}`] || 0;
            });
            grandTotal += sizeTotal;

            const sizeTotalDisplay = sizeTotal !== 0 ? sizeTotal : '';
            const sizeTotalStyle = sizeTotal < 0 ? 'color:#dc2626;font-weight:700;' : '';

            bodyHtml += `<td style="${sizeTotalStyle}">${sizeTotalDisplay}</td>`;
        });
        bodyHtml += `<td style="font-weight:700;background:#cbd5e1;">${grandTotal !== 0 ? grandTotal : ''}</td>${canReset ? '<td style="background:#cbd5e1;"></td>' : ''}</tr>`;
    }

    tbody.innerHTML = bodyHtml;
}

// ==========================================
// 8.3 ฟังก์ชันกรอง Grade
// ==========================================
function filterResByGrade(gradeGroup, btnElement) {
    resState.gradeFilter = gradeGroup;

    document.querySelectorAll('#res-sub-tabs .sub-tab').forEach(btn => {
        btn.classList.remove('active');
        if (btn.id === 'btn-tab-fsc-res') {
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

    renderReservationsTable();
}

// ==========================================
// 8.4 ฟังก์ชันเปิด Modal Drill-down
// 🔥 อัปเดต: แสดงประวัติทั้งหมด (ไม่เช็คแค่ status='reserved') 
//           เพื่อให้เห็นรายการที่ถูกตัดยอดสร้าง PO ไปแล้วด้วย
// ==========================================
async function openReservationDetail(grade, size) {
    const modal = document.getElementById('modalReservationDetail');
    const title = document.getElementById('resDetailTitle');
    const body = document.getElementById('resDetailBody');
    if (!modal || !body) return;

    // แสดง Loading ก่อน
    title.innerHTML = `📋 รายละเอียดการจอง: ${escHtml(grade)} (Size ${size})`;
    body.innerHTML = '<div style="text-align:center;padding:20px;">กำลังโหลดประวัติ...</div>';
    modal.classList.add('show');

    try {
        // 1. ดึงข้อมูลการจอง (🔥 เอาเงื่อนไข status='reserved' ออก 
        //    เพื่อดึงประวัติทั้งหมดของเกรดและขนาดนี้)
        const reservations = await fetchAllRowsResv(() =>
            supabase
                .from('roll_reservations')
                .select('*')
                .eq('grade', grade)
                .eq('size', size) 
                // .eq('status', 'reserved') // ❌ ลบหรือคอมเมนต์บรรทัดนี้ทิ้ง
                .order('created_at', { ascending: false })
        );

        const resList = reservations || [];

        // ถ้าดึงจาก DB แล้วไม่มีข้อมูลจริงๆ (หรือ Type ไม่ตรง)
        if (resList.length === 0) {
            // ลองค้นหาเฉพาะ grade แล้วเอามากรอง size ใน JS (ป้องกันกรณี size เป็น String)
            const fallbackSearch = await fetchAllRowsResv(() =>
                supabase
                    .from('roll_reservations')
                    .select('*')
                    .eq('grade', grade)
            );
            
            const filteredFallback = fallbackSearch.filter(r => Number(r.size) === Number(size));
            if (filteredFallback.length > 0) {
                resList.push(...filteredFallback);
            }
        }

        if (resList.length === 0) {
            body.innerHTML = `
                <div style="text-align:center; padding:30px; color:#94a3b8;">
                    <p style="font-size:16px; margin-bottom:10px;">ไม่พบประวัติการจองในฐานข้อมูล</p>
                    <p style="font-size:13px;">คุณสามารถเพิ่มรายการจองใหม่ได้โดยกดปุ่มด้านล่าง</p>
                </div>
                <div class="form-actions" style="margin-top:20px; display:flex; gap:8px; justify-content:center;">
                    <button type="button" class="primary" onclick="openAddReservationForm('${escAttr(grade)}', ${size})">➕ เพิ่มรายการจอง</button>
                    <button type="button" onclick="closeModal('modalReservationDetail')">ปิด</button>
                </div>
            `;
            return;
        }

        // 2. ดึง Audit Log (เช่น ประวัติการตัดยอดสร้าง PO)
        let logs = [];
        const resIds = resList.map(d => d.id);
        const logData = await fetchAllRowsResv(() =>
            supabase
                .from('roll_reservation_logs')
                .select('*')
                .in('reservation_id', resIds)
                .order('created_at', { ascending: false })
        );
        logs = logData || [];

        // เอาเฉพาะ log ที่เป็นการตัดยอด (complete) หรือคืนยอด (restore)
        const extraLogs = logs.filter(l => l.action_type === 'complete' || l.action_type === 'restore');

        // 3. คำนวณยอดรวม
        const totalIncrease = resList
            .filter(r => (Number(r.quantity) || 0) > 0)
            .reduce((s, r) => s + Number(r.quantity), 0);
        const totalDecrease = resList
            .filter(r => (Number(r.quantity) || 0) < 0)
            .reduce((s, r) => s + Math.abs(Number(r.quantity)), 0);
        const totalPOCut = extraLogs
            .filter(l => l.action_type === 'complete' && (Number(l.qty_change) || 0) < 0)
            .reduce((s, l) => s + Math.abs(Number(l.qty_change)), 0);
        
        const netTotal = totalIncrease - totalDecrease - totalPOCut;

        // 4. สร้าง HTML
        let html = `
            <div style="background:#f0f9ff; padding:16px; border-radius:8px; margin-bottom:16px; border:1px solid #bae6fd;">
                <h4 style="margin:0 0 8px; font-size:15px; color:#0369a1;">📦 สรุปยอด: ${escHtml(grade)} (Size ${size})</h4>
                <div style="font-size:14px; color:#0c4a6e; line-height:1.9;">
                    ยอดจองรวม: <b style="color:#0284c7;">${totalIncrease} ม้วน</b><br>
                    ${totalDecrease > 0 ? `ปรับลด/คืน: <b style="color:#dc2626;">-${totalDecrease} ม้วน</b><br>` : ''}
                    ${totalPOCut > 0 ? `ตัดจ่าย (สร้าง PO): <b style="color:#dc2626;">-${totalPOCut} ม้วน</b><br>` : ''}
                    <span style="font-size:15px;">ยอดคงเหลือสุทธิ: <b style="font-size:20px; color:#0284c7;">${netTotal} ม้วน</b></span>
                </div>
            </div>

            <h4 style="margin:0 0 10px; font-size:14px; color:#475569;">📜 ประวัติการเคลื่อนไหว</h4>
            <div style="max-height: 400px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 6px;">
                <table class="data-table" style="width:100%; font-size:13px; margin:0;">
                    <thead style="position: sticky; top: 0; background: #f8fafc; z-index: 1; box-shadow: 0 1px 2px rgba(0,0,0,0.05);">
                        <tr>
                            <th style="padding: 10px;">วันที่</th>
                            <th style="padding: 10px;">Supplier</th>
                            <th style="padding: 10px; text-align:right;">จำนวน</th>
                            <th style="padding: 10px;">คุณภาพ</th>
                            <th style="padding: 10px;">ปั๊มลูกค้า</th>
                            <th style="padding: 10px;">ประเภท/สถานะ</th>
                            <th style="padding: 10px;">หมายเหตุ</th>
                        </tr>
                    </thead>
                    <tbody>`;

        // 4.1 แสดงแถวการจอง (ทั้งที่ยัง reserved และที่ถูกเปลี่ยน status แล้ว)
        resList.forEach(r => {
            const dateStr = r.reservation_date
                ? new Date(r.reservation_date).toLocaleDateString('th-TH')
                : '-';
            
            // ถ้าสถานะไม่ใช่ reserved แสดงป้ายกำกับ
            let statusBadge = '';
            if (r.status !== 'reserved') {
                statusBadge = `<span style="background:#e2e8f0; color:#475569; padding:2px 6px; border-radius:4px; font-size:11px;">${r.status}</span>`;
            }
            
            const reason = r.reason_type === 'forecast'
                ? 'ประมาณการสั่งซื้อ'
                : (r.reason_note || 'อื่นๆ');

            const qty = Number(r.quantity) || 0;
            const isDecrease = qty < 0;
            const qtyDisplay = isDecrease
                ? `<span style="color:#dc2626; font-weight:700;">${qty}</span>`
                : `<span style="color:#0284c7; font-weight:700;">+${qty}</span>`;
            const rowStyle = isDecrease ? 'background:#fef2f2;' : '';
            const adjustNote = isDecrease && r.adjust_reason
                ? `<br><small style="color:#dc2626;">เหตุผล: ${escHtml(r.adjust_reason)}</small>`
                : '';

            html += `<tr style="${rowStyle}">
                <td>${dateStr}</td>
                <td style="font-weight:600;color:#475569;">${escHtml(r.supplier || '-')}</td>
                <td style="text-align:right;">${qtyDisplay}</td>
                <td>${r.quality === 'B' ? 'B (NC)' : 'A'}</td>
                <td>${escHtml(r.customer_mark || '-')}</td>
                <td>${escHtml(reason)} ${statusBadge}</td>
                <td>${escHtml(r.remark || '-')}${adjustNote}</td>
            </tr>`;
        });

        // 4.2 แสดงแถวจาก Audit Log (ตัดยอดสร้าง PO)
        extraLogs.forEach(log => {
            const dateStr = new Date(log.created_at).toLocaleDateString('th-TH');
            const qty = Number(log.qty_change) || 0;
            const isDec = qty < 0;
            const actionLabel = log.action_type === 'complete' ? '📄 ตัดยอดสร้าง PO' : '🔄 คืนยอดจอง';
            const refPo = log.reference_po ? ` (Ref: ${escHtml(log.reference_po)})` : '';

            const src = resList.find(r => String(r.id) === String(log.reservation_id));

            html += `<tr style="background:#fff7ed;">
                <td>${dateStr}</td>
                <td style="font-weight:600;color:#475569;">${escHtml(src?.supplier || '-')}</td>
                <td style="text-align:right; color:${isDec ? '#dc2626' : '#166534'}; font-weight:700;">${isDec ? '' : '+'}${qty}</td>
                <td>${src ? (src.quality === 'B' ? 'B (NC)' : 'A') : '-'}</td>
                <td>${escHtml(src?.customer_mark || '-')}</td>
                <td>${actionLabel}${refPo}</td>
                <td>${escHtml(log.reason || '-')}</td>
            </tr>`;
        });

        html += `</tbody></table></div>
            <div class="form-actions" style="margin-top:20px; display:flex; gap:8px; flex-wrap:wrap;">
                <button type="button" class="primary" onclick="openAddReservationForm('${escAttr(grade)}', ${size})">➕ เพิ่มรายการจอง</button>
                <button type="button" onclick="openDecreaseReservationForm('${escAttr(grade)}', ${size})"
                        style="padding:8px 16px; border-radius:6px; border:1px solid #fca5a5; background:#fef2f2; color:#b91c1c; cursor:pointer; font-weight:600;">
                    ➖ ปรับลด / คืนยอดจอง
                </button>
                <button type="button" onclick="closeModal('modalReservationDetail')">ปิด</button>
            </div>`;

        body.innerHTML = html;

    } catch (err) {
        console.error('openReservationDetail error:', err);
        body.innerHTML = `<div style="text-align:center;padding:20px;color:red;">Error: ${err.message}</div>`;
    }
}

// ==========================================
// 8.5 ฟังก์ชันเปิดฟอร์มเพิ่มรายการจอง
// ==========================================
function openAddReservationForm(grade, size) {
    const modalBody = document.getElementById('resDetailBody');
    const modalTitle = document.getElementById('resDetailTitle');
    if (!modalBody) return;

    if (modalTitle) {
        modalTitle.innerHTML = `➕ เพิ่มรายการจอง: ${escHtml(grade)} (Size ${size})`;
    }

    // ดึงรายชื่อ Supplier
    const supList = (typeof alertSupplierCache !== 'undefined' && alertSupplierCache.length > 0)
        ? alertSupplierCache
        : ['EKP', 'MKP', 'SCK'];

    const supOptions = supList.map(s =>
        `<option value="${escAttr(s)}">${escHtml(s)}</option>`
    ).join('');

    let html = `
        <div style="background:#f8fafc; padding:16px; border-radius:8px; border:1px solid #e2e8f0; margin-bottom:16px;">
            <div class="form-grid" style="grid-template-columns: 1fr 1fr; gap: 12px;">

                <label style="font-size:13px; font-weight:600; color:#475569;">📅 วันที่จอง
                    <input type="text" id="addResDate" name="no_autofill_add_res" autocomplete="new-password" readonly
                           style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                </label>

                <label style="font-size:13px; font-weight:600; color:#475569;">🏢 Supplier
                    <select id="addResSupplier"
                            style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                        ${supOptions}
                    </select>
                </label>

                <label style="font-size:13px; font-weight:600; color:#475569;">⚖️ จำนวนม้วน (Quantity)
                    <input type="number" id="addResQty" min="1" step="1" placeholder="0"
                           style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px; font-weight:700; color:#2563eb;">
                </label>

                <label style="font-size:13px; font-weight:600; color:#475569;">🏷️ คุณภาพ (Quality)
                    <select id="addResQuality"
                            style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                        <option value="A">A (ปกติ)</option>
                        <option value="B">B (NC)</option>
                    </select>
                </label>

                <label style="font-size:13px; font-weight:600; color:#475569;">🎯 ปั๊มลูกค้า
                    <select id="addResCustomerMark"
                            style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                        <option value="-">- (ไม่ระบุ)</option>
                        <option value="ปั๊ม BT">ปั๊ม BT</option>
                        <option value="ปั๊ม F">ปั๊ม F</option>
                        <option value="ปั๊ม KTP">ปั๊ม KTP</option>
                        <option value="NC">NC</option>
                    </select>
                </label>

                <label style="font-size:13px; font-weight:600; color:#475569;">📌 ประเภทการจอง
                    <select id="addResReasonType" onchange="toggleResReasonNote()"
                            style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                        <option value="forecast">ประมาณการสั่งซื้อ</option>
                        <option value="other">อื่นๆ (ระบุเหตุผล)</option>
                    </select>
                </label>

                <label id="addResReasonNoteWrap" class="hidden"
                       style="font-size:13px; font-weight:600; color:#475569; grid-column: 1 / -1;">
                    📝 เหตุผล (กรณีเลือกอื่นๆ)
                    <input type="text" id="addResReasonNote" placeholder="เช่น ลูกค้าสั่งเพิ่ม"
                           style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                </label>

                <label style="font-size:13px; font-weight:600; color:#475569; grid-column: 1 / -1;">
                    📝 หมายเหตุเพิ่มเติม
                    <input type="text" id="addResRemark" placeholder="ระบุหมายเหตุ (ถ้ามี)"
                           style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                </label>

            </div>
        </div>

        <div class="form-actions" style="margin-top:20px; border-top:1px solid #e2e8f0; padding-top:16px;">
            <button type="button" onclick="openReservationDetail('${escAttr(grade)}', ${size})"
                    style="padding:8px 16px; border-radius:6px; border:1px solid #cbd5e1; background:#f8fafc; cursor:pointer;">
                ย้อนกลับ
            </button>
            <button type="button" class="primary" onclick="saveReservation('${escAttr(grade)}', ${size})"
                    style="padding:8px 20px; border-radius:6px;">
                💾 บันทึกการจอง
            </button>
        </div>
    `;

    modalBody.innerHTML = html;

    // ตั้งค่าวันที่ + Flatpickr
    const dateInput = document.getElementById('addResDate');
    if (dateInput) {
        dateInput.value = getTodayISO();
        if (window.flatpickrInstances && !window.flatpickrInstances['addResDate']) {
            window.flatpickrInstances['addResDate'] = flatpickr(dateInput, {
                locale: "th",
                dateFormat: "Y-m-d",
                allowInput: false,
                disableMobile: true
            });
        }
    }
}

// ==========================================
// 8.6 ฟังก์ชันสลับช่องเหตุผล
// ==========================================
function toggleResReasonNote() {
    const type = document.getElementById('addResReasonType')?.value;
    const noteWrap = document.getElementById('addResReasonNoteWrap');
    if (noteWrap) {
        noteWrap.classList.toggle('hidden', type !== 'other');
    }
}

// ==========================================
// V.6.6: ยอดคงเหลือจริงของแต่ละรายการจอง
//   = จำนวนที่จอง + ยอดปรับลด (รายการลูกที่ parent = รายการนี้) + ยอดตัดจาก PO (log 'complete')
//   ใช้กับปุ่ม "ปรับลด/คืนยอด" เพื่อให้เห็นรายการที่ตัดบางส่วนแล้วแต่ยังเหลือยอด
// ==========================================
async function getResRemainingMap(rows) {
    const map = {};
    (rows || []).forEach(r => { map[r.id] = Number(r.quantity) || 0; });
    const ids = (rows || []).map(r => r.id);
    const CH = 100;
    for (let i = 0; i < ids.length; i += CH) {
        const part = ids.slice(i, i + CH);
        const { data: kids, error: e1 } = await supabase
            .from('roll_reservations')
            .select('parent_reservation_id, quantity')
            .in('parent_reservation_id', part);
        if (e1) throw e1;
        (kids || []).forEach(k => { map[k.parent_reservation_id] += Number(k.quantity) || 0; });

        const { data: logs, error: e2 } = await supabase
            .from('roll_reservation_logs')
            .select('reservation_id, qty_change')
            .eq('action_type', 'complete')
            .in('reservation_id', part);
        if (e2) throw e2;
        (logs || []).forEach(l => { map[l.reservation_id] += Number(l.qty_change) || 0; });
    }
    return map;
}

// ==========================================
// 8.7 ฟังก์ชันบันทึกข้อมูล
// ==========================================
async function saveReservation(grade, size) {
    const qty = Number(document.getElementById('addResQty')?.value);
    const resDate = document.getElementById('addResDate')?.value;
    const supplier = document.getElementById('addResSupplier')?.value;
    const quality = document.getElementById('addResQuality')?.value;
    const customerMark = document.getElementById('addResCustomerMark')?.value;
    const reasonType = document.getElementById('addResReasonType')?.value;
    const reasonNote = document.getElementById('addResReasonNote')?.value || '';
    const remark = document.getElementById('addResRemark')?.value || '';

    if (!qty || qty <= 0) return showToast('กรุณากรอกจำนวนม้วนมากกว่า 0', 'warn');
    if (!resDate) return showToast('กรุณาเลือกวันที่จอง', 'warn');
    if (!supplier) return showToast('กรุณาเลือก Supplier', 'warn');
    if (reasonType === 'other' && !reasonNote.trim()) return showToast('กรุณาระบุเหตุผล (กรณีเลือกอื่นๆ)', 'warn');

    const btn = event.target;
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '⏳ กำลังบันทึก...';

    try {
        // V.6.6 FIX: รับ id ของแถวที่เพิ่ง insert โดยตรง (เดิมค้นหา "แถวล่าสุด" ซึ่งอาจผิดแถวถ้ามีคนบันทึกพร้อมกัน)
        const { data: newData, error } = await supabase.from('roll_reservations').insert({
            reservation_date: resDate,
            grade: grade,
            size: size,
            supplier: supplier,
            quantity: qty,
            quality: quality,
            customer_mark: customerMark,
            reason_type: reasonType,
            reason_note: reasonNote,
            remark: remark,
            adjust_type: 'increase',
            status: 'reserved',
            created_by: currentUser?.id || null
        }).select('id').single();

        if (error) throw error;

        if (newData?.id) {
            await logReservationAction(newData.id, 'reserve', qty, null, 'สร้างรายการจองใหม่');
        }

        showToast('✅ บันทึกการจองสำเร็จ', 'ok');
        await loadReservations();
        await openReservationDetail(grade, size);

    } catch (err) {
        console.error('saveReservation error:', err);
        showToast('บันทึกไม่สำเร็จ: ' + err.message, 'err');
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
}

// ==========================================
// 8.8 ฟังก์ชันเปิดฟอร์มปรับลด/คืนยอดจอง
// ==========================================
async function openDecreaseReservationForm(grade, size) {
    const modalBody = document.getElementById('resDetailBody');
    const modalTitle = document.getElementById('resDetailTitle');
    if (!modalBody) return;

    if (modalTitle) {
        modalTitle.innerHTML = `➖ ปรับลด / คืนยอดจอง: ${escHtml(grade)} (Size ${size})`;
    }

    modalBody.innerHTML = '<div style="text-align:center;padding:20px;">กำลังโหลดรายการจอง...</div>';

    try {
        const { data, error } = await supabase
            .from('roll_reservations')
            .select('*')
            .eq('grade', grade)
            .eq('size', size)
            .gt('quantity', 0)
            .order('created_at', { ascending: false });

        if (error) throw error;

        // V.6.6 FIX: ไม่กรองด้วย status แล้ว — ใช้ "ยอดคงเหลือจริง" แทน
        // (เดิม PO ตัดยอดบางส่วนแล้วสถานะเป็น completed ทำให้รายการที่ยังเหลือยอดหายจากรายการนี้)
        const remMap = await getResRemainingMap(data || []);
        const usable = (data || []).filter(r => (remMap[r.id] || 0) > 0);

        if (usable.length === 0) {
            modalBody.innerHTML = `<div style="text-align:center;padding:30px;color:#94a3b8;">ไม่มียอดจองให้ปรับลด</div>`;
            return;
        }

        const srcOptions = usable.map(r => {
            const rem = remMap[r.id] || 0;
            const dateStr = r.reservation_date
                ? new Date(r.reservation_date).toLocaleDateString('th-TH')
                : '-';
            const qualityLabel = r.quality === 'B' ? 'B(NC)' : 'A';
            const remText = rem === Number(r.quantity) ? `${rem} ม้วน` : `เหลือ ${rem} ม้วน (จองไว้ ${r.quantity})`;
            const label = `${dateStr} · ${r.supplier} · ${remText} · ${qualityLabel} · ${r.customer_mark || '-'}`;
            return `<option value="${r.id}" data-qty="${rem}" data-supplier="${escAttr(r.supplier || '')}">
                        ${escHtml(label)}
                    </option>`;
        }).join('');

        let html = `
            <div style="background:#fef2f2; padding:16px; border-radius:8px; border:1px solid #fecaca; margin-bottom:16px;">
                <div style="font-size:13px; color:#991b1b; margin-bottom:14px; line-height:1.6;">
                    ⚠️ การปรับลดจะ<b>ไม่ลบข้อมูลเดิม</b> แต่จะสร้างรายการใหม่เป็นยอดติดลบ
                    เพื่อเก็บประวัติการคืน/ยืมไว้ตรวจสอบย้อนหลัง
                </div>

                <div class="form-grid" style="grid-template-columns: 1fr; gap:14px;">

                    <label style="font-size:13px; font-weight:600; color:#475569;">
                        📋 เลือกรายการจองต้นทางที่จะหัก
                        <select id="decSourceId" onchange="onDecreaseSourceChange()"
                                style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                            ${srcOptions}
                        </select>
                    </label>

                    <label style="font-size:13px; font-weight:600; color:#475569;">
                        ⚖️ จำนวนที่ต้องการลด (ม้วน)
                        <input type="number" id="decQty" min="1" step="1" placeholder="0"
                               style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px; font-weight:700; color:#dc2626;">
                        <small id="decQtyHint" style="color:#64748b; font-weight:400;"></small>
                    </label>

                    <label style="font-size:13px; font-weight:600; color:#475569;">
                        📌 เหตุผลการปรับลด
                        <select id="decAdjustReason"
                                style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                            <option value="ผู้ขายขอคืน">ผู้ขายขอคืน</option>
                            <option value="ยืมไปส่งเจ้าอื่น">ยืมไปส่งเจ้าอื่น</option>
                            <option value="ยกเลิกการจอง">ยกเลิกการจอง</option>
                            <option value="ปรับปรุงข้อมูลผิดพลาด">ปรับปรุงข้อมูลผิดพลาด</option>
                            <option value="other">อื่นๆ (ระบุ)</option>
                        </select>
                    </label>

                    <label id="decReasonNoteWrap" class="hidden"
                           style="font-size:13px; font-weight:600; color:#475569;">
                        📝 ระบุเหตุผล (กรณีเลือกอื่นๆ)
                        <input type="text" id="decReasonNote" placeholder="เช่น คืนเพราะคุณภาพไม่ผ่าน"
                               style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                    </label>

                    <label style="font-size:13px; font-weight:600; color:#475569;">
                        📝 หมายเหตุเพิ่มเติม
                        <input type="text" id="decRemark" placeholder="ระบุหมายเหตุ (ถ้ามี)"
                               style="width:100%; margin-top:4px; padding:8px; border:1px solid #cbd5e1; border-radius:6px;">
                    </label>

                </div>
            </div>

            <div class="form-actions" style="margin-top:20px; border-top:1px solid #e2e8f0; padding-top:16px; display:flex; gap:8px;">
                <button type="button" onclick="openReservationDetail('${escAttr(grade)}', ${size})"
                        style="padding:8px 16px; border-radius:6px; border:1px solid #cbd5e1; background:#f8fafc; cursor:pointer;">
                    ย้อนกลับ
                </button>
                <button type="button" onclick="saveDecreaseReservation('${escAttr(grade)}', ${size})"
                        style="padding:8px 20px; border-radius:6px; background:#dc2626; color:#fff; border:none; cursor:pointer; font-weight:600;">
                    💾 บันทึกการปรับลด
                </button>
            </div>
        `;

        modalBody.innerHTML = html;

        const sel = document.getElementById('decAdjustReason');
        if (sel) {
            sel.addEventListener('change', () => {
                const wrap = document.getElementById('decReasonNoteWrap');
                if (wrap) wrap.classList.toggle('hidden', sel.value !== 'other');
            });
        }

        onDecreaseSourceChange();

    } catch (err) {
        console.error('openDecreaseReservationForm error:', err);
        modalBody.innerHTML = `<div style="text-align:center;padding:20px;color:red;">Error: ${err.message}</div>`;
    }
}

// ==========================================
// 8.9 อัปเดต hint เมื่อเลือกรายการต้นทาง
// ==========================================
function onDecreaseSourceChange() {
    const sel = document.getElementById('decSourceId');
    const qtyInput = document.getElementById('decQty');
    const hint = document.getElementById('decQtyHint');
    if (!sel || !qtyInput) return;

    const opt = sel.options[sel.selectedIndex];
    const maxQty = Number(opt?.dataset?.qty || 0);

    qtyInput.max = maxQty;
    if (hint) hint.textContent = `สูงสุดที่ลดได้: ${maxQty} ม้วน (จากรายการที่เลือก)`;

    if (Number(qtyInput.value) > maxQty) {
        qtyInput.value = maxQty;
    }
}

// ==========================================
// 8.10 บันทึกการปรับลด/คืนยอดจอง
// ==========================================
async function saveDecreaseReservation(grade, size) {
    const sourceId = document.getElementById('decSourceId')?.value;
    const decQty = Number(document.getElementById('decQty')?.value);
    const adjustReasonSel = document.getElementById('decAdjustReason')?.value;
    const reasonNote = document.getElementById('decReasonNote')?.value || '';
    const remark = document.getElementById('decRemark')?.value || '';

    if (!sourceId) return showToast('กรุณาเลือกรายการจองต้นทาง', 'warn');
    if (!decQty || decQty <= 0) return showToast('กรุณากรอกจำนวนที่ต้องการลดมากกว่า 0', 'warn');

    if (adjustReasonSel === 'other' && !reasonNote.trim()) {
        return showToast('กรุณาระบุเหตุผล (กรณีเลือกอื่นๆ)', 'warn');
    }

    const adjustReason = adjustReasonSel === 'other'
        ? reasonNote.trim()
        : adjustReasonSel;

    const btn = event.target;
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '⏳ กำลังบันทึก...';

    try {
        const { data: srcData, error: srcErr } = await supabase
            .from('roll_reservations')
            .select('*')
            .eq('id', sourceId)
            .single();

        if (srcErr) throw srcErr;
        if (!srcData) throw new Error('ไม่พบรายการต้นทาง');

        const remMap = await getResRemainingMap([srcData]);
        const srcQty = remMap[srcData.id] || 0;
        if (decQty > srcQty) {
            throw new Error(`จำนวนที่ลด (${decQty}) มากกว่ายอดคงเหลือของรายการต้นทาง (${srcQty})`);
        }

        const { data: newDecData, error } = await supabase.from('roll_reservations').insert({
            reservation_date: getTodayISO(),
            grade: grade,
            size: size,
            supplier: srcData.supplier,
            quantity: -Math.abs(decQty),
            quality: srcData.quality,
            customer_mark: srcData.customer_mark,
            reason_type: 'other',
            reason_note: `ปรับลด: ${adjustReason}`,
            adjust_type: 'decrease',
            adjust_reason: adjustReason,
            parent_reservation_id: sourceId,
            remark: remark,
            status: 'reserved',
            created_by: currentUser?.id || null
        }).select('id').single();

        if (error) throw error;

        if (newDecData?.id) {
            await logReservationAction(newDecData.id, 'decrease', -Math.abs(decQty), null, adjustReason);
        }

        showToast(`✅ ปรับลด ${decQty} ม้วน สำเร็จ`, 'ok');
        await loadReservations();
        await openReservationDetail(grade, size);

    } catch (err) {
        console.error('saveDecreaseReservation error:', err);
        showToast('บันทึกไม่สำเร็จ: ' + err.message, 'err');
        btn.disabled = false;
        btn.innerHTML = originalText;
    }
}

// ==========================================
// 8.11 รีเซ็ตข้อมูลการจองทั้งหมด
// ==========================================
async function resetReservations() {
    // V.6.5: จำกัดเฉพาะผู้ดูแลระบบ + ต้องยืนยันด้วยรหัสผ่านของตัวเอง
    if (typeof isAdmin === 'function' && !isAdmin()) {
        showToast('เฉพาะผู้ดูแลระบบเท่านั้นที่รีเซ็ตการจองได้', 'err');
        return;
    }

    if (!confirm('⚠️ คุณต้องการลบข้อมูลการจองทั้งหมดและเริ่มนับ 1 ใหม่ใช่หรือไม่?\n\n(ข้อมูลประวัติการจองจะหายไปทั้งหมด และยอดใน Matrix จะกลายเป็น 0)')) return;

    const pwd = prompt('🔒 กรุณาใส่รหัสผ่านของคุณเพื่อยืนยันการรีเซ็ตการจอง:');
    if (!pwd) return;

    try {
        const tempClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
        });
        const { data: vData, error: vErr } = await tempClient.auth.signInWithPassword({
            email: currentUser?.email || '',
            password: pwd
        });
        if (vErr || !vData?.user) {
            showToast('รหัสผ่านไม่ถูกต้อง — ยกเลิกการรีเซ็ต', 'err');
            return;
        }
        try { await tempClient.auth.signOut(); } catch (e) { /* ignore */ }
    } catch (e) {
        showToast('ตรวจรหัสผ่านไม่สำเร็จ: ' + e.message, 'err');
        return;
    }

    try {
        const { error } = await supabase
            .from('roll_reservations')
            .delete()
            .neq('id', '00000000-0000-0000-0000-000000000000');

        if (error) throw error;

        showToast('✅ รีเซ็ตข้อมูลการจองเรียบร้อยแล้ว', 'ok');
        await loadReservations();
    } catch (err) {
        console.error('Reset reservations error:', err);
        showToast('รีเซ็ตไม่สำเร็จ: ' + err.message, 'err');
    }
}

// ==========================================
// 8.11b รีเซ็ตการจองรายเกรดแกรม (ทุก Size ทุกลูกค้า) — เฉพาะผู้ดูแลระบบ + ยืนยันรหัสผ่าน
// ==========================================
async function resetReservationGrade(grade) {
    if (typeof isAdmin === 'function' && !isAdmin()) {
        showToast('เฉพาะผู้ดูแลระบบเท่านั้นที่รีเซ็ตการจองได้', 'err');
        return;
    }
    // นับจำนวนที่จะถูกลบจากฐานข้อมูลจริง (ทุกวันที่)
    let rows = [];
    try {
        rows = await fetchAllRowsResv(() => supabase.from('roll_reservations').select('id, size, quantity').eq('grade', grade).order('id', { ascending: true }));
    } catch (e) { showToast('ตรวจจำนวนการจองไม่สำเร็จ: ' + e.message, 'err'); return; }
    if (!rows.length) { showToast(`${grade} ไม่มีข้อมูลการจองให้รีเซ็ต`, 'info'); return; }
    const sizes = [...new Set(rows.map(r => Number(r.size)))].sort((a, b) => a - b);
    const qty = rows.reduce((a, r) => a + (Number(r.quantity) || 0), 0);

    const pwd = await new Promise(resolve => {
        const row = (k, v) => `<div style="display:flex;gap:12px;padding:9px 0;border-bottom:1px solid #e2e8f0"><div style="width:130px;color:#64748b">${k}</div><div style="flex:1;font-weight:700">${v}</div></div>`;
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);backdrop-filter:blur(3px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px';
        ov.innerHTML = `<div style="background:#fff;color:#14224d;border-radius:18px;width:500px;max-width:100%;box-shadow:0 20px 50px rgba(0,0,0,.35);overflow:hidden;font-size:15px">
            <div style="background:linear-gradient(120deg,#b42318,#e5484d);color:#fff;padding:14px 20px;font-size:18px;font-weight:700">↺ รีเซ็ตการจอง เกรดแกรม ${escHtml(grade)}</div>
            <div style="padding:8px 20px 4px">
                ${row('เกรดแกรม', escHtml(grade))}
                ${row('ลูกค้า', 'ทั้งหมด')}
                ${row('จำนวนที่จะลบ', `${rows.length.toLocaleString()} แถว · รวม ${qty.toLocaleString()} ม้วน (Size ${escHtml(sizes.join(', '))})`)}
                ${row('ผลลัพธ์', `การจองของ ${escHtml(grade)} ทุก Size กลับเป็น 0 / เริ่มนับ 1 ใหม่`)}
            </div>
            <div style="padding:8px 20px 0;color:#b42318;font-size:13.5px">⚠ ลบแล้วกู้คืนไม่ได้ · ต้องใส่รหัสผ่านของคุณเพื่อยืนยัน</div>
            <div style="padding:10px 20px 0"><input type="password" id="_rgPwd" placeholder="รหัสผ่านของคุณ" autocomplete="current-password" style="width:100%;height:38px;border:1px solid #cbd5e1;border-radius:10px;padding:0 12px;font:inherit;box-sizing:border-box"></div>
            <div style="display:flex;gap:10px;justify-content:flex-end;padding:14px 20px 18px">
                <button type="button" id="_rgCancel" style="padding:9px 20px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;font:inherit;cursor:pointer">ยกเลิก</button>
                <button type="button" id="_rgOk" style="padding:9px 22px;border-radius:12px;border:0;background:#d64545;color:#fff;font:inherit;font-weight:700;cursor:pointer">ยืนยันรีเซ็ต</button>
            </div></div>`;
        const done = v => { ov.remove(); resolve(v); };
        document.body.appendChild(ov);
        const inp = ov.querySelector('#_rgPwd');
        ov.querySelector('#_rgCancel').onclick = () => done(null);
        ov.querySelector('#_rgOk').onclick = () => done(inp.value || null);
        inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(inp.value || null); if (e.key === 'Escape') done(null); });
        inp.focus();
    });
    if (!pwd) return;

    try {
        const tempClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
        });
        const { data: vData, error: vErr } = await tempClient.auth.signInWithPassword({ email: currentUser?.email || '', password: pwd });
        if (vErr || !vData?.user) { showToast('รหัสผ่านไม่ถูกต้อง — ยกเลิกการรีเซ็ต', 'err'); return; }
        try { await tempClient.auth.signOut(); } catch (e) { /* ignore */ }
    } catch (e) {
        showToast('ตรวจรหัสผ่านไม่สำเร็จ: ' + e.message, 'err');
        return;
    }

    try {
        const { error } = await supabase.from('roll_reservations').delete().eq('grade', grade);
        if (error) throw error;
        showToast(`✅ รีเซ็ตการจอง ${grade} เรียบร้อยแล้ว (${rows.length} แถว)`, 'ok');
        await loadReservations();
    } catch (err) {
        console.error('Reset reservation grade error:', err);
        showToast('รีเซ็ตไม่สำเร็จ: ' + err.message, 'err');
    }
}

// ==========================================
// 8.12 Export ฟอร์มเปล่า (สำหรับกรอกใหม่)
// ==========================================
function exportReservationForm() {
    const headers = [
        'วันที่จอง', 'Gradegrams', 'Size', 'Supplier',
        'จำนวน (ม้วน)', 'คุณภาพ', 'ปั๊มลูกค้า', 'ประเภท',
        'หมายเหตุ', 'สถานะ', 'การเคลื่อนไหว'
    ];

    const sampleRow = [
        '2026-11-14', 'CA125', 44, 'EKP',
        5, 'A', 'ปั๊ม BT', 'ประมาณการ',
        'ตัวอย่างการกรอก', 'จองอยู่', 'ปกติ'
    ];

    const wsData = [headers, sampleRow];
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    ws['!cols'] = [
        {wch: 14}, {wch: 12}, {wch: 8}, {wch: 10}, {wch: 12},
        {wch: 10}, {wch: 15}, {wch: 18}, {wch: 25}, {wch: 12}, {wch: 15}
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ReservationForm');

    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `reservation_form_${today}.xlsx`);

    showToast('✅ Export ฟอร์มสำเร็จ', 'ok');
}

// ==========================================
// 8.13 Export ข้อมูลการจอง — ตรงกับตารางที่แสดง (สะสมถึงวันที่เลือก)
//   V.6.6: เดิม export เฉพาะรายการของ "วันนั้น" แต่ตารางแสดงยอดสะสม ตัวเลขจึงไม่ตรงกัน
//   ตอนนี้: export ทุกรายการจองถึงวันที่เลือก (ตามตัวกรองลูกค้า + แท็บเกรดที่เลือก)
//   พร้อมคอลัมน์ "ตัดยอดแล้ว" และ "คงเหลือ" — ผลรวม "คงเหลือ" ต่อเกรด/ไซส์ = ตัวเลขในตาราง
// ==========================================
function resGradeInGroup(gradeName, group) {
    const gn = String(gradeName || '').toUpperCase();
    if (group === 'ALL') return true;
    if (group === 'FSC') return gn.includes('F');
    return gn.startsWith(group) && !gn.includes('F');
}

function exportReservationData() {
    const filterDate = document.getElementById('reservationDate')?.value || '';
    const group = resState.gradeFilter;

    let rows = (resState.data || []).filter(r => resGradeInGroup(r.grade, group));
    if (resState.customers.length) {
        rows = rows.filter(r => resState.customers.includes((r.customer_mark || '-').trim() || '-'));
    }

    if (rows.length === 0) {
        return showToast(`ไม่พบข้อมูลการจอง${filterDate ? ' ถึงวันที่ ' + filterDate : ''}`, 'warn');
    }

    // ยอดที่ถูกตัดจาก PO ต่อรายการ (log complete ที่โหลดมาแล้วถึงวันที่เลือก)
    const doneById = {};
    (resState.logs || []).forEach(l => {
        doneById[l.reservation_id] = (doneById[l.reservation_id] || 0) + (Number(l.qty_change) || 0);
    });

    rows = [...rows].sort((a, b) =>
        String(a.reservation_date).localeCompare(String(b.reservation_date)) ||
        String(a.grade).localeCompare(String(b.grade)) ||
        (Number(a.size) - Number(b.size)));

    const headers = [
        'วันที่จอง', 'Gradegrams', 'Size', 'Supplier',
        'จำนวน (ม้วน)', 'คุณภาพ', 'ปั๊มลูกค้า', 'ประเภท',
        'หมายเหตุ', 'สถานะ', 'การเคลื่อนไหว',
        'ตัดยอดแล้ว (ม้วน)', 'คงเหลือ (ม้วน)'
    ];

    const cellTotals = {};
    const dataRows = rows.map(r => {
        const qty = Number(r.quantity) || 0;
        const done = doneById[r.id] || 0;          // ค่าติดลบ (ตัดยอดแล้ว)
        const remain = qty + done;

        let qType = 'ปกติ';
        if (r.adjust_type === 'decrease') qType = 'ปรับลด/คืน';

        let statusText = 'จองอยู่';
        if (r.status !== 'reserved') statusText = remain <= 0 ? 'ตัดยอดครบ' : 'ตัดยอดบางส่วน';

        const key = `${r.grade}|${r.size}`;
        cellTotals[key] = (cellTotals[key] || 0) + remain;

        return [
            r.reservation_date ? String(r.reservation_date).slice(0, 10) : '-',
            r.grade || '-',
            r.size || '-',
            r.supplier || '-',
            qty,
            r.quality === 'B' ? 'B' : 'A',
            r.customer_mark || '-',
            r.reason_type === 'forecast' ? 'ประมาณการ' : (r.reason_note || 'อื่นๆ'),
            r.remark || '-',
            statusText,
            qType,
            done,
            remain
        ];
    });

    const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows]);
    ws['!cols'] = [
        {wch: 14}, {wch: 12}, {wch: 8}, {wch: 10}, {wch: 12},
        {wch: 10}, {wch: 15}, {wch: 18}, {wch: 25}, {wch: 14}, {wch: 15},
        {wch: 16}, {wch: 14}
    ];

    // ชีทสรุป: ตรงกับตัวเลขในตาราง Matrix
    const sumRows = Object.keys(cellTotals).sort().map(k => {
        const [g, sz] = k.split('|');
        return [g, Number(sz), cellTotals[k]];
    }).filter(r => r[2] !== 0);
    const ws2 = XLSX.utils.aoa_to_sheet([['Gradegrams', 'Size', 'คงเหลือ (ม้วน)'], ...sumRows]);
    ws2['!cols'] = [{wch: 14}, {wch: 8}, {wch: 16}];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ReservationData');
    XLSX.utils.book_append_sheet(wb, ws2, 'สรุปตามเกรด-ไซส์');

    XLSX.writeFile(wb, `reservation_data_asof_${filterDate || 'all'}.xlsx`);

    showToast(`✅ Export ข้อมูลสะสมถึง ${filterDate || 'ปัจจุบัน'} จำนวน ${rows.length} รายการ สำเร็จ`, 'ok');
}

// ==========================================
// 8.14 Import ตารางการจองจาก Excel
// ==========================================
// V.6.5 FIX: Import ตารางการจอง
//  - ไม่แตะแถบฟิลเตอร์ (เดิมใช้ previousElementSibling ทำให้แถบฟิลเตอร์ถูกล้าง)
//  - กัน Import ซ้ำ (เทียบกับรายการที่มีอยู่แล้วในวันเดียวกัน)
//  - เขียน log 'reserve' ให้ทุกรายการ
//  - รองรับวันที่แบบเลข Excel / พ.ศ. / dd/mm/yyyy / yyyy-mm-dd
let _resImporting = false;

function resParseImportDate(v) {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
    if (typeof v === 'number' && v > 20000 && v < 80000) {            // เลข serial ของ Excel
        const d = new Date(Math.round((v - 25569) * 86400 * 1000));
        return d.toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);       // dd/mm/yyyy
    let y, mo, d;
    if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else {
        m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);        // yyyy-mm-dd
        if (!m) return null;
        y = +m[1]; mo = +m[2]; d = +m[3];
    }
    if (y > 2400) y -= 543;                                              // พ.ศ. → ค.ศ.
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function resImportKey(r) {
    return [r.reservation_date, r.grade, Number(r.size), r.supplier || '', Number(r.quantity),
            r.quality, (r.customer_mark || '-').trim(), r.reason_type, (r.remark || '').trim()].join('|');
}

async function importReservations(event) {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    if (_resImporting) { showToast('กำลัง Import อยู่ กรุณารอสักครู่', 'warn'); input.value = ''; return; }
    _resImporting = true;
    showToast('⏳ กำลังอ่านไฟล์ Import...', 'info', 2500);

    try {
        const data = await file.arrayBuffer();
        const wb = XLSX.read(data, { type: 'array' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        if (!rows.length) throw new Error('ไฟล์ไม่มีข้อมูล');

        const payload = [];
        const errors = [];

        // จับคู่เกรดกับ Master (รองรับพิมพ์ต่างรูปแบบ เช่น CA85 → CA085) และข้ามรายการที่ไม่มีใน Master
        // (รายการที่ไม่มีใน Master จะไม่แสดงในตาราง Matrix ทำให้ยอดจองหายจากสายตา)
        await ensureMasterDataLoaded();
        const masterGradeMap = new Map();
        const masterPairs = new Set();
        ((window.fcState && window.fcState.masterData) || []).forEach(m => {
            const g = m.grade + m.gram;
            masterGradeMap.set(typeof normalizeGrade === 'function' ? normalizeGrade(g) : g, g);
            masterPairs.add(`${g}|${Number(m.size)}`);
        });

        rows.forEach((row, idx) => {
            const rowNum = idx + 2;
            const isoDate = resParseImportDate(row['วันที่จอง']);
            let grade = String(row['Gradegrams'] || '').trim().toUpperCase();
            const size = Number(row['Size']);
            const qty = Number(row['จำนวน (ม้วน)']);

            if (grade && masterGradeMap.size) {
                const exact = masterGradeMap.get(typeof normalizeGrade === 'function' ? normalizeGrade(grade) : grade);
                if (exact) grade = exact;
                if (size && !masterPairs.has(`${grade}|${size}`)) {
                    errors.push(`แถว ${rowNum}: ไม่พบ ${grade} ไซส์ ${size} ใน Master Data`);
                    return;
                }
            }

            if (!isoDate || !grade || !size || isNaN(qty) || qty === 0) {
                errors.push(`แถว ${rowNum}: ข้อมูลไม่ครบหรือวันที่ไม่ถูกต้อง (วันที่/Grade/Size/จำนวน)`);
                return;
            }

            const qualityStr = String(row['คุณภาพ'] || 'A').trim().toUpperCase();
            const quality = qualityStr.includes('B') ? 'B' : 'A';

            const reasonTypeStr = String(row['ประเภท'] || '').trim();
            const reasonType = reasonTypeStr === 'ประมาณการ' ? 'forecast' : 'other';

            payload.push({
                reservation_date: isoDate,
                grade: grade,
                size: size,
                supplier: String(row['Supplier'] || '').trim() || null,
                quantity: qty,
                quality: quality,
                customer_mark: String(row['ปั๊มลูกค้า'] || '-').trim() || '-',
                reason_type: reasonType,
                reason_note: reasonType === 'other' ? reasonTypeStr : null,
                remark: String(row['หมายเหตุ'] || '').trim(),
                adjust_type: 'increase',
                status: 'reserved',
                created_by: currentUser?.id || null
            });
        });

        if (payload.length === 0) {
            throw new Error(`ไม่มีข้อมูลที่สามารถ Import ได้\n${errors.slice(0, 3).join('\n')}`);
        }

        // ---- กัน Import ซ้ำ: เทียบกับรายการที่มีอยู่แล้วในวันที่เดียวกัน ----
        const dates = [...new Set(payload.map(p => p.reservation_date))];
        const existing = await fetchAllRows(() => supabase
            .from('roll_reservations')
            .select('reservation_date, grade, size, supplier, quantity, quality, customer_mark, reason_type, remark')
            .in('reservation_date', dates)
            .order('reservation_date'));
        const existCount = {};
        (existing || []).forEach(r => {
            const k = resImportKey(r);
            existCount[k] = (existCount[k] || 0) + 1;
        });

        const toInsert = [];
        let dupCount = 0;
        payload.forEach(p => {
            const k = resImportKey(p);
            if (existCount[k] > 0) { existCount[k]--; dupCount++; }
            else toInsert.push(p);
        });

        if (dupCount > 0) {
            const msg = `พบรายการที่ซ้ำกับข้อมูลที่มีอยู่แล้ว ${dupCount} จาก ${payload.length} รายการ\n\n` +
                `กด OK = ข้ามรายการซ้ำ และนำเข้าเฉพาะที่เหลือ ${toInsert.length} รายการ\n` +
                `กด Cancel = ยกเลิกการ Import ทั้งหมด`;
            if (!confirm(msg)) { showToast('ยกเลิกการ Import', 'warn'); return; }
        }
        if (toInsert.length === 0) { showToast('ไม่มีรายการใหม่ให้ Import (ซ้ำทั้งหมด)', 'warn', 4000); return; }

        // ---- insert + เขียน log ----
        const CHUNK_SIZE = 500;
        let successCount = 0;
        const newIds = [];

        for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
            const chunk = toInsert.slice(i, i + CHUNK_SIZE);
            const { data: inserted, error } = await supabase.from('roll_reservations').insert(chunk).select('id, quantity');
            if (error) throw error;
            successCount += chunk.length;
            (inserted || []).forEach(r => newIds.push(r));
        }

        try {
            const logs = newIds.map(r => ({
                reservation_id: r.id,
                action_type: 'reserve',
                qty_change: Number(r.quantity),
                reason: 'Import จาก Excel',
                created_by: currentUser?.id || null
            }));
            for (let i = 0; i < logs.length; i += CHUNK_SIZE) {
                const { error: logErr } = await supabase.from('roll_reservation_logs').insert(logs.slice(i, i + CHUNK_SIZE));
                if (logErr) console.warn('Import log error:', logErr);
            }
        } catch (logEx) {
            console.warn('Import log exception:', logEx);
        }

        showToast(`✅ Import สำเร็จ ${successCount} รายการ${dupCount ? ` (ข้ามซ้ำ ${dupCount})` : ''}`, 'ok', 4000);
        if (errors.length > 0) {
            console.warn('Import errors:', errors);
            alert(`Import สำเร็จ ${successCount} รายการ\n\nแต่มีบางแถวที่ข้ามไป (${errors.length} แถว):\n\n${errors.slice(0, 5).join('\n')}${errors.length > 5 ? '\n...' : ''}`);
        }

        await loadReservations();

    } catch (err) {
        console.error('importReservations error:', err);
        alert('Import ไม่สำเร็จ: ' + err.message);
    } finally {
        _resImporting = false;
        input.value = '';
    }
}
