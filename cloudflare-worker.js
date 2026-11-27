const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Range, Content-Type",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, ETag",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // Serve Terbium manifest.json with CORS enabled
    if (url.pathname === "/manifest.json") {
      const resp = await env.ASSETS.fetch(request);
      const headers = new Headers(resp.headers);
      for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
      headers.set("Cache-Control", "public, max-age=300");
      return new Response(resp.body, { status: resp.status, headers });
    }

    // Stream GitHub Release assets under /r/<tag>/<filename> with CORS headers for terbium.app
    if (url.pathname.startsWith("/r/")) {
      const rest = url.pathname.slice(3); // "<tag>/<filename>"
      if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(rest)) {
        return new Response("Invalid release path", { status: 400, headers: CORS_HEADERS });
      }
      const upstream = `https://github.com/semico/thingdeck/releases/download/${rest}`;
      const fwdHeaders = new Headers({ "User-Agent": "ThingDeck-Worker/1.0" });
      const range = request.headers.get("Range");
      if (range) fwdHeaders.set("Range", range);

      const resp = await fetch(upstream, {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers: fwdHeaders,
        redirect: "follow",
      });

      const headers = new Headers();
      for (const h of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
        const val = resp.headers.get(h);
        if (val) headers.set(h, val);
      }
      for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
      headers.set("Cache-Control", "public, max-age=86400");

      return new Response(request.method === "HEAD" ? null : resp.body, {
        status: resp.status,
        headers,
      });
    }

    return env.ASSETS.fetch(request);
  },
};
