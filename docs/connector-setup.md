# Application connections

## Configure sign-in

Enter only the credentials for apps you want to enable in the deployment's private environment. Use [.env.example](../.env.example) for local development and [.env.production.example](../.env.production.example) for production. Keep values out of version control and client-side settings. Restart the API and background services after changing secrets. Run migrations and seed the action catalog when deploying the new version.

Set the public base URL with `APP_PUBLIC_URL`. Register a separate callback for each connector key, including all four Microsoft keys if enabling all four apps. For example, the Outlook callback on the current site is

```text
https://flowforgeautomation.duckdns.org/api/v1/connections/oauth/outlook/callback
```

Replace only `outlook` with the exact key below. Use a different hostname for other installations. Trello uses a signed temporary request and supplies its callback with state dynamically. Register the application origin where required. Configure the provider permissions listed in [services.ts](../packages/connectors/src/providers/business/services.ts) and enable any required product access in the provider console.

| App identifier | Server secret | Callback keys |
| --- | --- | --- |
| `MICROSOFT_CLIENT_ID` | `MICROSOFT_CLIENT_SECRET` | `outlook`, `excel`, `teams`, `onedrive` |
| `AIRTABLE_CLIENT_ID` | `AIRTABLE_CLIENT_SECRET` | `airtable` |
| `ASANA_CLIENT_ID` | `ASANA_CLIENT_SECRET` | `asana` |
| `CLICKUP_CLIENT_ID` | `CLICKUP_CLIENT_SECRET` | `clickup` |
| `GITLAB_CLIENT_ID` | `GITLAB_CLIENT_SECRET` | `gitlab` |
| `DROPBOX_CLIENT_ID` | `DROPBOX_CLIENT_SECRET` | `dropbox` |
| `CALENDLY_CLIENT_ID` | `CALENDLY_CLIENT_SECRET` | `calendly` |
| `STRIPE_CLIENT_ID` | `STRIPE_CLIENT_SECRET` | `stripe` |
| `HUBSPOT_CLIENT_ID` | `HUBSPOT_CLIENT_SECRET` | `hubspot` |
| `WORDPRESS_CLIENT_ID` | `WORDPRESS_CLIENT_SECRET` | `wordpress` |
| `JIRA_CLIENT_ID` | `JIRA_CLIENT_SECRET` | `jira` |
| `MAILCHIMP_CLIENT_ID` | `MAILCHIMP_CLIENT_SECRET` | `mailchimp` |
| `RAZORPAY_CLIENT_ID` | `RAZORPAY_CLIENT_SECRET` | `razorpay` |
| `WHATSAPP_CLIENT_ID` | `WHATSAPP_CLIENT_SECRET` | `whatsapp` |
| `SUPABASE_CLIENT_ID` | `SUPABASE_CLIENT_SECRET` | `supabase` |
| `TRELLO_CLIENT_ID` | `TRELLO_CLIENT_SECRET` | `trello` |
| `SHOPIFY_CLIENT_ID` | `SHOPIFY_CLIENT_SECRET` | `shopify` |

- Use Stripe Connect's client ID and the corresponding secret API key. Keep both in the same environment. Razorpay defaults to `RAZORPAY_MODE=test`. Only use `live` for an approved live connection.
- Trello uses its app key and secret. WhatsApp uses the Meta application credentials and optionally `WHATSAPP_CONFIG_ID` for a configured login. WordPress targets WordPress.com.
- Shopify also requires `SHOPIFY_SHOP`, such as `example.myshopify.com`. WooCommerce requires only `WOOCOMMERCE_STORE_URL`, such as `https://store.example.org`. Its server must be able to POST to the public `woocommerce` callback. Each store connector supports one store per deployment and reads orders and products. Reconnect after changing the store.
- OpenRouter uses an authorization code with PKCE and no app credentials. The callback key is `openrouter`.
- [Calendar, Docs and Forms](google-workspace-actions.md) reuse `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` with separate callbacks. Notion uses `NOTION_CLIENT_ID` and `NOTION_CLIENT_SECRET`.
- **Sign in with** starts provider authorization. Configure the shared OAuth credentials on the server first. Missing deployment credentials produce an administrator setup message. Personal OAuth apps are optional for providers that support them. First test a connection with a low-privilege account and a read action. Writing actions can change remote accounts and AI calls can incur charges. The automated provider tests use simulated responses.
- Disconnecting removes local access. For the new business and AI apps, only Dropbox also has a remote revoke request here. Remove any remaining grants or generated keys from the provider account when retiring a connection.

## Account login and failure email

Google account login uses the same `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as the Google connectors. Add `https://flowforgeautomation.duckdns.org/login` to the authorized redirect URIs for the current deployment. For another deployment use its public origin followed by `/login`. Keep all connector callbacks registered separately. Existing users link Google in security settings before signing in with it.

For optional workflow failure emails, configure `ALERT_FROM`, `SMTP_ENDPOINT`, `SMTP_PORT`, `SMTP_USERNAME` and `SMTP_PASSWORD` on the sweeper. Use an approved sender address. Port 465 uses implicit TLS. The default port is 587. Enable notifications in [Operations](operations-and-builder.md) and verify the owner's email address.

## Per-account credentials

Anthropic, Groq, Mistral, Ollama Cloud, ElevenLabs, Deepgram, Pinecone and Qdrant use user-supplied keys in Connections. Qdrant also needs `QDRANT_CLOUD_URL` set to an HTTPS cluster origin under `cloud.qdrant.io`. The chat apps list models and generate text. ElevenLabs reads voice and history metadata. Deepgram takes a media URL. Pinecone and Qdrant accept embedding vectors for queries.

Set `POSTGRES_CONNECTOR_HOST` or `MYSQL_CONNECTOR_HOST` to a dedicated database host name. The connectors use TLS with certificate verification on ports 5432 and 3306 respectively. Do not point them at the FlowForge application database. Restrict each login to the tables and columns the workflow is allowed to read. Enter database, username and password in Connections. Database and Qdrant credentials are bound to the configured destination when saved. Reconnect after changing a host or cluster URL.

Both connectors list up to 50 tables and return up to 25 rows from one equality lookup. PostgreSQL uses the public schema. Names must start with a letter or underscore and use up to 63 ASCII letters, digits or underscores. The lookup value is bound separately. There is no arbitrary SQL action. Results are subject to the 64,000-character limit.

## Local document actions

Documents extracts HTML text, parses XML without DTDs, splits non-empty lines, matches RE2 patterns, converts UTF-8 to and from standard base64 and creates a PDF from printable ASCII. PDF creation accepts up to 4,000 characters and five pages. Text extraction reads up to 50 pages from a base64 PDF. Scanned images need separate OCR. Documents also converts base64 to and from hexadecimal bytes. List results are capped at 1,000 entries. These actions require no remote account.
