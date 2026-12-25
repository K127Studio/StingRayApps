# Publishing

An app is listed after a pull request is read and merged. Stingray servers see the change within about ten minutes, and admins get an **Update** button. Nothing updates by itself.

## In this repository

1. Put the app in `apps/<id>/`, with a test.
2. Run `npm run check`, `npm test` and `npm run registry`.
3. Open a pull request, `registry.json` included.

Apps in `apps/` are shown as made by the Stingray team, so this is for apps the team will maintain. Yours stays in your own repository:

## In your own repository

Your app lives where you want, under your licence. Here you add one file, `vendors/<id>.json`:

```json
{
  "base": "https://raw.githubusercontent.com/acme/stingray-app/3f2a9c1d.../",
  "files": ["app.json", "index.js", "icon.svg"]
}
```

`base` is a folder at a fixed commit, not a branch. `files` lists everything the app needs. Run `npm run registry` and open a pull request.

To develop it, clone this repository, work in `apps/<id>/` with all the tools, and copy the folder to your own when it is ready.

For an update, send a new pull request with the new commit.

## Rules

- **A version never changes.** Any difference needs a higher `version`; `npm run registry` checks it. The catalog holds the SHA-256 of every file and Stingray refuses files that do not match, so nobody can swap the code after it was read.
- Code must be readable. Bundled code is fine if the pull request says where the source is.
- The description says what data leaves the site and where it goes.
- No tracking, no code downloaded while running, no permission the app does not use.

## A private catalog

A catalog is a JSON file at an https address. A company, or a vendor who does not want to be listed here, can have their own: fork this repository, run `npm run registry`, and set on the Stingray server:

```sh
STINGRAY_APP_REGISTRIES=https://apps.example.com/registry.json,https://raw.githubusercontent.com/K127Studio/StingRayApps/main/registry.json
```

If two catalogs offer the same id, the first one wins.
