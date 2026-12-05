import 'package:bordspel_scheidsrechter/models/game.dart';
import 'package:bordspel_scheidsrechter/widgets/answer_view.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final game = Game(
    id: 'g',
    name: 'Test',
    createdAt: DateTime(2026),
    pages: [
      RulePage(
        sourceFile: 'regels.pdf',
        pageNumber: 1,
        imagePath: 'a',
        isFaq: false,
      ),
      RulePage(
        sourceFile: 'regels.pdf',
        pageNumber: 4,
        imagePath: 'b',
        isFaq: false,
      ),
      RulePage(
        sourceFile: 'faq.pdf',
        pageNumber: 2,
        imagePath: 'c',
        isFaq: true,
      ),
    ],
  );

  group('isNotInRulesAnswer', () {
    test('herkent de exacte zin', () {
      expect(
        isNotInRulesAnswer('Dit staat niet in de meegeleverde spelregels.'),
        isTrue,
      );
    });
    test('negeert witruimte, aanhalingstekens en vet', () {
      expect(
        isNotInRulesAnswer(
          '  "Dit staat niet in de meegeleverde spelregels."\n',
        ),
        isTrue,
      );
      expect(
        isNotInRulesAnswer('**Dit staat niet in de meegeleverde spelregels.**'),
        isTrue,
      );
    });
    test('geen kaart als er meer tekst is', () {
      expect(
        isNotInRulesAnswer(
          'Dit staat niet in de meegeleverde spelregels. Wel staat er…',
        ),
        isFalse,
      );
    });
  });

  test('citedPages vindt unieke, bestaande bronnen in volgorde', () {
    const text =
        'Ja. [Bron: regels.pdf, pagina 4] en [Bron: faq.pdf, pagina 2]. '
        'Zie ook [Bron: regels.pdf, pagina 4] en [Bron: onbekend.pdf, pagina 9].';
    final pages = citedPages(game, text);
    expect(pages.map((p) => '${p.sourceFile}:${p.pageNumber}'), [
      'regels.pdf:4',
      'faq.pdf:2',
    ]);
  });
}
