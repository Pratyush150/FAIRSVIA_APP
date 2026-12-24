import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:core/core.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockDevices extends Mock implements PushDevicesRemoteDataSource {}

class FakeSource implements PushTokenSource {
  FakeSource({this.allowed = true, this.token = 'tok-1'});

  bool allowed;
  String? token;
  int deletes = 0;
  int _next = 2;
  final refresh = StreamController<String>.broadcast();

  @override
  String get platform => 'android';
  @override
  Future<bool> requestPermission() async => allowed;
  @override
  Future<String?> getToken() async => token;
  @override
  Stream<String> get onTokenRefresh => refresh.stream;
  @override
  Future<void> deleteToken() async {
    deletes++;
    token = 'tok-${_next++}';
  }
}

const signedIn = AuthState(status: AuthStatus.authenticated);
const signedOut = AuthState(status: AuthStatus.unauthenticated);

void main() {
  late MockDevices devices;
  late FakeSource source;
  late MockAuthBloc bloc;
  late StreamController<AuthState> states;
  late PushRegistrar registrar;

  setUp(() {
    devices = MockDevices();
    source = FakeSource();
    bloc = MockAuthBloc();
    states = StreamController<AuthState>.broadcast();
    whenListen(bloc, states.stream, initialState: const AuthState());
    when(() => devices.register(any(), any())).thenAnswer((_) async {});
    when(() => devices.unregister(any())).thenAnswer((_) async {});
    registrar = PushRegistrar(source, devices);
  });

  tearDown(() => registrar.dispose());

  Future<void> emit(AuthState s) async {
    states.add(s);
    await pumpEventQueue();
  }

  test('registers the token with the platform once signed in', () async {
    registrar.attach(bloc);
    await emit(signedIn);
    verify(() => devices.register('tok-1', 'android')).called(1);
    expect(registrar.registeredToken, 'tok-1');
  });

  test('a session restored at start-up registers too', () async {
    whenListen(bloc, states.stream, initialState: signedIn);
    registrar.attach(bloc);
    await pumpEventQueue();
    verify(() => devices.register('tok-1', 'android')).called(1);
  });

  test('nothing is registered when the person declines notifications',
      () async {
    source.allowed = false;
    registrar.attach(bloc);
    await emit(signedIn);
    verifyNever(() => devices.register(any(), any()));
  });

  test('a refreshed token replaces the old one on the server', () async {
    registrar.attach(bloc);
    await emit(signedIn);
    source.refresh.add('tok-9');
    await pumpEventQueue();
    verify(() => devices.register('tok-9', 'android')).called(1);
    verify(() => devices.unregister('tok-1')).called(1);
    expect(registrar.registeredToken, 'tok-9');
  });

  test('409 (token still on another account): takes a fresh token, retries',
      () async {
    when(() => devices.register('tok-1', any()))
        .thenThrow(const ApiException('taken', statusCode: 409));
    registrar.attach(bloc);
    await emit(signedIn);
    expect(source.deletes, 1);
    verify(() => devices.register('tok-2', 'android')).called(1);
    expect(registrar.registeredToken, 'tok-2');
  });

  test('sign-out unregisters, then invalidates the token', () async {
    registrar.attach(bloc);
    await emit(signedIn);
    await registrar.onSigningOut();
    verify(() => devices.unregister('tok-1')).called(1);
    expect(source.deletes, 1);
    expect(registrar.registeredToken, isNull);
    // The bloc then reports signed-out: nothing more to do.
    await emit(signedOut);
    expect(source.deletes, 1);
  });

  test('an expired session invalidates the token without calling the API',
      () async {
    registrar.attach(bloc);
    await emit(signedIn);
    await emit(signedOut);
    verifyNever(() => devices.unregister(any()));
    expect(source.deletes, 1);
  });

  test('a server error is swallowed and the next sign-in tries again',
      () async {
    when(() => devices.register(any(), any()))
        .thenThrow(const ApiException('down', statusCode: 503));
    registrar.attach(bloc);
    await emit(signedIn);
    expect(registrar.registeredToken, isNull);

    when(() => devices.register(any(), any())).thenAnswer((_) async {});
    await emit(signedOut);
    await emit(signedIn);
    expect(registrar.registeredToken, isNotNull);
  });
}
