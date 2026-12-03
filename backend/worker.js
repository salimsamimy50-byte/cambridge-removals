const FREEROUTE_DIRECTIONS_URL =
  "https://api.maps.freeroute.org/v1/directions/driving-car";
const POSTCODES_API_URL = "https://api.postcodes.io/postcodes/";
const METRES_PER_MILE = 1609.344;
const SECONDS_PER_HOUR = 3600;
const MAX_BODY_BYTES = 2048;
const MAX_UPSTREAM_RESPONSE_BYTES = 1000000;
const UPSTREAM_TIMEOUT_MS = 10000;

function jsonResponse(body, status, origin, allowedOrigin) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin"
  };

  if (origin && allowedOrigin && origin === allowedOrigin) {
    headers["Access-Control-Allow-Origin"] = allowedOrigin;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "600";
  }

  return new Response(JSON.stringify(body), { status, headers });
}

function normalizePostcode(value) {
  if (typeof value !== "string" || value.length > 16) return null;
  const compact = value.trim().toUpperCase().replace(/\s+/g, "");
  const normalized = compact.replace(/^(.+)([A-Z0-9]{3})$/, "$1 $2");
  const valid = /^(GIR\s?0AA|[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2})$/.test(normalized);
  return valid ? normalized : null;
}

async function readLimitedStream(stream, maxBytes) {
  if (!stream) return "";

  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";

  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytesRead += chunk.value.byteLength;
    if (bytesRead > maxBytes) {
      await reader.cancel();
      throw new Error("body_too_large");
    }
    text += decoder.decode(chunk.value, { stream: true });
  }

  return text + decoder.decode();
}

async function readLimitedBody(response) {
  return readLimitedStream(response.body, MAX_UPSTREAM_RESPONSE_BYTES);
}

async function fetchJson(url, options = {}, allowHttpError = false) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const rawPayload = await readLimitedBody(response);
    let payload;
    try {
      payload = JSON.parse(rawPayload);
    } catch {
      throw new Error("invalid_upstream_response");
    }

    if (!response.ok && !allowHttpError) throw new Error("upstream_request_failed");
    return payload;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function lookupPostcode(postcode) {
  const encoded = encodeURIComponent(postcode.replace(/\s+/g, ""));
  const payload = await fetchJson(`${POSTCODES_API_URL}${encoded}`, {}, true);
  const result = payload && payload.result;
  if (payload && payload.status === 404) {
    throw new Error("postcode_not_found");
  }
  if (!payload || payload.status !== 200) {
    throw new Error("postcode_lookup_failed");
  }

  const latitude = result && Number(result.latitude);
  const longitude = result && Number(result.longitude);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < 49 ||
    latitude > 61 ||
    longitude < -9 ||
    longitude > 3
  ) {
    throw new Error("postcode_not_found");
  }

  return { latitude, longitude };
}

async function getDrivingLeg(from, to, apiKey) {
  const payload = await fetchJson(FREEROUTE_DIRECTIONS_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify({
      coordinates: [
        [from.longitude, from.latitude],
        [to.longitude, to.latitude]
      ],
      instructions: true
    })
  });

  const summary = payload &&
    Array.isArray(payload.routes) &&
    payload.routes[0] &&
    payload.routes[0].summary;
  const distanceMeters = summary && Number(summary.distance);
  const durationSeconds = summary && Number(summary.duration);

  if (
    !Number.isFinite(distanceMeters) ||
    distanceMeters < 0 ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 0
  ) {
    throw new Error("route_response_invalid");
  }

  return {
    distanceMeters,
    durationSeconds,
    distanceMiles: distanceMeters / METRES_PER_MILE,
    drivingHours: durationSeconds / SECONDS_PER_HOUR
  };
}

async function handleRoute(request, env) {
  const origin = request.headers.get("Origin");
  const allowedOrigin = env.ALLOWED_ORIGIN;

  if (!allowedOrigin || !origin || origin !== allowedOrigin) {
    return jsonResponse({ error: "origin_not_allowed" }, 403, origin, allowedOrigin);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": allowedOrigin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
        "Vary": "Origin"
      }
    });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, origin, allowedOrigin);
  }

  if (env.FREEROUTE_RESPONSE_SCHEMA_VERIFIED !== "true") {
    return jsonResponse({
      error: "route_schema_unverified",
      message: "FreeRoute's response format is not verified. No estimate was calculated."
    }, 503, origin, allowedOrigin);
  }

  if (!env.QUOTE_RATE_LIMITER) {
    return jsonResponse({ error: "rate_limiter_not_configured" }, 503, origin, allowedOrigin);
  }

  const ipAddress = request.headers.get("CF-Connecting-IP");
  if (!ipAddress) {
    return jsonResponse({ error: "request_unavailable" }, 400, origin, allowedOrigin);
  }

  let rateResult;
  try {
    rateResult = await env.QUOTE_RATE_LIMITER.limit({ key: ipAddress });
  } catch {
    return jsonResponse({ error: "rate_limiter_unavailable" }, 503, origin, allowedOrigin);
  }
  if (!rateResult.success) {
    return jsonResponse({ error: "rate_limit_exceeded" }, 429, origin, allowedOrigin);
  }

  if (!env.FR_KEY) {
    return jsonResponse({ error: "route_service_not_configured" }, 503, origin, allowedOrigin);
  }

  if (!env.COMPANY_BASE_POSTCODE) {
    return jsonResponse({ error: "base_postcode_not_configured" }, 503, origin, allowedOrigin);
  }

  const contentType = request.headers.get("Content-Type") || "";
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (!contentType.toLowerCase().includes("application/json") || contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "invalid_request" }, 400, origin, allowedOrigin);
  }

  let body;
  try {
    const rawBody = await readLimitedStream(request.body, MAX_BODY_BYTES);
    body = JSON.parse(rawBody);
  } catch (error) {
    const isOversized = error && error.message === "body_too_large";
    return jsonResponse(
      { error: isOversized ? "invalid_request" : "invalid_json" },
      400,
      origin,
      allowedOrigin
    );
  }

  const collectionPostcode = normalizePostcode(body && body.collectionPostcode);
  const deliveryPostcode = normalizePostcode(body && body.deliveryPostcode);
  const basePostcode = normalizePostcode(env.COMPANY_BASE_POSTCODE);

  if (!collectionPostcode || !deliveryPostcode || !basePostcode) {
    return jsonResponse({ error: "invalid_postcode" }, 400, origin, allowedOrigin);
  }

  try {
    const uniquePostcodes = Array.from(new Set([
      basePostcode,
      collectionPostcode,
      deliveryPostcode
    ]));
    const locations = await Promise.all(uniquePostcodes.map(async (postcode) => [
      postcode,
      await lookupPostcode(postcode)
    ]));
    const coordinates = Object.fromEntries(locations);

    const [baseToCollection, collectionToDelivery, deliveryToBase] = await Promise.all([
      getDrivingLeg(coordinates[basePostcode], coordinates[collectionPostcode], env.FR_KEY),
      getDrivingLeg(coordinates[collectionPostcode], coordinates[deliveryPostcode], env.FR_KEY),
      getDrivingLeg(coordinates[deliveryPostcode], coordinates[basePostcode], env.FR_KEY)
    ]);

    const legs = [
      { name: "Company base to collection", ...baseToCollection },
      { name: "Collection to delivery", ...collectionToDelivery },
      { name: "Delivery back to company base", ...deliveryToBase }
    ];

    return jsonResponse({
      routeCalculated: true,
      routeVerified: true,
      exactAddressesVerified: false,
      locationPrecision: "postcode-centroid",
      warning: "Routes use postcode-centre coordinates. They are approximate and must not be treated as exact address routes or a confirmed fixed price.",
      legs,
      totalDistanceMeters: legs.reduce((sum, leg) => sum + leg.distanceMeters, 0),
      totalDurationSeconds: legs.reduce((sum, leg) => sum + leg.durationSeconds, 0),
      totalMiles: legs.reduce((sum, leg) => sum + leg.distanceMiles, 0),
      totalDrivingHours: legs.reduce((sum, leg) => sum + leg.drivingHours, 0)
    }, 200, origin, allowedOrigin);
  } catch (error) {
    const code = error && error.message;
    const status = code === "postcode_not_found" ? 422 : 502;
    return jsonResponse({
      error: status === 422 ? "postcode_not_found" : "route_unavailable",
      message: status === 422
        ? "A postcode could not be verified. No estimate was calculated."
        : "One or more driving routes could not be verified. No estimate was calculated."
    }, status, origin, allowedOrigin);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname !== "/api/route") {
      return new Response("Not found", { status: 404 });
    }

    return handleRoute(request, env);
  }
};
