/* PIP phone page service worker: only for Android's share sheet (manifest share_target). A shared file is parked
   in a cache and the page uploads it with the phone's key - the worker never sees the key. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "POST" || url.pathname !== "/phone/share") return;
  e.respondWith((async () => {
    const form = await e.request.formData();
    const file = form.get("audio");
    if (file && typeof file !== "string") {
      const cache = await caches.open("pip-share");
      await cache.put("/phone/shared-file", new Response(file, { headers: { "content-type": file.type || "application/octet-stream",
                                                                         "x-name": file.name || "shared.m4a" } }));
    }
    return Response.redirect("/phone/?shared=1", 303);
  })());
});
