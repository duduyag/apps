// Android "Share to app": receives files shared from WhatsApp / Gallery,
// keeps them in a cache and opens /share where the user picks a case.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname !== '/share-target' || event.request.method !== 'POST') return;
  event.respondWith(
    (async () => {
      const form = await event.request.formData();
      const files = form.getAll('files').filter((f) => f && typeof f !== 'string');
      const cache = await caches.open('shared-files');
      for (const key of await cache.keys()) await cache.delete(key);
      let i = 0;
      for (const file of files) {
        await cache.put(
          '/shared-file/' + i,
          new Response(file, {
            headers: { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name || 'file-' + i) }
          })
        );
        i++;
      }
      return Response.redirect('/share?count=' + i, 303);
    })()
  );
});
