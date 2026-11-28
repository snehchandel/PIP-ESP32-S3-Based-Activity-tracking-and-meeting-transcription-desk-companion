#ifndef DEV_PORTAL_H
#define DEV_PORTAL_H

#include <stdbool.h>
#include <stddef.h>

/* Captive setup page on PIP's hotspot (ADR-045). The page calls back into net_link through these. */
typedef struct {
    int (*scan_json)(char *out, size_t cap);   /* {"aps":[{"ssid","rssi","lock"}...]} */
    int (*status_json)(char *out, size_t cap); /* {"state":"WAITING|JOINING|JOINED|FAILED","ssid","detail"} */
    bool (*join)(const char *ssid, const char *pass);
} dev_portal_ops_t;

bool dev_portal_start(const dev_portal_ops_t *ops);
void dev_portal_stop(void);

#endif
