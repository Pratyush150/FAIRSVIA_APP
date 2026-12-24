import 'package:core/core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

/// [PushTokenSource] backed by Firebase Cloud Messaging.
///
/// Uses FCM *registration tokens* (`getToken`), which is what the backend's
/// HTTP v1 sender addresses (`message.token`). firebase_messaging 17 marks
/// these calls deprecated in favour of `register()`/`onRegistered`, which hand
/// out a Firebase Installation ID for FCM's newer direct-send instead; moving
/// to that needs the backend sender changed too and tested against a real
/// Firebase project, so it is deliberately not done yet.
// ignore_for_file: deprecated_member_use
class FirebasePushSource implements PushTokenSource {
  FirebasePushSource([FirebaseMessaging? messaging])
      : _messaging = messaging ?? FirebaseMessaging.instance;

  final FirebaseMessaging _messaging;

  @override
  String get platform =>
      defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';

  @override
  Future<bool> requestPermission() async {
    // Android 13+ shows the system "Allow notifications?" prompt; older
    // Android grants it at install. iOS always asks.
    final settings = await _messaging.requestPermission();
    return settings.authorizationStatus == AuthorizationStatus.authorized ||
        settings.authorizationStatus == AuthorizationStatus.provisional;
  }

  @override
  Future<String?> getToken() => _messaging.getToken();

  @override
  Stream<String> get onTokenRefresh => _messaging.onTokenRefresh;

  @override
  Future<void> deleteToken() => _messaging.deleteToken();
}
