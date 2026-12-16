import { tokenRuntime } from "../../shared/token-runtime";
import { linearDefinition } from "./definition";

export const runtime = tokenRuntime(
  linearDefinition,
  async ({ token, op, fields: input, request }) => {
    if (op === "issues") {
      const data = await request({
        url: "https://api.linear.app/graphql",
        headers: { Authorization: token },
        body: {
          query:
            "query { issues(first:20) { nodes { id identifier title url } } }",
        },
      });
      return { items: data.data.issues.nodes };
    }
    const check = op === "test";
    const headers = { Authorization: token };

    const url = "https://api.linear.app/graphql";
    const fields = "id identifier title url description";
    const body = check
      ? { query: "query { viewer { id } }" }
      : op === "teams"
        ? { query: "query { teams(first:100) { nodes { id key name } } }" }
        : op === "get_issue"
          ? {
              query: "query($id:String!){issue(id:$id){" + fields + "}}",
              variables: { id: input.issueId },
            }
          : {
              query:
                "mutation($input:IssueCreateInput!){issueCreate(input:$input){success issue{" +
                fields +
                "}}}",
              variables: {
                input: {
                  teamId: input.teamId,
                  title: input.title,
                  description: input.description,
                },
              },
            };
    const data = await request({ url, body, headers });
    if (check) {
      if (!data.data?.viewer?.id) throw new Error();
      return { connected: true };
    }
    if (op === "teams") {
      const teams = data.data.teams.nodes;
      return { teams, count: teams.length };
    }
    const issue =
      op === "create_issue" ? data.data.issueCreate.issue : data.data.issue;
    if (!issue?.id) throw new Error();
    return {
      id: issue.id,
      identifier: issue.identifier,
      title: issue.title,
      url: issue.url,
      description: String(issue.description ?? "").slice(0, 32000),
    };
  },
);
