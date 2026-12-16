# Security

Jot runs entirely on your PC. It has no accounts, no servers of its own and no telemetry. A few parts deserve care:

- **Phone capture** (off by default) starts a small HTTP server on your local network (port 47474). Every request must carry the random token in `%USERPROFILE%\Jot\config.json`. Anyone with the QR code or link can add notes and see recent note titles, so treat it like a password. To revoke it, delete the `token` value; Jot makes a new one on the next start.
- **The selection helper** (`helper/JotSelect.cs`) installs a low-level *mouse* hook. It never installs a keyboard hook. It reads selected text only when you click the Jot pill or press the selection hotkey. As a fallback it may send `Ctrl+C` to the app in front, and it restores your clipboard afterwards.
- **Notes** are plain, unencrypted Markdown files in `%USERPROFILE%\Jot\notes` (or `JOT_HOME`). Use disk encryption (BitLocker) if that matters to you.

## Reporting a vulnerability

Please don't open a public issue for security problems. Use GitHub's
[private vulnerability reporting](https://github.com/aliaihub/jot/security/advisories/new) instead.
Include steps to reproduce and the Windows and Jot versions you used.
