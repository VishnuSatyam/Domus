import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest, refreshCsrfToken } from "./client.js";

const response = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API client", () => {
  it("sends cookies and the session token with unsafe requests", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(response({ csrfToken: "first-session-token" }))
      .mockResolvedValueOnce(response({ booking: { id: "booking-1" } }));
    vi.stubGlobal("fetch", fetch);

    await apiRequest("/listings", { method: "POST", body: { booking: { guests: 2 } } });

    expect(fetch).toHaveBeenNthCalledWith(1, "/csrf-token", { credentials: "include" });
    const [, options] = fetch.mock.calls[1];
    expect(options.credentials).toBe("include");
    expect(options.headers.get("X-CSRF-Token")).toBe("first-session-token");
    expect(options.headers.get("Content-Type")).toBe("application/json");
    expect(options.body).toBe(JSON.stringify({ booking: { guests: 2 } }));
  });

  it("refreshes a stale CSRF token and retries only a rejected unsafe request", async () => {
    const sentTokens = [];
    const responses = [
      response({ csrfToken: "stale-token" }),
      response({ error: { code: "CSRF_INVALID", message: "Invalid request token." } }, 403),
      response({ csrfToken: "current-token" }),
      response({ booking: { id: "booking-2" } }, 201),
    ];
    const fetch = vi.fn((url, options) => {
      if (options?.headers) sentTokens.push(options.headers.get("X-CSRF-Token"));
      return Promise.resolve(responses.shift());
    });
    vi.stubGlobal("fetch", fetch);
    await refreshCsrfToken();

    const result = await apiRequest("/listings/1/bookings", { method: "POST", body: { booking: {} } });

    expect(result.booking.id).toBe("booking-2");
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(sentTokens).toEqual(["stale-token", "current-token"]);
  });

  it("surfaces API authorization failures instead of returning success-shaped data", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      response({ error: { code: "UNAUTHENTICATED", message: "Sign in to continue." } }, 401),
    ));

    await expect(apiRequest("/bookings")).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "UNAUTHENTICATED",
      message: "Sign in to continue.",
    });
  });

  it("does not retry safe requests when they receive a CSRF error", async () => {
    const fetch = vi.fn().mockResolvedValue(
      response({ error: { code: "CSRF_INVALID", message: "Invalid request token." } }, 403),
    );
    vi.stubGlobal("fetch", fetch);

    await expect(apiRequest("/listings")).rejects.toMatchObject({ code: "CSRF_INVALID" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
