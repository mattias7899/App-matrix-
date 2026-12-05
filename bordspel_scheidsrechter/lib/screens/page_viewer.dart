import 'dart:io';

import 'package:flutter/material.dart';

import '../models/game.dart';

/// Schermvullende weergave van de regelpagina's, met zoomen en vegen.
class PageViewerScreen extends StatefulWidget {
  const PageViewerScreen({
    super.key,
    required this.game,
    required this.initialIndex,
  });

  final Game game;
  final int initialIndex;

  static Future<void> open(BuildContext context, Game game, RulePage page) {
    final index = game.pages.indexOf(page);
    return Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) =>
            PageViewerScreen(game: game, initialIndex: index < 0 ? 0 : index),
      ),
    );
  }

  @override
  State<PageViewerScreen> createState() => _PageViewerScreenState();
}

class _PageViewerScreenState extends State<PageViewerScreen> {
  late final PageController _controller = PageController(
    initialPage: widget.initialIndex,
  );
  late int _index = widget.initialIndex;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final page = widget.game.pages[_index];
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        title: Text(
          '${page.sourceFile} · pagina ${page.pageNumber}',
          style: const TextStyle(fontSize: 16),
        ),
      ),
      body: PageView.builder(
        controller: _controller,
        itemCount: widget.game.pages.length,
        onPageChanged: (i) => setState(() => _index = i),
        itemBuilder: (_, i) => InteractiveViewer(
          maxScale: 5,
          child: Center(
            child: Image.file(File(widget.game.pages[i].imagePath)),
          ),
        ),
      ),
    );
  }
}
