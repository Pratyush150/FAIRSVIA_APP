import 'package:dio/dio.dart';

import '../network/api_exception.dart';

/// Someone the signed-in user has blocked (`GET /users/me/blocks`).
class BlockedPerson {
  const BlockedPerson({
    required this.userId,
    required this.name,
    required this.role,
    required this.blockedAt,
  });

  factory BlockedPerson.fromJson(Map<String, dynamic> json) => BlockedPerson(
        userId: json['userId'] as String,
        name: json['name'] as String? ?? 'User',
        role: json['role'] as String? ?? 'user',
        blockedAt: DateTime.tryParse(json['blockedAt'] as String? ?? '') ??
            DateTime.fromMillisecondsSinceEpoch(0),
      );

  final String userId;
  final String name;

  /// What they were on the trip you blocked them from: rider / driver / user.
  final String role;
  final DateTime blockedAt;
}

/// The user's block list: list and unblock. Blocking itself happens from a
/// trip (chat menu), through [ChatRemoteDataSource.blockPeer].
class BlocksRemoteDataSource {
  BlocksRemoteDataSource(this._dio);
  final Dio _dio;

  Future<List<BlockedPerson>> list() async {
    try {
      final res = await _dio.get<List<dynamic>>('/users/me/blocks');
      return (res.data ?? const [])
          .cast<Map<String, dynamic>>()
          .map(BlockedPerson.fromJson)
          .toList();
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<void> unblock(String userId) async {
    try {
      await _dio.delete<Map<String, dynamic>>('/users/me/blocks/$userId');
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }
}
