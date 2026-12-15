import 'package:dio/dio.dart';
import 'package:shared_models/shared_models.dart';

import '../network/api_exception.dart';

/// Loads/sends in-trip chat messages (`/trips/:id/messages`). Live delivery is
/// over the socket (`trip:message`); this REST source loads history and offers
/// a send fallback when the socket isn't connected.
class ChatRemoteDataSource {
  ChatRemoteDataSource(this._dio);
  final Dio _dio;

  Future<List<ChatMessage>> history(String tripId) async {
    try {
      final res = await _dio.get<List<dynamic>>('/trips/$tripId/messages');
      return (res.data ?? const [])
          .cast<Map<String, dynamic>>()
          .map(ChatMessage.fromJson)
          .toList();
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  Future<ChatMessage> send(String tripId, String text) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/trips/$tripId/messages',
        data: {'text': text},
      );
      return ChatMessage.fromJson(res.data!);
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  /// Reports this trip's chat to the safety team (a ticket with the
  /// transcript); [block] also blocks the other person.
  Future<ChatReportResult> report(
    String tripId, {
    required String reason,
    String? note,
    bool block = false,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '/trips/$tripId/messages/report',
        data: {
          'reason': reason,
          if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
          'block': block,
        },
      );
      return ChatReportResult(
        ticketId: res.data?['ticketId'] as String?,
        blocked: res.data?['blocked'] == true,
      );
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }

  /// Blocks the other person on this trip: they won't be matched again.
  Future<void> blockPeer(String tripId) async {
    try {
      await _dio.post<Map<String, dynamic>>('/trips/$tripId/block');
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    }
  }
}

class ChatReportResult {
  const ChatReportResult({this.ticketId, this.blocked = false});
  final String? ticketId;
  final bool blocked;
}

/// The reasons the server accepts, with what the user reads.
const List<(String, String)> kChatReportReasons = [
  ('harassment', 'Harassment or bullying'),
  ('threats', 'Threats or violence'),
  ('sexual', 'Sexual or inappropriate messages'),
  ('hate', 'Hate or discrimination'),
  ('spam', 'Spam or scam'),
  ('other', 'Something else'),
];
