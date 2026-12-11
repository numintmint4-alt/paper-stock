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
  const ymd = (iso, ageOnly, toIso) => {           // อายุงาน / อายุ นับถึงวันนี้ (หรือถึงวันที่ toIso)
    if (!iso) return '';
    const a = new Date(iso + 'T00:00:00'), n = toIso ? new Date(toIso + 'T00:00:00') : new Date();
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
    { id: 'E', ico: '<svg class="mg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6"/></svg>', t: 'รายชื่อพนักงาน', s: 'ข้อมูลบุคลากรคลัง' },
    { id: 'F', ico: '<svg class="mg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 17.5v-5.5a1 1 0 0 1 1-1h5.2l2 3v3.5"/><path d="M4.6 11V6.2h3.4l1.2 4.8"/><circle cx="5.2" cy="18.2" r="1.9"/><circle cx="10.4" cy="18.2" r="1.9"/><path d="M13.2 3.2v16.6"/><path d="M13.2 6.2h3.4M13.2 18.6h3.4"/><path d="M16.6 6.2a5.2 5.2 0 0 1 4.4 2.3M16.6 18.6a5.2 5.2 0 0 0 4.4-2.3"/><circle cx="19" cy="12.4" r="3.3"/><circle cx="19" cy="12.4" r="0.8"/></svg>', t: 'ทะเบียนรถโฟล์คลิฟท์', s: 'ป้ายมาตรฐานพิกัดการยก' },
    { id: 'D', ico: '<svg class="mg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>', t: 'เอกสารรับทราบระเบียบ', s: 'ใบเซ็นรับทราบ + PDF' },
    { id: 'O', ico: '<svg class="mg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2.5l2 11h10l2-8H7"/><circle cx="9" cy="19.5" r="1.5"/><circle cx="17" cy="19.5" r="1.5"/></svg>', t: 'รายการสั่งซื้อเพื่อติดตาม', s: 'งานที่ต้องตามต่อ' }
  ];
  const M = { cat: 'E', built: false, emp: [], fk: [], docs: [], ord: [], err: '',
    eq: '', est: 'Active', oq: '', ost: 'all', odept: '', dq: '', dst: 'all', fq: '', fst: 'all',
    fkForm: null, docForm: null };

  // ───────── ข้อความแจ้ง / หน้าต่างย่อย ─────────
  function toast(msg, bad) {
    let t = $('mgToast'); if (!t) { t = document.createElement('div'); t.id = 'mgToast'; document.body.appendChild(t); }
    t.className = 'mg-toast' + (bad ? ' bad' : ''); t.textContent = msg; t.style.display = 'block';
    clearTimeout(t._h); t._h = setTimeout(() => { t.style.display = 'none'; }, bad ? 6000 : 2600);
  }
  function openModal(html, wide, cls) {
    closeModal();
    const w = document.createElement('div'); w.id = 'mgMdl'; w.className = 'mg-mdl';
    w.innerHTML = `<div class="mg-mdl-box${wide ? ' wide' : ''}${cls ? ' ' + cls : ''}">${html}</div>`;
    w.addEventListener('mousedown', e => { if (e.target === w) closeModal(); });
    w.addEventListener('click', onClick);
    document.body.appendChild(w);
  }
  function closeModal() { const w = $('mgMdl'); if (w) w.remove(); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('mgMdl')) closeModal(); });

  // ───────── พิมพ์ผ่าน iframe ซ่อน (ไม่โดนบล็อกป๊อปอัป) · เลือก "บันทึกเป็น PDF" ในหน้าต่างพิมพ์ได้ ─────────
  const FONT_URL = 'https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap';
  function printDoc(title, css, body) {
    const old = $('mgPrintFrame'); if (old) old.remove();
    const f = document.createElement('iframe'); f.id = 'mgPrintFrame';
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    document.body.appendChild(f);
    const d = f.contentWindow.document; d.open();
    d.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${esc(title)}</title><base href="${esc(location.href)}"><link rel="stylesheet" href="${FONT_URL}"><style>${css}</style></head><body>${body}</body></html>`);
    d.close();
    const go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('เปิดหน้าต่างพิมพ์ไม่ได้: ' + e.message, true); } };
    const imgs = [...d.images];
    // รอให้ฟอนต์ (Sarabun) โหลดในหน้าต่างพิมพ์ก่อน ไม่งั้นจะพิมพ์ด้วยฟอนต์สำรอง
    const lk = d.querySelector('link[rel=stylesheet]');
    const waitCss = lk ? new Promise(r => { lk.onload = lk.onerror = r; setTimeout(r, 4000); }) : Promise.resolve();
    const waitFont = () => Promise.race([
      Promise.all(['400', '600', '700'].map(w => d.fonts.load(w + ' 16px Sarabun', 'กขค'))).catch(() => 0),
      new Promise(r => setTimeout(r, 4000))]);
    Promise.all(imgs.map(im => im.complete ? 1 : new Promise(r => { im.onload = im.onerror = r; })))
      .then(() => waitCss).then(waitFont).then(() => (d.fonts && d.fonts.ready ? d.fonts.ready : 1)).then(() => setTimeout(go, 250));
  }
  const PRINT_BASE = '*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:"Sarabun","Noto Sans Thai","Tahoma",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}';

  // ═════════ ป้าย (HTML ใช้ทั้งตัวอย่างและพิมพ์) ═════════
  const IC_CLIP = '<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="15" height="20" rx="2.5"/><path d="M10 12h7M10 16.5h5M10 21h3"/><path d="M27 7.5l-9.5 9.5-1.3 4.5 4.5-1.3 9.5-9.5a2.2 2.2 0 0 0-3.2-3.2z" fill="#0b4a14"/></svg>';
  const IC_ROLL = '<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="16" cy="9" rx="9" ry="3.6"/><path d="M7 9v13c0 2 4 3.6 9 3.6s9-1.6 9-3.6V9"/><ellipse cx="16" cy="9" rx="3" ry="1.2"/></svg>';
  const IC_CK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const SIGN_CSS = `
.sg2{box-sizing:border-box;width:555px;height:785px;background:linear-gradient(180deg,#001341 0%,#00206b 55%,#0a2f8f 100%);border-radius:26px;padding:12px 12px 30px;position:relative;font-family:inherit;overflow:hidden}
.sg2 *{box-sizing:border-box}
.sg2 .in{height:100%;background:#e8742c;border-radius:16px 26px 16px 60px;position:relative;box-shadow:0 0 0 2px #fff}
.sg2 .cd{position:absolute;left:5px;top:8px;right:6px;bottom:5px;background:#fafafa;border-radius:12px 94px 12px 54px}
.sg2 .t1{position:absolute;left:0;right:0;top:10px;text-align:center;font-size:32px;font-weight:800;color:#00164f;line-height:1.15}
.sg2 .t2{position:absolute;left:0;right:0;top:54px;text-align:center;font-size:43px;font-weight:900;color:#00164f;line-height:1.25}
.sg2 .ln{position:absolute;left:32px;right:30px;top:116px;height:3px;background:#e8742c}
.sg2 .ln i{position:absolute;top:1px;width:26px;height:15px;transform:skewX(-35deg);background:linear-gradient(90deg,#b8480c,#f08030)}
.sg2 .slot{position:absolute;left:30px;right:30px;top:140px;height:196px;border-radius:18px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}
.sg2 .slot b{font-size:22px;font-weight:700;color:#a3aec2;letter-spacing:1px}.sg2 .slot small{font-size:13px;color:#b4bdcd}
.sg2 .slot.dash{border:1.5px dashed #b8c4da}
.sg2 .tab{position:absolute;top:372px;height:30px;width:64px;z-index:2}
.sg2 .tab.l{left:-8px;background:linear-gradient(90deg,#e8651a,#ff8a3a 55%,rgba(255,200,150,.2))}
.sg2 .tab.r{right:-8px;background:linear-gradient(270deg,#e8651a,#ff8a3a 55%,rgba(255,200,150,.2))}
.sg2 .pill{position:absolute;left:28px;right:28px;top:346px;height:84px;border-radius:24px;background:linear-gradient(90deg,#00103a,#00296e 30%,#00266b 65%,#00103a);color:#fff;text-align:center;font-weight:900;letter-spacing:4px;line-height:84px;box-shadow:0 5px 12px rgba(0,16,58,.35);white-space:nowrap;overflow:hidden;z-index:3}
.sg2 .low{position:absolute;left:30px;right:24px;top:446px;bottom:18px;display:flex;flex-direction:column;gap:12px}
.sg2 .gr{position:relative;height:142px;flex:none}
.sg2 .gtab,.sg2 .otab{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 16px 0 10px;color:#fff;border-radius:12px 12px 0 0;font-size:15px;font-weight:800;position:relative;z-index:2;line-height:1}
.sg2 .gtab{background:linear-gradient(90deg,#127024,#0a4e14)}.sg2 .otab{background:linear-gradient(90deg,#f08030,#c04f15)}
.sg2 .gtab svg,.sg2 .otab svg{width:18px;height:18px;flex:none}
.sg2 .gbox{width:292px;border:2px solid #0e5a17;border-radius:0 16px 16px 16px;padding:7px 12px 7px;background:#fff;margin-top:-1px;position:relative;z-index:1}
.sg2 .gbox div{display:flex;align-items:center;gap:8px;padding:2.5px 0;font-size:14.5px;font-weight:600;color:#3d6b44;line-height:1.3}
.sg2 .gbox div i{flex:none;width:20px;height:20px;border-radius:50%;background:#e7f4e9;border:1.3px solid #2c8a3a;display:flex;align-items:center;justify-content:center}
.sg2 .gbox div span{flex:1}.sg2 .gbox div b{font-size:16px;font-weight:900;color:#0e5a17;white-space:nowrap}
.sg2 .dem{position:absolute;left:206px;top:0;font-style:italic;font-size:11px;color:#2c6e35;font-weight:700;letter-spacing:.5px;line-height:28px;z-index:3}
.sg2 .fk{position:absolute;right:-6px;top:10px;width:176px;mix-blend-mode:multiply}
.sg2 .or{position:relative;flex:none}.sg2 .or .dem{left:auto;right:0;color:#b4561a}
.sg2 .obox{border:2px solid #e8742c;border-radius:0 16px 16px 16px;background:linear-gradient(90deg,#fffaf5 40%,#fdebd8);padding:7px 10px;margin-top:-1px;position:relative;z-index:1}
.sg2 .cds{display:grid;gap:8px}
.sg2 .cx{background:#fff;border:1.3px solid #f2c9a4;border-radius:12px;text-align:center;padding:4px 2px 4px;position:relative}
.sg2 .cx small{display:block;font-size:12px;font-weight:800;color:#a85a00;letter-spacing:.3px;padding-left:16px}
.sg2 .cx b{display:block;font-size:31px;line-height:1.05;color:#c04f15;font-weight:900}.sg2 .cx span{font-size:12.5px;font-weight:800;color:#c04f15}
.sg2 .cx svg{position:absolute;left:7px;top:7px;color:#ee9a5a}
.sg2 .obox p{margin:0;color:#c04f15;font-size:16px;font-style:italic;font-weight:900;line-height:1.2}
.sg2 .chev{position:absolute;left:26px;bottom:7px;z-index:3}`;
  const IC_CLIP2 = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="4" width="15" height="17.5" rx="2.2"/><path d="M9 4V2.8h6V4"/><path d="M8.2 10.6l1.5 1.5 2.6-2.8M14.5 11h2M8.2 16h8"/></svg>';
  const RLP = '<ellipse cx="12" cy="6.8" rx="7.2" ry="3"/><path d="M4.8 6.8v10.4c0 1.7 3.2 3 7.2 3s7.2-1.3 7.2-3V6.8"/><ellipse cx="12" cy="6.8" rx="2.4" ry="1"/>';
  const IC_ROLL2 = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${RLP}</svg>`;
  const IC_CK2 = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="#1c7a2b" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 12.5l4.2 4.2L18.5 7.8"/></svg>';
  function liftCards(lines) {
    const ps = lines.map(l => { const m = String(l).match(/^(.*?)\s*=\s*(\d+)\s*(.*)$/); return m ? { s: m[1], n: m[2], u: m[3] || 'ม้วน' } : null; });
    if (!lines.length || ps.some(x => !x) || ps.length > 4) return `<p>${lines.map(esc).join('<br>')}</p>`;
    return `<div class="cds" style="grid-template-columns:repeat(${ps.length},1fr)">${ps.map((p, i) => { const w = 14 + Math.round(i * 10 / Math.max(1, ps.length - 1)); return `<div class="cx"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:${w}px;height:${w}px">${RLP}</svg><small>${esc(p.s)}</small><b>${esc(p.n)}</b><span>${esc(p.u)}</span></div>`; }).join('')}</div>`;
  }
  function signHTML(f, o) {
    o = o || {};
    const lines = Array.isArray(f.lift_lines) ? f.lift_lines : [];
    const nm = String(f.name || '').trim() || 'ชื่อรถ';
    const fs = nm.length > 12 ? Math.max(34, Math.floor(58 * 12 / nm.length)) : 58;
    const has = v => v != null && v !== '';
    const det = [
      has(f.weight_tail) ? ['น้ำหนักเหล็กท้ายรถ', `${f.weight_tail} ตัน`] : null,
      has(f.mast_height) ? ['เสายกสูง', `${f.mast_height} เมตร`] : null,
      has(f.max_lift) ? ['ยกน้ำหนักได้ไม่เกิน', `${f.max_lift} ตัน`] : null,
      f.fuel ? ['เชื้อเพลิง', f.fuel] : null].filter(Boolean);
    return `<div class="sg2"><div class="in"><div class="cd"></div>
      <div class="t1">มาตรฐานพิกัด</div><div class="t2">การยกน้ำหนักรถหนีบ</div><div class="ln"><i style="right:72px"></i><i style="right:36px"></i><i style="right:0"></i></div>
      <div class="slot${o.dash === false ? '' : ' dash'}">${o.dash === false ? '' : '<b>พื้นที่ติดป้ายผู้รับผิดชอบ</b><small>ติดป้ายผู้รับผิดชอบรถคันนี้ตรงนี้</small>'}</div>
      <div class="tab l"></div><div class="tab r"></div>
      <div class="pill" style="font-size:${fs}px">${esc(nm)}</div>
      <div class="low"><div class="gr"><div class="gtab">${IC_CLIP2}รายละเอียด</div><span class="dem">${esc(f.doc_no || '')}</span><div class="gbox">${det.map(([a, b]) => `<div><i>${IC_CK2}</i><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}</div><img class="fk" src="${IMG_FK}" alt=""></div>
      <div class="or"><div class="otab">${IC_ROLL2}${esc((f.lift_title || '').replace(/\s*:\s*$/, ''))}</div><span class="dem">${esc(f.doc_no || '')}</span><div class="obox">${liftCards(lines)}</div></div></div>
      </div><svg class="chev" width="44" height="19" viewBox="0 0 52 22" fill="none" stroke="url(#cg)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#8f9cc4"/></linearGradient></defs><path d="M4 3l9 8-9 8M20 3l9 8-9 8M36 3l9 8-9 8"/></svg></div>`;
  }
  function printSign(f) {
    const s = 793.7 / 555;
    printDoc('ป้ายพิกัดการยก ' + f.name,
      PRINT_BASE + '@page{size:A4 portrait;margin:0}.pg{width:210mm;height:297mm;overflow:hidden}.sc{transform:scale(' + s + ');transform-origin:0 0;width:555px;height:785px}' + SIGN_CSS,
      `<div class="pg"><div class="sc">${signHTML(f)}</div></div>`);
  }

  // ───────── ป้ายพนักงาน (175 × 74 มม. = ขนาดช่องว่างบนป้ายรถ) ─────────
  const BADGE_CSS = `
  .bd{position:relative;width:661px;height:280px;background:linear-gradient(90deg,#fff 62%,#f2f6fd);border:1.5px solid #d5dbe7;border-radius:22px;font-family:inherit;overflow:hidden;color:#0b2a66}
  .bd:before{content:"";position:absolute;left:0;top:0;bottom:0;width:12px;background:#0b2a66}
  .bd:after{content:"";position:absolute;left:0;top:0;width:12px;height:70px;background:#f08a1c;border-radius:22px 0 0 0}
  .bd .ph{position:absolute;left:44px;top:34px;width:176px;height:212px;border:4px solid #0b2a66;border-radius:16px;overflow:hidden;background:#dfe6f3}
  .bd .ph img{width:100%;height:100%;object-fit:cover;object-position:top}
  .bd .ph.no{display:flex;align-items:center;justify-content:center;color:#7a8aa6;font-size:18px;text-align:center}
  .bd .t{position:absolute;left:252px;right:24px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
  .bd .k{font-size:23px;font-weight:800;color:#e07a10;line-height:1.3}
  .bd .n{font-size:40px;font-weight:800;line-height:1.15}
  .bd .ln{width:64px;height:4px;background:#f08a1c;border-radius:4px;margin:12px 0}
  .bd .pos{font-size:22px;font-weight:700;line-height:1.3}
  .bd .d{font-size:18px;font-weight:600;color:#4a5b7c;line-height:1.5;margin-top:4px}
  .bd .rb{position:absolute;right:0;top:26px;background:#0b2a66;color:#fff;font-size:21px;font-weight:800;padding:6px 26px 6px 34px;clip-path:polygon(14px 0,100% 0,100% 100%,14px 100%,0 50%);display:flex;align-items:center;gap:8px}
  .bd .rb svg{width:20px;height:20px}
  .bd.resp .t{top:40px}`;
  const IC_USER = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
  function badgeHTML(e, plain) {
    const pos = e.badge_position || e.position || '';
    const posH = esc(pos).replace(/(ม้วนกระดาษ|ลูกกระดาษ)/g, '<span style="white-space:nowrap">$1</span>');
    const ph = e.photo ? `<div class="ph"><img src="${esc(e.photo)}" alt=""></div>` : '<div class="ph no">ยังไม่มีรูป<br>(อัปโหลดในหน้าแก้ไข)</div>';
    return plain
      ? `<div class="bd plain">${ph}<div class="t"><div class="k">แผนกคลังลูกกระดาษ</div><div class="n">${esc(e.full_name)}</div><div class="ln"></div><div class="pos">ตำแหน่ง ${posH}</div><div class="d">ฝ่ายวางแผนและผลิตแผ่น</div></div></div>`
      : `<div class="bd resp">${ph}<div class="rb">${IC_USER}ผู้รับผิดชอบ</div><div class="t"><div class="k">แผนกคลังลูกกระดาษ</div><div class="n">${esc(e.full_name)}</div><div class="ln"></div><div class="pos">ตำแหน่ง ${posH}</div><div class="d">ฝ่ายวางแผนและผลิตแผ่น</div></div></div>`;
  }
  function printBadge(e, twice, plain) {
    const one = `<div class="row">${badgeHTML(e, plain)}</div>`;
    printDoc((plain ? 'ป้ายพนักงาน ' : 'ป้ายผู้รับผิดชอบ ') + e.full_name,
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
  window.mgBannerChips = () => [['mgus', 'พนักงาน ' + M.emp.length + ' คน'], ['mgfk', 'รถโฟล์คลิฟท์ ' + M.fk.length + ' คัน'], ['mgdoc', 'เอกสารรับทราบ ' + M.docs.length + ' ฉบับ'], ['mgcart', 'ติดตามสั่งซื้อ ' + M.ord.length + ' รายการ']];
  function renderNav() {
    const cnt = { E: M.emp.length, F: M.fk.length, D: M.docs.length, O: M.ord.length };
    $('mgNav').innerHTML = '<div class="mg-nav-h">หมวดงานบริหารจัดการ</div>' +
      CATS.map(c => `<button type="button" class="mg-it${M.cat === c.id ? ' on' : ''}" data-act="cat" data-id="${c.id}"><span class="mg-ic">${c.ico}</span><span class="mg-tx">${c.t}<small>${c.s}</small></span><em>${cnt[c.id]}</em></button>`).join('') +
      '<div class="mg-add">＋ หมวดอื่นในอนาคต</div>';
  }
  function render() {
    if (!M.built) return;
    renderNav();
    if (window.refreshBannerChips) window.refreshBannerChips();
    const m = $('mgMain');
    if (M.err) { m.innerHTML = `<div class="mg-empty bad">${esc(M.err)}</div>`; return; }
    if (M.cat === 'E') m.innerHTML = viewEmp();
    else if (M.cat === 'F') m.innerHTML = M.fkForm ? viewFkForm() : viewFk();
    else if (M.cat === 'D') m.innerHTML = M.docForm ? viewDocForm() : viewDocs();
    else m.innerHTML = viewOrd();
    if (M.cat === 'F' && M.fkForm) fkRecRender();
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
  const SV = p => `<svg class="mg-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const SVG = {
    us: SV('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14a6.5 6.5 0 0 1 3.5 6"/>'),
    ok: SV('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>'),
    fk: SV('<path d="M2 17.5v-5.5a1 1 0 0 1 1-1h5.2l2 3v3.5"/><path d="M4.6 11V6.2h3.4l1.2 4.8"/><circle cx="5.2" cy="18.2" r="1.9"/><circle cx="10.4" cy="18.2" r="1.9"/><path d="M13.2 3.2v16.6"/><path d="M13.2 6.2h3.4M13.2 18.6h3.4"/><path d="M16.6 6.2a5.2 5.2 0 0 1 4.4 2.3M16.6 18.6a5.2 5.2 0 0 0 4.4-2.3"/><circle cx="19" cy="12.4" r="3.3"/><circle cx="19" cy="12.4" r="0.8"/>'),
    pa: SV('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5v5M14.5 9.5v5"/>'),
    cal: SV('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'),
    cake: SV('<path d="M4 20h16v-6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2zM4 16c2 1.5 3 1.5 4 0s3-1.5 4 0 3 1.5 4 0 3-1.5 4 0M12 12V8M12 5.5v.5"/>'),
    ph: SV('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>'),
    id: SV('<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.5-2 5.5-2 6 0M14 10h4M14 14h3"/>'),
    cv: SV('<path d="M9 6l6 6-6 6"/>'),
    cam: SV('<path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>'),
    doc: SV('<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>'),
    cart: SV('<circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2.5l2 11h10l2-8H7"/>'),
    clk: SV('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    warn: SV('<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>'),
    box: SV('<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>'),
    gas: SV('<path d="M5 20V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15M4 20h12M15 9h2.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V9l-3-3M7.5 7h5"/>'),
    x: SV('<path d="M6 6l12 12M18 6L6 18"/>')
  };
  const kpi2 = (ico, n, l, c, bg, bar, unit) => `<div class="mg-k2" style="--c:${c};--bg:${bg}"><div class="mg-k2i">${ico}</div><div><div class="mg-k2n">${n}<small>${unit || 'คน'}</small></div><div class="mg-k2l">${l}</div>${bar != null ? `<div class="mg-k2b"><i style="width:${bar}%"></i></div>` : ''}</div></div>`;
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
    const trs = rows.map(e => `<tr class="mg-row" data-act="e-view" data-id="${e.id}" title="คลิกเพื่อดูรายละเอียด">
      <td class="c">${esc(e.emp_code)}</td>
      <td><b>${esc(e.full_name)}</b></td>
      <td>${esc(e.position || '-')}</td>
      <td class="c nw">${esc(e.phone || '-')}</td>
      <td class="c">${ch(e.status === 'Active' ? 'ok' : 'gr', esc(e.status))}</td>
      <td class="c nw">${admin() ? `<button type="button" class="mg-ib" title="แก้ไข" data-act="e-edit" data-id="${e.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="e-del" data-id="${e.id}">🗑</button>` : '<span class="mg-dim">—</span>'}</td>
      </tr>`).join('');
    const pct = M.emp.length ? Math.round(act * 100 / M.emp.length) : 0;
    return head(SVG.us + ' รายชื่อพนักงาน', 'พนักงานแผนกคลังลูกกระดาษ', '') +
      `<div class="mg-k4">${kpi2(SVG.us, M.emp.length, 'พนักงานทั้งหมด', '#1d56c8', '#e8f0ff')}${kpi2(SVG.ok, act, `Active · ${pct}%`, '#0b8a5e', '#e2f8ef', pct)}${kpi2(SVG.fk, dr, 'พนักงานขับรถ', '#d9731a', '#fff1e0')}${kpi2(SVG.pa, M.emp.length - act, 'Inactive', '#64748b', '#eef1f6')}</div>
      <div class="mg-bar"><input type="text" class="mg-in" id="mgEq" placeholder="🔍 ค้นหา ชื่อ / รหัส / ตำแหน่ง" value="${esc(M.eq)}">
        ${chips(M.est, [['Active', 'Active'], ['Inactive', 'Inactive'], ['all', 'ทั้งหมด']], 'e-st')}
        <div class="mg-bar-r e">${btn('⬇ ส่งออก Excel', 'e-xl')}${btn('🖨 ป้ายพนักงาน', 'bm-open', { cls: 'bm' })}${admin() ? btn('＋ เพิ่มพนักงาน', 'e-add', { p: 1 }) : ''}</div></div>
      <div class="mg-tw"><table class="mg-t mg-cp"><colgroup><col style="width:100px"><col style="width:280px"><col><col style="width:140px"><col style="width:120px"><col style="width:130px"></colgroup>
        <thead><tr><th class="c">รหัส</th><th>ชื่อพนักงาน</th><th>ตำแหน่ง</th><th class="c">เบอร์ติดต่อ</th><th class="c">สถานะ</th><th class="c th-o">จัดการ</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="6" class="mg-none">ไม่พบข้อมูล</td></tr>'}</tbody></table></div>
      <div class="mg-ft">แสดง ${rows.length} จาก ${M.emp.length} คน · คลิกที่แถวเพื่อดูรายละเอียด</div>`;
  }
  function empView(e) {
    if (!e) return;
    const it = (ico, l, v, extra) => `<div class="mg-si"><div class="mg-sic">${ico}</div><div><small>${l}</small><b>${v}</b>${extra ? `<em>${extra}</em>` : ''}</div></div>`;
    const ini = String(e.full_name || '').replace(/^(นางสาว|น\.ส\.|นาย|นาง|ว่าที่ร้อยตรี)\s*/, '').trim().charAt(0) || '?';
    openModal(`<div class="mg-sh"><div class="mg-sph">${e.photo ? `<img src="${esc(e.photo)}" alt="">` : '<span>ยังไม่มีรูป</span>'}</div>
        <div><div class="mg-st">ข้อมูลพนักงาน · รหัส ${esc(e.emp_code)}</div><h2>${esc(e.full_name)}</h2><div class="mg-sps">${esc(e.position || '-')}</div>
          <div class="mg-scs"><span class="mg-sc ${e.status === 'Active' ? 'g' : ''}">${esc(e.status)}</span>${e.is_driver ? '<span class="mg-sc o">พนักงานขับรถ</span>' : ''}</div></div>
        <button type="button" class="mg-sx" data-act="close" title="ปิด">${SVG.x}</button></div>
      <div class="mg-sb"><div class="mg-sg">
        ${it(SVG.cal, 'วันที่เริ่มงาน', e.start_date ? thaiLong(e.start_date) : '<span class="mg-miss">ยังไม่มีข้อมูล</span>', e.start_date ? 'อายุงาน ' + ymd(e.start_date, 0, e.end_date || null) : '')}
        ${it(SVG.cake, 'วันเกิด', e.birth_date ? thaiLong(e.birth_date) : '<span class="mg-miss">ยังไม่มีข้อมูล</span>', e.birth_date ? 'อายุ ' + ymd(e.birth_date, 1) : '')}
        ${e.end_date ? `<div class="mg-sw">${it(SVG.cal, 'วันที่สิ้นสุดการทำงาน', thaiLong(e.end_date), e.start_date ? 'อายุงานรวม ' + ymd(e.start_date, 0, e.end_date) : '')}</div>` : ''}
        ${it(SVG.ph, 'เบอร์ติดต่อ', esc(e.phone || '-'))}
        ${it(SVG.id, 'ตำแหน่งที่แสดงบนป้าย', esc(e.badge_position || e.position || '-'))}</div>
        <div class="mg-sbl"><small>ประวัติพนักงาน</small><div>${e.history ? esc(e.history).replace(/\n/g, '<br>') : '—'}</div></div>
        <div class="mg-sbl"><small>โน้ต</small><div>${e.note ? esc(e.note).replace(/\n/g, '<br>') : '—'}</div></div></div>
      <div class="mg-sf"><span class="mg-sn">ดูข้อมูลอย่างเดียว</span>${btn('ปิด', 'close')}${admin() ? btn('✎ แก้ไข', 'e-edit', { p: 1, id: e.id }) : ''}${btn('🖨 พิมพ์ป้าย', 'e-badge', { cls: 'o', id: e.id })}</div>`, true, 'nop');
  }
  function empForm(e) {
    e = e || { status: 'Active' };
    openModal(`<h4>${e.id ? 'แก้ไขพนักงาน' : 'เพิ่มพนักงาน'}</h4>
      <div class="mg-g3">
        <div class="mg-photo"><div class="mg-pv" id="mgPhoto">${e.photo ? `<img src="${esc(e.photo)}" alt="">` : '<span>ยังไม่มีรูป</span>'}</div>
          <label class="mg-btn">${SVG.cam} เลือกรูป<input type="file" id="mgPhotoIn" accept="image/*" hidden></label><button type="button" class="mg-btn" data-act="e-nophoto">ลบรูป</button></div>
        <div class="mg-g2">
          ${field('รหัสพนักงาน', `<input id="eCode" value="${esc(e.emp_code || '')}">`)}${field('สถานะ', `<select id="eSt"><option${e.status === 'Active' ? ' selected' : ''}>Active</option><option${e.status === 'Inactive' ? ' selected' : ''}>Inactive</option></select>`)}
          <div class="mg-f full" id="eEndBox"${e.status === 'Inactive' ? '' : ' style="display:none"'}><label>วันที่สิ้นสุดการทำงาน <span class="mg-req">* จำเป็นเมื่อเป็น Inactive</span></label><input type="date" id="eEnd" value="${esc(e.end_date || '')}"></div>
          ${field('ชื่อ-สกุล', `<input id="eName" value="${esc(e.full_name || '')}">`, 'full')}
          ${field('ตำแหน่ง', `<input id="ePos" value="${esc(e.position || '')}">`, 'full')}
          ${field('วันที่เริ่มงาน', `<input type="date" id="eStart" value="${esc(e.start_date || '')}">`)}${field('วันเกิด', `<input type="date" id="eBirth" value="${esc(e.birth_date || '')}">`)}
          ${field('เบอร์ติดต่อ', `<input id="ePhone" value="${esc(e.phone || '')}">`)}
          <div class="mg-f mg-chk"><label><input type="checkbox" id="eDrv"${e.is_driver ? ' checked' : ''}> พนักงานขับรถ (พิมพ์ป้ายผู้รับผิดชอบได้)</label></div>
          ${field('ตำแหน่งที่แสดงบนป้าย (ไม่บังคับ — ว่าง = ใช้ตำแหน่งปกติ)', `<input id="eBadge" value="${esc(e.badge_position || '')}" placeholder="เช่น เจ้าหน้าที่ป้อนลูกกระดาษ">`, 'full')}
          ${field('ประวัติพนักงาน', `<textarea id="eHist" rows="2">${esc(e.history || '')}</textarea>`, 'full')}
          ${field('โน้ต', `<textarea id="eNote" rows="2">${esc(e.note || '')}</textarea>`, 'full')}
        </div></div>
      <div class="mg-mdl-ft">${btn('ยกเลิก', 'close')}${btn('💾 บันทึก', 'e-save', { p: 1, id: e.id || '' })}</div>`, true);
    M._photo = e.photo || null;
    $('eSt').onchange = () => { $('eEndBox').style.display = $('eSt').value === 'Inactive' ? '' : 'none'; };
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
    const inactive = $('eSt').value === 'Inactive';
    if (inactive && !$('eEnd').value) { toast('สถานะ Inactive ต้องกรอก "วันที่สิ้นสุดการทำงาน"', true); return; }
    if (inactive && $('eStart').value && $('eEnd').value < $('eStart').value) { toast('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มงาน', true); return; }
    const row = { end_date: inactive ? $('eEnd').value : null, emp_code: g('eCode'), full_name: g('eName'), position: g('ePos') || null, status: $('eSt').value, start_date: $('eStart').value || null, birth_date: $('eBirth').value || null,
      phone: g('ePhone') || null, is_driver: $('eDrv').checked, badge_position: g('eBadge') || null, photo: M._photo || null, history: g('eHist') || null, note: g('eNote') || null };
    const ok = await dbRun(id ? supabase.from('mg_employees').update(row).eq('id', id) : supabase.from('mg_employees').insert(row), 'บันทึกแล้ว');
    if (ok) { closeModal(); await reload('E'); render(); }
  }
  // ═════════ พิมพ์ป้ายหลายคน ═════════
  const bmSrc = () => M.emp.filter(e => e.status === 'Active' && (M.bm.who !== 'drv' || e.is_driver));
  const bmPeople = () => M.emp.filter(e => e.status === 'Active' && M.bm.sel.has(String(e.id)));
  function bmListHTML() {
    const b = M.bm, q = (b.q || '').trim().toLowerCase();
    const src = bmSrc().filter(e => !q || (e.full_name + ' ' + e.emp_code + ' ' + (e.position || '')).toLowerCase().includes(q));
    return src.map(e => `<label class="bm-r"><input type="checkbox" class="bmSel" data-id="${e.id}"${b.sel.has(String(e.id)) ? ' checked' : ''}><b>${esc(e.full_name)}</b><span>${esc(e.position || '')}</span></label>`).join('') || '<div class="mg-none" style="padding:16px;text-align:center;color:#64748b">ไม่พบรายชื่อ</div>';
  }
  function bmRefresh() {
    const b = M.bm, n = bmPeople().length, tw = $('bdTwice') && $('bdTwice').checked ? 2 : 1;
    document.querySelectorAll('#bmType button').forEach(x => x.classList.toggle('on', x.dataset.v === b.type));
    document.querySelectorAll('#bmWho button').forEach(x => x.classList.toggle('on', x.dataset.v === b.who));
    $('bmLst').innerHTML = bmListHTML();
    const tot = n * tw;
    $('bmSm').innerHTML = `จะพิมพ์ <b>${tot} ใบ</b> · ${b.type === 'plain' ? 'ป้ายพนักงาน' : 'ป้ายผู้รับผิดชอบ'} · ${Math.ceil(tot / 3) || 0} หน้า A4`;
    document.querySelectorAll('#mgMdl [data-act="bm-print"]').forEach(x => { x.disabled = !n; x.style.opacity = n ? '' : '.5'; });
  }
  function bmOpen() {
    const nAct = M.emp.filter(e => e.status === 'Active').length, nDrv = M.emp.filter(e => e.status === 'Active' && e.is_driver).length;
    M.bm = { type: 'plain', who: 'sel', q: '', sel: new Set() };
    openModal(`<h4>🖨 พิมพ์ป้ายพนักงาน</h4>
      <p class="mg-hint" style="margin:0 0 6px">พิมพ์ป้ายแบบเดียวกันให้ทุกคนที่เลือก · กระดาษ A4 หน้าละ 3 ใบ</p>
      <div class="bm-st"><i>1</i>เลือกแบบป้าย (ใช้แบบเดียวกันทั้งหมด)</div>
      <div class="mg-bdseg" id="bmType"><button type="button" data-act="bm-type" data-v="plain">ป้ายพนักงาน (ไม่มีหัวข้อ)</button><button type="button" data-act="bm-type" data-v="resp">ป้ายผู้รับผิดชอบ (ติดบนป้ายรถ)</button></div>
      <div class="bm-st"><i>2</i>เลือกคนที่จะพิมพ์</div>
      <div class="mg-bdseg" id="bmWho"><button type="button" data-act="bm-who" data-v="all">ทั้งหมด (Active ${nAct} คน)</button><button type="button" data-act="bm-who" data-v="sel">เลือกรายคน</button><button type="button" data-act="bm-who" data-v="drv">พนักงานขับรถ (${nDrv} คน)</button></div>
      <div id="bmPick"><div class="bm-tb"><input type="text" id="bmQ" placeholder="🔍 ค้นหาชื่อ / รหัส"><u data-act="bm-all">เลือกทั้งหมด</u><u data-act="bm-none">ล้างที่เลือก</u></div><div class="bm-lst" id="bmLst"></div></div>
      <div class="bm-sm" id="bmSm"></div>
      <div class="mg-mdl-ft"><label class="mg-chk2"><input type="checkbox" id="bdTwice"> พิมพ์ 2 ชุด (สำรอง)</label>${btn('ปิด', 'close')}<button type="button" class="mg-btn" data-act="bm-print" data-pdf="1">⬇ บันทึก PDF</button><button type="button" class="mg-btn p" data-act="bm-print">🖨 พิมพ์ป้าย</button></div>
      <p class="mg-hint s">หมายเหตุ: ปุ่ม "บันทึก PDF" เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ ให้เลือกเครื่องพิมพ์เป็น "บันทึกเป็น PDF"</p>`, true);
    const w = $('mgMdl');
    w.addEventListener('input', e => { if (e.target.id === 'bmQ') { M.bm.q = e.target.value; $('bmLst').innerHTML = bmListHTML(); } });
    w.addEventListener('change', e => {
      const t = e.target;
      if (t.classList.contains('bmSel')) { t.checked ? M.bm.sel.add(String(t.dataset.id)) : M.bm.sel.delete(String(t.dataset.id)); bmRefresh(); }
      else if (t.id === 'bdTwice') bmRefresh();
    });
    bmRefresh();
  }
  function printBadges(list, plain, twice) {
    const cards = []; list.forEach(e => { cards.push(badgeHTML(e, plain)); if (twice) cards.push(badgeHTML(e, plain)); });
    let html = '';
    for (let i = 0; i < cards.length; i += 3) html += `<div class="pg">${cards.slice(i, i + 3).map(c => `<div class="row">${c}</div>`).join('')}</div>`;
    printDoc(plain ? 'ป้ายพนักงาน' : 'ป้ายผู้รับผิดชอบ', PRINT_BASE + '@page{size:A4 portrait;margin:10mm}.pg{page-break-after:always}.pg:last-child{page-break-after:auto}.row{margin:0 0 8mm;page-break-inside:avoid}' + BADGE_CSS, html);
  }
  const bdScale = (e, plain) => `<div class="mg-scale" style="width:440px;height:${Math.round(280 * 440 / 661)}px"><div style="transform:scale(${440 / 661});transform-origin:0 0;width:661px"><style>${BADGE_CSS}</style>${badgeHTML(e, plain)}</div></div>`;
  function badgeModal(e) {
    M.bdT = e.is_driver ? 'resp' : 'plain';
    openModal(`<h4>🖨 พิมพ์ป้าย · ${esc(e.full_name)}</h4>
      <div class="mg-bdseg" id="bdSeg" data-id="${e.id}">${e.is_driver ? `<button type="button" data-act="bd-type" data-v="resp" class="${M.bdT === 'resp' ? 'on' : ''}">ป้ายผู้รับผิดชอบ (ติดบนป้ายรถ)</button>` : ''}<button type="button" data-act="bd-type" data-v="plain" class="${M.bdT === 'plain' ? 'on' : ''}">ป้ายพนักงาน (ไม่มีหัวข้อ)</button></div>
      <div class="mg-pvbox" id="bdPv">${bdScale(e, M.bdT === 'plain')}</div>
      <p class="mg-hint">ขนาด 175 × 74 มม. (กระดาษ A4) · เลือกแบบเดียวต่อการพิมพ์หนึ่งครั้ง · ข้อมูลดึงจากทะเบียนพนักงาน</p>
      <div class="mg-mdl-ft"><label class="mg-chk2"><input type="checkbox" id="bdTwice"> พิมพ์ 2 ใบ (สำรอง)</label>${btn('ปิด', 'close')}${btn('⬇ บันทึก PDF', 'e-print', { id: e.id })}${btn('🖨 พิมพ์ป้าย', 'e-print', { p: 1, id: e.id })}</div>
      <p class="mg-hint s">หมายเหตุ: ปุ่ม "บันทึก PDF" เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ ให้เลือกเครื่องพิมพ์เป็น "บันทึกเป็น PDF"</p>`, true);
  }

  // ═════════ 2) ทะเบียนรถโฟล์คลิฟท์ ═════════
  function viewFk() {
    const q = M.fq.trim().toLowerCase();
    const fkSt = f => M.fst === 'ds' ? /ดีเซล/.test(f.fuel || '') : M.fst === 'gs' ? /แก๊ส|เบนซิน/.test(f.fuel || '') : M.fst === 'np' ? !f.photo : true;
    const rows = M.fk.filter(f => fkSt(f) && (!q || (f.name + ' ' + (f.lift_lines || []).join(' ')).toLowerCase().includes(q)));
    const nDs = M.fk.filter(f => /ดีเซล/.test(f.fuel || '')).length, nGs = M.fk.filter(f => /แก๊ส|เบนซิน/.test(f.fuel || '')).length;
    const nNoPh = M.fk.filter(f => !f.photo).length;
    const trs = rows.map(f => `<tr class="mg-row" data-act="f-view" data-id="${f.id}" title="คลิกเพื่อดูรายละเอียด">
      <td><b>${esc(f.name)}</b></td><td class="c">${f.max_lift ?? '-'}</td><td class="c">${esc(f.fuel || '-')}</td>
      <td class="c nw">${admin() ? `<button type="button" class="mg-ib" title="แก้ไข" data-act="f-edit" data-id="${f.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="f-del" data-id="${f.id}">🗑</button>` : '<span class="mg-dim">—</span>'}</td></tr>`).join('');
    return head(SVG.fk + ' ทะเบียนรถโฟล์คลิฟท์', 'กรอกรายละเอียดรถ แล้วพิมพ์ป้ายมาตรฐานพิกัดการยกน้ำหนักได้เลย', '') +
      `<div class="mg-k4">${kpi2(SVG.fk, M.fk.length, 'รถทั้งหมด', '#1d56c8', '#e8f0ff', null, 'คัน')}${kpi2(SVG.gas, nDs, 'เชื้อเพลิงดีเซล', '#d9731a', '#fff1e0', null, 'คัน')}${kpi2(SVG.ok, nGs, 'แก๊ส / เบนซิน', '#0b8a5e', '#e2f8ef', null, 'คัน')}${kpi2(SVG.cam, nNoPh, 'ยังไม่มีรูปรถ', '#64748b', '#eef1f6', null, 'คัน')}</div>
      <div class="mg-bar"><input type="text" class="mg-in" id="mgFq" placeholder="🔍 ค้นหา ชื่อรถ / พิกัด" value="${esc(M.fq)}">${chips(M.fst, [['all', 'ทั้งหมด'], ['ds', 'ดีเซล'], ['gs', 'แก๊ส / เบนซิน'], ['np', 'ยังไม่มีรูปรถ']], 'f-st')}<div class="mg-bar-r e">${btn('⬇ ส่งออก Excel', 'f-xl')}${btn('🖨 พิมพ์ป้าย', 'fb-open', { cls: 'bm' })}${admin() ? btn('＋ เพิ่มรถ', 'f-add', { p: 1 }) : ''}</div></div>
      <div class="mg-tw"><table class="mg-t mg-cp"><colgroup><col><col style="width:200px"><col style="width:180px"><col style="width:130px"></colgroup>
        <thead><tr><th>ชื่อรถ</th><th class="c" style="white-space:nowrap">ยกได้ไม่เกิน (ตัน)</th><th class="c">เชื้อเพลิง</th><th class="c th-o">จัดการ</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="4" class="mg-none">ไม่พบข้อมูล</td></tr>'}</tbody></table></div>
      <div class="mg-ft">แสดง ${rows.length} จาก ${M.fk.length} คัน · คลิกที่แถวเพื่อดูรายละเอียดและพิมพ์ป้ายรายคัน</div>`;
  }
  // ───── พิมพ์ป้ายรถหลายคัน ─────
  const fbPeople = () => M.fk.filter(f => M.fb.sel.has(String(f.id)));
  function fbListHTML() {
    const q = (M.fb.q || '').trim().toLowerCase();
    return M.fk.filter(f => !q || (f.name + ' ' + (f.fuel || '')).toLowerCase().includes(q)).map(f => `<label class="bm-r"><input type="checkbox" class="fbSel" data-id="${f.id}"${M.fb.sel.has(String(f.id)) ? ' checked' : ''}><b>${esc(f.name)}</b><span>${esc(f.fuel || '')}${f.max_lift != null ? ' · ยกได้ ' + esc(f.max_lift) + ' ตัน' : ''}</span></label>`).join('') || '<div class="mg-none" style="padding:16px;text-align:center;color:#64748b">ไม่พบรายชื่อ</div>';
  }
  function fbRefresh() {
    const n = fbPeople().length;
    document.querySelectorAll('#fbWho button').forEach(x => x.classList.toggle('on', x.dataset.v === M.fb.who));
    $('fbLst').innerHTML = fbListHTML();
    $('fbSm').innerHTML = `จะพิมพ์ <b>${n} ใบ</b> · ป้ายพิกัดการยก · ${n} หน้า A4 (1 คัน / หน้า)`;
    document.querySelectorAll('#mgMdl [data-act="fb-print"]').forEach(x => { x.disabled = !n; x.style.opacity = n ? '' : '.5'; });
  }
  function fbOpen() {
    M.fb = { who: 'sel', q: '', sel: new Set() };
    openModal(`<h4>🖨 พิมพ์ป้ายรถโฟล์คลิฟท์</h4>
      <p class="mg-hint" style="margin:0 0 6px">พิมพ์ป้ายพิกัดการยกของรถที่เลือก · กระดาษ A4 แนวตั้ง คันละ 1 หน้า</p>
      <div class="bm-st"><i>1</i>เลือกรถที่จะพิมพ์</div>
      <div class="mg-bdseg" id="fbWho"><button type="button" data-act="fb-who" data-v="all">ทั้งหมด (${M.fk.length} คัน)</button><button type="button" data-act="fb-who" data-v="sel">เลือกรายคัน</button></div>
      <div class="bm-tb"><input type="text" id="fbQ" placeholder="🔍 ค้นหาชื่อรถ"><u data-act="fb-all">เลือกทั้งหมด</u><u data-act="fb-none">ล้างที่เลือก</u></div><div class="bm-lst" id="fbLst"></div>
      <div class="bm-sm" id="fbSm"></div>
      <div class="mg-mdl-ft">${btn('ปิด', 'close')}<button type="button" class="mg-btn" data-act="fb-print" data-pdf="1">⬇ บันทึก PDF</button><button type="button" class="mg-btn p" data-act="fb-print">🖨 พิมพ์ป้าย</button></div>
      <p class="mg-hint s">หมายเหตุ: ปุ่ม "บันทึก PDF" เปิดหน้าต่างพิมพ์ของเบราว์เซอร์ ให้เลือกเครื่องพิมพ์เป็น "บันทึกเป็น PDF"</p>`, true);
    const w = $('mgMdl');
    w.addEventListener('input', e => { if (e.target.id === 'fbQ') { M.fb.q = e.target.value; $('fbLst').innerHTML = fbListHTML(); } });
    w.addEventListener('change', e => { const t = e.target; if (t.classList.contains('fbSel')) { t.checked ? M.fb.sel.add(String(t.dataset.id)) : M.fb.sel.delete(String(t.dataset.id)); fbRefresh(); } });
    fbRefresh();
  }
  function printSigns(list) {
    const s = 793.7 / 555;
    printDoc('ป้ายพิกัดการยก ' + list.length + ' คัน',
      PRINT_BASE + '@page{size:A4 portrait;margin:0}.pg{width:210mm;height:297mm;overflow:hidden;page-break-after:always}.pg:last-child{page-break-after:auto}.sc{transform:scale(' + s + ');transform-origin:0 0;width:555px;height:785px}' + SIGN_CSS,
      list.map(f => `<div class="pg"><div class="sc">${signHTML(f)}</div></div>`).join(''));
  }
  function lightbox(src) {
    const d = document.createElement('div'); d.id = 'mgLb'; d.className = 'mg-lb'; d.innerHTML = `<img src="${src}" alt=""><span>คลิกที่ใดก็ได้เพื่อปิด</span>`;
    d.onclick = () => d.remove(); document.body.appendChild(d);
  }
  function shrinkImg(file, W, H, q, cover) {
    return new Promise((res, rej) => {
      const r = new FileReader(); r.onerror = rej;
      r.onload = () => {
        const im = new Image(); im.onerror = rej;
        im.onload = () => {
          let w = W, h = H, k;
          if (cover) k = Math.max(W / im.width, H / im.height); else { k = Math.min(1, W / im.width, H / im.height); w = Math.round(im.width * k); h = Math.round(im.height * k); }
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
          const dw = im.width * k, dh = im.height * k; g.drawImage(im, (w - dw) / 2, (h - dh) / 2, dw, dh);
          res(c.toDataURL('image/jpeg', q));
        };
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  function fkRecRender() {
    const box = $('fRec'); if (!box) return;
    const a = M.fkForm.receive_photos || [];
    box.innerHTML = a.map((p, i) => `<div class="mg-rp"><img src="${p}" alt=""><button type="button" data-act="f-recdel" data-v="${i}" title="ลบรูป">✕</button></div>`).join('') +
      (a.length < 4 ? `<label class="mg-rp add"><span>＋</span><small>เพิ่มภาพ</small><input type="file" id="fRecIn" accept="image/*" multiple hidden></label>` : '');
  }
  const sumIt = (ico, l, v, extra) => `<div class="mg-si"><div class="mg-sic">${ico}</div><div><small>${l}</small><b>${v}</b>${extra ? `<em>${extra}</em>` : ''}</div></div>`;
  const sumMiss = '<span class="mg-miss">ยังไม่มีข้อมูล</span>';
  const sumShell = (icon, tag, title, sub, chipsH, body, foot) => `<div class="mg-sh"><div class="mg-sph ic">${icon}</div>
      <div><div class="mg-st">${tag}</div><h2>${title}</h2>${sub ? `<div class="mg-sps">${sub}</div>` : ''}<div class="mg-scs">${chipsH}</div></div>
      <button type="button" class="mg-sx" data-act="close" title="ปิด">${SVG.x}</button></div>
      <div class="mg-sb">${body}</div>
      <div class="mg-sf"><span class="mg-sn">ดูข้อมูลอย่างเดียว</span>${foot}</div>`;
  function fkView(f) {
    if (!f) return;
    const v = x => x == null || x === '' ? sumMiss : esc(x);
    const rec = f.receive_photos || [];
    let html = sumShell(SVG.fk, `ทะเบียนรถโฟล์คลิฟท์ · เลขที่เอกสาร ${esc(f.doc_no || '-')}`, esc(f.name), '', `<span class="mg-sc o">${esc(f.fuel || 'ไม่ระบุเชื้อเพลิง')}</span>`,
      `<div class="mg-sg">${sumIt(SVG.box, 'น้ำหนักท้ายรถ', f.weight_tail != null ? esc(f.weight_tail) + ' ตัน' : sumMiss)}${sumIt(SVG.cv, 'เสายกสูง', f.mast_height != null ? esc(f.mast_height) + ' เมตร' : sumMiss)}${sumIt(SVG.ok, 'ยกได้ไม่เกิน', f.max_lift != null ? esc(f.max_lift) + ' ตัน' : sumMiss)}${sumIt(SVG.gas, 'เชื้อเพลิง', v(f.fuel))}</div>
       <div class="mg-sbl"><small>พิกัดการยก</small><div>${(f.lift_lines || []).length ? (f.lift_lines || []).map(esc).join('<br>') : '—'}</div></div>
       <div class="mg-sbl"><small>ภาพตอนรับรถ (ไว้เทียบสภาพรถก่อนใช้งาน)</small>${rec.length ? `<div class="mg-rg">${rec.map((p, i) => `<button type="button" class="mg-rt" data-act="fk-zoom" data-id="${f.id}" data-v="${i}" title="คลิกเพื่อขยาย"><img src="${esc(p)}" alt=""></button>`).join('')}</div>` : '<div>— ยังไม่มีภาพ (เพิ่มได้ในหน้าแก้ไขรถ)</div>'}</div>`,
      `${btn('ปิด', 'close')}${admin() ? btn('✎ แก้ไข', 'f-edit', { p: 1, id: f.id }) : ''}${btn('🖨 พิมพ์ป้าย', 'f-print', { cls: 'o', id: f.id })}`);
    if (f.photo) html = html.replace('<div class="mg-sph ic">' + SVG.fk + '</div>', `<button type="button" class="mg-sph ls" data-act="fk-zoom" data-id="${f.id}" data-v="main" title="คลิกเพื่อขยาย"><img src="${esc(f.photo)}" alt=""></button>`);
    openModal(html, true, 'nop');
  }
  function viewFkForm() {
    const f = M.fkForm;
    return head(`${SVG.fk} ทะเบียนรถโฟล์คลิฟท์ › ${f.id ? 'แก้ไขรถ' : 'เพิ่มรถ'}`, 'กรอกรายละเอียด ดูตัวอย่างป้ายทางขวา แล้วพิมพ์ได้เลย', btn('‹ กลับรายการรถ', 'f-back') + btn('💾 บันทึก', 'f-save', { p: 1 })) +
      `<div class="mg-split"><div>
        <div class="mg-cd"><h4>รูปภาพรถ</h4><div class="mg-fph">
          <div class="mg-photo"><div class="mg-pv ls" id="fPhoto">${f.photo ? `<img src="${esc(f.photo)}" alt="">` : '<span>ยังไม่มีรูป</span>'}</div>
            <div class="mg-pr"><label class="mg-btn">${SVG.cam} เลือกรูปรถ<input type="file" id="fPhotoIn" accept="image/*" hidden></label><button type="button" class="mg-btn" data-act="f-nophoto">ลบรูป</button></div></div>
          <div class="mg-fr"><div class="mg-hint" style="margin:0 0 6px"><b>ภาพตอนรับรถ</b> (สูงสุด 4 ภาพ) — ถ่ายตอนรับรถ ไว้เทียบสภาพรถก่อนใช้งาน</div><div class="mg-rl" id="fRec"></div></div></div></div>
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
    return { id: M.fkForm.id, photo: M.fkForm.photo || null, receive_photos: M.fkForm.receive_photos || [], name: g('fName'), doc_no: g('fDoc') || null, weight_tail: num(g('fWt')), mast_height: num(g('fMast')), max_lift: num(g('fMax')), fuel: g('fFuel') || null,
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
    const row = { name: f.name, doc_no: f.doc_no, weight_tail: f.weight_tail, mast_height: f.mast_height, max_lift: f.max_lift, fuel: f.fuel, lift_title: f.lift_title, lift_lines: f.lift_lines, photo: f.photo, receive_photos: f.receive_photos };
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
    const trs = rows.map(d => { const s = docStatus(d); return `<tr class="mg-row" data-act="d-view" data-id="${d.id}" title="คลิกเพื่อดูรายละเอียด">
      <td class="c"><b>${docNo(d)}</b></td><td>${esc(d.subject)}</td><td class="c">${thai(d.issue_date)}</td><td class="c">${thai(d.due_date)}</td><td class="c">${d.return_date ? thai(d.return_date) : '—'}</td>
      <td class="c">${ch(s[0], s[1])}</td>
      <td class="c nw">${d.pdf_path ? `<button type="button" class="mg-lk" data-act="d-pdf" data-id="${d.id}">📄 ดู PDF</button>` : (admin() ? `<button type="button" class="mg-up" data-act="d-ret" data-id="${d.id}">⬆ อัปโหลด</button>` : '—')}</td>
      <td class="c nw"><button type="button" class="mg-ib" title="พิมพ์ซ้ำ" data-act="d-reprint" data-id="${d.id}">🖨</button>${admin() ? `<button type="button" class="mg-ib" title="แก้ไข" data-act="d-edit" data-id="${d.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="d-del" data-id="${d.id}">🗑</button>` : ''}</td></tr>`; }).join('');
    return head(SVG.doc + ' เอกสารรับทราบระเบียบ', 'ออกใบเซ็นรับทราบ ติดตามการรับคืน และเก็บไฟล์ PDF ที่เซ็นแล้ว', '') +
      `<div class="mg-k4">${kpi2(SVG.doc, M.docs.length, 'เอกสารทั้งหมด', '#1d56c8', '#e8f0ff', null, 'ฉบับ')}${kpi2(SVG.clk, M.docs.length - nOk - nBd, 'รอรับคืน', '#d9731a', '#fff1e0', null, 'ฉบับ')}${kpi2(SVG.warn, nBd, 'เลยกำหนดรับคืน', '#c62828', '#fdeaea', null, 'ฉบับ')}${kpi2(SVG.ok, nOk, 'รับคืนแล้ว', '#0b8a5e', '#e2f8ef', null, 'ฉบับ')}</div>
      <div class="mg-bar"><input type="text" class="mg-in" id="mgDq" placeholder="🔍 ค้นหา เรื่อง / เลขที่" value="${esc(M.dq)}">${chips(M.dst, [['all', 'ทั้งหมด'], ['wait', 'รอรับคืน'], ['bd', 'เลยกำหนด'], ['ok', 'รับคืนแล้ว']], 'd-st')}
        <div class="mg-bar-r e">${admin() ? btn('＋ ออกเอกสารใหม่', 'd-add', { p: 1 }) : ''}</div></div>
      <div class="mg-tw"><table class="mg-t mg-cp"><colgroup><col style="width:100px"><col><col style="width:130px"><col style="width:130px"><col style="width:130px"><col style="width:150px"><col style="width:140px"><col style="width:130px"></colgroup>
        <thead><tr><th class="c">เลขที่</th><th>เรื่อง</th><th class="c">วันที่ออกเอกสาร</th><th class="c">กำหนดรับคืน</th><th class="c">วันที่รับคืน</th><th class="c">สถานะ</th><th class="c">PDF ที่เซ็นแล้ว</th><th class="c th-o">จัดการ</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="8" class="mg-none">ยังไม่มีเอกสาร</td></tr>'}</tbody></table></div>
      <div class="mg-ft">คลิกที่แถวเพื่อดูรายละเอียด · เมื่อได้เอกสารที่เซ็นครบ ให้สแกนเป็น PDF แล้วกด "อัปโหลด" ระบบจะใส่วันที่รับคืนให้ และเปลี่ยนสถานะเป็นรับคืนแล้ว</div>`;
  }
  function docView(d) {
    if (!d) return;
    const st = docStatus(d), names = d.employees || [];
    const cls = st[0] === 'ok' ? 'g' : st[0] === 'bd' ? 'r' : 'o';
    openModal(sumShell(SVG.doc, `เอกสารรับทราบระเบียบ · เลขที่ ${docNo(d)}`, esc(d.subject), '', `<span class="mg-sc ${cls}">${esc(st[1])}</span>`,
      `<div class="mg-sg">${sumIt(SVG.cal, 'วันที่ออกเอกสาร', thaiLong(d.issue_date))}${sumIt(SVG.clk, 'กำหนดรับคืน', d.due_date ? thaiLong(d.due_date) : sumMiss)}
        ${sumIt(SVG.ok, 'วันที่รับคืน', d.return_date ? thaiLong(d.return_date) : '—')}${sumIt(SVG.doc, 'PDF ที่เซ็นแล้ว', d.pdf_path ? 'มีไฟล์แล้ว' : 'ยังไม่อัปโหลด')}</div>
       ${d.to_text ? `<div class="mg-sbl"><small>ถึง</small><div>${esc(d.to_text)}${(d.attach_images || []).length ? ` · ภาพแนบ ${(d.attach_images || []).length} ภาพ` : ''}</div></div>` : ''}<div class="mg-sbl"><small>รายชื่อผู้ลงนามรับทราบ (${names.length} คน)</small><div>${names.length ? names.map((n, i) => `${i + 1}. ${esc(n)}`).join('<br>') : '—'}</div></div>`,
      `${btn('ปิด', 'close')}${d.pdf_path ? btn('📄 ดู PDF', 'd-pdf', { id: d.id }) : (admin() ? btn('⬆ อัปโหลด', 'd-ret', { id: d.id }) : '')}${admin() ? btn('✎ แก้ไข', 'd-edit', { id: d.id }) : ''}${btn('🖨 พิมพ์ซ้ำ', 'd-reprint', { cls: 'o', id: d.id })}`), true, 'nop');
  }
  const DEF_SIGNERS = [{ title: 'หัวหน้าแผนกคลังลูกกระดาษ', name: '' }, { title: 'ผู้จัดการฝ่ายวางแผนและผลิตแผ่น', name: '' }];
  function newDoc() {
    const issue = isoToday(), due = new Date(); due.setDate(due.getDate() + 7);
    return { id: null, subject: '', body: '', issue_date: issue, due_date: `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}`, signers: DEF_SIGNERS.map(x => ({ ...x })), pick: 'all', sel: null, to_text: '', attach: [], att_size: 'full', sig_style: 'lines', mode: 'text' };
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
          <div class="mg-g2">${field('ถึง (ผู้ที่ต้องรับทราบ)', `<input id="dTo" value="${esc(d.to_text || '')}" placeholder="เช่น เจ้าหน้าที่ขับรถโฟล์คลิฟท์ แผนกคลังลูกกระดาษ">`)}${field('เลขที่ (อัตโนมัติ)', `<input id="dNo" value="${no}" disabled>`)}</div>
          <div class="mg-g2">${field('วันที่ออกเอกสาร', `<input type="date" id="dIssue" value="${esc(d.issue_date)}">`)}${field('กำหนดรับเอกสารคืน', `<input type="date" id="dDue" value="${esc(d.due_date || '')}">`)}</div></div>
        <div class="mg-cd"><h4>รายละเอียดที่ต้องรับทราบ <small>พิมพ์เอง แนบภาพ หรือใช้ทั้งสองอย่าง</small></h4>
          ${chips(d.mode, [['text', 'พิมพ์ข้อความ'], ['image', 'แนบภาพ / ไฟล์ประกาศ'], ['both', 'พิมพ์ + แนบ']], 'd-mode')}
          ${d.mode !== 'image' ? field('ข้อความ (ยาวได้ ขึ้นบรรทัด/ย่อหน้าใหม่ได้)', `<textarea id="dBody" class="big" rows="10" placeholder="เช่น ข้าพเจ้าได้รับทราบและจะปฏิบัติตามอย่างเคร่งครัด">${esc(d.body || '')}</textarea>`) : ''}
          ${d.mode !== 'text' ? `<div class="mg-lbl2">ภาพ / ประกาศแนบ <small>(จากฝ่ายบุคคล ไลน์ หรือสแกน · สูงสุด 3 ภาพ)</small></div>
            <div class="mg-rl">${(d.attach || []).map((p, i) => `<div class="mg-rp da"><img src="${p}" alt=""><button type="button" title="ลบภาพ" data-act="d-attdel" data-v="${i}">✕</button></div>`).join('')}${(d.attach || []).length < 3 ? `<label class="mg-rp add da"><span>＋</span><small>เพิ่มภาพ</small><input type="file" id="dAttIn" accept="image/*" multiple hidden></label>` : ''}</div>
            <div class="mg-lbl2">ขนาดภาพในกระดาษ</div>${chips(d.att_size || 'full', [['full', 'เต็มหน้า (อ่านชัด)'], ['half', 'ครึ่งหน้า (ประหยัดที่)']], 'd-asz')}
            <div class="mg-hint s">ภาพยาวเกินหน้าเดียวระบบจะต่อหน้าถัดไปให้เอง</div>` : ''}</div>
        <div class="mg-cd"><h4>ผู้ต้องเซ็นรับทราบ <small id="dSelN">(${sel.length} คน)</small></h4>
          <select id="dPick"><option value="all"${d.pick === 'all' ? ' selected' : ''}>ทุกคนที่ Active (${act.length} คน)</option><option value="custom"${d.pick === 'custom' ? ' selected' : ''}>เลือกเฉพาะบางคน</option></select>
          <div class="mg-lbl2">รูปแบบช่องลงชื่อ</div>${chips(d.sig_style || 'lines', [['lines', 'เส้นลงชื่อ 4 ช่องต่อแถว (ประหยัดที่)'], ['table', 'ตารางชื่อ-สกุล / ลายมือชื่อ']], 'd-sst')}
          ${d.pick === 'custom' ? `<div class="mg-pick">${act.map(e => `<label><input type="checkbox" class="dSel" value="${e.id}"${sel.includes(e.id) ? ' checked' : ''}> ${esc(e.full_name)}</label>`).join('')}</div>` : ''}</div>
        <div class="mg-cd"><h4>ผู้ลงนามท้ายเอกสาร</h4><datalist id="dSigList"><option value="หัวหน้าแผนกคลังลูกกระดาษ"><option value="ผู้จัดการฝ่ายวางแผนและผลิตแผ่น"><option value="ผู้จัดการฝ่ายบุคคล"><option value="เจ้าหน้าที่ความปลอดภัย (จป.)"></datalist>
          ${d.signers.map((s, i) => `<div class="mg-sig"><input class="dSigT" list="dSigList" data-i="${i}" value="${esc(s.title)}" placeholder="ตำแหน่ง / หน่วยงาน"><input class="dSigN" data-i="${i}" value="${esc(s.name || '')}" placeholder="ชื่อ (ไม่บังคับ)"><button type="button" class="mg-ib d" data-act="d-sigdel" data-id="${i}">✕</button></div>`).join('')}
          ${btn('＋ เพิ่มผู้ลงนาม / หน่วยงานร่วม', 'd-sigadd')}</div>
        <div class="mg-pr">${btn('🖨 พิมพ์ (บันทึกให้อัตโนมัติ)', 'd-print', { p: 1 })}</div>
      </div>
      <div class="mg-sticky"><div class="mg-cd"><h4>👁 ตัวอย่างเอกสาร (ดูสด)<small id="dPgN">A4</small></h4><div class="mg-doc" id="mgDocPv"></div>
        <div class="mg-hint s">"พิมพ์" เปิดหน้าต่างพิมพ์ ถ้าต้องการไฟล์ PDF ให้เลือกเครื่องพิมพ์เป็น "บันทึกเป็น PDF"</div></div></div></div>`;
  }
  const DOC_CSS = `
  @page{size:A4 portrait;margin:5mm 0 10mm}
  .dc{box-sizing:border-box;width:794px;padding:0 56px 8px;color:#111;font-size:17px;line-height:1.6}
  .dc .no{display:flex;justify-content:space-between;font-size:15px;line-height:1.3}.dc h2{text-align:center;margin:8px 0 10px;font-size:28px;line-height:1.3;color:#0b2a66}
  .dc .sb{text-align:center;font-weight:700;font-size:19px;margin-bottom:8px}.dc .to{margin-bottom:10px;font-size:18px}.dc p{margin:0 0 10px;text-indent:36px;white-space:pre-wrap}
  .dc .att{display:block;margin:12px auto;max-width:100%;max-height:760px;width:auto;height:auto;border:1px solid #c9ced8;page-break-inside:avoid;break-inside:avoid}.dc .att.half{max-height:380px}
  .dc .ak{font-weight:700;margin:10px 0 0;page-break-after:avoid}
  .dc .sl{display:grid;grid-template-columns:repeat(4,1fr);gap:2px 14px}.dc .sl div{text-align:center;font-size:14px;line-height:1.35;page-break-inside:avoid;break-inside:avoid}.dc .sl span{display:block;border-bottom:1px dotted #444;height:32px;margin-bottom:2px}
  .dc table{width:100%;border-collapse:collapse;margin-top:8px;font-size:17px}.dc th{background:#eaf0fb;border:1px solid #556;padding:6px;color:#0b2a66}
  .dc td{border:1px solid #556;padding:0 10px;height:36px}.dc tr{page-break-inside:avoid}.dc thead{display:table-header-group}
  .dc .sgs{display:flex;justify-content:space-around;gap:16px;margin-top:10px;page-break-inside:avoid;flex-wrap:wrap}
  .dc .sgs div{text-align:center;min-width:240px;font-size:15px;line-height:1.35;margin-bottom:0}.dc .sgs span{display:block;border-bottom:1px dotted #444;height:34px;margin:0 14px 3px}`;
  function docInner(d) {
    const rows = d.employees || [], imgs = d.attach || d.attach_images || [], hasBody = !!(d.body && d.body.trim());
    const paras = hasBody ? d.body.split(/\n+/).filter(x => x.trim()) : ['ข้าพเจ้าตามรายชื่อด้านล่างนี้ ได้รับทราบและเข้าใจเรื่องดังกล่าวแล้ว และจะปฏิบัติตามอย่างเคร่งครัด'];
    const sig = (d.sig_style || 'lines') === 'lines'
      ? `<div class="ak">ลงชื่อรับทราบ</div><div class="sl">${rows.map(n => `<div><span></span>${esc(n)}</div>`).join('')}</div>`
      : `<table><thead><tr><th style="width:56px">ที่</th><th>ชื่อ-สกุล</th><th style="width:270px">ลายมือชื่อ</th></tr></thead><tbody>${rows.map((n, i) => `<tr><td style="text-align:center">${i + 1}</td><td>${esc(n)}</td><td></td></tr>`).join('')}</tbody></table>`;
    return `<div class="dc"><div class="no"><span>เลขที่ ${esc(d.no)} . แผนกคลังลูกกระดาษ</span><span>วันที่ ${thaiLong(d.issue_date)}</span></div>
      <h2>บันทึกรับทราบ</h2><div class="sb">เรื่อง ${esc(d.subject || '………………………………')}</div>
      ${d.to_text ? `<div class="to"><b>ถึง</b> ${esc(d.to_text)}</div>` : ''}
      ${paras.map(t => `<p>${esc(t)}</p>`).join('')}
      ${imgs.map(p => `<img class="att ${d.att_size === 'half' ? 'half' : ''}" src="${p}" alt="">`).join('')}
      ${sig}
      <div class="sgs">${(d.signers || []).filter(s => s.title || s.name).map(s => `<div><span></span>( ${esc(s.name || '…………………………………')} )<br>${esc(s.title)}</div>`).join('')}</div></div>`;
  }
  function readDocForm() {
    const d = M.docForm, g = k => ($(k) ? $(k).value : '');
    d.subject = g('dSub').trim(); d.issue_date = g('dIssue') || d.issue_date; d.due_date = g('dDue') || null; if ($('dBody')) d.body = $('dBody').value.trim(); if ($('dTo')) d.to_text = $('dTo').value.trim();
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
    const dd = d.mode === 'image' ? { ...d, body: '' } : d, pv = d.mode === 'text' ? { ...dd, attach: [] } : dd;
    box.innerHTML = `<style>${DOC_CSS.replace(/@page\{[^}]*\}/, '')}</style><div class="mg-scale" style="width:440px;overflow:hidden"><div style="transform:scale(${k});transform-origin:0 0;width:794px;min-height:1123px;background:#fff;padding-top:19px;position:relative">${docInner(pv)}</div></div>`;
    const sc = box.querySelector('.mg-scale'), inn = sc.firstElementChild;
    const fit = () => { const h = inn.offsetHeight; inn.querySelectorAll('.mg-pbk').forEach(x => x.remove()); for (let y = 1085, n = 1; y < h - 20; y += 1066, n++) { const l = document.createElement('div'); l.className = 'mg-pbk'; l.style.cssText = `position:absolute;left:0;right:0;top:${y}px;border-top:2px dashed #94a3b8;font-size:13px;color:#94a3b8;text-align:right;padding-right:8px`; l.textContent = `ขึ้นหน้า ${n + 1}`; inn.appendChild(l); } sc.style.height = Math.round(h * k) + 'px'; const n = Math.max(1, Math.ceil(h / 1123)), t = $('dPgN'); if (t) t.textContent = n > 1 ? `ความยาวประมาณ ${n} หน้า A4` : 'A4'; };
    fit(); box.querySelectorAll('img').forEach(im => { if (!im.complete) im.onload = fit; });
  }
  async function docSave() {
    const d = readDocForm();
    if (!d.subject) { toast('พิมพ์เรื่องก่อน', true); return null; }
    if (d.mode === 'image' && !(d.attach || []).length) { toast('ยังไม่ได้แนบภาพ', true); return null; }
    if (!d.employees.length) { toast('ยังไม่มีผู้ต้องเซ็น', true); return null; }
    const row = { subject: d.subject, body: d.mode === 'image' ? null : (d.body || null), to_text: d.to_text || null, attach_images: d.mode === 'text' ? [] : (d.attach || []), att_size: d.att_size || 'full', sig_style: d.sig_style || 'lines', issue_date: d.issue_date, due_date: d.due_date, signers: d.signers.filter(s => s.title || s.name), employees: d.employees };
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
    printDoc('บันทึกรับทราบ ' + d.no, PRINT_BASE + DOC_CSS, docInner(d));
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
    const grp = [], gmap = new Map();
    rows.forEach(o => { const k = o.pr_no ? 'p:' + o.pr_no : 'i:' + o.id; if (!gmap.has(k)) { gmap.set(k, []); grp.push(gmap.get(k)); } gmap.get(k).push(o); });
    const ok = x => x.created_at || x.id; grp.forEach(g => g.sort((a, b) => (ok(a) > ok(b) ? 1 : ok(a) < ok(b) ? -1 : 0)));
    const trs = grp.map(g => g.map((o, gi) => { const s = ordSt(o); return `<tr class="mg-row${gi === 0 ? ' gt' : ''}" data-act="o-view" data-id="${o.id}" title="คลิกเพื่อดูรายละเอียด">
      ${gi === 0 ? `<td class="c pr" rowspan="${g.length}"><b>${esc(o.pr_no || '-')}</b>${g.length > 1 ? `<small>${g.length} รายการ</small>` : ''}</td>` : ''}
      <td>${esc(o.item_name)}</td>
      <td class="c">${o.qty != null ? Number(o.qty).toLocaleString('en-US') : '-'} ${esc(o.unit || '')}</td>
      <td class="c">${thai(o.order_date)}</td><td class="c">${thai(o.due_date)}</td>
      <td class="c">${ch(s[0], s[1])}</td>
      <td class="rm">${esc(o.remark || '')}</td>
      <td class="c nw">${admin() ? `<button type="button" class="mg-ib" title="แก้ไข" data-act="o-edit" data-id="${o.id}">✎</button><button type="button" class="mg-ib d" title="ลบ" data-act="o-del" data-id="${o.id}">🗑</button>` : '—'}</td></tr>`; }).join('')).join('');
    return head(SVG.cart + ' รายการสั่งซื้อเพื่อติดตาม', 'บันทึกของที่สั่งทั่วไป ใครสั่ง กำหนดส่งเมื่อไร ถึงหรือยัง', '') +
      `<div class="mg-k4">${kpi2(SVG.cart, M.ord.length, 'รายการทั้งหมด', '#1d56c8', '#e8f0ff', null, 'รายการ')}${kpi2(SVG.clk, M.ord.length - nOk - nBd, 'รอส่ง', '#d9731a', '#fff1e0', null, 'รายการ')}${kpi2(SVG.warn, nBd, 'เลยกำหนด', '#c62828', '#fdeaea', null, 'รายการ')}${kpi2(SVG.ok, nOk, 'นำส่งแล้ว', '#0b8a5e', '#e2f8ef', null, 'รายการ')}</div>
      <div class="mg-bar"><input type="text" class="mg-in" id="mgOq" placeholder="🔍 ค้นหา PR / รายการ / รหัส / หมายเหตุ" value="${esc(M.oq)}">${chips(M.ost, [['all', 'ทั้งหมด'], ['wait', 'รอส่ง'], ['bd', 'เลยกำหนด'], ['ok', 'นำส่งแล้ว']], 'o-st')}
        <div class="mg-bar-r e"><select id="mgOd" class="mg-in"><option value="">หน่วยงาน: ทั้งหมด</option>${depts.map(x => `<option${M.odept === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>${btn('⬇ ส่งออก Excel', 'o-xl')}${admin() ? btn('＋ เพิ่มรายการสั่งซื้อ', 'o-add', { p: 1 }) : ''}</div></div>
      <div class="mg-tw"><table class="mg-t mg-cp" style="min-width:960px"><colgroup><col style="width:104px"><col><col style="width:110px"><col style="width:110px"><col style="width:110px"><col style="width:170px"><col style="width:200px"><col style="width:100px"></colgroup>
        <thead><tr><th class="c">เลขที่ PR</th><th>รายการสินค้า</th><th class="c">จำนวน</th><th class="c">วันที่สั่งซื้อ</th><th class="c">กำหนดส่ง</th><th class="c">สถานะ</th><th>หมายเหตุ</th><th class="c th-o">จัดการ</th></tr></thead>
        <tbody>${trs || '<tr><td colspan="8" class="mg-none">ยังไม่มีรายการ — กด "＋ เพิ่มรายการสั่งซื้อ" ด้านบน</td></tr>'}</tbody></table></div>
      <div class="mg-ft">แสดง ${rows.length} จาก ${M.ord.length} รายการ · คลิกที่แถวเพื่อดูรายละเอียด · เมื่อของมาถึงให้กด "✔ รับของ" ในหน้าต่างรายละเอียด ระบบจะใส่วันที่ให้</div>`;
  }
  function ordView(o) {
    if (!o) return;
    const s = ordSt(o), cls = s[0] === 'ok' ? 'g' : s[0] === 'bd' ? 'r' : 'o';
    openModal(sumShell(SVG.cart, `รายการสั่งซื้อเพื่อติดตาม · เลขที่ PR ${esc(o.pr_no || '-')}`, esc(o.item_name), o.item_code ? 'รหัส ' + esc(o.item_code) : '', `<span class="mg-sc ${cls}">${esc(s[1])}</span>`,
      `<div class="mg-sg">${sumIt(SVG.box, 'จำนวน', o.qty != null ? Number(o.qty).toLocaleString('en-US') + ' ' + esc(o.unit || '') : sumMiss)}${sumIt(SVG.us, 'หน่วยงาน', esc(o.dept || '-'))}
        ${sumIt(SVG.cal, 'วันที่สั่งซื้อ', o.order_date ? thaiLong(o.order_date) : sumMiss)}${sumIt(SVG.clk, 'กำหนดส่ง', o.due_date ? thaiLong(o.due_date) : sumMiss)}
        ${sumIt(SVG.ok, 'วันที่นำส่ง', o.delivered_date ? thaiLong(o.delivered_date) : '—')}${sumIt(SVG.ph, 'ผู้ติดต่อ', esc(o.contact || '-'))}</div>
       <div class="mg-sbl"><small>หมายเหตุ</small><div>${o.remark ? esc(o.remark).replace(/\n/g, '<br>') : '—'}</div></div>`,
      `${btn('ปิด', 'close')}${admin() ? (o.delivered_date ? btn('↩ ยกเลิกรับ', 'o-undo', { id: o.id }) : btn('✔ รับของ', 'o-got', { id: o.id })) + btn('✎ แก้ไข', 'o-edit', { p: 1, id: o.id }) : ''}`), true, 'nop');
  }
  function ordItemRow(it, n, many) {
    it = it || {};
    return `<div class="mg-ir" data-ir><span class="n">${n}</span><input class="iCode" value="${esc(it.item_code || '')}" placeholder="รหัส"><input class="iName" value="${esc(it.item_name || '')}" placeholder="ชื่อรายการสินค้า"><input class="iQty" type="number" step="any" value="${it.qty ?? ''}" placeholder="0"><input class="iUnit" value="${esc(it.unit || '')}" placeholder="แผ่น / ถัง / อัน">${many ? '<button type="button" class="mg-x" title="ลบรายการนี้" data-act="o-itdel">✕</button>' : '<span></span>'}</div>`;
  }
  function ordItemsRefresh() {
    const rs = [...document.querySelectorAll('#mgMdl [data-ir]')], many = rs.length > 1;
    rs.forEach((r, i) => { r.querySelector('.n').textContent = i + 1; const x = r.querySelector('.mg-x'); if (x) x.style.visibility = many ? '' : 'hidden'; });
    const c = $('oCnt'), b = $('oSaveBtn'); if (c) c.textContent = rs.length + ' รายการ · เพิ่มได้สูงสุด 10'; if (b && b.dataset.id === '') b.lastChild.textContent = ' บันทึก ' + rs.length + ' รายการ';
    const a = $('oItAdd'); if (a) a.style.display = rs.length >= 10 ? 'none' : '';
  }
  function ordForm(o) {
    o = o || {}; const edit = !!o.id;
    openModal(`<h4>${edit ? 'แก้ไขรายการสั่งซื้อ' : 'เพิ่มรายการสั่งซื้อ'}</h4>
      <div class="mg-g3">${field('เลขที่ PR', `<input id="oPr" value="${esc(o.pr_no || '')}">`)}${field('วันที่สั่งซื้อ', `<input id="oOrd" type="date" value="${esc(o.order_date || (edit ? '' : isoToday()))}">`)}${field('กำหนดส่ง', `<input id="oDue" type="date" value="${esc(o.due_date || '')}">`)}
      ${field('หน่วยงาน', `<input id="oDept" list="oDeptL" value="${esc(o.dept || 'คลังลูกกระดาษ')}"><datalist id="oDeptL">${[...new Set(['คลังลูกกระดาษ', 'วางแผน', 'ผลิต', ...M.ord.map(x => x.dept).filter(Boolean)])].map(x => `<option value="${esc(x)}">`).join('')}</datalist>`)}${field('ผู้ติดต่อ', `<input id="oCon" value="${esc(o.contact || '')}">`)}${field(edit ? 'หมายเหตุ' : 'หมายเหตุ (ใช้กับทุกรายการ)', `<input id="oRm" value="${esc(o.remark || '')}">`)}</div>
      ${edit ? field('วันที่นำส่งแล้ว (เว้นว่าง = ยังไม่ส่ง)', `<input id="oDel" type="date" value="${esc(o.delivered_date || '')}">`) : ''}
      <div class="mg-itbox"><h5>${edit ? 'รายการสินค้า' : 'รายการสินค้าใน PR นี้'} <small id="oCnt">${edit ? '' : '1 รายการ · เพิ่มได้สูงสุด 10'}</small></h5>
        <div class="mg-ir hd"><span></span><span>รหัสสินค้า</span><span>รายการสินค้า</span><span>จำนวน</span><span>หน่วยนับ</span><span></span></div>
        <div id="oItems">${ordItemRow(o, 1, false)}</div>
        ${edit ? '' : `<button type="button" class="mg-itadd" id="oItAdd" data-act="o-itadd">＋ เพิ่มรายการสินค้า</button>`}</div>
      <div class="mg-mdl-ft">${btn('ยกเลิก', 'close')}${btn('💾 ' + (edit ? 'บันทึก' : 'บันทึก 1 รายการ'), 'o-save', { p: 1, id: o.id || '' }).replace('<button', '<button id="oSaveBtn"')}</div>`, true, 'ord');
  }
  async function ordSave(id) {
    const g = k => $(k).value.trim();
    const items = [...document.querySelectorAll('#mgMdl [data-ir]')].map(r => ({ item_code: r.querySelector('.iCode').value.trim() || null, item_name: r.querySelector('.iName').value.trim(), qty: num(r.querySelector('.iQty').value), unit: r.querySelector('.iUnit').value.trim() || null })).filter(x => x.item_name);
    if (!items.length) { toast('กรอกรายการสินค้าก่อน', true); return; }
    const base = { pr_no: g('oPr') || null, dept: g('oDept') || null, contact: g('oCon') || null, order_date: $('oOrd').value || null, due_date: $('oDue').value || null, remark: g('oRm') || null };
    let q;
    if (id) q = supabase.from('mg_orders').update({ ...base, ...items[0], delivered_date: $('oDel').value || null }).eq('id', id);
    else q = supabase.from('mg_orders').insert(items.map(it => ({ ...base, ...it })));
    if (await dbRun(q, id ? 'บันทึกแล้ว' : `บันทึก ${items.length} รายการแล้ว`)) { closeModal(); await reload('O'); render(); }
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
    else if (t.id === 'fPhotoIn') { const f = t.files[0]; t.value = ''; if (f) shrinkImg(f, 640, 480, 0.8, true).then(p => { M.fkForm.photo = p; $('fPhoto').innerHTML = `<img src="${p}" alt="">`; }).catch(() => toast('อ่านรูปไม่ได้', true)); }
    else if (t.id === 'fRecIn') { const fs = [...t.files].slice(0, 4 - M.fkForm.receive_photos.length); t.value = ''; if (fs.length) Promise.all(fs.map(f => shrinkImg(f, 960, 720, 0.75, false))).then(ps => { M.fkForm.receive_photos.push(...ps); fkRecRender(); }).catch(() => toast('อ่านรูปไม่ได้', true)); }
    else if (t.id === 'dAttIn') { const fs = [...t.files].slice(0, 3 - (M.docForm.attach || []).length); t.value = ''; if (fs.length) Promise.all(fs.map(f => shrinkImg(f, 1400, 1800, 0.82, false))).then(ps => { readDocForm(); M.docForm.attach.push(...ps); render(); }).catch(() => toast('อ่านรูปไม่ได้', true)); }
    else if (M.cat === 'F' && M.fkForm && t.closest('.mg-split')) updateSignPreview();
    else if (M.cat === 'D' && M.docForm && t.closest('.mg-split')) {
      if (t.id === 'dPick' || t.id === 'dIssue') { const prev = M.docForm.pick; readDocForm(); if (t.id === 'dPick' && t.value === 'custom' && prev === 'all') M.docForm.sel = M.emp.filter(e => e.status === 'Active').map(e => e.id); render(); }
      else if (t.classList.contains('dSel')) { readDocForm(); const c = document.querySelectorAll('.dSel:checked').length, h = $('dSelN'); if (h) h.textContent = '(' + c + ' คน)'; updateDocPreview(); }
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
      case 'f-st': M.fst = v; render(); break;
      case 'e-view': empView(byId(M.emp, id)); break;
      case 'f-view': fkView(byId(M.fk, id)); break;
      case 'fb-open': fbOpen(); break;
      case 'fb-who': M.fb.who = v; M.fb.q = ''; if ($('fbQ')) $('fbQ').value = ''; if (v === 'all') M.fb.sel = new Set(M.fk.map(f => String(f.id))); fbRefresh(); break;
      case 'fb-all': { const q = (M.fb.q || '').trim().toLowerCase(); M.fk.filter(f => !q || (f.name + ' ' + (f.fuel || '')).toLowerCase().includes(q)).forEach(f => M.fb.sel.add(String(f.id))); fbRefresh(); break; }
      case 'fb-none': M.fb.sel.clear(); fbRefresh(); break;
      case 'fb-print': { const l = fbPeople(); if (l.length) printSigns(l); break; }
      case 'fk-zoom': { const f = byId(M.fk, id); const src = f && (v === 'main' ? f.photo : (f.receive_photos || [])[+v]); if (src) lightbox(src); break; }
      case 'f-nophoto': M.fkForm.photo = null; $('fPhoto').innerHTML = '<span>ยังไม่มีรูป</span>'; break;
      case 'f-recdel': M.fkForm.receive_photos.splice(+v, 1); fkRecRender(); break;
      case 'd-view': docView(byId(M.docs, id)); break;
      case 'o-view': ordView(byId(M.ord, id)); break;
      case 'e-add': empForm(); break;
      case 'e-edit': empForm(byId(M.emp, id)); break;
      case 'e-save': empSave(id ? +id : null); break;
      case 'e-nophoto': M._photo = null; $('mgPhoto').innerHTML = '<span>ยังไม่มีรูป</span>'; break;
      case 'e-del': { const e = byId(M.emp, id); if (e && confirm(`ลบพนักงาน "${e.full_name}" ?\n(ถ้าแค่ลาออก แนะนำให้เปลี่ยนสถานะเป็น Inactive แทน)`) && await dbRun(supabase.from('mg_employees').delete().eq('id', e.id), 'ลบแล้ว')) { await reload('E'); render(); } break; }
      case 'e-xl': exportXlsx(M.emp.map(e => ({ 'รหัส': e.emp_code, 'ชื่อ-สกุล': e.full_name, 'ตำแหน่ง': e.position, 'สถานะ': e.status, 'วันที่เริ่มงาน': thai(e.start_date), 'อายุงาน': ymd(e.start_date, 0, e.end_date || null), 'วันที่สิ้นสุดการทำงาน': thai(e.end_date), 'วันเกิด': thai(e.birth_date), 'อายุ': ymd(e.birth_date, 1), 'เบอร์ติดต่อ': e.phone })), 'รายชื่อพนักงาน', 'พนักงาน'); break;
      case 'bm-open': bmOpen(); break;
      case 'bm-type': M.bm.type = v; bmRefresh(); break;
      case 'bm-who': M.bm.who = v; M.bm.q = ''; if ($('bmQ')) $('bmQ').value = ''; if (v !== 'sel') M.bm.sel = new Set(bmSrc().map(e => String(e.id))); bmRefresh(); break;
      case 'bm-all': { const q = (M.bm.q || '').trim().toLowerCase(); bmSrc().filter(e => (!q || (e.full_name + ' ' + e.emp_code + ' ' + (e.position || '')).toLowerCase().includes(q))).forEach(e => M.bm.sel.add(String(e.id))); bmRefresh(); break; }
      case 'bm-none': M.bm.sel.clear(); bmRefresh(); break;
      case 'bm-print': { const l = bmPeople(); if (l.length) printBadges(l, M.bm.type === 'plain', $('bdTwice') && $('bdTwice').checked); break; }
      case 'e-badge': badgeModal(byId(M.emp, id)); break;
      case 'bd-type': { M.bdT = v; const e = byId(M.emp, +$('bdSeg').dataset.id) || byId(M.emp, $('bdSeg').dataset.id); $('bdPv').innerHTML = bdScale(e, v === 'plain'); document.querySelectorAll('#bdSeg button').forEach(x => x.classList.toggle('on', x.dataset.v === v)); break; }
      case 'e-print': printBadge(byId(M.emp, id), $('bdTwice') && $('bdTwice').checked, M.bdT === 'plain'); break;
      // รถ
      case 'f-add': M.fkForm = { name: '', lift_lines: [], photo: null, receive_photos: [] }; render(); break;
      case 'f-edit': closeModal(); M.fkForm = { ...byId(M.fk, id) }; M.fkForm.receive_photos = [...(M.fkForm.receive_photos || [])]; render(); break;
      case 'f-back': M.fkForm = null; render(); break;
      case 'f-save': if (await fkSave()) { render(); } break;
      case 'f-print': printSign(byId(M.fk, id)); break;
      case 'f-printform': { const f = readFkForm(); if (!f.name) { toast('กรอกชื่อรถก่อน', true); break; } printSign({ ...f, _dash: $('fDash').checked }); break; }
      case 'f-del': { const f = byId(M.fk, id); if (f && confirm(`ลบรถ "${f.name}" ?`) && await dbRun(supabase.from('mg_forklifts').delete().eq('id', f.id), 'ลบแล้ว')) { await reload('F'); render(); } break; }
      case 'f-xl': exportXlsx(M.fk.map(f => ({ 'ชื่อรถ': f.name, 'เลขที่เอกสาร': f.doc_no, 'น้ำหนักท้ายรถ (ตัน)': f.weight_tail, 'เสายกสูง (เมตร)': f.mast_height, 'ยกได้ไม่เกิน (ตัน)': f.max_lift, 'เชื้อเพลิง': f.fuel, 'พิกัดการยก': (f.lift_lines || []).join(' / ') })), 'ทะเบียนรถโฟล์คลิฟท์', 'รถ'); break;
      // เอกสารรับทราบ
      case 'd-st': M.dst = v; render(); break;
      case 'd-add': M.docForm = newDoc(); render(); break;
      case 'd-edit': { closeModal(); const d = byId(M.docs, id); M.docForm = { ...d, pick: 'custom', sel: null, _keepNames: true, _names: d.employees, _pick0: 'custom' }; const names = d.employees || []; M.docForm.sel = M.emp.filter(e => names.includes(e.full_name)).map(e => e.id); const im = [...(d.attach_images || [])]; M.docForm.attach = im; M.docForm.att_size = d.att_size || 'full'; M.docForm.sig_style = d.sig_style || 'table'; M.docForm.to_text = d.to_text || ''; M.docForm.mode = im.length ? (d.body ? 'both' : 'image') : 'text'; render(); break; }
      case 'd-mode': readDocForm(); M.docForm.mode = v; render(); break;
      case 'd-asz': readDocForm(); M.docForm.att_size = v; render(); break;
      case 'd-sst': readDocForm(); M.docForm.sig_style = v; render(); break;
      case 'd-attdel': readDocForm(); M.docForm.attach.splice(+v, 1); render(); break;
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
      case 'o-itadd': { const box = $('oItems'); if (box && box.children.length < 10) { box.insertAdjacentHTML('beforeend', ordItemRow(null, box.children.length + 1, true)); ordItemsRefresh(); box.lastElementChild.querySelector('.iCode').focus(); } break; }
      case 'o-itdel': { const row = b.closest('[data-ir]'); if (row && $('oItems').children.length > 1) { row.remove(); ordItemsRefresh(); } break; }
      case 'o-got': closeModal(); if (await dbRun(supabase.from('mg_orders').update({ delivered_date: isoToday() }).eq('id', id), 'บันทึกรับของแล้ว')) { await reload('O'); render(); } break;
      case 'o-undo': closeModal(); if (await dbRun(supabase.from('mg_orders').update({ delivered_date: null }).eq('id', id), 'ยกเลิกการรับของแล้ว')) { await reload('O'); render(); } break;
      case 'o-del': { const o = byId(M.ord, id); if (o && confirm(`ลบรายการ "${o.item_name}" ?`) && await dbRun(supabase.from('mg_orders').delete().eq('id', o.id), 'ลบแล้ว')) { await reload('O'); render(); } break; }
      case 'o-xl': exportXlsx(M.ord.map(o => ({ 'เลขที่ PR': o.pr_no, 'รหัสสินค้า': o.item_code, 'รายการสินค้า': o.item_name, 'จำนวน': o.qty, 'หน่วย': o.unit, 'หน่วยงาน': o.dept, 'วันที่สั่งซื้อ': thai(o.order_date), 'กำหนดส่ง': thai(o.due_date), 'สถานะ': ordSt(o)[1], 'วันที่นำส่ง': thai(o.delivered_date), 'ผู้ติดต่อ': o.contact, 'หมายเหตุ': o.remark })), 'รายการสั่งซื้อติดตาม', 'สั่งซื้อ'); break;
      case 'close': closeModal(); break;
    }
  }
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && ['qPr', 'qItem', 'qQty', 'qUnit', 'qDue', 'qRm'].includes(e.target.id)) ordQuick(); });
})();
