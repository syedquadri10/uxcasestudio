# uxcasestudio

UX Case Studio is a static GitHub Pages app. It saves edits in the current
browser automatically and can optionally sync projects to a private Cloudflare
D1 database (SQLite-compatible), so you do not need to edit and commit
`data.json` after every change. `data.json` remains the initial-data fallback
and JSON backup/restore remains available.

## Enable cloud sync (one-time setup)

1. Create a Cloudflare D1 database and install Wrangler if needed:

   ```sh
   npx wrangler d1 create ux-case-studio
   ```

2. Copy the returned database ID into `cloud-worker/wrangler.toml`, replacing
   `REPLACE_WITH_DATABASE_ID`.
3. Create the table and set a long, unique sync token:

   ```sh
   npx wrangler d1 execute ux-case-studio --remote --file=cloud-worker/schema.sql --config=cloud-worker/wrangler.toml
   npx wrangler secret put UX_SYNC_TOKEN --config=cloud-worker/wrangler.toml
   ```

   Enter the same token when the app asks for it. The token grants access to
   the projects in this database; keep it private.
4. In `cloud-worker/wrangler.toml`, replace `ALLOWED_ORIGIN = "*"` with your
   GitHub Pages origin (for example `https://your-user.github.io`). For a
   custom domain, use that exact origin including `https://`.
5. Deploy the Worker:

   ```sh
   npx wrangler deploy --config=cloud-worker/wrangler.toml
   ```

6. Open UX Case Studio, choose **Connect Cloud Storage**, and enter the Worker
   URL ending in `/api/data` (for example
   `https://ux-case-studio-data.<account>.workers.dev/api/data`) and the token.
   The current `data.json` is copied into D1 only if the database is empty.

After connecting, edits are saved locally immediately and synced to D1
automatically. Cloud data is loaded on subsequent visits and can be refreshed
with **Reload Cloud / Repo**. Revision checks prevent one browser from silently
overwriting changes made in another. If a conflict is reported, reload cloud
data before continuing; export a JSON backup first if you need to preserve
unsynced edits.

The Worker token is stored in this browser's local storage. Do not configure
cloud sync on a shared or untrusted device. D1 has a per-row size limit, so
large embedded images may need to be reduced; use **Backup JSON** for an
additional copy of your work.

Without cloud sync, the existing behavior is unchanged: browser-local
autosaving plus loading the published `data.json` file.
