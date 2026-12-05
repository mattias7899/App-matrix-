/// Eén gerenderde PDF-pagina, opgeslagen als JPEG op het toestel.
class RulePage {
  RulePage({
    required this.sourceFile,
    required this.pageNumber,
    required this.imagePath,
    required this.isFaq,
  });

  /// Bestandsnaam van de oorspronkelijke PDF, bv. `catan_regels.pdf`.
  final String sourceFile;

  /// 1-gebaseerd paginanummer binnen [sourceFile].
  final int pageNumber;

  /// Absoluut pad naar de JPEG in de app-opslag.
  final String imagePath;

  /// `true` als deze pagina uit de (optionele) FAQ-PDF komt.
  final bool isFaq;

  /// Het label dat vóór elke afbeelding naar Claude gaat.
  String get label => '[Bron: $sourceFile, pagina $pageNumber]';

  Map<String, dynamic> toJson() => {
    'sourceFile': sourceFile,
    'pageNumber': pageNumber,
    'imagePath': imagePath,
    'isFaq': isFaq,
  };

  factory RulePage.fromJson(Map<String, dynamic> j) => RulePage(
    sourceFile: j['sourceFile'] as String,
    pageNumber: j['pageNumber'] as int,
    imagePath: j['imagePath'] as String,
    isFaq: j['isFaq'] as bool? ?? false,
  );
}

class Game {
  Game({
    required this.id,
    required this.name,
    required this.createdAt,
    required this.pages,
  });

  final String id;
  String name;
  final DateTime createdAt;

  /// Eerst alle spelregelpagina's, daarna eventuele FAQ-pagina's.
  List<RulePage> pages;

  List<RulePage> get rulePages => pages.where((p) => !p.isFaq).toList();
  List<RulePage> get faqPages => pages.where((p) => p.isFaq).toList();
  bool get hasFaq => pages.any((p) => p.isFaq);

  String? get rulesFileName =>
      rulePages.isEmpty ? null : rulePages.first.sourceFile;
  String? get faqFileName =>
      faqPages.isEmpty ? null : faqPages.first.sourceFile;

  /// Zoekt de pagina die bij een bronvermelding hoort.
  RulePage? findPage(String sourceFile, int pageNumber) {
    for (final p in pages) {
      if (p.sourceFile == sourceFile && p.pageNumber == pageNumber) return p;
    }
    return null;
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'createdAt': createdAt.toIso8601String(),
    'pages': pages.map((p) => p.toJson()).toList(),
  };

  factory Game.fromJson(Map<String, dynamic> j) => Game(
    id: j['id'] as String,
    name: j['name'] as String,
    createdAt: DateTime.parse(j['createdAt'] as String),
    pages: (j['pages'] as List)
        .map((p) => RulePage.fromJson(p as Map<String, dynamic>))
        .toList(),
  );
}

/// Eén chatbericht in de scheidsrechter-modus.
///
/// Voor antwoorden van Claude bewaren we de **volledige** content-blokken zoals
/// de API ze terugstuurde (inclusief thinking-blokken met handtekening), omdat
/// die bij vervolgvragen ongewijzigd teruggestuurd moeten worden.
class ChatMessage {
  ChatMessage.user(this.text) : role = 'user', rawContent = null, usage = null;

  ChatMessage.assistant({
    required this.text,
    required this.rawContent,
    this.usage,
  }) : role = 'assistant';

  ChatMessage._(this.role, this.text, this.rawContent, this.usage);

  final String role;
  final String text;
  final List<Map<String, dynamic>>? rawContent;
  final UsageInfo? usage;

  bool get isUser => role == 'user';

  Map<String, dynamic> toJson() => {
    'role': role,
    'text': text,
    if (rawContent != null) 'rawContent': rawContent,
    if (usage != null) 'usage': usage!.toJson(),
  };

  factory ChatMessage.fromJson(Map<String, dynamic> j) => ChatMessage._(
    j['role'] as String,
    j['text'] as String,
    (j['rawContent'] as List?)
        ?.map((e) => Map<String, dynamic>.from(e as Map))
        .toList(),
    j['usage'] == null
        ? null
        : UsageInfo.fromJson(Map<String, dynamic>.from(j['usage'] as Map)),
  );
}

/// Token-verbruik van één antwoord, om te kunnen zien of de cache werkt.
class UsageInfo {
  UsageInfo({
    this.inputTokens = 0,
    this.outputTokens = 0,
    this.cacheReadTokens = 0,
    this.cacheWriteTokens = 0,
  });

  int inputTokens;
  int outputTokens;
  int cacheReadTokens;
  int cacheWriteTokens;

  Map<String, dynamic> toJson() => {
    'in': inputTokens,
    'out': outputTokens,
    'cacheRead': cacheReadTokens,
    'cacheWrite': cacheWriteTokens,
  };

  factory UsageInfo.fromJson(Map<String, dynamic> j) => UsageInfo(
    inputTokens: j['in'] as int? ?? 0,
    outputTokens: j['out'] as int? ?? 0,
    cacheReadTokens: j['cacheRead'] as int? ?? 0,
    cacheWriteTokens: j['cacheWrite'] as int? ?? 0,
  );

  String get summary =>
      'cache gelezen $cacheReadTokens · cache geschreven $cacheWriteTokens · '
      'nieuw $inputTokens · uitvoer $outputTokens';
}
