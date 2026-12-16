const pill = document.getElementById('pill');
const label = document.getElementById('label');
const LABELS = { ready: 'Jot', busy: 'Saving…', saved: '✓ Saved', empty: 'Nothing selected', blocked: 'Copy it, then Ctrl+Alt+V' };

function setState(s) {
  pill.className = s === 'ready' ? '' : s;
  label.textContent = LABELS[s] || 'Jot';
  // Restart the pop-in animation each time the pill appears.
  if (s === 'ready') { pill.style.animation = 'none'; void pill.offsetWidth; pill.style.animation = ''; }
}

document.getElementById('save').addEventListener('click', () => { if (!pill.className) jot.sel.save(); });
document.getElementById('edit').addEventListener('click', () => { if (!pill.className) jot.sel.edit(); });
pill.addEventListener('mouseenter', () => jot.sel.hover(true));
pill.addEventListener('mouseleave', () => jot.sel.hover(false));

// Keep the window exactly as big as the pill (plus room for its shadow) so it never blocks clicks.
new ResizeObserver(() => {
  const r = pill.getBoundingClientRect();
  jot.sel.size(r.right + 8, r.bottom + 10);
}).observe(pill);

jot.on('sel:state', setState);
