/**
 * helpContent.js — the texts of the help window (?): the work flow of each mode in short and
 * answers to the problems people run into most. Plain data, rendered by ui/helpUi.js.
 */

/** The work flow in a few lines, per mode (html). */
export const WORKFLOW = Object.freeze({
  '2d': [
    'Sluit de beamer aan als tweede scherm (<b>uitbreiden</b>, niet dupliceren) en kies bij <b>1 Beamer</b> zijn resolutie.',
    'Stel scherp met het <b>◎ Scherpstelbeeld</b> en zet de keystone-correctie van de beamer uit.',
    'Sleep het venster naar de beamer en druk <kbd>F</kbd> (<b>Beamer Mode</b>).',
    'Leg over elk deel van je object een vlak (<kbd>N</kbd>), sleep de hoeken erop en werk ze af met de pijltjestoetsen.',
    'Zet op elk vlak een video of afbeelding (<b>⇪ Upload</b>), of een testbeeld.',
    'Gebogen delen krijgen een raster (<kbd>G</kbd>); licht dat ernaast valt dek je af met een masker (<kbd>M</kbd>).',
    'Interactief? Kies bij <b>Beeld</b> een effect, spel, quiz, muziek of je eigen p5.js-schets (<b>✎ Code bewerken</b>) en vink aan waarop het reageert (muis, webcam, dieptecamera, geluid).',
    'Druk <kbd>H</kbd>: alleen je beelden blijven over.',
    'Animatie op maat? Exporteer het sjabloon of een After Effects- of Blender-pakket (<b>7 Export</b>).',
  ],
  '3d': [
    'Sluit de beamer aan als tweede scherm (<b>uitbreiden</b>) en kies bij <b>1 Beamer</b> zijn resolutie.',
    'Vul de maten van je doos in (cm), of upload je eigen model (.obj / .glb).',
    'Sleep het venster naar de beamer en druk <kbd>F</kbd> (<b>Beamer Mode</b>).',
    'Sleep de genummerde ankers naar de echte hoeken: minstens 6, verdeeld over meerdere zijden.',
    'Controleer de <b>RMS-afwijking</b> (onder 1,5 px is goed) en verbeter het anker dat het meest afwijkt.',
    'Druk <kbd>H</kbd> om alleen de lijnen te projecteren en controleer of alles op het object valt.',
    'Exporteer naar Blender (<b>.py</b>), animeer met de camera van de beamer en render op beamerresolutie.',
  ],
});

/** Frequent problems: { q, a (html), mode?: '2d' | '3d' } — without mode they apply to both. */
export const FAQ = Object.freeze([
  {
    q: 'De beamer toont hetzelfde als mijn laptopscherm',
    a: 'De schermen staan op <b>dupliceren</b>. Zet ze op <b>uitbreiden</b> — Windows: <kbd>Win</kbd>+<kbd>P</kbd> ▸ Uitbreiden; macOS: Systeeminstellingen ▸ Beeldschermen ▸ gebruik als apart scherm. Sleep dan dit venster naar de beamer en druk <kbd>F</kbd>. In Chrome en Edge kun je ook bij <b>Doelscherm</b> de beamer kiezen.',
  },
  {
    q: 'Het beeld past niet precies of er zijn zwarte randen',
    a: 'Kies bij <b>1 Beamer</b> de eigen (native) resolutie van de beamer. In Beamer Mode meldt de app het als het scherm een andere resolutie heeft en kun je die met één klik overnemen. Zet de schaal van het beamerscherm in het besturingssysteem zo mogelijk op 100 %.',
  },
  {
    q: 'Het beeld is wazig of de randen zijn scheef',
    a: 'Toon het <b>◎ Scherpstelbeeld</b> en draai aan de focusring tot de fijne lijnen scherp zijn. Zet de keystone- of trapeziumcorrectie van de beamer uit: die vervormt het beeld al vóór de app het doet. Cirkels in het scherpstelbeeld horen rond te zijn op een vlakke muur recht voor de beamer.',
  },
  {
    q: 'Ik zie geen hendels of ankers, of de muis doet niets',
    a: 'Waarschijnlijk is alles verborgen: druk <kbd>H</kbd>. Staat het <b>scherpstelbeeld</b> nog aan, sluit het dan met <kbd>Esc</kbd>. Een vergrendeld vlak (🔒) kun je niet verslepen: ontgrendel het in de lijst.',
  },
  {
    q: 'Een video speelt niet af of heeft geen geluid',
    a: 'Browsers starten video’s zonder geluid; zet het geluid per video aan met 🔇. Speelt er niets, klik dan één keer in de pagina en druk op de spatiebalk. Gebruik bij voorkeur .mp4 (H.264) of .webm.',
    mode: '2d',
  },
  {
    q: 'Mijn video’s of afbeeldingen ontbreken (andere computer of na het wissen van de browser)',
    a: 'Video’s en afbeeldingen worden in <b>deze browser</b> bewaard, niet in het .json-bestand. Kies het vlak en klik op <b>Bestand opnieuw koppelen…</b>. Een privévenster wist alles zodra je het sluit.',
    mode: '2d',
  },
  {
    q: 'Er valt licht naast mijn object',
    a: 'Trek de hoeken van het vlak iets naar binnen, of leg een <b>masker</b> (<kbd>M</kbd>) over het deel dat donker moet blijven. Met <b>Zachte rand</b> loopt de rand geleidelijk uit.',
    mode: '2d',
  },
  {
    q: 'Het beeld binnen een vlak is vreemd vervormd',
    a: 'Controleer de volgorde van de hoeken: punt 1 linksboven, 2 rechtsboven, dan de onderste rij. Een vlak waarvan de hoeken elkaar kruisen kleurt rood en wordt zonder perspectief getekend. Voor gebogen vlakken gebruik je een raster (<kbd>G</kbd>).',
    mode: '2d',
  },
  {
    q: 'Hoe maak ik een quiz met eigen vragen?',
    a: 'Kies bij <b>Beeld</b> ▸ <i>Leren &amp; quiz</i> de <b>Quiz</b>, zet <b>Vragen</b> op <i>Eigen vragen</i> en typ één vraag per regel: <code>Vraag? | juist | fout | fout</code>. Het eerste antwoord is het juiste; de app schudt ze. Kiezen kan door aan te raken of even op een vak te blijven staan.',
  },
  {
    q: 'Mijn p5.js-schets toont niets of geeft een fout',
    a: 'Open <b>✎ Code bewerken</b>: een fout staat onder de code, met het regelnummer rood in de kantlijn. Begin anders met een voorbeeld (<i>＋ Nieuwe schets…</i>). Gebruik <code>windowWidth</code> en <code>windowHeight</code> voor de grootte van het vlak, en <code>function tapped(x, y)</code> voor aanrakingen. Reageert de schets niet meer, dan zit er waarschijnlijk een oneindige lus in: pas de code aan, hij start dan opnieuw.',
  },
  {
    q: 'De muziek-effecten bewegen niet mee',
    a: 'Controleer bij <b>Reageert op</b> dat <b>Geluid</b> aan staat en kijk bij <b>Instellen…</b> of het balkje meebeweegt; zet anders de gevoeligheid hoger. Zonder microfoon speelt een demo-beat als <i>Demo zonder microfoon</i> aan staat.',
  },
  {
    q: 'De webcam of microfoon start niet',
    a: 'Sta de camera of microfoon toe via het slotje links van het adres en open de app via <b>http://127.0.0.1:8080</b> (of https): vanaf een gewoon bestand of een ander adres weigert de browser vaak de toegang. Een camera die al in een ander programma open staat (Teams, Zoom) is bezet.',
    mode: '2d',
  },
  {
    q: 'Het interactieve beeld reageert op zichzelf of op niemand',
    a: 'Open <b>Instellen…</b> bij de webcam: gekleurd is waar de camera iemand ziet. Klopt het geel kader niet met het beamerbeeld, druk dan op <b>✨ Hoeken automatisch zoeken</b> of sleep de hoeken. Reageert het op het geprojecteerde licht zelf, zet de <b>gevoeligheid</b> lager of hang de camera zo dat hij vooral de mensen ziet. Gebruik <b>Aanwezigheid</b> als mensen stil staan.',
    mode: '2d',
  },
  {
    q: 'De dieptecamera verbindt niet',
    a: 'De browser kan een Kinect of RealSense niet zelf uitlezen: start het hulpprogramma <code>tools/depth-bridge/depth_bridge.py</code> (Python 3 en het pakket voor je camera, zie <b>Instellen…</b> ▸ Dieptecamera). Testen zonder camera: <code>python depth_bridge.py --camera simulate</code>.',
    mode: '2d',
  },
  {
    q: 'De RMS-afwijking blijft hoog',
    a: 'Controleer of elk anker op de juiste hoek staat (het nummer in de lijst), of de maten van het object kloppen en of de beamerresolutie juist is. Liggen alle ankers in één vlak, plaats er dan ook op een andere zijde. Ken je de lens? Kies bij <b>Brandpunt</b> “Vast: bekende throw ratio”.',
    mode: '3d',
  },
  {
    q: 'OpenCV.js laadt niet',
    a: 'De kalibratie gebruikt OpenCV.js (ongeveer 10 MB). Zonder internet werkt de <b>standalone versie</b> (één HTML-bestand) wel, omdat OpenCV daarin zit. De 2D Video Mapper heeft OpenCV niet nodig.',
    mode: '3d',
  },
  {
    q: 'Ik heb per ongeluk iets verwijderd of verschoven',
    a: '<kbd>Ctrl</kbd>+<kbd>Z</kbd> maakt elke stap ongedaan, <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> doet hem opnieuw. Alles wordt bovendien automatisch in het huidige project bewaard (📁).',
  },
]);

/** Keys that work in both modes (added to the shortcut table of the help window). */
export const GLOBAL_SHORTCUTS = Object.freeze([
  ['?', 'Hulp, sneltoetsen en tutorial'],
  ['B', 'Blackout: hele beeld zwart aan/uit'],
  ['Esc', 'Scherpstelbeeld of venster sluiten'],
]);
