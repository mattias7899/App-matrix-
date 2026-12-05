import 'dart:convert';
import 'dart:io';

import 'package:bordspel_scheidsrechter/models/game.dart';
import 'package:bordspel_scheidsrechter/services/claude_client.dart';
import 'package:bordspel_scheidsrechter/services/prompts.dart';
import 'package:bordspel_scheidsrechter/services/settings.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

String sse(List<Map<String, dynamic>> events) =>
    events.map((e) => 'event: ${e['type']}\ndata: ${jsonEncode(e)}\n\n').join();

void main() {
  late Directory tmp;
  late Game game;

  setUp(() async {
    tmp = await Directory.systemTemp.createTemp('regels');
    final pages = <RulePage>[];
    for (var i = 1; i <= 3; i++) {
      final f = File('${tmp.path}/p$i.jpg')..writeAsBytesSync([i, i, i]);
      pages.add(
        RulePage(
          sourceFile: i == 3 ? 'faq.pdf' : 'regels.pdf',
          pageNumber: i == 3 ? 1 : i,
          imagePath: f.path,
          isFaq: i == 3,
        ),
      );
    }
    game = Game(
      id: 'g1',
      name: 'Test',
      createdAt: DateTime(2026),
      pages: pages,
    );
    Settings.instance.apiKey = 'test-key';
    Settings.instance.model = Settings.defaultModel;
  });

  tearDown(() => tmp.delete(recursive: true));

  test(
    'regelboek: label vóór elke afbeelding, cache op laatste afbeelding',
    () async {
      final blocks = await ClaudeClient().rulebookBlocks(game);
      expect(blocks.first['text'], Prompts.rulebookIntro);
      expect(blocks[1], {
        'type': 'text',
        'text': '[Bron: regels.pdf, pagina 1]',
      });
      expect(blocks[2]['type'], 'image');
      expect(blocks[2]['source']['media_type'], 'image/jpeg');
      expect(blocks[2]['source']['data'], base64Encode([1, 1, 1]));
      expect(blocks[5]['text'], '[Bron: faq.pdf, pagina 1]');
      expect(blocks.last['type'], 'image');
      expect(blocks.last['cache_control'], {'type': 'ephemeral', 'ttl': '1h'});
      expect(blocks.where((b) => b.containsKey('cache_control')), hasLength(1));
    },
  );

  test('ask: bouwt verzoek op en verwerkt de SSE-stream', () async {
    late Map<String, dynamic> sentBody;
    late Map<String, String> sentHeaders;
    final mock = MockClient.streaming((request, bodyStream) async {
      sentHeaders = request.headers;
      sentBody =
          jsonDecode(await bodyStream.bytesToString()) as Map<String, dynamic>;
      final body = sse([
        {
          'type': 'message_start',
          'message': {
            'model': 'claude-sonnet-5-5',
            'usage': {
              'input_tokens': 12,
              'cache_read_input_tokens': 4000,
              'cache_creation_input_tokens': 0,
            },
          },
        },
        {
          'type': 'content_block_start',
          'index': 0,
          'content_block': {'type': 'thinking', 'thinking': ''},
        },
        {
          'type': 'content_block_delta',
          'index': 0,
          'delta': {'type': 'signature_delta', 'signature': 'sig'},
        },
        {'type': 'content_block_stop', 'index': 0},
        {
          'type': 'content_block_start',
          'index': 1,
          'content_block': {'type': 'text', 'text': ''},
        },
        {
          'type': 'content_block_delta',
          'index': 1,
          'delta': {'type': 'text_delta', 'text': 'Nee. '},
        },
        {
          'type': 'content_block_delta',
          'index': 1,
          'delta': {
            'type': 'text_delta',
            'text': '[Bron: regels.pdf, pagina 2]',
          },
        },
        {'type': 'content_block_stop', 'index': 1},
        {
          'type': 'message_delta',
          'delta': {'stop_reason': 'end_turn'},
          'usage': {'output_tokens': 20},
        },
        {'type': 'message_stop'},
      ]);
      return http.StreamedResponse(Stream.value(utf8.encode(body)), 200);
    });

    final client = ClaudeClient(httpClient: mock);
    final previous = ChatMessage.assistant(
      text: 'Ja.',
      rawContent: [
        {'type': 'thinking', 'thinking': '', 'signature': 's0'},
        {'type': 'text', 'text': 'Ja.'},
      ],
    );
    final history = [
      ChatMessage.user('Vraag 1'),
      previous,
      ChatMessage.user('Vraag 2'),
    ];
    final updates = <String>[];
    final result = await client.ask(game, history, onText: updates.add);

    expect(sentHeaders['anthropic-version'], '2026-10-21');
    expect(sentHeaders['x-api-key'], 'test-key');
    expect(sentBody['model'], 'claude-sonnet-5-5');
    expect(sentBody['system'], Prompts.system);
    expect(sentBody.containsKey('temperature'), isFalse);
    final messages = sentBody['messages'] as List;
    expect(messages, hasLength(3));
    // Regelboek + vraag in het eerste bericht.
    final first = messages[0]['content'] as List;
    expect(first.last, {'type': 'text', 'text': 'Vraag 1'});
    expect(first.length, 1 + 3 * 2 + 1);
    // Eerder antwoord ongewijzigd teruggestuurd, inclusief thinking-blok.
    expect(messages[1]['content'][0]['signature'], 's0');
    expect(messages[2]['content'], [
      {'type': 'text', 'text': 'Vraag 2'},
    ]);

    expect(result.text, 'Nee. [Bron: regels.pdf, pagina 2]');
    expect(updates.last, result.text);
    expect(result.rawContent.first['signature'], 'sig');
    expect(result.usage.cacheReadTokens, 4000);
    expect(result.usage.outputTokens, 20);
  });

  test('HTTP-fout geeft een leesbare melding', () async {
    final mock = MockClient(
      (_) async => http.Response(
        jsonEncode({
          'error': {'message': 'invalid x-api-key'},
        }),
        401,
      ),
    );
    final client = ClaudeClient(httpClient: mock);
    expect(
      () => client.explain(game, onText: (_) {}),
      throwsA(
        isA<ClaudeException>().having(
          (e) => e.message,
          'message',
          contains('ongeldig'),
        ),
      ),
    );
  });
}
