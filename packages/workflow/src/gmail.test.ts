import { describe,expect,it } from "vitest";
import * as legacy from "./gmail";
import * as canonical from "@repo/connectors/providers/google/gmail/client";
describe("legacy integration imports",()=>{it("preserves the canonical exports",()=>{expect(legacy).toEqual(canonical);});});
