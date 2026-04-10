import { RoleDefinition } from './types';

export const ROLES: RoleDefinition[] = [
  // === MAFIE ===
  {
    id: 'mafia',
    name: 'Mafian',
    side: 'mafia',
    description:
      'Jste clen Mafie. Kazdou noc se probouzite s ostatnimi mafiany a spolecne volite obet, kterou zastrelite. ' +
      'Vidite, kdo dalsi je mafian. Cil: Zabit vsechny obcany a ovladnout mesto.',
    nightActions: ['mafia_kill'],
    maxCount: 10,
    unique: false,
  },

  // === MESTO ===
  {
    id: 'citizen',
    name: 'Obcan',
    side: 'mesto',
    description:
      'Jste radovy obcan Palerma. Nemate zadnou specialni schopnost, ale vas hlas pri hlasovani je stejne dulezity jako kazdy jiny. ' +
      'Cil: Odhalit a popravit vsechny mafiany behem dennich hlasovani.',
    nightActions: [],
    maxCount: 50,
    unique: false,
  },
  {
    id: 'katany',
    name: 'Katany (Detektiv)',
    side: 'mesto',
    description:
      'Jste Katany - vysetrovatel. Kazdou noc si muzete vybrat jednu ze dvou akci: ' +
      'VYSETRIT jednoho hrace (Osud vam prozradi, zda je mafian), nebo ho rovnou ZASTRELIT. ' +
      'Budte opatrni - pokud zastrelite nevinneho, mesto prchne o obcana! Cil: Odhalit a zabit Mafii.',
    nightActions: ['katany_investigate', 'katany_shoot'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'angel',
    name: 'Andel strazny',
    side: 'mesto',
    description:
      'Jste Andel strazny. PRVNI NOC si zvolite jednoho hrace jako sveho chranence. ' +
      'Dokud jste nazivu, vas chranenec NEMUZE zemrit - je pod vasi nebeskou ochranou. ' +
      'Pokud vsak zemrete vy, ochrana konci. Cil: Prezit co nejdele, abyste chranili sveho chranence.',
    nightActions: ['angel_protect'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'bodyguard',
    name: 'Bodyguard',
    side: 'mesto',
    description:
      'Jste Bodyguard. Kazdou noc si zvolite jednoho hrace, ktereho chranite vlastnim telem. ' +
      'Pokud nekdo tuto noc zabije vaseho chranence, ZEMRETE MISTO NEJ. ' +
      'Muzete chranit jineho hrace kazdou noc. Cil: Chranit obcany, i za cenu vlastniho zivota.',
    nightActions: ['bodyguard_protect'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'slime',
    name: 'Slina',
    side: 'mesto',
    description:
      'Jste Slina. Kazdou noc nekoho "naslinite" a dotychy je tuto noc NESMRTELNY - ' +
      'slina zastavi jeden utok. Pokud na nej ale zautoci vice lidi, druhy utok uz slina nezastavi. ' +
      'Cil: Pomoci mestu prezit noci.',
    nightActions: ['slime_protect'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'doctor',
    name: 'Doktor',
    side: 'mesto',
    description:
      'Jste Doktor. Kazdou noc ukazete na jednu osobu a pokud byla tuto noc zranena, VYLECITE ji. ' +
      'NEVITE vsak, koho zabili - musite hadat. Nelze vylecit obeti Prasaka (to neni zraneni, to je... neco jineho). ' +
      'Cil: Zachranovat obcany naslepo.',
    nightActions: ['doctor_heal'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'pathologist',
    name: 'Patolog',
    side: 'mesto',
    description:
      'Jste Patolog - vylepsena verze Doktora. Kazdou noc VIDITE, koho zabili, a muzete se ROZHODNOUT, ' +
      'jestli ho vylecite, nebo ne. Mozna chcete nechat zemrit mafiany? Cil: Strategicky zachranovat obcany.',
    nightActions: ['pathologist_heal'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'amor',
    name: 'Amor',
    side: 'mesto',
    description:
      'Jste Amor. Na zacatku hry (typicky prvni noc) urcite DVA HRACE, kteri se do sebe zamiluji. ' +
      'Pokud jeden ze zamilovanych zemre, ZEMRE I TEN DRUHY (zalem). ' +
      'Budte chytri - parujte lidi, o kterych si myslite, ze patri k ruznym stranam! Cil: Pomoci mestu.',
    nightActions: ['amor_pair'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'girl',
    name: 'Holcicka s dalekohledem',
    side: 'mesto',
    description:
      'Jste Holcicka s dalekohledem. V noci se OPATRNE divate a zjistite ROLI jednoho hrace. ' +
      'Na rozdil od Katanyho nemusite volit mezi vysetrovanim a strilenim - vy jen pozorujete. ' +
      'Cil: Pomoci mestu odhalit mafiany svymi pozorovacimi schopnostmi.',
    nightActions: ['girl_spy'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'blonde',
    name: 'Blondyna',
    side: 'mesto',
    description:
      'Jste Blondyna. JEDNOU ZA HRU se muzete v noci probudit ve chvili, kdy jsou vzhuru mafiani, ' +
      'a ZARVAT JMENO jednoho z nich - vsichni se to dozvi! ' +
      'Pouzijte tuto schopnost moudre - mate jen jeden pokus. Cil: Odhalit mafiany.',
    nightActions: ['blonde_reveal'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'karel_gott',
    name: 'Karel Gott',
    side: 'mesto',
    description:
      'Jste Karel Gott (ci Pavarotti). VSE co rikate - obvineni, obhajoba, cokoliv - MUSITE ZPIVAT! ' +
      'Nemate zadnou specialni nocni schopnost, ale vas zpev muze byt mocnou zbrani i slabinou. ' +
      'Cil: Prezit a pomoct mestu - zpevem!',
    nightActions: [],
    maxCount: 1,
    unique: true,
  },

  // === SOLO / CHAOS ===
  {
    id: 'prasak',
    name: 'Prasak',
    side: 'solo',
    description:
      'Jste Prasak. Kazdou noc vyberete obet a zvolite, co ji provedete: ' +
      'RUCE (nemuze hlasovat), JAZYK (nemuze mluvit/obhajovat se), nebo ZPRASIT (1 kolo paralyzovana - hyba jen ocima, nemluvi). ' +
      'Obeti Prasaka NELZE vylecit Doktorem. Cil: Zprasit co nejvic lidi!',
    nightActions: ['prasak_hands', 'prasak_tongue', 'prasak_shock'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'serial_killer',
    name: 'Seriovy vrah',
    side: 'solo',
    description:
      'Jste Seriovy vrah. Kazdou noc ZABIJETE jednoho cloveka NOZEM (ne kulkou). ' +
      'Nejste na strane Mafie ani mesta - hrajete SÁM za sebe. ' +
      'Tunely Tunelare na vas NEPLATI - vzdy zabijete presne toho, koho chcete. Cil: Zustat jako POSLEDNI nazivu.',
    nightActions: ['serial_kill'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'tunneler',
    name: 'Tunelar',
    side: 'solo',
    description:
      'Jste Tunelar. Kazdou noc vytvorite TUNEL mezi dvema hráci. ' +
      'Kdyz nekdo ZASTRELI jednoho z nich, zemre MISTO NEJ ten druhy! ' +
      'Po strelbe se tunel propada. Na Serioveho vraha (ktery zabiji nozem) tunely NEPLATI. ' +
      'Cil: Manipulovat s obetmi a prezit.',
    nightActions: ['tunneler_tunnel'],
    maxCount: 1,
    unique: true,
  },
  {
    id: 'bomber',
    name: 'Sebevrazedny atentátník',
    side: 'solo',
    description:
      'Jste Sebevrazedny atentátník (Terorista). JEDNOU KDYKOLIV za hru se muzete ODPALIT - ' +
      'zemrete vy a DVA HRACI SEDICI VEDLE VAS. Muzete to udelat ve dne i v noci. ' +
      'Pouzijte to moudre - mate jen jeden pokus! Cil: Vzit s sebou co nejvic lidi.',
    nightActions: ['bomber_explode'],
    maxCount: 1,
    unique: true,
  },
];

export function getRoleById(id: string): RoleDefinition | undefined {
  return ROLES.find(r => r.id === id);
}

export function getRolesByIds(ids: string[]): RoleDefinition[] {
  return ROLES.filter(r => ids.includes(r.id));
}
