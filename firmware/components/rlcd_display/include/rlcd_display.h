/* ST7305 reflective LCD flush driver. The portable ui_core draws in logical 400x300
 * landscape (bit 1 = black); rotation into the panel's 300x400 RAM layout and polarity
 * inversion (panel bit 1 = white) happen only here. */
#ifndef RLCD_DISPLAY_H
#define RLCD_DISPLAY_H

#include "esp_err.h"
#include "rlcd_fb.h"

/* Flush timing since the last rlcd_display_stats_take() (diagnostics). */
typedef struct {
    uint32_t n, max_us;
    uint64_t sum_us;
} rlcd_stat_t;
typedef struct {
    rlcd_stat_t convert; /* fb -> panel RAM image (CPU) */
    rlcd_stat_t spi;     /* queued pixel transfer until its DMA-done interrupt */
    uint32_t overlap;    /* flushes whose convert began while the previous transfer was still in flight */
    uint32_t pclk_hz;
} rlcd_stats_t;

esp_err_t rlcd_display_init(void);
void rlcd_display_stats_take(rlcd_stats_t *out); /* copy and reset */
void rlcd_stat_add(rlcd_stat_t *s, uint32_t us);
esp_err_t rlcd_display_flush(const rlcd_fb_t *fb);
/* Pure conversion (exposed for tests): logical fb -> panel RAM image (15000 B). */
void rlcd_display_convert(const rlcd_fb_t *fb, uint8_t *panel);

#endif
