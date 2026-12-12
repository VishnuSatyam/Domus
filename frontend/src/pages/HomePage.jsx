import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowRight, Search } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { getListings } from "../api/domus.js";
import { LoadingState } from "../components/LoadingState.jsx";
import { PropertyCard } from "../components/PropertyCard.jsx";
import { EmptyState, RequestError } from "../components/RequestState.jsx";

const destinations = [
  { name: "Goa", note: "The coast, at your pace" },
  { name: "Jaipur", note: "Colour, craft and calm" },
  { name: "Manali", note: "A little closer to the hills" },
  { name: "Rishikesh", note: "Find your quiet" },
  { name: "Bengaluru", note: "A greener city stay" },
  { name: "Mumbai", note: "Make room for the city" },
  { name: "Gurugram", note: "A softer city break" },
  { name: "Lucknow", note: "Stay awhile in Awadh" },
];

function SearchForm() {
  const navigate = useNavigate();

  function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const query = new URLSearchParams();
    for (const key of ["where", "startDate", "endDate", "guests"]) {
      const value = String(values.get(key) || "").trim();
      if (value) query.set(key, value);
    }
    navigate(`/search${query.size ? `?${query}` : ""}`);
  }

  return (
    <form className="hero-search" onSubmit={submit}>
      <label>
        <span>Where</span>
        <input name="where" placeholder="Search destinations" autoComplete="off" />
      </label>
      <label>
        <span>Check in</span>
        <input name="startDate" type="date" />
      </label>
      <label>
        <span>Check out</span>
        <input name="endDate" type="date" />
      </label>
      <label>
        <span>Guests</span>
        <input name="guests" type="number" min="1" max="30" placeholder="Add guests" />
      </label>
      <button className="hero-search-button" type="submit" aria-label="Search stays">
        <Search size={19} />
        <span>Search stays</span>
      </button>
    </form>
  );
}

function DestinationSection({ destination, listings }) {
  const navigate = useNavigate();
  return (
    <section className="destination-section" aria-labelledby={`destination-${destination.name}`}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">{destination.note}</p>
          <h2 id={`destination-${destination.name}`}>{destination.heading || `A stay in ${destination.name}`}</h2>
        </div>
        <button className="text-link" type="button" onClick={() => navigate(destination.search || `/search?where=${encodeURIComponent(destination.name)}`)}>
          See all <ArrowRight size={16} />
        </button>
      </div>
      <div className="horizontal-list">{listings.map((listing) => <PropertyCard key={listing.id} listing={listing} />)}</div>
    </section>
  );
}

export default function HomePage() {
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDestinations = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.all(destinations.map(async (destination) => ({
        destination,
        listings: (await getListings({ where: destination.name, category: "home" })).items.slice(0, 3),
      })));
      const populatedSections = results.filter((section) => section.listings.length > 0);
      if (populatedSections.length) {
        setSections(populatedSections);
      } else {
        const fallbackListings = (await getListings({ category: "home" })).items.slice(0, 3);
        setSections(fallbackListings.length
          ? [{
            destination: {
              name: "collection",
              note: "A little inspiration from around the country",
              heading: "Stays to discover",
              search: "/search",
            },
            listings: fallbackListings,
          }]
          : []);
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadDestinations(); }, [loadDestinations]);

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow eyebrow-light">A more considered way to get away</p>
          <h1>Find a place<br />to feel <em>at home.</em></h1>
          <p className="hero-description">Characterful stays, thoughtful hosts, and a little more room to be yourself.</p>
          <a className="hero-discover" href="#discover">Explore the collection <ArrowDown size={16} /></a>
        </div>
        <div className="hero-search-wrap"><SearchForm /></div>
        <span className="hero-caption">A quiet morning, somewhere new.</span>
      </section>

      <section className="intro-row" aria-label="Domus values">
        <span>01 / Thoughtful places</span>
        <p>Find stays with a sense of place — from the coast to the foothills and the heart of the city.</p>
        <span>Made for staying a little longer.</span>
      </section>

      <section id="discover" className="collection-section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">The Domus collection</p>
            <h2>Places worth making time for</h2>
          </div>
          <Link className="text-link" to="/search">Explore all stays <ArrowRight size={16} /></Link>
        </div>
        {loading && <LoadingState label="Loading destination collections" />}
        {error && <RequestError message={error} onRetry={loadDestinations} />}
        {!loading && !error && sections.length === 0 && (
          <EmptyState title="A new collection is taking shape" message="Check back soon for stays around India." />
        )}
        {!loading && !error && sections.map((section) => (
          <DestinationSection key={section.destination.name} {...section} />
        ))}
      </section>

      <section className="closing-note">
        <p className="eyebrow">Go well. Stay well.</p>
        <p>Good trips start with a place that feels like it belongs.</p>
      </section>
    </>
  );
}
