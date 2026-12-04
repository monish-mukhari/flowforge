import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  ensureJonaAccount,
  reserveJonaCredits,
  settleJonaCredits,
} from "./jona-credits";

const enabled = process.env.JONA_DB_TESTS === "true";
const db = new PrismaClient();
let userId: number;
const input = (stepId: string = randomUUID(), credits = 3) => ({
  userId,
  stepId,
  credits,
  runId: randomUUID(),
  workflowId: randomUUID(),
  tier: "prime",
  model: "gemini-3.8-flash",
});
const reserve = (data: ReturnType<typeof input>) =>
  db.$transaction((tx) => reserveJonaCredits(tx, data), {
    maxWait: 10000,
    timeout: 10000,
  });

describe.skipIf(!enabled)("Jona credits against PostgreSQL", () => {
  beforeEach(async () => {
    const user = await db.user.create({
      data: {
        name: "Jona credit test",
        email: `jona-credit-test-${randomUUID()}@example.invalid`,
        passwordHash: "not-a-login-password",
      },
    });
    userId = user.id;
  });
  afterEach(async () => {
    if (userId) await db.user.delete({ where: { id: userId } });
  });
  afterAll(async () => {
    await db.$disconnect();
  });

  it("grants starter credits once and charges a step once across retries", async () => {
    const reservation = input();
    await Promise.all(Array.from({ length: 8 }, () => reserve(reservation)));
    expect(
      await db.jonaCreditAccount.findUnique({ where: { userId } }),
    ).toMatchObject({ balance: 97 });
    expect(await db.jonaCreditUsage.count({ where: { userId } })).toBe(1);
    await db.$transaction((tx) => ensureJonaAccount(tx, userId));
    expect(
      await db.jonaCreditAccount.findUnique({ where: { userId } }),
    ).toMatchObject({ balance: 97 });
    await db.$transaction((tx) =>
      settleJonaCredits(tx, reservation.stepId, true),
    );
    await db.$transaction((tx) =>
      settleJonaCredits(tx, reservation.stepId, true),
    );
    await reserve(reservation);
    expect(
      await db.jonaCreditAccount.findUnique({ where: { userId } }),
    ).toMatchObject({ balance: 97 });
    expect(
      await db.jonaCreditUsage.findUnique({
        where: { stepId: reservation.stepId },
      }),
    ).toMatchObject({ status: "CHARGED" });
  }, 20000);

  it("prevents concurrent overspending and refunds a final failure only once", async () => {
    const reservations = Array.from({ length: 6 }, () =>
      input(randomUUID(), 30),
    );
    const results = await Promise.allSettled(reservations.map(reserve));
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(3);
    expect(
      await db.jonaCreditAccount.findUnique({ where: { userId } }),
    ).toMatchObject({ balance: 10 });
    const active = await db.jonaCreditUsage.findFirstOrThrow({
      where: { userId },
    });
    await Promise.all(
      Array.from({ length: 4 }, () =>
        db.$transaction((tx) => settleJonaCredits(tx, active.stepId, false)),
      ),
    );
    expect(
      await db.jonaCreditAccount.findUnique({ where: { userId } }),
    ).toMatchObject({ balance: 40 });
    expect(
      await db.jonaCreditUsage.findUnique({ where: { stepId: active.stepId } }),
    ).toMatchObject({ status: "REFUNDED" });
    await expect(reserve({ ...input(active.stepId, 30) })).rejects.toThrow(
      "no longer active",
    );
  }, 20000);

  it("does not allow a late failure to refund an already charged step", async () => {
    const reservation = input();
    await reserve(reservation);
    await db.$transaction((tx) =>
      settleJonaCredits(tx, reservation.stepId, true),
    );
    await db.$transaction((tx) =>
      settleJonaCredits(tx, reservation.stepId, false),
    );
    expect(
      await db.jonaCreditAccount.findUnique({ where: { userId } }),
    ).toMatchObject({ balance: 97 });
  }, 20000);
});
