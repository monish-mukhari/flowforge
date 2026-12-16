# FlowForge implementation status

This inventory describes the working tree. Deployment, consent screens and live provider calls are separate checks.

## Building workflows

- The ordered builder has an optional draggable canvas with a minimap and automatic layout. Actions support names, notes, duplication, disabling, clipboard transfer, pinned test output and a 40-change undo history.
- [Routing and recovery](flow-control.md) covers filters, branching, waits, loops, approvals, manual runs, bounded retries and version restore. On error adds a failure path. Child workflows can run in parallel and return results. Flow control can combine values, evaluate a sandboxed JavaScript expression and respond to webhooks.
- The run inspector supports cancellation, replay, recovery from a failed step, restarting from an executed step and JSON log downloads.
- Dashboard onboarding links to starter templates and setup. Examples cover approval before email, order counters, priority routing, webhook receipts, PDF creation, storing extracted text and triage. Templates can be copied to a teammate.

## Apps and data

- [Connection setup](connector-setup.md) lists 21 business apps, nine AI and vector services, PostgreSQL and MySQL. These provide actions. Resource selectors include GitLab, Teams, Jira, Trello, Asana and Supabase.
- [Google Calendar, Docs and Forms](google-workspace-actions.md) use separate connections. Gmail adds profile lookup and new unread and important message triggers. Sheets lists tabs and Drive reports quota.
- Notion adds title search, data source queries, block reads and paragraph creation. Other additions include Slack workspace details, Telegram member counts, Discord channel details, GitHub repositories, Linear issues, Todoist projects and HTTP HEAD and response metadata.
- Documents supports extracting HTML text, XML to JSON, PDF generation and text extraction, RE2 matching, line splitting, base64 and hex conversions. Other utilities cover time zones, rounding, percentages, character counts and text extraction.
- Data Store supports search, CSV transfer, JSON changes with stale-write checks, expiry, an overview and explicit read grants.
- Jona includes classification, summaries, invoice extraction, sentiment, diagnostics, mapping, retrieval context, required output keys, optional memory and local count and sum tools.

## Administration and rollout

[Operations and builder guide](operations-and-builder.md) covers account security, Google login, session revocation, the read API, folders, tags, failure alerts, retention, quotas, execution roles, connection dependencies and the 14-day activity report. It also lists execution limits and deployment checks.

Use the [connector development guide](connector-development.md) when adding providers. Record artwork provenance, test with fixtures, then verify grants, scopes, refresh and revocation with a low-privilege test account.

MFA has been removed. Account login uses password or a previously linked Google identity. Provider sign-in buttons start OAuth directly. API-key integrations remain available for providers that require keys.
