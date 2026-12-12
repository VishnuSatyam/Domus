import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../features/auth/AuthProvider.jsx";
import AuthPage from "./AuthPage.jsx";

function jsonResponse(payload, status = 200) {
  return { ok: status < 400, status, json: async () => payload };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("React sign-in flow", () => {
  it("returns to the selected stay with its dates after login", async () => {
    let authenticated = false;
    const fetch = vi.fn(async (url) => {
      const path = new URL(url, "http://localhost").pathname;
      if (path === "/csrf-token") return jsonResponse({ csrfToken: "test-csrf" });
      if (path === "/api/v1/auth/login") {
        authenticated = true;
        return jsonResponse({
          authenticated: true,
          user: { id: "user-1", username: "guest", email: "guest@example.test", emailVerified: true },
        });
      }
      if (path === "/api/v1/session") {
        return jsonResponse(authenticated
          ? { authenticated: true, user: { id: "user-1", username: "guest", email: "guest@example.test", emailVerified: true } }
          : { authenticated: false, user: null });
      }
      return jsonResponse({});
    });
    vi.stubGlobal("fetch", fetch);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={["/login?returnTo=%2Fstays%2F0123456789abcdef01234567%3FcheckIn%3D2027-06-10%26checkOut%3D2027-06-12%26guests%3D2"]}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/stays/:listingId" element={<p>Selected stay restored</p>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    fireEvent.change(await screen.findByLabelText("Username"), { target: { value: "guest" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Selected stay restored")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      "/api/v1/auth/login",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
