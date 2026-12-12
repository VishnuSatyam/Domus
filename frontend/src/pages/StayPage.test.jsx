import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../features/auth/AuthProvider.jsx";
import StayPage from "./StayPage.jsx";

const listingId = "0123456789abcdef01234567";

function listingPayload(availability = null) {
  return {
    listing: {
      id: listingId,
      title: "Quiet Goa home",
      description: "A calm stay by the coast.",
      location: "Goa",
      country: "India",
      images: ["https://images.example.test/goa.jpg"],
      price: 1800,
      maxGuests: 3,
      category: "home",
      host: { username: "host" },
      rating: null,
      reviewCount: 0,
      reviews: [],
      availability,
      isDemo: true,
    },
  };
}

function jsonResponse(payload, status = 200) {
  return { ok: status < 400, status, json: async () => payload };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("stay booking sign-in", () => {
  it("disables reserve after 401 and carries the selected stay dates into login", async () => {
    const fetch = vi.fn(async (url, options = {}) => {
      const parsed = new URL(url, "http://localhost");
      if (parsed.pathname === "/csrf-token") return jsonResponse({ csrfToken: "test-csrf" });
      if (parsed.pathname === "/api/v1/session") return jsonResponse({ authenticated: false, user: null });
      if (parsed.pathname.endsWith("/bookings")) {
        return jsonResponse({ error: { code: "UNAUTHENTICATED", message: "Sign in required." } }, 401);
      }
      return jsonResponse(listingPayload(parsed.search ? { available: true, guests: 2, nights: 2 } : null));
    });
    vi.stubGlobal("fetch", fetch);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={[`/stays/${listingId}`]}>
          <Routes><Route path="/stays/:listingId" element={<StayPage />} /></Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await screen.findByRole("heading", { name: "Quiet Goa home" });
    fireEvent.change(screen.getByLabelText("Check in"), { target: { value: "2027-06-10" } });
    fireEvent.change(screen.getByLabelText("Check out"), { target: { value: "2027-06-12" } });
    fireEvent.change(screen.getByLabelText("Guests"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Check availability" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reserve this stay" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Sign in to reserve this stay.");
    expect(screen.getByRole("button", { name: "Reserve this stay" })).toBeDisabled();
    const signInLink = screen.getByRole("link", { name: "Sign in to continue" });
    const signInUrl = new URL(signInLink.href);
    expect(signInUrl.pathname).toBe("/login");
    expect(signInUrl.searchParams.get("returnTo")).toBe(
      `/stays/${listingId}?checkIn=2027-06-10&checkOut=2027-06-12&guests=2`,
    );
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(
      `/api/v1/listings/${listingId}/bookings`,
      expect.objectContaining({ method: "POST" }),
    ));
  });

  it("restores date and guest choices from the safe login return URL", async () => {
    const fetch = vi.fn(async (url) => {
      const parsed = new URL(url, "http://localhost");
      if (parsed.pathname === "/api/v1/session") return jsonResponse({ authenticated: false, user: null });
      return jsonResponse(listingPayload(parsed.search ? { available: true, guests: 2, nights: 2 } : null));
    });
    vi.stubGlobal("fetch", fetch);

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={[`/stays/${listingId}?checkIn=2027-06-10&checkOut=2027-06-12&guests=2`]}>
          <Routes><Route path="/stays/:listingId" element={<StayPage />} /></Routes>
        </MemoryRouter>
      </AuthProvider>,
    );

    await screen.findByRole("heading", { name: "Quiet Goa home" });
    expect(screen.getByLabelText("Check in")).toHaveValue("2027-06-10");
    expect(screen.getByLabelText("Check out")).toHaveValue("2027-06-12");
    expect(screen.getByLabelText("Guests")).toHaveValue("2");
  });
});
