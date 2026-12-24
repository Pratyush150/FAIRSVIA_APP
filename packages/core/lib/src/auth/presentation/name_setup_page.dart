import 'package:design_system/design_system.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:shared_models/shared_models.dart';

import '../../account/users_remote_data_source.dart';
import '../../di/injector.dart';
import '../../network/api_exception.dart';
import '../bloc/auth_bloc.dart';
import 'phone_entry_page.dart' show localExamplePhone;

/// First-time profile setup — shown right after signup when the account has no
/// name yet. Captures the name and, for an account that signed in by email,
/// the mobile number used for rider-driver calls (required for drivers,
/// optional for riders); a phone sign-in is asked for an optional email
/// instead. Saves it and refreshes the session user so the router advances.
class NameSetupPage extends StatefulWidget {
  const NameSetupPage({super.key, this.subtitle = riderSubtitle});

  /// Default copy, written for riders.
  static const riderSubtitle = 'So your driver knows who to look for.';

  /// Copy for the driver app, which should pass this explicitly.
  static const driverSubtitle = "So riders know who's picking them up.";

  /// The line under "What's your name?". Defaults to the rider wording.
  final String subtitle;

  @override
  State<NameSetupPage> createState() => _NameSetupPageState();
}

class _NameSetupPageState extends State<NameSetupPage> {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _users = sl<UsersRemoteDataSource>();

  /// Signed in by email with no number yet: ask for the mobile number.
  /// Read once (context.read isn't allowed during build).
  late final bool _askPhone;

  @override
  void initState() {
    super.initState();
    final u = context.read<AuthBloc>().state.user;
    _askPhone = (u?.email ?? '').isNotEmpty && (u?.phone ?? '').isEmpty;
  }

  bool get _isDriver => widget.subtitle == NameSetupPage.driverSubtitle;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _phone.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      setState(() => _error = 'Please enter your name');
      return;
    }
    String? phone;
    if (_askPhone) {
      final raw = _phone.text.trim();
      if (raw.isEmpty && _isDriver) {
        setState(() => _error = 'Please enter your mobile number');
        return;
      }
      if (raw.isNotEmpty) {
        phone = Market.current.toE164(raw);
        if (phone == null) {
          setState(() => _error = 'Enter a valid mobile number');
          return;
        }
      }
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final email = _email.text.trim();
      final user = await _users.updateMe(
        fullName: name,
        email: _askPhone || email.isEmpty ? null : email,
        phone: phone,
      );
      if (!mounted) return;
      context.read<AuthBloc>().add(AuthProfileCompleted(user));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.xl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: AppSpacing.xl),
              Text("What's your name?", style: theme.textTheme.displaySmall),
              const SizedBox(height: AppSpacing.sm),
              Text(
                widget.subtitle,
                style: theme.textTheme.bodyLarge?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: AppSpacing.xxl),
              TextField(
                controller: _name,
                autofocus: true,
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                // Backend limit; capping here avoids the raw validator text.
                maxLength: 120,
                style: theme.textTheme.titleMedium,
                decoration: const InputDecoration(
                  labelText: 'Full name',
                  hintText: 'Alex Rivera',
                  counterText: '',
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              if (_askPhone)
                TextField(
                  key: const Key('setup-phone'),
                  controller: _phone,
                  keyboardType: TextInputType.phone,
                  textInputAction: TextInputAction.done,
                  onSubmitted: (_) => _save(),
                  style: theme.textTheme.titleMedium,
                  decoration: InputDecoration(
                    labelText: _isDriver
                        ? 'Mobile number'
                        : 'Mobile number (optional)',
                    hintText: localExamplePhone(Market.current),
                    helperText: _isDriver
                        ? 'Riders call you on this number during a ride.'
                        : 'Your driver can call you on this during a ride.',
                  ),
                )
              else
                TextField(
                  controller: _email,
                  keyboardType: TextInputType.emailAddress,
                  textInputAction: TextInputAction.done,
                  onSubmitted: (_) => _save(),
                  style: theme.textTheme.titleMedium,
                  decoration: const InputDecoration(
                    labelText: 'Email (optional)',
                    hintText: 'you@example.com',
                  ),
                ),
              if (_error != null) ...[
                const SizedBox(height: AppSpacing.md),
                Text(
                  _error!,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: AppColors.error,
                  ),
                ),
              ],
              const Spacer(),
              PrimaryButton(
                label: 'Continue',
                loading: _saving,
                onPressed: _saving ? null : _save,
              ),
              const SizedBox(height: AppSpacing.md),
            ],
          ),
        ),
      ),
    );
  }
}
