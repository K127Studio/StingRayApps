# Stingray Apps

The apps people install from the **Apps** page of [Stingray](https://github.com/K127Studio/StingRay), and everything you need to write one.

An app is a folder with a description (`app.json`) and a function (`index.js`). When something happens to a record, Stingray calls the function with the record, the schema of its model and the app's own settings. The function returns what to do.

```js
export default {
  run({ model, record, settings, options }) {
    return { type: "request", url: settings.url, json: { model: model.name, title: record[options.title] } };
  },
};
```

You never need to know the models: the admin connects the app to a model and tells it which field is which.

## Your first app

You need Node 22.18 or newer. There is nothing to install.

```sh
npm run new order-mail                          # or: npm run new order-mail vendor
npm run check order-mail                        # finds mistakes in app.json and in the code
node --test apps/order-mail/index.test.js       # runs it without Stingray
npm run link order-mail ../my-stingray-project  # try it in a real admin
```

After `link`, open **Apps** in that project's admin and install the app. Edits to `index.js` work from the next run. Edits to other files it imports need a server restart.

Two templates:

- `basic`: calls a web address when a record is created.
- `vendor`: for a company with its own service. The admin signs up on your site and comes back with a token; the app has your colours, links and price.

Your editor completes and checks `app.json` through `$schema`, and `index.js` through the types in [types/stingray.d.ts](types/stingray.d.ts).

## Guides

- [docs/run.md](docs/run.md): what `run()` receives and what it can return
- [docs/app-json.md](docs/app-json.md): settings, options, colours, links, prices, permissions
- [docs/connect.md](docs/connect.md): "Connect your account" with a token from your site
- [docs/publish.md](docs/publish.md): getting an app into the catalog, from here or from your own repository

## In this repository

| Folder | |
| --- | --- |
| `apps/` | The apps. [auto-translate](apps/auto-translate), [ai-text](apps/ai-text), [s3-logger](apps/s3-logger) and [delete-guard](apps/delete-guard) are good examples. |
| `vendors/` | Apps that live in other people's repositories |
| `templates/` | What `npm run new` copies |
| `testing/` | Runs an app without Stingray |
| `registry.json` | The catalog Stingray reads. Written by `npm run registry`, never by hand. |
