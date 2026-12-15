# Passhole

Practice safe credential sharing. Create a short-lived link for a password or private note without an account.

## Local preview

Use Node.js 24.7 or later in the 24.x series. Install dependencies with `npm ci --ignore-scripts`, then run `npm start` and open http://127.0.0.1:4173/. Loopback links cannot reach another person's computer. Use test data.

1. Enter a secret and create a link. The defaults are one view and 24 hours.
2. Optionally add a unique passphrase and send it through a separate channel. Copy the link and send it over a trusted private channel. You can close the sender tab immediately.
3. Open the link in a different browser on the same machine and click Reveal secret. No recipient setup is required.

Run `npm test` for the API and cryptographic checks and `npm run test:browser` with Chrome installed for the end-to-end test. Both suites use isolated in-memory databases.

## Security model

- Each new link carries a fresh 256-bit random seed in its URL fragment. Web Crypto HKDF-SHA-256 derives a non-exportable AES-256-GCM key and a separate lookup token with distinct labels. Each message has a fresh 96-bit IV and 128-bit authentication tag. The browser clears the fragment from the address bar. The server receives the token at creation and again at reveal. It never needs the seed.
- This asynchronous flow uses symmetric encryption. There is no public-key exchange between users. [NIST discusses the quantum security of AES-256](https://csrc.nist.gov/Projects/Post-Quantum-Cryptography/faqs). Anyone who gets an unprotected link can reveal the secret. The channel used to share it needs its own protection. A malicious server could change the JavaScript, and recipients can keep copies.
- New protected links use the p2 format. They keep the p1 encryption algorithm and add an independent availability identifier. PBKDF2-HMAC-SHA-256 with 600,000 iterations and the random link seed as salt precedes HKDF. The passphrase is normalized to NFC. A wrong phrase changes the lookup token and cannot use a valid view. Use a long random phrase. A party with both link and database material can check guesses offline. The browser never uploads the phrase.
- Revealed text clears after 60 seconds. Drafts and generated links clear after five minutes of inactivity. Background browsers may delay timers, so focus and visibility changes recheck deadlines. Clear now removes the displayed result. Clipboard contents and password manager history are outside the app’s control.
- The original unversioned AES links are still readable. The experimental request and reply link format required an existing live request tab and is retired.
- For the standalone local preview, SQLite stores the token, IV and authenticated ciphertext, expiration time, and remaining views in passhole.sqlite. A conditional update counts the reveal and a trigger deletes the final row in the same statement. Expired records become unreadable at the deadline and are pruned on startup and once per minute while running. Deletion cannot guarantee physical erasure from disks or backups.
- The reader replaces the fragment with `/opened` and sends a non-consuming status request before offering a reveal. Ordinary links use a hash of the lookup token. Protected p2 links use a separate hash derived from the random link seed so the check works without a passphrase. Older p1 links require the passphrase before availability can be determined. Reloading the sanitized reader page cannot recover the key. Open the original link to use any remaining views.
- Only an explicit reveal requests ciphertext. A lost response can cost a view. JavaScript cannot guarantee constant-time execution or secure memory erasure. Clipboard history, browser extensions, compromised devices and malicious changes to the served JavaScript remain risks.
- There are no analytics or third-party requests. The server sees request timing, payload size and link settings. Client-side encryption does not authenticate the sender or recipient.

## Amplify Gen 3

The Node adapter packages `amplify-server.js` and serves the UI and API from the same origin. The hosted server requires the Amplify database connector. It cannot fall back to SQLite. Authentication for the app is disabled. The server uses the database owner role, and the browser-facing roles have no privileges on the secrets table. The local lint warning `no_api_grant public.secrets` is intentional.

PostgreSQL locks the row for each reveal and rechecks the deadline after acquiring the lock. The transaction commits the decrement or final deletion before the server sends ciphertext. Expired rows are inaccessible immediately. Cleanup runs every five minutes while the server is active, on creation, or on a reveal of the expired record. The optional external schedule covers idle compute. During idle periods expired ciphertext can remain in storage. Backups may retain deleted rows.

### Reproduce locally

Install Docker, Chrome, Node.js 24 and an AWS CLI with `amplifygen3`. Run these commands from the repository root.

```sh
npm ci --include=dev --ignore-scripts
npm test
npm run test:browser
aws amplifygen3 local init --type fullstack --skip-install
aws amplifygen3 local run
```

On an initialized checkout, skip init. Use the frontend port shown by the CLI. In a second terminal run `npm run test:amplify` to build the artifact, check asset inclusion, exercise two server instances against local Postgres, and test the sender-first browser flow. Use `aws amplifygen3 local stop` when finished. Keep local credentials, SQLite files, and the generated build directory out of source control.

### Ship to preview

Check the AWS identity and region. Review the working tree, including uncommitted files. The first preview deployment creates the app and its managed database in that region. The CLI applies migrations from `migrations/`. Use a new migration for each subsequent schema change.

```sh
aws amplifygen3 app list
npm run build
aws amplifygen3 deploy -e preview
aws amplifygen3 app get --app passhole --output json
aws amplifygen3 migration list --env preview
```

Confirm the backend reports READY. Use the HTTPS URL printed by the deployment. Verify with synthetic data that the sender can close the browser, a fresh browser can reveal once, and a retry fails. Check the live HTTPS origin, CSP, no-store headers, TLS negotiation and database access. Local tests cannot verify the cloud proxy or hybrid post-quantum TLS support.

Before production, verify forwarding at the edge, log redaction, backup retention, cleanup scheduling and alert delivery. Review the deployment role and arrange an independent security assessment before sending real credentials. See [operations](ops/README.md).

Production uses a separate database. After validating preview and authorizing production, deploy the same tested source with `aws amplifygen3 deploy -e production`. Links remain tied to their original environment.
