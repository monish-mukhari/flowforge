import { describe,expect,it } from "vitest";
import * as legacy from "./sheets-trigger";
import * as canonical from "@repo/connectors/providers/google/sheets/trigger";
describe("legacy integration imports",()=>{it("preserves the canonical exports",()=>{expect(legacy).toEqual(canonical);});});
