import 'package:design_system/design_system.dart';
import 'package:flutter/material.dart';

import '../account/widgets/async_content.dart';
import '../network/api_exception.dart';
import 'blocks_remote_data_source.dart';

/// People the user has blocked. Blocked people are never matched with the
/// user again (in either direction). Unblocking here undoes only the user's
/// own block.
class BlockedPeoplePage extends StatefulWidget {
  const BlockedPeoplePage({super.key, required this.blocks});

  final BlocksRemoteDataSource blocks;

  @override
  State<BlockedPeoplePage> createState() => _BlockedPeoplePageState();
}

class _BlockedPeoplePageState extends State<BlockedPeoplePage> {
  int _reloadKey = 0;

  Future<void> _unblock(BuildContext context, BlockedPerson p) async {
    final messenger = ScaffoldMessenger.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Unblock ${p.name}?'),
        content: const Text('You could be matched with them again.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            key: const Key('confirm-unblock'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Unblock'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await widget.blocks.unblock(p.userId);
      messenger.showSnackBar(SnackBar(content: Text('${p.name} unblocked')));
      if (mounted) setState(() => _reloadKey++);
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Blocked people')),
      body: AsyncContent<List<BlockedPerson>>(
        key: ValueKey(_reloadKey),
        load: widget.blocks.list,
        isEmpty: (list) => list.isEmpty,
        emptyIcon: PhosphorIconsRegular.prohibit,
        emptyTitle: 'No one blocked',
        emptyMessage:
            'You can block a rider or driver from the chat on a trip. '
            "You won't be matched with them again.",
        builder: (context, list, _) => ListView.separated(
          itemCount: list.length,
          separatorBuilder: (_, _) => const Divider(height: 1),
          itemBuilder: (context, i) {
            final p = list[i];
            final role = switch (p.role) {
              'driver' => 'Driver',
              'rider' => 'Rider',
              _ => 'User',
            };
            final d = p.blockedAt.toLocal();
            return ListTile(
              key: ValueKey('blocked-${p.userId}'),
              leading: AppAvatar(name: p.name, size: 40),
              title: Text(p.name),
              subtitle: Text('$role · blocked ${d.month}/${d.day}/${d.year}'),
              trailing: TextButton(
                onPressed: () => _unblock(context, p),
                child: const Text('Unblock'),
              ),
            );
          },
        ),
      ),
    );
  }
}
