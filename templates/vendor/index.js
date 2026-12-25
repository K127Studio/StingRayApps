const API = "https://api.example.com";

async function call(ctx, path, body, token) {
  const res = await ctx.services.fetch(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  if (res.ok) return res.json();
  const error = new Error(`Example answered ${res.status}`);
  // Too many requests or a server problem: Stingray tries again later. Anything else would fail again.
  if (res.status !== 429 && res.status < 500) error.retry = false;
  throw error;
}

/** @type {import("../../types/stingray").App} */
export default {
  // The admin is back from connect.url: exchange the code for a token. What you return is saved, encrypted if secret.
  async connect(ctx) {
    const { access_token, account } = await call(ctx, "/oauth/token", {
      grant_type: "authorization_code",
      client_id: "stingray",
      code: ctx.params.code,
      code_verifier: ctx.codeVerifier,
      redirect_uri: ctx.redirectUri,
    });
    return { token: access_token, account };
  },

  async run(ctx) {
    const { data, changed, options, settings } = ctx;
    if (!changed.includes(options.from) || !data[options.from]) return;
    const { summary } = await call(ctx, "/summaries", { text: data[options.from], tone: settings.tone }, settings.token);
    return { type: "set", data: { [options.to]: summary } };
  },
};
