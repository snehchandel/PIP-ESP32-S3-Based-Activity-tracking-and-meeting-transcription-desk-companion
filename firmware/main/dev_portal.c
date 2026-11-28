/* Captive setup page on PIP's own hotspot (ADR-045). The phone joins "PIP-xxxx" (QR code on PIP's screen), its
 * captive-portal check lands on this page, the user picks their Wi-Fi and types the password. PIP saves it like a
 * network sent from the PC app and joins it; the page (and PIP's screen) show the result.
 *
 * Two small servers, only while setup runs: HTTP on port 80 (esp_http_server) and a DNS responder on port 53 that
 * answers every name with PIP's address, so the phone's "is there internet?" probe opens this page. */
#include "dev_portal.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "esp_heap_caps.h"
#include "esp_http_server.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lwip/sockets.h"

static const char *TAG = "portal";
static httpd_handle_t s_http;
static volatile bool s_dns_run;
static TaskHandle_t s_dns_task;
static dev_portal_ops_t s_ops;

static const char PAGE[] =
    "<!doctype html><html><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
    "<title>Set up PIP</title><style>"
    "body{margin:0;font:17px/1.45 system-ui,-apple-system,sans-serif;background:#f6f1e7;color:#2b2622;padding:18px}"
    "main{max-width:440px;margin:auto}h1{font-size:24px;margin:4px 0}p{margin:6px 0}.m{color:#7a6f63;font-size:15px}"
    ".c{background:#fffaf1;border:1px solid #ddd2bf;border-radius:16px;padding:14px;margin-top:12px}"
    "button{font:inherit;font-weight:700;border:0;border-radius:999px;padding:13px 18px;background:#2b2622;color:#f6f1e7;width:100%}"
    "ul{list-style:none;padding:0;margin:0}li button{background:#ece4d4;color:#2b2622;text-align:left;margin:4px 0;display:flex;justify-content:space-between}"
    "input{width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #ddd2bf;border-radius:12px;margin:6px 0}"
    ".ok{color:#5d8a6a}.err{color:#c0392b}</style></head><body><main>"
    "<h1>Set up PIP's Wi-Fi</h1><p class=m>Pick your Wi-Fi and type its password. PIP keeps it; this phone only passes it on.</p>"
    "<div class=c id=list><p class=m>Looking for networks...</p></div>"
    "<div class=c id=form hidden><p><b id=name></b></p><input id=ssid placeholder='Network name' autocomplete=off>"
    "<input id=pw type=password placeholder='Password' autocomplete=current-password>"
    "<button id=go>Connect PIP</button><p class=m><a href='#' id=back>Other network</a></p></div>"
    "<div class=c><p id=st class=m>Watch PIP's screen - it shows when it's online.</p></div>"
    "</main><script>"
    "const $=i=>document.getElementById(i);let poll;"
    "function pick(n){$('list').hidden=true;$('form').hidden=false;$('ssid').value=n;$('ssid').hidden=!!n;"
    "$('name').textContent=n||'Hidden network';$('pw').focus()}"
    "$('back').onclick=e=>{e.preventDefault();$('form').hidden=true;$('list').hidden=false};"
    "fetch('/scan').then(r=>r.json()).then(j=>{const u=document.createElement('ul');"
    "for(const a of j.aps){const b=document.createElement('button');b.textContent=a.ssid;"
    "const s=document.createElement('span');s.textContent=(a.lock?'\\u{1F512} ':'')+(a.rssi>-60?'strong':a.rssi>-72?'good':'weak');"
    "b.append(s);b.onclick=()=>pick(a.ssid);const li=document.createElement('li');li.append(b);u.append(li)}"
    "const h=document.createElement('button');h.textContent='Another network (hidden)';h.style.background='#fff';h.style.color='#2b2622';"
    "h.onclick=()=>pick('');$('list').replaceChildren(u,h)}).catch(()=>{$('list').textContent='Could not list networks.';pick('')});"
    "$('go').onclick=()=>{const b=new URLSearchParams({ssid:$('ssid').value,password:$('pw').value});"
    "$('st').className='m';$('st').textContent='Connecting...';fetch('/join',{method:'POST',body:b}).then(()=>{clearInterval(poll);poll=setInterval(st,1500)})};"
    "function st(){fetch('/status').then(r=>r.json()).then(j=>{if(j.state==='JOINED'){$('st').className='ok';"
    "$('st').textContent='PIP is online on '+j.ssid+'. You can close this page.';clearInterval(poll)}"
    "else if(j.state==='FAILED'){$('st').className='err';$('st').textContent=j.detail||'That did not work. Check the password.';"
    "clearInterval(poll)}else{$('st').textContent='PIP is joining '+(j.ssid||'')+'...'}}).catch(()=>{"
    "$('st').textContent='Your phone left PIP\\'s hotspot - look at PIP\\'s screen to see if it worked.'})}"
    "</script></body></html>";

static esp_err_t page(httpd_req_t *r)
{
    httpd_resp_set_type(r, "text/html");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    return httpd_resp_send(r, PAGE, HTTPD_RESP_USE_STRLEN);
}

/* any other path (a phone's captive-portal probe, a typed address): send it to the page */
static esp_err_t to_page(httpd_req_t *r, httpd_err_code_t err)
{
    httpd_resp_set_status(r, "302 Found");
    httpd_resp_set_hdr(r, "Location", "http://192.168.4.1/");
    return httpd_resp_send(r, NULL, 0);
}

static esp_err_t scan(httpd_req_t *r)
{
    const size_t cap = 1600; /* PSRAM, only while the page asks: internal RAM is tight */
    char *out = heap_caps_malloc(cap, MALLOC_CAP_SPIRAM);
    int n = out && s_ops.scan_json ? s_ops.scan_json(out, cap) : 0;
    httpd_resp_set_type(r, "application/json");
    esp_err_t e = httpd_resp_send(r, n > 0 ? out : "{\"aps\":[]}", HTTPD_RESP_USE_STRLEN);
    heap_caps_free(out);
    return e;
}

static esp_err_t status(httpd_req_t *r)
{
    char out[160];
    int n = s_ops.status_json ? s_ops.status_json(out, sizeof out) : 0;
    httpd_resp_set_type(r, "application/json");
    httpd_resp_set_hdr(r, "Cache-Control", "no-store");
    return httpd_resp_send(r, n > 0 ? out : "{}", HTTPD_RESP_USE_STRLEN);
}

/* application/x-www-form-urlencoded value of `key` into out (percent and '+' decoded) */
static bool form_value(const char *body, const char *key, char *out, size_t cap)
{
    size_t kl = strlen(key);
    for (const char *p = body; p && *p; p = strchr(p, '&') ? strchr(p, '&') + 1 : NULL) {
        if (strncmp(p, key, kl) != 0 || p[kl] != '=') {
            continue;
        }
        size_t o = 0;
        for (const char *v = p + kl + 1; *v && *v != '&' && o + 1 < cap; v++) {
            if (*v == '+') {
                out[o++] = ' ';
            } else if (*v == '%' && v[1] && v[2]) {
                char hex[3] = {v[1], v[2], 0};
                out[o++] = (char)strtol(hex, NULL, 16);
                v += 2;
            } else {
                out[o++] = *v;
            }
        }
        out[o] = 0;
        return true;
    }
    return false;
}

static esp_err_t join(httpd_req_t *r)
{
    char body[256];
    int len = r->content_len < sizeof body - 1 ? (int)r->content_len : (int)sizeof body - 1, got = 0;
    while (got < len) {
        int n = httpd_req_recv(r, body + got, (size_t)(len - got));
        if (n <= 0) {
            return httpd_resp_send_500(r);
        }
        got += n;
    }
    body[got] = 0;
    char ssid[33] = "", pass[65] = "";
    form_value(body, "ssid", ssid, sizeof ssid);
    form_value(body, "password", pass, sizeof pass);
    memset(body, 0, sizeof body); /* the password doesn't linger in memory */
    bool ok = ssid[0] && (pass[0] == 0 || strlen(pass) >= 8) && s_ops.join && s_ops.join(ssid, pass);
    memset(pass, 0, sizeof pass);
    httpd_resp_set_type(r, "application/json");
    return httpd_resp_send(r, ok ? "{\"ok\":true}" : "{\"ok\":false}", HTTPD_RESP_USE_STRLEN);
}

/* DNS: answer every A query with 192.168.4.1 (enough for the captive-portal check on iOS, Android, Windows) */
static void dns_task(void *arg)
{
    int s = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    struct sockaddr_in a = {.sin_family = AF_INET, .sin_port = htons(53), .sin_addr.s_addr = htonl(INADDR_ANY)};
    struct timeval tv = {.tv_sec = 0, .tv_usec = 300000};
    if (s < 0 || bind(s, (struct sockaddr *)&a, sizeof a) != 0) {
        ESP_LOGW(TAG, "dns: cannot bind");
        if (s >= 0) close(s);
        s_dns_task = NULL;
        vTaskDelete(NULL);
        return;
    }
    setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
    uint8_t q[300];
    while (s_dns_run) {
        struct sockaddr_in from;
        socklen_t fl = sizeof from;
        int n = recvfrom(s, q, sizeof q - 16, 0, (struct sockaddr *)&from, &fl);
        if (n < 12 || (q[2] & 0x80)) {
            continue; /* timeout, too short, or a response */
        }
        int end = 12; /* skip the question name */
        while (end < n && q[end]) {
            end += q[end] + 1;
        }
        end += 5; /* zero byte + QTYPE + QCLASS */
        if (end > n) {
            continue;
        }
        q[2] = 0x81; /* response, recursion desired */
        q[3] = 0x80; /* recursion available, no error */
        q[6] = 0, q[7] = 1; /* one answer */
        q[8] = q[9] = q[10] = q[11] = 0;
        static const uint8_t ans[16] = {0xC0, 0x0C, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 192, 168, 4, 1};
        memcpy(q + end, ans, sizeof ans);
        sendto(s, q, (size_t)(end + (int)sizeof ans), 0, (struct sockaddr *)&from, fl);
    }
    close(s);
    s_dns_task = NULL;
    vTaskDelete(NULL);
}

bool dev_portal_start(const dev_portal_ops_t *ops)
{
    if (s_http) {
        return true;
    }
    s_ops = *ops;
    httpd_config_t cfg = HTTPD_DEFAULT_CONFIG();
    cfg.max_uri_handlers = 6;
    cfg.stack_size = 5120;
    cfg.lru_purge_enable = true;
    cfg.max_open_sockets = 4;
    if (httpd_start(&s_http, &cfg) != ESP_OK) {
        ESP_LOGE(TAG, "http server failed");
        s_http = NULL;
        return false;
    }
    const httpd_uri_t uris[] = {{.uri = "/", .method = HTTP_GET, .handler = page},
                                {.uri = "/scan", .method = HTTP_GET, .handler = scan},
                                {.uri = "/status", .method = HTTP_GET, .handler = status},
                                {.uri = "/join", .method = HTTP_POST, .handler = join}};
    for (size_t i = 0; i < sizeof uris / sizeof uris[0]; i++) {
        httpd_register_uri_handler(s_http, &uris[i]);
    }
    httpd_register_err_handler(s_http, HTTPD_404_NOT_FOUND, to_page);
    s_dns_run = true;
    xTaskCreatePinnedToCore(dns_task, "dns", 3072, NULL, 3, &s_dns_task, 0);
    ESP_LOGI(TAG, "setup page up at http://192.168.4.1/");
    return true;
}

void dev_portal_stop(void)
{
    s_dns_run = false;
    if (s_http) {
        httpd_stop(s_http);
        s_http = NULL;
    }
    for (int i = 0; i < 20 && s_dns_task; i++) {
        vTaskDelay(pdMS_TO_TICKS(50));
    }
}
