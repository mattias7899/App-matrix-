import 'dart:io';

import 'package:flutter/material.dart';

import '../models/game.dart';
import '../services/game_repository.dart';
import '../services/settings.dart';
import '../theme.dart';
import 'game_screen.dart';
import 'import_screen.dart';
import 'settings_screen.dart';

/// Overzicht van alle toegevoegde bordspellen.
class LibraryScreen extends StatefulWidget {
  const LibraryScreen({super.key});

  @override
  State<LibraryScreen> createState() => _LibraryScreenState();
}

class _LibraryScreenState extends State<LibraryScreen> {
  List<Game>? _games;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    final games = await GameRepository.instance.loadAll();
    if (mounted) setState(() => _games = games);
  }

  Future<void> _add() async {
    final game = await Navigator.of(
      context,
    ).push<Game>(MaterialPageRoute(builder: (_) => const ImportScreen()));
    await _reload();
    if (game != null && mounted) _open(game);
  }

  Future<void> _open(Game game) async {
    await Navigator.of(
      context,
    ).push(MaterialPageRoute(builder: (_) => GameScreen(game: game)));
    await _reload();
  }

  Future<void> _openSettings() async {
    await Navigator.of(
      context,
    ).push(MaterialPageRoute(builder: (_) => const SettingsScreen()));
    setState(() {});
  }

  Future<void> _confirmDelete(Game game) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('${game.name} verwijderen?'),
        content: const Text(
          'De gerenderde pagina\'s, speluitleg en chat worden van dit toestel verwijderd.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Annuleren'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Verwijderen'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await GameRepository.instance.delete(game);
      await _reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    final games = _games;
    return Scaffold(
      appBar: AppBar(
        title: const Text(
          'Spelbibliotheek',
          style: TextStyle(fontWeight: FontWeight.w700),
        ),
        actions: [
          IconButton(
            tooltip: 'Instellingen',
            icon: const Icon(Icons.settings_outlined),
            onPressed: _openSettings,
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _add,
        icon: const Icon(Icons.add),
        label: const Text('Spel toevoegen'),
      ),
      body: Column(
        children: [
          if (Settings.instance.apiKey == null)
            Card(
              margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              color: TableColors.warningSurface,
              child: ListTile(
                leading: const Icon(Icons.key, color: TableColors.warning),
                title: const Text('Stel eerst je API-sleutel in'),
                onTap: _openSettings,
              ),
            ),
          Expanded(
            child: games == null
                ? const Center(child: CircularProgressIndicator())
                : games.isEmpty
                ? const _EmptyLibrary()
                : ListView.builder(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 96),
                    itemCount: games.length,
                    itemBuilder: (_, i) => _GameCard(
                      game: games[i],
                      onTap: () => _open(games[i]),
                      onLongPress: () => _confirmDelete(games[i]),
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _GameCard extends StatelessWidget {
  const _GameCard({
    required this.game,
    required this.onTap,
    required this.onLongPress,
  });

  final Game game;
  final VoidCallback onTap;
  final VoidCallback onLongPress;

  @override
  Widget build(BuildContext context) {
    final cover = game.pages.isEmpty ? null : game.pages.first.imagePath;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        onLongPress: onLongPress,
        child: Row(
          children: [
            SizedBox(
              width: 76,
              height: 96,
              child: cover == null
                  ? const Icon(Icons.casino_outlined)
                  : Image.file(File(cover), fit: BoxFit.cover, cacheWidth: 200),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    game.name,
                    style: const TextStyle(
                      fontSize: 19,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${game.rulePages.length} pagina\'s regels'
                    '${game.hasFaq ? ' · ${game.faqPages.length} FAQ' : ''}',
                    style: const TextStyle(color: TableColors.textMuted),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right, color: TableColors.textMuted),
            const SizedBox(width: 12),
          ],
        ),
      ),
    );
  }
}

class _EmptyLibrary extends StatelessWidget {
  const _EmptyLibrary();

  @override
  Widget build(BuildContext context) {
    return const Center(
      child: Padding(
        padding: EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.casino_outlined, size: 64, color: TableColors.accent),
            SizedBox(height: 16),
            Text(
              'Nog geen spellen',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
            ),
            SizedBox(height: 8),
            Text(
              'Voeg een spel toe met de officiële spelregels als PDF. '
              'Houd een spel ingedrukt om het te verwijderen.',
              textAlign: TextAlign.center,
              style: TextStyle(color: TableColors.textMuted),
            ),
          ],
        ),
      ),
    );
  }
}
