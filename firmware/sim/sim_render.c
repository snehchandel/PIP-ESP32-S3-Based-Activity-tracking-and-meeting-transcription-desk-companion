/* sim_rlcd --render-all <dir>: renders all 11 screens -> raw PNG + bounding-box meta JSON. */
#include <stdio.h>
#include <string.h>
#include <time.h>

#include "png_write.h"
#include "ui_layout.h"
#include "sim_scenarios.h"
#include "ui_render.h"

#ifdef _WIN32
#include <direct.h>
#define MKDIR(p) _mkdir(p)
#else
#include <sys/stat.h>
#define MKDIR(p) mkdir(p, 0755)
#endif

static int write_meta(const char *path, const ui_meta_t *meta, double render_ms)
{
    FILE *f = fopen(path, "w");
    if (!f) {
        return -1;
    }
    fprintf(f, "{\n  \"screen\": \"%s\",\n  \"render_ms\": %.4f,\n  \"boxes\": [\n", ui_screen_name(meta->screen),
            render_ms);
    for (int i = 0; i < meta->n; i++) {
        const ui_box_t *b = &meta->boxes[i];
        fprintf(f, "    {\"name\": \"%s\", \"x\": %d, \"y\": %d, \"w\": %d, \"h\": %d, \"parent\": %d}%s\n", b->name,
                b->r.x, b->r.y, b->r.w, b->r.h, b->parent, i + 1 < meta->n ? "," : "");
    }
    fprintf(f, "  ]\n}\n");
    fclose(f);
    return 0;
}

int sim_render_all(const char *dir)
{
    static rlcd_fb_t fb;
    static ui_meta_t meta;
    char path[512];
    MKDIR(dir);
    snprintf(path, sizeof path, "%s/raw", dir);
    MKDIR(path);
    snprintf(path, sizeof path, "%s/meta", dir);
    MKDIR(path);
    int failures = 0;
    for (int s = 0; s < SCREEN_COUNT; s++) {
        ui_model_t m;
        sim_scenario((ui_screen_t)s, &m);
        if (ui_screen_for(&m) != (ui_screen_t)s) {
            fprintf(stderr, "scenario %d selects wrong screen %d\n", s, (int)ui_screen_for(&m));
            failures++;
        }
        const int reps = 50;
        clock_t t0 = clock();
        for (int r = 0; r < reps; r++) {
            ui_render(&fb, &m, &meta);
        }
        double ms = (double)(clock() - t0) * 1000.0 / CLOCKS_PER_SEC / reps;
        snprintf(path, sizeof path, "%s/raw/%s.png", dir, ui_screen_name((ui_screen_t)s));
        failures += png_write_fb(path, &fb) != 0;
        snprintf(path, sizeof path, "%s/meta/%s.json", dir, ui_screen_name((ui_screen_t)s));
        failures += write_meta(path, &meta, ms) != 0;
        printf("rendered %-24s %6.3f ms  boxes=%d\n", ui_screen_name((ui_screen_t)s), ms, meta.n);
    }
    return failures ? 1 : 0;
}

/* sim_rlcd --render-acts <dir>: 4 frames of every PIP act (+ the 10 weather icons) for contact sheets. */
int sim_render_acts(const char *dir)
{
    static rlcd_fb_t fb;
    char path[512];
    MKDIR(dir);
    snprintf(path, sizeof path, "%s/acts", dir);
    MKDIR(path);
    int failures = 0;
    for (int mode = 0; mode < PIP_MODE_COUNT; mode++) {
        ui_model_t m;
        bool found = false;
        for (int s = 0; s < SCREEN_COUNT && !found; s++) {
            sim_scenario((ui_screen_t)s, &m);
            found = ui_mode_for(&m) == (pip_mode_t)mode;
        }
        if (!found) {
            continue;
        }
        int nacts = mode == PIP_MODE_PICK ? 1 : mascot_act_count((pip_mode_t)mode);
        for (int act = 0; act < nacts; act++) {
            for (int k = 0; k < 4; k++) {
                pip_perf_t pf = {(uint8_t)mode, (uint8_t)act, (uint8_t)(k % mascot_act_count((pip_mode_t)mode) == 0 ? 0 : 0),
                                 1, 1};
                float D = mascot_perf_seconds(&pf);
                float t = D * (0.2f + 0.2f * (float)k);
                if (mode == PIP_MODE_PICK) {
                    m.voice_choice = (uint8_t)k;
                    mascot_anim_t an;
                    mascot_anim_init(&an, 7, 0);
                    mascot_set_mode(&an, PIP_MODE_PICK, 0);
                    mascot_set_pick(&an, k, 4);
                    for (uint32_t ms = 0; ms <= 1500; ms += 50) mascot_anim_step(&an, ms);
                    m.pose = an.pose;
                } else {
                    mascot_perf_pose(&pf, t, D, &m.pose);
                }
                m.anim_ms = (uint32_t)(t * 1000.0f);
                ui_render(&fb, &m, NULL);
                snprintf(path, sizeof path, "%s/acts/%02d_%s__%02d_%s__%d.png", dir, mode, mascot_mode_name((pip_mode_t)mode),
                         act, mode == PIP_MODE_PICK ? "pick" : mascot_act_name((pip_mode_t)mode, act), k);
                failures += png_write_fb(path, &fb) != 0;
            }
        }
    }
    for (int code = 0; code < 10; code++) {
        ui_model_t m;
        sim_scenario(SCREEN_IDLE_READY, &m);
        m.out_valid = true;
        m.out_code = (uint8_t)code;
        m.anim_ms = 1234u * (uint32_t)(code + 1);
        ui_render(&fb, &m, NULL);
        snprintf(path, sizeof path, "%s/acts/weather_%d.png", dir, code);
        failures += png_write_fb(path, &fb) != 0;
    }
    printf("acts rendered (%d failures)\n", failures);
    return failures ? 1 : 0;
}

/* sim_rlcd --render-slides <dir>: frames of the screen-to-screen slides (the device eases out over SLIDE_MS). */
int sim_render_slides(const char *dir)
{
    static rlcd_fb_t from, to, out;
    static const ui_screen_t pairs[][2] = {
        {SCREEN_IDLE_READY, SCREEN_DAILY_TASKS}, {SCREEN_DAILY_TASKS, SCREEN_IDLE_READY},
        {SCREEN_IDLE_READY, SCREEN_LISTENING},   {SCREEN_IDLE_READY, SCREEN_ALARM_RINGING},
        {SCREEN_ERROR, SCREEN_IDLE_READY},
    };
    char path[512];
    MKDIR(dir);
    int failures = 0;
    for (size_t i = 0; i < sizeof pairs / sizeof pairs[0]; i++) {
        ui_model_t m; /* like the device: the pages slide, the one PIP stays on top */
        sim_scenario(pairs[i][0], &m);
        ui_mascot_hide(true);
        ui_render(&from, &m, NULL);
        sim_scenario(pairs[i][1], &m);
        ui_render(&to, &m, NULL);
        ui_mascot_hide(false);
        int dir_ = ui_slide_dir(pairs[i][0], pairs[i][1]);
        for (int k = 0; k <= 4; k++) {
            float u = (float)k / 4.0f, e = 1.0f - (1.0f - u) * (1.0f - u) * (1.0f - u);
            ui_slide_compose(&out, &from, &to, dir_, e, ZONE_TOP - 1, BAR_Y);
            ui_draw_mascot_on(&out, &m.pose, pairs[i][1] == SCREEN_IDLE_READY ? &UI_STAGE_WORLD : &UI_STAGE_COLUMN);
            snprintf(path, sizeof path, "%s/slide_%s__%s__%d.png", dir, ui_screen_name(pairs[i][0]), ui_screen_name(pairs[i][1]),
                     k);
            failures += png_write_fb(path, &out) != 0;
        }
    }
    printf("slides rendered (%d failures)\n", failures);
    return failures ? 1 : 0;
}

/* sim_rlcd --bench [seconds]: for every screen, PIP plays its acts for <seconds> of device time (20 FPS) and each
 * frame is rendered three ways - full screen, the page without PIP, PIP alone on a blank buffer - to show where
 * render time goes. The FNV-1a hash of all full frames proves a drawing optimisation changed no pixel. */
#ifdef _WIN32
#include <windows.h>
static double now_s(void)
{
    LARGE_INTEGER c, f;
    QueryPerformanceCounter(&c);
    QueryPerformanceFrequency(&f);
    return (double)c.QuadPart / (double)f.QuadPart;
}
#else
static double now_s(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (double)ts.tv_sec + (double)ts.tv_nsec * 1e-9;
}
#endif

int sim_bench(int seconds)
{
    static rlcd_fb_t fb;
    uint64_t all = 1469598103934665603ull;
    int frames_per = seconds * 20;
    printf("%-24s %9s %9s %9s  %s\n", "screen", "full_us", "page_us", "pip_us", "hash");
    for (int s = 0; s < SCREEN_COUNT; s++) {
        ui_model_t m;
        sim_scenario((ui_screen_t)s, &m);
        mascot_anim_t an;
        mascot_anim_init(&an, 1234u + (uint32_t)s, 0);
        double full = 0, page = 0, pip = 0;
        uint64_t h = 1469598103934665603ull;
        const ui_stage_t *st = s == SCREEN_IDLE_READY ? &UI_STAGE_WORLD : &UI_STAGE_COLUMN;
        for (int f = 0; f < frames_per; f++) {
            uint32_t ms = (uint32_t)f * 50u;
            mascot_set_scene(&an, ui_mode_for(&m), 0, ms);
            if (an.mode == PIP_MODE_PICK) {
                mascot_set_pick(&an, m.voice_choice, UI_VOICE_CHOICES);
            }
            mascot_anim_step(&an, ms);
            m.pose = an.pose;
            m.anim_ms = ms;
            double t0 = now_s();
            ui_render(&fb, &m, NULL);
            double t1 = now_s();
            for (int i = 0; i < RLCD_FB_BYTES; i++) {
                h = (h ^ fb.px[i]) * 1099511628211ull;
            }
            double t2 = now_s();
            ui_mascot_hide(true);
            ui_render(&fb, &m, NULL);
            ui_mascot_hide(false);
            double t3 = now_s();
            fb_clear(&fb, INK_WHITE);
            ui_draw_mascot_on(&fb, &m.pose, st);
            double t4 = now_s();
            full += t1 - t0;
            page += t3 - t2;
            pip += t4 - t3;
        }
        all = (all ^ h) * 1099511628211ull;
        double k = 1e6 / frames_per;
        printf("%-24s %9.1f %9.1f %9.1f  %016llx\n", ui_screen_name((ui_screen_t)s), full * k, page * k, pip * k,
               (unsigned long long)h);
    }
    printf("all frames hash %016llx\n", (unsigned long long)all);
    return 0;
}
