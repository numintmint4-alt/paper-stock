// ════════════════════════════════════════════════════
//  บริหารจัดการคลัง — mgmt.js
//  4 หมวด: รายชื่อพนักงาน (+ป้ายพนักงาน) · ทะเบียนรถโฟล์คลิฟท์ (+ป้ายพิกัดการยก)
//          เอกสารรับทราบระเบียบ · รายการสั่งซื้อเพื่อติดตาม
//  ตาราง: mg_employees / mg_forklifts / mg_ack_docs / mg_orders (สร้างด้วย management.sql)
// ════════════════════════════════════════════════════
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const thai = iso => { const p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 && p[0] ? `${p[2]}/${p[1]}/${+p[0] + 543}` : '-'; };
  const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const thaiLong = iso => { const p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 && p[0] ? `${+p[2]} ${MONTHS[+p[1] - 1]} ${+p[0] + 543}` : '-'; };
  const dayDiff = (a, b) => Math.round((new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 86400000);
  const ymd = (iso, ageOnly) => {           // อายุงาน / อายุ นับถึงวันนี้
    if (!iso) return '';
    const a = new Date(iso + 'T00:00:00'), n = new Date();
    let y = n.getFullYear() - a.getFullYear(), m = n.getMonth() - a.getMonth();
    if (n.getDate() < a.getDate()) m--;
    if (m < 0) { y--; m += 12; }
    return ageOnly ? `${y} ปี` : `${y} ปี ${m} เดือน`;
  };
  const num = v => (v === '' || v == null || isNaN(+v)) ? null : +v;
  const admin = () => { try { return typeof isAdmin === 'function' && isAdmin(); } catch (e) { return false; } };
  const IMG_FK = new URL('img/forklift-sign.png', location.href).href;
  const IMG_RL = new URL('img/rolls-sign.png', location.href).href;

  const CATS = [
    { id: 'E', ico: '👥', t: 'รายชื่อพนักงาน', s: 'ข้อมูลบุคลากรคลัง' },
    { id: 'F', ico: '🚜', t: 'ทะเบียนรถโฟล์คลิฟท์', s: 'ป้ายมาตรฐานพิกัดการยก' },
    { id: 'D', ico: '📝', t: 'เอกสารรับทราบระเบียบ', s: 'ใบเซ็นรับทราบ + PDF' },
    { id: 'O', ico: '📋', t: 'รายการสั่งซื้อเพื่อติดตาม', s: 'งานที่ต้องตามต่อ' }
  ];
  const M = { cat: 'E', built: false, emp: [], fk: [], docs: [], ord: [], err: '',
    eq: '', est: 'all', oq: '', ost: 'all', odept: '', dq: '', dst: 'all', fq: '',
    fkForm: null, docForm: null };

  // ───────── ข้อความแจ้ง / หน้าต่างย่อย ─────────
  function toast(msg, bad) {
    let t = $('mgToast'); if (!t) { t = document.createElement('div'); t.id = 'mgToast'; document.body.appendChild(t); }
    t.className = 'mg-toast' + (bad ? ' bad' : ''); t.textContent = msg; t.style.display = 'block';
    clearTimeout(t._h); t._h = setTimeout(() => { t.style.display = 'none'; }, bad ? 6000 : 2600);
  }
  function openModal(html, wide) {
    closeModal();
    const w = document.createElement('div'); w.id = 'mgMdl'; w.className = 'mg-mdl';
    w.innerHTML = `<div class="mg-mdl-box${wide ? ' wide' : ''}">${html}</div>`;
    w.addEventListener('mousedown', e => { if (e.target === w) closeModal(); });
    w.addEventListener('click', onClick);
    document.body.appendChild(w);
  }
  function closeModal() { const w = $('mgMdl'); if (w) w.remove(); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('mgMdl')) closeModal(); });

  // ───────── พิมพ์ผ่าน iframe ซ่อน (ไม่โดนบล็อกป๊อปอัป) · เลือก "บันทึกเป็น PDF" ในหน้าต่างพิมพ์ได้ ─────────
  function printDoc(title, css, body) {
    const old = $('mgPrintFrame'); if (old) old.remove();
    const f = document.createElement('iframe'); f.id = 'mgPrintFrame';
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
    const d = f.contentWindow.document; d.open();
    d.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)}</title><base href="${esc(location.href)}"><style>${css}</style></head><body>${body}</body></html>`);
    d.close();
    const go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('เปิดหน้าต่างพิมพ์ไม่ได้: ' + e.message, true); } };
    const imgs = [...d.images];
    Promise.all(imgs.map(im => im.complete ? 1 : new Promise(r => { im.onload = im.onerror = r; })))
      .then(() => (d.fonts && d.fonts.ready ? d.fonts.ready : 1)).then(() => setTimeout(go, 250));
  }
  const PRINT_BASE = '*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:"Sarabun","Noto Sans Thai","Tahoma",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}';

  // ═════════ ป้าย (HTML ใช้ทั้งตัวอย่างและพิมพ์) ═════════
  const SIGN_CSS = `
  .sg2{box-sizing:border-box;width:555px;height:785px;background:#0b2a66;border-radius:14px;padding:12px;position:relative;font-family:inherit;overflow:hidden}
  .sg2 .in{box-sizing:border-box;height:100%;background:#f7f8fa;border:4px solid #e8742c;border-radius:16px 80px 80px 16px;position:relative}
  .sg2 .t1{position:absolute;left:0;right:0;top:14px;text-align:center;font-size:32px;font-weight:800;color:#0b2a66;line-height:1.15}
  .sg2 .t2{position:absolute;left:0;right:0;top:60px;text-align:center;font-size:44px;font-weight:900;color:#0b2a66;line-height:1.15}
  .sg2 .ln{position:absolute;left:52px;right:52px;top:126px;height:4px;background:#0b2a66}
  .sg2 .ln:after{content:'';position:absolute;right:0;top:-2px;width:70px;height:8px;background:repeating-linear-gradient(110deg,#e8742c 0 12px,transparent 12px 18px)}
  .sg2 .slot{position:absolute;left:30px;right:30px;top:140px;height:196px;border-radius:18px}
  .sg2 .slot.dash{border:1.5px dashed #b8c4da}
  .sg2 .pill{position:absolute;left:34px;right:34px;top:350px;height:80px;border-radius:24px;background:#0b2a66;color:#fff;text-align:center;font-size:58px;font-weight:900;letter-spacing:3px;line-height:80px;box-shadow:inset 0 0 0 3px #1a3c86;white-space:nowrap;overflow:hidden}
  .sg2 .tab{position:absolute;top:377px;height:26px;width:40px;background:linear-gradient(90deg,#e8742c,#ffb066)}
  .sg2 .dh{position:absolute;left:26px;top:442px;display:flex;align-items:center}
  .sg2 .dh b{background:#1b6b3a;color:#fff;border-radius:0 30px 30px 0;padding:6px 26px 6px 22px;margin-left:-14px;font-size:22px}
  .sg2 .dh .ic{width:56px;height:56px;border-radius:50%;background:#1b6b3a;color:#fff;display:flex;align-items:center;justify-content:center;font-size:26px;border:3px solid #fff;z-index:2}
  .sg2 .dh em{font-style:normal;font-size:13px;color:#0b2a66;margin-left:10px;font-weight:700}
  .sg2 .db{position:absolute;left:34px;top:480px;width:262px;border:2px solid #2e7d4f;border-radius:16px;padding:6px 12px;background:#fff}
  .sg2 .db div{font-size:15.5px;font-weight:800;color:#0b2a66;border-bottom:1.5px dotted #7a9a85;padding:3px 0 3px 30px;position:relative;line-height:1.25}
  .sg2 .db div:last-child{border:0}
  .sg2 .db div:before{content:'✔';position:absolute;left:0;top:5px;width:21px;height:21px;border-radius:50%;background:#1b6b3a;color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center}
  .sg2 .fk{position:absolute;right:22px;top:440px;width:200px;mix-blend-mode:multiply}
  .sg2 .lf{position:absolute;left:30px;right:30px;top:608px;height:128px;border:2px solid #e8742c;border-radius:20px;background:linear-gradient(90deg,#fff 40%,#fdeee0);padding:8px 16px 0 78px;overflow:hidden}
  .sg2 .lf .ic{position:absolute;left:14px;top:12px;width:52px;height:52px;border-radius:50%;background:#e8742c;color:#fff;display:flex;align-items:center;justify-content:center;font-size:24px}
  .sg2 .lf h6{margin:0;color:#c4470a;font-size:18px;font-style:italic;font-weight:900;position:relative;z-index:2}
  .sg2 .lf p{margin:0;color:#c4470a;font-size:20px;font-style:italic;font-weight:900;line-height:1.2;position:relative;z-index:2}
  .sg2 .lf img{position:absolute;right:0;bottom:0;height:88%;opacity:.55}
  .sg2 .chev{position:absolute;left:18px;bottom:-2px;color:#fff;font-size:22px;font-weight:900;letter-spacing:-4px}`;
  function signHTML(f, o) {
    o = o || {};
    const lines = Array.isArray(f.lift_lines) ? f.lift_lines : [];
    const nm = String(f.name || '').trim() || 'ชื่อรถ';
    const fs = nm.length > 12 ? Math.max(34, Math.floor(58 * 12 / nm.length)) : 58;
    const det = [
      f.weight_tail != null && f.weight_tail !== '' ? `น้ำหนักเหล็กท้ายรถ ${f.weight_tail} ตัน` : '',
      f.mast_height != null && f.mast_height !== '' ? `เสายกสูง ${f.mast_height} เมตร` : '',
      f.max_lift != null && f.max_lift !== '' ? `ยกน้ำหนักได้ไม่เกิน ${f.max_lift} ตัน` : '',
      f.fuel ? `เชื้อเพลิง ${f.fuel}` : ''].filter(Boolean);
    return `<div class="sg2"><div class="in">
      <div class="t1">มาตรฐานพิกัด</div><div class="t2">การยกน้ำหนักรถหนีบ</div><div class="ln"></div>
      <div class="slot${o.dash === false ? '' : ' dash'}"></div>
      <div class="tab" style="left:-12px"></div><div class="tab" style="right:-12px;transform:scaleX(-1)"></div>
      <div class="pill" style="font-size:${fs}px">${esc(nm)}</div>
      <div class="dh"><span class="ic">📝</span><b>รายละเอียด :</b><em>${esc(f.doc_no || '')}</em></div>
      <div class="db">${det.map(x => `<div>${esc(x)}</div>`).join('')}</div>
      <img class="fk" src="${IMG_FK}" alt="">
      <div class="lf"><span class="ic">◎</span><h6>${esc(f.lift_title || '')}</h6><p>${lines.map(esc).join('<br>')}</p><img src="${IMG_RL}" alt=""></div>
      </div><div class="chev">›››</div></div>`;
  }
  function printSign(f) {
    const s = 793.7 / 555;
    printDoc('ป้ายพิกัดการยก ' + f.name,
      PRINT_BASE + '@page{size:A4 portrait;margin:0}.pg{width:210mm;height:297mm;overflow:hidden}.sc{transform:scale(' + s + ');transform-origin:0 0;width:555px;height:785px}' + SIGN_CSS,
      `<div class="pg"><div class="sc">${signHTML(f)}</div></div>`);
  }

  // ───────── ป้ายพนักงาน (175 × 74 มม. = ขนาดช่องว่างบนป้ายรถ) ─────────
  const BADGE_CSS = `
  .bd{position:relative;width:661px;height:280px;background:#fff;border:2px solid #c8ced9;border-radius:24px;font-family:inherit;overflow:hidden}
  .bd .ph{position:absolute;left:14px;top:14px;width:196px;height:250px;border:6px solid #0b2a66;border-radius:22px;overflow:hidden;background:#e8eef9}
  .bd .ph img{width:100%;height:100%;object-fit:cover;object-position:top}
  .bd .ph.no{display:flex;align-items:center;justify-content:center;color:#7a8aa6;font-size:20px;text-align:center}
  .bd .rb{position:absolute;left:236px;top:22px;background:#0b2a66;color:#fff;padding:6px 52px 6px 18px;font-size:25px;font-weight:800;clip-path:polygon(0 0,88% 0,100% 50%,88% 100%,0 100%)}
  .bd .tx{position:absolute;left:236px;top:84px;right:14px;color:#0b2a66;font-weight:800;line-height:1.4}
  .bd .tx b{display:block;font-size:30px;margin-bottom:4px}.bd .tx div{font-size:21px;font-weight:700;line-height:1.4}`;
  function badgeHTML(e) {
    const pos = e.badge_position || e.position || '';
    return `<div class="bd">${e.photo ? `<div class="ph"><img src="${esc(e.photo)}" alt=""></div>` : '<div class="ph no">ยังไม่มีรูป<br>(อัปโหลดในหน้าแก้ไข)</div>'}
      <div class="rb">👤 ผู้รับผิดชอบ</div>
      <div class="tx"><b>${esc(e.full_name)}</b><div>ตำแหน่ง ${esc(pos)}</div><div>แผนกคลังลูกกระดาษ</div><div>ฝ่ายวางแผนและผลิตแผ่น</div></div></div>`;
  }
  function printBadge(e, twice) {
    const one = `<div class="row">${badgeHTML(e)}</div>`;
    printDoc('ป้ายพนักงาน ' + e.full_name,
      PRINT_BASE + '@page{size:A4 portrait;margin:10mm}.row{margin:0 0 8mm;page-break-inside:avoid}' + BADGE_CSS,
      twice ? one + one : one);
  }

  // ═════════ โหลดข้อมูล ═════════
  async function loadAll() {
    M.err = '';
    try {
      if (window.ensureFreshSession) await window.ensureFreshSession();
      const [a, b, c, d] = await Promise.all([
        supabase.from('mg_employees').select('*').order('emp_code'),
        supabase.from('mg_forklifts').select('*').order('sort_order').order('id'),
        supabase.from('mg_ack_docs').select('*').order('doc_year', { ascending: false }).order('doc_seq', { ascending: false }),
        supabase.from('mg_orders').select('*').order('id', { ascending: false })
      ]);
      const bad = [a, b, c, d].find(x => x.error);
      if (bad) throw bad.error;
      M.emp = a.data || []; M.fk = b.data || []; M.docs = c.data || []; M.ord = d.data || [];
    } catch (e) {
      M.err = /relation|does not exist|schema cache/i.test(e.message || '') ? 'ยังไม่ได้สร้างตาราง — ให้รันไฟล์ management.sql ใน Supabase SQL Editor ก่อน' : ('โหลดข้อมูลไม่สำเร็จ: ' + (e.message || e));
    }
  }
  async function reload(cat) {
    const T = { E: ['mg_employees', 'emp', 'emp_code'], F: ['mg_forklifts', 'fk', 'sort_order'], D: ['mg_ack_docs', 'docs', 'doc_year'], O: ['mg_orders', 'ord', 'id'] }[cat];
    const q = supabase.from(T[0]).select('*');
    const { data, error } = cat === 'D' ? await q.order('doc_year', { ascending: false }).order('doc_seq', { ascending: false }) : cat === 'O' ? await q.order('id', { ascending: false }) : await q.order(T[2]);
    if (error) { toast('โหลดไม่สำเร็จ: ' + error.message, true); return; }
    M[T[1]] = data || [];
  }
  async function dbRun(p, okMsg) {
    const { error } = await p;
    if (error) { toast((/row-level|policy|permission/i.test(error.message) ? 'ไม่มีสิทธิ์แก้ไข (เฉพาะ Admin): ' : 'บันทึกไม่สำเร็จ: ') + error.message, true); return false; }
    if (okMsg) toast(okMsg);
    return true;
  }

  // ═════════ โครงหน้า ═════════
  function build() {
    const root = $('mgRoot'); if (!root) return;
    root.innerHTML = `<div class="mg"><div class="mg-nav" id="mgNav"></div><div class="mg-main" id="mgMain"></div></div>`;
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onInput);
    M.built = true;
  }
  function renderNav() {
    const cnt = { E: M.emp.length, F: M.fk.length, D: M.docs.length, O: M.ord.length };
    $('mgNav').innerHTML = '<div class="mg-nav-h">หมวดงานบริหารจัดการ</div>' +
      CATS.map(c => `<button type="button" class="mg-it${M.cat === c.id ? ' on' : ''}" data-act="cat" data-id="${c.id}"><span class="mg-ic">${c.ico}</span><span class="mg-tx">${c.t}<small>${c.s}</small></span><em>${cnt[c.id]}</em></button>`).join('') +
      '<div class="mg-add">＋ หมวดอื่นในอนาคต</div>';
  }
  function render() {
    if (!M.built) return;
    renderNav();
    const m = $('mgMain');
    if (M.err) { m.innerHTML = `<div class="mg-empty bad">${esc(M.err)}</div>`; return; }
    if (M.cat === 'E') m.innerHTML = viewEmp();
    else if (M.cat === 'F') m.innerHTML = M.fkForm ? viewFkForm() : viewFk();
    else if (M.cat === 'D') m.innerHTML = M.docForm ? viewDocForm() : viewDocs();
    else m.innerHTML = viewOrd();
    if (M.cat === 'F' && M.fkForm) updateSignPreview();
    if (M.cat === 'D' && M.docForm) updateDocPreview();
  }
  window.initMgmtTab = async function () {
    if (!M.built) build();
    $('mgMain').innerHTML = '<div class="mg-empty">กำลังโหลด...</div>';
    await loadAll();
    render();
  };

  // ───────── ส่วนประกอบร่วม ─────────
  const kpi = (n, l, c) => `<div class="mg-kc" style="--c:${c}"><b>${n}</b><small>${l}</small></div>`;
  const chips = (cur, list, act) => `<div class="mg-chips">${list.map(x => `<button type="button" class="${cur === x[0] ? 'on' : ''}" data-act="${act}" data-v="${x[0]}">${x[1]}</button>`).join('')}</div>`;
  const head = (t, s, btns) => `<div class="mg-hd"><h3>${t}</h3><small>${s}</small><div class="mg-hd-r">${btns || ''}</div></div>`;
  const btn = (txt, act, o) => `<button type="button" class="mg-btn${o && o.p ? ' p' : ''}${o && o.cls ? ' ' + o.cls : ''}" data-act="${act}"${o && o.id != null ? ` data-id="${o.id}"` : ''}>${txt}</button>`;
  const ro = () => admin() ? '' : ' disabled';
  const ch = (cls, t) => `<span class="mg-ch ${cls}">${t}</span>`;
  const field = (label, inner, cls) => `<div class="mg-f ${cls || ''}"><label>${label}</label>${inner}</div>`;
  function exportXlsx(rows, name, sheet) {
    if (typeof XLSX === 'undefined') { toast('ไลบรารี Excel ยังไม่พร้อม', true); return; }
    const ws = XLSX.utils.json_to_sheet(rows); const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheet); XLSX.writeFile(wb, `${name}_${isoToday()}.xlsx`);
  }

  // ═════════ 1) พนักงาน ═════════
  function viewEmp() {
    const q = M.eq.trim().toLowerCase();
    const rows = M.emp.filter(e => (M.est === 'all' || e.status === M.est) && (!q || (e.full_name + ' ' + e.emp_code + ' ' + (e.position || '')).toLowerCase().includes(q)));
    const act = M.emp.filter(e => e.status === 'Active').length;
    const dr = M.emp.filter(e => e.is_driver && e.status === 'Active').length;
    const trs = rows.map(e => `<tr>
      <td class="c">${esc(e.emp_code)}</td>
      <td><b>${esc(e.full_name)}</b></td>
      <td>${esc(e.position || '-')}</td>
      <td class="c">${e.start_date ? thai(e.start_date) + `<small>${ymd(e.start_date)}</small>` : '-'}</td>
      <td class="c">${e.birth_date ? thai(e.birth_date) + `<small>${ymd(e.birth_date, 1)}</small>` : '<span class="mg-miss">ยังไม่มีข้อมูล</span>'}</td>
      <td class="c">${esc(e.phone || '-')}</td>
      <td class="c">${ch(e.status === 'Active' ? 'ok' : 'gr', esc(e.status))}</td>
      <td class="c nw">${admin() ? `<button type="button" class="mg-ib" title="แก้ไข" data-act="e-edit" data-id="${e.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="e-del" data-id="${e.id}">🗑</button>` : '<span class="mg-dim">—</span>'}</td>
      <td class="c nw">${e.is_driver ? `<button type="button" class="mg-pb" data-act="e-badge" data-id="${e.id}">🖨 พิมพ์ป้าย</button>` : '<span class="mg-dim">—</span>'}</td></tr>`).join('');
    return head('👥 รายชื่อพนักงาน', 'พนักงานแผนกคลังลูกกระดาษ', '') +
      `<div class="mg-k">${kpi(M.emp.length, 'พนักงานทั้งหมด', '#0f3b94')}${kpi(act, 'Active', '#0b7a55')}${kpi(dr, 'พนักงานขับรถ (พิมพ์ป้ายได้)', '#a85a00')}${kpi(M.emp.length - act, 'Inactive', '#64748b')}</div>
      <div class="mg-bar"><input type="text" class="mg-in" id="mgEq" placeholder="🔍 ค้นหา ชื่อ / รหัส / ตำแหน่ง" value="${esc(M.eq)}">
        ${chips(M.est, [['all', 'ทั้งหมด'], ['Active', 'Active'], ['Inactive', 'Inactive']], 'e-st')}
        <div class="mg-bar-r">${btn('⬇ ส่งออก Excel', 'e-xl')}${admin() ? btn('＋ เพิ่มพนักงาน', 'e-add', { p: 1 }) : ''}</div></div>
      <div class="mg-tw"><table class="mg-t"><colgroup><col style="width:92px"><col style="width:210px"><col><col style="width:140px"><col style="width:140px"><col style="width:130px"><col style="width:100px"><col style="width:96px"><col style="width:130px"></colgroup>
        <thead><tr><th class="c">รหัส</th><th>ชื่อพนักงาน</th><th>ตำแหน่ง</th><th class="c">วันที่เริ่มงาน<small>(อายุงาน)</small></th><th class="c">วันเกิด<small>(อายุ)</small></th><th class="c">เบอร์ติดต่อ</th><th class="c">สถานะ</th><th class="c">จัดการ</th><th class="c th-o">ป้ายพนักงาน</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="9" class="mg-none">ไม่พบข้อมูล</td></tr>'}</tbody></table></div>
      <div class="mg-ft">แสดง ${rows.length} จาก ${M.emp.length} คน · อายุงานและอายุคำนวณให้อัตโนมัติจากวันที่ในช่อง</div>`;
  }
  function empForm(e) {
    e = e || { status: 'Active' };
    openModal(`<h4>${e.id ? 'แก้ไขพนักงาน' : 'เพิ่มพนักงาน'}</h4>
      <div class="mg-g3">
        <div class="mg-photo"><div class="mg-pv" id="mgPhoto">${e.photo ? `<img src="${esc(e.photo)}" alt="">` : '<span>ยังไม่มีรูป</span>'}</div>
          <label class="mg-btn">📷 เลือกรูป<input type="file" id="mgPhotoIn" accept="image/*" hidden></label><button type="button" class="mg-btn" data-act="e-nophoto">ลบรูป</button></div>
        <div class="mg-g2">
          ${field('รหัสพนักงาน', `<input id="eCode" value="${esc(e.emp_code || '')}">`)}${field('สถานะ', `<select id="eSt"><option${e.status === 'Active' ? ' selected' : ''}>Active</option><option${e.status === 'Inactive' ? ' selected' : ''}>Inactive</option></select>`)}
          ${field('ชื่อ-สกุล', `<input id="eName" value="${esc(e.full_name || '')}">`, 'full')}
          ${field('ตำแหน่ง', `<input id="ePos" value="${esc(e.position || '')}">`, 'full')}
          ${field('วันที่เริ่มงาน', `<input type="date" id="eStart" value="${esc(e.start_date || '')}">`)}${field('วันเกิด', `<input type="date" id="eBirth" value="${esc(e.birth_date || '')}">`)}
          ${field('เบอร์ติดต่อ', `<input id="ePhone" value="${esc(e.phone || '')}">`)}
          <div class="mg-f mg-chk"><label><input type="checkbox" id="eDrv"${e.is_driver ? ' checked' : ''}> พนักงานขับรถ (พิมพ์ป้ายพนักงานได้)</label></div>
          ${field('ตำแหน่งที่แสดงบนป้าย (ไม่บังคับ — ว่าง = ใช้ตำแหน่งปกติ)', `<input id="eBadge" value="${esc(e.badge_position || '')}" placeholder="เช่น เจ้าหน้าที่ป้อนลูกกระดาษ">`, 'full')}
          ${field('ประวัติพนักงาน', `<textarea id="eHist" rows="2">${esc(e.history || '')}</textarea>`, 'full')}
          ${field('โน้ต', `<textarea id="eNote" rows="2">${esc(e.note || '')}</textarea>`, 'full')}
        </div></div>
      <div class="mg-mdl-ft">${btn('ยกเลิก', 'close')}${btn('💾 บันทึก', 'e-save', { p: 1, id: e.id || '' })}</div>`, true);
    M._photo = e.photo || null;
    $('mgPhotoIn').onchange = async ev => {
      const f = ev.target.files[0]; if (!f) return;
      try { M._photo = await shrinkPhoto(f); $('mgPhoto').innerHTML = `<img src="${M._photo}" alt="">`; } catch (x) { toast('อ่านรูปไม่ได้', true); }
    };
  }
  function shrinkPhoto(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onerror = rej;
      r.onload = () => {
        const im = new Image(); im.onerror = rej;
        im.onload = () => {
          const W = 300, H = 400, c = document.createElement('canvas'); c.width = W; c.height = H;
          const k = Math.max(W / im.width, H / im.height), w = im.width * k, h = im.height * k;
          const x = (W - w) / 2, y = Math.min(0, (H - h) * 0.15);   // เน้นส่วนบน (ใบหน้า)
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(im, x, y, w, h);
          res(c.toDataURL('image/jpeg', 0.82));
        };
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  async function empSave(id) {
    const g = k => $(k).value.trim();
    if (!g('eCode') || !g('eName')) { toast('กรอกรหัสและชื่อ-สกุลก่อน', true); return; }
    const row = { emp_code: g('eCode'), full_name: g('eName'), position: g('ePos') || null, status: $('eSt').value, start_date: $('eStart').value || null, birth_date: $('eBirth').value || null,
      phone: g('ePhone') || null, is_driver: $('eDrv').checked, badge_position: g('eBadge') || null, photo: M._photo || null, history: g('eHist') || null, note: g('eNote') || null };
    const ok = await dbRun(id ? supabase.from('mg_employees').update(row).eq('id', id) : supabase.from('mg_employees').insert(row), 'บันทึกแล้ว');
    if (ok) { closeModal(); await reload('E'); render(); }
  }
  function badgeModal(e) {
    openModal(`<h4>🖨 ป้ายพนักงานขับรถ · ${esc(e.full_name)}</h4>
      <div class="mg-pvbox"><div class="mg-scale" style="width:440px;height:${Math.round(280 * 440 / 661)}px"><div style="transform:scale(${440 / 661});transform-origin:0 0;width:661px"><style>${BADGE_CSS}</style>${badgeHTML(e)}</div></div></div>
      <p class="mg-hint">ขนาด 175 × 74 มม. ตรงกับช่องว่างบนป้ายมาตรฐานรถ (กระดาษ A4) · ตัดแล้วนำไปแปะบนป้ายรถคันที่ขับได้เลย · ข้อมูลดึงจากทะเบียนพนักงาน</p>
      <div class="mg-mdl-ft"><label class="mg-chk2"><input type="checkbox" id="bdTwice"> พิมพ์ 2 ใบ (สำรอง)</label>${btn('ปิด', 'close')}${btn('⬇ บันทึก PDF', 'e-print', { id: e.id })}${btn('🖨 พิมพ์ป้าย', 'e-print', { p: 1, id: e.id })}</div>
      <p class="mg-hint s">หมายเหตุ: ปุ่ม "บันทึก PDF" เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ ให้เลือกเครื่องพิมพ์เป็น "บันทึกเป็น PDF"</p>`, true);
  }

  // ═════════ 2) ทะเบียนรถโฟล์คลิฟท์ ═════════
  function viewFk() {
    const q = M.fq.trim().toLowerCase();
    const rows = M.fk.filter(f => !q || (f.name + ' ' + (f.lift_lines || []).join(' ')).toLowerCase().includes(q));
    const trs = rows.map(f => `<tr>
      <td class="c"><b>${esc(f.name)}</b></td><td class="c">${esc(f.doc_no || '-')}</td>
      <td class="c">${f.weight_tail ?? '-'}</td><td class="c">${f.mast_height ?? '-'}</td><td class="c">${f.max_lift ?? '-'}</td><td class="c">${esc(f.fuel || '-')}</td>
      <td class="lift">${(f.lift_lines || []).map(esc).join('<br>') || '-'}</td>
      <td class="c nw"><button type="button" class="mg-pb" data-act="f-print" data-id="${f.id}">🖨 พิมพ์ป้าย</button>${admin() ? `<button type="button" class="mg-ib" title="แก้ไข" data-act="f-edit" data-id="${f.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="f-del" data-id="${f.id}">🗑</button>` : ''}</td></tr>`).join('');
    return head('🚜 ทะเบียนรถโฟล์คลิฟท์', 'กรอกรายละเอียดรถ แล้วพิมพ์ป้ายมาตรฐานพิกัดการยกน้ำหนักได้เลย', admin() ? btn('＋ เพิ่มรถ', 'f-add', { p: 1 }) : '') +
      `<div class="mg-k">${kpi(M.fk.length, 'รถทั้งหมด', '#0f3b94')}</div>
      <div class="mg-bar"><input type="text" class="mg-in" id="mgFq" placeholder="🔍 ค้นหา ชื่อรถ / พิกัด" value="${esc(M.fq)}"><div class="mg-bar-r">${btn('⬇ ส่งออก Excel', 'f-xl')}</div></div>
      <div class="mg-tw"><table class="mg-t"><colgroup><col style="width:170px"><col style="width:120px"><col style="width:130px"><col style="width:110px"><col style="width:130px"><col style="width:100px"><col><col style="width:200px"></colgroup>
        <thead><tr><th class="c">ชื่อรถ</th><th class="c">เลขที่เอกสาร</th><th class="c">น้ำหนักท้ายรถ<small>(ตัน)</small></th><th class="c">เสายกสูง<small>(เมตร)</small></th><th class="c">ยกได้ไม่เกิน<small>(ตัน)</small></th><th class="c">เชื้อเพลิง</th><th>พิกัดการยก</th><th class="c th-o">ป้าย / จัดการ</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="8" class="mg-none">ไม่พบข้อมูล</td></tr>'}</tbody></table></div>
      <div class="mg-ft">แสดง ${rows.length} จาก ${M.fk.length} คัน · ป้ายเว้นช่องว่างด้านบนไว้ติด "ป้ายพนักงาน" (พิมพ์จากหน้ารายชื่อพนักงาน)</div>`;
  }
  function viewFkForm() {
    const f = M.fkForm;
    return head(`🚜 ทะเบียนรถโฟล์คลิฟท์ › ${f.id ? 'แก้ไขรถ' : 'เพิ่มรถ'}`, 'กรอกรายละเอียด ดูตัวอย่างป้ายทางขวา แล้วพิมพ์ได้เลย', btn('‹ กลับรายการรถ', 'f-back') + btn('💾 บันทึก', 'f-save', { p: 1 })) +
      `<div class="mg-split"><div>
        <div class="mg-cd"><h4>ข้อมูลรถ</h4><div class="mg-g2">
          ${field('ชื่อรถ / รหัสรถ (ตัวใหญ่กลางป้าย)', `<input id="fName" value="${esc(f.name || '')}" placeholder="เช่น TOYOTA-24">`)}${field('เลขที่เอกสาร (ตัวเล็กบนป้าย)', `<input id="fDoc" value="${esc(f.doc_no || 'ST-ลก-01')}">`)}
          ${field('น้ำหนักเหล็กท้ายรถ (ตัน)', `<input id="fWt" type="number" step="any" value="${f.weight_tail ?? ''}">`)}${field('เสายกสูง (เมตร)', `<input id="fMast" type="number" step="any" value="${f.mast_height ?? ''}">`)}
          ${field('ยกน้ำหนักได้ไม่เกิน (ตัน)', `<input id="fMax" type="number" step="any" value="${f.max_lift ?? ''}">`)}${field('เชื้อเพลิง', `<input id="fFuel" value="${esc(f.fuel || 'ดีเซล')}">`)}
        </div></div>
        <div class="mg-cd"><h4>พิกัดการยกม้วนกระดาษ</h4>
          ${field('หัวข้อ', `<input id="fTitle" value="${esc(f.lift_title || 'ยกเคลื่อนม้วนกระดาษ(ม้วนเต็ม) :')}">`)}
          ${field('บรรทัดพิกัด (พิมพ์ทีละบรรทัด — ใช้ ″ แทนนิ้วได้)', `<textarea id="fLines" rows="5">${esc((f.lift_lines || []).join('\n'))}</textarea>`)}
          <div class="mg-hint">ตัวอย่าง: SIZE 36″-50″ = 3 ม้วน · รถยกเศษพิมพ์ได้อิสระ เช่น "เศษอัด 3 มัด" / "Dia.ไม่เกิน 64.00 เซนติเมตร"</div></div>
        <div class="mg-cd"><h4>ช่องติดป้ายพนักงานขับรถ</h4><div class="mg-hint" style="font-size:14px">ป้ายเว้นช่องว่างด้านบนไว้ให้ นำ "ป้ายพนักงาน" ที่พิมพ์จากหน้ารายชื่อพนักงานมาตัดแปะ สลับคนขับได้โดยไม่ต้องพิมพ์ป้ายรถใหม่</div>
          <label class="mg-chk2"><input type="checkbox" id="fDash"${f._dash === false ? '' : ' checked'}> พิมพ์เส้นประกรอบช่องว่าง (ไว้ตัดแปะ)</label></div>
      </div>
      <div class="mg-sticky"><div class="mg-cd"><h4>👁 ตัวอย่างป้าย (ดูสด)<small>กระดาษ A4 แนวตั้ง</small></h4><div class="mg-signw" id="mgSign"></div>
        <div class="mg-pr">${btn('🖨 พิมพ์ป้าย', 'f-printform', { p: 1 })}${btn('⬇ บันทึก PDF', 'f-printform')}</div>
        <div class="mg-hint s">"บันทึก PDF" เปิดหน้าต่างพิมพ์ ให้เลือกเครื่องพิมพ์เป็น "บันทึกเป็น PDF"</div></div></div></div>`;
  }
  function readFkForm() {
    const g = k => ($(k) ? $(k).value.trim() : '');
    return { id: M.fkForm.id, name: g('fName'), doc_no: g('fDoc') || null, weight_tail: num(g('fWt')), mast_height: num(g('fMast')), max_lift: num(g('fMax')), fuel: g('fFuel') || null,
      lift_title: g('fTitle') || null, lift_lines: ($('fLines') ? $('fLines').value : '').split('\n').map(s => s.trim()).filter(Boolean) };
  }
  function updateSignPreview() {
    const box = $('mgSign'); if (!box) return;
    const f = readFkForm(), k = 352 / 555;
    box.innerHTML = `<style>${SIGN_CSS}</style><div class="mg-scale" style="width:352px;height:${Math.round(785 * k)}px"><div style="transform:scale(${k});transform-origin:0 0;width:555px">${signHTML(f, { dash: $('fDash') ? $('fDash').checked : true })}</div></div>`;
  }
  async function fkSave() {
    const f = readFkForm();
    if (!f.name) { toast('กรอกชื่อรถก่อน', true); return false; }
    const row = { name: f.name, doc_no: f.doc_no, weight_tail: f.weight_tail, mast_height: f.mast_height, max_lift: f.max_lift, fuel: f.fuel, lift_title: f.lift_title, lift_lines: f.lift_lines };
    if (!f.id) row.sort_order = (M.fk.reduce((m, x) => Math.max(m, x.sort_order || 0), 0)) + 1;
    const ok = await dbRun(f.id ? supabase.from('mg_forklifts').update(row).eq('id', f.id) : supabase.from('mg_forklifts').insert(row), 'บันทึกแล้ว');
    if (ok) { await reload('F'); if (!f.id) { const n = M.fk.find(x => x.name === f.name); if (n) M.fkForm.id = n.id; } }
    return ok;
  }

  // ═════════ 3) เอกสารรับทราบระเบียบ ═════════
  const docNo = d => `${String(d.doc_seq).padStart(3, '0')}/${d.doc_year}`;
  const docStatus = d => d.return_date ? ['ok', 'รับคืนแล้ว'] : (d.due_date && d.due_date < isoToday() ? ['bd', `เลยกำหนด ${dayDiff(isoToday(), d.due_date)} วัน`] : ['wn', 'รอรับคืน']);
  function viewDocs() {
    const q = M.dq.trim().toLowerCase();
    const rows = M.docs.filter(d => (M.dst === 'all' || (M.dst === 'ok' ? !!d.return_date : M.dst === 'bd' ? (!d.return_date && d.due_date && d.due_date < isoToday()) : (!d.return_date && !(d.due_date && d.due_date < isoToday())))) && (!q || (d.subject + ' ' + docNo(d)).toLowerCase().includes(q)));
    const nOk = M.docs.filter(d => d.return_date).length, nBd = M.docs.filter(d => !d.return_date && d.due_date && d.due_date < isoToday()).length;
    const trs = rows.map(d => { const s = docStatus(d); return `<tr>
      <td class="c"><b>${docNo(d)}</b></td><td>${esc(d.subject)}</td><td class="c">${thai(d.issue_date)}</td><td class="c">${thai(d.due_date)}</td><td class="c">${d.return_date ? thai(d.return_date) : '—'}</td>
      <td class="c">${ch(s[0], s[1])}</td>
      <td class="c nw">${d.pdf_path ? `<button type="button" class="mg-lk" data-act="d-pdf" data-id="${d.id}">📄 ดู PDF</button>` : (admin() ? `<button type="button" class="mg-up" data-act="d-ret" data-id="${d.id}">⬆ อัปโหลด</button>` : '—')}</td>
      <td class="c nw"><button type="button" class="mg-ib" title="พิมพ์ซ้ำ" data-act="d-reprint" data-id="${d.id}">🖨</button>${admin() ? `<button type="button" class="mg-ib" title="แก้ไข" data-act="d-edit" data-id="${d.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="d-del" data-id="${d.id}">🗑</button>` : ''}</td></tr>`; }).join('');
    return head('📝 เอกสารรับทราบระเบียบ', 'ออกใบเซ็นรับทราบ ติดตามการรับคืน และเก็บไฟล์ PDF ที่เซ็นแล้ว', admin() ? btn('＋ ออกเอกสารใหม่', 'd-add', { p: 1 }) : '') +
      `<div class="mg-k">${kpi(M.docs.length, 'เอกสารทั้งหมด', '#0f3b94')}${kpi(M.docs.length - nOk - nBd, 'รอรับคืน', '#a85a00')}${kpi(nBd, 'เลยกำหนดรับคืน', '#b42323')}${kpi(nOk, 'รับคืนแล้ว', '#0b7a55')}</div>
      <div class="mg-bar"><input type="text" class="mg-in" id="mgDq" placeholder="🔍 ค้นหา เรื่อง / เลขที่" value="${esc(M.dq)}">${chips(M.dst, [['all', 'ทั้งหมด'], ['wait', 'รอรับคืน'], ['bd', 'เลยกำหนด'], ['ok', 'รับคืนแล้ว']], 'd-st')}</div>
      <div class="mg-tw"><table class="mg-t"><colgroup><col style="width:100px"><col><col style="width:130px"><col style="width:130px"><col style="width:130px"><col style="width:140px"><col style="width:130px"><col style="width:130px"></colgroup>
        <thead><tr><th class="c">เลขที่</th><th>เรื่อง</th><th class="c">วันที่ออกเอกสาร</th><th class="c">กำหนดรับคืน</th><th class="c">วันที่รับคืน</th><th class="c">สถานะ</th><th class="c">PDF ที่เซ็นแล้ว</th><th class="c">จัดการ</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="8" class="mg-none">ยังไม่มีเอกสาร</td></tr>'}</tbody></table></div>
      <div class="mg-ft">เมื่อได้เอกสารที่เซ็นครบ ให้สแกนเป็น PDF แล้วกด "อัปโหลด" ระบบจะใส่วันที่รับคืนให้ และเปลี่ยนสถานะเป็นรับคืนแล้ว</div>`;
  }
  const DEF_SIGNERS = [{ title: 'หัวหน้าแผนกคลังลูกกระดาษ', name: '' }, { title: 'ผู้จัดการฝ่ายวางแผนและผลิตแผ่น', name: '' }];
  function newDoc() {
    const issue = isoToday(), due = new Date(); due.setDate(due.getDate() + 7);
    return { id: null, subject: '', body: '', issue_date: issue, due_date: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`, signers: DEF_SIGNERS.map(x => ({ ...x })), pick: 'all', sel: null };
  }
  function nextSeq(year, exceptId) { return M.docs.filter(d => d.doc_year === year && d.id !== exceptId).reduce((m, d) => Math.max(m, d.doc_seq), 0) + 1; }
  function viewDocForm() {
    const d = M.docForm, act = M.emp.filter(e => e.status === 'Active');
    const yr = +d.issue_date.slice(0, 4) + 543;
    const no = d.id ? docNo(d) : `${String(nextSeq(yr)).padStart(3, '0')}/${yr}`;
    const sel = d.pick === 'all' ? act.map(e => e.id) : (d.sel || []);
    return head(`📝 เอกสารรับทราบระเบียบ › ${d.id ? 'แก้ไขเอกสาร' : 'ออกเอกสารใหม่'}`, 'พิมพ์เรื่อง เลือกผู้ลงนาม ดูตัวอย่างสด แล้วพิมพ์', btn('‹ กลับรายการ', 'd-back') + btn('💾 บันทึกรายการ', 'd-save', { p: 1 })) +
      `<div class="mg-split d"><div>
        <div class="mg-cd"><h4>ข้อมูลเอกสาร</h4>
          ${field('เรื่อง (พิมพ์ใหม่ทุกครั้ง)', `<input id="dSub" class="hl" value="${esc(d.subject)}" placeholder="เช่น กฎระเบียบการคาดเข็มขัดนิรภัยขณะขับรถ">`)}
          <div class="mg-g2">${field('เลขที่ (อัตโนมัติ)', `<input id="dNo" value="${no}" disabled>`)}${field('วันที่ออกเอกสาร', `<input type="date" id="dIssue" value="${esc(d.issue_date)}">`)}</div>
          ${field('กำหนดรับเอกสารคืน', `<input type="date" id="dDue" value="${esc(d.due_date || '')}">`)}
          ${field('ข้อความ / รายละเอียด (ไม่บังคับ)', `<textarea id="dBody" rows="3" placeholder="เช่น ข้าพเจ้าได้รับทราบและจะปฏิบัติตามอย่างเคร่งครัด">${esc(d.body || '')}</textarea>`)}</div>
        <div class="mg-cd"><h4>ผู้ต้องเซ็นรับทราบ <small>(${sel.length} คน)</small></h4>
          <select id="dPick"><option value="all"${d.pick === 'all' ? ' selected' : ''}>ทุกคนที่ Active (${act.length} คน)</option><option value="custom"${d.pick === 'custom' ? ' selected' : ''}>เลือกเฉพาะบางคน</option></select>
          ${d.pick === 'custom' ? `<div class="mg-pick">${act.map(e => `<label><input type="checkbox" class="dSel" value="${e.id}"${sel.includes(e.id) ? ' checked' : ''}> ${esc(e.full_name)}</label>`).join('')}</div>` : ''}</div>
        <div class="mg-cd"><h4>ผู้ลงนามท้ายเอกสาร</h4><datalist id="dSigList"><option value="หัวหน้าแผนกคลังลูกกระดาษ"><option value="ผู้จัดการฝ่ายวางแผนและผลิตแผ่น"><option value="ผู้จัดการฝ่ายบุคคล"><option value="เจ้าหน้าที่ความปลอดภัย (จป.)"></datalist>
          ${d.signers.map((s, i) => `<div class="mg-sig"><input class="dSigT" list="dSigList" data-i="${i}" value="${esc(s.title)}" placeholder="ตำแหน่ง / หน่วยงาน"><input class="dSigN" data-i="${i}" value="${esc(s.name || '')}" placeholder="ชื่อ (ไม่บังคับ)"><button type="button" class="mg-ib d" data-act="d-sigdel" data-id="${i}">✕</button></div>`).join('')}
          ${btn('＋ เพิ่มผู้ลงนาม / หน่วยงานร่วม', 'd-sigadd')}</div>
        <div class="mg-pr">${btn('🖨 พิมพ์ (บันทึกให้อัตโนมัติ)', 'd-print', { p: 1 })}</div>
      </div>
      <div class="mg-sticky"><div class="mg-cd"><h4>👁 ตัวอย่างเอกสาร (ดูสด)<small>A4</small></h4><div class="mg-doc" id="mgDocPv"></div>
        <div class="mg-hint s">"พิมพ์" เปิดหน้าต่างพิมพ์ ถ้าต้องการไฟล์ PDF ให้เลือกเครื่องพิมพ์เป็น "บันทึกเป็น PDF"</div></div></div></div>`;
  }
  const DOC_CSS = `
  .dc{box-sizing:border-box;width:794px;min-height:1123px;padding:70px 64px 60px;color:#111;font-size:17px;line-height:1.6}
  .dc .no{text-align:right;font-size:16px;line-height:1.5}.dc h2{text-align:center;margin:26px 0 6px;font-size:30px;color:#0b2a66}
  .dc .sb{text-align:center;font-weight:700;font-size:19px;margin-bottom:18px}.dc p{margin:0 0 12px;text-indent:36px;white-space:pre-wrap}
  .dc table{width:100%;border-collapse:collapse;margin-top:8px;font-size:17px}.dc th{background:#eaf0fb;border:1px solid #556;padding:6px;color:#0b2a66}
  .dc td{border:1px solid #556;padding:0 10px;height:36px}.dc tr{page-break-inside:avoid}.dc thead{display:table-header-group}
  .dc .sgs{display:flex;justify-content:space-around;gap:20px;margin-top:46px;page-break-inside:avoid;flex-wrap:wrap}
  .dc .sgs div{text-align:center;min-width:240px;font-size:16px;line-height:1.5;margin-bottom:20px}.dc .sgs span{display:block;border-bottom:1px dotted #444;height:46px;margin:0 14px 6px}`;
  function docInner(d) {
    const rows = d.employees || [];
    return `<div class="dc"><div class="no">เลขที่ ${esc(d.no)}<br>วันที่ ${thaiLong(d.issue_date)}</div>
      <h2>บันทึกรับทราบ</h2><div class="sb">เรื่อง ${esc(d.subject || '………………………………')}</div>
      <p>${esc(d.body || 'ข้าพเจ้าตามรายชื่อด้านล่างนี้ ได้รับทราบและเข้าใจเรื่องดังกล่าวแล้ว และจะปฏิบัติตามอย่างเคร่งครัด')}</p>
      <table><thead><tr><th style="width:56px">ที่</th><th>ชื่อ-สกุล</th><th style="width:270px">ลายมือชื่อ</th></tr></thead><tbody>${rows.map((n, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(n)}</td><td></td></tr>`).join('')}</tbody></table>
      <div class="sgs">${(d.signers || []).filter(s => s.title || s.name).map(s => `<div><span></span>( ${esc(s.name || '…………………………………')} )<br>${esc(s.title)}</div>`).join('')}</div></div>`;
  }
  function readDocForm() {
    const d = M.docForm, g = k => ($(k) ? $(k).value : '');
    d.subject = g('dSub').trim(); d.issue_date = g('dIssue') || d.issue_date; d.due_date = g('dDue') || null; d.body = g('dBody').trim();
    d.pick = $('dPick') ? $('dPick').value : d.pick;
    if (d.pick === 'custom') d.sel = [...document.querySelectorAll('.dSel:checked')].map(x => +x.value);
    d.signers = [...document.querySelectorAll('.dSigT')].map(x => ({ title: x.value.trim(), name: (document.querySelector(`.dSigN[data-i="${x.dataset.i}"]`) || {}).value || '' }));
    const act = M.emp.filter(e => e.status === 'Active');
    const ids = d.pick === 'all' ? act.map(e => e.id) : (d.sel || []);
    const names = d.id && d._keepNames && d.pick === d._pick0 ? d._names : M.emp.filter(e => ids.includes(e.id)).map(e => e.full_name);
    const yr = +d.issue_date.slice(0, 4) + 543;
    return { ...d, employees: names, doc_year: d.id ? d.doc_year : yr, doc_seq: d.id ? d.doc_seq : nextSeq(yr), no: d.id ? docNo(d) : `${String(nextSeq(yr)).padStart(3, '0')}/${yr}` };
  }
  function updateDocPreview() {
    const box = $('mgDocPv'); if (!box) return;
    const d = readDocForm(), k = 440 / 794;
    box.innerHTML = `<style>${DOC_CSS}</style><div class="mg-scale" style="width:440px;height:${Math.round(1123 * k)}px;overflow:hidden"><div style="transform:scale(${k});transform-origin:0 0;width:794px;background:#fff">${docInner(d)}</div></div>`;
  }
  async function docSave() {
    const d = readDocForm();
    if (!d.subject) { toast('พิมพ์เรื่องก่อน', true); return null; }
    if (!d.employees.length) { toast('ยังไม่มีผู้ต้องเซ็น', true); return null; }
    const row = { subject: d.subject, body: d.body || null, issue_date: d.issue_date, due_date: d.due_date, signers: d.signers.filter(s => s.title || s.name), employees: d.employees };
    let ok;
    if (d.id) ok = await dbRun(supabase.from('mg_ack_docs').update(row).eq('id', d.id), 'บันทึกแล้ว');
    else {
      row.doc_year = +d.issue_date.slice(0, 4) + 543; row.doc_seq = nextSeq(row.doc_year);
      const r = await supabase.from('mg_ack_docs').insert(row).select().single();
      if (r.error) { toast('บันทึกไม่สำเร็จ: ' + r.error.message, true); return null; }
      M.docForm.id = r.data.id; M.docForm.doc_year = r.data.doc_year; M.docForm.doc_seq = r.data.doc_seq; ok = true; toast('บันทึกแล้ว เลขที่ ' + docNo(r.data));
    }
    if (!ok) return null;
    await reload('D'); return M.docs.find(x => x.id === M.docForm.id) || d;
  }
  function printDocument(d) {
    printDoc('บันทึกรับทราบ ' + d.no, PRINT_BASE + '@page{size:A4 portrait;margin:0}' + DOC_CSS, docInner(d));
  }
  function returnModal(d) {
    openModal(`<h4>⬆ รับเอกสารคืน · เลขที่ ${docNo(d)}</h4><div class="mg-hint" style="margin-bottom:8px">${esc(d.subject)}</div>
      ${field('วันที่รับเอกสารคืน', `<input type="date" id="rDate" value="${esc(d.return_date || isoToday())}">`)}
      ${field('ไฟล์ PDF ที่เซ็นครบแล้ว', `<input type="file" id="rFile" accept="application/pdf">`)}
      <div class="mg-mdl-ft">${btn('ยกเลิก', 'close')}${btn('💾 บันทึก', 'd-retsave', { p: 1, id: d.id })}</div>`);
  }
  async function retSave(id) {
    const d = M.docs.find(x => x.id === id), f = $('rFile').files[0], dt = $('rDate').value;
    if (!dt) { toast('เลือกวันที่รับคืน', true); return; }
    const upd = { return_date: dt };
    if (f) {
      if (f.size > 20 * 1024 * 1024) { toast('ไฟล์ใหญ่เกิน 20 MB', true); return; }
      const path = `ack/${d.doc_year}-${String(d.doc_seq).padStart(3, '0')}-${Date.now()}.pdf`;
      const up = await supabase.storage.from('mgmt-files').upload(path, f, { contentType: 'application/pdf', upsert: false });
      if (up.error) { toast('อัปโหลดไม่สำเร็จ: ' + up.error.message, true); return; }
      upd.pdf_path = path;
      if (d.pdf_path) supabase.storage.from('mgmt-files').remove([d.pdf_path]);
    }
    if (await dbRun(supabase.from('mg_ack_docs').update(upd).eq('id', id), 'บันทึกการรับคืนแล้ว')) { closeModal(); await reload('D'); render(); }
  }
  async function openPdf(d) {
    const w = window.open('', '_blank');
    const r = await supabase.storage.from('mgmt-files').createSignedUrl(d.pdf_path, 300);
    if (r.error) { if (w) w.close(); toast('เปิดไฟล์ไม่ได้: ' + r.error.message, true); return; }
    if (w) w.location = r.data.signedUrl; else toast('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาตป๊อปอัปแล้วลองอีกครั้ง', true);
  }

  // ═════════ 4) รายการสั่งซื้อเพื่อติดตาม ═════════
  function ordSt(o) {
    if (o.delivered_date) return ['ok', 'นำส่งแล้ว', 'ok'];
    if (!o.due_date) return ['wn', 'รอส่ง', 'wait'];
    const n = dayDiff(o.due_date, isoToday());
    if (n < 0) return ['bd', `เลยกำหนด ${-n} วัน`, 'bd'];
    if (n <= 7) return ['wn', n === 0 ? 'ครบกำหนดวันนี้' : `อีก ${n} วัน`, 'wait'];
    return ['wn', 'รอส่ง', 'wait'];
  }
  function viewOrd() {
    const q = M.oq.trim().toLowerCase();
    const depts = [...new Set(M.ord.map(o => o.dept).filter(Boolean))].sort();
    const rows = M.ord.filter(o => (M.ost === 'all' || ordSt(o)[2] === M.ost || (M.ost === 'wait' && ordSt(o)[2] === 'bd')) && (!M.odept || o.dept === M.odept) &&
      (!q || [o.pr_no, o.item_name, o.item_code, o.remark, o.contact].join(' ').toLowerCase().includes(q)));
    const nOk = M.ord.filter(o => o.delivered_date).length, nBd = M.ord.filter(o => ordSt(o)[2] === 'bd').length;
    const trs = rows.map(o => { const s = ordSt(o); return `<tr>
      <td class="c"><b>${esc(o.pr_no || '-')}</b></td>
      <td>${esc(o.item_name)}${o.item_code ? `<small class="l">รหัส ${esc(o.item_code)}</small>` : ''}</td>
      <td class="c">${o.qty != null ? Number(o.qty).toLocaleString('en-US') : '-'} ${esc(o.unit || '')}</td>
      <td>${esc(o.dept || '-')}</td><td class="c">${thai(o.order_date)}</td><td class="c">${thai(o.due_date)}</td>
      <td class="c">${ch(s[0], s[1])}${o.delivered_date ? `<small>${thai(o.delivered_date)}</small>` : ''}</td>
      <td class="rm">${esc(o.remark || '')}</td>
      <td class="c nw">${admin() ? (o.delivered_date ? `<button type="button" class="mg-pb" data-act="o-undo" data-id="${o.id}">↩ ยกเลิกรับ</button>` : `<button type="button" class="mg-pb g" data-act="o-got" data-id="${o.id}">✔ รับของ</button>`) + `<button type="button" class="mg-ib" title="แก้ไข" data-act="o-edit" data-id="${o.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="o-del" data-id="${o.id}">🗑</button>` : '—'}</td></tr>`; }).join('');
    return head('📋 รายการสั่งซื้อเพื่อติดตาม', 'บันทึกของที่สั่งทั่วไป ใครสั่ง กำหนดส่งเมื่อไร ถึงหรือยัง', btn('⬇ ส่งออก Excel', 'o-xl') + (admin() ? btn('＋ เพิ่มรายการ', 'o-add', { p: 1 }) : '')) +
      `<div class="mg-k">${kpi(M.ord.length, 'รายการทั้งหมด', '#0f3b94')}${kpi(M.ord.length - nOk - nBd, 'รอส่ง', '#a85a00')}${kpi(nBd, 'เลยกำหนด', '#b42323')}${kpi(nOk, 'นำส่งแล้ว', '#0b7a55')}</div>
      ${admin() ? `<div class="mg-bar mg-quick"><b>⚡ เพิ่มด่วน</b><input id="qPr" class="mg-in s" placeholder="เลขที่ PR"><input id="qItem" class="mg-in l" placeholder="รายการสินค้า"><input id="qQty" class="mg-in xs" placeholder="จำนวน" inputmode="decimal"><input id="qUnit" class="mg-in xs" placeholder="หน่วย"><input id="qDue" type="date" class="mg-in s" title="กำหนดส่ง"><input id="qRm" class="mg-in m" placeholder="หมายเหตุ">${btn('＋ เพิ่ม', 'o-quick', { p: 1 })}</div>` : ''}
      <div class="mg-bar"><input type="text" class="mg-in" id="mgOq" placeholder="🔍 ค้นหา PR / รายการ / รหัส / หมายเหตุ" value="${esc(M.oq)}">${chips(M.ost, [['all', 'ทั้งหมด'], ['wait', 'รอส่ง'], ['bd', 'เลยกำหนด'], ['ok', 'นำส่งแล้ว']], 'o-st')}
        <div class="mg-bar-r"><select id="mgOd" class="mg-in"><option value="">หน่วยงาน: ทั้งหมด</option>${depts.map(x => `<option${M.odept === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div></div>
      <div class="mg-tw"><table class="mg-t" style="min-width:1160px"><colgroup><col style="width:104px"><col><col style="width:96px"><col style="width:124px"><col style="width:104px"><col style="width:104px"><col style="width:134px"><col style="width:160px"><col style="width:172px"></colgroup>
        <thead><tr><th class="c">เลขที่ PR</th><th>รายการสินค้า</th><th class="c">จำนวน</th><th>หน่วยงาน</th><th class="c">วันที่สั่งซื้อ</th><th class="c">กำหนดส่ง</th><th class="c">สถานะ</th><th>หมายเหตุ</th><th class="c">จัดการ</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="9" class="mg-none">ยังไม่มีรายการ — กด "＋ เพิ่มรายการ" หรือพิมพ์ในแถวเพิ่มด่วน</td></tr>'}</tbody></table></div>
      <div class="mg-ft">แสดง ${rows.length} จาก ${M.ord.length} รายการ · กด "✔ รับของ" เมื่อของมาถึง ระบบจะใส่วันที่ให้</div>`;
  }
  function ordForm(o) {
    o = o || {};
    openModal(`<h4>${o.id ? 'แก้ไขรายการสั่งซื้อ' : 'เพิ่มรายการสั่งซื้อ'}</h4><div class="mg-g2">
      ${field('เลขที่ PR', `<input id="oPr" value="${esc(o.pr_no || '')}">`)}${field('รหัสสินค้า', `<input id="oCode" value="${esc(o.item_code || '')}">`)}
      ${field('รายการสินค้า', `<input id="oItem" value="${esc(o.item_name || '')}">`, 'full')}
      ${field('จำนวน', `<input id="oQty" type="number" step="any" value="${o.qty ?? ''}">`)}${field('หน่วยนับ', `<input id="oUnit" value="${esc(o.unit || '')}" placeholder="เช่น แผ่น / ถัง / อัน">`)}
      ${field('หน่วยงาน', `<input id="oDept" list="oDeptL" value="${esc(o.dept || 'คลังลูกกระดาษ')}"><datalist id="oDeptL">${[...new Set(['คลังลูกกระดาษ', 'วางแผนและผลิตแผ่น', ...M.ord.map(x => x.dept).filter(Boolean)])].map(x => `<option value="${esc(x)}">`).join('')}</datalist>`)}${field('ผู้ติดต่อ', `<input id="oCon" value="${esc(o.contact || '')}">`)}
      ${field('วันที่สั่งซื้อ', `<input id="oOrd" type="date" value="${esc(o.order_date || (o.id ? '' : isoToday()))}">`)}${field('กำหนดส่ง', `<input id="oDue" type="date" value="${esc(o.due_date || '')}">`)}
      ${field('วันที่นำส่งแล้ว (เว้นว่าง = ยังไม่ส่ง)', `<input id="oDel" type="date" value="${esc(o.delivered_date || '')}">`, 'full')}
      ${field('หมายเหตุ', `<textarea id="oRm" rows="2">${esc(o.remark || '')}</textarea>`, 'full')}</div>
      <div class="mg-mdl-ft">${btn('ยกเลิก', 'close')}${btn('💾 บันทึก', 'o-save', { p: 1, id: o.id || '' })}</div>`, true);
  }
  async function ordSave(id) {
    const g = k => $(k).value.trim();
    if (!g('oItem')) { toast('กรอกรายการสินค้าก่อน', true); return; }
    const row = { pr_no: g('oPr') || null, item_code: g('oCode') || null, item_name: g('oItem'), qty: num(g('oQty')), unit: g('oUnit') || null, dept: g('oDept') || null, contact: g('oCon') || null,
      order_date: $('oOrd').value || null, due_date: $('oDue').value || null, delivered_date: $('oDel').value || null, remark: g('oRm') || null };
    if (await dbRun(id ? supabase.from('mg_orders').update(row).eq('id', id) : supabase.from('mg_orders').insert(row), 'บันทึกแล้ว')) { closeModal(); await reload('O'); render(); }
  }
  async function ordQuick() {
    const g = k => $(k).value.trim();
    if (!g('qItem')) { toast('กรอกรายการสินค้าก่อน', true); return; }
    const row = { pr_no: g('qPr') || null, item_name: g('qItem'), qty: num(g('qQty')), unit: g('qUnit') || null, due_date: $('qDue').value || null, remark: g('qRm') || null, order_date: isoToday(), dept: 'คลังลูกกระดาษ' };
    if (await dbRun(supabase.from('mg_orders').insert(row), 'เพิ่มแล้ว')) { await reload('O'); render(); const e = $('qPr'); if (e) e.focus(); }
  }

  // ═════════ จัดการคลิก / พิมพ์ในช่อง ═════════
  function onInput(ev) {
    const t = ev.target;
    if (t.id === 'mgEq') { M.eq = t.value; keepFocus(t); }
    else if (t.id === 'mgFq') { M.fq = t.value; keepFocus(t); }
    else if (t.id === 'mgDq') { M.dq = t.value; keepFocus(t); }
    else if (t.id === 'mgOq') { M.oq = t.value; keepFocus(t); }
    else if (t.id === 'mgOd') { M.odept = t.value; render(); }
    else if (M.cat === 'F' && M.fkForm && t.closest('.mg-split')) updateSignPreview();
    else if (M.cat === 'D' && M.docForm && t.closest('.mg-split')) {
      if (t.id === 'dPick' || t.id === 'dIssue') { const prev = M.docForm.pick; readDocForm(); if (t.id === 'dPick' && t.value === 'custom' && prev === 'all') M.docForm.sel = M.emp.filter(e => e.status === 'Active').map(e => e.id); render(); }
      else if (t.classList.contains('dSel')) { readDocForm(); const c = document.querySelectorAll('.dSel:checked').length, h = document.querySelector('#mgMain .mg-cd:nth-of-type(2) h4 small'); if (h) h.textContent = '(' + c + ' คน)'; updateDocPreview(); }
      else updateDocPreview();
    }
  }
  function keepFocus(t) {
    const pos = t.selectionStart, id = t.id; render();
    const n = $(id); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* */ } }
  }
  const byId = (arr, id) => arr.find(x => String(x.id) === String(id));

  async function onClick(ev) {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act, id = b.dataset.id, v = b.dataset.v;
    switch (a) {
      case 'cat': M.cat = id; M.fkForm = null; M.docForm = null; render(); break;
      // พนักงาน
      case 'e-st': M.est = v; render(); break;
      case 'e-add': empForm(); break;
      case 'e-edit': empForm(byId(M.emp, id)); break;
      case 'e-save': empSave(id ? +id : null); break;
      case 'e-nophoto': M._photo = null; $('mgPhoto').innerHTML = '<span>ยังไม่มีรูป</span>'; break;
      case 'e-del': { const e = byId(M.emp, id); if (e && confirm(`ลบพนักงาน "${e.full_name}" ?\n(ถ้าแค่ลาออก แนะนำให้เปลี่ยนสถานะเป็น Inactive แทน)`) && await dbRun(supabase.from('mg_employees').delete().eq('id', e.id), 'ลบแล้ว')) { await reload('E'); render(); } break; }
      case 'e-xl': exportXlsx(M.emp.map(e => ({ 'รหัส': e.emp_code, 'ชื่อ-สกุล': e.full_name, 'ตำแหน่ง': e.position, 'สถานะ': e.status, 'วันที่เริ่มงาน': thai(e.start_date), 'อายุงาน': ymd(e.start_date), 'วันเกิด': thai(e.birth_date), 'อายุ': ymd(e.birth_date, 1), 'เบอร์ติดต่อ': e.phone })), 'รายชื่อพนักงาน', 'พนักงาน'); break;
      case 'e-badge': badgeModal(byId(M.emp, id)); break;
      case 'e-print': printBadge(byId(M.emp, id), $('bdTwice') && $('bdTwice').checked); break;
      // รถ
      case 'f-add': M.fkForm = { name: '', lift_lines: [] }; render(); break;
      case 'f-edit': M.fkForm = { ...byId(M.fk, id) }; render(); break;
      case 'f-back': M.fkForm = null; render(); break;
      case 'f-save': if (await fkSave()) { render(); } break;
      case 'f-print': printSign(byId(M.fk, id)); break;
      case 'f-printform': { const f = readFkForm(); if (!f.name) { toast('กรอกชื่อรถก่อน', true); break; } printSign({ ...f, _dash: $('fDash').checked }); break; }
      case 'f-del': { const f = byId(M.fk, id); if (f && confirm(`ลบรถ "${f.name}" ?`) && await dbRun(supabase.from('mg_forklifts').delete().eq('id', f.id), 'ลบแล้ว')) { await reload('F'); render(); } break; }
      case 'f-xl': exportXlsx(M.fk.map(f => ({ 'ชื่อรถ': f.name, 'เลขที่เอกสาร': f.doc_no, 'น้ำหนักท้ายรถ (ตัน)': f.weight_tail, 'เสายกสูง (เมตร)': f.mast_height, 'ยกได้ไม่เกิน (ตัน)': f.max_lift, 'เชื้อเพลิง': f.fuel, 'พิกัดการยก': (f.lift_lines || []).join(' / ') })), 'ทะเบียนรถโฟล์คลิฟท์', 'รถ'); break;
      // เอกสารรับทราบ
      case 'd-st': M.dst = v; render(); break;
      case 'd-add': M.docForm = newDoc(); render(); break;
      case 'd-edit': { const d = byId(M.docs, id); M.docForm = { ...d, pick: 'custom', sel: null, _keepNames: true, _names: d.employees, _pick0: 'custom' }; const names = d.employees || []; M.docForm.sel = M.emp.filter(e => names.includes(e.full_name)).map(e => e.id); render(); break; }
      case 'd-back': M.docForm = null; render(); break;
      case 'd-sigadd': readDocForm(); M.docForm.signers.push({ title: '', name: '' }); render(); break;
      case 'd-sigdel': readDocForm(); M.docForm.signers.splice(+id, 1); render(); break;
      case 'd-save': { const r = await docSave(); if (r) { M.docForm = null; render(); } break; }
      case 'd-print': { const r = await docSave(); if (r) { printDocument({ ...r, no: docNo(r) }); M.docForm = null; render(); } break; }
      case 'd-reprint': { const d = byId(M.docs, id); printDocument({ ...d, no: docNo(d) }); break; }
      case 'd-ret': returnModal(byId(M.docs, id)); break;
      case 'd-retsave': retSave(+id); break;
      case 'd-pdf': openPdf(byId(M.docs, id)); break;
      case 'd-del': { const d = byId(M.docs, id); if (d && confirm(`ลบเอกสารเลขที่ ${docNo(d)} ?`)) { if (d.pdf_path) supabase.storage.from('mgmt-files').remove([d.pdf_path]); if (await dbRun(supabase.from('mg_ack_docs').delete().eq('id', d.id), 'ลบแล้ว')) { await reload('D'); render(); } } break; }
      // สั่งซื้อ
      case 'o-st': M.ost = v; render(); break;
      case 'o-add': ordForm(); break;
      case 'o-edit': ordForm(byId(M.ord, id)); break;
      case 'o-save': ordSave(id ? +id : null); break;
      case 'o-quick': ordQuick(); break;
      case 'o-got': if (await dbRun(supabase.from('mg_orders').update({ delivered_date: isoToday() }).eq('id', id), 'บันทึกรับของแล้ว')) { await reload('O'); render(); } break;
      case 'o-undo': if (await dbRun(supabase.from('mg_orders').update({ delivered_date: null }).eq('id', id), 'ยกเลิกการรับของแล้ว')) { await reload('O'); render(); } break;
      case 'o-del': { const o = byId(M.ord, id); if (o && confirm(`ลบรายการ "${o.item_name}" ?`) && await dbRun(supabase.from('mg_orders').delete().eq('id', o.id), 'ลบแล้ว')) { await reload('O'); render(); } break; }
      case 'o-xl': exportXlsx(M.ord.map(o => ({ 'เลขที่ PR': o.pr_no, 'รหัสสินค้า': o.item_code, 'รายการสินค้า': o.item_name, 'จำนวน': o.qty, 'หน่วย': o.unit, 'หน่วยงาน': o.dept, 'วันที่สั่งซื้อ': thai(o.order_date), 'กำหนดส่ง': thai(o.due_date), 'สถานะ': ordSt(o)[1], 'วันที่นำส่ง': thai(o.delivered_date), 'ผู้ติดต่อ': o.contact, 'หมายเหตุ': o.remark })), 'รายการสั่งซื้อติดตาม', 'สั่งซื้อ'); break;
      case 'close': closeModal(); break;
    }
  }
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && ['qPr', 'qItem', 'qQty', 'qUnit', 'qDue', 'qRm'].includes(e.target.id)) ordQuick(); });
})();
