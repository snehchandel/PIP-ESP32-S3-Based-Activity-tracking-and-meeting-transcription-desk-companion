/* Logical framebuffer -> ST7305 panel RAM image (pure C99, shared by the device driver and the C tests). */
#ifndef RLCD_CONVERT_H
#define RLCD_CONVERT_H

#include "rlcd_fb.h"

/* Landscape mapping (verified against the vendor LUT): logical (x, y) -> inv_y = 299 - y;
 * index = (x / 2) * 75 + inv_y / 4; bit = 7 - ((inv_y % 4) * 2 + x % 2); panel bit 1 = white.
 * Writes RLCD_FB_BYTES (15000) bytes. */
void rlcd_panel_convert(const rlcd_fb_t *fb, uint8_t *panel);

#endif
