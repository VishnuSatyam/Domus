import { createContext, useContext, useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "domus:favourite-listings";
const FavoritesContext = createContext(null);

function readFavorites() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return [];
  try {
    const value = JSON.parse(stored);
    return Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    localStorage.removeItem(STORAGE_KEY);
    return [];
  }
}

export function FavoritesProvider({ children }) {
  const [favoriteIds, setFavoriteIds] = useState(readFavorites);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(favoriteIds));
  }, [favoriteIds]);

  useEffect(() => {
    const syncFromOtherTab = (event) => {
      if (event.key === STORAGE_KEY) setFavoriteIds(readFavorites());
    };
    window.addEventListener("storage", syncFromOtherTab);
    return () => window.removeEventListener("storage", syncFromOtherTab);
  }, []);

  const value = useMemo(() => ({
    favoriteIds,
    isFavorite: (id) => favoriteIds.includes(id),
    toggleFavorite: (id) => setFavoriteIds((current) => (
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
    )),
  }), [favoriteIds]);

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const value = useContext(FavoritesContext);
  if (!value) throw new Error("useFavorites must be used within FavoritesProvider.");
  return value;
}
