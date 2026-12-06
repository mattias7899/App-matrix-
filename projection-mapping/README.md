# Projection Mapping — 2D Video Mapper & 3D Blender Calibrator

Een webapp die volledig lokaal in je browser draait, met twee modi. Je kiest ze met de tabs bovenaan het paneel:

- **2D Video Mapper (modus 1).** Leg video's, afbeeldingen en testbeelden op vlakken in de projectie.
  Met corner-pinning en mesh-warping trek je ze precies over de echte oppervlakken.
  WebGL vervormt het beeld met **echt perspectief** (een homografie).
  Je krijgt dus geen knik langs de diagonaal, zoals bij gewone (affiene) texture-mapping.
  De mapping exporteer je als **sjabloon** (PNG met de plek van elk vlak) of als kant-en-klaar project voor **After Effects** of **Blender**.
- **3D Blender Calibrator (modus 2).** Lijn een 3D-wireframe uit met een echt object.
  De app berekent met **OpenCV.js `solvePnP`** de positie, rotatie, lenshoek (FOV) en lens shift van de beamer.
  Daarna exporteer je alles als kant-en-klaar **Blender Python-script** met dezelfde camera.

Beide modi delen:
- de beamer-instellingen;
- de pure zwarte achtergrond (`#000000`);
- de fullscreen Beamer Mode (**F**);
- sneltoets **H**, die alle interface en controlepunten verbergt.

Elke modus heeft zijn eigen gegevens, met een eigen geschiedenis voor ongedaan maken.
Samen vormen ze een **project**: de app bewaart het automatisch, en beide gaan mee in het project-JSON-bestand.

Voor wie voor het eerst mapt, en voor op locatie:
- een **tutorial** die je stap voor stap begeleidt. Hij ziet wat je in de app doet en gaat dan vanzelf verder; je zet hem aan en uit met 🎓;
- een **hulpvenster** (**?**) met de werkwijze, alle sneltoetsen en oplossingen voor veelvoorkomende problemen;
- **hulpmiddelen bij het uitlijnen**: een scherpstelbeeld, blackout (**B**), testbeeld op alle vlakken (**T**), solo (**S**) en zwarte maskers (**M**);
- **projecten** met een naam en een voorbeeldplaatje, die de app automatisch bewaart.

![2D Video Mapper: een schuin geprojecteerd vlak met echt perspectief en een 3×3-raster waarvan het middelste punt is versleept](docs/2d-raster.png)

---

## Starten

**A. Eén bestand, werkt offline (aanbevolen op locatie)**

Dubbelklik op [`dist/projection-mapping-calibrator.html`](dist/projection-mapping-calibrator.html) (Chrome of Edge).
Alles zit in dit ene bestand van ± 11 MB: de app, Three.js en OpenCV.js. Je hebt geen internet en geen server nodig.

**B. Vanuit de broncode**

```bash
cd projection-mapping
npm start
```

Open daarna http://127.0.0.1:8080 in Chrome of Edge. Stoppen doe je met Ctrl+C.

Hiervoor heb je alleen Node.js nodig (versie 22 of nieuwer); voor het draaien zijn geen npm-pakketten nodig.
Elke andere statische webserver werkt ook, bijvoorbeeld `python3 -m http.server 8080`.
Deze variant werkt niet via `file://`, omdat browsers ES-modules daar blokkeren.
OpenCV.js laadt eerst uit `vendor/`. Lukt dat niet, dan gebruikt de app een CDN.

De eerste keer verschijnt een **welkomstvenster**: kies de 2D Video Mapper of de 3D Blender Calibrator, met of zonder tutorial (zie [Tutorial en hulp](#tutorial-en-hulp)).
Daarna opent de app in het project en de modus waarin je gebleven was.

> Gebruik bij voorkeur **Chrome of Edge**. Alleen die ondersteunen *Zoek schermen*: fullscreen direct op de beamer openen terwijl het venster nog op je laptop staat.
> Firefox en Safari werken ook; daar sleep je het venster eerst zelf naar de beamer.

---

## Tutorial en hulp

![Het welkomstvenster: kies de 2D Video Mapper of de 3D Blender Calibrator, met of zonder tutorial](docs/welkom.png)

### De tutorial: stap voor stap

Een kaartje in beeld vertelt per stap wat je moet doen: 15 stappen in de 2D-modus en 13 in de 3D-modus.

- **Hij kijkt mee.** De app herkent wat je doet. Heb je bijvoorbeeld de vier hoeken versleept, dan staat er *✓ Gelukt!* en gaat het kaartje na een seconde vanzelf naar de volgende stap.
  Een balk toont hoe ver je binnen een stap bent ("2 van 4 hoeken versleept"). Wat je al gedaan hebt, slaat hij over.
- **Hij wijst aan.** Een gele, pulserende **ring** staat op de hendel of het anker dat je nu moet slepen.
  De knoppen en velden die bij de stap horen, lichten op in het paneel.
  Knoppen op het kaartje doen het werk voor je, zoals *Toon scherpstelbeeld*, *Beamer Mode*, *+ Quad* of *Testbeeld kiezen*.
- **Hij loopt niet in de weg.** Bedekt het kaartje de hendel die je moet slepen, dan gaat het vanzelf naar een andere hoek van het beeld, en nooit over het zwevende paneel.
  Je kunt het ook aan de titelbalk verslepen, klein maken met **–** (er blijft een knopje *🎓 Stap 5/15* over), of met **H** samen met de rest verbergen.
- **Optionele stappen** (scherpstellen, meer vlakken, raster, maskers, interactief, export) sla je over met *Overslaan ▶*. Met *◀ Vorige* ga je terug.
- In de 3D-modus wijst de ring het volgende anker aan. Kies je zelf een ander anker (Tab, 1…9 of de lijst), dan gaat de ring mee.

**Aan en uit:** met **🎓 Tutorial: aan/uit** bovenaan het paneel, met 🎓 in het zwevende paneel in Beamer Mode, of met ✕ op het kaartje.
Zet je hem weer aan, dan gaat hij verder waar je was; een tutorial die je had afgerond, begint opnieuw.
Elke modus heeft zijn eigen tutorial en onthoudt zijn eigen voortgang.

| | 2D Video Mapper (15 stappen) | 3D Blender Calibrator (13 stappen) |
|---|---|---|
| 1 | Welkom | Welkom |
| 2 | Beamer aansluiten en de resolutie kiezen | Beamer aansluiten en de resolutie kiezen |
| 3 | Scherpstellen en recht zetten *(optioneel)* | Het object beschrijven (doos of eigen model) |
| 4 | Beamer Mode | Scherpstellen en recht zetten *(optioneel)* |
| 5 | De 4 hoeken op je object slepen | Beamer Mode |
| 6 | Pixel-precies met de pijltjestoetsen | 4 ankers naar de echte hoeken slepen |
| 7 | Een video of afbeelding op het vlak | Minstens 6 ankers op meerdere zijden |
| 8 | Meer vlakken en lagen *(optioneel)* | De nauwkeurigheid controleren (RMS) |
| 9 | Gebogen vlakken: het raster *(optioneel)* | Fijn afstellen met de pijltjes *(optioneel)* |
| 10 | Maskers *(optioneel)* | Het resultaat bekijken met H |
| 11 | Interactief: beeld dat reageert *(optioneel)* | Exporteren naar Blender |
| 12 | Het resultaat bekijken met H | Het project een naam geven |
| 13 | Het project een naam geven | Klaar |
| 14 | Een animatie op maat maken: de export *(optioneel)* | |
| 15 | Klaar | |

![De tutorial in Beamer Mode: de ring wijst de volgende hoek aan en het kaartje telt mee (1 van 4 hoeken versleept)](docs/tutorial-hoeken.png)

![De 3D-tutorial: de ring staat op het volgende anker, op de plek waar de kalibratie het verwacht](docs/tutorial-3d-ankers.png)

### Het hulpvenster (?)

**?** (of **F1**, of *? Hulp* bovenaan) opent een venster met:
- de stappen van de tutorial van deze modus, met ✓ bij wat al gedaan is. Klik op een stap en de tutorial gaat erheen;
- de werkwijze in het kort;
- alle sneltoetsen;
- oplossingen voor de problemen waar mensen het vaakst tegenaan lopen, zoals een beamer die hetzelfde toont als de laptop, een wazig beeld of verdwenen hendels.

Met *Uitleg in de panelen tonen* zet je de grijze toelichtingen in de panelen aan of uit: handig als je de weg kent.
Zolang een venster open is, reageert de app niet op toetsen erachter. **Esc** sluit het venster.

![Het hulpvenster: de stappen van de tutorial (✓ = gedaan), de werkwijze, de sneltoetsen en oplossingen voor problemen](docs/hulp.png)

---

## De beamer aansluiten (beide modi)

1. **Sluit de beamer aan als tweede scherm.** Kies *bureaublad uitbreiden* (niet dupliceren) en gebruik de native resolutie van de beamer.
   Zet in het menu van de beamer **keystone-correctie (ook automatische), digitale zoom en overscan uit**.
   In de 3D-modus vervormen die het beeld op een manier die geen cameramodel kan beschrijven.
   In de 2D-modus doe je de correctie zelf, en dan per pixel nauwkeurig.
2. **Stel de resolutie in** (stap 1 in het paneel). Staat dit venster al op de beamer, dan neemt *Detecteer* de resolutie over.
   In Chrome/Edge kies je met *Zoek schermen* de beamer als doelscherm.
   Pas je de resolutie later aan, dan schalen de ankers en de 2D-vlakken mee.
3. **Beamer Mode:** sleep het venster naar de beamer en druk op **F**.
   Het zijpaneel verdwijnt en het beeld beslaat het scherm 1:1: elke beamerpixel is één schermpixel.
   Een klein zwevend paneel, met dezelfde twee tabs, neemt de bediening over.
   **H** verbergt dat paneel en alle controlepunten, zodat alleen het eigenlijke beeld licht geeft.
   De muiscursor verdwijnt vanzelf als je hem even niet beweegt.

---

## Hulpmiddelen bij het uitlijnen

| Hulpmiddel | Toets | Modus | Wat het doet |
|---|---|---|---|
| **◎ Scherpstelbeeld** | (knop) | beide | Een testbeeld over het hele beamerbeeld. Met de stralenpatronen en fijne lijnen stel je scherp, aan de cirkels en het raster zie je keystone en vervorming. Verder toont het de resolutie, en gekleurde, genummerde hoeken laten zien of het hele beeld op de muur valt. Zolang het zichtbaar is, kun je niets per ongeluk verschuiven; **Esc** sluit het. |
| **■ Blackout** | **B** | beide | Het hele beeld wordt zwart, bijvoorbeeld tussen twee shows of als iemand in het licht moet staan. De hendels blijven zichtbaar tot je **H** drukt. |
| **▦ Testbeeld overal** | **T** | 2D | Het uitlijnraster op elk vlak in plaats van de video of afbeelding. Zo zie je of alle vlakken goed op elkaar aansluiten. Alleen het geprojecteerde beeld verandert, niet de mapping. |
| **◉ Solo** | **S** | 2D | Alleen het geselecteerde vlak wordt geprojecteerd, de rest is zwart. Handig bij vlakken die elkaar overlappen. |
| **◼ ＋ Masker** | **M** | 2D | Een zwart vlak bovenop alle andere. Het houdt een deel van de projectie donker: een raam, een deur, een deel van het object, of licht dat ernaast valt. Je sleept de hoeken net als bij een quad. Met *Masker (zwart)* bij *3 Geselecteerd vlak* maak je van elk vlak een masker, ook van een raster. |

De knoppen staan bij *1 Beamer* (scherpstelbeeld, blackout), bij *2 Vlakken* (masker), bij *5 Weergave* (testbeeld overal, solo) en in het zwevende paneel.

![Het scherpstelbeeld over het hele beamerbeeld: stralenpatronen, fijne lijnen, cirkels, de resolutie en genummerde hoeken](docs/scherpstelbeeld.png)

![Testbeeld overal (T): elk vlak toont het uitlijnraster, het masker blijft zwart; de mapping zelf verandert niet](docs/testbeeld-overal.png)

---

## Projecten

Bovenaan het paneel staat de naam van het **project** waarin je werkt, met *✓ bewaard*. Klik op de naam voor het projectvenster.

- **Alles wordt automatisch bewaard** in het huidige project, binnen een seconde na elke wijziging.
  Een project bevat de 2D-mapping, de 3D-kalibratie, de modus waarin je het laatst werkte, een geüpload 3D-model en een **voorbeeldplaatje**.
- **＋ Nieuw project** begint met een lege mapping voor dezelfde beamer. Geef het meteen een naam (typen en Enter).
- **⧉ Opslaan als kopie** maakt een kopie en werkt daarin verder; het origineel blijft zoals het was.
- Per project in de lijst kun je **openen**, een kopie maken (⧉), downloaden als .json (⬇) en verwijderen (🗑).
- **⬇ Download .json** is een back-up, ook om het project naar een andere computer mee te nemen.
  **⇪ Importeer .json als project** opent zo'n bestand als **nieuw** project; het huidige project blijft bewaard.
- Ongedaan maken (Ctrl+Z) werkt binnen een project. Na het openen van een ander project begint de geschiedenis opnieuw, zodat je nooit per ongeluk iets uit het vorige project terughaalt.
- Video's en afbeeldingen staan één keer in de browser en zijn van alle projecten samen. Ze zitten niet in het .json-bestand (zie *Bestand opnieuw koppelen…* bij de 2D-modus).
- De projecten staan in deze browser (localStorage, 3D-modellen in IndexedDB). Een privévenster wist ze zodra je het sluit: maak dan eerst een download.

![Het projectvenster: de naam van het huidige project, nieuw, kopie, download en import, en de projecten in deze browser met een voorbeeldplaatje](docs/projecten.png)

---

## Modus 1: 2D Video Mapper & Warper

### Werkwijze

1. **Vlakken toevoegen** (stap 2):
   - **Add Quad** (N) maakt een vlak met 4 hoekpunten.
   - **Add 3x3 Grid** (G) maakt een onderverdeeld raster voor gebogen of onregelmatige oppervlakken.
   - **＋ Masker** (M) maakt een zwart vlak bovenop de rest, dat een deel van de projectie donker houdt (zie [Hulpmiddelen bij het uitlijnen](#hulpmiddelen-bij-het-uitlijnen)).

   Bovenaan de lijst staat de voorste laag; met **Bring Forward / Send Backward** wissel je de laagvolgorde.
   Verder kun je **dupliceren** (Ctrl+D), **verwijderen** (Delete), met 👁 verbergen en met 🔒 vergrendelen.
2. **Hoeken uitlijnen (corner pinning).** Sleep de hendels van het geselecteerde vlak naar de hoeken van het echte oppervlak.
   Bij een quad is 1 linksboven, 2 rechtsboven, 3 linksonder en 4 rechtsonder.
   Stel bij met de **pijltjestoetsen: 1 px per druk, 10 px met Shift**.
   - Tab en 1…9 kiezen een punt.
   - Esc selecteert het hele vlak; de pijltjes verschuiven dan alles.
   - Slepen binnen een vlak verschuift het hele vlak; Shift + slepen gaat 5× fijner.
   - Een gesleept punt springt magnetisch op punten van andere vlakken en op de hoeken van het beeld.

   Het **diagonale kruis** en de **randlijnen** helpen bij het uitlijnen. Je zet ze aan of uit bij *Weergave*.
3. **Mesh-warping** (stap 3, *Geselecteerd vlak*). Een raster heeft standaard 3 × 3 punten.
   Met *Punten / rij* en *Punten / kolom* ga je tot 12 × 12.
   - Versleep binnenste punten om het beeld over een zuil, koepel of bolle muur te buigen.
   - *Vloeiend* (Catmull-Rom) of *Lineair* bepaalt hoe het beeld tussen de punten buigt.
   - **Recht trekken** zet alle binnenste punten terug in het zuivere perspectief van de vier hoeken.
   - **Beeldvullend** legt de hoeken op de hoeken van het beamerbeeld.
4. **Beeld per vlak** (stap 3):
   - **Ingebouwde testbeelden:**
     - *Uitlijnraster*, met middenkruis, cirkel, gekleurde hoeken en de naam van het vlak;
     - *Dambord*, *Kleurbalken* en *Kleurverloop*;
     - een *Bewegend testbeeld*.

     Je kunt ook een **effen kleur** kiezen.
   - **Een eigen video of afbeelding** laad je met *⇪ Upload video / afbeelding*.
     Video's zijn `.mp4` (H.264) of `.webm` (VP8/VP9). Afbeeldingen zijn `.png` of `.jpg` (`.webp` werkt ook).
     Video's herhalen automatisch en starten zonder geluid, omdat browsers alleen stille video's vanzelf afspelen.
     Bij stap 4 *Video*:
     - pauzeer of start je **alle video's tegelijk** (ook met de spatiebalk);
     - zet je ze **synchroon terug naar het begin**;
     - zet je het **geluid** van de video op het geselecteerde vlak aan of uit.

     Staat hetzelfde bestand op meerdere vlakken, dan lopen die beeld voor beeld gelijk.
   - Per vlak stel je in: **dekking**, **zachte rand**, **spiegelen**, **draaien** in stappen van 90° en **bijsnijden**.
5. **Beamer Mode** (**F**). Het zwevende paneel heeft de belangrijkste 2D-knoppen:
   - vlak en punt kiezen;
   - per pixel verschuiven;
   - vlakken toevoegen;
   - de beeldbron kiezen;
   - de video bedienen.

   **H** verbergt het paneel, alle hendels, randlijnen, namen en de statusregel. Alleen de beelden worden dan geprojecteerd.
   Met de muis bewerk je dan niets, want je zou blind slepen. De pijltjestoetsen werken nog wel.
6. **Opslaan** (stap 6). De app bewaart elke wijziging automatisch in het huidige [project](#projecten).
   - **Sla mapping op** en **Laad mapping** gebruiken een eigen plek in de browser (localStorage), los van de 3D-kalibratie.
   - **Download project .json** bevat de 2D-mapping én de 3D-kalibratie. **Importeer .json** zet beide terug in het huidige project;
     *⇪ Importeer .json als project* in het [projectvenster](#projecten) maakt er een nieuw project van.
7. **Exporteren** (stap 7). Alles wordt in de browser gemaakt; er gaat niets naar internet.
   - **Sjabloon (.png)**: het beamerbeeld op ware grootte (bijv. 1920 × 1080 px).
     Per vlak zie je de omtrek, de naam, de **maat van de inhoud in pixels** en de hoeknummers 1–4
     (1 linksboven, 2 rechtsboven, 3 rechtsonder, 4 linksonder van het beeld).
     Zo zie je precies waar je animatie op komt, en op welke maat je haar maakt.
   - **After Effects (.zip)**: een script (`.jsx`), een map `bestanden/` met je eigen video's en afbeeldingen
     (ongewijzigd), de testbeelden, het sjabloon en het beamerbeeld, en een `LEESMIJ.txt`.
     Pak de ZIP uit en kies in After Effects *Bestand > Scripts > Scriptbestand uitvoeren…* (*File > Scripts > Run Script File…*).
     Je krijgt:
     - de compositie **Beamer 1920x1080**: die render je en speel je schermvullend af op de beamer;
     - per vlak een compositie **… - inhoud** op de maat van dat vlak. Zet je animatie daarin;
       ze komt vanzelf vervormd op de juiste plek in de beamercompositie;
     - het sjabloon als hulplaag (wordt niet gerenderd) en het beamerbeeld van de app als uitgeschakelde referentielaag.

     Een quad krijgt een **Corner Pin** die precies gelijk is aan het perspectief in de app.
     Een raster kan After Effects niet via een script nabouwen (de *Mesh Warp* is niet scriptbaar).
     Het script deelt het daarom op in cellen met elk een eigen Corner Pin, tot op ongeveer 1 px.
     Een sterk gebogen raster krijgt hooguit 300 cellen; de afwijking die dan overblijft staat in de melding en in `LEESMIJ.txt`.
     Dekking, zachte rand (masker met feather), spiegelen, draaien, bijsnijden, laagvolgorde, verborgen vlakken en herhalende video's gaan mee.
   - **Blender (.zip)**: een script (`.py`) met dezelfde map `bestanden/`.
     *Scripting > Open > Run Script* (Blender 4.2 of nieuwer) maakt de scene **PM_2D_Mapping**:
     - een orthografische camera die precies het beamerbeeld ziet (1 px = 1 mm);
     - per vlak een mesh met het beeld vervormd zoals in de app (UV-map *Beeld*, tot op 0,1 px);
     - het sjabloon als achtergrond in de cameraweergave;
     - de beeldsnelheid en lengte van de (langste) video, en kleuren die ongewijzigd blijven (view transform *Standard*).

     Gebruik de UV-map *Beeld* in je eigen materiaal of vervang de afbeelding in het materiaal *PM2D …*. Renderen geeft het beamerbeeld.

   > De **3D-export** (modus 2) laat het object al door de camera van de beamer zien: het script zet alle 3D-weergaven in Blender meteen in de cameraweergave, zodat je het model ziet zoals het geprojecteerd wordt.

> **Video's en afbeeldingen** bewaart de app in de browser zelf (IndexedDB), zodat ze na herladen terug zijn.
> Het JSON-bestand verwijst er alleen naar (naam, type, afmetingen en duur) en blijft daardoor klein.
> Op een andere computer toont het vlak dan *Media ontbreekt*.
> Kies het bestand met *Bestand opnieuw koppelen…*; daarna tonen alle vlakken die het gebruiken het weer.

![De 2D Video Mapper met vier vlakken: twee met een afbeelding (een quad en een gebogen raster) en twee met een video](docs/2d-mapper.png)

![Beamer Mode in de 2D-modus: 1:1 op de beamer, met het zwevende paneel (H verbergt alles behalve de beelden)](docs/2d-beamer-mode.png)

![Het sjabloon van dezelfde mapping: per vlak de omtrek, de naam, de maat van de inhoud en de hoeknummers 1–4, over het beamerbeeld](docs/2d-sjabloon.png)

### Sneltoetsen (2D)

| Toets | Functie |
|---|---|
| Slepen (hendel) | Hoekpunt / rasterpunt verplaatsen |
| Slepen (binnen een vlak) | Heel vlak verplaatsen |
| Shift + slepen | Fijn slepen (1/5 snelheid) |
| Pijltjestoetsen | Geselecteerd punt 1 px verschuiven (geen punt gekozen: heel vlak) |
| Shift + pijl | 10 px verschuiven |
| Tab / Shift+Tab | Volgend / vorig punt |
| 1 … 9 | Punt kiezen op nummer |
| PageDown / PageUp | Volgend / vorig vlak |
| Esc | Puntselectie opheffen (heel vlak); nog een keer: niets geselecteerd. Sluit ook het scherpstelbeeld of een venster |
| N / G / M | Nieuwe quad / nieuw 3×3-raster / nieuw masker |
| Ctrl+D | Vlak dupliceren |
| Delete / Backspace | Vlak verwijderen |
| Spatie | Alle video's afspelen / pauzeren |
| T | Testbeeld op alle vlakken aan/uit |
| S | Solo: alleen het geselecteerde vlak projecteren |
| B | Blackout: het hele beeld zwart |
| **H** | Interface en hendels verbergen / tonen (de muis speelt dan mee met interactieve inhoud) |
| **I** | Speelmodus aan/uit: met muis of aanraakscherm spelen in plaats van vlakken verslepen (Esc = uit) |
| **F** | Fullscreen (Beamer Mode) aan/uit |
| ? / F1 | Hulpvenster: tutorial-stappen, sneltoetsen, problemen oplossen |
| Ctrl+Z / Ctrl+Shift+Z | Ongedaan maken / opnieuw |
| Ctrl+S | Mapping opslaan (localStorage) |

---

## Interactieve inhoud (effecten, spelletjes, leren, muziek en eigen code)

Een vlak kan ook beeld tonen dat **reageert op mensen**: wie erover loopt, zwaait of het aanraakt, laat het water rimpelen of een ballon knallen.
De inhoud wordt net als een video op het vlak gespannen, dus ook op een gebogen raster of een scheve vloer.

1. Selecteer een vlak en kies bij **Beeld** iets uit *Interactief — Effecten*, *Spelletjes*, *Leren & quiz*, *Muziek* of *Eigen code*.
2. Pas de instellingen aan met de schuifjes die eronder verschijnen (kleur, aantal, speeltijd…).
3. Vink bij **Reageert op** aan waarop dit vlak reageert. Dat kies je **per vlak**: de vloer kan op de webcam reageren en de muur ernaast op geluid.
4. Zet een camera aan, dan opent het venster **Sensoren instellen** vanzelf. Klik **✨ Hoeken automatisch zoeken**: de app projecteert even wit en zwart en zoekt zo het beamerbeeld in het camerabeeld. Gekleurd in het voorbeeld = hier ziet de camera iemand.
5. Zelf proberen met de muis: **🎮 Speelmodus** (**I**), of verberg alles met **H**.

| Inhoud | Soort | Wat er gebeurt |
|---|---|---|
| 💧 Waterrimpels | effect | Een waterplas; beweging en aanraking maken golven. |
| 🍂 Bladeren | effect | Herfstbladeren, bloesem of confetti waaien opzij als iemand erdoor loopt. |
| 🐟 Vissenvijver | effect | Vissen zwemmen rustig rond en schieten weg als iemand dichtbij komt. |
| ✨ Sterrenstof | effect | Een sterrenhemel; waar iemand beweegt verschijnt glinsterend stof (glinstert mee met geluid). |
| 🎈 Ballonnen knallen | spel | Ballonnen zweven omhoog; tik, spring of zwaai erop. Rondes met tijd en score. |
| 🪲 Vuurvliegjes vangen | spel | Lichtjes in een donkere wei; vang ze door ze aan te raken of erop te gaan staan. |
| ❓ Quiz | leren | Een vraag met grote antwoordvakken. Kies door aan te raken of even op een vak te gaan staan (een balk loopt vol). Optellen, tafels, kleuren, beginletters of eigen vragen. |
| 🔍 Zoek en raak aan | leren | Cijfers, letters, vormen of dieren zweven rond; bovenaan staat welke je moet zoeken. |
| 📊 Equalizer | muziek | Balken, spiegelbalken of een ring die meebewegen met de muziek. |
| 💥 Lichtpuls | muziek | Kleurige ringen op elke tel en waar iemand het vlak aanraakt. |
| 〰️ Klankgolf | muziek | De golfvorm van het geluid als lichtende lijnen; wie erin staat, tilt de golf op. |
| ✎ Eigen schets (p5.js) | code | Je eigen p5.js-code, gemaakt in de ingebouwde code-editor. |

**Invoer**

| Invoer | Hoe | Instellen |
|---|---|---|
| 🖱 Muis / aanraakscherm | Klik of tik op het beeld, in de speelmodus (I) of met verborgen bediening (H). | — |
| 📷 Webcam | *Beweging* (aanbevolen) of *Aanwezigheid* (ten opzichte van een vastgelegd leeg beeld). | Hoeken (automatisch of slepen), gevoeligheid. |
| 📡 Dieptecamera | Kinect v1/v2, Azure Kinect, Intel RealSense, OpenNI-camera's, via het hulpprogramma hieronder. Telt wat boven de lege vloer of muur uitsteekt. | Hoeken, lege vloer meten, hoogteband (mm). |
| 🎤 Geluid | Volume, lage tonen en tellen (een duidelijke bas of klap). Effecten maken op elke tel een rimpel of glinstering. | Gevoeligheid. |

![Interactieve inhoud: Ballonnen knallen op een vlak, met de instellingen en de keuze van de invoer](docs/interactief-paneel.png)

![Sensoren instellen: de hoeken van het beamerbeeld zijn automatisch gevonden in het camerabeeld](docs/sensoren-webcam-hoeken.png)

**Dieptecamera: het hulpprogramma.** Een browser kan een dieptecamera niet zelf uitlezen. `tools/depth-bridge/depth_bridge.py` doet dat en stuurt de dieptebeelden naar de app (`ws://127.0.0.1:8765`, alleen op deze computer):

```
pip install pyrealsense2          (of pyk4a, pylibfreenect2, freenect, primesense — zie LEESMIJ.md daar)
python tools/depth-bridge/depth_bridge.py
python tools/depth-bridge/depth_bridge.py --camera simulate     (zonder camera proberen)
```

![Dieptecamera (gesimuleerd): wat boven de vloer uitsteekt kleurt oranje](docs/sensoren-diepte.png)

### Quiz met eigen vragen

Kies bij *Vragen* de optie **Eigen vragen** en typ in het tekstvak één vraag per regel:

```
Hoeveel poten heeft een spin? | 8 | 6 | 4
Wat is de hoofdstad van België? | Brussel | Antwerpen | Gent
```

Het **eerste** antwoord na de vraag is het juiste; de app schudt de antwoorden bij het tonen (2 tot 4 antwoorden per vraag).
Met *Blijven staan om te kiezen* stel je in hoe lang iemand op een vak moet staan (webcam of dieptecamera). Na de ronde volgt een uitslag, daarna begint een nieuwe ronde.

![Quiz met eigen vragen op een vlak](docs/quiz.png)

### Muziek

De muziekinhoud zet bij het kiezen vanzelf **Geluid** aan bij *Reageert op*. Zonder microfoon speelt een rustige demo-beat (uit te zetten met *Demo zonder microfoon*), zodat je het effect ook zonder geluid kunt instellen.

![Equalizer op een vlak, met de microfoon](docs/muziek-equalizer.png)

### Eigen code met p5.js

Kies *Eigen schets (p5.js)* en klik **✎ Code bewerken**. De editor toont je code met regelnummers en een live voorbeeld; klik of sleep in het voorbeeld om aan te raken.

- **Voorbeelden** om mee te beginnen: *Lege schets*, *Bellen bij aanraking*, *Volg de bezoekers* en *Muziekbalken*.
- De code wordt **na een korte pauze in het typen** uitgevoerd, of met **Ctrl+Enter** / **▶ Uitvoeren**. Een fout verschijnt met het **regelnummer** (rood in de kantlijn).
- Schetsen worden in het project bewaard. Eén schets kan op meerdere vlakken staan; met *Op geselecteerd vlak zetten* kies je waar.
- Het canvas is altijd zo groot als het vlak (`windowWidth` × `windowHeight`).

Naast alle gewone p5.js-functies heeft een schets deze extra's:

| Naam | Betekenis |
|---|---|
| `function tapped(x, y)` | Iemand raakt het vlak aan of stapt erop (muis, webcam, dieptecamera). |
| `activityAt(x, y)` | 0…1: hoe druk het op die plek is. |
| `taps` | De nieuwe aanrakingen van dit beeld, `[{x, y}]`. |
| `soundLevel`, `soundBass` | 0…1: volume en lage tonen. |
| `beat` | `true` op een tel. |
| `bands`, `wave` | 16 frequentiebanden (0…1, laag → hoog) en 128 golfwaarden (−1…1). |
| `mouseX`, `mouseY`, `mouseIsPressed` | De muis of een vinger op het beamerbeeld (speelmodus). |

```js
// Bellen bij aanraking
let bellen = [];
function setup() { createCanvas(windowWidth, windowHeight); noStroke(); }
function tapped(x, y) { bellen.push({ x, y, r: 40 }); }
function draw() {
  background(10, 20, 40);
  for (const b of bellen) { b.r *= 0.98; circle(b.x, b.y, b.r * 2); }
  bellen = bellen.filter((b) => b.r > 2);
}
```

De schets draait **afgeschermd** (in een apart, beveiligd kader): de code kan niet bij je projecten, bestanden of de rest van de app.

![De p5.js-code-editor met voorbeeld](docs/p5-editor.png)

![Een fout wordt getoond met het regelnummer](docs/p5-editor-fout.png)

Goed om te weten:

- Camera en microfoon werken alleen als de app via `http://127.0.0.1:8080` (of https) geopend is; de browser vraagt één keer om toestemming.
- Een gewone webcam ziet ook het geprojecteerde licht. Reageert het beeld op zichzelf, zet de gevoeligheid lager of hang de camera zo dat hij vooral de mensen ziet. Een dieptecamera heeft daar geen last van.
- Interactieve inhoud speelt alleen live in de app. In de After Effects- en Blender-export staat op zo'n vlak een stilstaand naambord.
- Alle instellingen (ook de sensorhoeken) worden in het project bewaard.

---

## Modus 2: 3D Blender Calibrator

![De 3D-modus met een gekalibreerde doos: 7 ankers, RMS-fout 0,20 px](docs/kalibratie-venster.png)

### Werkwijze

1. **Kies de tab *3D Blender Calibrator*** en stel de beamer in zoals hierboven.
2. **Geef het object op** (stap 2):
   - Voor een doos of balk meet je Breedte X, Hoogte Y en Diepte Z in cm. De doos staat op de grond met het midden van de onderkant in (0,0,0), en de voorkant wijst naar +Z.
   - Of upload een eigen `.obj`, `.glb` of `.gltf` (met ingebedde data). Kies de juiste eenheid (m/cm/mm/inch/ft) en boven-as (Y-up of Z-up).
     De app stelt 8 hoekpunten voor als ankers; met **Ankers kiezen (P)** klik je extra hoekpunten aan.
     Je kunt ook een los 3D-punt (X, Y, Z) als anker toevoegen.
3. **Zet Beamer Mode aan (F).** Met het zwevende paneel verborgen (H) geven alleen de lijnen licht.
4. **Plaats de ankers** (stap 3). Sleep elk genummerd anker naar de bijbehorende echte hoek van het object.
   Stel bij met de **pijltjestoetsen: 1 px per druk**, of 10 px met Shift. Shift + slepen beweegt 5× fijner.
   - Hoeken die de beamer niet ziet, verberg je met ⊘ in de ankerlijst.
   - Met **4 of 5 ankers** berekent de app positie en rotatie (pose), met een aangenomen brandpunt.
   - Met **6 of meer ankers op minstens twee vlakken** (dus niet allemaal in één vlak) berekent de app ook brandpunt/FOV en lens shift.

   Het wireframe beweegt realtime mee terwijl je sleept. Een rood lijntje toont de resterende afwijking van een anker.
   In Beamer Mode licht elk kruisje precies één pixelrij en -kolom van de beamer op.
5. **Controleer het resultaat** (stap 4):
   - Een RMS-fout onder ±1 px is uitstekend.
   - Zet ter controle *Weergave ▸ Vlakken ▸ Wit — object verlichten* aan: het object moet dan precies tot aan de randen verlicht zijn.
6. **Sla op** (stap 6):
   - **Sla kalibratie op (JSON)** bewaart de kalibratie in de browser (localStorage); **Laad kalibratie** haalt hem terug.
   - Daarnaast bewaart de app elke wijziging automatisch in het huidige [project](#projecten), dus herladen is veilig.
   - Met *Download .json* en *Importeer .json* neem je het project mee naar een andere computer.
     Het bestand bevat de kalibratie, een geüpload 3D-model en ook de 2D-mapping.
7. **Exporteer naar Blender (.py)**. Open het script in Blender via *Scripting ▸ Open ▸ Run Script* (Alt+P), of start `blender --python projection_mapping_….py`.

### Wat het Blender-script doet (Blender 4.x en 5.x)

- Het maakt de collectie **`ProjectionMapping_Setup`**, of maakt die leeg en vult hem opnieuw.
  Andere objecten in je scène blijven staan, tenzij je *Scène volledig opschonen* aanvinkt.
- Het zet het object **op ware grootte in (0, 0, 0)** (1 Blender-unit = 1 meter) en schakelt de scène naar metrische eenheden met schaal 1,0.
- Het maakt de camera **`PM_Beamer`** met de beamer-resolutie, sensorbreedte (standaard 36 mm), focal length (mm) en **Shift X/Y** (lens shift).
- Het zet de camera op de berekende positie en rotatie, omgezet van OpenCV naar Blenders Z-up-stelsel.
- Het maakt hem de **actieve scène-camera** en zet alle 3D-viewports in **Camera View**.
- Het **controleert zichzelf**: alle ankers worden met Blenders eigen cameraberekening geprojecteerd en de afwijking verschijnt in de systeemconsole (verwacht: kleiner dan 0,001 px).

Je kunt het script vaker uitvoeren; er ontstaan geen dubbele objecten. Daarna render je vanuit `PM_Beamer` op de beamer-resolutie.
Speel je dat beeld fullscreen af via de beamer, dan valt het precies op het object.

### Sneltoetsen (3D)

| Toets | Functie |
|---|---|
| Pijltjestoetsen | Geselecteerd anker 1 px verschuiven |
| Shift + pijl | 10 px verschuiven |
| Tab / Shift+Tab | Volgend / vorig anker |
| 1 … 9 | Anker kiezen op nummer |
| Enter | Voorspelde positie als plaatsing accepteren |
| Delete / Backspace / rechtermuisklik | Anker loslaten |
| Dubbelklik | Niet-geplaatst anker op de voorspelde positie vastzetten |
| Shift + slepen | Fijn slepen (1/5 snelheid) |
| **H** | Interface en ankers verbergen / tonen |
| **F** | Fullscreen (Beamer Mode) aan/uit |
| B | Blackout: het hele beeld zwart |
| ? / F1 | Hulpvenster: tutorial-stappen, sneltoetsen, problemen oplossen |
| V | Camera vrij bewegen (grove uitlijning: slepen = draaien, Shift/rechts-slepen = schuiven, scrollen = zoomen) |
| P | Ankers kiezen op een eigen model |
| R | Kalibratie nu berekenen |
| Ctrl+Z / Ctrl+Shift+Z | Ongedaan maken / opnieuw |
| Ctrl+S | Kalibratie opslaan (localStorage) |
| Esc | Selectie of modus opheffen; sluit ook het scherpstelbeeld of een venster |

![Beamer Mode in de 3D-modus: alleen lijnen op zwart, met het zwevende paneel (H verbergt het)](docs/beamer-mode.png)

---

## Tips

### 2D-mapping

- **Begin met het *Uitlijnraster*.** Aan de cirkel en de rechte lijnen zie je meteen of het perspectief klopt.
  De gekleurde hoeken tonen hoe het beeld gedraaid staat.
- **Eerst grof, dan fijn.** Zet de hoeken met de muis ongeveer goed in het venster op je laptop.
  Werk ze daarna in Beamer Mode per pixel af met de pijltjestoetsen, met de interface verborgen (H).
- **Een quad is exact voor elk vlak oppervlak.** Een muur, paneel of scherm heeft dus genoeg aan vier punten.
  Gebruik een raster alleen waar het oppervlak echt buigt, en dan met zo weinig punten als nodig.
- **Video's synchroon:** clips van gelijke lengte blijven gelijk lopen. Lopen ze na pauzeren of wisselen uit elkaar, gebruik dan *Synchroon herstarten*.
- **Animatie maken in After Effects of Blender?** Lijn eerst alles uit met testbeelden en exporteer dan.
  Maak je animatie op de maat die het sjabloon per vlak noemt; dan wordt ze niet geschaald.
  Na een nieuwe uitlijning exporteer je opnieuw: je animaties zet je terug in de nieuwe *… - inhoud*-composities.

### 3D-kalibratie

- **Spreid de ankers** over het hele beeld en over verschillende vlakken (voorkant, zijkant, bovenkant).
  Hoe meer diepteverschil tussen de ankers, hoe betrouwbaarder het brandpunt.
- **Meet het object nauwkeurig.** Een maatfout van 1 cm geeft een even grote fout in de kalibratie.
- **Lens shift:** de meeste beamers projecteren met een vaste verticale offset, en dat is de standaard (*Verticaal*).
  Heeft je beamer ook horizontale lens shift, kies dan *Horizontaal + verticaal*.
- **Ken je de throw ratio** (bijvoorbeeld 1,50 : 1 uit de specificaties, bij de gebruikte zoomstand)?
  Kies dan *Brandpunt ▸ Vast*. Met 4 tot 5 ankers krijg je dan al een stabiel resultaat.
- Verander de **zoom- en focusring** van de beamer niet meer na het kalibreren: daarmee verandert de FOV.
- Met **Camera vrij (V)** lijn je het wireframe eerst grof uit met de muis. Daarna plaats je de ankers, en die vallen dan al bijna goed.

## Problemen oplossen

| Probleem | Oplossing |
|---|---|
| Video speelt niet ("codec wordt niet ondersteund") | Gebruik MP4 met H.264 of WebM met VP8/VP9. HEVC/H.265 en ProRes speelt een browser meestal niet af. |
| Een vlak toont *Media ontbreekt* | Het bestand staat niet in deze browser (andere computer, of de browsergegevens zijn gewist). Kies het opnieuw met *Bestand opnieuw koppelen…*. |
| ⚠ *hoeken niet convex* | Twee hoeken zijn gekruist of één hoek ligt binnen de andere drie. Zo'n vorm kan geen perspectief van een rechthoek zijn; zet de hoeken in de juiste volgorde (1 linksboven, 2 rechtsboven, 3 linksonder, 4 rechtsonder). |
| Geen geluid | Browsers starten video's altijd zonder geluid. Selecteer het vlak en klik bij stap 4 op *Geluid*. |
| "OpenCV.js laden…" blijft staan of geeft een fout | Gebruik `dist/projection-mapping-calibrator.html`: daarin zit OpenCV.js en die heeft geen internet nodig. |
| Fullscreen opent op het verkeerde scherm | Sleep het venster eerst naar de beamer, of gebruik *Zoek schermen* (Chrome/Edge). |
| Melding "Dit scherm is … px" | De ingestelde beamer-resolutie klopt niet met het scherm. Klik op *Overnemen*. |
| Hoge RMS-fout (3D) | Een anker staat op de verkeerde hoek (controleer de nummers), de maten kloppen niet, de keystone-correctie staat aan, of de resolutie is fout. |
| Lijnen schuiven overal een paar pixels op | Zet overscan of "beeldformaat aanpassen" in de beamer uit, en gebruik de native resolutie. |
| Geen hendels of ankers, of de muis doet niets | Waarschijnlijk is alles verborgen: druk **H**. Staat het scherpstelbeeld nog aan, sluit het dan met **Esc**. Een vergrendeld vlak (🔒) ontgrendel je in de lijst. |
| Het beeld is helemaal zwart | Blackout staat aan (■): druk **B**. In de 2D-modus kan ook *Solo* (**S**) aanstaan. |
| Het tutorial-kaartje zit in de weg | Sleep het aan de titelbalk, maak het klein met **–**, of zet de tutorial uit met 🎓. |
| Een project is verdwenen | Projecten staan in de browser. In een privévenster, of na het wissen van de browsergegevens, zijn ze weg. Zet je back-up terug met *⇪ Importeer .json als project*. |

---

## Techniek

### 2D-warping (modus 1)

- **Homografie.** Per vlak berekent de app de 3×3-homografie *H* die het eenheidsvierkant (het beeld) op de vier hoekpunten afbeeldt.
- **Geen knik langs de diagonaal.** De vertices van het WebGL-mesh krijgen homogene coördinaten (X·w, Y·w, w) als clip-positie.
  De perspectief-correcte interpolatie van de GPU reproduceert dan exact de homografie, ook binnen één driehoek.
  Gewone texture-mapping interpoleert per driehoek affien en geeft daardoor een knik langs de diagonaal.
- **Mesh-warping.**
  1. Elk rasterpunt *P* gaat via *H⁻¹* terug naar het eenheidsvierkant.
  2. Die voorbeelden worden met een Catmull-Rom-spline (of bilineair) geïnterpoleerd tot een veld *g(u, v)*.
  3. Het vlak is dan *S(u, v) = H(g(u, v))*.

  Een raster waarvan de punten in het perspectief van de hoeken liggen, is daardoor exact de homografie: extra punten buigen het beeld niet.
- **Niet-convexe hoeken** kunnen niet het perspectief van een rechthoek zijn.
  Dan valt de app terug op vlakke interpolatie en markeert het vlak.
- **Kleuren** gaan ongewijzigd naar de beamer (geen kleurconversie), op een puur zwarte achtergrond.
- **Video.**
  - Er is één `<video>`-element per bestand, gedeeld door alle vlakken die het tonen.
  - Afspelen en pauzeren gelden voor alle video's tegelijk.
  - In de 3D-modus pauzeren alle video's.
  - Er wordt alleen opnieuw getekend als er iets verandert of beweegt.
- **Export (sjabloon, After Effects, Blender).**
  - Spiegelen, draaien en bijsnijden zijn één matrix van vlak naar beeld.
    Die wordt in After Effects de transformatie van de beeldlaag en in Blender de UV-map *Beeld*.
  - **After Effects:** een Corner Pin is een homografie en geeft een quad dus exact weer.
    Een raster wordt in rijen en kolommen opgedeeld tot elke cel binnen de tolerantie blijft;
    doordat de deling over hele rijen en kolommen loopt, sluiten de cellen naadloos aan (overvloeimodus *Alpha toevoegen*).
    Het script is gewoon ExtendScript (ES3, alleen ASCII) en werkt dus ook in oudere versies.
  - **Blender:** het mesh volgt de vervorming tot op 0,1 px. Blender mengt lineair, de browser in beeldwaarden;
    daarom wordt de alfa (dekking, zachte rand) gecorrigeerd (alfa^2,2). Een zachte rand of een half doorzichtig vlak
    op zwart ziet er dan net zo uit als in de browser; valt zo'n vlak over een ander vlak, dan kan de overgang iets afwijken.
    Het script mag vaker draaien: het bouwt zijn eigen scene opnieuw op.
  - De ZIP-bestanden worden in de browser gemaakt (zonder compressie; video's en PNG's zijn al gecomprimeerd).

### Coördinatenstelsels (3D)

| Stelsel | Conventie |
|---|---|
| App (Three.js / glTF) | rechtshandig, **Y omhoog**, meters; voorkant van de doos naar +Z |
| Blender | rechtshandig, **Z omhoog**, meters |
| OpenCV-camera | x rechts, **y omlaag**, **z vooruit** (kijkrichting) |
| Blender/Three-camera | x rechts, y omhoog, kijkt langs **−Z** |

- Wereld: `p_blender = A · p_app` met `A = [[1,0,0],[0,0,−1],[0,1,0]]`, dus (x, y, z) → (x, −z, y). Dat is dezelfde conventie als Blenders glTF-importer.
- Camera: `c_blender = F · c_opencv` met `F = diag(1, −1, −1)`.
- Bij OpenCV-pose `x_cam = R·X + t` hoort het cameracentrum `C = −Rᵀt`. Dan is `matrix_world = [A·Rᵀ·F | A·C]`.
- Lens (sensor fit *Horizontal*, sensorbreedte S, beeld W × H):
  `lens = f·S/W`, `shift_x = (W/2 − cx)/W`, `shift_y = (cy − H/2)/W`. Blender schaalt beide shifts met de beeldbreedte.

### Kalibratie-engine (3D)

- **Model:** pinhole met vierkante pixels (fx = fy) en zonder lensvervorming, wat voor beamers ruim voldoende is.
  De onbekenden zijn de pose (6), het brandpunt en het hoofdpunt (cy, of cx en cy): samen de lens shift.
- **Startwaarden:**
  - DLT, bij 6 of meer niet-coplanaire punten;
  - een *sweep* over throw ratios 0,3–8, met voor elke waarde de pose uit **`cv.solvePnP`** (SQPNP/EPNP, verfijnd met ITERATIVE);
  - een warme start vanaf de vorige oplossing.
- **Verfijning:** gezamenlijke Levenberg–Marquardt over pose en intrinsieke parameters, met een analytische Jacobiaan.
- **Eindpose:** **`cv.solvePnP`** met de gekozen methode (ITERATIVE, EPNP of SQPNP); de herprojectiefouten komen uit **`cv.projectPoints`**.
- **Waarom niet `cv.calibrateCamera`?**
  Beamers projecteren met een grote lens shift, waardoor het hoofdpunt vaak *buiten* het beeld ligt (cy ≥ H).
  `calibrateCamera` weigert dat ("Principal point must be within the image") en heeft bovendien meerdere opnames nodig.
- **Kwaliteit:** de app geeft een standaardafwijking (σ) van het brandpunt uit de covariantie.
  Je krijgt een waarschuwing bij coplanaire ankers, te weinig ankers, een grote fout, een onzeker brandpunt of een extreme lens shift.
- **Snelheid:** tijdens het slepen draait per frame een snelle, warm gestarte oplossing (± 0,2 ms).
  Na het loslaten volgt een volledige multi-start oplossing (± 10–40 ms).
- **Weergave:** de Three.js-camera krijgt een off-axis projectiematrix die rechtstreeks uit K = [[f,0,cx],[0,f,cy],[0,0,1]] wordt opgebouwd.
  Daardoor valt elk 3D-punt op exact dezelfde pixel als bij OpenCV (getest tot 10⁻⁶ px).

### Projectstructuur

```
projection-mapping/
├── index.html, css/app.css        interface (donker; projectievlak puur zwart), tabs per modus
├── src/
│   ├── main.js                    opstart: koppelt alle onderdelen, frame-loop, autosave
│   ├── help/                      begeleiding
│   │   ├── tutorial.js            de stappen van beide tutorials: tekst, controle, ring, knoppen; de toestand
│   │   └── helpContent.js         teksten van het hulpvenster (werkwijze, problemen, sneltoetsen)
│   ├── mapper/                    2D video mapper (modus 1)
│   │   ├── homography.js          homografie eenheidsvierkant ↔ vierhoek, convexiteit
│   │   ├── warp.js                vorm van een vlak: perspectief + mesh-warp, GPU-mesh met w
│   │   ├── surfaces.js            2D-document: vlakken, lagen, maskers, media, validatie
│   │   ├── aids.js                testbeeld overal en solo: wat geprojecteerd wordt, zonder de mapping te wijzigen
│   │   ├── patterns.js            ingebouwde testbeelden
│   │   ├── mediaLibrary.js        video's/afbeeldingen: laden, loop, mute, synchroon afspelen
│   │   ├── pictureTransform.js    spiegelen/draaien/bijsnijden als matrix (app, After Effects, Blender)
│   │   ├── exportGeometry.js      inhoudsmaat, Corner Pin-cellen, mesh voor Blender
│   │   └── templateImage.js       het sjabloon (omtrek, naam, maat, hoeknummers)
│   ├── interactive/               interactieve inhoud
│   │   ├── catalog.js, apps/      effecten, spelletjes, quiz, zoeken, muziek en de p5.js-app
│   │   ├── quizData.js            vragensets en eigen vragen
│   │   ├── sketches.js, sketchHost.js   p5.js-schetsen in het project; afgeschermd uitvoeren in een sandbox-kader
│   │   ├── engine.js              draait de inhoud per vlak; verzamelt muis, camera, diepte en geluid
│   │   ├── mapping.js             inhoud ⇄ vlak ⇄ beamer ⇄ sensor, activiteitsraster, hoeken automatisch vinden
│   │   ├── params.js, sensorsModel.js   instellingen en hun controle
│   │   └── sensors/               webcam, microfoon, dieptecamera (WebSocket) en hun beeldverwerking
│   ├── calibration/               3D: OpenCV-wiskunde
│   │   ├── opencvLoader.js        betrouwbaar laden (inline → vendor → CDN) met voortgang
│   │   ├── opencvBridge.js        cv.solvePnP / cv.projectPoints / cv.Rodrigues
│   │   ├── solver.js              kalibratie-engine (DLT, sweep, Levenberg–Marquardt)
│   │   ├── calibrationService.js  realtime oplossen terwijl je sleept
│   │   └── pinhole.js, dlt.js, rotation.js, linalg.js, cameraNav.js
│   ├── render/                    Three.js / canvas
│   │   ├── mapperRenderer.js      2D: vlakken in WebGL met echt perspectief
│   │   ├── mapperOverlay.js       2D: hendels, randlijnen, diagonaal kruis, statusregel
│   │   ├── sceneRenderer.js       3D: wireframe, verborgen lijnen, vlakken
│   │   ├── calibratedCamera.js    3D: camera rechtstreeks uit OpenCV K, R, t
│   │   ├── overlay.js             3D: ankers, kruisjes op pixelniveau, statusregel
│   │   └── focusChart.js          het scherpstelbeeld
│   ├── export/                    Blender en After Effects
│   │   ├── blenderExport.js       3D: generator van het Python-script
│   │   ├── cameraConversion.js    3D: OpenCV → Blender (Z-up, lens, shift)
│   │   ├── mapperExportPlan.js    2D: wat er geëxporteerd wordt (bestanden, vlakken, lengte)
│   │   ├── afterEffectsExport.js  2D: generator van het After Effects-script (.jsx)
│   │   ├── blenderMapperExport.js 2D: generator van het Blender-script (.py)
│   │   └── zip.js                 ZIP-bestanden maken in de browser
│   ├── model/                     doos, OBJ/GLB laden, IndexedDB-opslag van het model
│   ├── storage/                   persistence.js (localStorage, autosave, JSON), projects.js (projecten), mediaStore.js (IndexedDB)
│   ├── core/                      state (undo/redo), standaardwaarden, ankers
│   └── ui/                        modus-tabs, zijpaneel, zwevend paneel, muis/toetsen, Beamer Mode, export,
│                                  tutorial en hulp (helpUi.js), hulpmiddelen (aidsUi.js), projecten (projectsUi.js)
├── vendor/                        Three.js r187, OpenCV.js 4.12.0 en p5.js 1.11.13 (offline)
├── dist/                          standalone build (één HTML-bestand)
├── tools/depth-bridge/            depth_bridge.py: dieptecamera → app (Python, alleen standaardbibliotheek)
├── scripts/                       serve.mjs (webserver), build-standalone.mjs
└── tests/                         unit-, browser- en Blender-tests
```

### Tests

| Commando | Wat er getest wordt |
|---|---|
| `npm test` | **Solver:** exacte terugwinning van een bekende beamer (alle lens-shift-standen), ruis, hoofdpunt buiten het beeld, pose-only, coplanair, vast brandpunt, EPNP/SQPNP, overeenstemming met `cv.calibrateCameraExtended`. **Projectie:** Three.js-projectie = OpenCV-projectie. **Modellen:** OBJ/GLB laden. **2D-warping:** homografie, quad = exacte homografie met homogene GPU-vertices, raster zonder buiging = homografie, mesh-warp door elk rasterpunt, terugval bij niet-convexe hoeken, recht trekken, het 2D-document. **Export (2D):** spiegelen/draaien/bijsnijden als matrix, Corner Pin-cellen binnen de tolerantie en zonder naden, het Blender-mesh binnen 0,1 px, ZIP-bestanden (gecontroleerd met Python `zipfile`), het After Effects-script als ES3/ASCII in een nagebootste After Effects zonder ES5-functies (elk vlak op dezelfde pixels als in de app, beeld, masker, geluid, ontbrekende bestanden), het Blender-script. **Tutorial en hulp:** de stappen en teksten van beide tutorials, de onthouden toestand, stappen die zichzelf afvinken en daarna overgeslagen worden, de ring op de volgende hoek of op het volgende (zelf gekozen) anker. **Hulpmiddelen:** maskers (zwart en bovenop, ook na het laden), testbeeld overal en solo zonder dat het document verandert. **Projecten:** aanmaken, bewaren, openen, hernoemen, kopiëren en verwijderen; media van alle projecten blijven bewaard; kapotte gegevens, een volle opslag, en geen ongedaan maken terug in een ander project. **Interactief:** instellingen per app, het model (opslaan en laden), het omgekeerde van de warp (muisklik → plek op het vlak), de koppeling activiteit ↔ camerapixel, het automatisch vinden van de hoeken, de engine met muis-, camera- en geluidsinvoer, elk effect en spel 20 s met invoer, ballon knallen en rondes, vuurvliegje vangen, beeldverwerking van camera, diepte en geluid, en het hulpprogramma `depth_bridge.py` (gesimuleerd) via een echte WebSocket. **Interactief deel 2:** frequentiebanden en golfvorm uit de microfoon, de demo-beat, alle muziekinhoud; de quiz (elke vragenset geeft het juiste antwoord, eigen vragen, kiezen door aan te raken of te blijven staan, uitslag en nieuwe ronde); zoek en raak aan; p5.js-schetsen in het project, veilig ingebedde code met het juiste regelnummer, de p5-app met en zonder browser. |
| `npm run test:e2e` | Vijf tests in een **echte browser** (Playwright/Chromium), precies zoals een gebruiker. **3D:** ankers met de muis slepen en met pijltjestoetsen bijstellen, de kalibratie vergelijken met de bekende waarheid, `.py`-export, opslaan/laden, autosave na herladen, JSON-bestanden, Beamer Mode (1:1-beeld, 1-pixel-kruisjes, H laat geen enkel anker zien), OBJ-upload. **2D:** hoeken slepen en met pijltjes afmaken; een pixelcontrole dat het geprojecteerde beeld de exacte homografie volgt, ook op plekken waar affiene mapping een andere kleur zou geven; raster buigen en recht trekken; laagvolgorde gecontroleerd in de pixels; twee WebM-video's (loop, zonder geluid, alles pauzeren/afspelen, synchroon herstarten, geluid per video, pauze in de 3D-modus); Beamer Mode met H (overlay volledig leeg, muis bewerkt niets, pijltjes wel); **export**: het sjabloon (beamerbeeld, omtrek en hoeknummers op de juiste pixels, labels die elkaar niet bedekken) en de After Effects- en Blender-ZIP (media byte voor byte, sjabloon, beamerbeeld); het echte `.jsx` draait in de nagebootste After Effects en moet elk vlak op de plek van de app zetten; met `BLENDER_PYTHONS` rendert Blender de ZIP en moet het beeld gelijk zijn aan dat van de browser; opslaan/laden, project-JSON, herladen met media uit IndexedDB. **Tutorial en hulp:** het welkomstvenster; de hele 2D-tutorial zoals een gebruiker hem doorloopt. Elke stap moet herkend worden en het kaartje moet vanzelf verder gaan; de ring moet op de hendel staan die je moet slepen, en het kaartje mag die nooit bedekken. Verder: het scherpstelbeeld in de pixels (en niets te bewerken zolang het zichtbaar is); een masker moet zwart zijn in de geprojecteerde pixels; tutorial aan/uit, klein maken en het hulpvenster; blackout, testbeeld overal en solo in de pixels, zonder dat de mapping verandert; projecten (nieuw, openen, kopie, verwijderen, download en import, voorbeeldplaatje, herladen); de 3D-tutorial met zes ankers, tot en met de Blender-export. **Interactief:** inhoud kiezen, instellingen en ongedaan maken; de speelmodus (sterrenstof precies waar je klikt, het vlak beweegt niet); een nagebootste webcam: de hoeken automatisch vinden en een bewegende persoon op de juiste plek van het vlak; de microfoon; de dieptecamera via `depth_bridge.py --camera simulate`; herladen. **p5.js, quiz en muziek:** een schets die rood vult maakt het vlak rood (in het sandbox-kader); syntax- en uitvoerfouten met het juiste regelnummer; `tapped(x, y)` krijgt een klik op het beamerbeeld; voorbeelden, kopie, verwijderen en op een vlak zetten; de quiz scoort bij een tik op het juiste antwoord met eigen vragen; de equalizer zet de microfoon aan en de balken bewegen; schetsen blijven na herladen. **Beide:** de standalone build offline via `file://`. Vereist Playwright: `npm i -D playwright && npx playwright install chromium`. |
| `npm run test:blender` | Draait gegenereerde scripts in **echte Blender** (bpy) en controleert met Blenders eigen camerawiskunde dat elk anker op dezelfde pixel valt. **2D:** bouwt en rendert een 2D-export (perspectief met gedraaid, gespiegeld en bijgesneden beeld, gebogen raster, zachte rand, halve dekking, verborgen vlak, herhalende video) en vergelijkt het beamerbeeld met de kleuren uit de app. Stel `BLENDER_PYTHONS=/pad/naar/python-met-bpy` in, of zet `blender` in je PATH. Getest met Blender 4.5 LTS en 5.3. |
| `npm run build` | Bouwt `dist/projection-mapping-calibrator.html` opnieuw (`npm install` installeert eenmalig esbuild). |

Resultaten van de browsertests:

- **3D:** de ankers staan op hele pixels (zoals bij echt gebruik) en de bekende beamer staat op ± 2,5 m afstand.
  De app vond een RMS-fout van **0,20 px**, een brandpunt dat **0,4 %** afwijkt en een beamerpositie op **8 mm** van de werkelijkheid.
  Blender 4.5 en 5.3 reproduceren de projectie tot op **0,0003 px**.
- **2D:** een sterk scheef vlak, met een afbeelding van vier gekleurde kwadranten. Alle 29 gecontroleerde pixels tonen de kleur die de exacte homografie voorspelt.
  Bij 21 daarvan zou affiene texture-mapping een andere kleur geven, langs welke diagonaal de driehoeken ook gesplitst worden.

---

## Licenties van gebruikte bibliotheken

- [Three.js](https://threejs.org) r187: MIT (`vendor/three/LICENSE`)
- [OpenCV.js](https://opencv.org) 4.12.0: Apache 2.0 (`vendor/opencv/LICENSE`)
- [p5.js](https://p5js.org) 1.11.13: LGPL-2.1 (`vendor/p5/license.txt`), ongewijzigd meegeleverd voor eigen schetsen

De app draait volledig lokaal: er gaat geen data naar een server.
