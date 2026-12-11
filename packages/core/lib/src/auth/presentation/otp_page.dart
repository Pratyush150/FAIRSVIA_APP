import 'dart:async';

import 'package:design_system/design_system.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../bloc/auth_bloc.dart';

/// Length of the login OTP. Must match the backend's OTP_LENGTH (default 6).
const int _otpLength = 6;

/// OTP entry — step 2 of the login flow. Shared across apps.
class OtpPage extends StatefulWidget {
  const OtpPage({super.key});

  @override
  State<OtpPage> createState() => _OtpPageState();
}

class _OtpPageState extends State<OtpPage> {
  String _code = '';
  final _ctrl = TextEditingController();

  // Resend cooldown — a code was just sent when we landed here.
  static const int _resendSeconds = 30;
  Timer? _timer;
  int _cooldown = _resendSeconds;

  @override
  void initState() {
    super.initState();
    _startCooldown();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _ctrl.dispose();
    super.dispose();
  }

  void _useDevCode(BuildContext context, String code) {
    _ctrl.text = code;
    setState(() => _code = code);
    _submit(context);
  }

  void _clearCode() {
    _ctrl.clear();
    setState(() => _code = '');
  }

  void _startCooldown() {
    _timer?.cancel();
    setState(() => _cooldown = _resendSeconds);
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) return;
      setState(() => _cooldown--);
      if (_cooldown <= 0) t.cancel();
    });
  }

  void _resend(BuildContext context, String phone) {
    context.read<AuthBloc>().add(AuthOtpRequested(phone));
    _startCooldown();
    // The old digits are dead once a new code is issued.
    _clearCode();
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('New code sent.')));
  }

  void _submit(BuildContext context) {
    context.read<AuthBloc>().add(AuthOtpSubmitted(_code));
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        leading: BackButton(
          onPressed: () => context.read<AuthBloc>().add(const AuthBackToPhone()),
        ),
      ),
      body: SafeArea(
        child: BlocConsumer<AuthBloc, AuthState>(
          // Fire on every failed submit, including a repeat of the same
          // message (wrong code twice in a row must react twice).
          listenWhen: (p, c) =>
              c.error != null && (p.error != c.error || (p.busy && !c.busy)),
          listener: (context, state) {
            // A wrong code is rendered inline (below the field); also wipe
            // the digits so the next attempt starts clean instead of
            // forcing the user to backspace through the stale code.
            _clearCode();
          },
          builder: (context, state) {
            return Padding(
              padding: const EdgeInsets.all(AppSpacing.xl),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SizedBox(height: AppSpacing.lg),
                  Text('Enter the code', style: theme.textTheme.displaySmall),
                  const SizedBox(height: AppSpacing.sm),
                  Text.rich(
                    TextSpan(
                      style: theme.textTheme.bodyLarge
                          ?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant),
                      children: [
                        const TextSpan(text: 'We sent a 6-digit code to '),
                        TextSpan(
                          text: state.phone ?? 'you',
                          style: theme.textTheme.bodyLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                            color: theme.colorScheme.onSurface,
                          ),
                        ),
                        // Email codes sometimes land in spam/promotions.
                        TextSpan(
                          text: (state.phone ?? '').contains('@')
                              ? '. Check your inbox, and your spam folder if it '
                                  "isn't there."
                              : '.',
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xxl),
                  // A single centered field: reliable on web and mobile alike
                  // (the segmented boxes' focus auto-advance is flaky in
                  // browsers). Auto-submits when all digits are entered.
                  TextField(
                    key: const Key('otp-field'),
                    enabled: !state.busy,
                    autofocus: true,
                    textAlign: TextAlign.center,
                    keyboardType: TextInputType.number,
                    // iOS offers the code from Messages above the keyboard;
                    // Android autofill services that support OTP use it too.
                    // Paste still works: the formatters keep the digits.
                    autofillHints: const [AutofillHints.oneTimeCode],
                    maxLength: _otpLength,
                    style: const TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 8,
                    ),
                    controller: _ctrl,
                    inputFormatters: [
                      FilteringTextInputFormatter.digitsOnly,
                      LengthLimitingTextInputFormatter(_otpLength),
                    ],
                    decoration: InputDecoration(
                      counterText: '',
                      hintText: '•' * _otpLength,
                      errorText: state.error,
                      errorMaxLines: 3,
                    ),
                    onChanged: (v) {
                      setState(() => _code = v);
                      if (v.length == _otpLength) _submit(context);
                    },
                  ),
                  if (state.devCode != null) ...[
                    const SizedBox(height: AppSpacing.lg),
                    Center(
                      child: GestureDetector(
                        // Dev convenience: tap the chip to use the code.
                        onTap: state.busy
                            ? null
                            : () => _useDevCode(context, state.devCode!),
                        child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.sm + 2,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.warning.withValues(alpha: 0.12),
                          borderRadius:
                              BorderRadius.circular(AppSpacing.pill),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(PhosphorIconsRegular.wrench,
                                size: 16,
                                color: AppColors.warningTextOf(context)),
                            const SizedBox(width: AppSpacing.xs),
                            Text(
                              'Dev code: ${state.devCode}',
                              style: theme.textTheme.labelLarge?.copyWith(
                                color: AppColors.warningTextOf(context),
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                      ),
                    ),
                  ],
                  const SizedBox(height: AppSpacing.lg),
                  Center(
                    child: _cooldown > 0
                        ? Text(
                            'Resend code in ${_cooldown}s',
                            style: theme.textTheme.bodyMedium?.copyWith(
                                color: Theme.of(context).colorScheme.onSurfaceVariant),
                          )
                        : TextButton(
                            onPressed: state.busy || state.phone == null
                                ? null
                                : () => _resend(context, state.phone!),
                            child: const Text('Resend code'),
                          ),
                  ),
                  const Spacer(),
                  PrimaryButton(
                    label: 'Verify',
                    loading: state.busy,
                    onPressed: _code.length == _otpLength && !state.busy
                        ? () => _submit(context)
                        : null,
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}
