import { BadGatewayException, Logger } from '@nestjs/common';
import {
  GeoProvider,
  LatLng,
  PlaceDetails,
  PlacePrediction,
  PLACES_BIAS_RADIUS_M,
  RouteResult,
} from './geo-provider.interface';
import {
  formatFreeTextAddress,
  formatGoogleReverse,
  googleReverseAddress,
} from './place-label';

/**
 * Real Google Maps Platform provider. Requires GOOGLE_MAPS_API_KEY with
 * Places API (New), Routes API and Geocoding API enabled — the legacy Places /
 * Directions endpoints cannot be enabled on new Google Cloud projects. Called
 * server-side so the key is never exposed to clients.
 */
export class GoogleGeoProvider implements GeoProvider {
  private readonly logger = new Logger('GoogleGeo');
  private static readonly base = 'https://maps.googleapis.com/maps/api';
  private static readonly placesBase = 'https://places.googleapis.com/v1';
  private static readonly routesUrl =
    'https://routes.googleapis.com/directions/v2:computeRoutes';

  constructor(private readonly apiKey: string) {}

  async autocomplete(
    query: string,
    sessionToken?: string,
    bias?: LatLng,
  ): Promise<PlacePrediction[]> {
    const body: Record<string, unknown> = { input: query };
    if (sessionToken) body.sessionToken = sessionToken;
    if (bias) {
      // Soft bias (not a strict bound): a ~20 km circle around the rider so
      // "Main St" resolves to the one nearby, not the one across the country.
      // `origin` makes Google return distanceMeters per prediction.
      const point = { latitude: bias.lat, longitude: bias.lng };
      body.locationBias = { circle: { center: point, radius: PLACES_BIAS_RADIUS_M } };
      body.origin = point;
    }

    const data = await this.postJson(`${GoogleGeoProvider.placesBase}/places:autocomplete`, body);
    const suggestions = (data.suggestions ?? []) as any[];
    return suggestions
      .map((s) => s.placePrediction)
      .filter(Boolean)
      .map((p) => {
        const distance = Number(p.distanceMeters);
        const description = (p.text?.text ?? '') as string;
        return {
          placeId: p.placeId as string,
          primaryText: p.structuredFormat?.mainText?.text ?? description,
          secondaryText: p.structuredFormat?.secondaryText?.text ?? '',
          description,
          ...(Number.isFinite(distance) ? { distanceM: Math.round(distance) } : {}),
        };
      });
  }

  async placeDetails(placeId: string, sessionToken?: string): Promise<PlaceDetails> {
    const url = new URL(`${GoogleGeoProvider.placesBase}/places/${encodeURIComponent(placeId)}`);
    if (sessionToken) url.searchParams.set('sessionToken', sessionToken);
    const result = await this.requestJson(url, {
      method: 'GET',
      headers: this.headers('id,formattedAddress,location'),
    });
    if (!result?.location) throw new BadGatewayException('Place details unavailable');
    return {
      placeId,
      address: result.formattedAddress as string,
      location: {
        lat: result.location.latitude as number,
        lng: result.location.longitude as number,
      },
    };
  }

  async reverse(location: LatLng): Promise<PlaceDetails> {
    const url = new URL(`${GoogleGeoProvider.base}/geocode/json`);
    url.searchParams.set('latlng', `${location.lat},${location.lng}`);
    url.searchParams.set('key', this.apiKey);

    const data = await this.getJson(url);
    const result = (data.results ?? [])[0];
    const address = googleReverseAddress(data.results) || 'Current location';
    const short =
      formatGoogleReverse(data.results) ?? formatFreeTextAddress(address);
    return {
      placeId: result?.place_id ?? `latlng:${location.lat},${location.lng}`,
      address,
      location,
      label: short.label,
      detail: short.detail,
    };
  }

  async route(origin: LatLng, destination: LatLng): Promise<RouteResult> {
    const wp = (l: LatLng) => ({ location: { latLng: { latitude: l.lat, longitude: l.lng } } });
    const data = await this.postJson(
      GoogleGeoProvider.routesUrl,
      {
        origin: wp(origin),
        destination: wp(destination),
        travelMode: 'DRIVE',
        // Plain (non-traffic-aware) routing matches what the fare model was
        // calibrated on and keeps the request in the cheaper Routes SKU.
        routingPreference: 'TRAFFIC_UNAWARE',
      },
      'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
    );
    const route = (data.routes ?? [])[0];
    if (!route) throw new BadGatewayException('No route found');
    return {
      distanceM: route.distanceMeters as number,
      // Routes returns the duration as a protobuf string, e.g. "928s".
      durationS: Math.round(parseFloat(String(route.duration ?? '0'))),
      polyline: route.polyline.encodedPolyline as string,
    };
  }

  private headers(fieldMask?: string): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': this.apiKey,
      ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}),
    };
  }

  private postJson(url: string, body: unknown, fieldMask?: string): Promise<any> {
    return this.requestJson(new URL(url), {
      method: 'POST',
      headers: this.headers(fieldMask),
      body: JSON.stringify(body),
    });
  }

  /** Places (New) / Routes: HTTP status carries the error, body is {error:{status,message}}. */
  private async requestJson(url: URL, init: RequestInit): Promise<any> {
    let res: Response;
    try {
      res = await fetch(url, init);
    } catch (e) {
      this.logger.error(`Google Maps request failed: ${(e as Error).message}`);
      throw new BadGatewayException('Maps provider unreachable');
    }
    if (!res.ok) {
      let detail = '';
      try {
        const err = (await res.json())?.error;
        detail = `${err?.status ?? ''} ${err?.message ?? ''}`.trim();
      } catch {
        /* body was not JSON */
      }
      this.logger.error(`Google Maps ${res.status}: ${detail}`);
      throw new BadGatewayException(`Maps provider error: ${res.status}`);
    }
    return res.json();
  }

  private async getJson(url: URL): Promise<any> {
    let res: Response;
    try {
      res = await fetch(url);
    } catch (e) {
      this.logger.error(`Google Maps request failed: ${(e as Error).message}`);
      throw new BadGatewayException('Maps provider unreachable');
    }
    if (!res.ok) {
      throw new BadGatewayException(`Maps provider error: ${res.status}`);
    }
    const data = await res.json();
    // Google returns 200 with a status field for API-level errors.
    if (data.status && data.status !== 'OK' && data.status !== 'ZERO_RESULTS') {
      this.logger.error(`Google Maps status ${data.status}: ${data.error_message ?? ''}`);
      throw new BadGatewayException(`Maps provider: ${data.status}`);
    }
    return data;
  }
}
