import { expect, test, vi } from "vitest";
import { wakeWithRetry } from "@/db/wake";

const noWait = async () => {};

test("a slow database is tried again without an error", async () => {
  const ping = vi.fn().mockRejectedValueOnce(new Error("timeout")).mockRejectedValueOnce(new Error("timeout")).mockResolvedValue(1);
  await wakeWithRetry(ping, noWait);
  expect(ping).toHaveBeenCalledTimes(3);
});

test("it gives up after five tries", async () => {
  const ping = vi.fn().mockRejectedValue(new Error("down"));
  await expect(wakeWithRetry(ping, noWait)).rejects.toThrow("down");
  expect(ping).toHaveBeenCalledTimes(5);
});

test("a wrong database password is not retried", async () => {
  const ping = vi.fn().mockRejectedValue(Object.assign(new Error("denied"), { code: "28P01" }));
  await expect(wakeWithRetry(ping, noWait)).rejects.toThrow("denied");
  expect(ping).toHaveBeenCalledTimes(1);
});
