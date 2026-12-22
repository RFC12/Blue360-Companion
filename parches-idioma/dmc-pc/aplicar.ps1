# DmC Devil May Cry (PC): activa el doblaje y los textos en español que ya trae TU copia del juego
# y traduce las líneas que se quedaron en inglés. No incluye archivos del juego.
#   .\aplicar.ps1 -Juego "F:\Steam\steamapps\common\DmC Devil May Cry"
#   .\aplicar.ps1 -Juego "..." -Deshacer
param([Parameter(Mandatory)][string]$Juego, [switch]$Deshacer,
  [string]$Ini = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'My Games\UnrealEngine3\DevilGame\Config\DevilEngine.ini'))
$ErrorActionPreference = 'Stop'
$dg = Join-Path $Juego 'DevilGame'
$copia = Join-Path $Juego '_copia-idioma-es'
if (Get-Process DMC-DevilMayCry -EA SilentlyContinue) { throw 'Cierra DmC antes de continuar.' }
if (!(Test-Path -LiteralPath $dg)) { throw "No encuentro DevilGame en $Juego" }

if ($Deshacer) {
  if (!(Test-Path -LiteralPath $copia)) { throw 'No hay copia que restaurar.' }
  foreach ($f in Get-ChildItem -LiteralPath $copia -Recurse -File) {
    $rel = $f.FullName.Substring($copia.Length + 1)
    $dst = if ($rel -eq 'DevilEngine.ini') { $Ini } else { Join-Path $dg $rel }
    Copy-Item -LiteralPath $f.FullName -Destination $dst -Force
  }
  'Restaurado.'; return
}

# 1) El paquete de voces debe existir y estar completo (mismos bancos que el inglés)
function Bancos($p) {
  $s = [IO.File]::OpenRead($p); $r = New-Object IO.BinaryReader $s
  try {
    $null = $r.ReadBytes(12); $n = [int](($r.ReadUInt32() - 8) / 12); $s.Position = 8; $ids = @{}
    for ($i = 0; $i -lt $n; $i++) {
      $id = $r.ReadUInt32(); $o = $r.ReadUInt32(); $t = $r.ReadUInt32()
      if ([long]$o + $t -gt $s.Length) { throw "$p está cortado o dañado." }
      $ids[$id] = 1
    }
    $ids
  } finally { $s.Close() }
}
$voz = Join-Path $dg 'CookedPCConsole\Main_PC_ESN.apk'
if (!(Test-Path -LiteralPath $voz)) { throw 'Falta Main_PC_ESN.apk (voces). Esta herramienta no lo incluye: tiene que venir con tu copia del juego.' }
$es = Bancos $voz; $en = Bancos (Join-Path $dg 'CookedPCConsole\Main_PC_INT.apk')
$faltan = @($en.Keys | Where-Object { !$es.ContainsKey($_) }).Count
if ($faltan) { throw "Al paquete de voces le faltan $faltan bancos." }
"Voces: $($es.Count) bancos, completo."

function Guardar($src, $rel) {
  $c = Join-Path $copia $rel
  if (!(Test-Path -LiteralPath $c)) { $null = New-Item -ItemType Directory -Force (Split-Path $c); Copy-Item -LiteralPath $src -Destination $c }
}

# 2) Textos que quedaron en inglés
$textos = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'textos.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json
foreach ($a in $textos.PSObject.Properties) {
  $rel = $a.Name.Replace('/', '\'); $src = Join-Path $dg $rel
  if (!(Test-Path -LiteralPath $src)) { "Omitido (no está): $rel"; continue }
  Guardar $src $rel
  $lin = [IO.File]::ReadAllText($src, [Text.Encoding]::Unicode) -split "`r`n"; $sec = ''; $n = 0
  for ($i = 0; $i -lt $lin.Count; $i++) {
    if ($lin[$i] -match '^\W?\[(.+)\]') { $sec = $matches[1]; continue }
    if ($lin[$i] -notmatch '^([^=;]+)=') { continue }
    $k = $matches[1].Trim()
    foreach ($q in "$sec|$k", $k) {
      $v = $a.Value.PSObject.Properties[$q]
      if ($v) { $lin[$i] = "$k=$($v.Value)"; $n++; break }
    }
  }
  [IO.File]::WriteAllText($src, ($lin -join "`r`n"), [Text.Encoding]::Unicode)
  "$rel`: $n líneas"
}

# 3) Los textos españoles se muestran en el idioma base (INT), que es el que trae las fuentes del juego
foreach ($de in Get-ChildItem -LiteralPath $dg -Recurse -File -Filter *.esn | Where-Object { $_.Directory.Name -eq 'ESN' }) {
  $a = Join-Path $de.Directory.Parent.FullName "INT\$($de.BaseName).int"
  if (!(Test-Path -LiteralPath $a)) { continue }
  Guardar $a $a.Substring($dg.Length + 1)
  Copy-Item -LiteralPath $de.FullName -Destination $a -Force
}
if (Test-Path -LiteralPath $Ini) {
  $t = [IO.File]::ReadAllText($Ini)
  if ($t -match '(?m)^Language=ESN') { [IO.File]::WriteAllText($Ini, ($t -replace '(?m)^Language=ESN', 'Language=INT')) }
}
'Listo. Copia DmC-21x9-ES.asi y DmC-21x9-ES.ini a Binaries\Win32 para las voces. En Steam deja el Idioma en English.'
