import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { createListing, getListing, updateListing } from "../api/domus.js";
import { AccessPrompt, RequestError } from "../components/RequestState.jsx";
import { useAuth } from "../features/auth/AuthProvider.jsx";

const emptyListing = {
  title: "",
  description: "",
  price: "",
  maxGuests: "1",
  country: "",
  location: "",
  category: "home",
};

export default function HostListingFormPage({ editing = false }) {
  const { listingId } = useParams();
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAuth();
  const [values, setValues] = useState(emptyListing);
  const [loading, setLoading] = useState(editing);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!editing) return;
    let active = true;
    getListing(listingId)
      .then(({ listing }) => {
        if (!active) return;
        setValues({
          title: listing.title,
          description: listing.description,
          price: String(listing.price),
          maxGuests: String(listing.maxGuests),
          country: listing.country,
          location: listing.location,
          category: listing.category || "home",
        });
      })
      .catch((requestError) => { if (active) setLoadError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [editing, listingId]);

  function updateField(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const formData = new FormData();
    for (const [key, value] of Object.entries(values)) formData.append(`listing[${key}]`, value);
    const image = event.currentTarget.elements.namedItem("image").files[0];
    if (image) formData.append("listing[image]", image);
    try {
      if (editing) await updateListing(listingId, formData);
      else await createListing(formData);
      navigate("/host/listings");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  if (loading || authLoading) return <div className="page-loading" role="status">Loading listing…</div>;
  if (!session?.authenticated) {
    return <AccessPrompt message="Sign in to manage your listings." returnTo={editing ? `/host/listings/${listingId}/edit` : "/host/listings/new"} />;
  }
  if (!session.user.emailVerified) {
    return <AccessPrompt message="A verified account is required to manage listings." returnTo={editing ? `/host/listings/${listingId}/edit` : "/host/listings/new"} verificationRequired />;
  }
  if (loadError) return <RequestError message={loadError} />;

  return (
    <section className="account-page listing-form-page">
      <Link className="back-link" to="/host/listings">← Back to your listings</Link>
      <p className="eyebrow">Your hosting</p>
      <h1>{editing ? "Edit listing" : "Create a listing"}</h1>
      <form className="account-form listing-form" onSubmit={submit}>
        <label>Title<input name="title" value={values.title} onChange={updateField} minLength="3" maxLength="120" required /></label>
        <label>Description<textarea name="description" value={values.description} onChange={updateField} maxLength="5000" required /></label>
        <label>Price per night (₹)<input name="price" type="number" min="0" max="10000000" value={values.price} onChange={updateField} required /></label>
        <label>Maximum guests<input name="maxGuests" type="number" min="1" max="30" value={values.maxGuests} onChange={updateField} required /></label>
        <label>Location<input name="location" value={values.location} onChange={updateField} minLength="2" maxLength="150" required /></label>
        <label>Country<input name="country" value={values.country} onChange={updateField} minLength="2" maxLength="100" required /></label>
        <label>Stay type
          <select name="category" value={values.category} onChange={updateField}>
            <option value="home">Home</option><option value="experience">Experience</option><option value="service">Service</option>
          </select>
        </label>
        <label>Property image{editing && <span className="muted-copy">Leave blank to keep the current image.</span>}
          <input name="image" type="file" accept="image/*" required={!editing} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-dark" type="submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Create listing"}</button>
      </form>
    </section>
  );
}
