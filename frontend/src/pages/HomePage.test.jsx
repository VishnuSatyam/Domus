import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FavoritesProvider } from "../features/favorites/FavoritesProvider.jsx";
import HomePage from "./HomePage.jsx";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("home collections", () => {
  it("shows a general listing fallback instead of empty destination sections", async () => {
    const listing = {
      id: "fallback-stay",
      title: "A stay beyond the city",
      location: "Pune",
      imageUrl: "https://images.example.test/stay.jpg",
      price: 1800,
      rating: null,
      reviewCount: 0,
    };
    const fetch = vi.fn(async (url) => {
      const params = new URL(url, "http://localhost").searchParams;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: params.has("where") ? [] : [listing],
          pagination: { page: 1, pageCount: 1, total: params.has("where") ? 0 : 1 },
        }),
      };
    });
    vi.stubGlobal("fetch", fetch);

    render(
      <MemoryRouter initialEntries={["/"]}>
        <FavoritesProvider>
          <Routes><Route path="/" element={<HomePage />} /></Routes>
        </FavoritesProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Stays to discover" })).toBeInTheDocument();
    expect(screen.getByText("A stay beyond the city")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "A stay in Goa" })).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(9);
  });
});
