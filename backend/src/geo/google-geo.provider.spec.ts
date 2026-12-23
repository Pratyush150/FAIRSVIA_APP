import { GoogleGeoProvider } from './google-geo.provider';
import { PLACES_BIAS_RADIUS_M } from './geo-provider.interface';

/** Places API (New) autocomplete with the rider's position as a soft bias. The
 *  HTTP layer is mocked; assertions are on the request and the mapping. */
describe('GoogleGeoProvider.autocomplete', () => {
  const originalFetch = global.fetch;
  let lastUrl: string | undefined;
  let lastInit: RequestInit | undefined;

  function mockGoogle(body: unknown, ok = true, status = 200) {
    global.fetch = jest.fn(async (url: URL | string, init?: RequestInit) => {
      lastUrl = String(url);
      lastInit = init;
      return { ok, status, json: async () => body } as Response;
    }) as unknown as typeof fetch;
  }
  const sent = () => JSON.parse(String(lastInit!.body));

  afterEach(() => {
    global.fetch = originalFetch;
    lastUrl = undefined;
    lastInit = undefined;
  });

  it('POSTs to places:autocomplete with the key header, a ~20 km circle bias + origin + session token, and maps the result', async () => {
    mockGoogle({
      suggestions: [
        {
          placePrediction: {
            placeId: 'g1',
            text: { text: 'Main St, Miami, FL' },
            structuredFormat: { mainText: { text: 'Main St' }, secondaryText: { text: 'Miami, FL' } },
            distanceMeters: 1234.6,
          },
        },
        { placePrediction: { placeId: 'g2', text: { text: 'Main St, Ohio' } } }, // no distance
        { queryPrediction: { text: { text: 'main street' } } }, // not a place: ignored
      ],
    });
    const geo = new GoogleGeoProvider('key');
    const preds = await geo.autocomplete('main', 'sess', { lat: 25.77, lng: -80.19 });

    expect(lastUrl).toBe('https://places.googleapis.com/v1/places:autocomplete');
    expect(lastInit!.method).toBe('POST');
    expect((lastInit!.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('key');
    const body = sent();
    expect(body.input).toBe('main');
    expect(body.sessionToken).toBe('sess');
    expect(body.locationBias.circle).toEqual({
      center: { latitude: 25.77, longitude: -80.19 },
      radius: PLACES_BIAS_RADIUS_M,
    });
    expect(PLACES_BIAS_RADIUS_M).toBe(20000);
    expect(body.origin).toEqual({ latitude: 25.77, longitude: -80.19 });
    expect(preds).toHaveLength(2);
    expect(preds[0]).toEqual({
      placeId: 'g1',
      primaryText: 'Main St',
      secondaryText: 'Miami, FL',
      description: 'Main St, Miami, FL',
      distanceM: 1235,
    });
    expect(preds[1]).not.toHaveProperty('distanceM');
    expect(preds[1].primaryText).toBe('Main St, Ohio');
  });

  it('sends no bias fields when none is given, and returns [] for an empty response', async () => {
    mockGoogle({});
    const preds = await new GoogleGeoProvider('key').autocomplete('main');
    expect(preds).toEqual([]);
    expect(sent()).toEqual({ input: 'main' });
  });

  it('turns a Google error into a 502 without leaking the key', async () => {
    mockGoogle({ error: { status: 'PERMISSION_DENIED', message: 'nope' } }, false, 403);
    await expect(new GoogleGeoProvider('secret-key').autocomplete('x')).rejects.toThrow(
      'Maps provider error: 403',
    );
  });
});

describe('GoogleGeoProvider.placeDetails', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('GETs the place with a field mask and maps location', async () => {
    let url = '';
    let init: RequestInit | undefined;
    global.fetch = jest.fn(async (u: URL | string, i?: RequestInit) => {
      url = String(u);
      init = i;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'g1',
          formattedAddress: '1 Main St, Miami, FL',
          location: { latitude: 25.77, longitude: -80.19 },
        }),
      } as Response;
    }) as unknown as typeof fetch;
    const d = await new GoogleGeoProvider('key').placeDetails('g1', 'sess');
    expect(url).toBe('https://places.googleapis.com/v1/places/g1?sessionToken=sess');
    expect(init!.method).toBe('GET');
    expect((init!.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
      'id,formattedAddress,location',
    );
    expect(d).toEqual({
      placeId: 'g1',
      address: '1 Main St, Miami, FL',
      location: { lat: 25.77, lng: -80.19 },
    });
  });

  it('502s when Google returns no location', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })) as unknown as typeof fetch;
    await expect(new GoogleGeoProvider('key').placeDetails('g1')).rejects.toThrow('Place details unavailable');
  });
});

describe('GoogleGeoProvider.route', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('calls Routes computeRoutes and maps distance, "928s" duration and polyline', async () => {
    let url = '';
    let init: RequestInit | undefined;
    global.fetch = jest.fn(async (u: URL | string, i?: RequestInit) => {
      url = String(u);
      init = i;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          routes: [{ distanceMeters: 13890, duration: '928s', polyline: { encodedPolyline: 'abc_def' } }],
        }),
      } as Response;
    }) as unknown as typeof fetch;
    const r = await new GoogleGeoProvider('key').route({ lat: 28.54, lng: -81.38 }, { lat: 28.48, lng: -81.46 });
    expect(url).toBe('https://routes.googleapis.com/directions/v2:computeRoutes');
    const body = JSON.parse(String(init!.body));
    expect(body.travelMode).toBe('DRIVE');
    expect(body.origin.location.latLng).toEqual({ latitude: 28.54, longitude: -81.38 });
    expect(body.destination.location.latLng).toEqual({ latitude: 28.48, longitude: -81.46 });
    expect((init!.headers as Record<string, string>)['X-Goog-FieldMask']).toContain(
      'routes.polyline.encodedPolyline',
    );
    expect(r).toEqual({ distanceM: 13890, durationS: 928, polyline: 'abc_def' });
  });

  it('502s with "No route found" when Google returns no routes', async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })) as unknown as typeof fetch;
    await expect(
      new GoogleGeoProvider('key').route({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }),
    ).rejects.toThrow('No route found');
  });
});

describe('GoogleGeoProvider.reverse', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('returns the full address plus a short label/detail', async () => {
    const { GOOGLE_KASBA_PETH } = await import('./place-label.fixtures');
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ status: 'OK', results: GOOGLE_KASBA_PETH }),
    })) as unknown as typeof fetch;
    const r = await new GoogleGeoProvider('key').reverse({ lat: 18.5, lng: 73.85 });
    expect(r.address).toBe(GOOGLE_KASBA_PETH[0].formatted_address);
    expect(r.label).toBe('Mote Mangal Karyalay Rd');
    expect(r.detail).toBe('Dattwadi, Pune');
  });
});
