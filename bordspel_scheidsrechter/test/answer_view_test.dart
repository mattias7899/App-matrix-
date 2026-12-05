import 'package:bordspel_scheidsrechter/models/game.dart';
import 'package:bordspel_scheidsrechter/theme.dart';
import 'package:bordspel_scheidsrechter/widgets/answer_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final game = Game(
    id: 'g',
    name: 'Test',
    createdAt: DateTime(2026),
    pages: [
      RulePage(
        sourceFile: 'regels.pdf',
        pageNumber: 3,
        imagePath: 'x',
        isFaq: false,
      ),
    ],
  );

  Widget wrap(Widget child) => MaterialApp(
    theme: buildTableTheme(),
    home: Scaffold(body: SingleChildScrollView(child: child)),
  );

  testWidgets('toont waarschuwingskaart met FAQ-knop', (tester) async {
    var tapped = false;
    await tester.pumpWidget(
      wrap(
        AnswerView(
          game: game,
          text: 'Dit staat niet in de meegeleverde spelregels.',
          onAddFaq: () => tapped = true,
        ),
      ),
    );
    expect(find.byType(MissingRuleCard), findsOneWidget);
    await tester.tap(find.text('Controleer of je een FAQ-PDF wilt toevoegen'));
    expect(tapped, isTrue);
  });

  testWidgets('toont bronchip bij gewoon antwoord', (tester) async {
    await tester.pumpWidget(
      wrap(
        AnswerView(
          game: game,
          text: 'Ja. [Bron: regels.pdf, pagina 3]',
          onAddFaq: () {},
        ),
      ),
    );
    expect(find.byType(MissingRuleCard), findsNothing);
    expect(find.text('Regels p.3'), findsOneWidget);
  });
}
