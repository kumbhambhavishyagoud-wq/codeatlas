export default {
  async fetch(request, env) {
    const response = await env.ASSETS.fetch(request);
    if (response.status === 404 && request.method === 'GET') {
      const url = new URL(request.url);
      const index = await env.ASSETS.fetch(new URL('/', url), request);
      if (index.ok) return index;
    }
    return response;
  },
};
