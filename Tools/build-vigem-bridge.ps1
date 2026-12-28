# Baut den NeroViGEmBridge-Helfer (C#, .NET Framework 4, x64) mit dem in Windows enthaltenen csc.exe.
# Aufruf: powershell -NoProfile -ExecutionPolicy Bypass -File Tools/build-vigem-bridge.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'Apps\NeroControl\native'
$src = Join-Path $outDir 'NeroViGEmBridge.cs'
$out = Join-Path $outDir 'NeroViGEmBridge.exe'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
  throw "csc.exe nicht gefunden: $csc"
}
& $csc -nologo -target:exe -platform:x64 -optimize+ "-out:$out" $src
if ($LASTEXITCODE -ne 0) {
  throw "Build von NeroViGEmBridge.cs fehlgeschlagen (Exit $LASTEXITCODE)"
}
Write-Output "NeroViGEmBridge.exe gebaut: $out"
