import { Router } from "express";
import { registerWorkflowTests } from "./workflows/tests";
import { registerWorkflowDrafts } from "./workflows/drafts";
import { registerWorkflowPublishing } from "./workflows/publishing";
import { registerWorkflowRuns } from "./workflows/runs";
import { registerWorkflowManagement } from "./workflows/management";

const router = Router();
// Keep static paths before the final /:zapId route.
registerWorkflowTests(router);
registerWorkflowDrafts(router);
registerWorkflowPublishing(router);
registerWorkflowRuns(router);
registerWorkflowManagement(router);

export const zapRouter = router;
