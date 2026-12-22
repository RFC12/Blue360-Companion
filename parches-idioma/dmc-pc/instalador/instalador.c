/*
 * Parche de DmC Devil May Cry (PC): español, 21:9, botones de DualSense e inicio rápido.
 * Comprueba el juego y su versión, guarda los originales y deja deshacerlo todo. No incluye archivos del juego.
 * Licencia MIT.
 *
 * Sin ventana: ParcheDmC.exe /instalar|/restaurar|/comprobar [/juego "ruta"] [/ini "ruta"] [/sin es|ancho|ds|rapido] [/registro "archivo"]
 */
#include <windows.h>
#include <commctrl.h>
#include <shlobj.h>
#include <shellapi.h>
#include <commdlg.h>
#include <tlhelp32.h>
#include <bcrypt.h>
#include <stdio.h>
#include <stdarg.h>
#include <wchar.h>
#include "textos.h"
#include "recursos.h"

#define EXE_SHA L"9e8b7d13e871bb2f9fe652916c31efb1c87a1f0305b53ac2efbd97018a664ebd"
enum { P_ES = 1, P_WIDE = 2, P_DS = 4, P_FAST = 8, P_ALL = 15 };
#define PATHN 1024

static wchar_t game[PATHN], iniPath[PATHN], voiceSrc[PATHN], logFile[PATHN];
static HWND hLog, hMain, hPath, hState, hChk[4], hGo, hUndo, hPick, hVoice;
static HFONT fUi, fTitle, fSmall;

/* ---------- utilidades ---------- */
static void say(const wchar_t *f, ...) {
  wchar_t b[2048]; va_list a; va_start(a, f); _vsnwprintf(b, 2045, f, a); va_end(a); b[2045] = 0; wcscat(b, L"\r\n");
  if (hLog) { int n = GetWindowTextLengthW(hLog); SendMessageW(hLog, EM_SETSEL, n, n); SendMessageW(hLog, EM_REPLACESEL, 0, (LPARAM)b); UpdateWindow(hLog); }
  if (logFile[0]) { FILE *o = _wfopen(logFile, L"ab"); if (o) { char u[6200]; int n = WideCharToMultiByte(CP_UTF8, 0, b, -1, u, sizeof u, 0, 0); fwrite(u, 1, n > 0 ? n - 1 : 0, o); fclose(o); } }
}
static int exists(const wchar_t *p) { return GetFileAttributesW(p) != INVALID_FILE_ATTRIBUTES; }
static wchar_t *join(wchar_t *out, const wchar_t *a, const wchar_t *b) { _snwprintf(out, PATHN - 1, L"%ls\\%ls", a, b); out[PATHN - 1] = 0; return out; }
static void mkdirs(const wchar_t *file) { wchar_t d[PATHN]; wchar_t *s; wcsncpy(d, file, PATHN - 1); d[PATHN - 1] = 0; s = wcsrchr(d, L'\\'); if (s) { *s = 0; SHCreateDirectoryExW(NULL, d, NULL); } }
static BYTE *slurp(const wchar_t *p, DWORD *n) {
  HANDLE h = CreateFileW(p, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, 0, OPEN_EXISTING, 0, 0); BYTE *b; LARGE_INTEGER z;
  if (h == INVALID_HANDLE_VALUE) return NULL;
  if (!GetFileSizeEx(h, &z) || z.QuadPart > 64 * 1048576) { CloseHandle(h); return NULL; }
  b = malloc((size_t)z.QuadPart + 4); memset(b + z.QuadPart, 0, 4);
  if (!ReadFile(h, b, (DWORD)z.QuadPart, n, 0) || *n != z.QuadPart) { free(b); b = NULL; } CloseHandle(h); return b;
}
/* Escribe en un temporal y lo cambia de una vez: un corte de luz no deja el archivo a medias. */
static int spit(const wchar_t *p, const void *d, DWORD n) {
  wchar_t t[PATHN]; HANDLE h; DWORD w = 0; _snwprintf(t, PATHN - 1, L"%ls.tmp360", p); t[PATHN - 1] = 0; mkdirs(p);
  h = CreateFileW(t, GENERIC_WRITE, 0, 0, CREATE_ALWAYS, 0, 0); if (h == INVALID_HANDLE_VALUE) return 0;
  if (!WriteFile(h, d, n, &w, 0) || w != n) { CloseHandle(h); DeleteFileW(t); return 0; } CloseHandle(h);
  if (!MoveFileExW(t, p, MOVEFILE_REPLACE_EXISTING)) { DeleteFileW(t); return 0; } return 1;
}
static int running(void) {
  HANDLE s = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0); PROCESSENTRY32W e = { sizeof e }; int r = 0;
  if (Process32FirstW(s, &e)) do if (!_wcsicmp(e.szExeFile, L"DMC-DevilMayCry.exe")) r = 1; while (Process32NextW(s, &e)); CloseHandle(s); return r;
}
static int sha256(const wchar_t *p, wchar_t out[65]) {
  BCRYPT_ALG_HANDLE a; BCRYPT_HASH_HANDLE h; BYTE d[32], *b = malloc(1 << 20); DWORD n; int i, ok = 0;
  HANDLE f = CreateFileW(p, GENERIC_READ, FILE_SHARE_READ, 0, OPEN_EXISTING, 0, 0);
  if (f != INVALID_HANDLE_VALUE && !BCryptOpenAlgorithmProvider(&a, L"SHA256", 0, 0)) {
    if (!BCryptCreateHash(a, &h, 0, 0, 0, 0, 0)) { ok = 1; while (ReadFile(f, b, 1 << 20, &n, 0) && n) BCryptHashData(h, b, n, 0); BCryptFinishHash(h, d, 32, 0); BCryptDestroyHash(h); for (i = 0; i < 32; i++) swprintf(out + 2 * i, 3, L"%02x", d[i]); }
    BCryptCloseAlgorithmProvider(a, 0);
  }
  if (f != INVALID_HANDLE_VALUE) CloseHandle(f); free(b); return ok;
}

/* ---------- texto del juego: UTF-16 con BOM, o ANSI en los .ini ---------- */
typedef struct { wchar_t *s; int uni; } Txt;
static int readTxt(const wchar_t *p, Txt *t) {
  DWORD n, i; BYTE *b = slurp(p, &n); if (!b) return 0;
  t->uni = n > 1 && b[0] == 0xFF && b[1] == 0xFE;
  if (t->uni) { t->s = malloc(n + 2); memcpy(t->s, b + 2, n - 2); t->s[(n - 2) / 2] = 0; }
  else { t->s = malloc((n + 1) * 2); for (i = 0; i < n; i++) t->s[i] = b[i]; t->s[n] = 0; } /* byte a byte: no se pierde nada */
  free(b); return 1;
}
static int writeTxt(const wchar_t *p, const Txt *t) {
  size_t i, n = wcslen(t->s); BYTE *b = malloc(n * 2 + 2); int r; DWORD z;
  if (t->uni) { b[0] = 0xFF; b[1] = 0xFE; memcpy(b + 2, t->s, n * 2); z = (DWORD)(n * 2 + 2); } else { for (i = 0; i < n; i++) b[i] = (BYTE)t->s[i]; z = (DWORD)n; }
  r = spit(p, b, z); free(b); return r;
}
/* Llama a fn(seccion, clave, valor) por cada linea; si devuelve texto, reemplaza el valor. fn puede devolver DEL. */
#define DEL ((const wchar_t *)-1)
typedef const wchar_t *(*Edit)(const wchar_t *sec, const wchar_t *key, const wchar_t *val, void *arg);
static int editTxt(Txt *t, Edit fn, void *arg) {
  size_t cap = wcslen(t->s) * 2 + 65536, o = 0; wchar_t *out = malloc(cap * 2), *p = t->s, sec[256] = L"", key[512], *val = malloc(65536 * 2); int n = 0;
  while (*p) {
    wchar_t *e = wcschr(p, L'\n'), *eq; size_t len = e ? (size_t)(e - p) + 1 : wcslen(p), body = len; const wchar_t *nv = NULL;
    while (body && (p[body - 1] == L'\n' || p[body - 1] == L'\r')) body--;
    if (body > 2 && p[0] == L'[' && p[body - 1] == L']' && body < 256) { wcsncpy(sec, p + 1, body - 2); sec[body - 2] = 0; }
    else if ((eq = wmemchr(p, L'=', body)) && p[0] != L';' && eq - p < 512 && body - (eq - p) < 65000) {
      size_t k = eq - p, v = body - k - 1; wcsncpy(key, p, k); key[k] = 0; wcsncpy(val, eq + 1, v); val[v] = 0;
      nv = fn(sec, key, val, arg);
      if (nv == DEL) { n++; p += len; continue; }
      if (nv && wcscmp(nv, val)) {
        size_t nl = wcslen(nv); wmemcpy(out + o, p, k + 1); o += k + 1; wmemcpy(out + o, nv, nl); o += nl; wmemcpy(out + o, p + body, len - body); o += len - body; n++; p += len; continue;
      }
    }
    wmemcpy(out + o, p, len); o += len; p += len;
  }
  out[o] = 0; free(val); free(t->s); t->s = out; return n;
}

/* ---------- originales ---------- */
static wchar_t *rootOf(wchar_t *o) { return join(o, game, L"_parche-dmc"); }
/* Ruta del original guardado; lo guarda la primera vez. Aprovecha la copia de los scripts anteriores si existe. */
static int original(const wchar_t *rel, wchar_t *out, int save) {
  wchar_t r[PATHN], src[PATHN], old[PATHN];
  _snwprintf(out, PATHN - 1, L"%ls\\originales\\%ls", rootOf(r), rel); if (exists(out)) return 1;
  _snwprintf(old, PATHN - 1, L"%ls\\_copia-idioma-es\\%ls", game, rel); _snwprintf(src, PATHN - 1, L"%ls\\DevilGame\\%ls", game, rel);
  if (!save) { wcscpy(out, exists(old) ? old : src); return exists(out); }
  mkdirs(out); return CopyFileW(exists(old) ? old : src, out, TRUE);
}

/* ---------- cambios de texto ---------- */
typedef struct { const wchar_t *rel; int parts, spanish; wchar_t buf[4096]; } Loc;
static const wchar_t *locEdit(const wchar_t *sec, const wchar_t *key, const wchar_t *val, void *arg) {
  Loc *l = arg; int i;
  if (l->parts & P_ES && l->spanish) for (i = 0; TEXTOS[i].rel; i++)
    if (!wcscmp(TEXTOS[i].rel, l->rel) && !wcscmp(TEXTOS[i].key, key) && (!TEXTOS[i].sec || !wcscmp(TEXTOS[i].sec, sec))) return TEXTOS[i].val;
  if (l->parts & P_DS) {
    if (!wcscmp(sec, L"Fonts") && !wcscmp(key, L"ControllerFont")) return L"DevilFonts.ButtonSymbols_PS3";
    if (!wcscmp(sec, L"ControllerRemappingScreen") && !wcscmp(key, L"Input_DeviceType_xbox_controller")) return l->spanish ? L"Mando DualSense" : L"DualSense Controller";
    if (!wcscmp(sec, L"SignInScreen") && !wcscmp(key, L"PressStart_PC")) return l->spanish ? L"PULSA OPTIONS O ENTRAR" : L"PRESS OPTIONS OR ENTER";
    if (!wcscmp(sec, L"ControllerRemappingScreen") && !wcscmp(key, L"Input_Rebind_Action_Controller")) {
      const wchar_t *b = wcsstr(val, L"BACK"); if (b && wcslen(val) < 4000) { _snwprintf(l->buf, 4095, L"%.*lsCREATE%ls", (int)(b - val), val, b + 4); return l->buf; }
    }
  }
  return NULL;
}
static int looksSpanish(const wchar_t *s) { return wcsstr(s, L"Pulsa ") || wcsstr(s, L"Selecciona ") || wcsstr(s, L" el ") || wcsstr(s, L"Cancelar"); }

/* Rehace los textos desde los originales segun las partes elegidas. dir: carpeta Localization relativa a DevilGame. */
static int doLoc(const wchar_t *dir, int parts, int *files) {
  static const wchar_t *N[] = { L"Audio", L"Credits", L"DevilGame", L"GFxUI", L"System" }; int i, L2, ok = 1;
  for (i = 0; i < 5; i++) for (L2 = 0; L2 < 2; L2++) { /* 0 = ESN, 1 = INT */
    wchar_t rel[PATHN], es[PATHN], src[PATHN], dst[PATHN]; Txt t; Loc *l; int useEs;
    _snwprintf(es, PATHN - 1, L"%ls\\ESN\\%ls.esn", dir, N[i]);
    if (L2) _snwprintf(rel, PATHN - 1, L"%ls\\INT\\%ls.int", dir, N[i]); else wcscpy(rel, es);
    _snwprintf(dst, PATHN - 1, L"%ls\\DevilGame\\%ls", game, rel); if (!exists(dst)) continue;
    if (!original(rel, src, 1)) { say(L"No pude guardar el original de %ls", rel); return 0; }
    useEs = (parts & P_ES) && L2; if (useEs && !original(es, src, 1)) { original(rel, src, 1); useEs = 0; }
    if (!readTxt(src, &t)) { say(L"No pude leer %ls", rel); return 0; }
    l = calloc(1, sizeof *l); l->rel = es; l->parts = parts; l->spanish = !L2 || useEs || looksSpanish(t.s);
    editTxt(&t, locEdit, l); if (!writeTxt(dst, &t)) { say(L"No pude escribir %ls", rel); ok = 0; } else (*files)++;
    free(l); free(t.s); if (!ok) return 0;
  }
  return 1;
}
static int eachLoc(int parts, int *files) {
  wchar_t pat[PATHN], d[PATHN]; WIN32_FIND_DATAW f; HANDLE h; int ok = doLoc(L"Localization", parts, files);
  _snwprintf(pat, PATHN - 1, L"%ls\\DevilGame\\Published\\Content\\*", game); h = FindFirstFileW(pat, &f);
  if (h != INVALID_HANDLE_VALUE) { do if (ok && f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY && f.cFileName[0] != L'.') { _snwprintf(d, PATHN - 1, L"Published\\Content\\%ls\\Localization", f.cFileName); ok = doLoc(d, parts, files); } while (FindNextFileW(h, &f)); FindClose(h); }
  return ok;
}

/* ---------- DevilEngine.ini del usuario ---------- */
typedef struct { int parts, seen, back; } IniArg;
static const wchar_t *iniEdit(const wchar_t *sec, const wchar_t *key, const wchar_t *val, void *arg) {
  IniArg *a = arg; (void)val;
  if (!wcscmp(sec, L"DevilGame.DVGFxTranslator") && !wcsncmp(key, L"NTButtonTagReplacements", 23)) {
    const wchar_t *b = wcschr(key, L'['); if (b && !wcscmp(b, L"[12]")) return a->parts & P_DS ? L"CREATE" : L"BACK"; if (b && !wcscmp(b, L"[13]")) return a->parts & P_DS ? L"OPTIONS" : L"START";
  }
  if (!wcscmp(sec, L"Engine.Engine") && !wcscmp(key, L"Language") && !wcscmp(val, L"ESN")) return L"INT";
  if (!wcscmp(sec, L"FullScreenMovie") && !wcscmp(key, L"StartupMovies") && wcscmp(val, L"black")) return DEL;
  if (!wcscmp(sec, L"FullScreenMovie") && !wcscmp(key, L"StartupMovies") && !(a->parts & P_FAST))
    return L"Capcom\r\nStartupMovies=Ninjatheory\r\nStartupMovies=UE3_logo\r\nStartupMovies=AMDLogo\r\nStartupMovies=Save_360\r\nStartupMovies=black";
  return NULL;
}
static int doIni(int parts) {
  Txt t; IniArg a = { parts, 0, 0 }; int r;
  if (!readTxt(iniPath, &t)) { say(L"Aún no existe la configuración del juego: ábrelo una vez y vuelve a instalar para activar el inicio rápido."); return 1; }
  editTxt(&t, iniEdit, &a); r = writeTxt(iniPath, &t); free(t.s); if (!r) say(L"No pude escribir %ls", iniPath); return r;
}

/* ---------- voces ---------- */
/* El paquete debe tener los mismos bancos que el ingles y no estar cortado. Devuelve bancos, 0 si no vale. */
static int banks(const wchar_t *p, DWORD **ids) {
  HANDLE h = CreateFileW(p, GENERIC_READ, FILE_SHARE_READ, 0, OPEN_EXISTING, 0, 0); DWORD hd[4], n, i, r, *e; LARGE_INTEGER z; int ok = 1;
  if (h == INVALID_HANDLE_VALUE) return 0;
  if (!GetFileSizeEx(h, &z) || !ReadFile(h, hd, 16, &r, 0) || r != 16 || hd[3] < 20 || hd[3] > 1 << 20 || (hd[3] - 8) % 12) { CloseHandle(h); return 0; }
  n = (hd[3] - 8) / 12; e = malloc(n * 12); SetFilePointer(h, 8, 0, FILE_BEGIN); if (!ReadFile(h, e, n * 12, &r, 0) || r != n * 12) ok = 0;
  *ids = malloc(n * 4); for (i = 0; ok && i < n; i++) { (*ids)[i] = e[3 * i]; if ((ULONGLONG)e[3 * i + 1] + e[3 * i + 2] > (ULONGLONG)z.QuadPart) ok = 0; }
  free(e); CloseHandle(h); return ok ? (int)n : 0;
}
static int voiceOk(const wchar_t *p) {
  wchar_t en[PATHN]; DWORD *a = 0, *b = 0; int n, m, i, j, hit = 0; join(en, game, L"DevilGame\\CookedPCConsole\\Main_PC_INT.apk");
  n = banks(en, &a); m = banks(p, &b); if (n && m) for (i = 0; i < n; i++) for (j = 0; j < m; j++) if (a[i] == b[j]) { hit++; break; }
  free(a); free(b); return n && hit == n ? n : 0;
}

/* ---------- complemento .asi ---------- */
static const void *res(int id, DWORD *n) { HRSRC r = FindResourceW(0, MAKEINTRESOURCEW(id), RT_RCDATA); *n = SizeofResource(0, r); return LockResource(LoadResource(0, r)); }
static int doAsi(int parts) {
  wchar_t w[PATHN], p[PATHN], m[PATHN], r[PATHN]; DWORD n; const void *d; char ini[900]; join(w, game, L"Binaries\\Win32"); join(m, rootOf(r), L"cargador-nuestro");
  if (!(parts & (P_ES | P_WIDE))) {
    DeleteFileW(join(p, w, L"DmC-21x9-ES.asi")); DeleteFileW(join(p, w, L"DmC-21x9-ES.ini")); DeleteFileW(join(p, w, L"DmC-21x9-ES.log"));
    if (exists(m)) { DeleteFileW(join(p, w, L"dinput8.dll")); DeleteFileW(m); } return 1;
  }
  if (!exists(join(p, w, L"dinput8.dll"))) { d = res(R_LOADER, &n); if (!spit(p, d, n)) { say(L"No pude copiar el cargador (dinput8.dll)"); return 0; } spit(m, "1", 1); say(L"Cargador instalado (Ultimate ASI Loader)."); }
  d = res(R_ASI, &n); if (!spit(join(p, w, L"DmC-21x9-ES.asi"), d, n)) { say(L"No pude copiar el complemento"); return 0; }
  n = sprintf(ini, "[Cinematicas]\r\n; 1 = los videos llenan la pantalla (recorta arriba y abajo). 0 = video entero con barras laterales.\r\nPantallaCompleta = %d\r\n\r\n[Menus]\r\n; 1 = los menus llegan a los bordes de la pantalla (se estiran a lo ancho). 0 = centrados en 16:9.\r\nPantallaCompleta = %d\r\n; No estirar los menus cuyo nombre contenga alguna de estas palabras.\r\nExcepto = hud\r\n\r\n[Idioma]\r\n; ESN = voces en espanol. Vacio = las del idioma de Steam.\r\nVoces = %s\r\n", !!(parts & P_WIDE), !!(parts & P_WIDE), parts & P_ES ? "ESN" : "");
  return spit(join(p, w, L"DmC-21x9-ES.ini"), ini, n);
}

/* ---------- comprobar ---------- */
static int valid(const wchar_t *g) { wchar_t p[PATHN]; return exists(join(p, g, L"Binaries\\Win32\\DMC-DevilMayCry.exe")) && exists(join(p, g, L"DevilGame\\Localization")); }
static void findGame(void) {
  wchar_t st[PATHN] = L"", p[PATHN]; DWORD z = sizeof st; Txt t; if (game[0]) return;
  RegGetValueW(HKEY_CURRENT_USER, L"Software\\Valve\\Steam", L"SteamPath", RRF_RT_REG_SZ, 0, st, &z); if (!st[0]) return;
  for (wchar_t *c = st; *c; c++) if (*c == L'/') *c = L'\\';
  if (valid(join(p, st, L"steamapps\\common\\DmC Devil May Cry"))) { wcscpy(game, p); return; }
  if (readTxt(join(p, st, L"steamapps\\libraryfolders.vdf"), &t)) {
    wchar_t *q = t.s; while ((q = wcsstr(q, L"\"path\""))) { wchar_t l[PATHN]; int n = 0; q += 6; q = wcschr(q, L'"'); if (!q) break; q++; while (*q && *q != L'"' && n < PATHN - 60) { if (*q == L'\\' && q[1] == L'\\') q++; l[n++] = *q++; } l[n] = 0; if (valid(join(p, l, L"steamapps\\common\\DmC Devil May Cry"))) { wcscpy(game, p); break; } }
    free(t.s);
  }
}
static int patchedParts(void) {
  wchar_t p[PATHN], r[PATHN]; DWORD n; BYTE *b = slurp(join(p, rootOf(r), L"partes"), &n); int v = b ? atoi((char *)b) : -1; free(b); return v;
}
/* Devuelve 0 si no se puede instalar. Llena el resumen de la ventana. */
static int check(int print) {
  wchar_t p[PATHN], h[65] = L"", s[2400] = L"", v[80]; int n, was; FILE *f;
  static const struct { DWORD off; BYTE b[5]; int n; } SIG[] = { { 0x1950c4, { 0x76, 0x64 }, 2 }, { 0x195126, { 0xD1, 0xEB }, 2 }, { 0x195336, { 0x79, 0x06 }, 2 }, { 0xb5e75, { 0xE8 }, 1 }, { 0xe8070, { 0x8B, 0x44, 0x24, 0x04, 0x50 }, 5 }, { 0xa3db12, { 0xE8 }, 1 }, { 0x187dfc, { 0xE8 }, 1 } };
  int sig = 1, i, ok = 1;
  if (!game[0] || !valid(game)) { wcscpy(s, L"✕  No encontré el juego. Elige la carpeta «DmC Devil May Cry»."); ok = 0; }
  else {
    join(p, game, L"Binaries\\Win32\\DMC-DevilMayCry.exe"); sha256(p, h); f = _wfopen(p, L"rb");
    for (i = 0; f && i < 7; i++) { BYTE b[5]; fseek(f, SIG[i].off, SEEK_SET); if (fread(b, 1, SIG[i].n, f) != (size_t)SIG[i].n || memcmp(b, SIG[i].b, SIG[i].n)) sig = 0; } if (f) fclose(f); else sig = 0;
    if (!_wcsicmp(h, EXE_SHA)) wcscat(s, L"✓  Versión del juego: Steam 1.0.8916.2, compatible\r\n");
    else if (sig) wcscat(s, L"✓  Versión distinta, pero compatible con el parche\r\n");
    else { wcscat(s, L"!  Versión desconocida: se aplican textos y botones; las voces y el 21:9 quizá no\r\n"); }
    join(p, game, L"DevilGame\\CookedPCConsole\\Main_PC_ESN.apk"); n = voiceOk(p);
    if (n) { swprintf(v, 80, L"✓  Voces en español: completas (%d bancos)\r\n", n); wcscat(s, v); }
    else if (voiceSrc[0]) wcscat(s, L"✓  Voces en español: se copiarán del archivo que elegiste\r\n");
    else wcscat(s, exists(p) ? L"!  Voces en español: el archivo está dañado. Elige otro con «Buscar voces…»\r\n" : L"!  Tu juego no trae las voces en español. Elígelas con «Buscar voces…»\r\n");
    wcscat(s, exists(join(p, game, L"Binaries\\Win32\\DMC-DevilMayCry_ARFix.asi")) ? L"✓  Pantalla ancha: activada en el juego\r\n" : L"!  Para jugar en 21:9 instala además Any Aspect Ratio (ver la página)\r\n");
    was = patchedParts(); wcscat(s, was > 0 ? L"✓  El parche ya está instalado: puedes cambiar opciones y volver a instalar" : L"✓  Listo para instalar");
  }
  if (hState) SetWindowTextW(hState, s); if (print) say(L"%ls", s); return ok;
}

/* ---------- instalar y restaurar ---------- */
static int install(int parts) {
  wchar_t p[PATHN], r[PATHN]; char b[8]; int files = 0;
  if (!check(0)) { say(L"Falta la carpeta del juego."); return 0; }
  if (running()) { say(L"DmC está abierto. Ciérralo y vuelve a intentarlo."); return 0; }
  if (parts & P_ES) {
    join(p, game, L"DevilGame\\CookedPCConsole\\Main_PC_ESN.apk");
    if (!voiceOk(p)) {
      if (!voiceSrc[0]) { say(L"Tu juego no trae las voces en español completas. Elígelas con «Buscar voces…»."); return 0; }
      if (!voiceOk(voiceSrc)) { say(L"Ese archivo de voces no es de esta versión del juego o está cortado."); return 0; }
      say(L"Copiando voces…"); if (!CopyFileW(voiceSrc, p, FALSE) || !voiceOk(p)) { say(L"No pude copiar las voces (¿queda espacio?)."); return 0; }
    }
  }
  SHCreateDirectoryExW(NULL, rootOf(r), NULL);
  if (!eachLoc(parts, &files) || !doIni(parts) || !doAsi(parts)) { say(L"No se completó. Pulsa «Volver al original» o inténtalo de nuevo."); return 0; }
  spit(join(p, r, L"partes"), b, sprintf(b, "%d", parts));
  DeleteFileW(join(p, game, L"_botones-dualsense.json"));
  say(L"Listo: %d archivos de texto actualizados.", files);
  if (parts & P_ES) say(L"  Voces y textos en español de España."); if (parts & P_WIDE) say(L"  Vídeos y menús a pantalla completa.");
  if (parts & P_DS) say(L"  Botones de DualSense."); if (parts & P_FAST) say(L"  Inicio directo al menú.");
  say(L"Si Steam se queda en «Sincronizando la nube», apaga Steam Cloud en Propiedades > General."); check(0); return 1;
}
static int restoreDir(const wchar_t *base, const wchar_t *sub, int *n) {
  wchar_t pat[PATHN], rel[PATHN], from[PATHN], to[PATHN]; WIN32_FIND_DATAW f; HANDLE h; int ok = 1;
  _snwprintf(pat, PATHN - 1, L"%ls\\%ls*", base, sub); h = FindFirstFileW(pat, &f); if (h == INVALID_HANDLE_VALUE) return 1;
  do { if (f.cFileName[0] == L'.' ) continue; _snwprintf(rel, PATHN - 1, L"%ls%ls", sub, f.cFileName);
    if (f.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) { wcscat(rel, L"\\"); ok &= restoreDir(base, rel, n); }
    else { join(from, base, rel); _snwprintf(to, PATHN - 1, L"%ls\\DevilGame\\%ls", game, rel); if (CopyFileW(from, to, FALSE)) (*n)++; else { say(L"No pude devolver %ls", rel); ok = 0; } }
  } while (FindNextFileW(h, &f)); FindClose(h); return ok;
}
static void rmTree(const wchar_t *d) { wchar_t p[PATHN + 2]; SHFILEOPSTRUCTW o = { 0 }; memset(p, 0, sizeof p); wcsncpy(p, d, PATHN - 1); o.wFunc = FO_DELETE; o.pFrom = p; o.fFlags = FOF_NO_UI; SHFileOperationW(&o); }
static int restore(void) {
  wchar_t r[PATHN], b[PATHN]; int n = 0;
  if (!check(0)) { say(L"Falta la carpeta del juego."); return 0; }
  if (running()) { say(L"DmC está abierto. Ciérralo y vuelve a intentarlo."); return 0; }
  if (!exists(join(b, rootOf(r), L"originales"))) { say(L"No hay nada que restaurar: este instalador no ha cambiado el juego."); return 0; }
  if (!restoreDir(b, L"", &n) || !doIni(0) || !doAsi(0)) { say(L"No se completó; los originales siguen guardados en _parche-dmc."); return 0; }
  rmTree(r); say(L"Listo: %d archivos originales devueltos.", n); check(0); return 1;
}

/* ---------- ventana ---------- */
static int dpi = 96;
#define S(x) MulDiv(x, dpi, 96)
static HWND mk(const wchar_t *cls, const wchar_t *t, DWORD st, int x, int y, int w, int h, int id) { HWND c = CreateWindowExW(0, cls, t, WS_CHILD | WS_VISIBLE | st, S(x), S(y), S(w), S(h), hMain, (HMENU)(INT_PTR)id, GetModuleHandleW(0), 0); SendMessageW(c, WM_SETFONT, (WPARAM)fUi, 0); return c; }
static int parts(void) { int i, v = 0; for (i = 0; i < 4; i++) if (SendMessageW(hChk[i], BM_GETCHECK, 0, 0) == BST_CHECKED) v |= 1 << i; return v; }
static void refresh(void) { SetWindowTextW(hPath, game[0] ? game : L"(sin elegir)"); SetCursor(LoadCursor(0, IDC_WAIT)); EnableWindow(hGo, check(0)); SetCursor(LoadCursor(0, IDC_ARROW)); }
static LRESULT CALLBACK proc(HWND w, UINT m, WPARAM a, LPARAM l) {
  if (m == WM_CREATE) {
    static const wchar_t *C[] = { L"Español de España: voces, textos y subtítulos", L"21:9: vídeos y menús hasta los bordes", L"Botones de DualSense", L"Inicio directo al menú, sin vídeos de logotipos" }; int i, was; hMain = w;
    SendMessageW(mk(L"STATIC", L"Parche para DmC Devil May Cry", 0, 24, 18, 560, 34, 0), WM_SETFONT, (WPARAM)fTitle, 0);
    hPath = mk(L"STATIC", L"", SS_PATHELLIPSIS | SS_NOPREFIX, 24, 58, 440, 20, 0); hPick = mk(L"BUTTON", L"Cambiar carpeta…", WS_TABSTOP, 470, 52, 130, 30, 10);
    hState = mk(L"STATIC", L"", SS_NOPREFIX, 24, 92, 576, 96, 0);
    for (i = 0; i < 4; i++) { hChk[i] = mk(L"BUTTON", C[i], BS_AUTOCHECKBOX | WS_TABSTOP, 24, 200 + 28 * i, 576, 24, 20 + i); SendMessageW(hChk[i], BM_SETCHECK, BST_CHECKED, 0); }
    hGo = mk(L"BUTTON", L"Instalar", BS_DEFPUSHBUTTON | WS_TABSTOP, 24, 324, 150, 38, 1); hVoice = mk(L"BUTTON", L"Buscar voces…", WS_TABSTOP, 184, 324, 140, 38, 11); hUndo = mk(L"BUTTON", L"Volver al original", WS_TABSTOP, 334, 324, 150, 38, 12);
    hLog = mk(L"EDIT", L"", WS_BORDER | WS_VSCROLL | ES_MULTILINE | ES_READONLY | ES_AUTOVSCROLL, 24, 378, 576, 130, 0); SendMessageW(hLog, WM_SETFONT, (WPARAM)fSmall, 0);
    findGame(); refresh(); was = game[0] ? patchedParts() : -1; if (was >= 0) for (i = 0; i < 4; i++) SendMessageW(hChk[i], BM_SETCHECK, was >> i & 1 ? BST_CHECKED : BST_UNCHECKED, 0);
    say(L"No incluye archivos del juego: usa los de tu copia. Los originales se guardan antes de cambiar nada."); return 0;
  }
  if (m == WM_COMMAND) switch (LOWORD(a)) {
    case 1: case 12: EnableWindow(hGo, 0); EnableWindow(hUndo, 0); SetCursor(LoadCursor(0, IDC_WAIT)); if (LOWORD(a) == 1) { if (parts()) install(parts()); else say(L"Marca al menos una opción."); } else if (MessageBoxW(w, L"¿Quitar el parche y devolver los archivos originales?", L"Volver al original", MB_YESNO | MB_ICONQUESTION) == IDYES) restore(); EnableWindow(hGo, 1); EnableWindow(hUndo, 1); SetCursor(LoadCursor(0, IDC_ARROW)); break;
    case 10: { BROWSEINFOW b = { 0 }; wchar_t p[PATHN]; LPITEMIDLIST i; b.hwndOwner = w; b.lpszTitle = L"Elige la carpeta «DmC Devil May Cry»"; b.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE; i = SHBrowseForFolderW(&b); if (i) { if (SHGetPathFromIDListW(i, p)) { if (valid(p)) wcscpy(game, p); else say(L"Esa carpeta no es la del juego."); refresh(); } CoTaskMemFree(i); } break; }
    case 11: { OPENFILENAMEW o = { sizeof o }; wchar_t p[PATHN] = L""; o.hwndOwner = w; o.lpstrFilter = L"Voces en español (Main_PC_ESN.apk)\0*ESN*.apk\0Todos los .apk del juego\0*.apk\0"; o.lpstrFile = p; o.nMaxFile = PATHN; o.Flags = OFN_FILEMUSTEXIST | OFN_NOCHANGEDIR; if (GetOpenFileNameW(&o)) { if (game[0] && voiceOk(p)) { wcscpy(voiceSrc, p); say(L"Voces elegidas: %ls", p); } else say(L"Ese archivo no contiene las voces completas de esta versión del juego."); refresh(); } break; }
  }
  if (m == WM_DESTROY) { PostQuitMessage(0); return 0; }
  return DefWindowProcW(w, m, a, l);
}
int WINAPI wWinMain(HINSTANCE h, HINSTANCE x, LPWSTR c, int show) {
  int n, i, act = 0, pr = P_ALL; wchar_t **v = CommandLineToArgvW(GetCommandLineW(), &n); wchar_t doc[PATHN] = L""; MSG m; WNDCLASSW k = { 0 }; HDC dc; RECT r; (void)x; (void)c;
  SHGetFolderPathW(0, CSIDL_PERSONAL, 0, 0, doc); join(iniPath, doc, L"My Games\\UnrealEngine3\\DevilGame\\Config\\DevilEngine.ini");
  for (i = 1; i < n; i++) {
    if (!wcscmp(v[i], L"/instalar")) act = 1; else if (!wcscmp(v[i], L"/restaurar")) act = 2; else if (!wcscmp(v[i], L"/comprobar")) act = 3;
    else if (i + 1 < n && !wcscmp(v[i], L"/juego")) wcsncpy(game, v[++i], PATHN - 1); else if (i + 1 < n && !wcscmp(v[i], L"/ini")) wcsncpy(iniPath, v[++i], PATHN - 1);
    else if (i + 1 < n && !wcscmp(v[i], L"/voces")) wcsncpy(voiceSrc, v[++i], PATHN - 1); else if (i + 1 < n && !wcscmp(v[i], L"/registro")) wcsncpy(logFile, v[++i], PATHN - 1);
    else if (i + 1 < n && !wcscmp(v[i], L"/sin")) { i++; pr &= ~(!wcscmp(v[i], L"es") ? P_ES : !wcscmp(v[i], L"ancho") ? P_WIDE : !wcscmp(v[i], L"ds") ? P_DS : !wcscmp(v[i], L"rapido") ? P_FAST : 0); }
  }
  if (act) { findGame(); return !(act == 1 ? install(pr) : act == 2 ? restore() : check(1)); }
  CoInitializeEx(0, COINIT_APARTMENTTHREADED); InitCommonControls(); dc = GetDC(0); dpi = GetDeviceCaps(dc, LOGPIXELSX); ReleaseDC(0, dc);
  fUi = CreateFontW(-S(14), 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, L"Segoe UI"); fTitle = CreateFontW(-S(23), 0, 0, 0, 600, 0, 0, 0, 1, 0, 0, 5, 0, L"Segoe UI"); fSmall = CreateFontW(-S(13), 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, L"Segoe UI");
  k.lpfnWndProc = proc; k.hInstance = h; k.hCursor = LoadCursor(0, IDC_ARROW); k.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1); k.lpszClassName = L"ParcheDmC"; k.hIcon = LoadIconW(h, MAKEINTRESOURCEW(1)); RegisterClassW(&k);
  r.left = r.top = 0; r.right = S(624); r.bottom = S(528); AdjustWindowRect(&r, WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX, 0);
  hMain = CreateWindowExW(WS_EX_CONTROLPARENT, L"ParcheDmC", L"Parche DmC", WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX, CW_USEDEFAULT, CW_USEDEFAULT, r.right - r.left, r.bottom - r.top, 0, 0, h, 0); ShowWindow(hMain, show); UpdateWindow(hMain);
  while (GetMessageW(&m, 0, 0, 0) > 0) if (!IsDialogMessageW(hMain, &m)) { TranslateMessage(&m); DispatchMessageW(&m); }
  return 0;
}
