#include "ui_draw.h"

#include <math.h>
#include <string.h>

static int clampi(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }

void fb_clear(rlcd_fb_t *fb, ink_t ink) { memset(fb->px, ink == INK_BLACK ? 0xFF : 0x00, RLCD_FB_BYTES); }

static int clip_x0 = 0, clip_y0 = 0, clip_x1 = RLCD_W, clip_y1 = RLCD_H;

void fb_clip(int x, int y, int w, int h)
{
    clip_x0 = clampi(x, 0, RLCD_W);
    clip_y0 = clampi(y, 0, RLCD_H);
    clip_x1 = clampi(x + w, 0, RLCD_W);
    clip_y1 = clampi(y + h, 0, RLCD_H);
}

void fb_clip_reset(void) { fb_clip(0, 0, RLCD_W, RLCD_H); }

void fb_set(rlcd_fb_t *fb, int x, int y, ink_t ink)
{
    if (x < clip_x0 || y < clip_y0 || x >= clip_x1 || y >= clip_y1) {
        return;
    }
    uint8_t *b = &fb->px[y * RLCD_STRIDE + (x >> 3)];
    uint8_t m = (uint8_t)(0x80u >> (x & 7));
    if (ink == INK_BLACK) {
        *b = (uint8_t)(*b | m);
    } else {
        *b = (uint8_t)(*b & (uint8_t)~m);
    }
}

int fb_get(const rlcd_fb_t *fb, int x, int y)
{
    if (x < 0 || y < 0 || x >= RLCD_W || y >= RLCD_H) {
        return 0;
    }
    return (fb->px[y * RLCD_STRIDE + (x >> 3)] >> (7 - (x & 7))) & 1;
}

/* Horizontal run of pixels, written a byte at a time: every filled shape is drawn as rows of these. */
void fb_span(rlcd_fb_t *fb, int x0, int x1, int y, ink_t ink)
{
    if (y < clip_y0 || y >= clip_y1) {
        return;
    }
    x0 = x0 < clip_x0 ? clip_x0 : x0;
    x1 = x1 >= clip_x1 ? clip_x1 - 1 : x1;
    if (x0 > x1) {
        return;
    }
    uint8_t *row = &fb->px[y * RLCD_STRIDE];
    int b0 = x0 >> 3, b1 = x1 >> 3;
    uint8_t m0 = (uint8_t)(0xFFu >> (x0 & 7)), m1 = (uint8_t)(0xFFu << (7 - (x1 & 7)));
    if (b0 == b1) {
        m0 = (uint8_t)(m0 & m1);
    }
    if (ink == INK_BLACK) {
        row[b0] = (uint8_t)(row[b0] | m0);
        if (b1 > b0) {
            if (b1 > b0 + 1) {
                memset(row + b0 + 1, 0xFF, (size_t)(b1 - b0 - 1));
            }
            row[b1] = (uint8_t)(row[b1] | m1);
        }
    } else {
        row[b0] = (uint8_t)(row[b0] & (uint8_t)~m0);
        if (b1 > b0) {
            if (b1 > b0 + 1) {
                memset(row + b0 + 1, 0x00, (size_t)(b1 - b0 - 1));
            }
            row[b1] = (uint8_t)(row[b1] & (uint8_t)~m1);
        }
    }
}

void fb_fill_rect(rlcd_fb_t *fb, int x, int y, int w, int h, ink_t ink)
{
    if (w <= 0) {
        return;
    }
    int y0 = clampi(y, clip_y0, clip_y1), y1 = clampi(y + h, clip_y0, clip_y1);
    for (int yy = y0; yy < y1; yy++) {
        fb_span(fb, x, x + w - 1, yy, ink);
    }
}

void fb_hline(rlcd_fb_t *fb, int x, int y, int w, int thick, ink_t ink) { fb_fill_rect(fb, x, y, w, thick, ink); }
void fb_vline(rlcd_fb_t *fb, int x, int y, int h, int thick, ink_t ink) { fb_fill_rect(fb, x, y, thick, h, ink); }

void fb_rect(rlcd_fb_t *fb, int x, int y, int w, int h, int t, ink_t ink)
{
    fb_fill_rect(fb, x, y, w, t, ink);
    fb_fill_rect(fb, x, y + h - t, w, t, ink);
    fb_fill_rect(fb, x, y, t, h, ink);
    fb_fill_rect(fb, x + w - t, y, t, h, ink);
}

/* inside test for a rounded rectangle, using integer squared distance to corner centres */
static int in_rrect(int px, int py, int x, int y, int w, int h, int r)
{
    if (px < x || py < y || px >= x + w || py >= y + h) {
        return 0;
    }
    int cx = px < x + r ? x + r : (px >= x + w - r ? x + w - r - 1 : px);
    int cy = py < y + r ? y + r : (py >= y + h - r ? y + h - r - 1 : py);
    int dx = px - cx, dy = py - cy;
    return dx * dx + dy * dy <= r * r;
}

/* the run of row py inside a rounded rect (rows of a rounded rect are convex); false when the row misses it */
static bool rrect_run(int py, int x, int y, int w, int h, int r, int *a, int *b)
{
    if (py < y || py >= y + h || w <= 0) {
        return false;
    }
    int l = x, rr = x + w - 1;
    while (l <= rr && !in_rrect(l, py, x, y, w, h, r)) {
        l++;
    }
    if (l > rr) {
        return false;
    }
    while (!in_rrect(rr, py, x, y, w, h, r)) {
        rr--;
    }
    *a = l;
    *b = rr;
    return true;
}

void fb_fill_rrect(rlcd_fb_t *fb, int x, int y, int w, int h, int r, ink_t ink)
{
    int y0 = clampi(y, clip_y0, clip_y1), y1 = clampi(y + h, clip_y0, clip_y1);
    for (int yy = y0; yy < y1; yy++) {
        int a, b;
        if (rrect_run(yy, x, y, w, h, r, &a, &b)) {
            fb_span(fb, a, b, yy, ink);
        }
    }
}

void fb_rrect(rlcd_fb_t *fb, int x, int y, int w, int h, int r, int t, ink_t ink)
{
    int ri = r - t < 0 ? 0 : r - t;
    int y0 = clampi(y, clip_y0, clip_y1), y1 = clampi(y + h, clip_y0, clip_y1);
    for (int yy = y0; yy < y1; yy++) {
        int a, b, c, d;
        if (!rrect_run(yy, x, y, w, h, r, &a, &b)) {
            continue;
        }
        if (!rrect_run(yy, x + t, y + t, w - 2 * t, h - 2 * t, ri, &c, &d)) {
            fb_span(fb, a, b, yy, ink);
            continue;
        }
        fb_span(fb, a, (b < c - 1 ? b : c - 1), yy, ink);
        fb_span(fb, (a > d + 1 ? a : d + 1), b, yy, ink);
    }
}

void fb_fill_circle(rlcd_fb_t *fb, int cx, int cy, int r, ink_t ink)
{
    if (r < 0 || cx + r < clip_x0 || cx - r >= clip_x1 || cy + r < clip_y0 || cy - r >= clip_y1) {
        return;
    }
    int hw = r; /* half width of the row: the largest dx with dx^2 + dy^2 <= r^2, shrinking as |dy| grows */
    for (int dy = 0; dy <= r; dy++) {
        while (hw > 0 && hw * hw + dy * dy > r * r) {
            hw--;
        }
        fb_span(fb, cx - hw, cx + hw, cy + dy, ink);
        if (dy) {
            fb_span(fb, cx - hw, cx + hw, cy - dy, ink);
        }
    }
}

void fb_line(rlcd_fb_t *fb, int x0, int y0, int x1, int y1, int thick, ink_t ink)
{
    int dx = x1 > x0 ? x1 - x0 : x0 - x1, sx = x0 < x1 ? 1 : -1;
    int dy = y1 > y0 ? y0 - y1 : y1 - y0, sy = y0 < y1 ? 1 : -1;
    int err = dx + dy;
    int r = thick / 2;
    for (;;) {
        if (thick <= 1) {
            fb_set(fb, x0, y0, ink);
        } else {
            fb_fill_circle(fb, x0, y0, r, ink);
        }
        if (x0 == x1 && y0 == y1) {
            break;
        }
        int e2 = 2 * err;
        if (e2 >= dy) {
            err += dy;
            x0 += sx;
        }
        if (e2 <= dx) {
            err += dx;
            y0 += sy;
        }
    }
}

void fb_arc(rlcd_fb_t *fb, int cx, int cy, int r, int a0, int a1, int thick, ink_t ink)
{
    /* stamp discs along the arc every ~0.7 px of arc length: smooth at 1-bit without gaps */
    int steps = (a1 - a0) * r / 40 + 2;
    int rad = thick / 2 > 0 ? thick / 2 : 1;
    for (int i = 0; i <= steps; i++) {
        float a = ((float)a0 + (float)(a1 - a0) * (float)i / (float)steps) * 0.0174533f;
        int x = cx + (int)lroundf((float)r * cosf(a));
        int y = cy + (int)lroundf((float)r * sinf(a));
        fb_fill_circle(fb, x, y, rad, ink);
    }
}

static int edge(int ax, int ay, int bx, int by, int px, int py) { return (bx - ax) * (py - ay) - (by - ay) * (px - ax); }

int fb_tri_area(int x0, int y0, int x1, int y1, int x2, int y2) { return edge(x0, y0, x1, y1, x2, y2); }

static bool tri_in(int x0, int y0, int x1, int y1, int x2, int y2, int area, int x, int y)
{
    int w0 = edge(x1, y1, x2, y2, x, y), w1 = edge(x2, y2, x0, y0, x, y), w2 = edge(x0, y0, x1, y1, x, y);
    return (area > 0 && w0 >= 0 && w1 >= 0 && w2 >= 0) || (area < 0 && w0 <= 0 && w1 <= 0 && w2 <= 0);
}

/* the run of row y inside a triangle (convex, so one run); false when the row misses it */
bool fb_tri_run(int x0, int y0, int x1, int y1, int x2, int y2, int area, int minx, int maxx, int y, int *a, int *b)
{
    int l = minx, r = maxx;
    while (l <= r && !tri_in(x0, y0, x1, y1, x2, y2, area, l, y)) {
        l++;
    }
    if (l > r) {
        return false;
    }
    while (!tri_in(x0, y0, x1, y1, x2, y2, area, r, y)) {
        r--;
    }
    *a = l;
    *b = r;
    return true;
}

void fb_fill_triangle(rlcd_fb_t *fb, int x0, int y0, int x1, int y1, int x2, int y2, ink_t ink)
{
    int minx = x0 < x1 ? (x0 < x2 ? x0 : x2) : (x1 < x2 ? x1 : x2);
    int maxx = x0 > x1 ? (x0 > x2 ? x0 : x2) : (x1 > x2 ? x1 : x2);
    int miny = y0 < y1 ? (y0 < y2 ? y0 : y2) : (y1 < y2 ? y1 : y2);
    int maxy = y0 > y1 ? (y0 > y2 ? y0 : y2) : (y1 > y2 ? y1 : y2);
    int area = edge(x0, y0, x1, y1, x2, y2);
    if (area == 0) {
        return;
    }
    miny = miny < clip_y0 ? clip_y0 : miny;
    maxy = maxy >= clip_y1 ? clip_y1 - 1 : maxy;
    for (int y = miny; y <= maxy; y++) {
        int a, b;
        if (fb_tri_run(x0, y0, x1, y1, x2, y2, area, minx, maxx, y, &a, &b)) {
            fb_span(fb, a, b, y, ink);
        }
    }
}

void fb_invert(rlcd_fb_t *fb)
{
    for (int i = 0; i < RLCD_FB_BYTES; i++) {
        fb->px[i] = (uint8_t)~fb->px[i];
    }
}

void fb_blit_mask(rlcd_fb_t *fb, int x, int y, const uint8_t *bits, int w, int h, int stride, ink_t ink)
{
    bool fast = x >= clip_x0 && x + w <= clip_x1 && w > 0;
    int nb = (w + 7) / 8, sh = x & 7;
    uint8_t last = (uint8_t)(0xFFu << ((8 - (w & 7)) & 7));
    for (int r = 0; r < h; r++) {
        const uint8_t *row = bits + r * stride;
        if (fast) {
            int yy = y + r;
            if (yy < clip_y0 || yy >= clip_y1) {
                continue;
            }
            uint8_t *d = &fb->px[yy * RLCD_STRIDE + (x >> 3)];
            for (int i = 0; i < nb; i++) {
                uint8_t v = i == nb - 1 ? (uint8_t)(row[i] & last) : row[i];
                if (!v) {
                    continue;
                }
                uint8_t hi = (uint8_t)(v >> sh), lo = (uint8_t)(sh ? v << (8 - sh) : 0);
                if (ink == INK_BLACK) {
                    d[i] = (uint8_t)(d[i] | hi);
                    if (lo) {
                        d[i + 1] = (uint8_t)(d[i + 1] | lo);
                    }
                } else {
                    d[i] = (uint8_t)(d[i] & (uint8_t)~hi);
                    if (lo) {
                        d[i + 1] = (uint8_t)(d[i + 1] & (uint8_t)~lo);
                    }
                }
            }
            continue;
        }
        for (int c = 0; c < w; c++) {
            if (row[c >> 3] & (0x80u >> (c & 7))) {
                fb_set(fb, x + c, y + r, ink);
            }
        }
    }
}

void fb_blit_opaque(rlcd_fb_t *fb, int x, int y, const uint8_t *bits, int w, int h, int stride)
{
    for (int r = 0; r < h; r++) {
        const uint8_t *row = bits + r * stride;
        for (int c = 0; c < w; c++) {
            fb_set(fb, x + c, y + r, (row[c >> 3] & (0x80u >> (c & 7))) ? INK_BLACK : INK_WHITE);
        }
    }
}

void fb_icon(rlcd_fb_t *fb, int x, int y, ui_icon_t icon, ink_t ink)
{
    fb_blit_mask(fb, x, y, ui_icons[icon], UI_ICON_SIZE, UI_ICON_SIZE, UI_ICON_STRIDE, ink);
}
