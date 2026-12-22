# DmC Devil May Cry (PC): va directo al menú, sin los vídeos de logotipos, y guarda una copia de tus partidas.
#   .\inicio-rapido.ps1
#   .\inicio-rapido.ps1 -Deshacer
param([switch]$Deshacer,
  [string]$Ini = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'My Games\UnrealEngine3\DevilGame\Config\DevilEngine.ini'),
  [string]$Steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -EA SilentlyContinue).SteamPath,
  [string]$Copias = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Copias DmC'), [switch]$SinComprobar)
$ErrorActionPreference = 'Stop'
if (!$SinComprobar -and (Get-Process DMC-DevilMayCry -EA SilentlyContinue)) { throw 'Cierra DmC antes de continuar.' }
if (!(Test-Path -LiteralPath $Ini)) { throw 'Abre el juego una vez para que cree su configuración y vuelve a intentarlo.' }
$logos = 'Capcom', 'Ninjatheory', 'UE3_logo', 'AMDLogo', 'Save_360'

$b = [IO.File]::ReadAllBytes($Ini)
$enc = if ($b.Length -gt 1 -and $b[0] -eq 0xFF -and $b[1] -eq 0xFE) { [Text.Encoding]::Unicode } else { [Text.Encoding]::GetEncoding(1252) }
$t = [IO.File]::ReadAllText($Ini, $enc); $nl = if ($t.Contains("`r`n")) { "`r`n" } else { "`n" }
foreach ($l in $logos) { $t = $t -replace "(?m)^StartupMovies=$l[ \t]*\r?\n", '' }
if ($Deshacer) { $t = $t -replace '(?m)^StartupMovies=black', ((($logos | ForEach-Object { "StartupMovies=$_" }) -join $nl) + $nl + 'StartupMovies=black') }
[IO.File]::WriteAllText($Ini, $t, $enc)

if ($Deshacer) { 'Los vídeos de inicio vuelven a salir.'; return }
'Inicio directo al menú.'
$n = 0
if ($Steam) {
  foreach ($r in Get-ChildItem -Path (Join-Path $Steam 'userdata\*\220440\remote') -Directory -EA SilentlyContinue) {
    $d = Join-Path $Copias ((Get-Date -Format 'yyyy-MM-dd HHmm') + ' ' + $r.Parent.Parent.Name)
    Copy-Item -LiteralPath $r.FullName -Destination $d -Recurse -Force; $n += @(Get-ChildItem -LiteralPath $d -Recurse -File).Count
  }
}
if ($n) { "Copia de tus partidas: $n archivos en $Copias" } else { 'No encontré partidas que copiar.' }
'Si Steam se queda en «Sincronizando la nube»: Propiedades del juego > General > apaga «Guardar datos en Steam Cloud».'
