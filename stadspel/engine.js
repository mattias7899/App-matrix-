// Logica zonder UI: versnipperen, suggesties, verhaalboog, checks, AI.

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function nieuweStop(velden = {}) {
  return {
    id: uid(), titel: '', locatie: '', locatieType: 'anders', locatieDetails: '',
    verhaal: '', puzzelType: '', opdracht: '', antwoord: '', hints: ['', '', ''],
    overgang: '', moeilijkheid: 2, eindletter: '', notities: '',
    ...velden
  };
}

// ---------- Versnipperen ----------

function splitsZinnen(tekst) {
  const m = tekst.replace(/\s+/g, ' ').trim().match(/[^.!?…]+(?:[.!?…]+["'”’)]*|$)/g);
  return (m || []).map(z => z.trim()).filter(Boolean);
}

// Verdeel een lijst stukken in n opeenvolgende groepen met zo gelijk mogelijke lengte.
// Dynamisch programmeren (lineaire partitie) op tekenlengte.
function verdeelGelijk(stukken, n) {
  const k = stukken.length;
  if (n >= k) return stukken.map(s => [s]);
  const len = stukken.map(s => s.length);
  const pre = [0];
  len.forEach(l => pre.push(pre[pre.length - 1] + l));
  const doel = pre[k] / n;
  // kost = kwadratische afwijking van het doel
  const INF = 1e18;
  const dp = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(INF));
  const terug = Array.from({ length: n + 1 }, () => new Array(k + 1).fill(0));
  dp[0][0] = 0;
  for (let g = 1; g <= n; g++) {
    for (let i = g; i <= k - (n - g); i++) {
      for (let j = g - 1; j < i; j++) {
        if (dp[g - 1][j] === INF) continue;
        const d = pre[i] - pre[j] - doel;
        const c = dp[g - 1][j] + d * d;
        if (c < dp[g][i]) { dp[g][i] = c; terug[g][i] = j; }
      }
    }
  }
  const groepen = [];
  let i = k;
  for (let g = n; g > 0; g--) {
    const j = terug[g][i];
    groepen.unshift(stukken.slice(j, i));
    i = j;
  }
  return groepen;
}

function maakTitel(tekst) {
  const woorden = tekst.replace(/[“”"'‘’]/g, '').split(/\s+/).filter(Boolean);
  const t = woorden.slice(0, 5).join(' ').replace(/[,.;:!?…]+$/, '');
  return t + (woorden.length > 5 ? '…' : '');
}

// methode: 'auto' | 'alinea' | 'markering'
function versnipperVerhaal(verhaal, aantal, methode = 'auto') {
  const tekst = (verhaal || '').replace(/\r/g, '').trim();
  if (!tekst) return [];

  const heeftMarkering = /^\s*(---+|#{1,3}\s.*|\*\*\*+)\s*$/m.test(tekst);
  if (methode === 'markering' || (methode === 'auto' && heeftMarkering)) {
    const delen = [];
    let huidige = { titel: '', regels: [] };
    for (const regel of tekst.split('\n')) {
      const kop = regel.match(/^\s*#{1,3}\s+(.*)$/);
      if (kop || /^\s*(---+|\*\*\*+)\s*$/.test(regel)) {
        if (huidige.regels.join('').trim()) delen.push(huidige);
        huidige = { titel: kop ? kop[1].trim() : '', regels: [] };
      } else {
        huidige.regels.push(regel);
      }
    }
    if (huidige.regels.join('').trim()) delen.push(huidige);
    return delen.map(d => {
      const v = d.regels.join('\n').trim();
      return { titel: d.titel || maakTitel(v), verhaal: v };
    });
  }

  const alineas = tekst.split(/\n\s*\n/).map(a => a.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  let groepen;
  if (methode === 'alinea') {
    groepen = alineas.map(a => [a]);
  } else if (alineas.length >= aantal) {
    groepen = verdeelGelijk(alineas, aantal);
  } else {
    const zinnen = splitsZinnen(tekst);
    groepen = verdeelGelijk(zinnen, Math.min(aantal, zinnen.length));
  }
  const scheiding = methode === 'alinea' || alineas.length >= aantal ? '\n\n' : ' ';
  return groepen.map(g => {
    const v = g.join(scheiding).trim();
    return { titel: maakTitel(v), verhaal: v };
  });
}

// ---------- Verhaalboog ----------

function verhaalRol(index, totaal) {
  if (totaal <= 1) return { rol: 'Alles-in-één', tip: 'Eén stop: begin, puzzel en ontknoping tegelijk.' };
  if (index === 0) return { rol: 'Intro', tip: 'Zet de missie neer: wie ben je, wat is er aan de hand, waarom haast? Houd de puzzel makkelijk.' };
  if (index === totaal - 1) return { rol: 'Finale', tip: 'Ontknoping. Laat verzamelde letters/cijfers samenkomen in een eindcode.' };
  const p = index / (totaal - 1);
  if (p < 0.4) return { rol: 'Opbouw', tip: 'Verdiep personages en de stad. Plant details waar je later op terugkomt.' };
  if (p < 0.7) return { rol: 'Wending', tip: 'Een verrassing of tegenslag: een verraad, verkeerd spoor of nieuwe tijdsdruk.' };
  return { rol: 'Climax', tip: 'Hoogste spanning en de moeilijkste puzzel, vlak voor het einde.' };
}

// ---------- Hulpfuncties tekst ----------

function normaliseer(t) {
  return (t || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function normaliseerAntwoord(t) {
  return normaliseer(t).replace(/[^a-z0-9]/g, '');
}

const STOPWOORDEN = new Set(('de het een en van in op te dat die is was zijn er niet met voor aan als ook maar om dan nog bij uit wel naar zo of door over hun hij zij ze we wij jij je ik hem haar heeft had hebben werd wordt worden kan kon zou zal moet moest al alle toen waar wat wie hoe deze dit daar hier geen meer veel nu even tot onder tussen zich zelf ons onze mijn jouw uw elk ieder iets niets niemand iemand weer want omdat terwijl nadat voordat sinds zonder tegen achter boven langs jullie julliezelf erachter alles eerder morgen gisteravond alleen iemand niemand overal staat staan zegt zeggen zien gezien komen komt gaan gaat werden geweest blijkt alsof').split(' '));

// Kandidaat-antwoorden uit een fragment: namen, getallen, opvallende lange woorden.
function antwoordKandidaten(tekst) {
  if (!tekst) return [];
  const scores = new Map();
  const add = (w, s) => scores.set(w, (scores.get(w) || 0) + s);
  // Jaartallen / getallen
  (tekst.match(/\b\d{3,4}\b/g) || []).forEach(g => add(g, 3));
  // Eigennamen: hoofdletter, niet aan zinsbegin
  const zinnen = splitsZinnen(tekst);
  zinnen.forEach(z => {
    const w = z.split(/\s+/);
    w.slice(1).forEach(x => {
      const schoon = x.replace(/[^\p{L}\-]/gu, '');
      if (schoon.length > 2 && /^\p{Lu}/u.test(schoon) && !STOPWOORDEN.has(schoon.toLowerCase())) add(schoon, 3);
    });
  });
  // Lange, herhaalde inhoudswoorden
  (tekst.toLowerCase().match(/\p{L}{6,}/gu) || []).forEach(w => {
    if (!STOPWOORDEN.has(w)) add(w, 1);
  });
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, 6)
    .map(([w]) => w);
}

// ---------- Puzzelsuggesties (offline) ----------

function suggereerPuzzels(project, stopIndex, aantal = 4) {
  const stops = project.stops;
  const stop = stops[stopIndex];
  const tekst = normaliseer(`${stop.verhaal} ${stop.titel} ${stop.locatie} ${stop.locatieDetails}`);
  const thema = normaliseer(project.thema);
  // Match aan het begin van een woord: "klok" vindt "klokkenluider", maar "orde" niet "worden".
  const bevat = (t, k) => new RegExp(`\\b${normaliseer(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t);
  const rol = verhaalRol(stopIndex, stops.length).rol;
  const doelMoeilijkheid = rol === 'Intro' ? 1 : rol === 'Climax' ? 3 : rol === 'Finale' ? 2 : (project.moeilijkheid || 2);
  const gebruik = {};
  stops.forEach(s => { if (s.puzzelType) gebruik[s.puzzelType] = (gebruik[s.puzzelType] || 0) + 1; });
  const buren = [stops[stopIndex - 1], stops[stopIndex + 1]].filter(Boolean).map(s => s.puzzelType);
  const vorigeCat = stops[stopIndex - 1] && PUZZELS.find(p => p.id === stops[stopIndex - 1].puzzelType)?.cat;

  const resultaten = PUZZELS.map(p => {
    let score = 0;
    const redenen = [];
    const treffers = p.keywords.filter(k => bevat(tekst, k));
    if (treffers.length) {
      score += Math.min(treffers.length, 3) * 3;
      redenen.push(`past bij "${treffers.slice(0, 3).join('", "')}" in het verhaal`);
    }
    const themaTreffers = p.keywords.filter(k => bevat(thema, k));
    if (themaTreffers.length) {
      score += 1;
      if (!treffers.length) redenen.push(`past bij je thema (${themaTreffers[0]})`);
    }
    if (stop.locatieType && p.locaties.includes(stop.locatieType)) {
      score += 4;
      redenen.push(`werkt goed bij een ${LOCATIE_TYPES.find(l => l.id === stop.locatieType)?.naam.toLowerCase()}`);
    }
    if (p.locatiegebonden && stop.locatieType && stop.locatieType !== 'anders') {
      score += 1.5;
      if (!redenen.length) redenen.push('maakt gebruik van de locatie zelf');
    }
    if (project.doelgroep && !p.doelgroep.includes(project.doelgroep)) score -= 4;
    score -= Math.abs(p.moeilijkheid - doelMoeilijkheid) * 1.5;
    if (p.moeilijkheid === doelMoeilijkheid) redenen.push(`moeilijkheid past bij de ${rol.toLowerCase()}`);
    if (buren.includes(p.id)) score -= 6;
    if (vorigeCat && vorigeCat === p.cat) score -= 1.5;
    score -= (gebruik[p.id] || 0) * 5;
    if (rol === 'Finale' && ['kruiswoord', 'geheugen', 'boekcode'].includes(p.id)) {
      score += 3; redenen.push('mooie terugblik op het hele verhaal');
    }
    score += Math.random() * 0.8; // een beetje variatie bij opnieuw klikken
    return { puzzel: p, score, reden: redenen[0] || 'zorgt voor afwisseling in je route' };
  });

  resultaten.sort((a, b) => b.score - a.score);
  const kandidaten = antwoordKandidaten(stop.verhaal);
  return resultaten.slice(0, aantal).map(r => ({
    ...r,
    voorstel: vulSjabloon(r.puzzel, stop, kandidaten[0] || '')
  }));
}

function vulSjabloon(puzzel, stop, antwoord) {
  const persoon = antwoordKandidaten(stop.verhaal).find(w => /^\p{Lu}/u.test(w)) || 'het personage';
  let code = '';
  if (puzzel.generator && antwoord && !GENERATOREN[puzzel.generator].svg) {
    const g = GENERATOREN[puzzel.generator];
    const opties = {};
    g.opties.forEach(o => { opties[o.id] = o.standaard; });
    code = g.maak(antwoord, opties);
  }
  const opdracht = puzzel.sjabloon
    .replace(/\{locatie\}/g, stop.locatie || 'deze locatie')
    .replace(/\{personage\}/g, persoon)
    .replace(/\{code\}/g, code || '…');
  return { opdracht, antwoord };
}

function standaardHints(puzzel) {
  if (!puzzel) return ['', '', ''];
  const h = {
    caesar: ['Elke letter is een vast aantal plekken verschoven in het alfabet.', 'De verschuiving is het getal dat je op locatie vond.', 'Schuif elke letter terug in het alfabet.'],
    atbash: ['Denk aan een spiegel: begin en eind wisselen om.', 'A=Z, B=Y, C=X…', 'Schrijf het alfabet twee keer onder elkaar, één keer achterstevoren.'],
    morse: ['Punten en strepen: dit is een bekende code uit de scheepvaart.', 'Een schuine streep scheidt woorden.', 'Zoek een morsetabel: . = kort, - = lang.'],
    a1z26: ['Er zijn 26 mogelijke getallen…', 'A=1, B=2, C=3.', 'Zet elk getal om naar die plek in het alfabet.'],
    pigpen: ['De tekens zijn stukjes van twee roosters: # en X.', 'Een stip betekent: het tweede rooster.', 'Bekijk de sleutel van de vrijmetselaarscode.'],
    polybius: ['Elk getal bestaat uit twee cijfers: rij en kolom.', 'Het rooster is 5 bij 5; I en J delen een vakje.', '11=A, 12=B, 21=F…'],
    t9: ['Denk aan een oude telefoon.', 'Het aantal keer dezelfde toets bepaalt de letter.', '2=A, 22=B, 222=C, 3=D…'],
    anagram: ['De letters zijn door elkaar gehusseld.', 'Het is een woord uit het verhaal.', 'Begin met de eerste letter van het antwoord.'],
    acrostichon: ['Kijk niet naar wat er staat, maar naar hoe het begint.', 'De eerste letter van elke regel…', 'Lees de eerste letters van boven naar beneden.'],
    omgekeerd: ['Lees eens van de andere kant.', 'Van rechts naar links.', 'Houd het voor een spiegel of lees achterstevoren.'],
    klinkers: ['Er ontbreken letters.', 'Vul de lege plekken met klinkers.', 'Het woord heeft met het verhaal te maken.']
  }[puzzel.generator];
  if (h) return h;
  if (puzzel.locatiegebonden) return ['Kijk goed om je heen: het antwoord is hier te zien.', 'Richt je op ' + (puzzel.cat === 'locatie' ? 'de gevel/het object zelf' : 'de omgeving') + '.', 'Vraag de spelleider of bekijk de foto in de app.'];
  return ['Lees het verhaalfragment nog eens goed.', 'Het antwoord heeft met het verhaal te maken.', 'Bijna! Probeer een andere aanpak.'];
}

// ---------- Checks & balans ----------

function analyseer(project) {
  const stops = project.stops;
  const waarschuwingen = [];
  const goed = [];
  let puzzelTijd = 0;
  stops.forEach((s, i) => {
    const p = PUZZELS.find(x => x.id === s.puzzelType);
    puzzelTijd += p ? p.minuten : 5;
    const punten = [];
    if (!s.puzzelType) punten.push('nog geen puzzeltype');
    if (!s.antwoord.trim() && s.puzzelType !== 'naspelen') punten.push('geen antwoord');
    if (!s.opdracht.trim()) punten.push('opdrachttekst ontbreekt');
    if (!s.locatie.trim()) punten.push('locatie nog leeg');
    if (s.hints.filter(h => h.trim()).length < 2) punten.push('minder dan 2 hints');
    if (i < stops.length - 1 && !s.overgang.trim()) punten.push('geen looproute naar de volgende stop');
    if (s.verhaal.length > 1200) punten.push(`lang fragment (${s.verhaal.length} tekens), op straat lees je liever kort`);
    if (i > 0 && s.puzzelType && s.puzzelType === stops[i - 1].puzzelType) punten.push('zelfde puzzeltype als de vorige stop');
    if (i === 0 && p && p.moeilijkheid === 3) punten.push('eerste puzzel is erg moeilijk, begin laagdrempelig');
    if (p && project.doelgroep && !p.doelgroep.includes(project.doelgroep)) punten.push(`"${p.naam}" past minder bij doelgroep ${project.doelgroep}`);
    if (punten.length) waarschuwingen.push(`Stop ${i + 1}: ${punten.join(' · ')}.`);
  });

  const types = new Set(stops.map(s => s.puzzelType).filter(Boolean));
  const cats = new Set(stops.map(s => PUZZELS.find(p => p.id === s.puzzelType)?.cat).filter(Boolean));
  if (stops.length >= 4 && cats.size >= 3) goed.push(`Mooie afwisseling: ${cats.size} soorten puzzels.`);
  if (stops.length >= 4 && cats.size < 3 && types.size) waarschuwingen.push(`Weinig variatie: slechts ${cats.size} puzzelcategorie(ën). Mix codes, observatie en taal.`);
  const locGebonden = stops.filter(s => PUZZELS.find(p => p.id === s.puzzelType)?.locatiegebonden).length;
  if (stops.length >= 3 && locGebonden === 0) waarschuwingen.push('Geen enkele puzzel gebruikt de locatie zelf. Een stadspel wordt sterker als spelers echt moeten kijken.');
  else if (locGebonden) goed.push(`${locGebonden} van ${stops.length} puzzels gebruiken de locatie zelf.`);

  const looptijd = Math.max(0, stops.length - 1) * (project.looptijd || 0);
  const leestijd = Math.round(stops.reduce((a, s) => a + s.verhaal.split(/\s+/).filter(Boolean).length, 0) / 180);
  const totaal = puzzelTijd + looptijd + leestijd;
  if (project.duur) {
    const verschil = totaal - project.duur;
    if (Math.abs(verschil) > project.duur * 0.2) {
      waarschuwingen.push(`Geschatte speelduur ${totaal} min wijkt ${verschil > 0 ? 'meer' : 'minder'} dan 20% af van je doel (${project.duur} min).`);
    } else {
      goed.push(`Geschatte speelduur (${totaal} min) past bij je doel van ${project.duur} min.`);
    }
  }

  // Eindcode
  let eindcode = null;
  if (project.eindwoord) {
    const verzameld = stops.map(s => (s.eindletter || '').trim()).join('');
    const ok = normaliseerAntwoord(verzameld) === normaliseerAntwoord(project.eindwoord);
    eindcode = { verzameld, ok };
    if (ok) goed.push(`De verzamelde letters vormen samen "${project.eindwoord}".`);
    else waarschuwingen.push(`De verzamelde letters ("${verzameld || '…'}") vormen nog niet het eindwoord "${project.eindwoord}".`);
  }

  return { waarschuwingen, goed, puzzelTijd, looptijd, leestijd, totaal, eindcode };
}

// ---------- AI (optioneel, OpenAI) ----------

async function vraagAI(instellingen, systeem, gebruiker) {
  if (!instellingen.apiKey) throw new Error('Geen API key ingesteld (zie Instellingen).');
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${instellingen.apiKey}` },
    body: JSON.stringify({
      model: instellingen.model || 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      temperature: 0.8,
      messages: [{ role: 'system', content: systeem }, { role: 'user', content: gebruiker }]
    })
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message || `HTTP ${res.status}`);
  }
  const data = await res.json();
  const inhoud = data.choices?.[0]?.message?.content;
  if (!inhoud) throw new Error('Leeg antwoord van de AI.');
  return JSON.parse(inhoud);
}

const PUZZEL_LIJST_VOOR_AI = () => PUZZELS.map(p => `${p.id} (${p.naam}${p.locatiegebonden ? ', locatiegebonden' : ''})`).join(', ');

function projectContext(project) {
  return `Stad: ${project.stad || 'onbekend'}\nThema: ${project.thema || '-'}\nDoelgroep: ${project.doelgroep || '-'}\nGewenste speelduur: ${project.duur || '-'} minuten\nGemiddelde moeilijkheid (1-3): ${project.moeilijkheid}`;
}

const AI_SYSTEEM = `Je bent een ervaren ontwerper van stadsspellen en escape-wandelingen (zoals KeyCity-stadsspelen): teams lopen door een stad, lezen per locatie een stukje verhaal en lossen een puzzel op waarvan het antwoord hen verder helpt.
Goede puzzels: zijn eerlijk oplosbaar, gebruiken bij voorkeur iets wat op de locatie echt te zien is, sluiten aan bij het verhaalfragment, wisselen af in soort, en lopen op in moeilijkheid naar de climax.
Schrijf in het Nederlands. Antwoord ALLEEN met geldige JSON.`;

async function aiVersnipper(instellingen, project, aantal, herschrijven) {
  const gebruiker = `${projectContext(project)}

Versnipper het volgende verhaal in precies ${aantal} fragmenten, één per locatie/stop, met een duidelijke verhaalboog (intro, opbouw, wending, climax, finale).
${herschrijven ? 'Je mag de tekst licht herschrijven voor spanning en zodat ieder fragment eindigt met een reden om naar de volgende plek te lopen.' : 'Gebruik de originele tekst van het verhaal zo letterlijk mogelijk; verdeel hem alleen.'}
Bedenk per fragment een passende puzzel. Kies puzzelType uit deze ids: ${PUZZEL_LIJST_VOOR_AI()}.
Gebruik "locatieType" uit: ${LOCATIE_TYPES.map(l => l.id).join(', ')}.

JSON-formaat:
{"stops":[{"titel":"","verhaal":"","locatieIdee":"soort plek in ${project.stad || 'de stad'} die past","locatieType":"","puzzelType":"","opdracht":"de puzzeltekst voor de spelers","antwoord":"","hints":["kleine hint","grotere hint","bijna-oplossing"],"overgang":"hoe spelers naar de volgende stop gaan","moeilijkheid":1}]}

VERHAAL:
"""${project.verhaal}"""`;
  const res = await vraagAI(instellingen, AI_SYSTEEM, gebruiker);
  if (!Array.isArray(res.stops)) throw new Error('Onverwacht antwoord van de AI.');
  return res.stops.map(s => nieuweStop({
    titel: s.titel || '',
    verhaal: s.verhaal || '',
    locatie: s.locatieIdee || '',
    locatieType: LOCATIE_TYPES.some(l => l.id === s.locatieType) ? s.locatieType : 'anders',
    puzzelType: PUZZELS.some(p => p.id === s.puzzelType) ? s.puzzelType : '',
    opdracht: s.opdracht || '',
    antwoord: s.antwoord || '',
    hints: [0, 1, 2].map(i => (s.hints || [])[i] || ''),
    overgang: s.overgang || '',
    moeilijkheid: [1, 2, 3].includes(s.moeilijkheid) ? s.moeilijkheid : 2
  }));
}

async function aiIdeeen(instellingen, project, index) {
  const stop = project.stops[index];
  const rol = verhaalRol(index, project.stops.length);
  const andere = project.stops.map((s, i) => (i !== index && s.puzzelType ? `stop ${i + 1}: ${s.puzzelType}` : null)).filter(Boolean).join(', ') || 'nog geen';
  const gebruiker = `${projectContext(project)}

Stop ${index + 1} van ${project.stops.length} (rol in verhaalboog: ${rol.rol}).
Locatie: ${stop.locatie || 'nog onbekend'} (${LOCATIE_TYPES.find(l => l.id === stop.locatieType)?.naam || '-'}). Details die er te zien zijn: ${stop.locatieDetails || '-'}
Puzzeltypes op andere stops: ${andere} (zorg voor afwisseling).

Verhaalfragment:
"""${stop.verhaal}"""

Bedenk 3 verschillende, concrete puzzelideeën voor deze stop. Kies puzzelType uit: ${PUZZEL_LIJST_VOOR_AI()}.
JSON: {"ideeen":[{"puzzelType":"","titel":"korte naam van het idee","opdracht":"tekst voor spelers","antwoord":"","hints":["","",""],"waarom":"waarom dit past"}]}`;
  const res = await vraagAI(instellingen, AI_SYSTEEM, gebruiker);
  if (!Array.isArray(res.ideeen)) throw new Error('Onverwacht antwoord van de AI.');
  return res.ideeen;
}

// ---------- Export ----------

function naarMarkdown(project) {
  const r = [];
  r.push(`# ${project.naam || 'Stadspel'}`);
  r.push('');
  r.push(`- **Stad:** ${project.stad || '-'}`);
  r.push(`- **Thema:** ${project.thema || '-'}`);
  r.push(`- **Doelgroep:** ${project.doelgroep || '-'}`);
  r.push(`- **Speelduur:** ${project.duur || '-'} min`);
  if (project.eindwoord) r.push(`- **Eindcode:** ${project.eindwoord}`);
  r.push('');
  project.stops.forEach((s, i) => {
    const p = PUZZELS.find(x => x.id === s.puzzelType);
    r.push(`## Stop ${i + 1}: ${s.titel || 'Zonder titel'}`);
    r.push('');
    r.push(`*${verhaalRol(i, project.stops.length).rol}* · 📍 ${s.locatie || 'locatie onbekend'}${s.locatieDetails ? ` (${s.locatieDetails})` : ''}`);
    r.push('');
    r.push('### Verhaal');
    r.push(s.verhaal || '-');
    r.push('');
    r.push(`### Puzzel: ${p ? p.naam : '-'} (moeilijkheid ${s.moeilijkheid})`);
    r.push(s.opdracht || '-');
    r.push('');
    r.push(`**Antwoord:** ${s.antwoord || '-'}`);
    s.hints.forEach((h, j) => { if (h.trim()) r.push(`- Hint ${j + 1}: ${h}`); });
    if (s.eindletter) r.push(`- Eindcode-letter: **${s.eindletter}**`);
    if (s.overgang) { r.push(''); r.push(`➡️ ${s.overgang}`); }
    if (s.notities) { r.push(''); r.push(`> Notitie: ${s.notities}`); }
    r.push('');
  });
  return r.join('\n');
}

const VOORBEELD_VERHAAL = `Het is 1672, het Rampjaar. In de nacht is de grote sleutel van de stadspoort verdwenen. Zonder die sleutel kan de poort niet worden gesloten, en morgen bij zonsopgang staat het vijandelijke leger voor de muren. Burgemeester Van Ravensteyn roept jullie bij elkaar: "Vind de sleutel, of de stad is verloren."

De laatste die de sleutel droeg was poortwachter Jacob Hendriksz. Hij werd gisteravond nog gezien bij de oude kerk, waar hij met de klokkenluider praatte. De klokkenluider zegt dat Jacob een briefje achterliet tussen de stenen van de toren, in een geheimschrift dat alleen de wachters kennen.

Het briefje leidt naar de markt. Daar vertelt de visvrouw Grietje dat ze Jacob zag ruziën met een vreemdeling in een rode mantel. De vreemdeling noemde zich Lodewijk, maar sprak met een vreemd accent. Hij betaalde met buitenlandse munten.

Bij de waag vinden jullie het kasboek van de waagmeester. Iemand heeft er een bladzijde uitgescheurd. Op de achterkant van de vorige bladzijde staat een afdruk van cijfers, alsof iemand hard heeft geschreven. De cijfers verwijzen naar een huis aan de gracht.

Het huis aan de gracht blijkt van een rijke koopman te zijn, maar de deur staat open en het huis is leeg. In de spiegel in de gang zien jullie een tekst die op de muur erachter is gekalkt. Jacob is hier geweest, en hij werd gevolgd.

Een jongen bij de brug heeft alles gezien. De man in de rode mantel is niet de dief: hij is een spion die de dief achtervolgt. De echte dief is iemand die jullie al eerder hebben ontmoet. De jongen geeft jullie een munt met een gat erin en een tekening van de stadsmuur.

Bij de stadsmuur komt alles samen. De klokkenluider staat klaar met de sleutel in zijn hand, op weg naar de vijand. Met alles wat jullie hebben verzameld kunnen jullie hem ontmaskeren. Net op tijd sluit de poort. De stad is gered.`;
