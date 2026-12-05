# HQ: dashboard voor je zaken en thuis

Eén pagina met een tabblad per zaak, zodat je in één oogopslag ziet wat er moet gebeuren.

| Tabblad | Wat je er ziet |
| --- | --- |
| Overzicht | Begroeting, week in één strook, wat te laat is of vandaag moet, cijfers van elke zaak, weer en snelkoppelingen |
| KeyCity | Aftellen tot de lancering, mijlpalen, taken, partners op een bord en de route op een kaart (stops verslepen) |
| 't Speelkot | Omzet per maand, doel, te versturen bestellingen, topproducten, projecten en beurzen. Importeer een Shopify-export (CSV) |
| HiveFlow Media | Klanten en leads op een bord zoals Trello: slepen tussen fases, opvolgdatum, logboek, maandbedrag en AI-opvolgbericht |
| Hidden Atlas | Kaart van België met interessante plekken (startlijst van 58), filters, "verras me", en plekken laten voorstellen door AI |
| Content | Contentplanning voor alle merken op een bord en in een strook van 14 dagen, met AI-ideeën en bijschriften |
| Thuis | Budget per maand, vaste kosten, spaardoelen, weekmenu binnen budget, boodschappenlijst en leuke activiteiten |
| Instellingen | Naam, stad, thema, AI-sleutel, live koppelingen, snelkoppelingen, export en import |

## Openen

Open `index.html` in je browser, of zet GitHub Pages aan en ga naar `/dashboard/`.
Alles wordt in je browser bewaard (localStorage). Maak af en toe een export via Instellingen.

## AI (bv. plekken laten toevoegen door ChatGPT)

- Met een OpenAI-sleutel: vul ze in bij Instellingen. Het is dezelfde sleutel als in de Eisenhower-app.
- Zonder sleutel: kies in een AI-venster "ChatGPT (kopiëren en plakken)". Kopieer de vraag naar ChatGPT en plak het antwoord terug.
  Het dashboard leest de plekken eruit en toont ze eerst, met een waarschuwing bij dubbels of plekken buiten België.
- In de Claude-versie doet Claude het rechtstreeks.

## Claude-versie

Dezelfde code draait ook als privé-artifact op claude.ai. Daar komen de cijfers live uit Shopify,
de taken uit het CEO Register (Google Sheets) en de afspraken uit Google Agenda, en worden de gegevens privé bewaard.

## Privacy

Deze map bevat alleen code en verzonnen voorbeelden. Je eigen gegevens staan in je browser of in je privé-artifact,
nooit in deze repository. "Voorbeelden wissen" haalt alleen de verzonnen voorbeelden weg; wat je zelf toevoegde of bewerkte blijft staan.

## Bestanden

- `js/core.js` opslag, synchronisatie en navigatie
- `js/ui.js` vensters, bord (slepen met muis en vinger), kaart, AI
- `js/live.js` live koppelingen (Shopify, Google Sheets, Google Agenda, weer)
- `js/seed.js` startlijsten (plekken, recepten, activiteiten) en voorbeelden
- `js/tab-*.js` één bestand per tabblad
- `js/geo-be.js` vereenvoudigde grenzen van België en de provincies (Natural Earth, publiek domein)
- `vendor/leaflet` kaartbibliotheek Leaflet 1.9.4 (BSD-2-licentie)
