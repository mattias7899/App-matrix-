import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../models/game.dart';
import '../services/claude_client.dart';
import '../services/game_repository.dart';
import '../services/pdf_renderer.dart';
import '../theme.dart';

class _PickedPdf {
  _PickedPdf(this.path, this.name);
  final String path;
  final String name;
}

/// Voegt een nieuw spel toe (regels-PDF + optionele FAQ-PDF), of — met
/// [existingGame] — voegt een FAQ toe aan een bestaand spel.
///
/// Geeft het opgeslagen [Game] terug, of `null` bij annuleren.
class ImportScreen extends StatefulWidget {
  const ImportScreen({super.key, this.existingGame});

  final Game? existingGame;

  bool get faqOnly => existingGame != null;

  @override
  State<ImportScreen> createState() => _ImportScreenState();
}

class _ImportScreenState extends State<ImportScreen> {
  final _nameController = TextEditingController();
  _PickedPdf? _rules;
  _PickedPdf? _faq;

  bool _busy = false;
  String _progressLabel = '';
  double? _progress;
  String? _error;

  @override
  void dispose() {
    _nameController.dispose();
    super.dispose();
  }

  Future<_PickedPdf?> _pick() async {
    final files = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['pdf'],
    );
    if (files.isEmpty) return null;
    final file = files.single;
    if (file.path == null) return null;
    return _PickedPdf(file.path!, file.name);
  }

  Future<void> _pickRules() async {
    final picked = await _pick();
    if (picked == null) return;
    setState(() {
      _rules = picked;
      if (_nameController.text.trim().isEmpty) {
        _nameController.text = _guessName(picked.name);
      }
    });
  }

  Future<void> _pickFaq() async {
    final picked = await _pick();
    if (picked != null) setState(() => _faq = picked);
  }

  String _guessName(String fileName) {
    final base = fileName.replaceAll(
      RegExp(r'\.pdf$', caseSensitive: false),
      '',
    );
    final cleaned = base
        .replaceAll(RegExp(r'[_\-]+'), ' ')
        .replaceAll(
          RegExp(
            r'\b(rules?|regels?|spelregels|rulebook|manual|en|nl)\b',
            caseSensitive: false,
          ),
          '',
        )
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
    if (cleaned.isEmpty) return base;
    return cleaned[0].toUpperCase() + cleaned.substring(1);
  }

  bool get _canStart {
    if (_busy) return false;
    if (widget.faqOnly) return _faq != null;
    return _rules != null && _nameController.text.trim().isNotEmpty;
  }

  Future<void> _start() async {
    setState(() {
      _busy = true;
      _error = null;
      _progress = 0;
    });
    final repo = GameRepository.instance;
    final existing = widget.existingGame;
    final game =
        existing ??
        Game(
          id: repo.newId(),
          name: _nameController.text.trim(),
          createdAt: DateTime.now(),
          pages: [],
        );
    // Elke import krijgt een eigen submap, zodat een nieuwe FAQ nooit de
    // bestanden van de oude overschrijft vóórdat het renderen gelukt is.
    final pagesRoot = await repo.pagesDir(game.id);
    Directory freshDir() => Directory('${pagesRoot.path}/${repo.newId()}');

    try {
      if (!widget.faqOnly) {
        game.pages = await PdfPageRenderer.render(
          pdfPath: _rules!.path,
          sourceFileName: _rules!.name,
          outputDir: freshDir(),
          isFaq: false,
          maxPages: ClaudeClient.maxPages,
          onProgress: (done, total) => _report('Spelregels', done, total),
        );
      }
      if (_faq != null) {
        final faqPages = await PdfPageRenderer.render(
          pdfPath: _faq!.path,
          sourceFileName: _faq!.name,
          outputDir: freshDir(),
          isFaq: true,
          maxPages: ClaudeClient.maxPages - game.rulePages.length,
          onProgress: (done, total) => _report('FAQ', done, total),
        );
        // Pas na geslaagd renderen de oude FAQ vervangen.
        await repo.removeFaqPages(game);
        game.pages = [...game.rulePages, ...faqPages];
      }

      setState(() {
        _progressLabel = 'Opslaan…';
        _progress = null;
      });
      await repo.save(game);
      // Het regelboek is veranderd: oude base64-blokken en speluitleg vervallen.
      claude.invalidateRulebook(game.id);
      if (widget.faqOnly) await repo.clearExplanation(game.id);

      if (mounted) Navigator.of(context).pop(game);
    } catch (e) {
      if (!widget.faqOnly) await repo.delete(game);
      setState(() {
        _busy = false;
        _error = 'Verwerken mislukt: $e';
      });
    }
  }

  void _report(String what, int done, int total) {
    if (!mounted) return;
    setState(() {
      _progress = total == 0 ? 0 : done / total;
      _progressLabel = done < total
          ? '$what: pagina ${done + 1} van $total renderen en comprimeren…'
          : '$what: $total pagina\'s klaar';
    });
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            widget.faqOnly
                ? 'FAQ toevoegen · ${widget.existingGame!.name}'
                : 'Spel toevoegen',
          ),
        ),
        body: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (!widget.faqOnly) ...[
              TextField(
                controller: _nameController,
                enabled: !_busy,
                decoration: const InputDecoration(
                  labelText: 'Naam van het spel',
                ),
                textCapitalization: TextCapitalization.sentences,
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 16),
              _PdfTile(
                title: 'Spelregels (PDF)',
                subtitle: _rules?.name ?? 'Verplicht',
                icon: Icons.menu_book_outlined,
                onTap: _busy ? null : _pickRules,
              ),
              const SizedBox(height: 12),
            ] else ...[
              Text(
                widget.existingGame!.hasFaq
                    ? 'De huidige FAQ (${widget.existingGame!.faqFileName}) wordt vervangen.'
                    : 'Voeg de officiële FAQ of errata toe. Deze pagina\'s worden '
                          'samen met het regelboek aan de scheidsrechter gegeven.',
                style: const TextStyle(color: TableColors.textMuted),
              ),
              const SizedBox(height: 16),
            ],
            _PdfTile(
              title: 'FAQ / errata (PDF)',
              subtitle:
                  _faq?.name ??
                  (widget.faqOnly ? 'Kies een bestand' : 'Optioneel'),
              icon: Icons.help_outline,
              onTap: _busy ? null : _pickFaq,
            ),
            const SizedBox(height: 28),
            if (_busy) ...[
              LinearProgressIndicator(
                value: _progress,
                minHeight: 8,
                borderRadius: BorderRadius.circular(4),
              ),
              const SizedBox(height: 10),
              Text(
                _progressLabel,
                style: const TextStyle(color: TableColors.textMuted),
              ),
            ] else
              FilledButton.icon(
                onPressed: _canStart ? _start : null,
                icon: const Icon(Icons.auto_awesome),
                label: const Text('Pagina\'s verwerken'),
              ),
            if (_error != null) ...[
              const SizedBox(height: 16),
              Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ],
            const SizedBox(height: 24),
            const Text(
              'Elke pagina wordt als afbeelding (JPEG, max. 1568 px) op dit toestel '
              'bewaard, zodat Claude ook iconen, diagrammen en voorbeelden kan lezen. '
              'Bij een vraag worden de pagina\'s naar de Claude API gestuurd.',
              style: TextStyle(fontSize: 13, color: TableColors.textMuted),
            ),
          ],
        ),
      ),
    );
  }
}

class _PdfTile extends StatelessWidget {
  const _PdfTile({
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.onTap,
  });

  final String title;
  final String subtitle;
  final IconData icon;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        leading: Icon(icon, color: TableColors.accent, size: 30),
        title: Text(title),
        subtitle: Text(subtitle, maxLines: 1, overflow: TextOverflow.ellipsis),
        trailing: const Icon(Icons.upload_file),
        onTap: onTap,
      ),
    );
  }
}
