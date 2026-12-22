# DmC Devil May Cry (PC): botones y nombres de DualSense en lugar de los del mando de Xbox 360.
# Usa los iconos de PlayStation que ya vienen dentro del juego (DevilFonts.ButtonSymbols_PS3). No incluye archivos del juego.
#   .\botones-dualsense.ps1 -Juego "F:\Steam\steamapps\common\DmC Devil May Cry"
#   .\botones-dualsense.ps1 -Juego "..." -Deshacer
param([Parameter(Mandatory)][string]$Juego, [switch]$Deshacer,
  [string]$Ini = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'My Games\UnrealEngine3\DevilGame\Config\DevilEngine.ini'),
  [switch]$SinComprobar)
$ErrorActionPreference = 'Stop'
if (!$SinComprobar -and (Get-Process DMC-DevilMayCry -EA SilentlyContinue)) { throw 'Cierra DmC antes de continuar.' }
$dg = Join-Path $Juego 'DevilGame'
if (!(Test-Path -LiteralPath $dg)) { throw "No encuentro DevilGame en $Juego" }
$guardado = Join-Path $Juego '_botones-dualsense.json'

# seccion | clave -> valor nuevo (los de textos, segun el idioma del archivo)
$es = @{ 'ControllerRemappingScreen|Input_DeviceType_xbox_controller' = 'Mando DualSense'; 'SignInScreen|PressStart_PC' = 'PULSA OPTIONS O ENTRAR' }
$en = @{ 'ControllerRemappingScreen|Input_DeviceType_xbox_controller' = 'DualSense Controller'; 'SignInScreen|PressStart_PC' = 'PRESS OPTIONS OR ENTER' }
$fuente = @{ 'Fonts|ControllerFont' = 'DevilFonts.ButtonSymbols_PS3' }
$tags = @{}
foreach ($k in 'NTButtonTagReplacements', 'NTButtonTagReplacementsAlternate') { $tags["DevilGame.DVGFxTranslator|${k}[12]"] = 'CREATE'; $tags["DevilGame.DVGFxTranslator|${k}[13]"] = 'OPTIONS' }

function Leer($p) {
  $b = [IO.File]::ReadAllBytes($p)
  $e = if ($b.Length -gt 1 -and $b[0] -eq 0xFF -and $b[1] -eq 0xFE) { [Text.Encoding]::Unicode } else { [Text.Encoding]::GetEncoding(1252) }
  @{ enc = $e; txt = [IO.File]::ReadAllText($p, $e) }
}
# Recorre las lineas; $cambio recibe seccion|clave y el valor, y devuelve el valor nuevo o $null.
function Cambiar($p, [scriptblock]$cambio) {
  $f = Leer $p; $lin = $f.txt -split "`n"; $sec = ''; $n = 0
  for ($i = 0; $i -lt $lin.Count; $i++) {
    if ($lin[$i] -match '^\W?\[([^\]]+)\]\s*$') { $sec = $matches[1]; continue }
    if ($lin[$i] -notmatch '^([^=;]+)=([^\r]*)(\r?)$') { continue }
    $k = $matches[1]; $v = $matches[2]; $cr = $matches[3]
    $nv = & $cambio "$sec|$k" $v
    if ($null -ne $nv -and $nv -cne $v) { $lin[$i] = "$k=$nv$cr"; $n++ }
  }
  if ($n) { [IO.File]::WriteAllText($p, ($lin -join "`n"), $f.enc) }
  $n
}

$orig = @{}
if (Test-Path -LiteralPath $guardado) { ([IO.File]::ReadAllText($guardado) | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $orig[$_.Name] = $_.Value } }
$archivos = @()
foreach ($l in 'INT', 'ESN') {
  $archivos += Get-ChildItem -LiteralPath $dg -Recurse -File -Filter 'GFxUI.*' | Where-Object { $_.Directory.Name -eq $l -and $_.Extension -in '.int', '.esn' } | ForEach-Object { $_.FullName }
}
if (Test-Path -LiteralPath $Ini) { $archivos += $Ini }

$total = 0
foreach ($p in $archivos) {
  $id = if ($p -eq $Ini) { 'DevilEngine.ini' } else { $p.Substring($dg.Length + 1) }
  if ($Deshacer) {
    $n = Cambiar $p { param($k, $v) if ($orig.ContainsKey("$id>$k")) { $orig["$id>$k"] } }
  } else {
    $t = $fuente.Clone()
    if ($p -eq $Ini) { $t = $tags } else {
      $idioma = if ((Leer $p).txt -match 'Pulsa |PULSA |Selecciona ') { $es } else { $en }
      foreach ($k in $idioma.Keys) { $t[$k] = $idioma[$k] }
    }
    $n = Cambiar $p { param($k, $v)
      $nuevo = if ($t.ContainsKey($k)) { $t[$k] } elseif ($p -ne $Ini -and $k -eq 'ControllerRemappingScreen|Input_Rebind_Action_Controller') { $v -creplace '\bBACK\b', 'CREATE' }
      if ($null -ne $nuevo -and $nuevo -cne $v) { if (!$orig.ContainsKey("$id>$k")) { $orig["$id>$k"] = $v }; $nuevo }
    }
  }
  if ($n) { "$id`: $n" }; $total += $n
}
if ($Deshacer) { Remove-Item -LiteralPath $guardado -EA SilentlyContinue; "Restaurados los botones de Xbox ($total cambios)." }
else {
  if ($total) { [IO.File]::WriteAllText($guardado, ($orig | ConvertTo-Json)) }
  "Listo: botones de DualSense ($total cambios)."
}
