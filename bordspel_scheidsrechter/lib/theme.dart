import 'package:flutter/material.dart';

/// Donker thema voor aan de speeltafel: weinig fel licht, grote tekst,
/// hoog contrast en ruime tikvlakken.
class TableColors {
  static const background = Color(0xFF121416);
  static const surface = Color(0xFF1C1F23);
  static const surfaceHigh = Color(0xFF262A2F);
  static const accent = Color(0xFFE0A84B); // warm amber, als speelstukken
  static const warning = Color(0xFFF2B33D);
  static const warningSurface = Color(0xFF3A2C12);
  static const text = Color(0xFFECEDEE);
  static const textMuted = Color(0xFF9BA1A6);
}

ThemeData buildTableTheme() {
  final scheme =
      ColorScheme.fromSeed(
        seedColor: TableColors.accent,
        brightness: Brightness.dark,
      ).copyWith(
        primary: TableColors.accent,
        onPrimary: Colors.black,
        surface: TableColors.surface,
        onSurface: TableColors.text,
      );
  final base = ThemeData(useMaterial3: true, colorScheme: scheme);
  return base.copyWith(
    scaffoldBackgroundColor: TableColors.background,
    appBarTheme: const AppBarTheme(
      backgroundColor: TableColors.background,
      foregroundColor: TableColors.text,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: TableColors.surface,
      elevation: 0,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
    ),
    // Iets grotere leestekst dan standaard, voor op armlengte aan tafel.
    textTheme: base.textTheme
        .copyWith(
          bodyLarge: base.textTheme.bodyLarge?.copyWith(fontSize: 17),
          bodyMedium: base.textTheme.bodyMedium?.copyWith(fontSize: 15.5),
        )
        .apply(bodyColor: TableColors.text, displayColor: TableColors.text),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: TableColors.surfaceHigh,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide.none,
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, 52),
        textStyle: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
  );
}
