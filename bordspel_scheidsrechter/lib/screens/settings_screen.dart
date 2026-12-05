import 'package:flutter/material.dart';

import '../services/settings.dart';
import '../theme.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _key = TextEditingController(text: Settings.instance.apiKey ?? '');
  final _model = TextEditingController(text: Settings.instance.model);
  bool _obscure = true;

  @override
  void dispose() {
    _key.dispose();
    _model.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    await Settings.instance.save(apiKey: _key.text, model: _model.text);
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Instellingen')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          TextField(
            controller: _key,
            obscureText: _obscure,
            autocorrect: false,
            enableSuggestions: false,
            decoration: InputDecoration(
              labelText: 'Anthropic API-sleutel',
              hintText: 'sk-ant-…',
              suffixIcon: IconButton(
                icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                onPressed: () => setState(() => _obscure = !_obscure),
              ),
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Wordt versleuteld op dit toestel bewaard (Keychain / Keystore). '
            'Maak een sleutel aan in de Claude Console.',
            style: TextStyle(fontSize: 13, color: TableColors.textMuted),
          ),
          const SizedBox(height: 24),
          TextField(
            controller: _model,
            autocorrect: false,
            decoration: const InputDecoration(labelText: 'Model'),
          ),
          const SizedBox(height: 8),
          Text(
            'Standaard: ${Settings.defaultModel} (nieuwste Sonnet).',
            style: const TextStyle(fontSize: 13, color: TableColors.textMuted),
          ),
          const SizedBox(height: 28),
          FilledButton(onPressed: _save, child: const Text('Opslaan')),
        ],
      ),
    );
  }
}
