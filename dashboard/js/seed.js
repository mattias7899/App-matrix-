/* HQ dashboard: vaste lijsten, standaardwaarden en voorbeelddata.
   Alles hier is algemeen en publiek: je eigen gegevens komen in je eigen opslag, nooit in dit bestand. */
(() => {
'use strict';
const HQ = window.HQ = window.HQ || {};

/* datums relatief aan vandaag, zodat voorbeelden altijd actueel ogen */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const D = n => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const CM = n => { const d = D(-n); return d.slice(0, 7) === ymd(new Date()).slice(0, 7) ? d : ymd(new Date()).slice(0, 8) + '01'; };
const M = n => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
let seq = 0;
const id = p => p + 's' + (++seq).toString(36);
const sid = (p, s) => p + '-' + String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ---------- vaste lijsten ---------- */
HQ.BRANDS = [
  {id: 'keycity', l: 'KeyCity', c: '#d63b23'},
  {id: 'speelkot', l: "'t Speelkot", c: '#0e8255'},
  {id: 'hiveflow', l: 'HiveFlow Media', c: '#f3a817'},
  {id: 'atlas', l: 'Hidden Atlas', c: '#0c6a71'},
  {id: 'prive', l: 'Privé', c: '#2e54cc'}
];
HQ.CHANNELS = ['Instagram', 'TikTok', 'YouTube', 'Facebook', 'LinkedIn', 'Website', 'Nieuwsbrief'];
HQ.CONTENT_STATUS = [
  {id: 'idee', title: 'Idee', color: '#6c7078'},
  {id: 'productie', title: 'In productie', color: '#f3a817'},
  {id: 'gepland', title: 'Ingepland', color: '#2e54cc'},
  {id: 'gepost', title: 'Gepubliceerd', color: '#0e8255'}
];
HQ.ATLAS_CATS = [
  {id: 'natuur', l: 'Natuur', c: '#2f8a3e'},
  {id: 'water', l: 'Water', c: '#1689b8'},
  {id: 'uitzicht', l: 'Uitzicht', c: '#5a64d8'},
  {id: 'kasteel', l: 'Kasteel of ruïne', c: '#8b4dbf'},
  {id: 'abdij', l: 'Abdij of klooster', c: '#a86a1f'},
  {id: 'oorlog', l: 'Oorlogserfgoed', c: '#5f6b2e'},
  {id: 'verlaten', l: 'Verlaten plek', c: '#4d525b'},
  {id: 'onder', l: 'Ondergronds', c: '#2c3e7a'},
  {id: 'dorp', l: 'Dorp of straatje', c: '#d9682a'},
  {id: 'kunst', l: 'Kunst en curiosa', c: '#c43a78'},
  {id: 'eten', l: 'Eten en drinken', c: '#c0392b'}
];
HQ.ATLAS_STATUS = [
  {id: 'idee', l: 'Te bezoeken'},
  {id: 'gepland', l: 'Gepland'},
  {id: 'bezocht', l: 'Bezocht'},
  {id: 'gepost', l: 'Gepost'}
];
HQ.ACT_CATS = [
  {id: 'buiten', l: 'Buiten'}, {id: 'binnen', l: 'Binnen'}, {id: 'uitstap', l: 'Uitstap'},
  {id: 'creatief', l: 'Creatief'}, {id: 'sport', l: 'Sport'}, {id: 'eten', l: 'Eten en drinken'}
];
HQ.COSTS = ['Gratis', '€', '€€', '€€€'];
HQ.SEASONS = [{id: '', l: 'Heel het jaar'}, {id: 'lente', l: 'Lente'}, {id: 'zomer', l: 'Zomer'}, {id: 'herfst', l: 'Herfst'}, {id: 'winter', l: 'Winter'}];

/* ---------- Hidden Atlas: startlijst (ligging bij benadering, controleer ter plaatse) ---------- */
const PROV = {WV: 'West-Vlaanderen', OV: 'Oost-Vlaanderen', AN: 'Antwerpen', LI: 'Limburg', VB: 'Vlaams-Brabant', BR: 'Brussel', WB: 'Waals-Brabant', HE: 'Henegouwen', NA: 'Namen', LU: 'Luik', LX: 'Luxemburg'};
const TOWN = {WV: 'Knokke-Heist Diksmuide Westvleteren Heuvelland Oostende Brugge Damme De_Panne', OV: 'Deinze Beveren Geraardsbergen Gent',
  AN: 'Kalmthout Antwerpen Willebroek Lier Westerlo', LI: 'Lommel Maasmechelen Bilzen', VB: 'Halle Holsbeek Beersel Lennik Leuven Meise',
  BR: 'Oudergem Sint-Gillis', WB: 'Villers-la-Ville Eigenbrakel', HE: 'Thuin Boussu Le_Roeulx Chimay', NA: 'Dinant Onhaye Anhée Han-sur-Lesse Hastière Celles',
  LU: 'Waimes Jalhay Stavelot Aywaille Theux Ans Bitsingen Ferrières', LX: 'Durbuy Florenville Bouillon La_Roche-en-Ardenne'};
const provOf = town => { for (const [k, v] of Object.entries(TOWN)) if (v.split(' ').map(t => t.replace(/_/g, ' ')).includes(town)) return PROV[k]; return ''; };
const P = (name, town, lat, lng, cat, desc, tip = '') => ({id: sid('l', name), name, town, prov: provOf(town), lat, lng, cat, status: 'idee', desc, tip, rating: 0, link: '', tags: [], added: '', source: 'start'});
const PLACES = [
  P('Het Zwin', 'Knokke-Heist', 51.3617, 3.3620, 'natuur', 'Getijdengebied met slikken en schorren op de grens met Nederland. Een vogelparadijs, met ooievaars in het natuurpark.', 'Kom rond hoogtij voor de meeste vogels.'),
  P('Dodengang', 'Diksmuide', 51.0478, 2.8444, 'oorlog', 'Bewaarde loopgraaf uit de Eerste Wereldoorlog langs de IJzer, met zandzakken die in beton zijn nagebouwd.', 'Combineer met de IJzertoren in Diksmuide.'),
  P('Sint-Sixtusabdij', 'Westvleteren', 50.8960, 2.7210, 'abdij', 'Trappistenabdij waar het Westvleteren-bier gebrouwen wordt. Aan de overkant ligt bezoekerscafé In de Vrede.', 'De abdij zelf is niet te bezoeken, het café wel.'),
  P('Kemmelberg', 'Heuvelland', 50.7820, 2.8170, 'uitzicht', 'Kasseiklim met uitkijktoren, Frans ossuarium en een weids zicht over de Westhoek.', 'Mooi bij zonsondergang.'),
  P('Atlantikwall Raversyde', 'Oostende', 51.1990, 2.8560, 'oorlog', 'Openluchtmuseum met bunkers, geschutstellingen en gangen uit beide wereldoorlogen in de duinen.', 'Open van het voorjaar tot de herfst.'),
  P('Fort Napoleon', 'Oostende', 51.2338, 2.9310, 'oorlog', 'Vijfhoekig fort uit 1811, verstopt in de duinen van Oosteroever.', 'Combineer met een strandwandeling.'),
  P('Lissewege', 'Brugge', 51.2964, 3.1960, 'dorp', 'Het witte dorp: witgekalkte huisjes, een vaartje en een opvallend grote kerktoren.', 'Wandel door naar de abdijschuur Ter Doest.'),
  P('Damme', 'Damme', 51.2514, 3.2817, 'dorp', 'Middeleeuws stadje aan de vaart naar Brugge, met gotisch stadhuis en boekenwinkeltjes.', 'Fiets langs de Damse Vaart tussen de populieren.'),
  P('Duinen van de Westhoek', 'De Panne', 51.0890, 2.5600, 'natuur', 'Wilde duinen met stuifzand en paraboolduinen tegen de Franse grens.', 'Volg een bewegwijzerde wandeling vanaf De Panne.'),
  P('Kasteel van Ooidonk', 'Deinze', 51.0153, 3.5786, 'kasteel', 'Waterkasteel in Spaans-Vlaamse renaissancestijl in een bocht van de Leie, nog altijd bewoond.', 'Het park is vrij toegankelijk.'),
  P('Doel', 'Beveren', 51.3114, 4.2611, 'verlaten', 'Polderdorp tussen haven en kerncentrale dat grotendeels leeg kwam te staan. Bekend om de graffiti en de molen op de dijk.', 'Er wonen nog mensen: blijf buiten de panden.'),
  P('Muur van Geraardsbergen', 'Geraardsbergen', 50.7730, 3.8735, 'uitzicht', 'Legendarische kasseihelling naar de Oudenberg, met een kapel bovenaan.', 'Proef daarna een mattentaart in het centrum.'),
  P('Werregarenstraatje', 'Gent', 51.0555, 3.7250, 'kunst', 'Graffitistraatje waar iedereen legaal mag spuiten. Het ziet er elke week anders uit.'),
  P('Kalmthoutse Heide', 'Kalmthout', 51.3980, 4.4180, 'natuur', 'Grensoverschrijdend heidegebied met landduinen en vennen.', 'Paars in augustus, als de heide bloeit.'),
  P('Sint-Annatunnel', 'Antwerpen', 51.2207, 4.3978, 'onder', 'Voetgangerstunnel uit de jaren dertig onder de Schelde, met houten roltrappen.', 'Steek over naar Linkeroever voor het zicht op de skyline.'),
  P('Fort Breendonk', 'Willebroek', 51.0569, 4.3422, 'oorlog', 'Fort dat in de Tweede Wereldoorlog een gevreesd nazikamp was. Nu een beklijvend memoriaal.'),
  P('Zimmertoren', 'Lier', 51.1295, 4.5706, 'kunst', 'Toren met de Jubelklok van Louis Zimmer: wijzerplaten met maanfasen, getijden en dierenriem.', 'Combineer met het begijnhof van Lier.'),
  P('Abdij van Tongerlo', 'Westerlo', 51.1427, 4.8838, 'abdij', 'Norbertijnenabdij met een 16e-eeuwse kopie van Leonardo\'s Laatste Avondmaal.', 'Sluit af in de abdijherberg.'),
  P('Lommel Sahara', 'Lommel', 51.2360, 5.2720, 'natuur', 'Stuifzandvlakte met een meer en een uitkijktoren. Je waant je even in de woestijn.'),
  P('Mechelse Heide', 'Maasmechelen', 50.9930, 5.6330, 'natuur', 'Heide in het Nationaal Park Hoge Kempen, met zicht op de oude mijnterrils.'),
  P('Alden Biesen', 'Bilzen', 50.8665, 5.5245, 'kasteel', 'Imposante landcommanderij van de Duitse Orde met kasteel, binnenhoven en tuinen.'),
  P('Hallerbos', 'Halle', 50.6655, 4.2625, 'natuur', 'Het blauwe bos: een tapijt van wilde hyacinten tussen de beuken.', 'Bloeit meestal half april tot begin mei. Kom vroeg op de dag.'),
  P('Kasteel van Horst', 'Holsbeek', 50.9360, 4.8318, 'kasteel', 'Sprookjesachtig waterkasteel tussen vijvers in het Hageland.'),
  P('Kasteel van Beersel', 'Beersel', 50.7664, 4.3014, 'kasteel', 'Middeleeuwse burcht met drie torens, volledig omringd door water.', 'Beersel is ook geuzedorp: proef een oude geuze.'),
  P('Kasteel van Gaasbeek', 'Lennik', 50.7997, 4.1989, 'kasteel', 'Kasteel met museum, een groot park en een barokke lusttuin in het Pajottenland.'),
  P('Groot Begijnhof', 'Leuven', 50.8722, 4.6985, 'dorp', 'Een stadje in de stad: rode bakstenen huisjes en kasseistraatjes langs de Dijle.'),
  P('Plantentuin Meise', 'Meise', 50.9270, 4.3280, 'natuur', 'Grote botanische tuin met het Plantenpaleis en het kasteel van Bouchout.', 'Ideaal bij regen: de serres.'),
  P('Rood Klooster', 'Oudergem', 50.8125, 4.4256, 'abdij', 'Overblijfselen van een middeleeuwse priorij aan de vijvers in het Zoniënwoud.'),
  P('Hortamuseum', 'Sint-Gillis', 50.8242, 4.3553, 'kunst', 'Woning en atelier van Victor Horta, een hoogtepunt van de art nouveau.', 'Reserveer vooraf: het is er klein.'),
  P('Abdij van Villers', 'Villers-la-Ville', 50.5869, 4.5289, 'abdij', 'Romantische ruïnes van een cisterciënzerabdij uit de 12e eeuw.'),
  P('Leeuw van Waterloo', 'Eigenbrakel', 50.6783, 4.4044, 'oorlog', 'Kunstmatige heuvel met een leeuw bovenop het slagveld van 1815. Honderden treden, groot uitzicht.'),
  P('Abdij van Aulne', 'Thuin', 50.3535, 4.3175, 'abdij', 'Indrukwekkende abdijruïnes in een bocht van de Samber.'),
  P('Grand-Hornu', 'Boussu', 50.4352, 3.8378, 'kunst', '19e-eeuws mijncomplex met arbeiderswijk, nu een museum voor hedendaagse kunst.'),
  P('Scheepslift van Strépy-Thieu', 'Le Roeulx', 50.4708, 4.1350, 'water', 'Reusachtige scheepslift die boten tientallen meters optilt.', 'Bekijk ook de oude hydraulische liften van het Centrumkanaal.'),
  P('Kasteel van Walzin', 'Dinant', 50.2183, 4.9334, 'kasteel', 'Sprookjeskasteel hoog op een rots boven de Lesse.', 'Het mooiste zicht heb je vanuit een kajak op de Lesse.'),
  P('Ruïne van Montaigle', 'Onhaye', 50.2831, 4.7964, 'kasteel', 'Burchtruïne op een rotsspoor in de vallei van de Molignée.'),
  P('Tuinen van Annevoie', 'Anhée', 50.3485, 4.8410, 'water', 'Historische tuinen met fonteinen en watervallen die zonder pompen werken.'),
  P('Grotten van Han', 'Han-sur-Lesse', 50.1240, 5.1870, 'onder', 'Druipsteengrotten waar de Lesse onder de heuvel verdwijnt.'),
  P('Kasteel van Freÿr', 'Hastière', 50.2230, 4.8942, 'kasteel', 'Renaissancekasteel aan de Maas met Franse tuinen en eeuwenoude oranjebomen.'),
  P('Kasteel van Vêves', 'Celles', 50.2272, 5.0042, 'kasteel', 'Middeleeuws kasteel met puntige torentjes op een rots.'),
  P('Rots Bayard', 'Dinant', 50.2512, 4.9130, 'uitzicht', 'Hoge rotsnaald langs de Maas, volgens de legende gespleten door het ros Beiaard.'),
  P('Burcht Reinhardstein', 'Waimes', 50.4486, 6.1006, 'kasteel', 'Burcht boven de vallei van de Warche, dicht bij de stuwdam van Robertville.'),
  P('Signal de Botrange', 'Waimes', 50.5014, 6.0928, 'uitzicht', 'Hoogste punt van België, midden in de Hoge Venen.', 'Wandel over de vlonderpaden door het veen.'),
  P('Gileppestuwdam', 'Jalhay', 50.5867, 5.9710, 'water', 'Stuwdam met een enorme stenen leeuw en een uitkijktoren.'),
  P('Waterval van Coo', 'Stavelot', 50.3918, 5.8785, 'water', 'Bekende waterval aan de Amblève, deels ontstaan door een kunstmatige doorsteek.'),
  P('Ninglinspo', 'Aywaille', 50.4567, 5.7200, 'water', 'Bergbeek met natuurlijke poelen zoals de Bain de Vénus. Een avontuurlijke wandeling over rotsen.', 'Stevige schoenen aan.'),
  P('Burcht van Franchimont', 'Theux', 50.5278, 5.8192, 'kasteel', 'Burchtruïne met kazematten om zelf te verkennen.', 'Neem een zaklamp mee voor de gangen.'),
  P('Fort de Loncin', 'Ans', 50.6685, 5.4882, 'oorlog', 'Fort dat in 1914 ontplofte. De meeste soldaten liggen er nog begraven. Aangrijpend en goed bewaard.'),
  P('Fort Eben-Emael', 'Bitsingen', 50.7975, 5.6785, 'oorlog', 'Ooit een van de sterkste forten ter wereld, in 1940 snel ingenomen door luchtlandingstroepen. Kilometers gangen.', 'Enkel op bepaalde dagen open.'),
  P('Ruïne van Logne', 'Ferrières', 50.4094, 5.5681, 'kasteel', 'Burchtruïne op een rots boven de Ourthe.'),
  P('Durbuy', 'Durbuy', 50.3523, 5.4561, 'dorp', 'Piepklein stadje met kasseistraatjes en een park vol gesnoeide buxusfiguren.'),
  P('Abdij van Orval', 'Florenville', 49.6394, 5.3486, 'abdij', 'Trappistenabdij met middeleeuwse ruïnes en de legende van de ring in de bron.', 'Proef een Orval in de herberg naast de abdij.'),
  P('Kasteel van Bouillon', 'Bouillon', 49.7934, 5.0650, 'kasteel', 'Middeleeuwse burcht van Godfried van Bouillon, hoog boven de Semois.'),
  P('Tombeau du Géant', 'Bouillon', 49.8142, 5.0281, 'uitzicht', 'Beroemd uitzichtpunt op een reuzenmeander van de Semois.'),
  P('Rochehaut', 'Bouillon', 49.8385, 5.0080, 'uitzicht', 'Dorp op een klif met zicht op de Semoislus bij Frahan.'),
  P('La Roche-en-Ardenne', 'La Roche-en-Ardenne', 50.1830, 5.5755, 'dorp', 'Ardens stadje in een bocht van de Ourthe, met een burchtruïne erboven.'),
  P('Abdij van Scourmont', 'Chimay', 50.0152, 4.3180, 'abdij', 'De trappistenabdij van Chimay, met een rustige abdijkerk en tuin.', 'Proef bier en kaas in de herberg vlakbij.'),
  P('Abdij van Maredsous', 'Anhée', 50.2986, 4.7664, 'abdij', 'Neogotische benedictijnenabdij, bekend om haar kaas en bier.')
];

/* ---------- Thuis: budgetrecepten (voor 2 personen, kosten zijn een schatting) ---------- */
const R = (name, cost, time, tags, ing) => ({id: sid('r', name), name, cost, time, tags, ing, note: ''});
const RECIPES = [
  R('Spaghetti bolognese', 5.5, 30, ['pasta', 'kindvriendelijk'], ['250 g spaghetti', '300 g gehakt', '1 ui', '1 teen look', '1 blik tomatenblokjes', '1 wortel', '50 g geraspte kaas']),
  R('Stoemp met worst', 5, 35, ['Belgisch'], ['600 g aardappelen', '300 g wortelen', '1 ui', '2 braadworsten', '1 scheut melk']),
  R('Linzensoep met brood', 3, 30, ['veggie', 'soep'], ['200 g rode linzen', '1 ui', '2 wortelen', '1 blik tomatenblokjes', '1 bouillonblokje', '1 stokbrood']),
  R('Kipcurry met rijst', 6, 30, ['rijst'], ['300 g kipfilet', '1 ui', '1 paprika', '200 ml kokosmelk', '2 el currypasta', '150 g rijst']),
  R('Pannenkoeken', 2.5, 30, ['veggie', 'kindvriendelijk'], ['250 g bloem', '3 eieren', '500 ml melk', '1 pak suiker', '1 stuk boter']),
  R('Witloof met ham en kaassaus', 6.5, 45, ['Belgisch', 'oven'], ['4 stronken witloof', '4 plakken ham', '40 g boter', '40 g bloem', '500 ml melk', '100 g geraspte kaas', '600 g aardappelen']),
  R('Balletjes in tomatensaus met frietjes', 6, 45, ['Belgisch', 'kindvriendelijk'], ['400 g gehakt', '1 ui', '1 blik tomatenblokjes', '750 g diepvriesfrieten']),
  R('Chili sin carne', 4, 30, ['veggie'], ['1 blik kidneybonen', '1 blik maïs', '1 blik tomatenblokjes', '1 ui', '1 paprika', '150 g rijst']),
  R('Gebakken rijst met ei en groenten', 3.5, 20, ['veggie', 'snel'], ['150 g rijst', '3 eieren', '300 g diepvries wokgroenten', '1 fles sojasaus']),
  R('Omelet met groenten en brood', 3.5, 15, ['veggie', 'snel'], ['5 eieren', '1 paprika', '1 ui', '50 g geraspte kaas', '1 stokbrood']),
  R('Macaroni met ham en kaas', 4, 30, ['pasta', 'kindvriendelijk', 'oven'], ['250 g macaroni', '150 g hamblokjes', '40 g boter', '40 g bloem', '500 ml melk', '100 g geraspte kaas']),
  R('Ovenschotel met prei en spek', 5, 45, ['oven'], ['600 g aardappelen', '2 preien', '150 g spekblokjes', '200 ml room', '50 g geraspte kaas']),
  R('Wraps met kip en groenten', 6, 20, ['snel'], ['6 wraps', '300 g kipreepjes', '1 paprika', '1 ui', '1 krop ijsbergsla', '1 pot salsa']),
  R('Groentesoep met balletjes', 4, 40, ['soep', 'kindvriendelijk'], ['1 pak soepgroenten', '200 g gehakt', '1 bouillonblokje', '1 stokbrood']),
  R('Shakshuka met brood', 4, 25, ['veggie'], ['4 eieren', '1 blik tomatenblokjes', '1 paprika', '1 ui', '1 stokbrood']),
  R('Pasta met spinazie en feta', 5, 20, ['pasta', 'veggie', 'snel'], ['250 g pasta', '300 g diepvriesspinazie', '100 g feta', '1 teen look', '100 ml room']),
  R('Kip met appelmoes en frietjes', 6, 40, ['Belgisch', 'kindvriendelijk'], ['4 kippenboutjes', '1 pot appelmoes', '750 g diepvriesfrieten']),
  R('Quiche met prei en kaas', 5, 50, ['veggie', 'oven'], ['1 rol bladerdeeg', '2 preien', '3 eieren', '200 ml room', '100 g geraspte kaas']),
  R('Pasta met tonijn en tomaat', 4, 20, ['pasta', 'snel'], ['250 g pasta', '1 blik tonijn', '1 blik tomatenblokjes', '1 ui']),
  R('Gehaktbrood met puree en boontjes', 6, 60, ['Belgisch', 'oven'], ['400 g gehakt', '1 ei', '1 pak paneermeel', '600 g aardappelen', '300 g sperziebonen']),
  R('Curry met kikkererwten', 4, 30, ['veggie', 'rijst'], ['1 blik kikkererwten', '200 ml kokosmelk', '1 blik tomatenblokjes', '1 ui', '150 g rijst', '100 g spinazie']),
  R('Croque monsieur met slaatje', 4, 15, ['snel', 'kindvriendelijk'], ['8 sneden brood', '4 plakken ham', '4 plakken kaas', '1 krop sla']),
  R('Vispakketje met rijst', 7, 30, ['vis', 'oven'], ['2 stukken witvis', '1 courgette', '1 citroen', '150 g rijst']),
  R('Zelfgemaakte pizza', 5, 40, ['kindvriendelijk', 'oven'], ['1 pak pizzadeeg', '1 blik tomatenblokjes', '1 bol mozzarella', '100 g hamblokjes', '1 paprika']),
  R('Restjesdag', 0, 15, ['gratis'], [])
];

/* ---------- Thuis: activiteiten ---------- */
const A = (title, cat, cost, season, dur, notes = '') => ({id: sid('a', title), title, cat, cost, season, dur, notes, place: '', done: false, date: '', fav: false});
const ACTIVITIES = [
  A('Picknick in het park', 'buiten', 0, 'zomer', '2 uur', 'Neem een deken, broodjes en een spel mee.'),
  A('Strandwandeling met een wafel', 'buiten', 1, '', '2 uur'),
  A('Spelletjesavond thuis', 'binnen', 0, '', 'avond', 'Haal een vergeten spel van de plank.'),
  A('Filmavond met zelfgemaakte popcorn', 'binnen', 0, '', 'avond'),
  A('Fietstocht langs de fietsknooppunten', 'sport', 0, '', 'halve dag', 'Stippel een lus uit van 25 tot 40 km.'),
  A('Gratis museumdag', 'uitstap', 0, '', 'halve dag', 'Veel musea zijn één dag per maand gratis. Kijk op de site van je stad.'),
  A('Een plek uit Hidden Atlas bezoeken', 'uitstap', 1, '', 'hele dag', 'Laat de dobbelsteen in het tabblad Hidden Atlas kiezen.'),
  A('Kookavond: een gerecht uit een ander land', 'eten', 1, '', 'avond'),
  A('Bibliotheek: boeken, strips en spellen lenen', 'binnen', 0, '', '1 uur'),
  A('Zwemmen', 'sport', 1, '', '2 uur'),
  A('Kajakken op de Lesse', 'uitstap', 3, 'zomer', 'hele dag'),
  A('Zonsondergang aan zee met frietjes', 'eten', 1, '', 'avond'),
  A('Boerenmarkt bezoeken', 'eten', 1, '', '2 uur'),
  A('Kringwinkel-uitdaging: het gekste ding voor €5', 'creatief', 1, '', '2 uur'),
  A('Sterrenkijken op een donkere plek', 'buiten', 0, '', 'avond', 'Check vooraf of het helder wordt.'),
  A('Escape room', 'binnen', 2, '', '2 uur'),
  A('Zelf pizza\'s maken', 'eten', 1, '', 'avond'),
  A('Boulderen in een klimzaal', 'sport', 2, '', '2 uur'),
  A('Kerstmarkt bezoeken', 'uitstap', 1, 'winter', 'avond'),
  A('Schaatsen op een ijsbaan', 'sport', 2, 'winter', '2 uur'),
  A('Paddenstoelenwandeling in het bos', 'buiten', 0, 'herfst', '2 uur'),
  A('Bloesemwandeling in Haspengouw', 'buiten', 0, 'lente', 'halve dag'),
  A('Aardbeien plukken', 'buiten', 1, 'zomer', '2 uur'),
  A('Kinderboerderij of dierenpark', 'uitstap', 1, '', 'halve dag'),
  A('Treinuitstap met weekendkorting', 'uitstap', 2, '', 'hele dag', 'Kies een stad waar je nog nooit was.'),
  A('Samen iets bouwen of knutselen', 'creatief', 0, '', '2 uur'),
  A('Pannenkoekennamiddag met vrienden', 'eten', 1, '', 'halve dag'),
  A('Wandeling door een begijnhof en koffie achteraf', 'buiten', 1, '', '2 uur')
];

/* ---------- standaardwaarden (vorm van elk onderdeel) ---------- */
const CRM_COLS = [
  {id: 'lead', title: 'Lead', color: '#6c7078', kind: 'open'},
  {id: 'contact', title: 'Contact gelegd', color: '#f3a817', kind: 'open'},
  {id: 'gesprek', title: 'Gesprek', color: '#2e54cc', kind: 'open'},
  {id: 'offerte', title: 'Offerte', color: '#b52f6c', kind: 'open'},
  {id: 'klant', title: 'Klant', color: '#0e8255', kind: 'won'},
  {id: 'archief', title: 'Archief', color: '#6c7078', kind: 'closed'}
];
const KC_COLS = [
  {id: 'idee', title: 'Te benaderen', color: '#6c7078'},
  {id: 'contact', title: 'Contact gelegd', color: '#f3a817'},
  {id: 'gesprek', title: 'In gesprek', color: '#2e54cc'},
  {id: 'akkoord', title: 'Akkoord', color: '#0e8255'},
  {id: 'nee', title: 'Afgehaakt', color: '#6c7078'}
];
const CATS = [
  {id: 'boodschappen', name: 'Boodschappen', limit: 450, color: '#0e8255', type: 'uit'},
  {id: 'wonen', name: 'Wonen', limit: 0, color: '#2e54cc', type: 'uit'},
  {id: 'energie', name: 'Energie en water', limit: 0, color: '#0c6a71', type: 'uit'},
  {id: 'vervoer', name: 'Vervoer', limit: 150, color: '#f3a817', type: 'uit'},
  {id: 'vrijetijd', name: 'Vrije tijd', limit: 120, color: '#b52f6c', type: 'uit'},
  {id: 'abo', name: 'Abonnementen', limit: 60, color: '#6b5bd6', type: 'uit'},
  {id: 'gezondheid', name: 'Gezondheid', limit: 50, color: '#d63b23', type: 'uit'},
  {id: 'kleding', name: 'Kleding', limit: 50, color: '#a86a1f', type: 'uit'},
  {id: 'cadeaus', name: 'Cadeaus', limit: 40, color: '#c43a78', type: 'uit'},
  {id: 'overig', name: 'Overig', limit: 60, color: '#6c7078', type: 'uit'},
  {id: 'loon', name: 'Inkomen', limit: 0, color: '#0e8255', type: 'in'},
  {id: 'extra', name: 'Extra inkomsten', limit: 0, color: '#2f8a3e', type: 'in'}
];

HQ.DEFAULTS = {
  settings: {name: '', city: 'Brussel', lat: 50.8467, lng: 4.3525, aiModel: 'gpt-4o-mini', theme: 'auto', focus: '',
    ceoSheetId: '', links: [], live: {shopify: true, sheets: true, calendar: true}},
  keycity: {launch: {date: '', label: 'Lancering'}, projectIds: '', milestones: [], tasks: [], columns: KC_COLS, partners: [], stops: [], notes: ''},
  shop: {target: 1000, months: [], orders: [], top: [], stock: {value: 0, units: 0, note: ''}, projects: [], events: [], lastImport: ''},
  crm: {goal: {clients: 3, fee: 350}, columns: CRM_COLS, cards: [], ideas: []},
  atlas: {locations: []},
  content: {items: []},
  home: {persons: 2, foodBudget: 70, categories: CATS, tx: [], fixed: [], goals: [], recipes: RECIPES, plan: {}, shopping: [], activities: ACTIVITIES}
};
HQ.KEEP_ON_CLEAR = {
  keycity: ['launch', 'columns', 'projectIds'],
  shop: ['target'],
  crm: ['goal', 'columns'],
  home: ['persons', 'foodBudget', 'categories', 'recipes', 'activities']
};

/* ---------- voorbeelddata (verzonnen) ---------- */
const now = new Date().toISOString();
const C = (col, order, title, extra) => Object.assign({id: id('c'), col, order, title, contact: '', email: '', phone: '', website: '', place: '', service: '', value: 0, recurring: false, prio: 'normaal', nextAction: '', nextDate: '', tags: [], notes: '', log: [], created: now}, extra);
const SEED = {
  settings: {},
  keycity: {
    _sample: true,
    launch: {date: D(115), label: 'Lancering stadsspel'},
    milestones: [
      {id: id('m'), title: 'Route verkend', date: D(-24), done: true, note: ''},
      {id: id('m'), title: 'Eerste testronde', date: D(-10), done: true, note: 'Wandeling bleek te kort.'},
      {id: id('m'), title: 'Extra opdrachten klaar', date: D(9), done: false, note: ''},
      {id: id('m'), title: 'Tweede test met horeca-eindpunt', date: D(24), done: false, note: ''},
      {id: id('m'), title: 'Teambuilding-pilot', date: D(70), done: false, note: ''},
      {id: id('m'), title: 'Lancering', date: D(115), done: false, note: ''}
    ],
    tasks: [
      {id: id('t'), title: 'Drie extra opdrachten bedenken voor de lus', due: D(-2), done: false, note: ''},
      {id: id('t'), title: 'One-pager voor horecapartners nalezen', due: D(3), done: false, note: ''},
      {id: id('t'), title: 'Prijs bepalen voor teambuildings', due: D(12), done: false, note: ''},
      {id: id('t'), title: 'Testgroep van 4 vrienden uitnodigen', due: D(16), done: false, note: ''},
      {id: id('t'), title: 'Locaties fotograferen', due: D(-12), done: true, note: ''}
    ],
    partners: [
      {id: id('p'), col: 'idee', order: 10, title: 'Café aan het eindpunt', kind: 'horeca', contact: '', phone: '', email: '', nextAction: 'Langsgaan met de one-pager', nextDate: D(24), notes: '', log: []},
      {id: id('p'), col: 'contact', order: 10, title: 'Dealplatform', kind: 'verkoop', contact: '', phone: '', email: '', nextAction: 'Commissie navragen', nextDate: D(5), notes: '', log: []},
      {id: id('p'), col: 'gesprek', order: 10, title: 'Bedrijf voor teambuilding-pilot', kind: 'teambuilding', contact: '', phone: '', email: '', nextAction: 'Pilotdatum voorstellen', nextDate: D(14), notes: '', log: []},
      {id: id('p'), col: 'idee', order: 20, title: 'Toeristische dienst', kind: 'pers', contact: '', phone: '', email: '', nextAction: '', nextDate: '', notes: '', log: []}
    ],
    stops: [
      {id: id('s'), name: 'Grote Markt', lat: 50.8467, lng: 4.3525, note: 'Startpunt', status: 'getest', order: 1},
      {id: id('s'), name: 'Galerij van de Koningin', lat: 50.8481, lng: 4.3545, note: '', status: 'getest', order: 2},
      {id: id('s'), name: 'Kathedraal', lat: 50.8480, lng: 4.3601, note: '', status: 'idee', order: 3},
      {id: id('s'), name: 'Kunstberg', lat: 50.8437, lng: 4.3568, note: 'Uitzicht over de stad', status: 'idee', order: 4},
      {id: id('s'), name: 'Zavel', lat: 50.8401, lng: 4.3555, note: 'Eindpunt bij een café', status: 'idee', order: 5}
    ],
    notes: 'Ideeën: puzzel met de klokken, verborgen symbool op een gevel, eindpunt met een drankje.'
  },
  shop: {
    _sample: true,
    target: 1000,
    months: [-11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0].map((n, i) => ({m: M(n), sales: [620, 540, 710, 480, 390, 450, 520, 610, 680, 830, 1120, 540][i], orders: [14, 12, 16, 11, 9, 10, 12, 14, 15, 19, 26, 12][i]})),
    orders: [
      {id: id('o'), name: '#1043', date: D(-1), total: 54.9, status: 'open', items: '2 × bordspel'},
      {id: id('o'), name: '#1042', date: D(-3), total: 24.5, status: 'open', items: '1 × kaartspel'},
      {id: id('o'), name: '#1041', date: D(-5), total: 89, status: 'klaar', items: '3 × spel'}
    ],
    top: [
      {title: 'Familiespel', qty: 9, sales: 269.1},
      {title: 'Kaartspel', qty: 14, sales: 210},
      {title: 'Uitbreiding', qty: 5, sales: 124.5}
    ],
    stock: {value: 4200, units: 180, note: 'Schatting op aankoopprijs'},
    projects: [
      {id: id('j'), title: 'Webshop opfrissen', status: 'Lopend', due: D(30), note: ''},
      {id: id('j'), title: 'Stand op een spellenbeurs', status: 'Idee', due: '', note: ''}
    ],
    events: [
      {id: id('e'), title: 'Spellenbeurs', date: D(40), place: 'Gent', note: 'Standprijs navragen', link: ''},
      {id: id('e'), title: 'Kerstmarkt', date: D(12), place: '', note: '', link: ''}
    ]
  },
  crm: {
    _sample: true,
    cards: [
      C('lead', 10, 'Bakkerij De Zon', {service: 'Social media', value: 350, recurring: true, nextAction: 'Via gemeenschappelijke kennis voorstellen', nextDate: D(6), place: 'Gent', tags: ['netwerk']}),
      C('lead', 20, 'Fietsenwinkel Trap', {service: 'Korte video\'s', value: 250, place: 'Brugge'}),
      C('contact', 10, 'Yogastudio Adem', {service: 'Social media', value: 350, recurring: true, nextAction: 'Voorbeelden sturen', nextDate: D(-1), prio: 'hoog'}),
      C('gesprek', 10, 'Restaurant Het Anker', {service: 'Social media + foto\'s', value: 400, recurring: true, nextAction: 'Gesprek opvolgen', nextDate: D(2), log: [{t: D(-4), text: 'Kennismaking, positief over Reels.'}]}),
      C('offerte', 10, 'Brouwerij Hop', {service: '3D-animatie', value: 900, nextAction: 'Offerte nabellen', nextDate: D(4), prio: 'hoog'}),
      C('klant', 10, 'Kapsalon Knip', {service: 'Social media', value: 350, recurring: true, nextAction: 'Contentplan januari', nextDate: D(10)}),
      C('archief', 10, 'Oude klant', {service: 'Social media', value: 300, recurring: true, notes: 'Samenwerking gestopt.'})
    ],
    ideas: [
      {id: id('i'), title: '360°-foto\'s voor immo', status: 'Idee', note: 'Niche om te testen.'},
      {id: id('i'), title: 'Showreel van 30 seconden', status: 'Lopend', note: ''}
    ]
  },
  atlas: {_sample: true, locations: PLACES},
  content: {
    _sample: true,
    items: [
      {id: id('k'), title: 'Top 5 verborgen kastelen', brand: 'atlas', channel: 'Instagram', status: 'gepland', date: D(2), notes: 'Carrousel met 5 foto\'s', link: '', order: 10},
      {id: id('k'), title: 'Reel: de blauwe bossen', brand: 'atlas', channel: 'TikTok', status: 'idee', date: '', notes: 'Pas in april filmen', link: '', order: 20},
      {id: id('k'), title: 'Teaser stadsspel', brand: 'keycity', channel: 'Instagram', status: 'productie', date: D(5), notes: '', link: '', order: 10},
      {id: id('k'), title: 'Spel van de maand', brand: 'speelkot', channel: 'Facebook', status: 'gepland', date: D(8), notes: '', link: '', order: 20},
      {id: id('k'), title: 'Behind the scenes van een klantshoot', brand: 'hiveflow', channel: 'LinkedIn', status: 'gepost', date: D(-3), notes: '', link: '', order: 10},
      {id: id('k'), title: 'Kerstspecial: 3 uitstappen in de winter', brand: 'atlas', channel: 'YouTube', status: 'idee', date: '', notes: '', link: '', order: 30}
    ]
  },
  home: {
    _sample: true,
    tx: [
      {id: id('x'), date: CM(9), desc: 'Loon', amount: 2400, cat: 'loon', type: 'in'},
      {id: id('x'), date: CM(7), desc: 'Supermarkt', amount: 86.4, cat: 'boodschappen', type: 'uit'},
      {id: id('x'), date: CM(5), desc: 'Tanken', amount: 62, cat: 'vervoer', type: 'uit'},
      {id: id('x'), date: CM(3), desc: 'Supermarkt', amount: 54.2, cat: 'boodschappen', type: 'uit'},
      {id: id('x'), date: CM(1), desc: 'Cinema', amount: 24, cat: 'vrijetijd', type: 'uit'},
      {id: id('x'), date: CM(0), desc: 'Bakker', amount: 7.8, cat: 'boodschappen', type: 'uit'}
    ],
    fixed: [
      {id: id('f'), name: 'Huur of lening', amount: 850, cat: 'wonen', day: 1},
      {id: id('f'), name: 'Energie', amount: 140, cat: 'energie', day: 5},
      {id: id('f'), name: 'Internet en gsm', amount: 55, cat: 'abo', day: 10},
      {id: id('f'), name: 'Verzekeringen', amount: 45, cat: 'wonen', day: 15},
      {id: id('f'), name: 'Streaming', amount: 13, cat: 'abo', day: 20}
    ],
    goals: [
      {id: id('g'), name: 'Buffer (6 maanden)', target: 6000, saved: 2150, date: ''},
      {id: id('g'), name: 'Zomervakantie', target: 1200, saved: 380, date: D(200)}
    ],
    plan: {},
    shopping: []
  }
};
/* een voorbeeldweekmenu */
[0, 1, 2, 3, 4].forEach((n, i) => { SEED.home.plan[D(n)] = {r: RECIPES[[0, 2, 6, 8, 16][i]].id, note: ''}; });
/* elk voorbeelditem krijgt _s, zodat "Voorbeelden wissen" alleen verzonnen dingen weghaalt */
Object.keys(SEED).forEach(doc => {
  const keep = HQ.KEEP_ON_CLEAR[doc] || [];
  Object.entries(SEED[doc]).forEach(([k, v]) => {
    if (k[0] === '_' || keep.includes(k) || !v || typeof v !== 'object') return;
    (Array.isArray(v) ? v : Object.values(v)).forEach(x => { if (x && typeof x === 'object' && !Array.isArray(x)) x._s = 1; });
  });
});
HQ.SEED = SEED;
})();
