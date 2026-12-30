/* Sustituye a zyphra-textnorm, que necesita Rust. Devuelve el texto tal cual: `vs` ya lo envía en palabras. */
#include <stdlib.h>
#include <string.h>
#include "zyphra_textnorm.h"

struct zyphra_textnorm { int unused; };

static char *copy(const char *text, size_t n) {
  char *out = (char *)malloc(n + 1);
  if (!out) abort();
  for (size_t i = 0; i < n; i++)
    out[i] = (text[i] == '\n' || text[i] == '\r' || text[i] == '\t') ? ' ' : text[i];
  out[n] = 0;
  return out;
}

zyphra_textnorm *zyphra_textnorm_new(const char *t, size_t n) {
  (void)t; (void)n;
  return (zyphra_textnorm *)calloc(1, sizeof(struct zyphra_textnorm));
}
zyphra_textnorm *zyphra_textnorm_new_prepass(const char *t, size_t n) { return zyphra_textnorm_new(t, n); }
zyphra_textnorm *zyphra_textnorm_new_parity(const char *t, size_t n) { return zyphra_textnorm_new(t, n); }
void zyphra_textnorm_delete(zyphra_textnorm *tn) { free(tn); }
char *zyphra_textnorm_normalize(const zyphra_textnorm *tn, const char *t, size_t n, const char *l, size_t ln) {
  (void)tn; (void)l; (void)ln;
  return copy(t, n);
}
char *zyphra_textnorm_collapse_line_breaks(const char *t, size_t n) { return copy(t, n); }
int zyphra_textnorm_supported(const char *l, size_t n) { (void)l; (void)n; return 0; }
void zyphra_textnorm_free(char *s) { free(s); }
