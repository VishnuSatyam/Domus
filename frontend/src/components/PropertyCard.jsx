import { Heart, MapPin, Star } from "lucide-react";
import { Link } from "react-router-dom";
import { useState } from "react";
import { useFavorites } from "../features/favorites/FavoritesProvider.jsx";

const FALLBACK_IMAGE = "/stay-fallback.svg";

export function PropertyCard({ listing }) {
  const [imageFailed, setImageFailed] = useState(false);
  const { isFavorite, toggleFavorite } = useFavorites();
  const saved = isFavorite(listing.id);
  const image = !imageFailed && listing.imageUrl ? listing.imageUrl : FALLBACK_IMAGE;

  return (
    <article className="property-card">
      <Link className="property-card-link" to={`/stays/${listing.id}`} aria-label={`View ${listing.title}`}>
        <div className="property-image-wrap">
          <img
            className="property-image"
            src={image}
            alt={listing.title}
            loading="lazy"
            onError={() => setImageFailed(true)}
          />
          {listing.isDemo && <span className="demo-badge">Demo stay</span>}
        </div>
        <div className="property-card-content">
          <div className="property-card-title-row">
            <h3>{listing.title}</h3>
            <span className="property-rating">
              {listing.rating
                ? <><Star size={14} fill="currentColor" /> {listing.rating.toFixed(1)}</>
                : <span className="new-rating">New</span>}
            </span>
          </div>
          <p className="property-location"><MapPin size={14} /> {listing.location}</p>
          <p className="property-price"><strong>₹{Number(listing.price).toLocaleString("en-IN")}</strong> <span>night</span></p>
          {listing.reviewCount > 0 && <span className="review-count">{listing.reviewCount} guest reviews</span>}
        </div>
      </Link>
      <button
        className={`favorite-button${saved ? " is-saved" : ""}`}
        type="button"
        aria-label={saved ? `Remove ${listing.title} from saved stays` : `Save ${listing.title}`}
        aria-pressed={saved}
        onClick={() => toggleFavorite(listing.id)}
      >
        <Heart size={19} fill={saved ? "currentColor" : "none"} />
      </button>
    </article>
  );
}
