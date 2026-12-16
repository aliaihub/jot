# Jot

**A note taker that's always one keystroke away, from any app on your PC or from your phone.**

Most note apps make you open them first. Jot works the other way around: it sits quietly in the tray and meets you wherever you already are. A hotkey pops up a note box, selecting text in any app offers a one-click save, a terminal command saves a line, and your phone can drop notes in over Wi-Fi. Every note is a plain Markdown file in a folder you own.

![Select text anywhere and a small Jot button appears next to it](docs/selection.png)

## Features

- **Select text anywhere, click Jot.** A small pill appears next to text you select in most apps: browsers, editors, chat apps. One click saves it as a note. The pencil opens it in the quick-note box so you can add a thought first.
- **Quick note from any app.** `Ctrl+Alt+N` opens a small note box on the screen you're working on. Enter saves it. Esc closes it and keeps your draft.
- **Save the selection or the clipboard.** `Ctrl+Alt+S` saves the selected text without using the mouse. `Ctrl+Alt+V` saves whatever is on the clipboard, text or image.
- **Full notes window.** `Ctrl+Alt+J` opens it. Search as you type, use the keyboard to move around, and edits autosave.
- **Command line.** `note buy milk`, `git log -1 | note`, `note -s dentist`. This works even when the app isn't running.
- **Win+R and Windows Search.** Type `jot` or `note some text` in the Run box, or search for "Jot" from the Start menu.
- **Phone capture (optional, off by default).** Scan a QR code and add Jot to your phone's home screen. Notes typed while you're away from home Wi-Fi are queued and sent once you're back on it.
- **Plain files, no lock-in.** Every note is a `.md` file in `%USERPROFILE%\Jot\notes`, so it opens in Obsidian, VS Code or Notepad, and works with OneDrive sync, grep and anything else. Deleting a note moves it to a `trash` folder; Jot never permanently deletes anything.
- **Accessible.** The app works fully from the keyboard, has screen reader labels and live status messages, and follows your Windows contrast and dark-mode settings.

| Full notes window | Quick note (`Ctrl+Alt+N`) |
|---|---|
| ![Notes window with search and editor](docs/main.png) | ![Quick note popup](docs/quick-note.png) |

## Download

**[Download Jot for Windows](https://github.com/aliaihub/jot/releases/latest)** (`Jot-Setup-x.y.z.exe`, Windows 10/11, 64-bit)

The installer runs without admin rights and installs for your user only. It adds:

- Start Menu and desktop shortcuts
- the `note` and `jot` commands, for any terminal and the Win+R box (no Node.js needed)
- an uninstaller in **Settings → Apps**

Uninstalling removes all of that but never touches your notes in `%USERPROFILE%\Jot`.

> **"Windows protected your PC"?** The installer isn't code-signed yet, so Microsoft SmartScreen may warn about it the first time. Click **More info → Run anyway**. You can also build the installer yourself from source (see [Development](#development)).

After installing, right-click the yellow tray icon and tick **Start with Windows** so the hotkeys keep working after a restart.

## Requirements for running from source

- Windows 10 or 11
- [Node.js](https://nodejs.org) 18 or newer
- The .NET Framework 4 C# compiler, which comes with Windows. When run from source, Jot uses it to build the selection button's small helper on first run. The installer ships it prebuilt.

Jot is built and tested on Windows 11. The Electron app (hotkeys, tray, notes window) and the `note` CLI may also work on macOS and Linux, but that hasn't been tested. The selection button and `install.ps1` are Windows-only.

## Install from source

```powershell
git clone https://github.com/aliaihub/jot.git
cd jot
npm install
node node_modules\electron\install.js   # only if npm skipped Electron's download (electron.exe missing)
npm start                                # Jot starts in the tray
```

To make it reachable from everywhere (current user only, no admin rights needed):

```powershell
.\install.ps1
```

This adds `jot\bin` to your user `PATH`, so `note` and `jot` work in any terminal and in Win+R. It also adds a **Jot** shortcut to the Start Menu. To undo both, run `.\install.ps1 -Uninstall`. Your notes are not touched.

Finally, right-click the tray icon and tick **Start with Windows** so the hotkeys keep working after a restart.

## Using it

| Where you are | What to do |
|---|---|
| Any app, text selected | Click the **Jot** pill, or press `Ctrl+Alt+S` |
| Any app | `Ctrl+Alt+N` quick note · `Ctrl+Alt+V` save clipboard · `Ctrl+Alt+J` show/hide notes |
| Tray | Click the yellow icon to open notes; right-click for everything else |
| Terminal | `note <text>`, `<cmd> \| note`, `note` (recent), `note -s <words>` (search), `note -c <words>` (print in full), `note -o` (open folder) |
| Win+R | `jot` (quick note), `note some text` (save directly) |
| Phone | Tray → **Phone capture**, then **Show phone QR code**, scan it, then Add to Home Screen |

In the notes window, `/`, `Ctrl+F` or `Ctrl+K` jumps to search. `↑`/`↓` and `Enter` open a note. `Ctrl+N` starts a new note and `Ctrl+Delete` moves the current one to trash. Pressing `Enter` in a search with no results creates a note from the search text.

## Configuration

Settings live in `%USERPROFILE%\Jot\config.json` (tray → **Edit hotkeys**). Changes apply as soon as you save the file.

```json
{
  "hotkeys": {
    "capture": "CommandOrControl+Alt+N",
    "clipboard": "CommandOrControl+Alt+V",
    "open": "CommandOrControl+Alt+J",
    "selection": "CommandOrControl+Alt+S"
  },
  "selection": { "enabled": true, "addSource": true, "ignoreApps": [] },
  "phone": { "enabled": false, "port": 47474, "token": "<random>" }
}
```

- **Hotkeys** use [Electron accelerator syntax](https://www.electronjs.org/docs/latest/api/accelerator), e.g. `"Alt+Shift+Space"`. Set one to `""` to turn it off. If another program already uses a hotkey, Jot shows a notification.
- **`selection.addSource`** adds a `— from <window title>` line under saved selections.
- **`selection.ignoreApps`** lists process names where the pill never appears, e.g. `["KeePass", "1Password"]`.
- **`JOT_HOME`** (environment variable) moves all of Jot's data elsewhere, e.g. into a OneDrive folder to sync notes between PCs.

## How the selection button works

`helper/JotSelect.cs` is a small Windows helper that runs alongside the app. The installer includes it prebuilt. When you run from source, Jot compiles it on first run with the C# compiler that ships with Windows.

1. **Watching:** it uses a low-level *mouse* hook only. There is no keyboard hook, so it never sees what you type. When a drag, double/triple click or Shift+click starts on the text cursor, it tells Jot to show the pill. If a drag starts somewhere else, such as a page margin or a link, it asks the app through Windows UI Automation whether text is now selected, and shows the pill only if so.
2. **Reading:** the selected text is read only when you click the pill or press the hotkey. Jot asks the app through UI Automation first. If the app doesn't support that, Jot sends `Ctrl+C` and then restores your previous clipboard contents. It never sends `Ctrl+C` to a terminal, where that could stop a running program.
3. **Focus:** the pill is a non-activating window, so clicking it doesn't take focus or the selection away from the app you're in.

### Known limitations

- **Terminals:** text selected in a terminal often can't be read without `Ctrl+C`, which Jot won't send there. The pill tells you to copy the text and press `Ctrl+Alt+V` instead.
- **Unsupported apps:** apps that draw their own text (some games, canvas-based editors) may not report a selection, so the pill doesn't appear. `Ctrl+Alt+S` and `Ctrl+Alt+V` still work there.
- **Just after launching an app:** for the first few seconds after you start an app, Windows shows a busy cursor, and a selection made then may not bring up the pill.

## Privacy and security

- Everything stays on your PC. Jot has no accounts, no cloud and no telemetry.
- Phone capture is **off by default**. When on, it serves a small web page on your local network, port 47474. It only answers requests carrying the random token stored in your `config.json`, compared in constant time. Anyone on the same network who has the QR code or link can add notes, so treat the link like a password. Turning phone capture off stops the server.
- See [SECURITY.md](SECURITY.md) for how to report a problem.

## Project layout

```
main.js          Electron main process: tray, hotkeys, windows, phone server, IPC
store.js         Note storage shared by the app, CLI and phone server (plain .md files)
selection.js     Selection pill: runs the helper, positions the pill, saves the text
helper/          JotSelect.cs, the Windows mouse-hook and selection-reading helper
app.html/.js     Full notes window
capture.html/.js Quick-note popup
selectbar.*      The floating Jot pill
phone.html       Mobile capture page (offline queue)
preload.js       The safe bridge between the windows and the main process
bin/             `note` CLI and the `jot` / `note` command wrappers (running from source)
install.ps1      For source checkouts: adds PATH entry and Start Menu shortcut (-Uninstall to undo)
installer/       Installer extras: PATH hooks and the installed `note` / `jot` commands
scripts/         prebuild.js: icon, helper and CLI staging for `npm run dist`
icon.js          The app icon, drawn in code
```

## Development

```powershell
npm start                              # run from source
$env:JOT_HOME = "$env:TEMP\jot-dev"    # use a throwaway notes folder while developing
$env:JOT_DEBUG = "1"                   # log selection-helper events to the console
```

`JOT_SNAPSHOT=<folder>` renders the app's windows to PNG files and quits. The screenshots in `docs/` were made this way from sample notes.

### Building the installer

```powershell
npm run dist      # writes dist\Jot-Setup-<version>.exe
```

`scripts/prebuild.js` first draws the app icon, compiles the selection helper and stages the `note`/`jot` command files into `build/`. electron-builder then packages everything into an NSIS installer. `installer/installer.nsh` adds the commands to the user's PATH on install and removes them, plus the "Start with Windows" entry, on uninstall.

## License

[MIT](LICENSE)
