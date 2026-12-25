import { handle } from './src/handler.js';

export default {
  async fetch(request, env) {
    return (await handle(request, env)) ?? env.ASSETS.fetch(request);
  },
};
