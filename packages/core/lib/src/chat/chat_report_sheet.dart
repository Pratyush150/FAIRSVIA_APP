import 'package:design_system/design_system.dart';
import 'package:flutter/material.dart';

import 'chat_remote_data_source.dart';

/// What the user chose in the report sheet.
class ChatReportChoice {
  const ChatReportChoice({required this.reason, this.note, this.block = false});
  final String reason;
  final String? note;
  final bool block;
}

/// "Report this chat": pick a reason, add an optional note, and optionally
/// block [peerLabel] in the same step. Pops with the choice, or null.
Future<ChatReportChoice?> showChatReportSheet(
  BuildContext context, {
  required String peerLabel,
}) {
  return showModalBottomSheet<ChatReportChoice>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (ctx) => _ChatReportSheet(peerLabel: peerLabel),
  );
}

class _ChatReportSheet extends StatefulWidget {
  const _ChatReportSheet({required this.peerLabel});
  final String peerLabel;

  @override
  State<_ChatReportSheet> createState() => _ChatReportSheetState();
}

class _ChatReportSheetState extends State<_ChatReportSheet> {
  String? _reason;
  bool _block = true;
  final _note = TextEditingController();

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: EdgeInsets.only(
        left: AppSpacing.lg,
        right: AppSpacing.lg,
        // Above the keyboard when it's up, else above the gesture bar.
        bottom: MediaQuery.viewInsetsOf(context).bottom +
            MediaQuery.paddingOf(context).bottom +
            AppSpacing.lg,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Report this chat', style: theme.textTheme.titleLarge),
            const SizedBox(height: AppSpacing.xs),
            Text(
              'Our safety team gets the messages from this trip and reviews '
              "them. ${_capitalised(widget.peerLabel)} isn't told who reported.",
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: AppSpacing.sm),
            RadioGroup<String>(
              groupValue: _reason,
              onChanged: (v) => setState(() => _reason = v),
              child: Column(
                children: [
                  for (final (value, label) in kChatReportReasons)
                    RadioListTile<String>(
                      key: ValueKey('report-reason-$value'),
                      value: value,
                      title: Text(label),
                      contentPadding: EdgeInsets.zero,
                    ),
                ],
              ),
            ),
            TextField(
              key: const Key('report-note'),
              controller: _note,
              maxLength: 1000,
              maxLines: 3,
              minLines: 1,
              decoration: const InputDecoration(
                labelText: 'Anything else we should know? (optional)',
              ),
            ),
            CheckboxListTile(
              key: const Key('report-block'),
              value: _block,
              onChanged: (v) => setState(() => _block = v ?? false),
              contentPadding: EdgeInsets.zero,
              controlAffinity: ListTileControlAffinity.leading,
              title: Text('Also block ${widget.peerLabel}'),
              subtitle: const Text("You won't be matched with them again."),
            ),
            const SizedBox(height: AppSpacing.sm),
            FilledButton(
              key: const Key('report-submit'),
              onPressed: _reason == null
                  ? null
                  : () => Navigator.of(context).pop(
                        ChatReportChoice(
                          reason: _reason!,
                          note: _note.text,
                          block: _block,
                        ),
                      ),
              child: const Text('Send report'),
            ),
          ],
        ),
      ),
    );
  }
}

String _capitalised(String s) =>
    s.isEmpty ? s : '${s[0].toUpperCase()}${s.substring(1)}';
