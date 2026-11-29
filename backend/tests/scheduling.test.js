import { describe, expect, test } from "@jest/globals";
import { makePlan } from "../src/compiled/scheduling.js";

const available = {
  city: "Pune",
  name: "Four seater",
  seats: 4,
  type: "car",
  transmission: "manual",
  busy: [],
  id: "vehicle-1",
};
const need = {
  requestId: "request-1",
  city: "pune",
  minSeats: 4,
  priority: 0,
  start: 100,
  end: 120,
};

describe("Fleet assignment", () => {
  test("merges overlapping legacy blockers and allows an adjacent assignment", () => {
    const fleet = [
      {
        ...available,
        busy: [
          { start: 90, end: 105 },
          { start: 80, end: 101 },
        ],
      },
    ];
    const requests = [
      need,
      { ...need, requestId: "adjacent", start: 105, end: 120 },
    ];
    const plan = makePlan(fleet, requests, "most-constrained");
    expect(plan.waitlist).toEqual([
      { requestId: "request-1", reason: "no_compatible_window", priority: 0 },
    ]);
    expect(plan.assignments.map((a) => a.requestId)).toEqual(["adjacent"]);
    expect(fleet[0].busy).toEqual([
      { start: 90, end: 105 },
      { start: 80, end: 101 },
    ]);
  });

  test("filters seats, city, category and transmission before applying priority", () => {
    const fleet = [
      available,
      {
        ...available,
        id: "vehicle-2",
        type: "suv",
        seats: 7,
        transmission: "automatic",
      },
    ];
    const small = { ...need, type: "car", transmission: "manual" };
    const large = {
      ...need,
      requestId: "priority",
      type: "suv",
      transmission: "automatic",
      minSeats: 6,
      priority: 8,
    };
    const plan = makePlan(
      fleet,
      [small, large, { ...large, requestId: "another-city", city: "Delhi" }],
      "most-constrained",
    );
    expect(plan.assignments.map((a) => [a.requestId, a.vehicleId])).toEqual([
      ["priority", "vehicle-2"],
      ["request-1", "vehicle-1"],
    ]);
    expect(plan.waitlist[0].requestId).toBe("another-city");
  });
});
