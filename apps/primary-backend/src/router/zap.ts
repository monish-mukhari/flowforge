import { registerOperations } from "./workflows/operations";
import { registerWorkflowStore } from "./workflows/store";
import { registerRunControls } from "./workflows/run-controls";
import { Router } from "express";
import { registerWorkflowTests } from "./workflows/tests";
import { registerWorkflowDrafts } from "./workflows/drafts";
import { registerWorkflowPublishing } from "./workflows/publishing";
import { registerWorkflowRuns } from "./workflows/runs";
import { registerWorkflowManagement } from "./workflows/management";

const router = Router();
// Keep static paths before the final /:zapId route.
registerOperations(router);
registerWorkflowTests(router);
registerWorkflowDrafts(router);
registerWorkflowPublishing(router);
registerWorkflowRuns(router);
registerRunControls(router);
registerWorkflowStore(router);
registerWorkflowManagement(router);

export const zapRouter = router;
