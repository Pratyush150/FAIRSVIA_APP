import 'package:design_system/design_system.dart';
import 'package:flutter/material.dart';
import 'package:shared_models/shared_models.dart';

import '../auth/presentation/phone_entry_page.dart'
    show isValidEmail, localExamplePhone;
import '../network/api_exception.dart';
import 'users_remote_data_source.dart';

/// Edit the signed-in user's name, contact number and email
/// (`PATCH /users/me`). The email an account signs in with is shown but can't
/// be edited (it is the identity); the phone number is an editable contact
/// for rider-driver calls. Returns the updated [AppUser] via `Navigator.pop`.
class ProfileEditPage extends StatefulWidget {
  const ProfileEditPage({super.key, required this.users, required this.user});

  final UsersRemoteDataSource users;
  final AppUser user;

  @override
  State<ProfileEditPage> createState() => _ProfileEditPageState();
}

class _ProfileEditPageState extends State<ProfileEditPage> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _name = TextEditingController(
    text: widget.user.fullName ?? '',
  );
  late final TextEditingController _email = TextEditingController(
    text: widget.user.email ?? '',
  );
  late final TextEditingController _phone = TextEditingController(
    text: widget.user.phone ?? '',
  );

  /// An account that already has an email signs in with it: read-only here.
  bool get _emailLocked => (widget.user.email ?? '').isNotEmpty;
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
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final phoneText = _phone.text.trim();
      final phone = phoneText.isEmpty ? '' : Market.current.toE164(phoneText);
      final updated = await widget.users.updateMe(
        fullName: _name.text.trim().isEmpty ? null : _name.text.trim(),
        email: _emailLocked || _email.text.trim().isEmpty
            ? null
            : _email.text.trim(),
        // Only send a change; '' removes a saved number.
        phone: phone == (widget.user.phone ?? '') ? null : phone,
      );
      if (mounted) Navigator.of(context).pop(updated);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Edit profile')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: const EdgeInsets.all(AppSpacing.lg),
          children: [
            if (_emailLocked) ...[
              _LockedEmailField(email: widget.user.email!),
              const SizedBox(height: AppSpacing.lg),
            ],
            TextFormField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(
                labelText: 'Full name',
                prefixIcon: Icon(PhosphorIconsRegular.user),
              ),
              validator: (v) {
                final t = (v ?? '').trim();
                if (t.isEmpty) return 'Enter your name';
                if (t.length < 2) return 'Name is too short';
                if (t.length > 120) return 'Name is too long';
                return null;
              },
            ),
            const SizedBox(height: AppSpacing.lg),
            TextFormField(
              key: const Key('profile-phone'),
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: InputDecoration(
                labelText: 'Mobile number (for calls on a ride)',
                hintText: localExamplePhone(Market.current),
                prefixIcon: const Icon(PhosphorIconsRegular.phone),
              ),
              validator: (v) {
                final t = (v ?? '').trim();
                if (t.isEmpty) return null; // optional
                return Market.current.toE164(t) == null
                    ? 'Enter a valid mobile number'
                    : null;
              },
            ),
            if (!_emailLocked) ...[
              const SizedBox(height: AppSpacing.lg),
              TextFormField(
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'Email',
                  prefixIcon: Icon(PhosphorIconsRegular.envelopeSimple),
                ),
                validator: (v) {
                  final t = (v ?? '').trim();
                  if (t.isEmpty) return null; // optional
                  return isValidEmail(t) ? null : 'Enter a valid email';
                },
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: AppSpacing.md),
              Text(_error!, style: const TextStyle(color: AppColors.error)),
            ],
            const SizedBox(height: AppSpacing.xl),
            PrimaryButton(
              label: 'Save changes',
              loading: _saving,
              onPressed: _saving ? null : _save,
            ),
          ],
        ),
      ),
    );
  }
}

class _LockedEmailField extends StatelessWidget {
  const _LockedEmailField({required this.email});
  final String email;

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      key: const Key('profile-email-locked'),
      initialValue: email,
      enabled: false,
      decoration: const InputDecoration(
        labelText: 'Email (used to sign in)',
        prefixIcon: Icon(PhosphorIconsRegular.envelopeSimple),
      ),
    );
  }
}
