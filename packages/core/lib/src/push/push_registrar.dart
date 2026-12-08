import 'dart:async';

import 'package:flutter/foundation.dart';

import '../auth/bloc/auth_bloc.dart';
import '../network/api_exception.dart';
import 'push_devices_remote_data_source.dart';

/// Where push tokens come from. `core` does not depend on Firebase: the
/// rider and driver apps register a Firebase-backed source
/// (package `push_notifications`); tests use a fake.
abstract class PushTokenSource {
  /// `android` or `ios` (the backend's `platform` values).
  String get platform;

  /// Ask the OS for permission to show notifications (Android 13+, iOS).
  /// False when the person declines.
  Future<bool> requestPermission();

  /// The current device token, or null when none is available.
  Future<String?> getToken();

  /// New tokens issued by the push service (it rotates them).
  Stream<String> get onTokenRefresh;

  /// Invalidate this device's token, so the next [getToken] returns a new
  /// one. Used on sign-out: the old token then stops working at FCM and the
  /// backend prunes it on the next send.
  Future<void> deleteToken();
}

/// Keeps the backend's device list in step with who is signed in on this
/// phone: registers the token on sign-in (and on every token refresh),
/// unregisters it on sign-out.
///
/// Every step is best-effort. Push is a convenience on top of the live socket
/// connection, so a failure here is logged and never blocks sign-in or
/// sign-out.
class PushRegistrar {
  PushRegistrar(this._source, this._remote);

  final PushTokenSource _source;
  final PushDevicesRemoteDataSource _remote;

  String? _registered;
  StreamSubscription<String>? _refreshSub;
  StreamSubscription<AuthState>? _authSub;
  Future<void> _queue = Future.value();

  /// The token the backend currently holds for this device, if any.
  @visibleForTesting
  String? get registeredToken => _registered;

  /// Follow [bloc]: register when it becomes authenticated; drop the local
  /// state when it leaves (a session that expired can no longer call the API,
  /// so [onSigningOut] is the path that unregisters, via the sign-out hook).
  void attach(AuthBloc bloc) {
    _authSub?.cancel();
    var wasSignedIn = bloc.state.status == AuthStatus.authenticated;
    if (wasSignedIn) _enqueue(_signedIn);
    _authSub = bloc.stream.listen((s) {
      final signedIn = s.status == AuthStatus.authenticated;
      if (signedIn && !wasSignedIn) _enqueue(_signedIn);
      if (!signedIn && wasSignedIn) _enqueue(_signedOutLocally);
      wasSignedIn = signedIn;
    });
  }

  /// Call while the session is still valid, before the tokens are wiped
  /// (wired as [AuthRepository]'s sign-out hook).
  Future<void> onSigningOut() => _enqueue(_signingOut);

  Future<void> dispose() async {
    await _authSub?.cancel();
    await _refreshSub?.cancel();
  }

  // Serialise the steps so a quick sign-in/sign-out can't interleave.
  Future<void> _enqueue(Future<void> Function() step) {
    final next = _queue.then((_) => step()).catchError((Object e) {
      debugPrint('push: $e');
    });
    _queue = next;
    return next;
  }

  Future<void> _signedIn() async {
    if (!await _source.requestPermission()) return;
    final token = await _source.getToken();
    if (token == null || token.isEmpty) return;
    await _register(token);
    await _refreshSub?.cancel();
    _refreshSub = _source.onTokenRefresh.listen(
      (t) => _enqueue(() => _register(t)),
    );
  }

  Future<void> _register(String token) async {
    if (token == _registered) return;
    try {
      await _remote.register(token, _source.platform);
    } on ApiException catch (e) {
      // 409: this device's token still belongs to another account (it
      // signed out without reaching the server). Take a fresh token, which
      // the backend has never seen, and try once more.
      if (e.statusCode != 409) rethrow;
      await _source.deleteToken();
      final fresh = await _source.getToken();
      if (fresh == null || fresh.isEmpty) return;
      await _remote.register(fresh, _source.platform);
      token = fresh;
    }
    final old = _registered;
    _registered = token;
    if (old != null && old != token) {
      await _remote.unregister(old).catchError((_) {});
    }
  }

  Future<void> _signingOut() async {
    await _refreshSub?.cancel();
    _refreshSub = null;
    final token = _registered;
    _registered = null;
    if (token != null) {
      await _remote
          .unregister(token)
          .timeout(const Duration(seconds: 3))
          .catchError((_) {});
    }
    await _source.deleteToken();
  }

  Future<void> _signedOutLocally() async {
    await _refreshSub?.cancel();
    _refreshSub = null;
    if (_registered == null) return;
    // Expired session: the API won't accept an unregister any more. Delete
    // the token so it stops working; the backend prunes it on the next send.
    _registered = null;
    await _source.deleteToken();
  }
}
