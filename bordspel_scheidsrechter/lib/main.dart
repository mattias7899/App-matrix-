import 'package:flutter/material.dart';

import 'screens/library_screen.dart';
import 'services/settings.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Settings.instance.load();
  runApp(const ScheidsrechterApp());
}

class ScheidsrechterApp extends StatelessWidget {
  const ScheidsrechterApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Bordspel Scheidsrechter',
      debugShowCheckedModeBanner: false,
      theme: buildTableTheme(),
      home: const LibraryScreen(),
    );
  }
}
