import 'package:firebase_core/firebase_core.dart';

/// The Firebase app this build talks to, given at build time:
///
///     --dart-define=FIREBASE_PROJECT_ID=fairsvia-prod
///     --dart-define=FIREBASE_SENDER_ID=123456789012
///     --dart-define=FIREBASE_API_KEY=AIza...
///     --dart-define=FIREBASE_APP_ID=1:123456789012:android:abc123
///
/// All four come from the Firebase console (Project settings → Your apps;
/// each app, rider and driver, has its own App ID). They identify the app,
/// they are not secrets: the same values sit in every google-services.json.
///
/// When any is missing the build has no push, and nothing else changes.
class FirebasePushConfig {
  const FirebasePushConfig({
    required this.projectId,
    required this.senderId,
    required this.apiKey,
    required this.appId,
  });

  final String projectId;
  final String senderId;
  final String apiKey;
  final String appId;

  static const FirebasePushConfig fromEnvironment = FirebasePushConfig(
    projectId: String.fromEnvironment('FIREBASE_PROJECT_ID'),
    senderId: String.fromEnvironment('FIREBASE_SENDER_ID'),
    apiKey: String.fromEnvironment('FIREBASE_API_KEY'),
    appId: String.fromEnvironment('FIREBASE_APP_ID'),
  );

  bool get isComplete =>
      projectId.isNotEmpty &&
      senderId.isNotEmpty &&
      apiKey.isNotEmpty &&
      appId.isNotEmpty;

  FirebaseOptions get options => FirebaseOptions(
        apiKey: apiKey,
        appId: appId,
        messagingSenderId: senderId,
        projectId: projectId,
      );
}
