import 'package:core/core.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockBlocks extends Mock implements BlocksRemoteDataSource {}

void main() {
  late MockBlocks blocks;
  setUp(() => blocks = MockBlocks());

  BlockedPerson person() => BlockedPerson(
        userId: 'u1',
        name: 'Dana Block',
        role: 'driver',
        blockedAt: DateTime(2026, 12, 15),
      );

  testWidgets('lists blocked people and unblocks after confirming', (tester) async {
    var list = [person()];
    when(() => blocks.list()).thenAnswer((_) async => list);
    when(() => blocks.unblock('u1')).thenAnswer((_) async => list = []);
    await tester.pumpWidget(MaterialApp(home: BlockedPeoplePage(blocks: blocks)));
    await tester.pumpAndSettle();

    expect(find.text('Dana Block'), findsOneWidget);
    expect(find.textContaining('Driver · blocked 12/15/2026'), findsOneWidget);

    await tester.tap(find.text('Unblock'));
    await tester.pumpAndSettle();
    expect(find.text('Unblock Dana Block?'), findsOneWidget);
    await tester.tap(find.byKey(const Key('confirm-unblock')));
    await tester.pumpAndSettle();

    verify(() => blocks.unblock('u1')).called(1);
    expect(find.text('No one blocked'), findsOneWidget);
  });

  testWidgets('empty state explains where blocking happens', (tester) async {
    when(() => blocks.list()).thenAnswer((_) async => []);
    await tester.pumpWidget(MaterialApp(home: BlockedPeoplePage(blocks: blocks)));
    await tester.pumpAndSettle();
    expect(find.text('No one blocked'), findsOneWidget);
    expect(find.textContaining('from the chat on a trip'), findsOneWidget);
  });
}
