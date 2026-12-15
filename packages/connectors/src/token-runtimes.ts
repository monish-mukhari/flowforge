import type { TokenApp } from "./token-connections";
import type { HostActionRuntime } from "./host-types";
import { runtime as github } from "./providers/github/execute";
import { runtime as linear } from "./providers/linear/execute";
import { runtime as todoist } from "./providers/todoist/execute";
import { runtime as telegram } from "./providers/telegram/execute";
import { runtime as discord } from "./providers/discord/execute";
import { runtime as notion } from "./providers/notion/execute";
const runtimes = {
  github,
  linear,
  todoist,
  telegram,
  discord,
  notion,
} satisfies {
  [K in TokenApp]: HostActionRuntime & {
    key: K;
    test: (token: string) => Promise<unknown>;
  };
};
export const tokenRuntimes = Object.values(runtimes);
export function testTokenConnection(app: TokenApp, token: string) {
  return runtimes[app].test(token);
}
