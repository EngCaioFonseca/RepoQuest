import { describe, expect, it } from "vitest";
import { isPanelOpen, serverPanelSnapshot } from "./panels";

describe("panels", () => {
  it("returns a referentially stable empty snapshot for SSR", () => {
    const first = serverPanelSnapshot();
    const second = serverPanelSnapshot();

    expect(first).toBe(second);
    expect(first).toEqual({});
    expect(isPanelOpen(first, "sync", true)).toBe(true);
    expect(isPanelOpen(first, "sync", false)).toBe(false);
  });
});
