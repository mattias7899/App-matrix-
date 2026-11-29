// Puzzelbibliotheek + codegeneratoren voor de Stadspel Studio.
// Alles werkt offline; geen externe afhankelijkheden.

const CATEGORIEEN = {
  locatie: 'Observatie op locatie',
  code: 'Codes & cijfers',
  taal: 'Woord & taal',
  logica: 'Logica & rekenen',
  beeld: 'Beeld & ruimte',
  actie: 'Actie & interactie'
};

const LOCATIE_TYPES = [
  { id: 'gevel', naam: 'Gevel / gevelsteen' },
  { id: 'kerk', naam: 'Kerk / toren' },
  { id: 'standbeeld', naam: 'Standbeeld' },
  { id: 'monument', naam: 'Monument / plaquette' },
  { id: 'plein', naam: 'Plein / markt' },
  { id: 'brug', naam: 'Brug / gracht / water' },
  { id: 'park', naam: 'Park / tuin' },
  { id: 'poort', naam: 'Poort / stadsmuur' },
  { id: 'winkelstraat', naam: 'Winkelstraat / uithangborden' },
  { id: 'museum', naam: 'Museum / bijzonder gebouw' },
  { id: 'station', naam: 'Station / klok / haven' },
  { id: 'anders', naam: 'Anders' }
];

// Velden: id, naam, icoon, cat, moeilijkheid (1-3), minuten, locatiegebonden,
// materiaal, keywords (verhaal-aanknopingspunten), locaties (locatietypes),
// doelgroep, generator, uitleg, sjabloon (opdrachttekst), tip.
const PUZZELS = [
  {
    id: 'jaartal', naam: 'Jaartal op locatie', icoon: '🏛️', cat: 'locatie', moeilijkheid: 1, minuten: 4,
    locatiegebonden: true, materiaal: '-',
    keywords: ['jaar', 'eeuw', 'gebouwd', 'oud', 'vroeger', 'ooit', 'geschiedenis', 'gesticht', 'opgericht', 'datum', 'toen'],
    locaties: ['gevel', 'kerk', 'monument', 'poort', 'brug', 'museum'],
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Spelers zoeken een jaartal of getal dat op het gebouw staat (gevelsteen, anker, plaquette) en gebruiken dat als code of als sleutel voor een volgende puzzel.',
    sjabloon: 'Zoek bij {locatie} naar het jaartal dat in de gevel staat. Dat jaartal is de code van het slot.',
    tip: 'Controleer of het getal goed leesbaar is en niet achter steigers kan verdwijnen.'
  },
  {
    id: 'tellen', naam: 'Tel-opdracht', icoon: '🔢', cat: 'locatie', moeilijkheid: 1, minuten: 4,
    locatiegebonden: true, materiaal: '-',
    keywords: ['aantal', 'veel', 'tel', 'ramen', 'leeuwen', 'treden', 'klokken', 'torens', 'zuilen', 'kinderen', 'broers'],
    locaties: ['gevel', 'kerk', 'brug', 'plein', 'standbeeld', 'poort'],
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Laat spelers iets tellen: ramen, leeuwenkoppen, bogen van de brug, treden. Combineer meerdere tellingen tot een code.',
    sjabloon: 'Tel bij {locatie} het aantal bogen (A) en het aantal lantaarns (B). De code is A×B.',
    tip: 'Kies objecten die niet snel veranderen (geen fietsen, terrasstoelen of reclame).'
  },
  {
    id: 'detailfoto', naam: 'Detail-fotozoeker', icoon: '🔍', cat: 'locatie', moeilijkheid: 2, minuten: 6,
    locatiegebonden: true, materiaal: 'Close-upfoto in de app',
    keywords: ['zoeken', 'kijken', 'verborgen', 'detail', 'teken', 'symbool', 'ontdekken', 'geheim', 'gezicht'],
    locaties: ['gevel', 'kerk', 'standbeeld', 'poort', 'museum', 'winkelstraat'],
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Toon een uitvergrote foto van een klein detail (ornament, gezichtje, uithangbord). Spelers moeten het vinden; bij het detail staat het antwoord.',
    sjabloon: 'Op deze foto zie je een klein detail van {locatie}. Vind het. Welk woord staat er direct onder?',
    tip: 'Hoe kleiner het detail, hoe moeilijker. Geef bij de hint de richting (links, boven de deur).'
  },
  {
    id: 'inscriptie', naam: 'Inscriptie aanvullen', icoon: '📜', cat: 'locatie', moeilijkheid: 1, minuten: 4,
    locatiegebonden: true, materiaal: '-',
    keywords: ['naam', 'herdenking', 'held', 'oorlog', 'gedenk', 'ter ere', 'graf', 'overleden', 'burgemeester', 'beroemd'],
    locaties: ['monument', 'standbeeld', 'kerk', 'gevel'],
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Neem een tekst over van een plaquette of sokkel en laat één woord weg. Spelers vullen het aan door te kijken.',
    sjabloon: 'Op {locatie} staat een tekst. Welk woord ontbreekt: "Ter nagedachtenis aan ..."?',
    tip: 'Kies een woord dat je niet kunt raden zonder er echt te staan.'
  },
  {
    id: 'caesar', naam: 'Caesarcijfer', icoon: '🔐', cat: 'code', moeilijkheid: 2, minuten: 6,
    locatiegebonden: false, materiaal: 'Optioneel: cijferschijf',
    keywords: ['geheim', 'romein', 'romeins', 'spion', 'brief', 'boodschap', 'code', 'soldaat', 'leger', 'keizer'],
    locaties: [], generator: 'caesar',
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Elke letter schuift een vast aantal plaatsen op in het alfabet. Maak het locatiegebonden door de verschuiving te laten vinden op locatie (bijv. een getal op de gevel).',
    sjabloon: 'Een versleutelde boodschap: "{code}". De sleutel vind je bij {locatie}: tel het aantal ramen op de eerste verdieping.',
    tip: 'Geef bij hint 1 dat het om een verschuiving gaat, bij hint 2 de verschuiving zelf.'
  },
  {
    id: 'atbash', naam: 'Spiegelalfabet (Atbash)', icoon: '🪞', cat: 'code', moeilijkheid: 2, minuten: 5,
    locatiegebonden: false, materiaal: '-',
    keywords: ['spiegel', 'omgekeerd', 'klooster', 'monnik', 'bijbel', 'oud', 'perkament', 'tegenovergesteld'],
    locaties: ['kerk', 'museum'], generator: 'atbash',
    doelgroep: ['volwassenen', 'teams'],
    uitleg: 'A wordt Z, B wordt Y, enzovoort. Past goed bij verhalen over kloosters, oude geschriften of "de wereld op z\'n kop".',
    sjabloon: 'De monnik schreef alles achterstevoren in het alfabet: "{code}". Wat staat er?',
    tip: 'Hint: "De eerste letter wordt de laatste."'
  },
  {
    id: 'morse', naam: 'Morsecode', icoon: '📡', cat: 'code', moeilijkheid: 2, minuten: 6,
    locatiegebonden: false, materiaal: 'Optioneel: geluid of lichtsignaal',
    keywords: ['signaal', 'schip', 'haven', 'radio', 'telegraaf', 'licht', 'vuurtoren', 'oorlog', 'verzet', 'zender', 'tikken', 'kloppen'],
    locaties: ['station', 'brug'], generator: 'morse',
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Punten en strepen. Kan als tekst, geluid of als patroon in de omgeving (lange en korte palen, ramen).',
    sjabloon: 'Uit de oude zender klinkt een signaal: {code}',
    tip: 'Zet een morsetabel in de hint, of laat spelers die vinden op een eerdere locatie.'
  },
  {
    id: 'a1z26', naam: 'Letters als cijfers (A=1)', icoon: '🔤', cat: 'code', moeilijkheid: 1, minuten: 4,
    locatiegebonden: false, materiaal: '-',
    keywords: ['getal', 'nummer', 'cijfer', 'rekenen', 'telling', 'huisnummer', 'adres'],
    locaties: [], generator: 'a1z26',
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Elke letter is zijn plek in het alfabet. Combineer met huisnummers op locatie: de huisnummers vormen de code.',
    sjabloon: 'Op het briefje staan alleen getallen: {code}',
    tip: 'Leuk voor kinderen. Voor volwassenen: laat de getallen eerst op locatie zoeken.'
  },
  {
    id: 'pigpen', naam: 'Vrijmetselaarscode (Pigpen)', icoon: '#️⃣', cat: 'code', moeilijkheid: 2, minuten: 7,
    locatiegebonden: false, materiaal: 'Afbeelding met symbolen',
    keywords: ['genootschap', 'broederschap', 'gilde', 'mysterie', 'symbool', 'symbolen', 'vrijmetselaar', 'loge', 'teken', 'orde', 'geheim'],
    locaties: ['gevel', 'kerk', 'museum'], generator: 'pigpen',
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Letters worden hokjes uit een #-rooster en een X. Ziet er mysterieus uit en past bij geheime genootschappen en gildes.',
    sjabloon: 'In de muur zijn vreemde tekens gekrast (zie afbeelding). Ontcijfer ze.',
    tip: 'Laat het sleutelrooster op een eerdere stop "verstopt" zitten in een afbeelding.'
  },
  {
    id: 'polybius', naam: 'Polybius-rooster (klopcode)', icoon: '🧱', cat: 'code', moeilijkheid: 3, minuten: 7,
    locatiegebonden: false, materiaal: '-',
    keywords: ['gevangene', 'gevangenis', 'cel', 'kloppen', 'muur', 'rooster', 'grieks', 'opgesloten', 'kerker', 'tikken'],
    locaties: ['poort', 'museum'], generator: 'polybius',
    doelgroep: ['volwassenen', 'teams'],
    uitleg: '5×5 rooster: elke letter is rij + kolom. Klassieke klopcode van gevangenen: "klop klop-klop klop-klop-klop".',
    sjabloon: 'Door de muur van de cel klinkt geklop. Je noteert: {code}',
    tip: 'I en J delen één vakje. Geef het lege 5×5 rooster als hint.'
  },
  {
    id: 't9', naam: 'Telefoontoetsen (T9)', icoon: '📱', cat: 'code', moeilijkheid: 2, minuten: 5,
    locatiegebonden: false, materiaal: '-',
    keywords: ['telefoon', 'bellen', 'sms', 'gsm', 'modern', 'nummer', 'toets', 'telefooncel'],
    locaties: ['station', 'winkelstraat'], generator: 't9',
    doelgroep: ['volwassenen', 'teams'],
    uitleg: 'Letters als toetsen op een oude telefoon: 2=ABC, 3=DEF... "44" is H (tweemaal de 4).',
    sjabloon: 'Op de achterkant van het visitekaartje staat: {code}',
    tip: 'Jongere spelers kennen T9 niet altijd: zet een afbeelding van een toetsenblok in hint 1.'
  },
  {
    id: 'boekcode', naam: 'Boekcode / tekstcode', icoon: '📖', cat: 'code', moeilijkheid: 2, minuten: 6,
    locatiegebonden: true, materiaal: 'Een tekst op locatie of uit het verhaal',
    keywords: ['boek', 'bibliotheek', 'krant', 'brief', 'dagboek', 'bord', 'gedicht', 'menukaart', 'archief', 'schrijver', 'bladzijde', 'pagina'],
    locaties: ['monument', 'museum', 'winkelstraat', 'gevel'],
    doelgroep: ['volwassenen', 'teams'],
    uitleg: 'Getallenparen verwijzen naar regel en woord (of woord en letter) in een tekst. De tekst kan een plaquette op locatie zijn, of een eerder verhaalfragment.',
    sjabloon: 'Gebruik de tekst op het informatiebord bij {locatie}. Code: 2-3, 4-1, 1-5 (regel-woord).',
    tip: 'Gebruik een eerder verhaalfragment als sleuteltekst: dan moeten spelers echt lezen.'
  },
  {
    id: 'anagram', naam: 'Anagram', icoon: '🔀', cat: 'taal', moeilijkheid: 2, minuten: 4,
    locatiegebonden: false, materiaal: '-',
    keywords: ['naam', 'verward', 'door elkaar', 'letters', 'verkeerd', 'vermomd', 'schuilnaam', 'verborgen'],
    locaties: [], generator: 'anagram',
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Husselt de letters van het antwoord. Mooi als een personage een schuilnaam gebruikt.',
    sjabloon: 'De vreemdeling noemde zich "{code}". Maar wat is zijn echte naam?',
    tip: 'Langere woorden zijn veel moeilijker. Geef de eerste letter als hint.'
  },
  {
    id: 'acrostichon', naam: 'Acrostichon (eerste letters)', icoon: '✒️', cat: 'taal', moeilijkheid: 2, minuten: 4,
    locatiegebonden: false, materiaal: '-',
    keywords: ['gedicht', 'brief', 'lied', 'vers', 'dichter', 'rijm', 'schrijven', 'versje'],
    locaties: [], generator: 'acrostichon',
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'De eerste letters van zinnen of regels vormen samen het antwoord. Je kunt dit direct in je verhaalfragment verstoppen.',
    sjabloon: 'Lees de brief van {personage} nog eens goed. Valt je iets op aan het begin van elke regel?',
    tip: 'Verwerk het in het verhaalfragment zelf: dan is het verhaal de puzzel.'
  },
  {
    id: 'rebus', naam: 'Rebus', icoon: '🧩', cat: 'beeld', moeilijkheid: 1, minuten: 4,
    locatiegebonden: false, materiaal: 'Afbeelding',
    keywords: ['plaatje', 'tekening', 'schilder', 'kind', 'prent', 'schilderij', 'beeld'],
    locaties: [],
    doelgroep: ['kinderen', 'families'],
    uitleg: 'Woord uitgebeeld met plaatjes en letters (+/-). Ideaal voor kinderen en families.',
    sjabloon: 'Op het schilderij staan alleen plaatjes. Welk woord vormen ze samen?',
    tip: 'Gebruik iconen of emoji: 🐝 + 🚪 - D = ...'
  },
  {
    id: 'spiegelschrift', naam: 'Spiegel- of achterstevoren schrift', icoon: '🔁', cat: 'taal', moeilijkheid: 1, minuten: 3,
    locatiegebonden: false, materiaal: '-',
    keywords: ['spiegel', 'water', 'reflectie', 'omgekeerd', 'achterstevoren', 'gracht', 'leonardo', 'weerspiegeling'],
    locaties: ['brug'], generator: 'omgekeerd',
    doelgroep: ['kinderen', 'families', 'volwassenen'],
    uitleg: 'Tekst achterstevoren of in spiegelschrift. Op een brug: "lees het zoals het water het ziet".',
    sjabloon: 'In het water weerspiegelt een tekst: "{code}"',
    tip: 'Mooi als eerste, makkelijke opwarmer.'
  },
  {
    id: 'klinkers', naam: 'Ontbrekende letters', icoon: '🕳️', cat: 'taal', moeilijkheid: 1, minuten: 3,
    locatiegebonden: false, materiaal: '-',
    keywords: ['beschadigd', 'kapot', 'verbrand', 'nat', 'vervaagd', 'gescheurd', 'vlek', 'onleesbaar'],
    locaties: [], generator: 'klinkers',
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Een "beschadigd" briefje waar letters uit zijn weggevallen. Snel en toegankelijk.',
    sjabloon: 'Het briefje is half verbrand: "{code}"',
    tip: 'Klinkers weghalen is makkelijk; elke tweede letter weghalen is lastiger.'
  },
  {
    id: 'kompas', naam: 'Kompas- of stappenroute', icoon: '🧭', cat: 'beeld', moeilijkheid: 2, minuten: 7,
    locatiegebonden: true, materiaal: 'Kompas (telefoon)',
    keywords: ['kaart', 'schat', 'piraat', 'zee', 'reis', 'zeeman', 'ontdekking', 'voc', 'noord', 'kapitein', 'expeditie'],
    locaties: ['plein', 'park'],
    doelgroep: ['kinderen', 'families', 'teams'],
    uitleg: 'Een route in passen en windrichtingen ("12 passen noord, 5 oost") leidt naar een plek waar het antwoord staat.',
    sjabloon: 'Start bij {locatie}. Loop 20 passen naar het noorden en 8 naar het oosten. Wat zie je daar?',
    tip: 'Loop de route zelf met verschillende staplengtes; kies een eindpunt dat groot genoeg is.'
  },
  {
    id: 'raster', naam: 'Kaartcoördinaten', icoon: '🗺️', cat: 'beeld', moeilijkheid: 2, minuten: 6,
    locatiegebonden: false, materiaal: 'Kaart met raster',
    keywords: ['kaart', 'plattegrond', 'stad', 'wijk', 'landmeter', 'straat', 'route', 'buurt'],
    locaties: [],
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Een (oude) stadskaart met raster. Coördinaten (B4, D2...) wijzen straten of gebouwen aan; hun beginletters vormen het antwoord, of het vakje is de volgende locatie.',
    sjabloon: 'Op de oude kaart zijn vakjes omcirkeld: C2, A4, E1. Welke gebouwen staan daar?',
    tip: 'Handig om ook de volgende locatie mee aan te wijzen.'
  },
  {
    id: 'klok', naam: 'Klokpuzzel', icoon: '🕰️', cat: 'logica', moeilijkheid: 2, minuten: 5,
    locatiegebonden: true, materiaal: '-',
    keywords: ['tijd', 'klok', 'uur', 'toren', 'middernacht', 'wachten', 'zonnewijzer', 'klokkenluider', 'luiden'],
    locaties: ['kerk', 'station', 'plein'],
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Gebruik een torenklok, zonnewijzer of tijden uit het verhaal. Wijzerstanden worden cijfers of richtingen.',
    sjabloon: 'De klokkenluider sloeg drie keer en daarna nog vier. Kijk naar de klok van {locatie}: welk cijfer staat tegenover de 3?',
    tip: 'Werk liever met vaste elementen op de wijzerplaat dan met de actuele tijd.'
  },
  {
    id: 'whodunit', naam: 'Logicapuzzel (wie-wat-waar)', icoon: '🕵️', cat: 'logica', moeilijkheid: 3, minuten: 9,
    locatiegebonden: false, materiaal: 'Hulptabel',
    keywords: ['verdachte', 'dader', 'moord', 'detective', 'getuige', 'alibi', 'misdaad', 'diefstal', 'gestolen', 'dief', 'politie', 'verhoor'],
    locaties: [],
    doelgroep: ['volwassenen', 'teams'],
    uitleg: 'Drie of vier verdachten, uitspraken en een uitsluitingstabel. Spelers redeneren wie het gedaan heeft.',
    sjabloon: 'Drie verdachten, drie verklaringen. Precies één van hen liegt. Wie heeft de sleutel?',
    tip: 'Test met iemand die het verhaal niet kent; logicapuzzels lopen het snelst vast.'
  },
  {
    id: 'reeks', naam: 'Getallenreeks / patroon', icoon: '📈', cat: 'logica', moeilijkheid: 2, minuten: 5,
    locatiegebonden: false, materiaal: '-',
    keywords: ['rekenen', 'wiskunde', 'patroon', 'handelaar', 'geld', 'koopman', 'munt', 'gulden', 'schuld', 'rente', 'koopmansboek', 'kasboek', 'waag', 'betaalde'],
    locaties: ['plein', 'winkelstraat'],
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Een reeks met een patroon (2, 4, 8, ?) of een rekensom met getallen van locatie. Past bij handelaars en kooplieden.',
    sjabloon: 'In het kasboek van de koopman staat: 3, 6, 12, 24, ... Wat is het volgende bedrag?',
    tip: 'Koppel de getallen aan iets op locatie om rekenpuzzels minder "schools" te maken.'
  },
  {
    id: 'kleurcode', naam: 'Kleurcode', icoon: '🎨', cat: 'beeld', moeilijkheid: 1, minuten: 4,
    locatiegebonden: true, materiaal: '-',
    keywords: ['kleur', 'verf', 'schilder', 'vlag', 'bloem', 'rood', 'blauw', 'groen', 'luiken', 'regenboog'],
    locaties: ['gevel', 'winkelstraat', 'plein', 'park'],
    doelgroep: ['kinderen', 'families', 'volwassenen'],
    uitleg: 'Kleuren van deuren, luiken of vlaggen in de straat vertalen naar cijfers of letters.',
    sjabloon: 'Loop door de straat bij {locatie}. Welke kleur heeft de deur van nummer 7? Rood=1, groen=2, blauw=3.',
    tip: 'Pas op met deuren die overgeschilderd worden; foto\'s in de app helpen.'
  },
  {
    id: 'silhouet', naam: 'Silhouet / skyline', icoon: '🌆', cat: 'beeld', moeilijkheid: 2, minuten: 5,
    locatiegebonden: true, materiaal: 'Silhouetafbeelding',
    keywords: ['uitzicht', 'toren', 'horizon', 'skyline', 'daken', 'schaduw', 'silhouet'],
    locaties: ['plein', 'brug', 'park'],
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Toon een silhouet van daken/torens. Spelers draaien zich om tot het klopt en lezen af welk gebouw gemarkeerd is.',
    sjabloon: 'Ga op {locatie} staan en zoek dit silhouet. Welk gebouw is met een kruisje gemarkeerd?',
    tip: 'Werkt het best met torens en karakteristieke daken.'
  },
  {
    id: 'raadsel', naam: 'Klassiek raadsel', icoon: '❓', cat: 'taal', moeilijkheid: 2, minuten: 4,
    locatiegebonden: false, materiaal: '-',
    keywords: ['raadsel', 'wijs', 'sfinx', 'heks', 'tovenaar', 'wijze', 'oude vrouw', 'vraag', 'bewaker', 'poortwachter'],
    locaties: ['poort'],
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Een raadsel in rijm, gesteld door een personage (de poortwachter laat je pas door als...).',
    sjabloon: 'De poortwachter vraagt: "Hoe meer je ervan neemt, hoe meer je achterlaat. Wat ben ik?"',
    tip: 'Verzin het raadsel zo dat het antwoord iets uit het verhaal of de locatie is.'
  },
  {
    id: 'sjabloon', naam: 'Sjabloon / Cardan-rooster', icoon: '🪟', cat: 'beeld', moeilijkheid: 3, minuten: 7,
    locatiegebonden: false, materiaal: 'Afbeelding + uitsnijdsjabloon (of overlay in app)',
    keywords: ['brief', 'sjabloon', 'kardinaal', 'geheime brief', 'gaten', 'diplomaat', 'gezant', 'overleggen'],
    locaties: [],
    doelgroep: ['volwassenen', 'teams'],
    uitleg: 'Een onschuldige brief + een rooster met gaatjes. Leg ze over elkaar en de echte boodschap verschijnt.',
    sjabloon: 'De brief lijkt onschuldig. Maar wat als je het rooster van de vorige stop eroverheen legt?',
    tip: 'Digitaal: twee afbeeldingen die spelers moeten "combineren".'
  },
  {
    id: 'onzichtbaar', naam: 'Onzichtbare inkt', icoon: '🕯️', cat: 'code', moeilijkheid: 2, minuten: 5,
    locatiegebonden: false, materiaal: 'UV-lampje of "verwarm"-effect in app',
    keywords: ['onzichtbaar', 'inkt', 'citroen', 'kaars', 'spion', 'verborgen', 'geheim', 'licht'],
    locaties: [],
    doelgroep: ['kinderen', 'families', 'volwassenen'],
    uitleg: 'Een "leeg" papier met verborgen tekst. Digitaal: helderheid/contrast van een foto opschroeven onthult de tekst.',
    sjabloon: 'Het papier lijkt leeg, maar de spion schreef met citroensap...',
    tip: 'In een app: gebruik een heel donkere afbeelding waar spelers de helderheid van moeten verhogen.'
  },
  {
    id: 'kruiswoord', naam: 'Verhaal-kruiswoord', icoon: '✏️', cat: 'taal', moeilijkheid: 2, minuten: 8,
    locatiegebonden: false, materiaal: 'Kruiswoordraster',
    keywords: ['herinneren', 'verhaal', 'kennis', 'weet', 'onthouden', 'samenvatting', 'terugblik'],
    locaties: [],
    doelgroep: ['families', 'volwassenen', 'teams'],
    uitleg: 'Vragen over eerdere verhaalfragmenten en locaties. Gemarkeerde vakjes vormen het antwoord. Perfect als tussen- of eindpuzzel.',
    sjabloon: 'Vul het raster in met wat je onderweg hebt geleerd. De grijze vakjes vormen het wachtwoord.',
    tip: 'Ideaal vlak voor de finale: herhaalt het verhaal en beloont goed lezen.'
  },
  {
    id: 'geheugen', naam: 'Verhaalgeheugen', icoon: '🧠', cat: 'taal', moeilijkheid: 1, minuten: 2,
    locatiegebonden: false, materiaal: '-',
    keywords: ['herinneren', 'onthouden', 'eerder', 'kleur', 'jas', 'naam', 'getuige'],
    locaties: [],
    doelgroep: ['kinderen', 'families', 'volwassenen', 'teams'],
    uitleg: 'Een vraag over een detail uit een eerder fragment ("welke kleur had de mantel van de bode?"). Kort, en het dwingt spelers het verhaal te lezen.',
    sjabloon: 'Welke kleur had de mantel van de bode in het begin van het verhaal?',
    tip: 'Plant het detail bewust in een eerder fragment.'
  },
  {
    id: 'naspelen', naam: 'Foto-/naspeelopdracht', icoon: '📸', cat: 'actie', moeilijkheid: 1, minuten: 4,
    locatiegebonden: true, materiaal: 'Camera',
    keywords: ['standbeeld', 'pose', 'held', 'feest', 'dans', 'groep', 'vieren', 'koning', 'portret'],
    locaties: ['standbeeld', 'plein', 'brug'],
    doelgroep: ['kinderen', 'families', 'teams'],
    uitleg: 'Teams spelen een standbeeld of scène na en maken een foto. Geen antwoord, wel plezier en content. Laat de pose een detail onthullen (wat houdt het beeld vast?).',
    sjabloon: 'Neem exact dezelfde houding aan als het beeld op {locatie}. Wat houdt het beeld in zijn linkerhand?',
    tip: 'Combineer met een kijkvraag zodat er toch een controleerbaar antwoord is.'
  },
  {
    id: 'semafoor', naam: 'Vlaggen / semafoor', icoon: '🚩', cat: 'code', moeilijkheid: 3, minuten: 7,
    locatiegebonden: false, materiaal: 'Afbeelding met vlaggensignalen',
    keywords: ['vlag', 'zee', 'marine', 'schip', 'haven', 'matroos', 'admiraal', 'vloot', 'seinen'],
    locaties: ['brug', 'station'],
    doelgroep: ['volwassenen', 'teams'],
    uitleg: 'Maritieme seinvlaggen of semafoor (armstanden). Past bij havensteden en zeevaartverhalen.',
    sjabloon: 'Aan de mast van het schip hangen vlaggen (zie afbeelding). Welk woord seinen ze?',
    tip: 'Zet de sleuteltabel in hint 2, anders is het vrijwel onoplosbaar.'
  },
  {
    id: 'sudoku', naam: 'Lettersudoku / logisch rooster', icoon: '🔲', cat: 'logica', moeilijkheid: 3, minuten: 9,
    locatiegebonden: false, materiaal: 'Rooster',
    keywords: ['orde', 'rooster', 'plaats', 'schaak', 'tegels', 'vloer', 'patroon', 'puzzel'],
    locaties: ['plein', 'kerk'],
    doelgroep: ['volwassenen', 'teams'],
    uitleg: 'Een 4×4 of 6×6 rooster met letters i.p.v. cijfers; de diagonaal of gemarkeerde vakjes geven het antwoord.',
    sjabloon: 'De tegels op de vloer vormen een rooster. Vul aan: elke letter één keer per rij en kolom.',
    tip: 'Houd het klein (4×4) voor onderweg; buiten in de wind is 9×9 geen pretje.'
  }
];

// ---------- Codegeneratoren ----------

const ALFABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function normaliseerLetters(tekst) {
  return tekst.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
}

const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.'
};

const T9 = { A: '2', B: '22', C: '222', D: '3', E: '33', F: '333', G: '4', H: '44', I: '444', J: '5', K: '55', L: '555',
  M: '6', N: '66', O: '666', P: '7', Q: '77', R: '777', S: '7777', T: '8', U: '88', V: '888', W: '9', X: '99', Y: '999', Z: '9999' };

const GENERATOREN = {
  caesar: {
    naam: 'Caesarcijfer', opties: [{ id: 'shift', label: 'Verschuiving', type: 'number', standaard: 3, min: 1, max: 25 }],
    maak(tekst, o) {
      const s = ((parseInt(o.shift, 10) || 0) % 26 + 26) % 26;
      return normaliseerLetters(tekst).replace(/[A-Z]/g, c => ALFABET[(ALFABET.indexOf(c) + s) % 26]);
    }
  },
  atbash: {
    naam: 'Atbash (spiegelalfabet)', opties: [],
    maak(tekst) {
      return normaliseerLetters(tekst).replace(/[A-Z]/g, c => ALFABET[25 - ALFABET.indexOf(c)]);
    }
  },
  morse: {
    naam: 'Morsecode', opties: [],
    maak(tekst) {
      return normaliseerLetters(tekst).trim().split(/\s+/)
        .map(w => [...w].map(c => MORSE[c] || '').filter(Boolean).join(' '))
        .join(' / ');
    }
  },
  a1z26: {
    naam: 'Letters als cijfers (A=1)', opties: [],
    maak(tekst) {
      return normaliseerLetters(tekst).trim().split(/\s+/)
        .map(w => [...w].filter(c => ALFABET.includes(c)).map(c => ALFABET.indexOf(c) + 1).join('-'))
        .join(' / ');
    }
  },
  polybius: {
    naam: 'Polybius (rij,kolom)', opties: [],
    maak(tekst) {
      const sq = 'ABCDEFGHIKLMNOPQRSTUVWXYZ'; // zonder J
      return normaliseerLetters(tekst).replace(/J/g, 'I').trim().split(/\s+/)
        .map(w => [...w].filter(c => sq.includes(c)).map(c => {
          const i = sq.indexOf(c);
          return `${Math.floor(i / 5) + 1}${(i % 5) + 1}`;
        }).join(' '))
        .join(' / ');
    }
  },
  t9: {
    naam: 'Telefoontoetsen (T9)', opties: [],
    maak(tekst) {
      return normaliseerLetters(tekst).trim().split(/\s+/)
        .map(w => [...w].map(c => T9[c] || '').filter(Boolean).join(' '))
        .join(' / ');
    }
  },
  anagram: {
    naam: 'Anagram (husselen)', opties: [],
    maak(tekst) {
      const letters = [...normaliseerLetters(tekst).replace(/[^A-Z]/g, '')];
      if (letters.length < 2) return letters.join('');
      let res;
      let pogingen = 0;
      do {
        res = [...letters];
        for (let i = res.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [res[i], res[j]] = [res[j], res[i]];
        }
        pogingen++;
      } while (res.join('') === letters.join('') && pogingen < 20);
      return res.join('');
    }
  },
  omgekeerd: {
    naam: 'Achterstevoren', opties: [],
    maak(tekst) { return [...tekst].reverse().join(''); }
  },
  klinkers: {
    naam: 'Ontbrekende letters', opties: [{ id: 'modus', label: 'Weglaten', type: 'select', standaard: 'klinkers',
      keuzes: [['klinkers', 'Klinkers'], ['om-en-om', 'Elke 2e letter'], ['medeklinkers', 'Medeklinkers']] }],
    maak(tekst, o) {
      const t = tekst.toUpperCase();
      if (o.modus === 'om-en-om') {
        let n = 0;
        return [...t].map(c => (/[A-Z]/.test(c) ? (n++ % 2 === 1 ? '_' : c) : c)).join('');
      }
      if (o.modus === 'medeklinkers') return t.replace(/[B-DF-HJ-NP-TV-Z]/g, '_');
      return t.replace(/[AEIOUY]/g, '_');
    }
  },
  acrostichon: {
    naam: 'Acrostichon-sjabloon', opties: [],
    maak(tekst) {
      const letters = [...normaliseerLetters(tekst).replace(/[^A-Z]/g, '')];
      return letters.map(l => `${l}...  (schrijf een zin die met "${l}" begint)`).join('\n');
    }
  },
  pigpen: {
    naam: 'Vrijmetselaarscode (afbeelding)', opties: [], svg: true,
    maak(tekst) { return pigpenSVG(tekst); }
  }
};

// Pigpen: A-I rooster, J-R rooster met stip, S-V kruis, W-Z kruis met stip.
function pigpenLetterSVG(letter, x) {
  const i = ALFABET.indexOf(letter);
  if (i < 0) return '';
  const lijnen = [];
  let stip = null;
  const L = (x1, y1, x2, y2) => lijnen.push(`<line x1="${x + x1}" y1="${y1}" x2="${x + x2}" y2="${y2}"/>`);
  if (i < 18) {
    const k = i % 9;
    const r = Math.floor(k / 3), c = k % 3;
    if (r > 0) L(4, 4, 36, 4);
    if (r < 2) L(4, 36, 36, 36);
    if (c > 0) L(4, 4, 4, 36);
    if (c < 2) L(36, 4, 36, 36);
    if (i >= 9) stip = [20, 20];
  } else {
    const k = (i - 18) % 4;
    if (k === 0) { L(4, 4, 20, 34); L(20, 34, 36, 4); }       // boven: V
    if (k === 1) { L(4, 4, 34, 20); L(34, 20, 4, 36); }       // links: >
    if (k === 2) { L(36, 4, 6, 20); L(6, 20, 36, 36); }       // rechts: <
    if (k === 3) { L(4, 36, 20, 6); L(20, 6, 36, 36); }       // onder: ^
    if (i >= 22) stip = k === 0 ? [20, 14] : k === 1 ? [14, 20] : k === 2 ? [26, 20] : [20, 26];
  }
  return lijnen.join('') + (stip ? `<circle cx="${x + stip[0]}" cy="${stip[1]}" r="3" fill="currentColor" stroke="none"/>` : '');
}

function pigpenSVG(tekst) {
  const letters = [...normaliseerLetters(tekst)];
  let x = 0;
  let inhoud = '';
  for (const l of letters) {
    if (l === ' ') { x += 24; continue; }
    if (!ALFABET.includes(l)) continue;
    inhoud += pigpenLetterSVG(l, x);
    x += 48;
  }
  const breedte = Math.max(x, 40);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${breedte + 8} 48" width="${breedte + 8}" height="48" class="pigpen" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none">${inhoud}</svg>`;
}

// Klassieke sleutel: twee #-roosters en twee X-en, met de letters erin.
function pigpenSleutelSVG() {
  const lijn = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  const tekst = (x, y, t) => `<text x="${x}" y="${y}" font-size="15" text-anchor="middle" dominant-baseline="central" stroke="none" fill="currentColor" font-family="sans-serif" font-weight="700">${t}</text>`;
  const stip = (x, y) => `<circle cx="${x}" cy="${y}" r="3" fill="currentColor" stroke="none"/>`;
  let s = '';
  // Twee roosters
  [[0, 0], [110, 9]].forEach(([ox, start]) => {
    s += lijn(ox + 30, 0, ox + 30, 90) + lijn(ox + 60, 0, ox + 60, 90) + lijn(ox, 30, ox + 90, 30) + lijn(ox, 60, ox + 90, 60);
    for (let k = 0; k < 9; k++) {
      const cx = ox + 15 + (k % 3) * 30, cy = 15 + Math.floor(k / 3) * 30;
      s += tekst(cx - (start ? 5 : 0), cy, ALFABET[start + k]);
      if (start) s += stip(cx + 7, cy);
    }
  });
  // Twee kruisen
  [[220, 18], [330, 22]].forEach(([ox, start]) => {
    s += lijn(ox + 10, 0, ox + 80, 90) + lijn(ox + 80, 0, ox + 10, 90);
    const pos = [[45, 14], [22, 45], [68, 45], [45, 76]]; // boven, links, rechts, onder
    pos.forEach(([x, y], k) => {
      const dx = start === 22 ? (k === 1 ? -6 : k === 2 ? 6 : 0) : 0;
      const dy = start === 22 ? (k === 0 ? -6 : k === 3 ? 6 : 0) : 0;
      s += tekst(ox + x + dx, y + dy, ALFABET[start + k]);
      if (start === 22) s += stip(ox + x - dx * 1.6 + (k === 0 || k === 3 ? 0 : 0), y - dy * 1.6);
    });
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 432 100" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" fill="none">${s}</svg>`;
}
