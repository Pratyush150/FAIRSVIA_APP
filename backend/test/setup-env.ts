// e2e suites share Redis with a running dev server. Without their own queue
// namespace, a suite's workers picked up the dev server's live jobs (dispatch
// offer loops, payment retries) — acting on real data, and making app.close()
// wait on someone else's job past the teardown limit.
process.env.QUEUE_PREFIX = 'e2e';

// e2e runs the mock payment provider, exactly as CI does (no key there). The
// dev container carries Stripe test keys, which otherwise sent every e2e card
// ride to Stripe's API — network-dependent, slow, and not what CI checks.
// Suites that need processor behaviour override PAYMENT_PROVIDER themselves.
process.env.STRIPE_SECRET_KEY = '';

// Market defaults, whatever the dev container's .env says (it may be set up
// for a pilot market): suites assert on dollar amounts and the default fee,
// exactly as CI runs them.
process.env.MARKET_CURRENCY = 'USD';
// Auto / bike are hidden in the product for now (EXTRA_TIERS); suites keep
// exercising them so they stay ready to switch on.
process.env.EXTRA_TIERS = 'auto,bike';
process.env.CANCELLATION_FEE = '5';
process.env.BUSINESS_TZ = 'Asia/Tashkent';
// The SOS list the suites assert (the code default); a pilot box sets its own.
process.env.EMERGENCY_NUMBERS = 'Police:102,Ambulance:103,Fire:101';

// The one demo number public-edge.e2e expects to be allowed a login code
// over the public edge.
process.env.OTP_PUBLIC_ECHO_PHONES = '+15550000001';

// Geo exactly as CI has it: no Google key, no OSRM/Nominatim, so routes are
// the built-in straight-line estimate. Suites book rides at made-up spots far
// out at sea (each suite its own dispatch cell); on a box with the real OSRM
// up, the out-of-map guard rightly refuses those with 422, and with the dev
// key set each estimate was a billed Google Routes call. The guard itself is
// covered by src/geo/osm-geo.provider.spec.ts.
process.env.GOOGLE_MAPS_API_KEY = '';
process.env.OSRM_BASE_URL = '';
process.env.NOMINATIM_BASE_URL = '';

// Push as CI has it: the mock provider. The dev container carries a real FCM
// service account, and a suite user with a device token would get real pushes.
process.env.FCM_SERVICE_ACCOUNT_JSON = '';
