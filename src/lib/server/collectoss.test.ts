import { afterEach, describe, expect, it, vi } from "vitest";
import { collectossApiBase } from "./collectoss";
import { githubApiHeaders } from "./github-api";

vi.mock("server-only", () => ({}));

describe("collectossApiBase", () => {
  afterEach(() => {
    delete process.env.COLLECTOSS_API_URL;
  });

  it("accepts an instance root or the API base and always ends at /api/unstable", () => {
    process.env.COLLECTOSS_API_URL = "https://collectoss.example.org/";
    expect(collectossApiBase()).toBe("https://collectoss.example.org/api/unstable");
    process.env.COLLECTOSS_API_URL = "http://127.0.0.1:5038/api/unstable/";
    expect(collectossApiBase()).toBe("http://127.0.0.1:5038/api/unstable");
  });

  it("is null when unset, malformed or not http(s)", () => {
    expect(collectossApiBase()).toBeNull();
    process.env.COLLECTOSS_API_URL = "not a url";
    expect(collectossApiBase()).toBeNull();
    process.env.COLLECTOSS_API_URL = "file:///etc/passwd";
    expect(collectossApiBase()).toBeNull();
  });
});

describe("githubApiHeaders", () => {
  it("sends authorization only when a token is given", () => {
    expect(githubApiHeaders("t").authorization).toBe("Bearer t");
    expect(githubApiHeaders(null)).not.toHaveProperty("authorization");
  });
});
