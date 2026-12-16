#!/usr/bin/env node
// `note` CLI: works from any terminal, even when the Jot app isn't running.
const { spawn } = require('child_process');
const store = require('../store');

const args = process.argv.slice(2);
const flag = args[0];

const dim = (s) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);
function ago(ms) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
function print(notes, limit = 15) {
  if (!notes.length) return console.log(dim('  (no notes)'));
  for (const n of notes.slice(0, limit)) console.log(`  ${dim(ago(n.modified).padEnd(9))} ${n.title}`);
  if (notes.length > limit) console.log(dim(`  …and ${notes.length - limit} more`));
}

const usage = `Jot from the command line

  note <text>          save a note            note buy milk #errands
  <cmd> | note         save piped text         git log -1 | note
  note                 list recent notes
  note -s <words>      search notes            note -s dentist
  note -c <words>      print matching notes in full
  note -o              open the notes folder
  jot                  open the quick-note popup (Jot app)

Notes folder: ${store.NOTES}`;

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => resolve(data));
  });
}

(async () => {
  try {
    if (flag === '-h' || flag === '--help') return console.log(usage);
    if (flag === '-s' || flag === '--search') return print(store.search(args.slice(1).join(' ')), 50);
    if (flag === '-c' || flag === '--cat') {
      for (const n of store.search(args.slice(1).join(' ')).slice(0, 10)) console.log(`${dim(`── ${n.id}`)}\n${n.text.trim()}\n`);
      return;
    }
    if (flag === '-o' || flag === '--open') return spawn('explorer', [store.NOTES], { detached: true, stdio: 'ignore' }).unref();
    if (args.length) {
      const n = store.create(args.join(' '));
      return console.log(`  saved  ${n.title}`);
    }
    if (!process.stdin.isTTY) {
      const text = await readStdin();
      if (text.trim()) { const n = store.create(text); return console.log(`  saved  ${n.title}`); }
    }
    print(store.list(), 10);
    console.log(dim('\n  note <text> to add · note -h for help'));
  } catch (e) {
    console.error(`note: ${e.message}`);
    process.exitCode = 1;
  }
})();
