import 'package:flutter_test/flutter_test.dart';
import 'package:push_notifications/push_notifications.dart';

void main() {
  test('a build without Firebase settings has push off', () async {
    expect(FirebasePushConfig.fromEnvironment.isComplete, isFalse);
    expect(await setUpPush(), isNull);
  });

  test('all four settings are needed', () {
    const full = FirebasePushConfig(
      projectId: 'p', senderId: '1', apiKey: 'k', appId: '1:1:android:a');
    expect(full.isComplete, isTrue);
    expect(
      const FirebasePushConfig(projectId: 'p', senderId: '1', apiKey: 'k', appId: '')
          .isComplete,
      isFalse,
    );
    expect(full.options.messagingSenderId, '1');
  });
}
