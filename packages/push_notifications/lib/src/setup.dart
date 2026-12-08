import 'package:core/core.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';

import 'firebase_push_config.dart';
import 'firebase_push_source.dart';

/// Start Firebase and turn on push for this app, if the build carries the
/// Firebase settings ([FirebasePushConfig]). Returns the registrar, or null
/// when push is off (settings missing, web, or Firebase failed to start).
/// Call from `main()` after `configureCoreDependencies()`, then
/// `registrar?.attach(authBloc)` in the app's root widget.
Future<PushRegistrar?> setUpPush({
  FirebasePushConfig config = FirebasePushConfig.fromEnvironment,
}) async {
  if (kIsWeb || !config.isComplete) {
    debugPrint('push: off (no Firebase settings in this build)');
    return null;
  }
  try {
    await Firebase.initializeApp(options: config.options);
  } catch (e) {
    // Never let push stop the app from starting.
    debugPrint('push: Firebase failed to start: $e');
    return null;
  }
  return enablePush(FirebasePushSource());
}
