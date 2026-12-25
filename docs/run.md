# Writing `run()`

```js
/** @type {import("../../types/stingray").App} */
export default {
  async run(ctx) {
    return [];
  },
};
```

## What you receive

| | |
| --- | --- |
| `event` | What happened, see below. `manual` when an admin runs the app on one record. |
| `model` | The schema: `name`, `fields` (each with `name`, `type`, `required`, `translatable`…), `relations`, `i18n.locales`, `drafts`, `softDelete` |
| `id`, `record` | The record |
| `previous` | The record before the change |
| `data` | `beforeCreate` and `beforeUpdate`: the data about to be saved |
| `changed` | Names of the fields that change |
| `settings` | Your app's settings, and only yours. Secrets are in plain text here: do not send them anywhere they do not belong. |
| `options` | What the admin chose for this model, such as which field is the title |
| `services` | Things to call when you need the answer, see below |
| `at` | When it happened, in ISO format. Stays the same when a run is tried again. |
| `request` | Who asked for it: `ip`, `country`, `userAgent`, `method`, `path`, `headers`, `user.email`, `user.role`… Headers with credentials are left out. Needs the `request` permission. `null` when nobody asked, as in scheduled publishing. |
| `log(text)` | Adds a line to the run in the admin. Secrets are removed. |
| `attempt`, `signal` | Number of the try; aborted when time is up |

## Events

| Event | `record` | `previous` | `data` |
| --- | --- | --- | --- |
| `beforeCreate` | `null` | `null` | new data |
| `beforeUpdate` | as stored | `null` | incoming data |
| `beforeDelete` | as stored | `null` | `null` |
| `afterCreate` | as saved | `null` | `null` |
| `afterUpdate`, `afterPublish`, `afterUnpublish` | as saved | as it was | `null` |
| `afterDelete` | `null` | as it was | `null` |

**Before** events run while a person waits, at most 30 seconds. They can change the data or refuse the operation.

**After** events run in the background, in order for each record. When they fail they are tried again, up to 5 times.

Changes to a published record that wait in its draft trigger `beforeUpdate` when saved and `afterPublish` when they go live. An app is never triggered by what it writes itself.

## What you return

One action, a list of them, or nothing. They are done in order. `false` and `null` in a list are skipped, so `changed.includes("title") && { … }` works.

| Action | |
| --- | --- |
| `{ type: "set", data }` | Changes the data being saved. `beforeCreate` and `beforeUpdate` only. |
| `{ type: "reject", message }` | Refuses the operation; the person sees the message. In after events: fails without trying again. |
| `{ type: "request", url, method?, headers?, json? }` | HTTP call. `POST` unless you say otherwise. `body` instead of `json` for plain text. |
| `{ type: "graphql", url, query, variables?, headers? }` | GraphQL call. Errors in the answer count as a failure. |
| `{ type: "update", model?, id?, data }` | Changes a record. Without `model` and `id`: the record of this event. |
| `{ type: "create", model?, data }` | Creates a record |
| `{ type: "delete", model?, id? }`, `{ type: "publish", model?, id? }` | |
| `{ type: "email", to, subject, body, html? }` | Sent with the email settings of the site |
| `{ type: "settings", values }` | Saves some of your app's settings |
| `{ type: "respond", data }` | Adds `data` to the answer of the API without saving it: `{ "data": {…}, "apps": { "your-app": data } }`. In GraphQL it is in `extensions.apps`. In `beforeCreate` and `beforeUpdate`, not in bulk calls; and in `manual`, where the extension that ran the app gets it. |
| `{ type: "log", message }` | |

Translations go in `data._translations`: `{ it: { title: "Ciao" } }`.

## When you need the answer

Use `services`, then return actions with what you got:

```js
async run({ record, settings, options, services }) {
  const res = await services.fetch("https://api.example.com/images", {
    method: "POST",
    headers: { authorization: `Bearer ${settings.token}` },
    body: JSON.stringify({ prompt: record[options.title] }),
  });
  if (!res.ok) throw new Error(`Example answered ${res.status}`);
  const image = await services.media.upload({ name: "cover.png", type: "image/png", data: await res.arrayBuffer() });
  return { type: "update", data: { [options.cover]: image.id } };
}
```

`services.records` has `model` (the schema of any model), `query`, `get`, `translations`, `create`, `update`, `delete`, `publish`, on any model. There are also `services.email.send`, `services.media.upload` and `services.settings.save`.

### Writing and translating with AI

With `"ai": true` in the permissions an app uses the AI chosen in Settings → AI. It needs no key, no host in `network`, and does not know which provider answers.

```js
const { values } = await services.ai.generate({ instructions: "Write a title and a text", input: record, keys: ["title", "text"] });
const { texts } = await services.ai.translate({ texts: { a: "Good morning" }, from: "en", to: "it", keep: ["Kampot"] });
```

Further tries, long texts and the second provider are taken care of. When it fails, let the error through: it already says whether the run is worth another try.

### Remembering something about a record

`services.records.notes(model, id)` and `setNotes(model, id, value)` keep up to 200 KB of JSON for each record, that only this app reads. Auto Translate uses them to tell its own translations from the ones a person wrote. They are deleted with the record.

### Started by an extension

An extension of the project can run an app on a record and wait for the answer: `services.apps.run("auto-translate", { model, id, input })`. The app gets `event: "manual"`, `ctx.input` is what the extension sent, and what it returns with `{ type: "respond", data }` is the answer.

Each one works only if `app.json` asks for the permission.

## When something goes wrong

- Throw an `Error`: the run fails and is tried again later (after events).
- Trying again would not help, for example a wrong key: `throw Object.assign(new Error("Wrong key"), { retry: false })`.
- A `request` or `graphql` action does this by itself: it tries again after a 429 or a 5xx, not after other errors.

When a run is tried again, it starts from the top. **Make it safe to repeat**: check whether the work is done already, and put the action that must not happen twice last.

## Limits

- An app carries all its code: Node's own modules (`node:crypto`) and its own files, no npm packages. If you need one, bundle it into `index.js`, for example with esbuild.
- Do not keep data in variables between runs: the server can restart. Use settings, or a model.

## Tests

`runApp` runs an app without Stingray. Nothing leaves your computer: `respond` answers every HTTP call.

```js
import { runApp } from "../../testing/index.js";

const { actions, requests, writes, log } = await runApp("order-mail", {
  event: "afterCreate",
  model: { name: "orders", fields: [{ name: "email", type: "string" }] },
  record: { id: 1, email: "ada@example.com" },
  settings: { apiKey: "test" },
  options: { to: "email" },
  respond: (url, init) => ({ ok: true }),
});
```

`actions` is what `run()` returned. `writes` is what it changed through `services`.
