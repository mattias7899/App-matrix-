import 'dart:io';

import 'package:pdfx/pdfx.dart';

import '../models/game.dart';

/// Zet PDF-pagina's om naar JPEG-afbeeldingen voor Claude Vision.
class PdfPageRenderer {
  /// Langste zijde in pixels. Sonnet 5.5 accepteert tot 2576 px, maar 1568 px
  /// houdt gewone regeltekst scherp tegen ongeveer 2.300 beeldtokens per
  /// A4-pagina. Verhoog dit voor regelboeken met heel kleine tekst; dat kost
  /// meer tokens per pagina.
  static const int maxLongestSide = 1568;

  /// JPEG-kwaliteit: 85 houdt kleine regeltekst en iconen scherp, terwijl een
  /// pagina meestal 150–400 KB blijft.
  static const int jpegQuality = 85;

  /// Rendert elke pagina van [pdfPath] naar een JPEG in [outputDir].
  ///
  /// [onProgress] krijgt (klaar, totaal) na elke pagina.
  static Future<List<RulePage>> render({
    required String pdfPath,
    required String sourceFileName,
    required Directory outputDir,
    required bool isFaq,
    required void Function(int done, int total) onProgress,
    int? maxPages,
  }) async {
    await outputDir.create(recursive: true);
    final doc = await PdfDocument.openFile(pdfPath);
    final pages = <RulePage>[];
    try {
      final total = doc.pagesCount;
      if (maxPages != null && total > maxPages) {
        throw StateError(
          '$sourceFileName heeft $total pagina\'s; er passen er nog maar '
          '$maxPages in één verzoek aan Claude.',
        );
      }
      onProgress(0, total);
      for (var i = 1; i <= total; i++) {
        final page = await doc.getPage(i);
        try {
          final scale =
              maxLongestSide /
              (page.width > page.height ? page.width : page.height);
          final image = await page.render(
            width: page.width * scale,
            height: page.height * scale,
            format: PdfPageImageFormat.jpeg,
            quality: jpegQuality,
            // Transparante PDF's worden anders zwart in JPEG.
            backgroundColor: '#FFFFFF',
          );
          if (image == null) {
            throw StateError('Pagina $i kon niet worden gerenderd.');
          }
          final prefix = isFaq ? 'faq' : 'regels';
          final file = File(
            '${outputDir.path}/${prefix}_${i.toString().padLeft(3, '0')}.jpg',
          );
          await file.writeAsBytes(image.bytes, flush: true);
          pages.add(
            RulePage(
              sourceFile: sourceFileName,
              pageNumber: i,
              imagePath: file.path,
              isFaq: isFaq,
            ),
          );
        } finally {
          await page.close();
        }
        onProgress(i, total);
      }
    } finally {
      await doc.close();
    }
    return pages;
  }
}
