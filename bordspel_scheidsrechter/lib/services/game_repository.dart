import 'dart:convert';
import 'dart:io';

import 'package:path_provider/path_provider.dart';

import '../models/game.dart';

/// Lokale opslag van de spelbibliotheek.
///
/// Indeling op schijf:
/// ```
/// <app-documents>/games/<id>/game.json       metadata + paginalijst
/// <app-documents>/games/<id>/pages/*.jpg     gerenderde pagina's
/// <app-documents>/games/<id>/chat.json       scheidsrechter-gesprek
/// <app-documents>/games/<id>/uitleg.md       gegenereerde speluitleg
/// ```
class GameRepository {
  GameRepository._();
  static final GameRepository instance = GameRepository._();

  Directory? _root;

  Future<Directory> get root async {
    if (_root != null) return _root!;
    final docs = await getApplicationDocumentsDirectory();
    _root = Directory('${docs.path}/games');
    await _root!.create(recursive: true);
    return _root!;
  }

  Future<Directory> gameDir(String id) async =>
      Directory('${(await root).path}/$id');

  Future<Directory> pagesDir(String id) async =>
      Directory('${(await gameDir(id)).path}/pages');

  String newId() => DateTime.now().microsecondsSinceEpoch.toRadixString(36);

  Future<List<Game>> loadAll() async {
    final dir = await root;
    final games = <Game>[];
    await for (final entity in dir.list()) {
      if (entity is! Directory) continue;
      final f = File('${entity.path}/game.json');
      if (!await f.exists()) continue;
      try {
        games.add(
          Game.fromJson(
            jsonDecode(await f.readAsString()) as Map<String, dynamic>,
          ),
        );
      } catch (_) {
        // Beschadigde map: overslaan in plaats van de hele bibliotheek te breken.
      }
    }
    games.sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
    return games;
  }

  Future<void> save(Game game) async {
    final dir = await gameDir(game.id);
    await dir.create(recursive: true);
    await File(
      '${dir.path}/game.json',
    ).writeAsString(jsonEncode(game.toJson()), flush: true);
  }

  Future<void> delete(Game game) async {
    final dir = await gameDir(game.id);
    if (await dir.exists()) await dir.delete(recursive: true);
  }

  /// Verwijdert de FAQ-pagina's van een spel (bij vervangen van de FAQ).
  Future<void> removeFaqPages(Game game) async {
    for (final p in game.faqPages) {
      final f = File(p.imagePath);
      if (await f.exists()) await f.delete();
    }
    game.pages = game.rulePages;
  }

  // ---- Chat ----

  Future<List<ChatMessage>> loadChat(String id) async {
    final f = File('${(await gameDir(id)).path}/chat.json');
    if (!await f.exists()) return [];
    final list = jsonDecode(await f.readAsString()) as List;
    return list
        .map((e) => ChatMessage.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  Future<void> saveChat(String id, List<ChatMessage> messages) async {
    final f = File('${(await gameDir(id)).path}/chat.json');
    await f.writeAsString(
      jsonEncode(messages.map((m) => m.toJson()).toList()),
      flush: true,
    );
  }

  Future<void> clearChat(String id) async {
    final f = File('${(await gameDir(id)).path}/chat.json');
    if (await f.exists()) await f.delete();
  }

  // ---- Speluitleg ----

  Future<String?> loadExplanation(String id) async {
    final f = File('${(await gameDir(id)).path}/uitleg.md');
    return await f.exists() ? f.readAsString() : null;
  }

  Future<void> saveExplanation(String id, String markdown) async {
    await File(
      '${(await gameDir(id)).path}/uitleg.md',
    ).writeAsString(markdown, flush: true);
  }

  Future<void> clearExplanation(String id) async {
    final f = File('${(await gameDir(id)).path}/uitleg.md');
    if (await f.exists()) await f.delete();
  }
}
