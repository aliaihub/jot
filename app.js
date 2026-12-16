const $ = (id) => document.getElementById(id);
const q = $('q'), list = $('list'), ed = $('ed'), meta = $('meta'), state = $('state');

let notes = [];      // current search results
let current = null;  // id of the open note (null = unsaved new note)
let sel = 0;         // keyboard-highlighted result
let dirty = false;
let saveTimer = null;
let info = null;

function ago(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(ms).toLocaleDateString();
}

function snippet(text) {
  return text.split('\n').slice(1).join(' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

function render() {
  list.innerHTML = '';
  if (!notes.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = q.value ? 'No matches. Press Enter to save the search text as a note.' : 'No notes yet.';
    list.append(li);
    q.removeAttribute('aria-activedescendant');
    return;
  }
  sel = Math.min(sel, notes.length - 1);
  notes.forEach((n, i) => {
    const li = document.createElement('li');
    li.id = `opt${i}`;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', String(i === sel));
    if (n.id === current) li.classList.add('active');
    const t = document.createElement('div'); t.className = 't'; t.textContent = n.title;
    const s = document.createElement('div'); s.className = 's';
    const snip = snippet(n.text);
    s.textContent = snip ? `${ago(n.modified)} · ${snip}` : ago(n.modified);
    li.append(t, s);
    li.addEventListener('click', () => { sel = i; openNote(n.id); });
    list.append(li);
  });
  q.setAttribute('aria-activedescendant', `opt${sel}`);
  const active = $(`opt${sel}`);
  if (active) active.scrollIntoView({ block: 'nearest' });
}

async function refresh() {
  notes = await jot.list(q.value);
  render();
  // Keep the editor in sync with changes made elsewhere (popup, CLI, phone, other editors).
  if (current && !dirty) {
    const n = notes.find((x) => x.id === current) || (await jot.list('')).find((x) => x.id === current);
    if (!n) { newNote(false); return; }
    if (n.text !== ed.value) ed.value = n.text;
    showMeta(n);
  }
  $('help').hidden = !(notes.length === 0 && !q.value && !ed.value);
}

function showMeta(n) {
  meta.textContent = n ? `Edited ${ago(n.modified)} · ${n.id}` : 'New note';
}

async function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  const text = ed.value;
  try {
    if (current) showMeta(await jot.update(current, text));
    else if (text.trim()) { const n = await jot.create(text); current = n.id; showMeta(n); }
    state.textContent = 'Saved';
  } catch (e) {
    dirty = true;
    state.textContent = `Not saved: ${e.message}`;
  }
}

async function openNote(id) {
  await flush();
  const n = notes.find((x) => x.id === id);
  if (!n) return;
  current = id;
  ed.value = n.text;
  showMeta(n);
  state.textContent = '';
  $('help').hidden = true;
  render();
}

async function newNote(focus = true) {
  await flush();
  current = null;
  ed.value = '';
  showMeta(null);
  state.textContent = '';
  render();
  if (focus) ed.focus();
}

async function deleteCurrent() {
  if (!current) { ed.value = ''; dirty = false; return; }
  clearTimeout(saveTimer);
  dirty = false;
  await jot.remove(current);
  current = null;
  ed.value = '';
  showMeta(null);
  state.textContent = 'Moved to trash';
  await refresh();
}

ed.addEventListener('input', () => {
  dirty = true;
  state.textContent = 'Editing…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 450);
});
ed.addEventListener('blur', flush);

let searchTimer;
q.addEventListener('input', () => {
  clearTimeout(searchTimer);
  sel = 0;
  searchTimer = setTimeout(refresh, 60);
});
q.addEventListener('keydown', async (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, notes.length - 1); render(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); render(); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    if (notes[sel]) { await openNote(notes[sel].id); ed.focus(); }
    else if (q.value.trim()) {           // no match: turn the search into a note
      await flush();
      const n = await jot.create(q.value);
      q.value = '';
      await refresh();
      await openNote(n.id);
      ed.focus();
    }
  } else if (e.key === 'Escape' && q.value) { e.preventDefault(); q.value = ''; refresh(); }
});

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const inField = e.target === ed || e.target === q;
  if ((e.ctrlKey && (k === 'f' || k === 'k')) || (k === '/' && !inField)) { e.preventDefault(); q.focus(); q.select(); }
  else if (e.ctrlKey && k === 'n') { e.preventDefault(); newNote(); }
  else if (e.ctrlKey && k === 's') { e.preventDefault(); flush(); }
  else if (e.ctrlKey && k === 'delete') { e.preventDefault(); deleteCurrent(); }
  else if (k === 'escape' && e.target === ed) { e.preventDefault(); flush(); q.focus(); }
});

$('new').addEventListener('click', () => newNote());
$('del').addEventListener('click', deleteCurrent);
$('folder').addEventListener('click', () => jot.openFolder());
$('helpBtn').addEventListener('click', () => { $('help').hidden = !$('help').hidden; });

// ---------- phone dialog ----------
const dlg = $('phone');
function showPhone(p) {
  $('phoneOn').hidden = !p.enabled;
  $('phoneOff').hidden = p.enabled;
  $('phoneToggle').textContent = p.enabled ? 'Turn off' : 'Turn on';
  if (p.enabled) { $('qr').src = p.qr; $('purl').textContent = p.url; }
}
async function openPhone() {
  info = await jot.info();
  showPhone(info.phone);
  if (!dlg.open) dlg.showModal();
}
$('phoneBtn').addEventListener('click', openPhone);
$('phoneClose').addEventListener('click', () => dlg.close());
$('phoneToggle').addEventListener('click', async () => {
  const on = $('phoneToggle').textContent === 'Turn on';
  showPhone(await jot.setPhone(on));
});

// ---------- wiring ----------
jot.on('notes:changed', refresh);
jot.on('app:view', (view) => {
  if (view === 'phone') openPhone();
  else if (!dlg.open) { q.focus(); q.select(); }
});
window.addEventListener('beforeunload', flush);

(async () => {
  info = await jot.info();
  const h = info.hotkeys;
  const items = [
    [h.capture, 'quick note from any app'],
    [h.clipboard, 'save the clipboard (text or image) as a note'],
    ...(h.selection ? [[h.selection, 'save the text selected in any app (or select text and click the Jot button)']] : []),
    [h.open, 'show or hide this window'],
    ['/', 'search · ↑ ↓ to pick · Enter to open'],
    ['Ctrl+N', 'new note · Ctrl+Delete moves it to trash'],
  ];
  $('helpList').innerHTML = '';
  for (const [key, what] of items) {
    const li = document.createElement('li');
    const kbd = document.createElement('kbd'); kbd.textContent = key;
    li.append(kbd, ` ${what}`);
    $('helpList').append(li);
  }
  const extra = document.createElement('li');
  extra.textContent = `From a terminal or Win+R: note "buy milk" · Notes live in ${info.notesDir}`;
  $('helpList').append(extra);
  await refresh();
  q.focus();
})();
