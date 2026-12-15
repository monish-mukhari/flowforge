import type { ConnectorRuntime } from "../../../runtime-types";
import { executeDrive } from "./execute";
export const runtime: ConnectorRuntime = {
  key: "google-drive",
  versions: { 1: executeDrive },
};
