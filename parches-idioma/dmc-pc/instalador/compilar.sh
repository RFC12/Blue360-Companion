#!/bin/sh
# Compila ParcheDmC.exe (mingw-w64). El cargador se baja de su proyecto y se comprueba.
set -e
cd "$(dirname "$0")"; mkdir -p build
UAL=7212baab459e5bd9b648f03afa11d29869a71d8a1578e679f7479ca0bcbd83fa
if [ ! -f build/dinput8.dll ]; then curl -sSL -o build/u.zip https://github.com/ThirteenAG/Ultimate-ASI-Loader/releases/latest/download/Ultimate-ASI-Loader.zip; unzip -oq build/u.zip -d build; fi
echo "$UAL  build/dinput8.dll" | sha256sum -c -
python3 - <<'PY'
import json
q=lambda s:'L"'+s.replace('\\','\\\\').replace('"','\\"')+'"'
o=['/* generado por compilar.sh desde textos.json */','static const struct { const wchar_t *rel, *sec, *key, *val; } TEXTOS[] = {']
for f,t in json.load(open('../textos.json',encoding='utf-8')).items():
    for k,v in t.items():
        s,_,k2=k.rpartition('|'); o.append('  { %s, %s, %s, %s },'%(q(f.replace('/','\\')),q(s) if s else '0',q(k2),q(v)))
o.append('  { 0, 0, 0, 0 } };'); open('build/textos.h','w',encoding='utf-8').write('\n'.join(o)+'\n')
PY
x86_64-w64-mingw32-windres -c 65001 instalador.rc -o build/r.o
x86_64-w64-mingw32-gcc -O2 -Wall -Wno-misleading-indentation -municode -mwindows -static -s -Ibuild -o build/ParcheDmC.exe instalador.c build/r.o -lcomctl32 -lshell32 -lole32 -lcomdlg32 -lbcrypt -lgdi32 -ladvapi32
ls -l build/ParcheDmC.exe
