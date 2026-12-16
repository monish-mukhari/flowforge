import { registerSecurity } from "./accounts/security";
import { Router } from "express";
import { registerSignUp } from "./accounts/registration";
import { registerSessions } from "./accounts/sessions";
import { registerVerification } from "./accounts/verification";
import { registerPasswords } from "./accounts/passwords";
import { registerProfile } from "./accounts/profile";
import { registerWallet } from "./accounts/wallet";

const router = Router();
registerSignUp(router);
registerSecurity(router);
registerSessions(router);
registerVerification(router);
registerPasswords(router);
registerProfile(router);
registerWallet(router);
export const userRouter = router;
