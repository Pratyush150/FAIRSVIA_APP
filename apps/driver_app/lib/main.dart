import 'package:core/core.dart';
import 'package:flutter/material.dart';
import 'package:push_notifications/push_notifications.dart';

import 'app.dart';

Future<void> main() async {
  runGuarded(() async {
    await configureCoreDependencies();
    // Push notifications, when the build carries Firebase settings
    // (docs/push-notifications.md); otherwise the app runs without push.
    await setUpPush();
    runApp(const DriverApp());
  });
}
