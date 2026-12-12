import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { PropertyCard } from "../../components/PropertyCard.jsx";
import { FavoritesProvider } from "./FavoritesProvider.jsx";

const sampleListing = {
  id: "stay-1",
  title: "Quiet Garden Home",
  location: "Goa",
  price: 5200,
  imageUrl: null,
  isDemo: true,
  rating: null,
  reviewCount: 0,
};

afterEach(() => localStorage.clear());

describe("saved stays", () => {
  it("toggles a stay locally and labels its demo status", () => {
    render(
      <MemoryRouter>
        <FavoritesProvider><PropertyCard listing={sampleListing} /></FavoritesProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText("Demo stay")).toBeInTheDocument();
    const saveButton = screen.getByRole("button", { name: "Save Quiet Garden Home" });
    fireEvent.click(saveButton);

    expect(screen.getByRole("button", { name: "Remove Quiet Garden Home from saved stays" }))
      .toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("domus:favourite-listings")).toBe('["stay-1"]');
  });
});
