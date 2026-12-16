import { registerWooCallback } from "./connections/woo-callback";
import { Router } from "express";
import { registerConnectionCatalog } from "./connections/catalog";
import { registerConnectionResources } from "./connections/resources";
import { registerOAuthResult } from "./connections/oauth-result";
import { registerConnectionManagement } from "./connections/management";
import { registerOAuthStart } from "./connections/oauth-start";
import { registerOAuthCallback } from "./connections/oauth-callback";

const router = Router();
registerConnectionCatalog(router);
registerConnectionResources(router);
registerOAuthResult(router);
registerConnectionManagement(router);
registerOAuthStart(router);
registerWooCallback(router);
registerOAuthCallback(router);
export const connectionRouter = router;
