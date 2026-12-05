# Bordspel Scheidsrechter (MVP)

Een Flutter-app die regelvragen over bordspellen beantwoordt en een speluitleg maakt, uitsluitend op basis van de officiële spelregel-PDF (en eventueel een FAQ-PDF). De pagina's gaan als **afbeeldingen** naar Claude Vision, zodat iconen, diagrammen en voorbeelden meetellen.

## Functies

- **Spelbibliotheek**: een overzicht van je spellen. Voeg een spel toe met een regel-PDF en eventueel een FAQ-PDF. Houd een spel ingedrukt om het te verwijderen.
- **Visuele PDF-invoer**: elke pagina wordt met `pdfx` naar JPEG gerenderd (langste zijde max. 1568 px, kwaliteit 85; Sonnet 5.5 accepteert tot 2576 px, dus voor heel kleine tekst kun je `maxLongestSide` verhogen), met een voortgangsbalk. De afbeeldingen staan lokaal in `<app-documents>/games/<id>/pages/`.
- **Modus A, Speluitleg**: met één knop een uitleg in zes stappen: (1) elevator pitch, (2) eindconditie & puntentelling, (3) beurtverloop, (4) grondstoffen & iconen met een visuele beschrijving, (5) spelopstelling, (6) veelgemaakte fouten & randgevallen.
- **Modus B, Scheidsrechter**: een chat voor regelvragen tijdens het spelen. Elke bronvermelding verschijnt als chip. Tik erop en je ziet de pagina schermvullend, met zoomen.
- **Ontbrekende regels**: antwoordt Claude precies `Dit staat niet in de meegeleverde spelregels.`, dan toont de app een waarschuwingskaart met de knop *"Controleer of je een FAQ-PDF wilt toevoegen"*. Na het toevoegen staat je vraag klaar om opnieuw te stellen.

## Starten

```bash
cd bordspel_scheidsrechter
flutter pub get
flutter run            # op een Android-toestel/emulator of iOS-simulator
flutter test           # unit- en widgettests
```

Open in de app **Instellingen** (tandwiel) en vul je Anthropic API-sleutel in. Die maak je aan in de Claude Console. De sleutel wordt versleuteld bewaard via `flutter_secure_storage` (Keychain/Keystore).

## Opbouw

```
lib/
  main.dart, theme.dart          donker tafelthema
  models/game.dart               Game, RulePage, ChatMessage, UsageInfo
  services/
    pdf_renderer.dart            PDF → JPEG per pagina
    game_repository.dart         lokale opslag (json + jpg)
    claude_client.dart           Messages API over HTTP + SSE-streaming
    prompts.dart                 systeemprompt en uitleg-opdracht
    settings.dart                API-sleutel en model
  screens/                       bibliotheek, importeren, spel (2 tabs), pagina-viewer, instellingen
  widgets/answer_view.dart       Markdown, bronchips, waarschuwingskaart
```

Er is geen officiële Anthropic SDK voor Dart. `claude_client.dart` praat daarom rechtstreeks met `POST /v1/messages`.

### Opbouw van het verzoek

```
system:   vaste scheidsrechter-prompt (geen datum of spelnaam, dus cachebaar)
messages[0] (user):
  "Hieronder volgt het volledige regelboek…"
  [Bron: regels.pdf, pagina 1]   ← tekstlabel
  <image pagina 1>
  [Bron: regels.pdf, pagina 2]
  <image pagina 2>
  …
  [Bron: faq.pdf, pagina 1]
  <image laatste pagina>          ← cache_control {ephemeral, ttl 1h}
  "<eerste vraag>"  of  "<opdracht speluitleg>"
messages[1] (assistant): antwoord, ongewijzigd teruggestuurd
messages[2] (user): vervolgvraag
…
```

- **Prompt caching**: het breakpoint staat op het laatste afbeeldingsblok, dus de systeemprompt plus het hele visuele regelboek vormen één cache-prefix. De speluitleg en de chat delen die prefix. Daarnaast staat automatische caching (`cache_control` op topniveau, ook 1 uur) aan voor het groeiende gesprek. Onder elk antwoord toont de app `cache gelezen / geschreven`, zodat je kunt zien of de cache werkt.
- **TTL van 1 uur**: aan tafel zitten er vaak meer dan 5 minuten tussen twee vragen. Een cache-write kost dan 2× in plaats van 1,25×, maar elke vervolgvraag leest het regelboek voor een fractie van de prijs.
- **Streaming**: antwoorden verschijnen terwijl ze worden geschreven.
- **Gespreksgeschiedenis**: antwoorden worden opgeslagen met alle content-blokken (ook thinking-blokken met handtekening) en bij vervolgvragen ongewijzigd teruggestuurd. Na het toevoegen van een FAQ verandert het eerste bericht, en daarom begint de chat dan opnieuw.

## Afwijkingen van de opdracht en waarom

1. **Model `claude-sonnet-5-5`** in plaats van `claude-sonnet-4-5-20250929`. Sonnet 4.5 is op 30 november 2026 uitgefaseerd bij Anthropic. De opdracht stond "of nieuwste Sonnet" toe. Je kunt het model wijzigen in Instellingen.
2. **`temperature: 0` wordt niet meegestuurd.** API-versie `2026-10-21` weigert `temperature`, `top_p` en `top_k` met een 400-fout, op elk model. Sonnet 5.5 weigert een niet-standaard temperature ook op oudere API-versies. `temperature: 0` gaf bovendien nooit gegarandeerd identieke antwoorden. Feitelijkheid komt hier uit de systeemprompt: alleen de pagina's, verplichte bronvermelding per regel, en de vaste weigerzin als iets ontbreekt.
3. **Adaptief nadenken met effort `medium`.** Dat helpt bij het combineren van regels van verschillende pagina's en houdt de reactie snel. Effort is voor uitleg en chat gelijk, want een andere effort zou de cache breken.
4. **Server-side fallback staat aan** (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`). Weigert de veiligheidsclassifier van het model een verzoek onterecht, dan draait de API het opnieuw op een aanbevolen model. Voor bordspelregels gebeurt dat zelden. Uitzetten kan door `fallbacks` en de beta-header in `claude_client.dart` te verwijderen.
5. **Stap 5 en 6 van de speluitleg** (opstelling, veelgemaakte fouten) heb ik zelf ingevuld. De opdracht noemde er vier en werd daarna afgebroken, ook bij de zin over de opbouw van de `messages`-array. Die opbouw heb ik ingevuld zoals hierboven beschreven: per pagina eerst het label, dan de afbeelding.
6. **Grenzen**: maximaal 100 pagina's per spel (regels + FAQ samen) en ongeveer 30 MB aan afbeeldingen per verzoek (de API-limiet is 32 MB).

## Bekende beperkingen (MVP)

- **API-sleutel op het toestel.** Prima voor een prototype, maar voor een publieke release hoort er een eigen backend tussen die de sleutel bewaart en gebruik per gebruiker begrenst.
- **Kosten van de eerste vraag.** De eerste vraag per uur stuurt het hele regelboek mee. Een A4-pagina op 1568 px is ongeveer 2.300 beeldtokens, dus een regelboek van 24 pagina's is grofweg 55k invoertokens. Vervolgvragen lezen dat uit de cache.
- Renderen gebeurt op de hoofdthread via het platformkanaal van `pdfx`. Bij erg grote PDF's kan de UI kort haperen.
- Flutter 3.47+ markeert `package:flutter/material.dart` als verouderd ten gunste van `material_ui`. `flutter_markdown_plus` gebruikt nog de oude `ThemeData`, dus de app blijft voorlopig bij `flutter/material.dart` (zie `analysis_options.yaml`).
- Getest met unit- en widgettests (verzoekopbouw, SSE-parsing, cache-breakpoint, waarschuwingskaart). Nog niet op een echt toestel en nog niet tegen de echte API gedraaid.
