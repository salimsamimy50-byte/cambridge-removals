# Cambridge removals route Worker

This Worker is a separate backend for the static GitHub Pages website. It is
not deployed or active until configured in a Cloudflare account.

> Current website status: the quotation and contact forms send through
> FormSubmit and do not call this Worker. Keep this backend dormant; it is
> retained only for possible future routing work.

## What it does

- Accepts only `POST /api/route` and CORS preflight from one configured origin.
- Validates collection and delivery postcodes and looks up their coordinates,
  along with the company base postcode, using Postcodes.io.
- Requests the three driving legs from FreeRoute's documented
  `/v1/directions/driving-car` endpoint.
- Returns both raw metres/seconds and converted miles/hours.
- Marks routes as postcode-centroid approximations. It does not verify street
  addresses or produce a confirmed fixed price.
- Uses the Cloudflare rate-limit binding (10 requests per IP per 60 seconds).

Cloudflare rate limiting is enforced per location and is best-effort rather
than a strict global request cap. CORS is not authentication; the rate limiter
and bounded request body are additional abuse controls.

## Future setup only - not required for the current website

Do not deploy or enable this Worker as part of the current website publication.
If routing is reconsidered later:

1. Install Wrangler 4.36.0 or later and authenticate to the intended
   Cloudflare account.
2. Set `ALLOWED_ORIGIN` in `wrangler.toml` to the exact site origin, for
   example `https://OWNER.github.io` for a GitHub Pages site, regardless of
   its repository path. Do not include a path or trailing slash. For a custom
   domain, use its origin instead.
3. Ensure the `namespace_id` in `wrangler.toml` is unique in that account.
4. Confirm FreeRoute's current raw response fields and units. Only then change
   `FREEROUTE_RESPONSE_SCHEMA_VERIFIED` to `"true"` in `wrangler.toml`. While it
   remains `"false"`, the Worker refuses route requests and produces no
   estimate.
5. Add the FreeRoute key as a Cloudflare secret, never in the website files:

   ```powershell
   npx wrangler secret put FR_KEY
   ```

6. From this folder, run `npx wrangler deploy`.
7. Rebuild and review the quote integration before reconnecting the Worker to
   the website. Do not add a Worker URL to browser code.
8. Test valid and invalid requests, upstream failures, the origin allowlist and
   rate limits before any customer use.

The FreeRoute public homepage currently confirms the directions endpoint,
Bearer authentication, and a JSON request containing `coordinates` and
`instructions`:
<https://freeroute.org/>. The linked API documentation host
<https://api.maps.freeroute.org/> currently returns 404, and the homepage
example does not show the raw REST response or specify its distance/time units.
The Worker currently expects an OpenRouteService-compatible
`routes[0].summary.distance` / `.duration` response, so this response shape and
metres/seconds units are **not yet verified** against FreeRoute. Keep the
frontend Worker URL unset and do not enable customer estimates until FreeRoute
provides a current response schema or a controlled test confirms it.

Postcodes.io returns postcode coordinates, not property entrance coordinates.
Its postcode lookup endpoint is documented at <https://postcodes.io/docs>.
FreeRoute street-address geocoding is not wired because its exact endpoint and
response contract must be confirmed from current provider documentation first.
All route-derived outputs are therefore labelled approximate and are not a
fixed price.
