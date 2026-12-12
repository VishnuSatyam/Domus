import { PropertyCard } from "./PropertyCard.jsx";

export function PropertyGrid({ listings, className = "" }) {
  return (
    <div className={`property-grid ${className}`.trim()}>
      {listings.map((listing) => <PropertyCard key={listing.id} listing={listing} />)}
    </div>
  );
}
