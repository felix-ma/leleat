# Shared substitution workspace

`POST /functions/v1/leleat-substitutions` takes `Content-Type: application/json` and `x-leleat-edit-token: <64 hex characters>`. The token is case-sensitive. There are no accounts or JWT requirements. Browser preflight (`OPTIONS`) needs no token. Both actions require the token; the shared token grants read and write access to the entire workspace.

- `{"action":"load"}` loads the current state.
- `{"action":"save","dishId":"dish-key","selection":null}` stores an explicit cancellation. An object selection has exactly `candidate` and boolean `confirmed`.
- Set `restore: true` with `selection: null` to remove the override and use the base behavior again.
- A save can also include `custom: Candidate` (upsert by ID) and/or `preference: { "key": "match-key", "candidateId": "candidate-key" }` (upsert; use `null` for `candidateId` to remove the preference). Changes in one save are atomic.
- A candidate has `id`, `name`, `ingredients`, `method`, `tags`, `replaces`, and optionally `mealPeriods` and `categories`. `method` can be empty; the list fields contain strings. Unknown fields are rejected. Bodies are limited to 32 KiB, lists to 64 items, and total workspace JSON to 2 MiB (a save beyond that returns 409 without changing state).

Successful requests return `{"state":{"overrides":{},"custom":[],"preferences":{}}}` with the current contents. Errors use `{"error":"<code>"}`. In particular, 401 means an invalid/missing edit token, while 503 means the function is missing valid server configuration. Overlapping writes to different keys are preserved; a later write to the same key wins.

## Setup and tests

Apply the SQL migration to the selected Supabase project before deploying the function. Set the server-side `LELEAT_EDIT_TOKEN` secret to a randomly generated 32-byte value encoded as 64 hexadecimal characters (for example, created with `openssl rand -hex 32`). Keep it out of the repo and frontend build settings. The function uses Supabase-provided `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; never give clients the service role key. The function config sets `verify_jwt = false`; the corresponding CLI deployment flag is `--no-verify-jwt`.

Set `VITE_SUPABASE_URL` to the project HTTPS URL when starting Vite or building the site. Keep the token out of Vite variables. Open the site's URL with a fragment `#edit=<token>` once per trusted device. The app removes the fragment and retains the token in that browser's local storage. Use “退出编辑” or clear site data to remove it from the browser; rotate the server secret to revoke previously shared links. Anyone with the link has read/write access, so share it privately. Without the link the public site uses static data and never reads the private workspace.

Run the Edge handler tests with `deno test supabase/tests/leleat-substitutions.test.mjs` or with Node 24+: `node --test supabase/tests/leleat-substitutions.test.mjs`. Run the SQL assertions as the migration owner against a migrated **local** database: `psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/leleat_substitutions.sql`. The SQL assertions test permissions, save, restore, cancellation, custom upsert, and rollback on a capacity error, then roll back all test changes.
