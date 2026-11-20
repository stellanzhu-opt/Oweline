import { expect, it } from "vitest";
import { selectResourcesWithinPlan } from "@/lib/plans/access-policy";

it("prioritizes retained resources while enforcing the current capacity", () => {
  const rows = [{ id: "old", createdAt: "2020-01-01" }, { id: "chosen", createdAt: "2021-01-01" }];
  expect(selectResourcesWithinPlan(rows, 1, new Set(["chosen"])).map((row) => row.id)).toEqual(["chosen"]);
  expect(selectResourcesWithinPlan(rows, 0, new Set(["old", "chosen"]))).toEqual([]);
  expect(selectResourcesWithinPlan(rows, 1, new Set(["foreign"])).map((row) => row.id)).toEqual(["old"]);
});
