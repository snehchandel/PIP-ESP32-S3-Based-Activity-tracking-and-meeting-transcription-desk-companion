/* Screen 15: setup without the PC app (ADR-045) - a menu, then Wi-Fi from a phone (PIP's own hotspot + a QR code
 * the phone camera joins), the router's WPS button, or a code that pairs a PC over Wi-Fi. PIP stays on its stage. */
#include <stdio.h>
#include <string.h>

#include "qrcodegen.h"
#include "ui_layout.h"
#include "ui_render.h"

int ui_draw_qr(rlcd_fb_t *fb, int x, int y, int max_px, const char *text)
{
    uint8_t qr[qrcodegen_BUFFER_LEN_FOR_VERSION(6)], tmp[qrcodegen_BUFFER_LEN_FOR_VERSION(6)]; /* stack: not idle RAM */
    if (!qrcodegen_encodeText(text, tmp, qr, qrcodegen_Ecc_MEDIUM, 1, 6, qrcodegen_Mask_AUTO, true)) {
        return 0;
    }
    int n = qrcodegen_getSize(qr), quiet = 2, scale = max_px / (n + 2 * quiet);
    if (scale < 1) {
        return 0;
    }
    int px = (n + 2 * quiet) * scale;
    fb_fill_rect(fb, x, y, px, px, INK_WHITE);
    for (int r = 0; r < n; r++) {
        for (int c = 0; c < n; c++) {
            if (qrcodegen_getModule(qr, c, r)) {
                fb_fill_rect(fb, x + (quiet + c) * scale, y + (quiet + r) * scale, scale, scale, INK_BLACK);
            }
        }
    }
    return px;
}

/* the Wi-Fi QR format phone cameras understand; ';' ',' ':' '\' and '"' are escaped */
static void wifi_qr_text(char *out, size_t cap, const char *ssid, const char *pass)
{
    size_t o = (size_t)snprintf(out, cap, "WIFI:T:WPA;S:");
    for (int k = 0; k < 2; k++) {
        const char *s = k == 0 ? ssid : pass;
        for (; *s && o + 3 < cap; s++) {
            if (strchr(";,:\\\"", *s)) {
                out[o++] = '\\';
            }
            out[o++] = *s;
        }
        o += (size_t)snprintf(out + o, cap - o, k == 0 ? ";P:" : ";;");
    }
}

static void title(rlcd_fb_t *fb, ui_meta_t *meta, const char *t)
{
    text_draw_bold(fb, &FONT_20B, CONTENT_X, 40, t, INK_BLACK);
    ui_meta_add(meta, "primary_text", CONTENT_X, 40, text_width(&FONT_20B, t) + 1, FONT_20B.line_h, -1);
}

static void status_line(rlcd_fb_t *fb, const ui_model_t *m, int y, ui_meta_t *meta)
{
    char s[64];
    switch ((ui_setup_status_t)m->setup_status) {
    case SETUP_ST_STARTING: snprintf(s, sizeof s, "Starting..."); break;
    case SETUP_ST_PHONE: snprintf(s, sizeof s, "Phone connected"); break;
    case SETUP_ST_JOINING: snprintf(s, sizeof s, "Joining %s...", m->setup_detail); break;
    case SETUP_ST_JOINED: snprintf(s, sizeof s, "On Wi-Fi: %s", m->setup_detail); break;
    case SETUP_ST_PAIRED: snprintf(s, sizeof s, "Paired with your PC"); break;
    case SETUP_ST_FAILED: snprintf(s, sizeof s, "%s", m->setup_detail[0] ? m->setup_detail : "That didn't work"); break;
    default: s[0] = 0; break;
    }
    if (!s[0]) {
        return;
    }
    bool done = m->setup_status == SETUP_ST_JOINED || m->setup_status == SETUP_ST_PAIRED;
    if (done || m->setup_status == SETUP_ST_FAILED) {
        fb_fill_rrect(fb, CONTENT_X, y, CONTENT_W, 24, 9, INK_BLACK);
        if (done) {
            fb_icon(fb, CONTENT_X + 6, y + 3, ICON_CHECK, INK_WHITE);
        } else {
            fb_icon(fb, CONTENT_X + 6, y + 3, ICON_WARN, INK_WHITE);
        }
        text_draw_fit(fb, &FONT_14B, CONTENT_X + 30, y + 4, CONTENT_W - 36, s, INK_WHITE);
    } else {
        text_draw_fit(fb, &FONT_14B, CONTENT_X, y + 4, CONTENT_W, s, INK_BLACK);
    }
    ui_meta_add(meta, "setup_status", CONTENT_X, y, CONTENT_W, 24, -1);
}

static void menu(rlcd_fb_t *fb, const ui_model_t *m, ui_meta_t *meta)
{
    static const int icons[UI_SETUP_CHOICES] = {ICON_LINK, ICON_HOME, ICON_CHECK};
    title(fb, meta, "Set up PIP");
    const int row_h = 32, gap = 7, y0 = 72;
    for (int i = 0; i < UI_SETUP_CHOICES; i++) {
        int y = y0 + i * (row_h + gap);
        bool sel = i == m->setup_choice;
        if (sel) {
            fb_fill_rrect(fb, CONTENT_X, y, CONTENT_W, row_h, 10, INK_BLACK);
        } else {
            fb_rrect(fb, CONTENT_X, y, CONTENT_W, row_h, 10, 2, INK_BLACK);
        }
        ink_t ink = sel ? INK_WHITE : INK_BLACK;
        fb_icon(fb, CONTENT_X + 12, y + (row_h - UI_ICON_SIZE) / 2, (ui_icon_t)icons[i], ink);
        text_draw(fb, &FONT_16B, CONTENT_X + 40, y + (row_h - FONT_16B.line_h) / 2, ui_setup_choice_label((uint8_t)i), ink);
    }
    ui_meta_add(meta, "choice_list", CONTENT_X, y0, CONTENT_W, UI_SETUP_CHOICES * (row_h + gap) - gap, -1);
    static const char *const tips[UI_SETUP_CHOICES] = {"Your phone tells PIP your Wi-Fi.", "Press the router's WPS button.",
                                                       "Use PIP from a PC without the cable."};
    text_draw_fit(fb, &FONT_12B, CONTENT_X, y0 + UI_SETUP_CHOICES * (row_h + gap) + 4, CONTENT_W,
                  tips[m->setup_choice % UI_SETUP_CHOICES], INK_BLACK);
}

static void wifi(rlcd_fb_t *fb, const ui_model_t *m, ui_meta_t *meta)
{
    title(fb, meta, "Set up Wi-Fi");
    char q[96];
    wifi_qr_text(q, sizeof q, m->setup_ssid, m->setup_pass);
    int qx = CONTENT_X - 6, qy = 66;
    int qs = m->setup_ssid[0] ? ui_draw_qr(fb, qx, qy, 132, q) : 0;
    if (qs) {
        ui_meta_add(meta, "qr", qx, qy, qs, qs, -1);
    }
    int tx = qx + (qs ? qs : 132) + 4, tw = CONTENT_R - tx;
    static const char *const steps[] = {"1 Scan it with your phone", "2 Pick your Wi-Fi", "3 PIP joins it"};
    for (int i = 0; i < 3; i++) {
        text_draw_wrap(fb, &FONT_12B, tx, 70 + i * 40, tw, 2, 0, steps[i], INK_BLACK);
    }
    ui_meta_add(meta, "steps", tx, 70, tw, 3 * 40, -1);
    char line[64];
    snprintf(line, sizeof line, "or join %s, password %s", m->setup_ssid, m->setup_pass);
    text_draw_fit(fb, &FONT_12, CONTENT_X, 200, CONTENT_W, line, INK_BLACK);
    ui_meta_add(meta, "hotspot", CONTENT_X, 200, CONTENT_W, FONT_12.line_h, -1);
    status_line(fb, m, 216, meta);
}

static void wps(rlcd_fb_t *fb, const ui_model_t *m, ui_meta_t *meta)
{
    title(fb, meta, "WPS button");
    text_draw_wrap(fb, &FONT_16B, CONTENT_X, 72, CONTENT_W, 3, 2,
                   "Press the WPS button on your Wi-Fi router now.", INK_BLACK);
    ui_meta_add(meta, "instruction", CONTENT_X, 72, CONTENT_W, 3 * (FONT_16B.line_h + 2), -1);
    if (m->setup_status == SETUP_ST_WAITING) {
        char t[8];
        snprintf(t, sizeof t, "%u:%02u", (unsigned)(m->setup_left_s / 60u), (unsigned)(m->setup_left_s % 60u));
        text_draw(fb, &FONT_32B, CONTENT_X, 140, t, INK_BLACK);
        ui_meta_add(meta, "countdown", CONTENT_X, 140, text_width(&FONT_32B, t), FONT_32B.line_h, -1);
    }
    status_line(fb, m, 216, meta);
}

static void pair(rlcd_fb_t *fb, const ui_model_t *m, ui_meta_t *meta)
{
    title(fb, meta, "Pair a PC");
    text_draw_wrap(fb, &FONT_12B, CONTENT_X, 68, CONTENT_W, 2, 0,
                   "On the PC: PIP > Device > Pair over Wi-Fi, then type this code:", INK_BLACK);
    const font_t *f = &FONT_24B;
    int w = text_width(f, m->setup_code);
    if (w > CONTENT_W) {
        f = &FONT_20B;
        w = text_width(f, m->setup_code);
    }
    fb_rrect(fb, CONTENT_X, 104, CONTENT_W, 42, 10, 2, INK_BLACK);
    text_draw(fb, f, CONTENT_X + (CONTENT_W - w) / 2, 104 + (42 - f->line_h) / 2, m->setup_code, INK_BLACK);
    ui_meta_add(meta, "pair_code", CONTENT_X, 104, CONTENT_W, 42, -1);
    if (m->setup_detail[0] && m->setup_status != SETUP_ST_FAILED) {
        char a[64];
        snprintf(a, sizeof a, "PIP's address: %s", m->setup_detail);
        text_draw_wrap(fb, &FONT_12, CONTENT_X, 154, CONTENT_W, 2, 0, a, INK_BLACK);
        ui_meta_add(meta, "address", CONTENT_X, 154, CONTENT_W, 2 * FONT_12.line_h, -1);
    }
    if (m->setup_status == SETUP_ST_WAITING) {
        char t[40];
        snprintf(t, sizeof t, "Works for %u more min", (unsigned)((m->setup_left_s + 59u) / 60u));
        text_draw_fit(fb, &FONT_12, CONTENT_X, 192, CONTENT_W, t, INK_BLACK);
    }
    status_line(fb, m, 216, meta);
}

void ui_screen_setup(rlcd_fb_t *fb, const ui_model_t *m, ui_meta_t *meta)
{
    ui_chrome_top(fb, m, meta);
    ui_chrome_mascot(fb, m, PIP_EXPR_READY, "", meta);
    switch ((ui_setup_mode_t)m->setup_mode) {
    case SETUP_WIFI: wifi(fb, m, meta); break;
    case SETUP_WPS: wps(fb, m, meta); break;
    case SETUP_PAIR: pair(fb, m, meta); break;
    default: menu(fb, m, meta); break;
    }
    bool done = m->setup_status == SETUP_ST_JOINED || m->setup_status == SETUP_ST_PAIRED;
    if (m->setup_mode == SETUP_MENU) {
        ui_hint_t h[] = {{ICON_ARROW, "Next"}, {ICON_CHECK, "Hold: start"}, {-1, "BOOT: back"}};
        ui_chrome_bar(fb, m, h, 3, meta);
    } else if (done) {
        ui_hint_t h[] = {{-1, "BOOT: done"}};
        ui_chrome_bar(fb, m, h, 1, meta);
    } else if (m->setup_status == SETUP_ST_FAILED) {
        ui_hint_t h[] = {{ICON_CYCLE, "Try again"}, {-1, "BOOT: back"}};
        ui_chrome_bar(fb, m, h, 2, meta);
    } else {
        ui_hint_t h[] = {{-1, "BOOT: cancel"}};
        ui_chrome_bar(fb, m, h, 1, meta);
    }
}
