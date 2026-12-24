import 'package:core/core.dart';
import 'package:flutter/material.dart';
import 'package:push_notifications/push_notifications.dart';

import 'app.dart';
import 'features/payments/stripe_card_adder.dart';

Future<void> main() async {
  runGuarded(() async {
    await configureCoreDependencies();
    // Push notifications, when the build carries Firebase settings
    // (docs/push-notifications.md); otherwise the app runs without push.
    await setUpPush();
    // Register the real Stripe PaymentSheet card-adder so PaymentMethodsPage
    // uses it (falls back to the mock sheet when Stripe isn't configured).
    sl.registerSingleton<StripeCardAdder>(addStripeCard);
    runApp(const RiderApp());
  });
}
