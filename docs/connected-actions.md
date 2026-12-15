# Connected actions

Choose an app in the workflow builder, select the event, then select a saved connection or add one in Setup. You can also add, test, share, or remove connections in **Connections**. A connection test reads account or webhook details. It does not send a message or create a task.

| App                                                              | Credential                                                                 | Actions                                    | Useful output fields                |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------- |
| [GitHub](https://docs.github.com/en/rest/issues/issues)          | Personal access token with access to the repository and Issues permissions | Create issue, get issue, add issue comment | number, url, title, body            |
| [Linear](https://linear.app/developers/graphql)                  | Personal API key                                                           | List teams, create issue, get issue        | teams, identifier, title, url       |
| [Todoist](https://developer.todoist.com/api/v1/)                 | Personal API token                                                         | Create, get, complete, reopen task         | taskId, title, projectId, completed |
| [Telegram](https://core.telegram.org/bots/api)                   | Bot token from BotFather                                                   | Send message, get chat                     | chatId, messageId, text             |
| [Discord](https://docs.discord.com/developers/resources/webhook) | Incoming channel webhook URL from discord.com                              | Send message with optional display name    | channelId, messageId, text          |

Use **Insert data** in Configure to fill in fields from earlier steps. For example, use the subject of an incoming email as a GitHub issue title and the email snippet as the description. Use the issue URL in a subsequent Telegram message.

- GitHub expects a repository in the form `owner/repository`. Supply the issue number when reading or commenting.
- Linear lists up to 100 teams. Use the team ID for creation and an issue ID or identifier for lookup.
- Todoist accepts an optional project ID and a due date such as “tomorrow at 10am”. Completing recurring tasks can advance the due date.
- Telegram expects a numeric chat ID or a channel username. The bot must have permission to post to that chat.
- Discord posts to the webhook's configured channel. Mention notifications are disabled.

Keep tokens and webhook URLs in the encrypted connection form. A workflow stores the connection ID. Choose a new connection after importing a template. The Test step runs the selected action against the connected account, so review the destination and data before confirming a write. If the result of a write is unknown, inspect the destination before replaying it.

These five integrations provide actions. Use an existing trigger such as Gmail, a schedule, or a webhook to start the workflow.

For Notion integration-token actions and Google Drive OAuth actions, see
[document and data actions](document-and-data-actions.md). The same guide covers
the JSON, CSV and Data Store built-in actions.
