# Builds the portable Windows app: target\release\package\3MF Inspector\3MF Inspector.exe and a zip
# of that folder to hand out (3mf-inspector-<version>-windows-<arch>.zip). Nothing is installed:
# unzip it anywhere and run the exe. It is not signed, so SmartScreen may ask to confirm it
# ("More info" › "Run anyway"). Run on Windows (the icon can only be embedded there):
#   powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$version = (Get-Content nsh.json -Raw | ConvertFrom-Json).version
$crate = (Select-String -Path Cargo.toml -Pattern '^version = "(.*)"' | Select-Object -First 1).Matches[0].Groups[1].Value
if ($version -ne $crate) { throw "nsh.json's version ($version) and Cargo.toml's ($crate) differ" }

$out = 'target\release\package'
if (Test-Path $out) { Remove-Item -Recurse -Force $out }
nsh package --target windows --out $out
if ($LASTEXITCODE -ne 0) { throw "nsh package failed ($LASTEXITCODE)" }

# nsh writes the folder and a zip of it, named after the app: give the zip the version and arch.
$built = Get-ChildItem $out -Filter '*.zip' | Select-Object -First 1
if (-not $built) { throw "nsh package wrote no zip in $out" }
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$zip = Join-Path $out "3mf-inspector-$version-windows-$arch.zip"
Move-Item -Force $built.FullName $zip
Write-Host "built $zip"
