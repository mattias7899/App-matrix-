# Projection Mapping Kalibratie → Blender

Een webapp die volledig lokaal in je browser draait en je beamer kalibreert voor 3D projection mapping.
Je lijnt via de beamer (fullscreen, op pure zwarte achtergrond) een 3D-wireframe uit met een echt object.
De app berekent met **OpenCV.js `solvePnP`** de positie, rotatie, lenshoek (FOV) en lens shift van de
beamer. Daarna exporteer je alles als kant-en-klaar **Blender Python-script** met dezelfde camera.

![De app met een gekalibreerde doos: 7 ankers, RMS-fout 0,20 px](docs/kalibratie-venster.png)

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

> Gebruik bij voorkeur **Chrome of Edge**. Alleen die ondersteunen *Zoek schermen*: fullscreen direct op de beamer openen terwijl het venster nog op je laptop staat.
> Firefox en Safari werken ook; daar sleep je het venster eerst zelf naar de beamer.

---

## Werkwijze

1. **Sluit de beamer aan als tweede scherm.** Kies *bureaublad uitbreiden* (niet dupliceren) en gebruik de native resolutie van de beamer.
   Zet in het menu van de beamer **keystone-correctie (ook automatische), digitale zoom en overscan uit**.
   Die vervormen het beeld op een manier die geen cameramodel kan beschrijven.
2. **Stel de resolutie in** (stap 1 in het paneel). Staat dit venster al op de beamer, dan neemt *Detecteer* de resolutie over.
   In Chrome/Edge kies je met *Zoek schermen* de beamer als doelscherm.
3. **Geef het object op** (stap 2):
   - Voor een doos of balk meet je Breedte X, Hoogte Y en Diepte Z in cm. De doos staat op de grond met het midden van de onderkant in (0,0,0), en de voorkant wijst naar +Z.
   - Of upload een eigen `.obj`, `.glb` of `.gltf` (met ingebedde data). Kies de juiste eenheid (m/cm/mm/inch/ft) en boven-as (Y-up of Z-up).
     De app stelt 8 hoekpunten voor als ankers; met **Ankers kiezen (P)** klik je extra hoekpunten aan.
     Je kunt ook een los 3D-punt (X, Y, Z) als anker toevoegen.
4. **Zet Beamer Mode aan:** sleep het venster naar de beamer en druk op **F**.
   Het zijpaneel verdwijnt en er verschijnt een klein zwevend paneel, dat je met **H** verbergt of toont.
   Met het paneel verborgen geven alleen de lijnen en ankers licht. De muiscursor verdwijnt vanzelf als je hem even niet beweegt.
5. **Plaats de ankers** (stap 3). Sleep elk genummerd anker naar de bijbehorende echte hoek van het object.
   Stel bij met de **pijltjestoetsen: 1 px per druk**, of 10 px met Shift. Shift + slepen beweegt 5× fijner.
   - Hoeken die de beamer niet ziet, verberg je met ⊘ in de ankerlijst.
   - Met **4 of 5 ankers** berekent de app positie en rotatie (pose), met een aangenomen brandpunt.
   - Met **6 of meer ankers op minstens twee vlakken** (dus niet allemaal in één vlak) berekent de app ook brandpunt/FOV en lens shift.

   Het wireframe beweegt realtime mee terwijl je sleept. Een rood lijntje toont de resterende afwijking van een anker.
   In Beamer Mode beslaat het beeld het scherm 1:1: elk kruisje licht precies één pixelrij en -kolom van de beamer op.
6. **Controleer het resultaat** (stap 4):
   - Een RMS-fout onder ±1 px is uitstekend.
   - Zet ter controle *Weergave ▸ Vlakken ▸ Wit — object verlichten* aan: het object moet dan precies tot aan de randen verlicht zijn.
7. **Sla op** (stap 6):
   - **Sla kalibratie op (JSON)** bewaart de kalibratie in de browser (localStorage); **Laad kalibratie** haalt hem terug.
   - Daarnaast bewaart de app elke wijziging automatisch, dus herladen is veilig.
   - Met *Download .json* en *Importeer .json* neem je een kalibratie mee naar een andere computer. Een geüpload 3D-model zit dan in het bestand.
8. **Exporteer naar Blender (.py)**. Open het script in Blender via *Scripting ▸ Open ▸ Run Script* (Alt+P), of start `blender --python projection_mapping_….py`.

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

---

## Sneltoetsen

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
| **H** | Interface verbergen / tonen |
| **F** | Fullscreen (Beamer Mode) aan/uit |
| V | Camera vrij bewegen (grove uitlijning: slepen = draaien, Shift/rechts-slepen = schuiven, scrollen = zoomen) |
| P | Ankers kiezen op een eigen model |
| R | Kalibratie nu berekenen |
| Ctrl+Z / Ctrl+Shift+Z | Ongedaan maken / opnieuw |
| Ctrl+S | Kalibratie opslaan (localStorage) |
| Esc | Selectie of modus opheffen |

---

## Tips voor een nauwkeurige kalibratie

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
| "OpenCV.js laden…" blijft staan of geeft een fout | Gebruik `dist/projection-mapping-calibrator.html`: daarin zit OpenCV.js en die heeft geen internet nodig. |
| Fullscreen opent op het verkeerde scherm | Sleep het venster eerst naar de beamer, of gebruik *Zoek schermen* (Chrome/Edge). |
| Melding "Dit scherm is … px" | De ingestelde beamer-resolutie klopt niet met het scherm. Klik op *Overnemen*. |
| Hoge RMS-fout | Een anker staat op de verkeerde hoek (controleer de nummers), de maten kloppen niet, de keystone-correctie staat aan, of de resolutie is fout. |
| Lijnen schuiven overal een paar pixels op | Zet overscan of "beeldformaat aanpassen" in de beamer uit, en gebruik de native resolutie. |

---

## Techniek

### Coördinatenstelsels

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

### Kalibratie-engine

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
├── index.html, css/app.css        interface (donker; projectievlak puur zwart)
├── src/
│   ├── main.js                    opstart: koppelt alle onderdelen, frame-loop, autosave
│   ├── calibration/               OpenCV-wiskunde
│   │   ├── opencvLoader.js        betrouwbaar laden (inline → vendor → CDN) met voortgang
│   │   ├── opencvBridge.js        cv.solvePnP / cv.projectPoints / cv.Rodrigues
│   │   ├── solver.js              kalibratie-engine (DLT, sweep, Levenberg–Marquardt)
│   │   ├── calibrationService.js  realtime oplossen terwijl je sleept
│   │   └── pinhole.js, dlt.js, rotation.js, linalg.js, cameraNav.js
│   ├── render/                    Three.js
│   │   ├── sceneRenderer.js       wireframe, verborgen lijnen, vlakken
│   │   ├── calibratedCamera.js    camera rechtstreeks uit OpenCV K, R, t
│   │   └── overlay.js             ankers, kruisjes op pixelniveau, statusregel
│   ├── export/                    Blender
│   │   ├── blenderExport.js       generator van het Python-script
│   │   └── cameraConversion.js    OpenCV → Blender (Z-up, lens, shift)
│   ├── model/                     doos, OBJ/GLB laden, IndexedDB-opslag van het model
│   ├── storage/persistence.js     localStorage, autosave, JSON-bestanden
│   ├── core/                      state (undo/redo), standaardwaarden, ankers
│   └── ui/                        zijpaneel, zwevend paneel, muis/toetsen, Beamer Mode
├── vendor/                        Three.js r187 en OpenCV.js 4.12.0 (offline)
├── dist/                          standalone build (één HTML-bestand)
├── scripts/                       serve.mjs (webserver), build-standalone.mjs
└── tests/                         unit-, browser- en Blender-tests
```

### Tests

| Commando | Wat er getest wordt |
|---|---|
| `npm test` | **Solver:** exacte terugwinning van een bekende beamer (alle lens-shift-standen), ruis, hoofdpunt buiten het beeld, pose-only, coplanair, vast brandpunt, EPNP/SQPNP, overeenstemming met `cv.calibrateCameraExtended`. **Projectie:** Three.js-projectie = OpenCV-projectie. **Modellen:** OBJ/GLB laden. |
| `npm run test:e2e` | **Echte browser** (Playwright/Chromium), precies zoals een gebruiker: ankers met de muis slepen en met pijltjestoetsen bijstellen, de kalibratie vergelijken met de bekende waarheid, `.py`-export, opslaan/laden, autosave na herladen, JSON-bestanden, Beamer Mode (1:1-beeld, controle op 1-pixel-kruisjes), OBJ-upload en de standalone build offline via `file://`. Vereist Playwright: `npm i -D playwright && npx playwright install chromium`. |
| `npm run test:blender` | Draait gegenereerde scripts in **echte Blender** (bpy) en controleert met Blenders eigen camerawiskunde dat elk anker op dezelfde pixel valt. Stel `BLENDER_PYTHONS=/pad/naar/python-met-bpy` in, of zet `blender` in je PATH. Getest met Blender 4.5 LTS en 5.3. |
| `npm run build` | Bouwt `dist/projection-mapping-calibrator.html` opnieuw (`npm install` installeert eenmalig esbuild). |

Resultaat van de browsertest: de ankers staan op hele pixels (zoals bij echt gebruik) en de bekende beamer staat op ± 2,5 m afstand.
De app vond dan een RMS-fout van **0,20 px**, een brandpunt dat **0,4 %** afwijkt en een beamerpositie op **8 mm** van de werkelijkheid.
Blender 4.5 en 5.3 reproduceren de projectie tot op **0,0003 px**.

![Beamer Mode: alleen lijnen op zwart, met het zwevende paneel (H verbergt het)](docs/beamer-mode.png)

---

## Licenties van gebruikte bibliotheken

- [Three.js](https://threejs.org) r187: MIT (`vendor/three/LICENSE`)
- [OpenCV.js](https://opencv.org) 4.12.0: Apache 2.0 (`vendor/opencv/LICENSE`)

De app draait volledig lokaal: er gaat geen data naar een server.
