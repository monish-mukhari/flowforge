import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../src/index";

describe("primary API security contract", () => {
  it("requires authentication for every workflow-generation operation", async () => {
    const id = crypto.randomUUID();
    expect(
      (
        await request(app).delete(
          `/api/v1/workflow-generations/conversations/${id}`,
        )
      ).status,
    ).toBe(401);
    expect(
      (await request(app).get("/api/v1/workflow-generations/agent")).status,
    ).toBe(401);
    expect(
      (await request(app).get("/api/v1/workflow-generations/conversation"))
        .status,
    ).toBe(401);
    expect(
      (await request(app).get("/api/v1/workflow-generations/conversations"))
        .status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post("/api/v1/workflow-generations/conversations")
          .send({})
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app).get(
          `/api/v1/workflow-generations/conversations/${id}`,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/workflow-generations/${id}/discard`)
          .send({})
      ).status,
    ).toBe(401);
    expect(
      (await request(app).get("/api/v1/workflow-generations/options")).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post("/api/v1/workflow-generations")
          .send({ prompt: "Email a lead summary" })
      ).status,
    ).toBe(401);
    expect(
      (await request(app).get(`/api/v1/workflow-generations/${id}`)).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/workflow-generations/${id}/draft`)
          .send({})
      ).status,
    ).toBe(401);
  });
  it("requires authentication to access or use custom templates", async () => {
    expect((await request(app).get("/api/v1/templates")).status).toBe(401);
    expect(
      (await request(app).post(`/api/v1/templates/${crypto.randomUUID()}/use`))
        .status,
    ).toBe(401);
  });
  it("requires a session for profile edits and password changes", async () => {
    expect(
      (
        await request(app)
          .patch("/api/v1/user/profile")
          .send({ name: "Updated Name" })
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app).post("/api/v1/user/change-password").send({
          currentPassword: "old-secure-password",
          newPassword: "new-secure-password",
        })
      ).status,
    ).toBe(401);
  });
  it("requires authentication before creating trigger-only drafts or trigger tests", async () => {
    const id = crypto.randomUUID();
    expect(
      (await request(app).post("/api/v1/zap/trigger-test-draft").send({}))
        .status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/zap/${id}/trigger-test-sessions`)
          .send({})
      ).status,
    ).toBe(401);
    expect(
      (await request(app).get(`/api/v1/zap/${id}/trigger-test-sessions/${id}`))
        .status,
    ).toBe(401);
  });
  it("returns health with security and correlation headers", async () => {
    const response = await request(app)
      .get("/health")
      .set("x-request-id", "test-request");
    expect(response.status).toBe(200);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-request-id"]).toBe("test-request");
  });
  it("returns a stable validation error", async () => {
    const response = await request(app)
      .post("/api/v1/user/signup")
      .send({ username: "not-an-email" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.requestId).toBeTruthy();
  });
  it("rejects protected routes without a session", async () => {
    const response = await request(app).get("/api/v1/zap");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });
  it("protects Jona balance and BYOK connection creation", async () => {
    expect((await request(app).get("/api/v1/jona")).status).toBe(401);
    expect(
      (
        await request(app)
          .post("/api/v1/connections")
          .send({
            connectorKey: "ai",
            name: "My key",
            credentials: { provider: "gemini", apiKey: "fake-test-key" },
          })
      ).status,
    ).toBe(401);
  });
  it("requires authentication before queuing a live step test", async () => {
    expect(
      (
        await request(app)
          .post(`/api/v1/zap/${crypto.randomUUID()}/test-step`)
          .send({ liveConfirmed: true })
      ).status,
    ).toBe(401);
  });
  it("protects inline account management, resource lists, and sign-in results", async () => {
    const id = crypto.randomUUID();
    for (const path of [
      `/api/v1/connections/${id}/options?resource=channels`,
      `/api/v1/connections/${id}/workflows`,
      `/api/v1/connections/oauth/result/${id}`,
    ])
      expect((await request(app).get(path)).status).toBe(401);
    expect(
      (
        await request(app)
          .patch(`/api/v1/connections/${id}`)
          .send({ name: "New" })
      ).status,
    ).toBe(401);
  });
  it("does not let profile reads exhaust the authentication quota", async () => {
    for (let index = 0; index < 51; index += 1) {
      const response = await request(app).get("/api/v1/user");
      expect(response.status).toBe(401);
    }
    const signin = await request(app).post("/api/v1/user/signin").send({});
    expect(signin.status).toBe(400);
    expect(signin.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("still throttles credential attempts, including trailing-slash routes", async () => {
    // Use fresh limiter stores so earlier route coverage cannot exhaust the
    // general API limit before the credential-specific limit is exercised.
    vi.resetModules();
    const { app: isolatedApp } = await import("../src/index");
    let response;
    for (let index = 0; index < 51; index += 1) {
      response = await request(isolatedApp)
        .post(index % 2 === 0 ? "/api/v1/user/signin" : "/api/v1/user/SIGNIN/")
        .send({});
      if (response.status === 429) break;
      expect(response.status).toBe(400);
    }
    expect(response?.status).toBe(429);
    expect(response?.headers["ratelimit-policy"]).toContain("q=50");
  });
});
