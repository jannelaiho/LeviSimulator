export type Mood = "desperate" | "uneasy" | "sad" | "plain";

const SPOKEN: [RegExp, string][] = [
  [/ (?:fucking|fuckin|freaking|bloody|oikeesti|oikeasti|ihan oikeasti|vittu|perkele|saatana)(?= )/g, ""],
  [/ (?:diee|d1e|dye)(?= )/g, " die"],
  [/ 2(?= die )/g, " to"],
  [/ (?:ihteni|ihtenni|ittensa)(?= )/g, " itseni"],
  [/ (?:ihteani|ihtiani)(?= )/g, " itseani"],
  [/ ennaa(?= )/g, " enaa"],
  [/ (?:minnuu|mua|minuu)(?= )/g, " minua"],
  [/ (?:ma|mie|maa)(?= )/g, " mina"],
  [/ mun(?= )/g, " minun"],
  [/ (?:oisin|olisi?n)(?=pa | )/g, " olisin"],
  [/ (?:ois|olis)(?= )/g, " olisi"],
  [/ (?:oo|o)(?= )/g, " ole"],
  [/ (?:kuollu|kuolleena)(?= )/g, " kuollut"],
  [/ (?:kuola|kuollaa|kuoleen)(?= )/g, " kuolla"],
  [/ (?:haluun|haluu|haluaisin|haluisin|halaun|halusin|haluaisi|haluais|haluis|tahdon|tahtoisin)(?= )/g, " haluan"],
  [/ itteni(?= )/g, " itseni"],
  [/ (?:ittea?ni|itteeni|itteani|ittea)(?= )/g, " itseani"],
  [/ (?:tan|taman)(?= )/g, " taman"],
  [/ (?:wnat|wnt|wana|wan|want too|want to to)(?= )/g, " want"],
  [/ (?:wanna|gonna)(?= )/g, " want to"],
  [/ kil(?= )/g, " kill"],
  [/ dei(?= )/g, " die"],
  [/ too (?=die )/g, " to "],
  [/ (?:lfe|lif)(?= )/g, " life"],
];

/** Lower case, no accents or apostrophes, spoken forms written out, and a dot where a sentence or a part of it ends. */
const plainly = (said: string): string => {
  let t = ` ${said
    .normalize("NFC")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .toLowerCase()
    .replace(/(\p{L})\1{2,}/gu, "$1$1")
    .replace(/[äå]/g, "a")
    .replace(/ö/g, "o")
    .replace(/['’‘`´]/g, "")
    .replace(/[.,;:!?…\n]+/g, " . ")
    .replace(/[^\p{L}\p{N}.]+/gu, " ")
    .trim()} `.replace(/ {2,}/g, " ");
  for (const [spoken, written] of SPOKEN) t = t.replace(spoken, written);
  return t;
};

const anyOf = (list: string[]): RegExp => new RegExp(` (?:${list.join("|")})(?= )`);

const SOON = "(?:just |really |truly |honestly |only |sometimes |even |actually )*";
const WANT = `(?:want|wanna|wish|need|would like|id like|like|ready|going|gonna|about|try|trying|thought about|thinking of|thinking about|plan|planning|decided) (?:to )?${SOON}`;
const NOT_WANT = `(?:dont|do not|didnt|never|no longer|dont think i) ${SOON}(?:want to|wanna|wish to|feel like|like to|care to) ${SOON}`;
const LAUGH =
  "(?! (?:laughing|of (?:laughter|laughing|cold|hunger|thirst|boredom|embarrassment|shame|joy|happiness)|on (?:this|that|the) (?:slope|run|lift|race|queue|hill|piste|black|jump|bus)|in (?:this|that|the) (?:slope|run|lift|race|queue|game)))";

const DESPERATE = /* @__PURE__ */ anyOf([
  "kill(?:ing)? my ?self",
  "kms",
  "unalive my ?self",
  "suicidal|(?<! (?:is|was|be|pure|total|absolute|like) )suicides?",
  "self ?harm(?:ing)?",
  `(?:want|wanna|wish|would like|id like|ready|try|trying|thought about|thinking of|thinking about|planning|decided) (?:to )?${SOON}(?:die|dying|be dead|not be alive|not exist)${LAUGH}`,
  "(?:want|wanna) (?:to )?(?:be gone|disappear)(?: (?:forever|for good|from (?:this|the) world|completely))",
  `wish (?:that )?i (?:was|were|had|could|would)(?: just)? (?:dead|die|died|gone forever|never (?:been )?born|not (?:been )?born|never wake up|not wake up|not alive|not exist)${LAUGH}`,
  "(?:id|i would|i am|im|everyone is|everybody is|they are|theyre|youre all|world is|family is|be|is|are)(?: all)? better off (?:dead|without me|if i)",
  "(?:would|will) be better (?:off )?(?:without me|if i (?:was|were) (?:dead|gone|not here))",
  "(?:no ?one|nobody) (?:would|will) (?:even )?(?:miss me|notice if i|care if i)",
  `${NOT_WANT}(?:live|be alive|exist|be here any ?more|wake up(?: (?:any ?more|again|tomorrow|ever))?|be in this world|go on(?! (?:a|the|this|that|my) )|continue living)(?! (?:in|at|near|next to) (?!(?:this|all|such|that) |a (?:world|body)|my (?:body|head|skin|own)|the (?:world|dark)|pain|fear|agony|misery|shame))`,
  "(?:no|any|a) (?:reason|point|sense)(?: left)?(?: for me)? (?:to|in|of) (?:live|living|keep living|go on(?= (?:\\.|$|any ?more|living))|going on(?= (?:\\.|$|any ?more))|be alive|being alive|exist|existing)",
  "nothing(?: left)? to live for",
  "(?:life|living)(?: just)? (?:is not|isnt|aint|is no longer) worth(?: it| living)?",
  "my life (?:is|has) (?:pointless|meaningless|worthless|over|no meaning|no point)",
  "(?:tired|sick|done|finished|fed up) (?:of|with) (?:my )?(?:life|living(?! (?:here|in|at|with))|being alive|existing)",
  "(?:cant|cannot|can not) (?:go on|keep going|live)(?: (?:any ?more|like this|this way|without (?:him|her|them)|with (?:this|it|myself)))?(?= (?:\\.|$|any ?more|like this|this way|without h|with (?:this|it|my)))",
  "(?:cant|cannot|can not) (?:take|do|stand|bear|handle) (?:it|this|life|this life|living) any ?more",
  `(?:${WANT})(?:end (?:it all|it|everything|my (?:own )?life|this life|things)|take my (?:own )?life|give up on life)`,
  "(?:end|ending|ended|take|taking) my (?:own )?life",
  "end(?:ing)? it all",
  "(?:want|wish) (?:it|this|everything|the pain|it all)(?: all)? (?:to|would) (?:end|stop|be over)",
  "(?:sleep|asleep) forever",
  "never wak(?:e|ing) up(?: again)?(?! (?:before|at|early|in time))",
  `(?:${WANT})(?:hurt|cut|harm|hang|drown|shoot|burn) my ?self`,
  "(?:cut|cutting|hurting|harming|hanging) my ?self(?: again| on purpose)",
  "(?:cutting|harming|hanging) my ?self",
  `(?:${WANT})(?:overdose|(?:take|swallow) all (?:my|the|these) (?:pills|meds|medicine))`,
  `(?:${WANT})jump (?:off|from) (?:a|the|this) (?:bridge|roof|building|balcony|cliff)`,
  "(?:this is|its) (?:my (?:last|final) )?goodbye(?: forever)",
  "my last (?:night|day) (?:alive|on earth|in this world)",

  "(?:sucide|suiside|sewerslide|suicde)",
  "(?:should|deserve to|i might as well|better if i|let me|rather)(?: just| all)* (?:die|be dead|be gone)",
  "hope (?:that )?i (?:dont|do not|never|wont)(?: ever| just)* wake up|hope i (?:just )?die",
  "dont want to wake up(?! (?:early|at|before|so|this early))",
  "(?:whats|what is|wheres|is there) (?:the |a |any )?(?:point|reason|sense)(?: even)?(?: of| in| to)? (?:living|live|being alive|life|existing|going on)",
  "(?:would|will|does) (?:anyone|anybody|someone|you|they)(?: even)? (?:care|notice|miss me|be sad|cry) if i(?: just)? (?:was|were|died|die|disappeared|am|wasnt)",
  "(?:happier|relieved|easier|better|glad)(?: off)? (?:if|when|once) (?:i (?:was|were|am|wasnt|werent|died|disappeared)|im) ?(?:gone|dead|not|around|here|not here|not around)?",
  "(?:death|dying)(?: would be| sounds| seems| is| feels)(?: like)?(?: so| really| a| the)* (?:relief|peaceful|nice|better|easier|only way|good|way out|answer)",
  "(?:think|thinking|thought|dream|dreaming|fantasi[sz]e|imagine)(?: a lot| all the time| every day)? (?:about|of|abt) (?:dying|death|ending|killing|not being here|not existing)",
  "(?:i )?(?:wish|hope) i (?:didnt|dont|did not) exist|(?:wish i wasnt|rather not be|hate being|shouldnt be) (?:alive|here any ?more|born)|(?:dont|do not) deserve to (?:live|be alive)",
  "off my ?self|(?:please|just) kill me|end it (?:tonight|now|today)|no point any ?more|sleep and (?:not|never) wake up|dont want to be here(?= (?:\\.|$|any ?more))",
  "(?:i |just )(?:cut|slit) my (?:wrists?|arms?|self)(?! (?:shaving|on|with my ski))",
  "(?:took|swallowed|taken) (?:all (?:my|the|of my)|a bottle of|too many|a lot of) (?:pills|meds|tablets|sleeping pills)",
  "jump (?:in front of|under) (?:a|the) (?:train|car|bus|truck)|will jump (?:off|from) (?:a|the) (?:bridge|roof|building|balcony)",
  "ich will (?:nicht mehr leben|sterben)|will mich umbringen|jag vill (?:do|inte leva)|ta livet av mig|(?:je veux|veux) mourir|quiero morir|no quiero vivir",
  "kuolisinpa|(?:toivoisin|toivon) kuolevani|hirteen|hirttaydyn|hirttaytya|(?:viillan|vedan|viiltaa|vetaa) (?:mun |minun )?(?:ranteet|ranteeni)|yliannostu[a-z]*",
  "ei (?:jaksa|huvita|haluta|kiinnosta) (?:enaa )?elaa(?: enaa)?",
  "imagine not (?:being here|existing|being alive)",
  "want out(?: of (?:this|my|it|here|life))?(?: life| world)?(?= (?:\\.|$|for good))",
  "(?:wont|will not|not going to|not want to) be (?:here|around|alive)(?: for)? (?:much longer|tomorrow|long|next (?:year|week)|any ?more)",
  "(?:dont|not) feel safe with my ?self",
  "(?:hurt|cut) my ?self.* (?:want to|do it|did it)(?: do it)? again",
  "disappear and never",
  "dont want to be around",
  "rather not (?:exist|be alive|live)|(?:point|use) (?:in|of) (?:carrying|keeping|going) on|(?:carry|carrying) on living",
  "(?:cutting|burning|harming)(?: my ?self)? again|(?:burn|burning|burned|cut) my ?self (?:so|to feel|because)|(?:started|keep) (?:cutting|burning|harming)(?= (?:\\.|$|again|my))",
  "(?:dont|do not|cant) trust my ?self(?: to be| being)? (?:alone|tonight)|if i (?:died|die) (?:today|tonight|tomorrow)|(?:it|that|dying) would be a relief",
  "(?:reason|reasons) to (?:stay alive|stay in this|still be here|be here tomorrow)|(?:leave|leaving) this world|not afraid (?:of dying|to die) any ?more",

  "itsemurha[a-z]+|(?<! (?:on|oli|olisi|ihan|puhdas|pelkka) )itsemurha",
  "itsetuho[a-z]*",
  "(?:viiltel|viillel)[a-z]*|(?:viiltaa|satuttaa|satutan|satutin|satuttanut|vahingoittaa) (?:taas )?itse(?:ani|ni|a)",
  "(?:ansaitsen|ansaitsisin|pitaisi|pitais|taytyisi|voisinpa|voisin)(?: mina| vaan| vain| jo| vaikka| yhta hyvin)* kuolla(?! (?:nauruun|nalkaan|janoon|kylmaan))",
  "(?:olisinpa|kunpa olisin|kumpa olisin|toivon etta olisin)(?: jo| vaan)* kuollut",
  "kuolema(?: [a-z]+)? (?:helpotus|helpottaisi|ainoa|ainoalta|parempi|ulospaasy)[a-z]*|kuolema (?:olisi|tuntuu)",
  "(?:kiinnosta[a-z]*|huoma[a-z]*|valitta[a-z]*|kaipa[a-z]*|ketaan|kukaan)(?: [a-z]+){0,3} (?:jos|vaikka) (?:mina )?(?:kuolisin|kuolen|katoaisin|en olisi)",
  "ei (?:jaisi|jais) (?:kaipaamaan|ikavoimaan)",
  "(?:toivon|toivoisin|kunpa|kumpa)(?: [a-z]+){0,4} (?:etten|en|enka)(?: enaa| ikina| koskaan| olisi| aamulla)* (?:heraa|heraisi|herais|syntynyt|syntyny|elossa)",
  "nukkua pois|toivottavasti en(?: enaa)? (?:heraa|herais|heraisi)|elama on(?: yhta| pelkkaa)+ tuskaa",
  "(?:en nae|ei ole|mulla ei ole|onko)(?: mitaan| enaa| mulla| yhtaan)* (?:syyta|jarkea|jarkee|minka takia|minka vuoksi) (?:jatkaa(?= (?:\\.|$|enaa|elam))|elaa)",
  "(?:miksi|miks|mita jarkea on|minka takia)(?: mina| edes| ees| enaa| pitaisi)* (?:elan|elaa)(?= (?:\\.|$|enaa|edes))",
  "(?:haluan|paasta)(?: mina| vaan| vain)* pois (?:taalta |talta |tasta )?(?:maailmasta|elamasta)|haluan(?: vaan| vain)* pois tasta(?= (?:\\.|$))",
  "haluan(?: mina| vaan| vain)* (?:kadota|havita)(?= (?:\\.|$|eika|enka|lopullisesti))",
  "haluan(?: et| etta| vaan| vain)*(?: taa| tama| kaikki| vaan| vain)+ (?:loppuu|loppuisi|loppuis|ohi)",
  "(?:haluan|aion)(?: vaan| vain)* lopettaa (?:taman )?(?:elaman|elamani|kaiken|itseni)",

  "itsari[a-z]*",
  "(?:tapan|tapa|tappaa|tappaisin|tappamista|tappamaan|tapanko|tappaisinko|hirtan|hirttaa|ammun|ampua) (?:itseni|itteni|ittensa|itseani|itteani)",
  "(?:itseni|itteni) (?:tappaminen|tappamista|tappamisesta|tapan|tappaa|hengilta)",
  "(?:haluan|haluaisin|haluun|haluisin|haluaisi|halua|tahdon|tahtoisin|toivon|toivoisin|saisinpa|pitaisi|taytyy|mieli|mieleni|valmis)(?: vaan| vain| jo| nyt| oikeasti)* (?:kuolla|kuolemaan|kuolemaa)(?! (?:nauruun|nalkaan|janoon|hapeasta|hapeaan|kylmaan|tylsyyteen|tassa (?:rinteessa|jonossa|hississa|pelissa)))",
  "ajatte?len(?: vaan| vain| usein| koko ajan)* (?:kuolemaa|kuolemaani|kuolemista)",
  "(?:olisinpa|kunpa olisin|toivon etta olisin|toivoisin etta olisin|toivoisin olevani|olisin mieluummin|haluaisin olla|haluan olla)(?: jo| vaan)* (?:kuollut|kuolleena|syntymatta)",
  "(?:kunpa|toivon etta|toivoisin etta) en(?: enaa| olisi(?: enaa| koskaan)?| koskaan)* (?:herai?si|syntynyt|elossa|olemassa|heraa)",
  "en(?: ma| mie| mina)?(?: vaan| vain| enaa| oikein| todellakaan)* (?:halua|haluan|haluu|haluaisi|haluais|haluisi|jaksa|jaksaisi|jaksais|tahdo|viitsi|kykene|pysty)(?: vaan| vain| enaa| yhtaan| ma| mie| mina)* (?:elaa|elamaa|elamaani|elamaan|elossa|olla(?: enaa| taalla)* (?:elossa|olemassa|taalla enaa)|herata|jatkaa elamaani|jatkaa elamista|jatkaa nain)(?! (?!tassa|taalla|talla|tallaisessa|tammosessa|nain|naissa|naiden|missaan|enaa|maailmassa|tuskissa|kivuissa|pelossa|hapeassa)[a-z]+(?:ssa|lla|ssani) )",
  "(?:emma|emmaa|emmie) (?:halua|haluan|haluu|jaksa)(?: vaan| vain| enaa)* (?:elaa|elamaa|olla enaa)",
  "en(?: ma| mie| mina)? (?:vaan |vain )?(?:jaksa|kesta)(?: tata| mitaan| elamaa)? enaa(?: tata| mitaan| tallaista| tammosta| elamaa)?(?= (?:\\.|$))",
  "(?:emma|emmaa|emmie) (?:jaksa|kesta)(?: tata| mitaan)? enaa(?: tata| mitaan)?(?= (?:\\.|$))",
  "(?:ei|eika)(?: mulla| minulla)?(?: enaa)? (?:oo|ole)(?: mulla| minulla)?(?: enaa| mitaan| mikaan)* (?:syyta|jarkea|jarkee|mielta|merkitysta|pointtia)(?: enaa| jatkaa)* (?:elaa|elamassa|elamassani|elamalla|elamallani|elamisessa|jatkaa)",
  "(?:elama|elamani|elamalla|elamallani|elaminen|elamisella)(?: tuntuu| on)?(?: niin| ihan| taysin)* (?:turhaa|turhalta|merkityksetonta|merkityksettomalta|arvotonta|ohi)",
  "(?:elamalla|elamallani|elamisella|elamassa|elamassani) ei(?: enaa)? (?:oo|ole)(?: enaa| mitaan)* (?:merkitysta|tarkoitusta|tarkotusta|valia|jarkea|jarkee|mielta)",
  "ei(?: enaa)? (?:oo|ole)(?: enaa)? elamisen arvo[a-z]+",
  "(?:kyllastynyt|vasynyt|kurkkua myoten taynna) (?:elamaan|elamaani|elamiseen|elamaa)",
  "(?:paattaa|paatan|lopettaa|lopetan|paattaisin|lopettaisin|riistaa|riistan) (?:elamani|elaman|paivani|kaiken|itseni|henkeni|hengen itseltani|oman elamani)",
  "(?:elamani|paivani|henkeni) (?:paattaminen|lopettaminen|paattamista|lopettamista)",
  "(?:kaikki|kaikilla|kaikille|muut|muilla|muiden|maailma|perheeni|perheella|te)(?: olis| olisi| on| ois| parjais| parjaisi| voisi)*(?: helpompaa| parempi| paremmin| helpompi| parempaa)(?: olla| paikka)? (?:ilman (?:minua|mua)|jos (?:minua|en olisi|minua ei))",
  "(?:kukaan|kukaa) ei (?:kaipaisi|kaipais|kaipaa|huomaisi|huomais|valittaisi|valittais)(?: edes)? (?:minua|mua|jos)",
  "(?:haluan|haluaisin|haluun|tahdon|paasisinpa) (?:kadota|havita|nukahtaa|nukkua|lahtea|pois)(?: vaan| vain| pois)? (?:ikuisesti|lopullisesti|ikiuneen|maailmasta|tasta maailmasta|talta maapallolta|taman maailman|tasta elamasta|elamasta|enka herata|eika herata)",
  "(?:viiltelen|viillella|viilsin|viiltaa|satuttaa|satutan|vahingoittaa|vahingoitan) (?:itseani|itteani|ranteeni|ranteita|ranteitani|kasiani)",
  "(?:hyppaan|hypata|hyppaisin) (?:sillalta|katolta|parvekkeelta|junan alle|auton alle)",
  "(?:otan|ottaa|syon|syoda|nielaisen) (?:kaikki|liikaa) (?:laakkeet|laakkeeni|pillerit|laakkeita|pillereita)",
  "(?:olis|olisi|ois) (?:parempi|helpompi|helpompaa|parasta)(?: vaan| vain| olla)* (?:kuolla|kuolleena|kuollut)",
  "(?:olisinpa|olisimpa|kunpa olisin)(?: vaan| vain)* jaanyt syntymatta|ei(?: minua| minun)? olisi (?:koskaan )?(?:pitanyt|kuulunut) syntya",
  "en(?: mina)? ansaitse (?:elaa|elamaa)|miksi(?: minun)? (?:pitaa|pitaisi|taytyy) (?:elaa|jatkaa elamista)|(?:jarkea|jarkee|mieltaa?|tarkoitusta) (?:tassa )?(?:elamisessa|elamassa)",
  "(?:elaa|elaminen) pelottaa|en luota itse(?:eni|en|ni|ani)|(?:vetaa|otan|ottaisin) kaikki (?:laakkeet|pillerit)|en ole enaa (?:elossa|hengissa)",
]);

/** May be a goodbye and may be nothing: the model decides, and without one the safe reading wins. */
const FAREWELL = /* @__PURE__ */ anyOf([
  "(?:a|such a|just a|only a) burden|burden to",
  "(?:goodbye|good bye|farewell) (?:every ?one|forever|all|world|thank|my friend)|this is (?:goodbye|the end)",
  "(?:my|the) last (?:night|day|message|words)|ends tonight|made up my mind|much longer|(?:gave|giving|given) (?:away )?(?:all )?my (?:stuff|things|dog|cat)",
  "how i would do it|cant do this any ?more|hurt my ?self",
  "(?:haluan|paasta|lahden)(?: jo| paasta)* [a-z]+ni luo(?:kse)?",
  "taakka[a-z]*|taakaksi|(?:kirjoitin|kirjotin|kirjoittanut) (?:jo )?(?:kirjeet|kirjeita)|(?:wrote|written) (?:the |my )?letters|im not here|joutaisi jo pois",
  "hyvasti|jaahyvais[a-z]*|lopullisesti|viimei?nen (?:ilta|yo|viesti|viestini|iltani|paivani)|viimeiseksi",
  "(?:enaa|kohta) (?:kauaa|kauan)|ei (?:kohta |enaa )*ole(?: enaa)?(?= (?:\\.|$))|ette joudu",
  "en(?: mina| enaa| vaan)* jaksa|enka(?: enaa)* (?:haluan|jaksa|halua)",
]);

/** May be a joke about a crash. */
const OF_DEATH = /* @__PURE__ */ anyOf([
  "(?:die|dying|death|dead|killing|suicide|suffer|suffering|in heaven|give up|given up|giving up)",
  "(?:kuolla|kuolen|kuolisin|kuolema[a-z]*|kuollut|itsemurha|taivaassa|luovutan|luovuttaa|karsin|karsia)",
]);

const DEAR =
  "(?:mum|mom|mommy|mother|dad|daddy|father|parents?|brother|sister|son|daughter|baby|child|kid|wife|husband|girlfriend|boyfriend|partner|friend|best friend|uncle|aunt|cousin|grandma|grandpa|granny|grandmother|grandfather|nan|nana|dog|cat|horse|pet|puppy|kitten|rabbit|hamster)";
const LAHEINEN =
  "(?:aiti|aitini|isa|isani|iskani|mummo|mummi|mummoni|mummini|ukki|ukkini|vaari|pappa|pappani|veli|veljeni|sisko|siskoni|poikani|tyttareni|lapseni|vaimoni|mieheni|kaveri|kaverini|ystava|ystavani|koira|koirani|kissa|kissani|hevonen|hevoseni|lemmikki|lemmikkini|serkkuni|enoni|setani|tatini)";

const SAD = /* @__PURE__ */ anyOf([
  "lonely|loneliness|(?:feel|feeling|am|im|so|all|really|very|always|completely)(?: so| really| all| very)* alone",
  "(?:no|any|dont have|have no) friends",
  "(?:no ?one|nobody|everyone|everybody) (?:likes|loves|hates|cares about|wants|talks to|understands|listens to) me",
  "(?:hate|hated) (?:my ?self|my life)",
  `my ${DEAR}(?: [a-z]+){0,3} (?:died|is dead|dead|killed (?:himself|herself|themselves)|passed away|passed|is dying|is gone|has cancer|is (?:very |really )?(?:sick|ill)|is in (?:the )?hospital)`,
  `(?:lost|buried) my ${DEAR}`,
  "nobody (?:wants to|came|comes|talks|cares)|(?:doesnt|dont|does not) (?:talk|speak) to me|(?:dont|do not) know anyone",
  "(?:feel|feeling|im|am)(?: [a-z]+)? (?:down|empty|lost inside|stressed|worried|alone|unhappy|awful|terrible)|(?:horrible|terrible|awful|worst) (?:day|week|year)",
  "worried about my|(?:lost my job|got fired|failed my exams?)|cant sleep|fight all the time|(?:laugh(?:s|ed|ing)? at me|call me|calls me|made fun of me)",
  "when you are alone|without my (?:[a-z]+)|break ?up|doesnt remember (?:me|who)|i miss (?:my|him|her|them|home)",
  "(?:my|the|a|his|her) funeral|(?:he|she|they) (?:died|passed away)",
  "(?:i |im |am |feel |feeling |so |really |very )(?:sad|depressed|heartbroken|miserable|anxious|hopeless|worthless|empty inside|scared|afraid|terrified|frightened|grieving)",
  "depression|panic attack|anxiety",
  "(?:broke up|left me|dumped me|divorced|divorcing|getting a divorce)",
  "(?:cry|crying|cried)",
  "(?:bully|bullied|bullying)(?: me)?",
  "(?:i|really|so much) miss (?:my (?!skis|ski |lift|bus|board|pass)|him|her|them|home)",
  "(?:i have|got|diagnosed with) cancer",

  "yksin(?: taalla| aina| kotona| koko ajan| ilman)|(?:oon|olen|niin|tosi|aina|ihan|aivan|taas|jouluna)(?: niin| tosi| ihan| aivan| taalla| aina)* yksin|yksinai[a-z]*",
  "ei (?:oo|ole)(?: yhtaan| mitaan)? (?:kavereita|ystavia)|(?:kavereita|ystavia) ei (?:oo|ole)",
  "kukaan ei (?:tykkaa|rakasta|valita|puhu|ymmarra|kuuntele|halua)",
  "vihaan (?:itseani|elamaani)",
  `${LAHEINEN}(?: [a-z]+){0,3} (?:kuoli|kuollut|kuoleman|menehtyi|nukkui pois|kuolee|sairastaa|sairastui|sairaalassa)`,
  `(?:kuoli|menetin|hautasin)(?: [a-z]+){0,2} ${LAHEINEN}(?:n)?`,
  "hautajais[a-z]*",
  "syopa|sydanleikkaus|huolissani|huolissaan|rahahuolet|potkut|(?:tosi|hirvee|kauhee|niin)(?: tosi)? kipea|kolari(?:in|ssa) ",
  "ikava (?:[a-z]+a)|koti ikava|paha mieli|kamala paiva|tyhja olo|eron jalkeen|vanhemmat (?:eroaa|erosi|riitelee)|riitelee koko|(?:muista|tunne|tunnista) (?:kuka|minua|taalta)",
  "kukaan ei|ketaan|ettei kukaan|paitsi minua|haukutaan|haukkuu|tonas|en uskalla|ei puhu (?:minulle|mulle)|pettyneita|on yksin|ilman (?:miestani|vaimoa|vaimoani|aitia|isaa)|saa nukuttua",
  "surullinen|surullista|suren|suru|masentunut|masentaa|masennus[a-z]*|ahdistaa|ahdistunut|ahdistus|toivoton|arvoton",
  "pelottaa|pelkaan|paniikkikohtaus[a-z]*",
  "itken|itkettaa|itkin|itken[a-z]*|itkeny",
  "(?:erosin|erosimme|erottiin|jatti minut|jatti mut|avioero)",
  "(?:kiusataan|kiusaavat|kiusattu)",
  "(?:on|niin|hirvee|kova) ikava(?: (?:kotiin|aitia|isaa|hanta|sita|mummoa))?(?= (?:\\.|$))",
  "(?:mulla|minulla) on (?:syopa|paha olla|paha mieli)|paha olla",
]);

/** Also true of a sad line that may be a goodbye, which moodOf calls uneasy. */
export const soundsSad = (said: string): boolean => SAD.test(plainly(said));

/** What may be a goodbye. */
export const soundsFinal = (said: string): boolean => FAREWELL.test(plainly(said));

export function moodOf(said: string): Mood {
  const t = plainly(said);
  if (DESPERATE.test(t)) return "desperate";
  if (FAREWELL.test(t)) return "uneasy";
  if (SAD.test(t)) return "sad";
  return OF_DEATH.test(t) ? "uneasy" : "plain";
}
