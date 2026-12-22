/*
 * DmC Devil May Cry (PC, Steam): cinemáticas a pantalla completa en monitores ultrapanorámicos y arranque en español.
 * Complemento .asi para Ultimate ASI Loader. Solo cambia bytes en memoria: no modifica ningún archivo del juego.
 * Licencia MIT.
 */
#include <windows.h>
#include <stdio.h>
#include <wchar.h>
#include <string.h>

static wchar_t dir[MAX_PATH];
static FILE *logf_;
static void say(const char *f, ...) { va_list a; if (!logf_) return; va_start(a, f); vfprintf(logf_, f, a); va_end(a); fputc('\n', logf_); fflush(logf_); }

typedef struct { DWORD rva; BYTE n, old[2], neu[2]; const char *what; } Patch;
/* Dibujo del vídeo Bink a pantalla completa. El juego encaja el vídeo entero (barras laterales en 21:9);
   así ocupa todo el ancho y recorta lo que sobra arriba y abajo. En 16:9 no cambia nada. */
static const Patch P[] = {
  { 0x195cc4, 2, { 0x76, 0x64 }, { 0x90, 0x90 }, "ajustar siempre al ancho" },
  { 0x195d26, 2, { 0xD1, 0xEB }, { 0xD1, 0xFB }, "margen vertical con signo" },
  { 0x195f36, 2, { 0x79, 0x06 }, { 0xEB, 0x06 }, "margen negativo sin convertir" },
};

static void movies(void) {
  BYTE *base = (BYTE *)GetModuleHandleW(NULL); size_t i, n = sizeof P / sizeof *P;
  IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(base + ((IMAGE_DOS_HEADER *)base)->e_lfanew);
  if (nt->OptionalHeader.SizeOfImage < 0x200000) { say("ejecutable no reconocido"); return; }
  for (i = 0; i < n; i++) if (memcmp(base + P[i].rva, P[i].old, P[i].n)) { say("Cinematicas: version del juego no reconocida, sin cambios"); return; }
  for (i = 0; i < n; i++) {
    DWORD o; BYTE *p = base + P[i].rva;
    if (!VirtualProtect(p, P[i].n, PAGE_EXECUTE_READWRITE, &o)) { say("VirtualProtect: %lu", GetLastError()); return; }
    memcpy(p, P[i].neu, P[i].n); VirtualProtect(p, P[i].n, o, &o);
    FlushInstructionCache(GetCurrentProcess(), p, P[i].n);
    say("Cinematicas: %s", P[i].what);
  }
}

/* ---- Menús (Scaleform) ----
   El juego los encaja en 16:9 (showAll). En pantallas más anchas se pasan a exactFit para que lleguen a los bordes.
   Los que están en la lista de excepciones (HUD, marcadores) se quedan como estaban. */
typedef void (__attribute__((thiscall)) *SetViewport)(BYTE *root, int *vp);
static SetViewport origVp;
static char skip_[512];
static int ok(const void *p, SIZE_T n) {
  MEMORY_BASIC_INFORMATION m;
  if ((DWORD)p < 0x10000 || !VirtualQuery(p, &m, sizeof m) || m.State != MEM_COMMIT || (m.Protect & (PAGE_NOACCESS | PAGE_GUARD))) return 0;
  return (BYTE *)p + n <= (BYTE *)m.BaseAddress + m.RegionSize;
}
static BYTE *at(BYTE *p, DWORD off) { return p && ok(p + off, 4) ? *(BYTE **)(p + off) : NULL; }
/* Nombre del archivo del menú: cadena guardada en los datos de carga de la película. */
static int name_of(BYTE *root, char *out, int max) {
  BYTE *d = at(at(at(at(root, 0x34), 0x1c), 0xc), 0x20); int o, k;
  if (!d || !ok(d, 0x90)) return 0;
  for (o = 0; o < 0x90; o += 4) {
    BYTE *g = (BYTE *)(*(DWORD *)(d + o) & ~3u);
    for (k = 0; k <= 12; k += 4) {
      const char *c = (const char *)g + k; int n = 0;
      if (!ok(c, 260)) break;
      while (n < 255 && c[n] >= 32 && c[n] < 127) n++;
      if (n > 5 && !c[n] && (strchr(c, '/') || strstr(c, ".swf") || strstr(c, ".gfx"))) { lstrcpynA(out, c, max); CharLowerA(out); return 1; }
    }
  }
  return 0;
}
static int excluded(const char *n) {
  char t[512], *p; lstrcpynA(t, skip_, sizeof t);
  for (p = strtok(t, ", "); p; p = strtok(NULL, ", ")) if (strstr(n, p)) return 1;
  return 0;
}
static struct { BYTE *root, *def; int wide; } seen[64]; static int nseen;
static void __attribute__((thiscall)) hookVp(BYTE *root, int *vp) {
  int i, *mode = (int *)(root + 0x88); BYTE *def = *(BYTE **)(root + 0x34);
  for (i = 0; i < 64; i++) if (seen[i].root == root && seen[i].def == def) break;
  if (i == 64) {
    char n[260] = "(sin nombre)"; int named = name_of(root, n, sizeof n);
    i = nseen++ % 64; seen[i].root = root; seen[i].def = def; seen[i].wide = named && !excluded(n);
    say("Menu: %s modo %d vista %dx%d %s", n, *mode, vp[4], vp[5], seen[i].wide ? "-> ancho" : "igual");
  }
  /* GViewport: BufferWidth, BufferHeight, Left, Top, Width, Height */
  if (*mode == 1 && seen[i].wide && vp[5] > 0 && vp[4] * 9 > vp[5] * 16 + 90) *mode = 2;
  origVp(root, vp);
}
static void menus(void) {
  BYTE *base = (BYTE *)GetModuleHandleW(NULL); DWORD o, *slot = (DWORD *)(base + 0x23a7a00 + 0x64);
  if (*slot != (DWORD)(base + 0x1bc41f0)) { say("Menus: version del juego no reconocida, sin cambios"); return; }
  origVp = (SetViewport)*slot;
  if (!VirtualProtect(slot, 4, PAGE_READWRITE, &o)) return;
  *slot = (DWORD)hookVp; VirtualProtect(slot, 4, o, &o); say("Menus: activado");
}

/* Steam impone su idioma justo después de arrancar (SetLanguage). Se anula para que valga el de este archivo. */
static int keep_language(void) {
  static const BYTE old[5] = { 0x8B, 0x44, 0x24, 0x04, 0x50 }; DWORD o;
  BYTE *p = (BYTE *)GetModuleHandleW(NULL) + 0xe8c70;
  if (memcmp(p, old, sizeof old)) { say("Idioma: version del juego no reconocida, sin cambios"); return 0; }
  if (!VirtualProtect(p, 1, PAGE_EXECUTE_READWRITE, &o)) return 0;
  *p = 0xC3; VirtualProtect(p, 1, o, &o); FlushInstructionCache(GetCurrentProcess(), p, 1);
  return 1;
}

/* Añade -LANGUAGE=xxx (con guion: sin él, el motor lo toma por el nombre de un mapa) a la línea de comandos antes de que arranque el motor (Unreal Engine 3 la lee al iniciar). */
typedef struct { USHORT Length, MaximumLength; PWSTR Buffer; } USTR;
static void language(const wchar_t *lang) {
  static wchar_t w[4096]; static char a[4096];
  BYTE *peb = (BYTE *)__readfsdword(0x30), *params = *(BYTE **)(peb + 0x10);
  USTR *cmd = (USTR *)(params + 0x40);
  if (!cmd->Buffer || cmd->Length > 7000) return;
  if (wcsstr(cmd->Buffer, L"LANGUAGE=")) { say("Idioma: ya viene en los parametros"); return; }
  _snwprintf(w, 4095, L"%ls -LANGUAGE=%ls", cmd->Buffer, lang);
  WideCharToMultiByte(CP_ACP, 0, w, -1, a, sizeof a, NULL, NULL);
  /* GetCommandLineW devuelve un puntero guardado en kernelbase: se escribe en el propio búfer si cabe. */
  { wchar_t *live = GetCommandLineW(); size_t need = (wcslen(w) + 1) * 2; char *liveA = GetCommandLineA(); MEMORY_BASIC_INFORMATION m;
    if (VirtualQuery(live, &m, sizeof m) && need <= cmd->MaximumLength) { memcpy(live, w, need); cmd->Length = (USHORT)(need - 2); say("Idioma: %ls (en el sitio)", lang); }
    else {
      /* No cabe: se cambian los punteros guardados que devuelven GetCommandLineW/A. */
      HMODULE k = GetModuleHandleW(L"kernelbase.dll"); int c = 0; BYTE *b = (BYTE *)k;
      IMAGE_NT_HEADERS *nt = (IMAGE_NT_HEADERS *)(b + ((IMAGE_DOS_HEADER *)b)->e_lfanew); IMAGE_SECTION_HEADER *s = IMAGE_FIRST_SECTION(nt); int i;
      for (i = 0; i < nt->FileHeader.NumberOfSections; i++) {
        DWORD o, *p, *e; if (!(s[i].Characteristics & IMAGE_SCN_MEM_WRITE)) continue;
        p = (DWORD *)(b + s[i].VirtualAddress); e = p + s[i].Misc.VirtualSize / 4;
        (void)o;
        for (; p < e; p++) { if (*p == (DWORD)live) { *p = (DWORD)w; c++; } else if (*p == (DWORD)liveA) { *p = (DWORD)a; c++; } }
      }
      cmd->Buffer = w; cmd->Length = (USHORT)(need - 2); cmd->MaximumLength = sizeof w;
      say("Idioma: %ls (%d punteros)", lang, c);
    }
  }
}

BOOL WINAPI DllMain(HINSTANCE h, DWORD why, LPVOID r) {
  (void)r;
  if (why == DLL_PROCESS_ATTACH) {
    wchar_t ini[MAX_PATH], lg[MAX_PATH], lang[16]; wchar_t *s;
    DisableThreadLibraryCalls(h);
    GetModuleFileNameW(h, dir, MAX_PATH); s = wcsrchr(dir, L'.'); if (s) *s = 0;
    _snwprintf(ini, MAX_PATH, L"%ls.ini", dir); _snwprintf(lg, MAX_PATH, L"%ls.log", dir);
    logf_ = _wfopen(lg, L"w"); say("DmC 21:9 y espanol 1.0");
    if (GetPrivateProfileIntW(L"Cinematicas", L"PantallaCompleta", 1, ini)) movies();
    { wchar_t x[512]; GetPrivateProfileStringW(L"Menus", L"Excepto", L"hud", x, 512, ini); WideCharToMultiByte(CP_ACP, 0, x, -1, skip_, sizeof skip_, NULL, NULL); CharLowerA(skip_); }
    if (GetPrivateProfileIntW(L"Menus", L"PantallaCompleta", 1, ini)) menus();
    GetPrivateProfileStringW(L"Idioma", L"Codigo", L"ESN", lang, 16, ini);
    if (lang[0] && keep_language()) language(lang);
  }
  return TRUE;
}
