import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import SearchPage from "./SearchPage.jsx";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("search filters", () => {
  it("clears the current query and resets the search controls", async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [], pagination: { page: 1, pageCount: 0, total: 0 } }),
    });
    vi.stubGlobal("fetch", fetch);
    render(
      <MemoryRouter initialEntries={["/search?where=Goa"]}>
        <Routes><Route path="/search" element={<SearchPage />} /></Routes>
      </MemoryRouter>,
    );

    await screen.findByText("No stays match just yet");
    expect(screen.getByLabelText("Destination")).toHaveValue("Goa");
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));

    await waitFor(() => expect(screen.getByLabelText("Destination")).toHaveValue(""));
    expect(screen.getByRole("heading", { name: "Find your kind of stay" })).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });
});
