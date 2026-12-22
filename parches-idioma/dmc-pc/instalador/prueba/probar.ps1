param([Parameter(Mandatory)][string]$Exe, [string]$Python = 'python')
$ErrorActionPreference = 'Stop'
$R = Join-Path ([IO.Path]::GetTempPath()) ("parche-" + [guid]::NewGuid().ToString('N').Substring(0, 8)); mkdir $R | Out-Null
& $Python (Join-Path $PSScriptRoot 'juego_falso.py') $R
$g = Join-Path $R 'DmC Devil May Cry'; $ini = Join-Path $R 'DevilEngine.ini'; $reg = Join-Path $R 'r.txt'; $w = Join-Path $g 'Binaries\Win32'
function Correr([string[]]$a) {
  Remove-Item $reg -EA SilentlyContinue
  $q = ($a + @('/juego', $g, '/ini', $ini, '/registro', $reg) | ForEach-Object { if ($_ -match ' ') { "`"$_`"" } else { $_ } }) -join ' '
  $p = Start-Process -FilePath $Exe -ArgumentList $q -Wait -PassThru
  $script:salida = if (Test-Path $reg) { [IO.File]::ReadAllText($reg) } else { '' }
  Write-Host "> $($a -join ' ') => $($p.ExitCode)"; Write-Host $script:salida; $p.ExitCode
}
function Huella { (Get-ChildItem $g -Recurse -File | Sort-Object FullName | ForEach-Object { $_.FullName.Substring($g.Length) + (Get-FileHash $_.FullName).Hash }) -join '|' }
function Debe($c, $m) { if (!$c) { throw "FALLO: $m" }; Write-Host "ok - $m" }
$loc = Join-Path $g 'DevilGame\Localization'; $txt = { param($p) [IO.File]::ReadAllText((Join-Path $loc $p), [Text.Encoding]::Unicode) }
$ini0 = (Get-FileHash $ini).Hash; $h0 = Huella

Debe ((Correr '/comprobar') -eq 0 -and $salida -match 'compatible') 'reconoce el juego'
Debe ((Huella) -eq $h0) 'comprobar no cambia nada'
Debe ((Correr '/instalar') -ne 0 -and (Huella) -eq $h0) 'sin voces no instala ni toca nada'
Debe ((Correr '/instalar', '/voces', (Join-Path $R 'mal_ESN.apk')) -ne 0 -and (Huella) -eq $h0) 'rechaza voces cortadas'
Debe ((Correr '/instalar', '/voces', (Join-Path $R 'voces_ESN.apk')) -eq 0) 'instala con voces validas'
$t = & $txt 'INT\GFxUI.int'
Debe ($t -match 'ControllerFont=DevilFonts.ButtonSymbols_PS3' -and $t -match '=Mando DualSense' -and $t -match 'PULSA OPTIONS O ENTRAR' -and $t -match 'o CREATE en' -and $t -match '=Sala de combate') 'interfaz en español con DualSense'
$t = & $txt 'INT\Audio.int'; Debe ($t -match 'Los dos me necesitáis' -and $t -match 'Ñandú') 'subtitulos en español, con tildes y eñes'
Debe ([IO.File]::ReadAllText((Join-Path $g 'DevilGame\Published\Content\DLCVergilsDownfall\Localization\INT\GFxUI.int'), [Text.Encoding]::Unicode) -match 'Muertes en') 'DLC en español'
$i = [IO.File]::ReadAllText($ini, [Text.Encoding]::GetEncoding(28591))
Debe (([regex]::Matches($i, 'StartupMovies=')).Count -eq 1 -and $i -match '\[12\]=CREATE' -and $i -match '\[13\]=OPTIONS' -and $i -match "Nombre=$([char]0xF1)") 'inicio rapido y nombres de botones'
Debe ((Test-Path "$w\DmC-21x9-ES.asi") -and (Test-Path "$w\dinput8.dll") -and ((Get-Content "$w\DmC-21x9-ES.ini" -Raw) -match 'Voces = ESN')) 'complemento y cargador'
$h1 = Huella; Debe ((Correr '/instalar') -eq 0 -and (Huella) -eq $h1) 'repetir da lo mismo'
Debe ((Correr '/instalar', '/sin', 'es', '/sin', 'ancho', '/sin', 'rapido') -eq 0) 'solo DualSense'
$t = & $txt 'INT\GFxUI.int'; $i = [IO.File]::ReadAllText($ini)
Debe ($t -match '=DualSense Controller' -and $t -match '=Combat Room' -and ([regex]::Matches($i, 'StartupMovies=')).Count -eq 6 -and !(Test-Path "$w\DmC-21x9-ES.asi") -and !(Test-Path "$w\dinput8.dll")) 'las demas opciones vuelven a su estado'
Debe ((Correr '/restaurar') -eq 0) 'restaura'
Remove-Item (Join-Path $g 'DevilGame\CookedPCConsole\Main_PC_ESN.apk')
Debe ((Huella) -eq $h0 -and (Get-FileHash $ini).Hash -eq $ini0) 'todo queda identico al original'
Debe ((Correr '/restaurar') -ne 0) 'restaurar dos veces avisa'
Remove-Item $R -Recurse -Force; Write-Host 'TODO BIEN'
