// Windows only: does the firewall let an iPhone reach this PC, and if not, open it on request.
// Windows' own prompt creates rules for the kind of network at that moment only; if the home network is private later
// (or the prompt was cancelled), pairing fails silently. Reading needs no admin rights, changing asks Windows for them.
const { execFile } = require('child_process');
const path = require('path');

const RULE = 'Tonalo (iPhone)';
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const quote = (s) => "'" + String(s).replace(/['‘’‚‛]/g, '$&$&') + "'"; // PowerShell also ends a string at typographic quotes
const encode = (script) => Buffer.from(script, 'utf16le').toString('base64');

function run(script, timeout) {
  return new Promise((resolve) => {
    execFile(PS, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encode(script)], { windowsHide: true, timeout },
      (err, stdout) => resolve(err ? null : String(stdout).trim()));
  });
}

// Profile bits: 1 domain, 2 private, 4 public. Direction 1 = inbound, action 1 = allow, 0 = block, protocol 6 = TCP.
function statusScript(exe) {
  return `$ErrorActionPreference = 'Stop'
$exe = ${quote(exe)}
$home_ = @(Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Private' }).Count -gt 0
$fw = New-Object -ComObject HNetCfg.FwPolicy2
$rules = @($fw.Rules | Where-Object { $_.Enabled -and $_.Direction -eq 1 -and $_.ApplicationName -ieq $exe -and ($_.Profiles -band 2) })
$allow = @($rules | Where-Object { $_.Action -eq 1 -and ($_.Protocol -eq 6 -or $_.Protocol -eq 256) }).Count -gt 0
$block = @($rules | Where-Object { $_.Action -eq 0 }).Count -gt 0
if ($home_ -and $fw.FirewallEnabled(2) -and ($block -or -not $allow)) { 'blocked' } else { 'ok' }`;
}

// Only this program, only private networks, only devices in the same subnet
function allowScript(exe) {
  return `$ErrorActionPreference = 'Stop'
$exe = ${quote(exe)}
$fw = New-Object -ComObject HNetCfg.FwPolicy2
foreach ($r in @($fw.Rules | Where-Object { $_.Direction -eq 1 -and $_.Action -eq 0 -and $_.ApplicationName -ieq $exe -and ($_.Profiles -band 2) })) {
  $rest = $r.Profiles -band 5
  if ($rest) { $r.Profiles = $rest } else { $r.Enabled = $false }
}
Get-NetFirewallRule -DisplayName ${quote(RULE)} -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName ${quote(RULE)} -Direction Inbound -Action Allow -Profile Private -RemoteAddress LocalSubnet -Program $exe -Protocol TCP | Out-Null
New-NetFirewallRule -DisplayName ${quote(RULE)} -Direction Inbound -Action Allow -Profile Private -RemoteAddress LocalSubnet -Program $exe -Protocol UDP -LocalPort 5353 | Out-Null`;
}

// Without an answer (PowerShell failed or hung) nothing is claimed: no warning, but no success after "allow" either
async function status(exe) { const s = await run(statusScript(exe), 20000); return { blocked: s === 'blocked', ok: s === 'ok' }; }

// Shows the Windows admin prompt; resolves true only if the iPhone can get through afterwards
async function allow(exe) {
  await run(`Start-Process -FilePath ${quote(PS)} -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile -NonInteractive -EncodedCommand ${encode(allowScript(exe))}'`, 120000);
  return (await status(exe)).ok;
}

function setupFirewall(app, fromUs, ipcMain) {
  const on = () => process.platform === 'win32' && app.isPackaged; // a development run is electron.exe: no rules for that
  ipcMain.handle('fw-status', (e) => (fromUs(e) && on() ? status(app.getPath('exe')) : { blocked: false }));
  ipcMain.handle('fw-allow', (e) => (fromUs(e) && on() ? allow(app.getPath('exe')) : false));
}

module.exports = { setupFirewall, status, statusScript, allowScript };
