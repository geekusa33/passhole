# Preview operations

## Request limits and privacy

PostgreSQL enforces fixed UTC-minute limits across all running instances. Each address gets 12 create attempts and 60 reveal attempts per minute. Global ceilings are 120 creates and 600 reveals. The per-process request budget and 10,000-row storage limit still apply. SQLite only uses local safeguards. Limits count invalid requests as well as successful ones.

The hosted server takes the last valid positional entry at the end of X-Forwarded-For, falling back to the socket address if that entry is missing or invalid. Verify the trusted CDN hop before changing proxies. Shared networks and additional proxy hops can group unrelated users together. Treat address limits as best effort. Quotas use a per-route, per-minute random HMAC key in PostgreSQL and store hashed buckets. Expired buckets are pruned with housekeeping. These identifiers are pseudonymous. Restrict backup and log access.

Runtime rejection events contain only status and event type. Never log bodies, query strings, credentials, tokens, or share links. Review provider logs and retention separately. Monitor 429 and 503 rates alongside database capacity. A 503 can mean a storage cap or database error.

## Optional stack

Deploy preview.yaml separately in us-east-1 after approval. Use PreviewOrigin from the Amplify deployment, HTTPS without a trailing slash. The stack needs CAPABILITY_IAM. Its Lambda execution role has no AWS API permissions. A five-minute EventBridge schedule sends a POST to /maintenance. This operation accepts no selection criteria, returns no records and can only prune expired data. The database gates cleanups to once per minute. During a total outage cleanup waits for recovery. Expiration checks still apply before every reveal.

The alarms monitor 1,000 web requests per five minutes and Lambda errors or missing samples over ten minutes. Supply AlertEmail for notifications and confirm the SNS subscription. With no recipient the alarms are console-only. MonthlyAccountUSD defaults to zero. A positive value with an email enables an account-wide actual-cost budget, covering all services. This is an alert, not a spending cap. Obtain explicit approval for account-wide scope. Check the Lambda invocation metric after ten minutes and confirm alert delivery before relying on this stack.

## Restore safety

Use a separate offline database branch for forensic restores. Each server checks its branch identifier against the database binding on startup. A mismatch aborts startup. Backups from before this migration have no binding. Never serve restored secrets, replace the binding to permit old data, or copy the secrets or quota tables to a serving branch. Same-branch data imports cannot be detected by this guard. Rebuild the serving database empty from migrations and issue new links. Test that a previously consumed synthetic link stays unavailable. Use a new forward migration for remediation.

## Independent review

Use synthetic secrets and a dedicated test environment. Review cryptographic key separation, the trust boundary around delivered JavaScript, concurrent consumption, expiration, restored data isolation, provider log redaction, and clipboard behavior. Record the tested commit and browser versions. A production release needs its own environment checks.
