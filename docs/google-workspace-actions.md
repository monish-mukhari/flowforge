# Google Calendar, Docs and Forms

Enable the Google Calendar, Docs and Forms APIs in the Google Cloud project used by FlowForge. All three use the existing Google OAuth client. Register these paths under the deployment's public origin and configure consent for each service.

| Connection | Callback path | API permissions |
| --- | --- | --- |
| Calendar | /api/v1/connections/oauth/google-calendar/callback | calendar.events |
| Docs | /api/v1/connections/oauth/google-docs/callback | documents |
| Forms | /api/v1/connections/oauth/google-forms/callback | forms.body.readonly, forms.responses.readonly |

The API permissions use the https://www.googleapis.com/auth/ prefix. Each connection requests OpenID and email for account identity. Connect each service separately in Connections or the builder.

- [Calendar](https://developers.google.com/workspace/calendar/api/v3/reference/events/list) lists, reads and creates events. Leave Calendar ID blank for the primary calendar. Enter timestamps with seconds and a time zone.
- [Docs](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate) creates blank documents, reads first-tab paragraphs and appends text. Map documentId from the creation step into later actions.
- [Forms](https://developers.google.com/workspace/forms/api/reference/rest/v1/forms.responses/list) reads form details and individual or paginated responses. Submission triggers are still pending.

Calendar and Forms list up to ten results per request. Pass nextPageToken into Page token to continue. Results are limited to 64,000 serialized characters. Verify uncertain writes in Google before replaying.
