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
De app bewaart beide automatisch, en ze gaan samen mee in het project-JSON-bestand.

![2D Video Mapper: een schuin geprojecteerd vlak met echt perspectief en een 3×3-raster waarvan het middelste punt is versleept](docs/2d-raster.png)

---

## Starten

**A. Eén bestand, werkt offline (aanbevolen op locatie)**

Dubbelklik op [`dist/projection-mapping-calibrator.html`](dist/projection-mapping-calibrator.html) (Chrome of Edge).
Alles zit in dit ene bestand van ± 11 MB: de app, Three.js en OpenCV.js. Je hebt geen internet en geen server nodig.

**B. Vanuit de broncode**

```bash
cd projection-mapping
npm start                # → http://127.0.0.1:8080
```

Hiervoor heb je alleen Node.js nodig (versie 22 of nieuwer); voor het draaien zijn geen npm-pakketten nodig.
Elke andere statische webserver werkt ook, bijvoorbeeld `python3 -m http.server 8080`.
Deze variant werkt niet via `file://`, omdat browsers ES-modules daar blokkeren.
OpenCV.js laadt eerst uit `vendor/`. Lukt dat niet, dan gebruikt de app een CDN.

De app opent in de **2D Video Mapper**. Daarna onthoudt hij de laatst gebruikte modus.

> Gebruik bij voorkeur **Chrome of Edge**. Alleen die ondersteunen *Zoek schermen*: fullscreen direct op de beamer openen terwijl het venster nog op je laptop staat.
> Firefox en Safari werken ook; daar sleep je het venster eerst zelf naar de beamer.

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

## Modus 1: 2D Video Mapper & Warper

### Werkwijze

1. **Vlakken toevoegen** (stap 2):
   - **Add Quad** (N) maakt een vlak met 4 hoekpunten.
   - **Add 3x3 Grid** (G) maakt een onderverdeeld raster voor gebogen of onregelmatige oppervlakken.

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
6. **Opslaan** (stap 6). De app bewaart elke wijziging automatisch.
   - **Sla mapping op** en **Laad mapping** gebruiken een eigen plek in de browser (localStorage), los van de 3D-kalibratie.
   - **Download project .json** bevat de 2D-mapping én de 3D-kalibratie. **Importeer .json** zet beide terug.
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
| Esc | Puntselectie opheffen (heel vlak); nog een keer: niets geselecteerd |
| N / G | Nieuwe quad / nieuw 3×3-raster |
| Ctrl+D | Vlak dupliceren |
| Delete / Backspace | Vlak verwijderen |
| Spatie | Alle video's afspelen / pauzeren |
| **H** | Interface en hendels verbergen / tonen |
| **F** | Fullscreen (Beamer Mode) aan/uit |
| Ctrl+Z / Ctrl+Shift+Z | Ongedaan maken / opnieuw |
| Ctrl+S | Mapping opslaan (localStorage) |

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
   - Daarnaast bewaart de app elke wijziging automatisch, dus herladen is veilig.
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
| V | Camera vrij bewegen (grove uitlijning: slepen = draaien, Shift/rechts-slepen = schuiven, scrollen = zoomen) |
| P | Ankers kiezen op een eigen model |
| R | Kalibratie nu berekenen |
| Ctrl+Z / Ctrl+Shift+Z | Ongedaan maken / opnieuw |
| Ctrl+S | Kalibratie opslaan (localStorage) |
| Esc | Selectie of modus opheffen |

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
│   ├── mapper/                    2D video mapper (modus 1)
│   │   ├── homography.js          homografie eenheidsvierkant ↔ vierhoek, convexiteit
│   │   ├── warp.js                vorm van een vlak: perspectief + mesh-warp, GPU-mesh met w
│   │   ├── surfaces.js            2D-document: vlakken, lagen, media, validatie
│   │   ├── patterns.js            ingebouwde testbeelden
│   │   ├── mediaLibrary.js        video's/afbeeldingen: laden, loop, mute, synchroon afspelen
│   │   ├── pictureTransform.js    spiegelen/draaien/bijsnijden als matrix (app, After Effects, Blender)
│   │   ├── exportGeometry.js      inhoudsmaat, Corner Pin-cellen, mesh voor Blender
│   │   └── templateImage.js       het sjabloon (omtrek, naam, maat, hoeknummers)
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
│   │   └── overlay.js             3D: ankers, kruisjes op pixelniveau, statusregel
│   ├── export/                    Blender en After Effects
│   │   ├── blenderExport.js       3D: generator van het Python-script
│   │   ├── cameraConversion.js    3D: OpenCV → Blender (Z-up, lens, shift)
│   │   ├── mapperExportPlan.js    2D: wat er geëxporteerd wordt (bestanden, vlakken, lengte)
│   │   ├── afterEffectsExport.js  2D: generator van het After Effects-script (.jsx)
│   │   ├── blenderMapperExport.js 2D: generator van het Blender-script (.py)
│   │   └── zip.js                 ZIP-bestanden maken in de browser
│   ├── model/                     doos, OBJ/GLB laden, IndexedDB-opslag van het model
│   ├── storage/                   persistence.js (localStorage, autosave, JSON), mediaStore.js (IndexedDB)
│   ├── core/                      state (undo/redo), standaardwaarden, ankers
│   └── ui/                        modus-tabs, zijpaneel, zwevend paneel, muis/toetsen, Beamer Mode, export
├── vendor/                        Three.js r187 en OpenCV.js 4.12.0 (offline)
├── dist/                          standalone build (één HTML-bestand)
├── scripts/                       serve.mjs (webserver), build-standalone.mjs
└── tests/                         unit-, browser- en Blender-tests
```

### Tests

| Commando | Wat er getest wordt |
|---|---|
| `npm test` | **Solver:** exacte terugwinning van een bekende beamer (alle lens-shift-standen), ruis, hoofdpunt buiten het beeld, pose-only, coplanair, vast brandpunt, EPNP/SQPNP, overeenstemming met `cv.calibrateCameraExtended`. **Projectie:** Three.js-projectie = OpenCV-projectie. **Modellen:** OBJ/GLB laden. **2D-warping:** homografie, quad = exacte homografie met homogene GPU-vertices, raster zonder buiging = homografie, mesh-warp door elk rasterpunt, terugval bij niet-convexe hoeken, recht trekken, het 2D-document. **Export (2D):** spiegelen/draaien/bijsnijden als matrix, Corner Pin-cellen binnen de tolerantie en zonder naden, het Blender-mesh binnen 0,1 px, ZIP-bestanden (gecontroleerd met Python `zipfile`), het After Effects-script als ES3/ASCII in een nagebootste After Effects zonder ES5-functies (elk vlak op dezelfde pixels als in de app, beeld, masker, geluid, ontbrekende bestanden), het Blender-script. |
| `npm run test:e2e` | Twee tests in een **echte browser** (Playwright/Chromium), precies zoals een gebruiker. **3D:** ankers met de muis slepen en met pijltjestoetsen bijstellen, de kalibratie vergelijken met de bekende waarheid, `.py`-export, opslaan/laden, autosave na herladen, JSON-bestanden, Beamer Mode (1:1-beeld, 1-pixel-kruisjes, H laat geen enkel anker zien), OBJ-upload. **2D:** hoeken slepen en met pijltjes afmaken; een pixelcontrole dat het geprojecteerde beeld de exacte homografie volgt, ook op plekken waar affiene mapping een andere kleur zou geven; raster buigen en recht trekken; laagvolgorde gecontroleerd in de pixels; twee WebM-video's (loop, zonder geluid, alles pauzeren/afspelen, synchroon herstarten, geluid per video, pauze in de 3D-modus); Beamer Mode met H (overlay volledig leeg, muis bewerkt niets, pijltjes wel); **export**: het sjabloon (beamerbeeld, omtrek en hoeknummers op de juiste pixels, labels die elkaar niet bedekken) en de After Effects- en Blender-ZIP (media byte voor byte, sjabloon, beamerbeeld); het echte `.jsx` draait in de nagebootste After Effects en moet elk vlak op de plek van de app zetten; met `BLENDER_PYTHONS` rendert Blender de ZIP en moet het beeld gelijk zijn aan dat van de browser; opslaan/laden, project-JSON, herladen met media uit IndexedDB. **Beide:** de standalone build offline via `file://`. Vereist Playwright: `npm i -D playwright && npx playwright install chromium`. |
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

De app draait volledig lokaal: er gaat geen data naar een server.
