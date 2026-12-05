import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../models/game.dart';
import 'prompts.dart';
import 'settings.dart';

/// Fout die in de UI getoond kan worden.
class ClaudeException implements Exception {
  ClaudeException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Resultaat van één API-aanroep.
class ClaudeResult {
  ClaudeResult({
    required this.text,
    required this.rawContent,
    required this.usage,
    required this.stopReason,
    required this.model,
  });

  /// Alle tekstblokken samengevoegd: wat de gebruiker te zien krijgt.
  final String text;

  /// De content-blokken precies zoals ontvangen (tekst, thinking met
  /// handtekening, fallback-blokken). Wordt in de chatgeschiedenis bewaard en
  /// bij vervolgvragen ongewijzigd teruggestuurd.
  final List<Map<String, dynamic>> rawContent;
  final UsageInfo usage;
  final String? stopReason;

  /// Model dat het antwoord gaf (kan een terugvalmodel zijn).
  final String? model;
}

/// Minimale Claude Messages API-client over HTTP + Server-Sent Events.
///
/// Er bestaat geen officiële Anthropic SDK voor Dart, daarom praten we
/// rechtstreeks met `POST /v1/messages`.
class ClaudeClient {
  ClaudeClient({http.Client? httpClient}) : _http = httpClient ?? http.Client();

  final http.Client _http;

  static final Uri _endpoint = Uri.parse(
    'https://api.anthropic.com/v1/messages',
  );
  static const String _apiVersion = '2026-10-21';

  /// Server-side fallback: als de veiligheidsclassifier van het model een
  /// verzoek weigert, draait de API het opnieuw op een aanbevolen model.
  static const String _betaFallback = 'server-side-fallback-2026-07-01';

  /// Claude verwerkt per verzoek een beperkt aantal afbeeldingen; boven deze
  /// grens weigert de app het spel toe te voegen.
  static const int maxPages = 100;

  /// Totale verzoekgrootte van de API is 32 MB; houd marge voor de rest.
  static const int maxImageBytesTotal = 30 * 1024 * 1024;

  /// Base64-blokken per spel, zodat we de JPEG's niet bij elke vraag opnieuw
  /// van schijf lezen en coderen. De inhoud is deterministisch, wat nodig is
  /// voor prompt caching (elke byte van de prefix moet gelijk blijven).
  final Map<String, List<Map<String, dynamic>>> _rulebookCache = {};

  void invalidateRulebook(String gameId) => _rulebookCache.remove(gameId);

  /// Bouwt de regelboek-blokken: per pagina eerst het bronlabel als tekst,
  /// dan de afbeelding. Het **laatste afbeeldingsblok** krijgt het
  /// cache-breakpoint, zodat systeemprompt + volledig visueel regelboek als
  /// één prefix in de cache blijft.
  Future<List<Map<String, dynamic>>> rulebookBlocks(Game game) async {
    final cached = _rulebookCache[game.id];
    if (cached != null) return cached;

    final blocks = <Map<String, dynamic>>[
      {'type': 'text', 'text': Prompts.rulebookIntro},
    ];
    var totalBytes = 0;
    for (final page in game.pages) {
      final bytes = await File(page.imagePath).readAsBytes();
      totalBytes += bytes.length;
      blocks.add({'type': 'text', 'text': page.label});
      blocks.add({
        'type': 'image',
        'source': {
          'type': 'base64',
          'media_type': 'image/jpeg',
          'data': base64Encode(bytes),
        },
      });
    }
    // Base64 is ~4/3 van de ruwe grootte.
    if (totalBytes * 4 ~/ 3 > maxImageBytesTotal) {
      throw ClaudeException(
        'De pagina-afbeeldingen zijn samen te groot voor één verzoek '
        '(${(totalBytes / 1024 / 1024).toStringAsFixed(1)} MB). '
        'Gebruik een kortere PDF of laat de FAQ weg.',
      );
    }
    blocks.last['cache_control'] = {'type': 'ephemeral', 'ttl': '1h'};
    _rulebookCache[game.id] = blocks;
    return blocks;
  }

  /// Modus A: genereer de speluitleg.
  Future<ClaudeResult> explain(
    Game game, {
    required void Function(String textSoFar) onText,
  }) async {
    final rulebook = await rulebookBlocks(game);
    final messages = [
      {
        'role': 'user',
        'content': [
          ...rulebook,
          {'type': 'text', 'text': Prompts.explainer},
        ],
      },
    ];
    return _stream(messages, onText: onText);
  }

  /// Modus B: stel een regelvraag. [history] bevat het gesprek tot nu toe,
  /// inclusief de nieuwe vraag als laatste bericht.
  Future<ClaudeResult> ask(
    Game game,
    List<ChatMessage> history, {
    required void Function(String textSoFar) onText,
  }) async {
    final rulebook = await rulebookBlocks(game);
    final messages = <Map<String, dynamic>>[];
    for (var i = 0; i < history.length; i++) {
      final m = history[i];
      if (m.isUser) {
        final question = {'type': 'text', 'text': m.text};
        // Het regelboek staat alleen in het eerste gebruikersbericht, vóór
        // de eerste vraag. Zo is de prefix voor elke vraag identiek.
        messages.add({
          'role': 'user',
          'content': i == 0 ? [...rulebook, question] : [question],
        });
      } else {
        messages.add({
          'role': 'assistant',
          'content': _echoableContent(
            m.rawContent ??
                [
                  {'type': 'text', 'text': m.text},
                ],
          ),
        });
      }
    }
    return _stream(messages, onText: onText);
  }

  /// Na een terugval midden in een antwoord mogen thinking-blokken die vóór
  /// het laatste `fallback`-blok staan niet worden teruggestuurd; het
  /// `fallback`-blok zelf moet op zijn plek blijven. Al het andere gaat
  /// ongewijzigd terug.
  List<Map<String, dynamic>> _echoableContent(
    List<Map<String, dynamic>> content,
  ) {
    final lastFallback = content.lastIndexWhere((b) => b['type'] == 'fallback');
    if (lastFallback <= 0) return content;
    const dropBefore = {'thinking', 'redacted_thinking', 'tool_use'};
    return [
      for (var i = 0; i < content.length; i++)
        if (i >= lastFallback || !dropBefore.contains(content[i]['type']))
          content[i],
    ];
  }

  Future<ClaudeResult> _stream(
    List<Map<String, dynamic>> messages, {
    required void Function(String textSoFar) onText,
  }) async {
    final settings = Settings.instance;
    final apiKey = settings.apiKey;
    if (apiKey == null || apiKey.isEmpty) {
      throw ClaudeException(
        'Geen API-sleutel ingesteld. Open Instellingen (tandwiel) om er een toe te voegen.',
      );
    }

    final body = <String, dynamic>{
      'model': settings.model,
      'max_tokens': 16000,
      'stream': true,
      // Adaptief nadenken helpt bij het combineren van regels uit meerdere
      // pagina's. Effort "medium" houdt antwoorden aan tafel snel; houd dit
      // gelijk tussen uitleg en chat, want een andere effort breekt de cache.
      'thinking': {'type': 'adaptive'},
      'output_config': {'effort': 'medium'},
      // Geen `temperature`: API-versie 2026-10-21 weigert sampling-parameters
      // op elk model. Feitelijkheid komt uit de systeemprompt + bronplicht.
      'system': Prompts.system,
      // Automatische caching op het laatste blok: dekt de groeiende chat.
      // Moet dezelfde TTL hebben als het breakpoint op de laatste afbeelding.
      'cache_control': {'type': 'ephemeral', 'ttl': '1h'},
      'fallbacks': 'default',
      'messages': messages,
    };

    final request = http.Request('POST', _endpoint)
      ..headers.addAll({
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': _apiVersion,
        'anthropic-beta': _betaFallback,
        'accept': 'text/event-stream',
      })
      ..body = jsonEncode(body);

    final http.StreamedResponse response;
    try {
      response = await _http.send(request).timeout(const Duration(minutes: 2));
    } on TimeoutException {
      throw ClaudeException(
        'Geen reactie van de server. Controleer je verbinding.',
      );
    } on SocketException {
      throw ClaudeException('Geen internetverbinding.');
    }

    if (response.statusCode != 200) {
      final errorBody = await response.stream.bytesToString();
      throw ClaudeException(_describeHttpError(response.statusCode, errorBody));
    }

    final blocks = <int, Map<String, dynamic>>{};
    final usage = UsageInfo();
    String? stopReason;
    String? model;
    final text = StringBuffer();

    String currentEvent = '';
    final lines = response.stream
        .transform(utf8.decoder)
        .transform(const LineSplitter());

    await for (final line in lines) {
      if (line.startsWith('event:')) {
        currentEvent = line.substring(6).trim();
        continue;
      }
      if (!line.startsWith('data:')) continue;
      final data = jsonDecode(line.substring(5).trim()) as Map<String, dynamic>;
      final type = data['type'] as String? ?? currentEvent;

      switch (type) {
        case 'message_start':
          final msg = data['message'] as Map<String, dynamic>;
          model = msg['model'] as String?;
          _applyUsage(usage, msg['usage']);
        case 'content_block_start':
          blocks[data['index'] as int] = Map<String, dynamic>.from(
            data['content_block'] as Map,
          );
        case 'content_block_delta':
          final block = blocks[data['index'] as int];
          final delta = data['delta'] as Map<String, dynamic>;
          if (block == null) break;
          switch (delta['type']) {
            case 'text_delta':
              block['text'] = (block['text'] as String? ?? '') + delta['text'];
              text.write(delta['text']);
              onText(text.toString());
            case 'thinking_delta':
              block['thinking'] =
                  (block['thinking'] as String? ?? '') + delta['thinking'];
            case 'signature_delta':
              block['signature'] = delta['signature'];
          }
        case 'message_delta':
          final delta = data['delta'] as Map<String, dynamic>?;
          stopReason = delta?['stop_reason'] as String? ?? stopReason;
          _applyUsage(usage, data['usage']);
        case 'error':
          final err = data['error'] as Map<String, dynamic>?;
          throw ClaudeException(
            'Fout tijdens het antwoord: ${err?['message'] ?? 'onbekend'}',
          );
      }
    }

    if (stopReason == 'refusal') {
      throw ClaudeException(
        'Het model weigerde deze vraag te beantwoorden. Probeer haar anders te formuleren.',
      );
    }

    final ordered = blocks.keys.toList()..sort();
    final raw = [for (final k in ordered) blocks[k]!];
    var finalText = raw
        .where((b) => b['type'] == 'text')
        .map((b) => b['text'] as String? ?? '')
        .join();
    if (stopReason == 'max_tokens') {
      finalText += '\n\n_(Antwoord afgekapt: maximale lengte bereikt.)_';
    }
    return ClaudeResult(
      text: finalText,
      rawContent: raw,
      usage: usage,
      stopReason: stopReason,
      model: model,
    );
  }

  void _applyUsage(UsageInfo usage, Object? raw) {
    if (raw is! Map) return;
    int? v(String k) => raw[k] is int ? raw[k] as int : null;
    usage.inputTokens = v('input_tokens') ?? usage.inputTokens;
    usage.outputTokens = v('output_tokens') ?? usage.outputTokens;
    usage.cacheReadTokens =
        v('cache_read_input_tokens') ?? usage.cacheReadTokens;
    usage.cacheWriteTokens =
        v('cache_creation_input_tokens') ?? usage.cacheWriteTokens;
  }

  String _describeHttpError(int status, String body) {
    String? apiMessage;
    try {
      apiMessage =
          ((jsonDecode(body) as Map)['error'] as Map?)?['message'] as String?;
    } catch (_) {}
    final detail = apiMessage == null ? '' : '\n($apiMessage)';
    switch (status) {
      case 401:
        return 'De API-sleutel is ongeldig.$detail';
      case 403:
        return 'Geen toegang met deze API-sleutel.$detail';
      case 404:
        return 'Model niet gevonden. Controleer de modelnaam in Instellingen.$detail';
      case 413:
        return 'Het regelboek is te groot voor één verzoek.$detail';
      case 429:
        return 'Te veel verzoeken of tegoed op. Probeer het zo opnieuw.$detail';
      case 529:
        return 'Claude is tijdelijk overbelast. Probeer het zo opnieuw.$detail';
      default:
        return 'Fout van de API ($status).$detail';
    }
  }
}

/// Gedeelde instantie, zodat de base64-cache van het regelboek tussen
/// schermen behouden blijft.
final ClaudeClient claude = ClaudeClient();
