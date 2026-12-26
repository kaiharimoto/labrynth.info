# Install the reviewed private desk. No scheduled jobs, incoming network access or stored API keys.
$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSScriptRoot
$parent = Join-Path $env:LOCALAPPDATA 'Labrynth\Guide updates'
$install = Join-Path $parent 'desk'
$launchers = @(Get-Command pythonw.exe -CommandType Application | Select-Object -ExpandProperty Source)
# Prefer a standalone installation over a Store alias or another app's virtual environment.
$python = $launchers | Where-Object { $_ -notmatch '\\WindowsApps\\' -and -not (Test-Path -LiteralPath (Join-Path (Split-Path -Parent (Split-Path -Parent $_)) 'pyvenv.cfg')) } | Select-Object -First 1
if (-not $python) { $python = $launchers[0] }
$check = Join-Path (Split-Path -Parent $python) 'python.exe'
& $check -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)"
if ($LASTEXITCODE -ne 0) { throw 'This editor needs Python 3.10 or newer.' }
$null = Get-Command git.exe -CommandType Application
$shortcut = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Labrynth - Guide updates.lnk'
$target = Join-Path $install '_guide\editor.py'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($shortcut)
if ((Test-Path -LiteralPath $shortcut) -and ($link.Arguments -ne ('"' + $target + '"'))) {
  throw 'Another shortcut already uses this name. Nothing was replaced.'
}
$files = @(
  '_guide\guide.py','_guide\desk.py','_guide\editor.py','_guide\editor.html','_guide\editor.css','_guide\editor.js',
  '_guide\edition.py','_guide\artwork.txt','_guide\social.txt',
  '_guide\navigation.js','_guide\navigation.css','_guide\updates.js','_guide\updates.css',
  'assets\updates\instrument-medium.woff2','assets\updates\instrument-regular.woff2','assets\updates\OFL.txt',
  'favicon.ico','favicon.svg'
)
foreach ($name in $files) {
  if (-not (Test-Path -LiteralPath (Join-Path $source $name) -PathType Leaf)) { throw "Missing $name" }
}
foreach ($name in $files) {
  $destination = Join-Path $install $name
  $null = New-Item -Force -ItemType Directory -Path (Split-Path -Parent $destination)
  Copy-Item -LiteralPath (Join-Path $source $name) -Destination $destination -Force
}
$link.TargetPath = $python
$link.Arguments = '"' + $target + '"'
$link.WorkingDirectory = $install
$link.IconLocation = (Join-Path $install 'favicon.ico') + ',0'
$link.Description = 'Write and preview an update for labrynth.info'
$link.Save()
Write-Output $shortcut
