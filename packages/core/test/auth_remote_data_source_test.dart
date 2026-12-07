import 'dart:convert';

import 'package:core/core.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

/// Records each request (path + JSON body) and answers like the auth API.
class _AuthAdapter implements HttpClientAdapter {
  final calls = <(String, Map<String, dynamic>)>[];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final body = options.data is Map
        ? Map<String, dynamic>.from(options.data as Map)
        : <String, dynamic>{};
    calls.add((options.path, body));
    final Object reply = options.path.endsWith('/request')
        ? {'requestId': 'r1', 'devCode': '123456'}
        : {
            'accessToken': 'a',
            'refreshToken': 'r',
            'user': {
              'id': 'u1',
              'phone': null,
              'email': body['email'],
              'role': 'rider',
            },
          };
    return ResponseBody.fromString(
      jsonEncode(reply),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  late _AuthAdapter adapter;
  late AuthRemoteDataSource remote;

  setUp(() {
    adapter = _AuthAdapter();
    remote = AuthRemoteDataSource(Dio()..httpClientAdapter = adapter);
  });

  test('an email address uses the email sign-in endpoints', () async {
    final r = await remote.requestOtp('rider@example.com');
    expect(r.devCode, '123456');
    final session = await remote.verifyOtp('rider@example.com', '123456');

    expect(adapter.calls[0].$1, '/auth/email/request');
    expect(adapter.calls[0].$2, {'email': 'rider@example.com'});
    expect(adapter.calls[1].$1, '/auth/email/verify');
    expect(adapter.calls[1].$2, {'email': 'rider@example.com', 'code': '123456'});
    // An email-only account has no phone yet.
    expect(session.user.phone, isNull);
    expect(session.user.email, 'rider@example.com');
  });

  test('a phone number still uses the SMS endpoints', () async {
    await remote.requestOtp('+919876543210');
    await remote.verifyOtp('+919876543210', '123456');
    expect(adapter.calls[0].$1, '/auth/otp/request');
    expect(adapter.calls[0].$2, {'phone': '+919876543210'});
    expect(adapter.calls[1].$1, '/auth/otp/verify');
  });
}
