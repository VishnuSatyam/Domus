import { useCallback, useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { getListings } from "../api/domus.js";
import { LoadingState } from "../components/LoadingState.jsx";
import { PropertyGrid } from "../components/PropertyGrid.jsx";
import { EmptyState, RequestError } from "../components/RequestState.jsx";

const filterFields = ["where", "startDate", "endDate", "guests", "minPrice", "maxPrice", "category"];

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [formValues, setFormValues] = useState(() => Object.fromEntries(
    filterFields.map((field) => [field, searchParams.get(field) || ""]),
  ));
  const [listings, setListings] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setFormValues(Object.fromEntries(
      filterFields.map((field) => [field, searchParams.get(field) || ""]),
    ));
  }, [searchParams]);

  const loadListings = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getListings(Object.fromEntries(searchParams.entries()));
      setListings(result.items);
      setPagination(result.pagination);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [searchParams, reloadKey]);

  useEffect(() => { loadListings(); }, [loadListings]);

  function updateField(event) {
    const { name, value } = event.target;
    setFormValues((current) => ({ ...current, [name]: value }));
  }

  function submit(event) {
    event.preventDefault();
    const query = {};
    for (const field of filterFields) {
      if (formValues[field]) query[field] = formValues[field];
    }
    setSearchParams(query);
  }

  function changePage(page) {
    const next = Object.fromEntries(searchParams.entries());
    next.page = String(page);
    setSearchParams(next);
  }

  const destination = searchParams.get("where");
  return (
    <section className="search-page">
      <div className="search-page-heading">
        <div>
          <p className="eyebrow">The collection</p>
          <h1>{destination ? `Stays in ${destination}` : "Find your kind of stay"}</h1>
          <p className="muted-copy">{pagination ? `${pagination.total} thoughtful places to explore` : "A collection of places to feel at home."}</p>
        </div>
      </div>

      <form className="filter-panel" onSubmit={submit}>
        <div className="filter-panel-title"><SlidersHorizontal size={17} /> Refine your search</div>
        <label className="filter-destination">
          Destination
          <input name="where" value={formValues.where} onChange={updateField} placeholder="City or neighbourhood" />
        </label>
        <label>
          Check in
          <input name="startDate" type="date" value={formValues.startDate} onChange={updateField} />
        </label>
        <label>
          Check out
          <input name="endDate" type="date" value={formValues.endDate} onChange={updateField} />
        </label>
        <label>
          Guests
          <input name="guests" type="number" min="1" max="30" value={formValues.guests} onChange={updateField} placeholder="Any" />
        </label>
        <label>
          Min price
          <input name="minPrice" type="number" min="0" value={formValues.minPrice} onChange={updateField} placeholder="₹" />
        </label>
        <label>
          Max price
          <input name="maxPrice" type="number" min="0" value={formValues.maxPrice} onChange={updateField} placeholder="₹" />
        </label>
        <label>
          Stay type
          <select name="category" value={formValues.category} onChange={updateField}>
            <option value="">All stays</option>
            <option value="home">Homes</option>
            <option value="experience">Experiences</option>
            <option value="service">Services</option>
          </select>
        </label>
        <button className="button button-dark filter-submit" type="submit">Show stays</button>
      </form>

      {loading && <LoadingState />}
      {error && <RequestError message={error} onRetry={() => setReloadKey((key) => key + 1)} />}
      {!loading && !error && listings.length > 0 && <PropertyGrid listings={listings} />}
      {!loading && !error && listings.length === 0 && (
        <EmptyState
          title="No stays match just yet"
          message="Try widening your dates or adjusting the price range."
          action="Clear filters"
          onAction={() => {
            setFormValues(Object.fromEntries(filterFields.map((field) => [field, ""])));
            setSearchParams({});
          }}
        />
      )}
      {!loading && pagination?.pageCount > 1 && (
        <nav className="pagination" aria-label="Search result pages">
          <button type="button" disabled={pagination.page <= 1} onClick={() => changePage(pagination.page - 1)}>Previous</button>
          <span>Page {pagination.page} of {pagination.pageCount}</span>
          <button type="button" disabled={pagination.page >= pagination.pageCount} onClick={() => changePage(pagination.page + 1)}>Next</button>
        </nav>
      )}
    </section>
  );
}
