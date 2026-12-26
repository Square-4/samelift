import { handle } from './src/handler.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Sign-in cookies need https, so never start it over http.
    if (url.protocol === 'http:') { url.protocol = 'https:'; return Response.redirect(url.href, 308); }
    return (await handle(request, { ...env, APP_URL: env.APP_URL || url.origin })) ?? env.ASSETS.fetch(request);
  },
};
