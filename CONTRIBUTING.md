# Sharing a complemento or a theme

## 1. Export it

In Yggdrasil, right-click your complemento in the sidebar and choose **Export as package…**. The app refuses when:

- its files mention a key, a password, a path of your computer (`/Users/you/...`) or a private network address;
- it asks for `fs`, `fs:write`, `panes` or `gateway:*`, or its code calls those APIs even if the manifest does not say so.

Fix what it lists and export again. Strip anything personal from the code and the README before you share it.

## 2. Add the folder

```
complementos/<id>/
  package.yggpkg.json   the file you exported
  meta.json
  README.md             what it does, with a screenshot if it helps
```

The folder name must be the complemento's `id`.

`meta.json`:

```json
{
  "author": "your-github-user",
  "license": "MIT",
  "tags": ["clock", "productivity"]
}
```

- `author` is your GitHub user name and must be the author of the pull request.
- `license` must be `MIT`. By opening the pull request you agree to share your complemento under it.
- `tags`: up to 8 words in lowercase letters, digits and hyphens.

## 3. Open a pull request

CI runs `npm run validate`, which repeats the checks of the app and also checks who is changing what. A maintainer
reads the code before merging, because other people will run it.

To update your complemento, change its folder and **raise `packageVersion`** in the manifest before exporting. Only the
author or a maintainer can change an existing folder.

## What gets a pull request rejected

- It asks for a permission the catalog does not accept, or hides the use of one.
- It collects data, tries to reach out beyond what its manifest declares, or hides what the code does.
- It is a copy of someone else's work without credit, or it has no clear purpose.
- Minified or obfuscated code: reviewers must be able to read it.

## Sharing a theme

In Yggdrasil, open **Settings → Appearance**, save your colors under **My themes** and click **Export**. Then add:

```
temas/<id>/
  theme.json   the file you exported, renamed
  meta.json
```

The folder name must be the `id` inside `theme.json`. `meta.json` has the same `author`, `license` and `tags` as
above, plus a `description` of at most 200 characters.

A theme is only its four colors and the corner style: CI refuses any other field, and text that cannot be read on the
background. To update one, raise `version` in `theme.json`.

Do not submit themes named after or imitating characters, brands or works that belong to someone else. You can make
one for yourself in the app; it just does not go in the catalog.

## Run the checks yourself

```bash
npm test
npm run validate
```

Node 22 or later. There are no dependencies to install.
