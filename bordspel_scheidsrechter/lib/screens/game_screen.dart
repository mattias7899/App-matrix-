import 'package:flutter/material.dart';

import '../models/game.dart';
import '../services/claude_client.dart';
import '../services/game_repository.dart';
import '../theme.dart';
import '../widgets/answer_view.dart';
import 'import_screen.dart';
import 'page_viewer.dart';

/// Eén spel met twee modi: snelle speluitleg (A) en regel-scheidsrechter (B).
class GameScreen extends StatefulWidget {
  const GameScreen({super.key, required this.game});

  final Game game;

  @override
  State<GameScreen> createState() => _GameScreenState();
}

class _GameScreenState extends State<GameScreen> {
  /// Verhoogd na het toevoegen van een FAQ, zodat beide tabbladen opnieuw
  /// laden met het nieuwe regelboek.
  int _generation = 0;

  /// Vraag om na het toevoegen van een FAQ opnieuw te stellen.
  String? _pendingQuestion;

  Future<void> _addFaq({String? retryQuestion}) async {
    final updated = await Navigator.of(context).push<Game>(
      MaterialPageRoute(
        builder: (_) => ImportScreen(existingGame: widget.game),
      ),
    );
    if (updated == null || !mounted) return;
    // Het regelboek (eerste bericht) is veranderd. Oude antwoorden en hun
    // thinking-blokken horen bij het oude regelboek; die geschiedenis
    // aanpassen zou een "history edit" zijn. Daarom: nieuw gesprek.
    await GameRepository.instance.clearChat(widget.game.id);
    setState(() {
      _generation++;
      _pendingQuestion = retryQuestion;
    });
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            retryQuestion == null
                ? 'FAQ toegevoegd.'
                : 'FAQ toegevoegd. Je vraag staat klaar om opnieuw te stellen.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final game = widget.game;
    return DefaultTabController(
      length: 2,
      initialIndex: _pendingQuestion != null ? 1 : 0,
      key: ValueKey(_generation),
      child: Scaffold(
        appBar: AppBar(
          title: Text(game.name),
          actions: [
            IconButton(
              tooltip: 'Pagina\'s bekijken',
              icon: const Icon(Icons.photo_library_outlined),
              onPressed: game.pages.isEmpty
                  ? null
                  : () =>
                        PageViewerScreen.open(context, game, game.pages.first),
            ),
            PopupMenuButton<String>(
              onSelected: (v) {
                if (v == 'faq') _addFaq();
              },
              itemBuilder: (_) => [
                PopupMenuItem(
                  value: 'faq',
                  child: Text(
                    game.hasFaq ? 'FAQ vervangen' : 'FAQ-PDF toevoegen',
                  ),
                ),
              ],
            ),
          ],
          bottom: const TabBar(
            indicatorColor: TableColors.accent,
            labelColor: TableColors.accent,
            tabs: [
              Tab(icon: Icon(Icons.school_outlined), text: 'Speluitleg'),
              Tab(icon: Icon(Icons.sports), text: 'Scheidsrechter'),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            _ExplainerTab(game: game, onAddFaq: () => _addFaq()),
            _RefereeTab(
              game: game,
              initialQuestion: _pendingQuestion,
              onAddFaq: (q) => _addFaq(retryQuestion: q),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Modus A: snelle speluitleg
// ---------------------------------------------------------------------------

class _ExplainerTab extends StatefulWidget {
  const _ExplainerTab({required this.game, required this.onAddFaq});

  final Game game;
  final VoidCallback onAddFaq;

  @override
  State<_ExplainerTab> createState() => _ExplainerTabState();
}

class _ExplainerTabState extends State<_ExplainerTab>
    with AutomaticKeepAliveClientMixin {
  String? _text;
  UsageInfo? _usage;
  bool _loading = true;
  bool _generating = false;
  String? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    GameRepository.instance.loadExplanation(widget.game.id).then((t) {
      if (mounted) {
        setState(() {
          _text = t;
          _loading = false;
        });
      }
    });
  }

  Future<void> _generate() async {
    setState(() {
      _generating = true;
      _error = null;
      _text = '';
      _usage = null;
    });
    try {
      final result = await claude.explain(
        widget.game,
        onText: (t) {
          if (mounted) setState(() => _text = t);
        },
      );
      await GameRepository.instance.saveExplanation(
        widget.game.id,
        result.text,
      );
      if (mounted) {
        setState(() {
          _text = result.text;
          _usage = result.usage;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _text = null;
        });
      }
    } finally {
      if (mounted) setState(() => _generating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    if (_loading) return const Center(child: CircularProgressIndicator());

    final text = _text;
    if (text == null || (text.isEmpty && !_generating)) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.auto_stories_outlined,
                size: 56,
                color: TableColors.accent,
              ),
              const SizedBox(height: 16),
              const Text(
                'Snelle speluitleg in 6 stappen',
                style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 8),
              const Text(
                'Elevator pitch · Eindconditie & punten · Beurtverloop · '
                'Grondstoffen & iconen · Opstelling · Veelgemaakte fouten',
                textAlign: TextAlign.center,
                style: TextStyle(color: TableColors.textMuted),
              ),
              const SizedBox(height: 24),
              FilledButton.icon(
                onPressed: _generate,
                icon: const Icon(Icons.bolt),
                label: const Text('Genereer speluitleg'),
              ),
              if (_error != null) ...[
                const SizedBox(height: 16),
                Text(
                  _error!,
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ],
            ],
          ),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 40),
      children: [
        if (_generating && text.isEmpty)
          const Padding(
            padding: EdgeInsets.only(top: 40),
            child: _ThinkingIndicator(label: 'Regelboek lezen…'),
          )
        else
          AnswerView(
            game: widget.game,
            text: text,
            usage: _usage,
            onAddFaq: widget.onAddFaq,
          ),
        if (!_generating) ...[
          const SizedBox(height: 24),
          OutlinedButton.icon(
            onPressed: _generate,
            icon: const Icon(Icons.refresh),
            label: const Text('Opnieuw genereren'),
          ),
        ],
      ],
    );
  }
}

// ---------------------------------------------------------------------------
// Modus B: regel-scheidsrechter (chat)
// ---------------------------------------------------------------------------

class _RefereeTab extends StatefulWidget {
  const _RefereeTab({
    required this.game,
    required this.onAddFaq,
    this.initialQuestion,
  });

  final Game game;
  final String? initialQuestion;

  /// Krijgt de vraag mee waarop "niet in de regels" werd geantwoord.
  final void Function(String? question) onAddFaq;

  @override
  State<_RefereeTab> createState() => _RefereeTabState();
}

class _RefereeTabState extends State<_RefereeTab>
    with AutomaticKeepAliveClientMixin {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  List<ChatMessage> _messages = [];
  String? _streamingText;
  bool _sending = false;
  String? _error;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _input.text = widget.initialQuestion ?? '';
    GameRepository.instance.loadChat(widget.game.id).then((m) {
      if (mounted) setState(() => _messages = m);
      _scrollToEnd();
    });
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 200),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _send() async {
    final question = _input.text.trim();
    if (question.isEmpty || _sending) return;
    FocusScope.of(context).unfocus();
    final history = [..._messages, ChatMessage.user(question)];
    setState(() {
      _messages = history;
      _input.clear();
      _sending = true;
      _streamingText = '';
      _error = null;
    });
    _scrollToEnd();

    try {
      final result = await claude.ask(
        widget.game,
        history,
        onText: (t) {
          if (!mounted) return;
          setState(() => _streamingText = t);
          _scrollToEnd();
        },
      );
      final answer = ChatMessage.assistant(
        text: result.text,
        rawContent: result.rawContent,
        usage: result.usage,
      );
      _messages = [...history, answer];
      await GameRepository.instance.saveChat(widget.game.id, _messages);
    } catch (e) {
      // Vraag terugzetten zodat de geschiedenis altijd vraag/antwoord-paren
      // bevat en de gebruiker het opnieuw kan proberen.
      _messages = history.sublist(0, history.length - 1);
      _input.text = question;
      _error = e.toString();
    } finally {
      if (mounted) {
        setState(() {
          _sending = false;
          _streamingText = null;
        });
        _scrollToEnd();
      }
    }
  }

  Future<void> _newConversation() async {
    await GameRepository.instance.clearChat(widget.game.id);
    setState(() {
      _messages = [];
      _error = null;
    });
  }

  String? _questionBefore(int index) {
    for (var i = index - 1; i >= 0; i--) {
      if (_messages[i].isUser) return _messages[i].text;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final itemCount = _messages.length + (_sending ? 1 : 0);
    return Column(
      children: [
        Expanded(
          child: _messages.isEmpty && !_sending
              ? _RefereeEmpty(hasFaq: widget.game.hasFaq)
              : ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
                  itemCount: itemCount,
                  itemBuilder: (_, i) {
                    if (i == _messages.length) {
                      final t = _streamingText ?? '';
                      return _AssistantBubble(
                        child: t.isEmpty
                            ? const _ThinkingIndicator(
                                label: 'Regels nazoeken…',
                              )
                            : AnswerView(
                                game: widget.game,
                                text: t,
                                onAddFaq: () {},
                              ),
                      );
                    }
                    final m = _messages[i];
                    if (m.isUser) return _UserBubble(text: m.text);
                    return _AssistantBubble(
                      child: AnswerView(
                        game: widget.game,
                        text: m.text,
                        usage: m.usage,
                        onAddFaq: () => widget.onAddFaq(_questionBefore(i)),
                      ),
                    );
                  },
                ),
        ),
        if (_error != null)
          Container(
            width: double.infinity,
            color: Theme.of(context).colorScheme.errorContainer,
            padding: const EdgeInsets.all(12),
            child: Text(
              _error!,
              style: TextStyle(
                color: Theme.of(context).colorScheme.onErrorContainer,
              ),
            ),
          ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                if (_messages.isNotEmpty)
                  IconButton(
                    tooltip: 'Nieuw gesprek',
                    onPressed: _sending ? null : _newConversation,
                    icon: const Icon(Icons.restart_alt),
                  ),
                Expanded(
                  child: TextField(
                    controller: _input,
                    minLines: 1,
                    maxLines: 4,
                    textCapitalization: TextCapitalization.sentences,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _send(),
                    decoration: const InputDecoration(
                      hintText: 'Stel een regelvraag…',
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                IconButton.filled(
                  iconSize: 26,
                  onPressed: _sending ? null : _send,
                  icon: const Icon(Icons.send),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _RefereeEmpty extends StatelessWidget {
  const _RefereeEmpty({required this.hasFaq});
  final bool hasFaq;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.gavel, size: 52, color: TableColors.accent),
            const SizedBox(height: 14),
            const Text(
              'Vraag het de scheidsrechter',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 8),
            Text(
              'Bijvoorbeeld: "Mag ik ruilen in de beurt van een ander?" of '
              '"Wat betekent het rode schild-icoon?"\n\n'
              'Antwoorden komen alleen uit het regelboek${hasFaq ? ' en de FAQ' : ''}, '
              'met paginanummer.',
              textAlign: TextAlign.center,
              style: const TextStyle(color: TableColors.textMuted),
            ),
          ],
        ),
      ),
    );
  }
}

class _UserBubble extends StatelessWidget {
  const _UserBubble({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        margin: const EdgeInsets.only(bottom: 12, left: 48),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(
          color: TableColors.accent.withValues(alpha: 0.18),
          borderRadius: BorderRadius.circular(18),
        ),
        child: Text(text, style: const TextStyle(fontSize: 17)),
      ),
    );
  }
}

class _AssistantBubble extends StatelessWidget {
  const _AssistantBubble({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: TableColors.surface,
        borderRadius: BorderRadius.circular(18),
      ),
      child: child,
    );
  }
}

class _ThinkingIndicator extends StatelessWidget {
  const _ThinkingIndicator({required this.label});
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        const SizedBox(
          width: 18,
          height: 18,
          child: CircularProgressIndicator(strokeWidth: 2.5),
        ),
        const SizedBox(width: 12),
        Text(label, style: const TextStyle(color: TableColors.textMuted)),
      ],
    );
  }
}
