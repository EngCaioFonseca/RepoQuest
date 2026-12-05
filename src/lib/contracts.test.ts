import { describe, expect, it } from "vitest";
import { hasValidEvidenceEnumValues } from "./contracts";

describe("hasValidEvidenceEnumValues", () => {
  it("accepts rows whose kind, track and state match the contract", () => {
    expect(hasValidEvidenceEnumValues({ kind: "pull_request", track: "engineering", state: "merged" })).toBe(true);
    expect(hasValidEvidenceEnumValues({ kind: "issue", track: "documentation", state: "closed" })).toBe(true);
    expect(hasValidEvidenceEnumValues({ kind: "review", track: "review", state: "submitted" })).toBe(true);
  });

  it("rejects rows with an unknown or missing kind, track or state", () => {
    expect(hasValidEvidenceEnumValues({ kind: "commit", track: "engineering", state: "merged" })).toBe(false);
    expect(hasValidEvidenceEnumValues({ kind: "pull_request", track: "quantum", state: "merged" })).toBe(false);
    expect(hasValidEvidenceEnumValues({ kind: "pull_request", track: "engineering", state: "draft" })).toBe(false);
    expect(hasValidEvidenceEnumValues({ kind: undefined, track: "engineering", state: "merged" })).toBe(false);
  });
});
