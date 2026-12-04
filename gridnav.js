// ใช้ปุ่มลูกศรเลื่อนระหว่างช่องกรอกในตารางประมาณการ (แบบ Excel)
// ← → ช่องซ้าย/ขวา · ↑ ↓ แถวบน/ล่าง · Enter ลงล่าง · Shift+Enter ขึ้นบน · F2 แก้ไขในช่อง (ลูกศรเลื่อนเคอร์เซอร์/ปรับค่าตามปกติ)
(function () {
  'use strict';
  const SEL = '.fc-table td.fc-in input';
  let editMode = false;

  const usable = el => el && !el.disabled && !el.readOnly && el.offsetParent !== null;

  function rowInputs(tr) { return [...tr.querySelectorAll(SEL)].filter(usable); }

  function move(cur, dir) {
    const tr = cur.closest('tr'); if (!tr) return null;
    if (dir === 'L' || dir === 'R') {
      const list = rowInputs(tr), i = list.indexOf(cur);
      return list[i + (dir === 'R' ? 1 : -1)] || null;
    }
    const col = cur.getAttribute('data-s');
    const table = tr.closest('table');
    const rows = [...table.querySelectorAll('tr')].filter(r => r.querySelector(SEL));
    let i = rows.indexOf(tr);
    const step = dir === 'D' ? 1 : -1;
    for (i += step; i >= 0 && i < rows.length; i += step) {
      const list = rowInputs(rows[i]);
      const hit = list.find(x => x.getAttribute('data-s') === col);
      if (hit) return hit;
    }
    return null;
  }

  function go(el) {
    if (!el) return;
    editMode = false;
    el.focus();
    try { el.select(); } catch (e) {}
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  document.addEventListener('focusin', e => {
    if (e.target.matches && e.target.matches(SEL)) { editMode = false; try { e.target.select(); } catch (x) {} }
  });

  document.addEventListener('keydown', e => {
    const el = e.target;
    if (!el || !el.matches || !el.matches(SEL)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'F2') { editMode = true; e.preventDefault(); return; }
    let dir = null;
    if (e.key === 'ArrowLeft') dir = 'L';
    else if (e.key === 'ArrowRight') dir = 'R';
    else if (e.key === 'ArrowUp') dir = 'U';
    else if (e.key === 'ArrowDown') dir = 'D';
    else if (e.key === 'Enter') dir = e.shiftKey ? 'U' : 'D';
    if (!dir) return;
    if (editMode && (dir === 'L' || dir === 'R')) return;   // โหมดแก้ไข: ลูกศรซ้าย/ขวาทำงานตามปกติ
    e.preventDefault();
    go(move(el, dir));
  }, true);
})();
