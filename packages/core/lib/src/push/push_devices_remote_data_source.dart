import 'package:dio/dio.dart';

import '../network/api_exception.dart';

/// Registers this device's push token with the backend
/// (`/notifications/devices`), so server-side events (driver assigned,
/// arriving, trip completed, payment) reach the phone as notifications.
class PushDevicesRemoteDataSource {
  PushDevicesRemoteDataSource(this._dio);

  final Dio _dio;

  Future<void> register(String token, String platform) async {
    try {
      await _dio.post<Map<String, dynamic>>(
        '/notifications/devices',
        data: {'token': token, 'platform': platform},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<void> unregister(String token) async {
    try {
      await _dio.delete<Map<String, dynamic>>(
        '/notifications/devices',
        data: {'token': token},
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }
}
