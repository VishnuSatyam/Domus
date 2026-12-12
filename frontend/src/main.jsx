import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, Navigate, RouterProvider, useLocation, useParams } from "react-router-dom";
import App from "./App.jsx";
import HomePage from "./pages/HomePage.jsx";
import SearchPage from "./pages/SearchPage.jsx";
import StayPage from "./pages/StayPage.jsx";
import SavedPage from "./pages/SavedPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import AuthPage from "./pages/AuthPage.jsx";
import VerifyEmailPage from "./pages/VerifyEmailPage.jsx";
import ProfilePage from "./pages/ProfilePage.jsx";
import BookingsPage from "./pages/BookingsPage.jsx";
import BookingDetailPage from "./pages/BookingDetailPage.jsx";
import HostListingsPage from "./pages/HostListingsPage.jsx";
import HostListingFormPage from "./pages/HostListingFormPage.jsx";
import "./styles.css";

function LegacyListingsRedirect() {
  const location = useLocation();
  return <Navigate to={`/search${location.search}`} replace />;
}

function LegacyStayRedirect() {
  const { listingId } = useParams();
  const location = useLocation();
  return <Navigate to={`/stays/${listingId}${location.search}`} replace />;
}

function LegacyEditListingRedirect() {
  const { listingId } = useParams();
  return <Navigate to={`/host/listings/${listingId}/edit`} replace />;
}

const router = createBrowserRouter([
  {
    path: "/",
    element: <App />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "search", element: <SearchPage /> },
      { path: "stays/:listingId", element: <StayPage /> },
      { path: "saved", element: <SavedPage /> },
      { path: "login", element: <AuthPage mode="login" /> },
      { path: "signup", element: <AuthPage mode="signup" /> },
      { path: "verify-email", element: <VerifyEmailPage /> },
      { path: "profile", element: <ProfilePage /> },
      { path: "bookings", element: <BookingsPage /> },
      { path: "bookings/:bookingId", element: <BookingDetailPage /> },
      { path: "host/bookings", element: <BookingsPage host /> },
      { path: "host/bookings/:bookingId", element: <BookingDetailPage host /> },
      { path: "host/listings", element: <HostListingsPage /> },
      { path: "host/listings/new", element: <HostListingFormPage /> },
      { path: "host/listings/:listingId/edit", element: <HostListingFormPage editing /> },
      { path: "listings", element: <LegacyListingsRedirect /> },
      { path: "listings/new", element: <Navigate to="/host/listings/new" replace /> },
      { path: "listings/:listingId/edit", element: <LegacyEditListingRedirect /> },
      { path: "listings/:listingId", element: <LegacyStayRedirect /> },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
