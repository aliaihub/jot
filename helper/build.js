// Compiles JotSelect.cs with the .NET Framework 4 C# compiler that ships with Windows.
// Used at runtime when running from source, and by scripts/prebuild.js when packaging the installer.
const { execFile } = require('child_process');
const path = require('path');

const SRC = path.join(__dirname, 'JotSelect.cs');
const FW = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');

function compileHelper(outExe) {
  const args = ['/nologo', '/optimize', '/target:exe', `/out:${outExe}`,
    '/r:System.Windows.Forms.dll',
    `/r:${path.join(FW, 'WPF', 'UIAutomationClient.dll')}`,
    `/r:${path.join(FW, 'WPF', 'UIAutomationTypes.dll')}`,
    `/r:${path.join(FW, 'WPF', 'WindowsBase.dll')}`,
    SRC];
  return new Promise((resolve, reject) => {
    execFile(path.join(FW, 'csc.exe'), args, { windowsHide: true }, (err, stdout) => {
      if (err) reject(new Error(String(stdout || err.message).trim().split('\n').slice(-3).join(' ')));
      else resolve(outExe);
    });
  });
}

module.exports = { SRC, compileHelper };
