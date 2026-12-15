import 'package:flutter_test/flutter_test.dart';
import 'package:rider_app/features/trip/sheets/ride_sheets.dart';
import 'package:shared_models/shared_models.dart';

TripEstimate _estimate({double? fee, int? grace, int? wait}) => TripEstimate(
      distanceM: 1000,
      durationS: 300,
      polyline: '',
      surge: 1,
      currency: 'USD',
      pickup: const GeoPoint(1, 2),
      dropoff: const GeoPoint(3, 4),
      tiers: const [],
      cancellationFee: fee,
      cancelGraceSeconds: grace,
      noShowWaitSeconds: wait,
    );

void main() {
  test('states the grace period, the fee and the no-show rule', () {
    final text = cancelTerms(_estimate(fee: 5, grace: 120, wait: 300))!;
    expect(text, contains('Free for 2 min after a driver accepts'));
    expect(text, contains('\$5'));
    expect(text, contains('never more than the fare'));
    expect(text, contains('within 5 min of your driver arriving'));
  });

  test('no grace period: the fee applies from acceptance', () {
    final text = cancelTerms(_estimate(fee: 5, grace: 0))!;
    expect(text, startsWith('A \$5'));
    expect(text, isNot(contains('come out')));
  });

  test('nothing to say without a fee from the server', () {
    expect(cancelTerms(_estimate()), isNull);
    expect(cancelTerms(_estimate(fee: 0, grace: 120)), isNull);
  });
}
