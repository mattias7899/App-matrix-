import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Instellingen: API-sleutel (versleuteld in de Keychain/Keystore) en model.
class Settings {
  Settings._();
  static final Settings instance = Settings._();

  static const _storage = FlutterSecureStorage();
  static const _keyApiKey = 'anthropic_api_key';
  static const _keyModel = 'claude_model';

  /// Nieuwste Sonnet. Te wijzigen in het instellingenscherm.
  static const String defaultModel = 'claude-sonnet-5-5';

  String? apiKey;
  String model = defaultModel;

  Future<void> load() async {
    apiKey = await _storage.read(key: _keyApiKey);
    model = await _storage.read(key: _keyModel) ?? defaultModel;
  }

  Future<void> save({required String apiKey, required String model}) async {
    this.apiKey = apiKey.trim().isEmpty ? null : apiKey.trim();
    this.model = model.trim().isEmpty ? defaultModel : model.trim();
    if (this.apiKey == null) {
      await _storage.delete(key: _keyApiKey);
    } else {
      await _storage.write(key: _keyApiKey, value: this.apiKey);
    }
    await _storage.write(key: _keyModel, value: this.model);
  }
}
