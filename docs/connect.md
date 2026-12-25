# Connecting to your service

With `connect`, the settings of your app show a button. It sends the admin to your site, where they sign up, sign in or pay, and brings them back with something your app turns into a token. The admin never copies a key by hand.

```json
"connect": {
  "label": "Connect your Example account",
  "help": "You sign up on example.com, then come back here.",
  "url": "https://example.com/oauth/authorize",
  "params": { "client_id": "stingray", "shop": "{settings.shop}" },
  "saves": ["token"]
},
"settings": [{ "key": "token", "label": "Access token", "type": "secret", "required": true }]
```

`saves` lists the settings the connection fills in. They are not shown as inputs, unless you add `"manual": true`.

## 1. Stingray opens your page

`connect.url` with your `params`, plus:

| | |
| --- | --- |
| `redirect_uri` | Where to send the admin back: `https://<their site>/app-connect/callback` |
| `state` | Send it back as it is. It works once, for ten minutes. |
| `response_type` | `code` |
| `code_challenge`, `code_challenge_method` | PKCE, `S256` |

This is OAuth 2, so an existing OAuth server works. Each customer has a different `redirect_uri`: show them its host and ask them to confirm before you send anything there.

## 2. You send the admin back

`redirect_uri?state=…&code=…`, or `&error=access_denied`.

Send a short code that works once, not the token: addresses end up in browser history and logs.

## 3. Your app gets the token

```js
async connect({ params, codeVerifier, redirectUri, services }) {
  const res = await services.fetch("https://api.example.com/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ grant_type: "authorization_code", code: params.code, code_verifier: codeVerifier, redirect_uri: redirectUri }),
  });
  if (!res.ok) throw new Error(`Example answered ${res.status}`);
  return { token: (await res.json()).access_token };
}
```

What you return is saved, encrypted if the setting is a `secret`. Check on your side that `code_verifier` matches the `code_challenge` from step 1.

If your tokens expire, save the new ones during a run with `services.settings.save({ token })`.

Keep client secrets out of the app: its code is public.

## Your service and Stingray

The usual way is a thin app: it sends the record and the schema to your service and writes the answer. What makes your product worth paying for stays on your servers, and so does the check that the customer has paid.

Test it with `connectApp`, as in [templates/vendor/index.test.js](../templates/vendor/index.test.js).
