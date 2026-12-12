export function LoadingState({ label = "Loading stays" }) {
  return (
    <div className="loading-grid" role="status" aria-label={label}>
      {Array.from({ length: 4 }, (_, index) => (
        <div className="loading-card" key={index}>
          <div className="skeleton skeleton-image" />
          <div className="skeleton skeleton-line" />
          <div className="skeleton skeleton-line short" />
        </div>
      ))}
    </div>
  );
}
