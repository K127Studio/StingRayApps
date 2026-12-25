# `app.json`

What people see before they install the app, and what the app needs. Start it with `"$schema": "../../app.schema.json"` and your editor explains every property.

## How it looks

| | |
| --- | --- |
| `id` | Same as the folder. Never changes. |
| `version` | `1.0.0`. Raise it with every change you publish. |
| `name`, `summary`, `description`, `author`, `category`, `homepage` | `description` is plain text; `\n\n` starts a paragraph |
| `icon`, `screenshots` | Files in the folder: `svg`, `png`, `jpg`, `webp` |
| `background` | `"#0e7490"`, or two colours for a gradient. Text on it turns black or white by itself. |
| `links` | Buttons to your site: `[{ "label": "Support", "url": "https://…" }]` |
| `pricing` | `{ "type": "paid", "label": "From €9 a month", "url": "https://…" }`. Types: `free`, `paid`, `freemium`. |

Payments happen on your site. Stingray shows the price and the button, nothing else: your service decides what a token is allowed to do.

## `settings` and `options`

`settings` are asked once, when the app is installed. Only your app can read them.
`options` are asked for each model the app is connected to.

```json
{ "key": "tone", "label": "Tone", "type": "select", "default": "neutral", "options": [{ "value": "neutral", "label": "Neutral" }] }
```

| Type | You get |
| --- | --- |
| `text`, `textarea`, `url`, `email`, `color` | text |
| `number`, `boolean` | number, true or false |
| `select`, `multiselect` | one value, a list of values; need `options` |
| `json` | the parsed value |
| `model` | the name of a model |
| `secret` | text, stored encrypted. `settings` only. |
| `field`, `fields` | names of fields of the connected model. Narrow them with `fieldTypes` and `translatable` (fields with languages, of either kind). `options` only. |
| `locales` | languages of the connected model, without the main one. `options` only. |

All of them take `help`, `placeholder`, `required`, `default`, and:

- `group`: a heading above the first input of a group
- `showIf`: `{ "mode": "advanced" }` asks only while another input has that value
- `min`, `max`: for `number`
- `of`: `field`, `fields` and `locales` pick from another model, the one chosen in an option of type `model`: `{ "key": "title", "type": "field", "of": "targetModel" }`
- `relations`: `true` lets a `field` be the column of a relation too
- `variables`: for `text` and `textarea`, `["event", "request.ip"]` shows `{{event}}` and `{{request.ip}}` buttons, followed by the fields of the model. Your app replaces them: [apps/s3-logger/line.js](../apps/s3-logger/line.js) shows how.
- `events`: `["afterUpdate"]` asks an option only when one of these events is picked

Do not ask what the events already say. If "After update" is ticked, a switch "Also run on updates" is noise.

## When it runs

- `events`: what the app can do something useful with. The admin picks among them.
- `defaultEvents`: the ones ticked at first
- `requires`: `{ "i18n": true, "drafts": true }` limits which models it can be connected to
- `timeoutMs`: 60000 when left out
- `minEngine`: oldest Stingray version it works with

## `permissions`

People see these before installing. Ask for as little as you can.

```json
{ "network": ["api.example.com"], "records": "read", "email": true, "media": true, "ai": true }
```

- `network`: hosts, `*.example.com`, or `{settings.shopUrl}` for the host of a `url` setting. `*` means any site and makes people suspicious.
- `records`: `none`, `read` or `write`. `set` and `reject` need nothing.
- `ai`: write and translate with the AI chosen in Settings → AI: `services.ai`. Never ask for a key of your own for that.
- `request`: see who made the request: IP address, device, account. This is personal data: say in the description where it goes.

They limit what Stingray does for the app. They are not a sandbox: that is why apps in the catalog are read by a person first.
