import { describe, expect, it } from "bun:test";
import { RECRUITER_PRIORITY_SCORES } from "./ds/PriorityTier.ts";

describe("recruiter priority tiers", () => {
  it("keeps the requested urgent, standard, and archive scores", () => {
    expect(RECRUITER_PRIORITY_SCORES).toEqual({
      urgent: 10,
      standard: 100,
      batch_archive: 500,
    });
  });
});