# CrossPoint Clippings

Obsidian plugin that imports the highlights stored on a **crosspoint-sync** server into your vault -
**one note per book**, grouped by chapter, incrementally synced (edits and deletions included).
No Readwise, no third-party service.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/gstltfbrk)

## Setup

1. Install the plugin (copy `main.js`, `manifest.json`, `styles.css` into `<vault>/.obsidian/plugins/crosspoint-clippings/`).
2. In the settings, fill in:
   - **Server URL** - your own instance, whatever it is:
     - hosted service: `https://sync.crosspointreader.com`
     - self-hosted: `https://sync.my-vps.tld`, `http://192.168.1.10:8080`, or behind a reverse proxy sub-path `https://my.tld/crosspoint`
     - a missing scheme defaults to `https://`; trailing slashes are ignored.
   - **Username** and **Password** (or directly the **auth key**).
3. Click **Test**, then run the command **CrossPoint: Sync clippings** (or use the ribbon icon).

> Only the MD5 hash of your password (the KOSync auth key) is stored in `data.json`. That key is equivalent to a credential - keep your vault private.

## Commands

- **Sync clippings** - incremental (delta) sync.
- **Resync everything (ignore cursors)** - resets cursors, keeps the cache, regenerates all notes.

Optional: sync on startup, periodic sync (minutes).

## Notes

Each book gets `<folder>/<title>.md` with front-matter (`crosspoint_document` is the stable key - renaming the
note by hand is safe; a title change on the server renames it). Everything between
`%% BEGIN CROSSPOINT CLIPPINGS %%` and `%% END CROSSPOINT CLIPPINGS %%` is regenerated at each sync; anything
you write outside is preserved. Every highlight has a block id: `[[Book#^cp-<id>]]`.

Templates (Mustache-like: `{{var}}`, `{{{var}}}`, `{{var|yaml}}`, `{{#x}}…{{/x}}`, `{{^x}}…{{/x}}`):

- note: `title author filename document coverUrl lastSyncISO clippingsCount` and `{{{clippings}}}` (managed zone)
- highlight: `text note chapter color id spine page createdDate createdISO createdTimestamp start_offset timestamps`

## Development

```bash
npm install
npm test        # vitest (fake server + fake vault, no network)
npm run build   # type-check + bundle main.js
npm run lint
```

## Support the project

If this plugin is useful to you, you can support me by buying me a coffee 🙌

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/gstltfbrk)
