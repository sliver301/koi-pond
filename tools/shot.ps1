# Headless Edge screenshot of the pond page (no Electron needed).
# Usage: tools\shot.ps1 -Out C:\path\pond.png -Hash "screens=dual&theme=night" -Width 1920 -Height 1080
param(
  [Parameter(Mandatory = $true)][string]$Out,
  [string]$Hash = '',
  [string]$Page = 'index.html',
  [int]$Width = 1920,
  [int]$Height = 1080
)
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { throw 'Microsoft Edge not found' }
$root = Split-Path -Parent $PSScriptRoot
$url = 'file:///' + ((Join-Path $root $Page) -replace '\\', '/' -replace ' ', '%20')
if ($Hash) { $url += '#' + $Hash }
$profile = Join-Path $env:TEMP 'koi-edge-profile'
$args = @('--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
  "--user-data-dir=$profile", "--window-size=$Width,$Height", '--virtual-time-budget=4000',
  '--allow-file-access-from-files', "--screenshot=$Out", $url)
$p = Start-Process -FilePath $edge -ArgumentList $args -PassThru -WindowStyle Hidden
if (-not $p.WaitForExit(60000)) { $p.Kill(); throw 'Edge timed out' }
if (Test-Path $Out) { "saved $Out" } else { 'no screenshot produced' }
