/* Framebuffer -> panel RAM, a byte at a time. One panel byte holds a 2 x 4 block (2 columns, 4 rows); one
 * framebuffer byte holds 8 columns of one row. So 4 framebuffer bytes (the same 8 columns in 4 rows) give 4
 * panel bytes: pair p of each row byte is 2 bits, and the 4 rows' pairs are stacked into one byte. The panel
 * is white = 1, so the result is inverted. ~15 k byte operations instead of 120 k pixel tests. */
#include "rlcd_convert.h"

#define PANEL_COL (RLCD_H / 4) /* 75 panel bytes per column pair */

void rlcd_panel_convert(const rlcd_fb_t *fb, uint8_t *panel)
{
    for (int by = 0; by < PANEL_COL; by++) {
        /* ly = 0..3 -> logical rows 299 - 4 by - ly */
        const uint8_t *r0 = &fb->px[(RLCD_H - 1 - by * 4) * RLCD_STRIDE];
        const uint8_t *r1 = r0 - RLCD_STRIDE, *r2 = r1 - RLCD_STRIDE, *r3 = r2 - RLCD_STRIDE;
        uint8_t *out = panel + by;
        for (int xb = 0; xb < RLCD_STRIDE; xb++) {
            unsigned a = r0[xb], b = r1[xb], c = r2[xb], d = r3[xb];
            for (int p = 0; p < 4; p++) {
                int s = 6 - 2 * p;
                unsigned v = ((a >> s) & 3u) << 6 | ((b >> s) & 3u) << 4 | ((c >> s) & 3u) << 2 | ((d >> s) & 3u);
                out[(xb * 4 + p) * PANEL_COL] = (uint8_t)~v;
            }
        }
    }
}
