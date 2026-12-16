const ta = document.getElementById('t');
const status = document.getElementById('status');
const DRAFT = 'jot.draft';

ta.value = localStorage.getItem(DRAFT) || '';
ta.addEventListener('input', () => localStorage.setItem(DRAFT, ta.value));

function focusEnd() {
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

async function save() {
  const text = ta.value.trim();
  if (!text) { jot.hideCapture(); return; }
  try {
    const note = await jot.create(text);
    ta.value = '';
    localStorage.removeItem(DRAFT);
    status.textContent = `Saved: ${note.title}`;
    status.className = 'status saved';
    setTimeout(() => { jot.hideCapture(); status.textContent = ''; status.className = 'status'; }, 420);
  } catch (e) {
    status.textContent = `Not saved: ${e.message}`;
    status.className = 'status';
  }
}

ta.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); }
  else if (e.key === 'Escape') { e.preventDefault(); jot.hideCapture(); }
  else if (e.ctrlKey && e.key.toLowerCase() === 'o') { e.preventDefault(); jot.openApp(); jot.hideCapture(); }
});

jot.on('capture:focus', focusEnd);
// Text sent from the selection button: added below any unsaved draft.
jot.on('capture:prefill', (text) => {
  const draft = ta.value.trim();
  ta.value = draft ? `${draft}\n\n${text}` : text;
  localStorage.setItem(DRAFT, ta.value);
  focusEnd();
});
window.addEventListener('focus', focusEnd);
