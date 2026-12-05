import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

import '../models/game.dart';
import '../screens/page_viewer.dart';
import '../services/prompts.dart';
import '../theme.dart';

/// Herkent `[Bron: bestand.pdf, pagina 3]` (ook "pagina's 3-4" e.d. → eerste nr).
final RegExp _sourcePattern = RegExp(
  r"\[Bron:\s*([^,\]]+?)\s*,\s*pagina(?:'s)?\s*(\d+)[^\]]*\]",
  caseSensitive: false,
);

/// Geeft `true` als het antwoord exact de "niet in de regels"-zin is.
bool isNotInRulesAnswer(String text) {
  final normalized = text
      .trim()
      .replaceAll(RegExp(r'''^[\s"'“”*_>]+|[\s"'“”*_]+$'''), '')
      .trim();
  return normalized == Prompts.notInRules;
}

/// Unieke bronverwijzingen in volgorde van voorkomen.
List<RulePage> citedPages(Game game, String text) {
  final seen = <String>{};
  final result = <RulePage>[];
  for (final m in _sourcePattern.allMatches(text)) {
    final file = m.group(1)!.trim();
    final page = int.parse(m.group(2)!);
    final key = '$file#$page';
    if (!seen.add(key)) continue;
    final found = game.findPage(file, page);
    if (found != null) result.add(found);
  }
  return result;
}

/// Toont een antwoord van Claude: Markdown, aanklikbare bronnen, of de
/// waarschuwingskaart als het antwoord niet in de spelregels staat.
class AnswerView extends StatelessWidget {
  const AnswerView({
    super.key,
    required this.game,
    required this.text,
    required this.onAddFaq,
    this.usage,
  });

  final Game game;
  final String text;
  final VoidCallback onAddFaq;
  final UsageInfo? usage;

  @override
  Widget build(BuildContext context) {
    if (isNotInRulesAnswer(text)) {
      return MissingRuleCard(game: game, onAddFaq: onAddFaq);
    }
    final sources = citedPages(game, text);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        MarkdownBody(
          data: text,
          selectable: true,
          styleSheet: tableMarkdownStyle(context),
        ),
        if (sources.isNotEmpty) ...[
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final p in sources)
                ActionChip(
                  avatar: const Icon(Icons.description_outlined, size: 18),
                  label: Text(
                    '${p.isFaq ? 'FAQ' : 'Regels'} p.${p.pageNumber}',
                  ),
                  onPressed: () => PageViewerScreen.open(context, game, p),
                ),
            ],
          ),
        ],
        if (usage != null) ...[
          const SizedBox(height: 8),
          Text(
            usage!.summary,
            style: const TextStyle(fontSize: 11, color: TableColors.textMuted),
          ),
        ],
      ],
    );
  }
}

MarkdownStyleSheet tableMarkdownStyle(BuildContext context) {
  final theme = Theme.of(context);
  return MarkdownStyleSheet.fromTheme(theme).copyWith(
    p: theme.textTheme.bodyLarge?.copyWith(height: 1.45),
    listBullet: theme.textTheme.bodyLarge,
    h2: theme.textTheme.titleLarge?.copyWith(
      color: TableColors.accent,
      fontWeight: FontWeight.w700,
    ),
    h2Padding: const EdgeInsets.only(top: 18, bottom: 4),
    blockSpacing: 10,
  );
}

/// Waarschuwingskaart voor "Dit staat niet in de meegeleverde spelregels."
class MissingRuleCard extends StatelessWidget {
  const MissingRuleCard({
    super.key,
    required this.game,
    required this.onAddFaq,
  });

  final Game game;
  final VoidCallback onAddFaq;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: TableColors.warningSurface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: TableColors.warning, width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.warning_amber_rounded, color: TableColors.warning),
              SizedBox(width: 10),
              Expanded(
                child: Text(
                  Prompts.notInRules,
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w700,
                    color: TableColors.warning,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            game.hasFaq
                ? 'Ook de FAQ (${game.faqFileName}) geeft hier geen antwoord op. '
                      'Spreek samen een tafelregel af, of voeg een nieuwere FAQ toe.'
                : 'Er is geen regel gevonden. Een officiële FAQ of errata kan '
                      'dit soms wel beantwoorden.',
            style: const TextStyle(color: TableColors.text),
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            style: FilledButton.styleFrom(
              backgroundColor: TableColors.warning,
              foregroundColor: Colors.black,
            ),
            onPressed: onAddFaq,
            icon: const Icon(Icons.note_add_outlined),
            label: const Text('Controleer of je een FAQ-PDF wilt toevoegen'),
          ),
        ],
      ),
    );
  }
}
