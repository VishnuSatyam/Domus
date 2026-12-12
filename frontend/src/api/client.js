const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api/v1";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
let csrfToken;

export class ApiError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function refreshCsrfToken() {
  const response = await fetch("/csrf-token", { credentials: "include" });
  if (!response.ok) {
    throw new ApiError("Unable to initialize a secure session.", { status: response.status });
  }
  const payload = await response.json();
  if (typeof payload.csrfToken !== "string" || !payload.csrfToken) {
    throw new ApiError("The server returned an invalid CSRF token.", { status: response.status });
  }
  csrfToken = payload.csrfToken;
  return csrfToken;
}

async function tokenForRequest() {
  return csrfToken || refreshCsrfToken();
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");
  let body = options.body;

  if (body !== undefined && !(body instanceof FormData) && typeof body !== "string") {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(body);
  }
  if (!SAFE_METHODS.has(method)) {
    headers.set("X-CSRF-Token", await tokenForRequest());
  }

  const send = () => fetch(`${API_BASE_URL}${path}`, {
    ...options,
    method,
    headers,
    body,
    credentials: "include",
  });
  let response = await send();
  let payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (
    !response.ok
    && !SAFE_METHODS.has(method)
    && payload?.error?.code === "CSRF_INVALID"
  ) {
    headers.set("X-CSRF-Token", await refreshCsrfToken());
    response = await send();
    payload = response.status === 204 ? null : await response.json().catch(() => null);
  }
  if (response.status === 204) return null;
  if (!response.ok) {
    const error = payload && payload.error;
    throw new ApiError(error?.message || "The request could not be completed.", {
      status: response.status,
      code: error?.code,
    });
  }
  return payload;
}
