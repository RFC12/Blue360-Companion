"""Crea un juego de mentira (sin nada de Capcom) para probar el instalador."""
import os, struct, sys
R = sys.argv[1]; g = os.path.join(R, 'DmC Devil May Cry'); d = os.path.join(g, 'DevilGame')
def w(p, b):
    os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(b)
u = lambda s: b'\xff\xfe' + s.replace('\n', '\r\n').encode('utf-16le')
e = bytearray(0xb00000)
for o, b in {0x1950c4: '7664', 0x195126: 'd1eb', 0x195336: '7906', 0xb5e75: 'e8', 0xe8070: '8b44240450', 0xa3db12: 'e8', 0x187dfc: 'e8'}.items():
    x = bytes.fromhex(b); e[o:o + len(x)] = x
w(os.path.join(g, 'Binaries', 'Win32', 'DMC-DevilMayCry.exe'), bytes(e))
apk = lambda ids: struct.pack('<2I', 0x103, 0) + b''.join(struct.pack('<3I', i, 8 + 12 * len(ids) + 8 * k, 8) for k, i in enumerate(ids)) + b'BKHD0000' * len(ids)
w(os.path.join(d, 'CookedPCConsole', 'Main_PC_INT.apk'), apk(range(1, 20)))
w(os.path.join(R, 'voces_ESN.apk'), apk(range(1, 20))); w(os.path.join(R, 'mal_ESN.apk'), apk(range(1, 20))[:-9])
fx = lambda dev, p, b: f'[Fonts]\nControllerFont=DevilFonts.ButtonSymbols_360\nControllerFont_PS3=DevilFonts.ButtonSymbols_PS3\n[ControllerRemappingScreen]\nInput_DeviceType_xbox_controller={dev}\nInput_Rebind_Action_Controller={b}\n[SignInScreen]\nPressStart_PC={p}\n[MissionSelectScreen]\nCombatRoomTab=Combat Room\n'
L = os.path.join(d, 'Localization')
w(os.path.join(L, 'INT', 'GFxUI.int'), u(fx('Xbox 360 Controller', 'PRESS START OR ENTER', 'Press BACK to cancel')))
w(os.path.join(L, 'ESN', 'GFxUI.esn'), u(fx('Mando Xbox 360', 'PULSA INICIO O ENTRAR', 'Pulsa Esc o BACK en el mando')))
w(os.path.join(L, 'INT', 'Audio.int'), u('CBV_0811=You both need me\nX=Hello\n')); w(os.path.join(L, 'ESN', 'Audio.esn'), u('CBV_0811=You both need me\nX=Ñandú\n'))
V = os.path.join(d, 'Published', 'Content', 'DLCVergilsDownfall', 'Localization')
w(os.path.join(V, 'INT', 'GFxUI.int'), u('[Stats]\nDeaths_VMD=Deaths\n')); w(os.path.join(V, 'ESN', 'GFxUI.esn'), u('[Stats]\nDeaths_VMD=Deaths\n'))
w(os.path.join(R, 'DevilEngine.ini'), '\r\n'.join(['[Engine.Engine]', 'Language=INT', '[FullScreenMovie]'] + ['StartupMovies=' + m for m in ('Capcom', 'Ninjatheory', 'UE3_logo', 'AMDLogo', 'Save_360', 'black')] + ['SkippableMovies=a', '[DevilGame.DVGFxTranslator]', 'NTButtonTagReplacements[12]=BACK', 'NTButtonTagReplacements[13]=START', 'Nombre=\xf1', '']).encode('latin1'))
