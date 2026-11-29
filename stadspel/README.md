# Stadspel Studio

Webapp om sneller stadsspellen in KeyCity-stijl te maken: plak een verhaal, versnipper het in stops en koppel aan elke stop een passende puzzel.

Open `index.html` in je browser. Je hoeft niets te installeren en er is geen server nodig.

## Werkwijze

1. **Verhaal**: vul de projectgegevens in (stad, thema, doelgroep, speelduur, eventueel een eindcode) en plak je verhaal.
   Klik op *Versnipper verhaal*. De app verdeelt de tekst in stukken van ongeveer gelijke lengte.
   Wil je zelf bepalen waar geknipt wordt, zet dan `---` of `## Titel` op een eigen regel.
2. **Route & puzzels**: elke stop krijgt een rol in de verhaalboog (intro, opbouw, wending, climax, finale) met een schrijftip.
   - *💡 Puzzelideeën* stelt puzzels voor op basis van woorden in het fragment ("klokkenluider" → klokpuzzel, "spiegel" → spiegelschrift), het soort locatie, de doelgroep, de gewenste moeilijkheid en wat er al in de route zit.
   - Antwoord-ideeën worden uit het fragment gehaald (namen, jaartallen, opvallende woorden).
   - Stops kun je verplaatsen, splitsen en samenvoegen.
3. **Puzzelbank**: ruim 30 puzzeltypes met uitleg, een voorbeeldopdracht en ontwerptips. Je kunt filteren op categorie, moeilijkheid en locatiegebondenheid.
4. **Codegenerator**: Caesar, Atbash, morse, A=1, Polybius, T9, anagram, achterstevoren, ontbrekende letters, acrostichon en vrijmetselaarscode (als afbeelding), plus spiekbriefjes.
5. **Check**: geschatte speelduur (puzzelen, lopen en lezen), moeilijkheidscurve, puzzelmix, controle van de eindcode en een lijst met aandachtspunten.
6. **Testspelen**: speel het spel na zoals spelers het op hun telefoon zien, met antwoordcontrole en hints. Meerdere goede antwoorden scheid je met `|`.
7. **Export**: draaiboek printen of opslaan als PDF, Markdown, of een JSON-projectbestand (ook weer te importeren).

## AI (optioneel)

Onder ⚙️ kun je een OpenAI API key invullen. Dan kun je:
- het hele verhaal laten versnipperen inclusief puzzels, antwoorden, hints en looproutes;
- per stop drie AI-puzzelideeën laten bedenken.

De key wordt alleen in je browser opgeslagen. Projecten staan in de `localStorage` van je browser; exporteer ze als JSON als back-up.

## Bestanden

- `puzzles.js`: puzzelbibliotheek en codegeneratoren
- `engine.js`: versnipperen, suggesties, verhaalboog, checks, AI-aanroepen en export
- `app.js`: gebruikersinterface
- `style.css`: opmaak (inclusief print- en mobiele weergave)
