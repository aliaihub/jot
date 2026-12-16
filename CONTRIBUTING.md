# Contributing

Thanks for wanting to help. Issues and pull requests are welcome.

## Getting started

```powershell
git clone https://github.com/aliaihub/jot.git
cd jot
npm install
$env:JOT_HOME = "$env:TEMP\jot-dev"   # keep your real notes out of the way
npm start
```

`$env:JOT_DEBUG = "1"` logs selection-helper events to the console. Jot rebuilds `helper/JotSelect.cs` automatically whenever the source is newer than the compiled helper.

## Guidelines

- Keep Jot fast to reach. A new feature should mean fewer steps to get a thought saved, not more.
- Notes stay plain Markdown files. Don't add a database or a hidden format.
- Keep the app keyboard-accessible and screen-reader-friendly (labels, `aria-live` status, visible focus).
- The helper is compiled by the .NET Framework 4 compiler that ships with Windows, so stick to C# 5 syntax there (no `$"..."`, `?.` or `=>` members).
- Before opening a pull request, describe how you tested it. For UI changes, include a screenshot.
