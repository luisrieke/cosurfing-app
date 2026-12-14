-- Find countries and cities in the language the visitor types in.
-- Country names: every country in ten languages plus its short and common English forms (Unicode CLDR via Intl.DisplayNames),
-- so "Deutschland", "Allemagne" or "Tailandia" find Germany and Thailand.
-- City exonyms: the names well-known cities carry in other languages ("Cologne" / "Köln", "Prag" / "Praha",
-- "Saigon" / "Ho Chi Minh City"). Each line goes to the most populous city of its country that already carries
-- one of the names; lines without such a city are skipped. The bulk of other-language city names comes from
-- GeoNames through scripts/import-city-aliases.mjs.

insert into public.country_names (country_code, name, key)
select split_part(l, '|', 1), n, ''
  from regexp_split_to_table($cn$AD|Andorre
AE|Emirates;Emirate;Vereinigte Arabische Emirate;Émirats arabes unis;Emiratos Árabes Unidos;Emirati Arabi Uniti;Emirados Árabes Unidos;Verenigde Arabische Emiraten;Zjednoczone Emiraty Arabskie;Birleşik Arap Emirlikleri;Förenade Arabemiraten;Uni Emirat Arab
AF|Afganistán;Afeganistão
AG|Antigua und Barbuda;Antigua-et-Barbuda;Antigua y Barbuda;Antigua e Barbuda;Antigua en Barbuda;Antigua i Barbuda;Antigua ve Barbuda;Antigua och Barbuda;Antigua dan Barbuda
AL|Albanien;Albanie;Arnavutluk
AM|Armenien;Arménie;Ermenistan
AQ|Antarktis;Antarctique;Antártida;Antartide;Antarktyda;Antarktika
AR|Argentinien;Argentine;Argentinië;Argentyna;Arjantin
AS|Amerikanisch-Samoa;Samoa américaines;Samoa Americana;Samoa Americane;Amerikaans-Samoa;Samoa Amerykańskie;Amerikan Samoası;Amerikanska Samoa;Samoa Amerika
AT|Österreich;Autriche;Oostenrijk;Avusturya;Österrike
AU|Australien;Australie;Avustralya
AX|Ålandinseln;Îles Åland;Islas Aland;Isole Åland;Ilhas Aland;Åland;Wyspy Alandzkie;Åland Adaları;Kepulauan Aland
AZ|Aserbaidschan;Azerbaïdjan;Azerbaiyán;Azerbaigian;Azerbaijão;Azerbeidzjan;Azerbejdżan;Azerbaycan;Azerbajdzjan
BA|Bosnia;Bosnien und Herzegowina;Bosnie-Herzégovine;Bosnia y Herzegovina;Bosnia ed Erzegovina;Bósnia e Herzegovina;Bosnië en Herzegovina;Bośnia i Hercegowina;Bosna-Hersek;Bosnien och Hercegovina;Bosnia dan Herzegovina
BB|Barbade
BD|Bangladesch;Bangladés;Bangladesz
BE|Belgien;Belgique;Bélgica;Belgio;België;Belgia;Belçika
BF|Burquina Faso
BG|Bulgarien;Bulgarie;Bulgarije;Bułgaria;Bulgaristan
BH|Bahreïn;Baréin;Bahrajn;Bahreyn
BL|Saint-Barthélemy;San Bartolomé;São Bartolomeu
BM|Bermudes;Bermudas;Bermudy
BN|Brunei Darussalam
BO|Bolivien;Bolivie;Boliwia;Bolivya
BQ|Karibische Niederlande;Pays-Bas caribéens;Caribe neerlandés;Caraibi Olandesi;Países Baixos Caribenhos;Caribisch Nederland;Niderlandy Karaibskie;Karayip Hollandası;Karibiska Nederländerna;Belanda Karibia
BR|Brasilien;Brésil;Brasil;Brasile;Brazilië;Brazylia;Brezilya
BS|Bahamy;Bahamalar;Bahama
BT|Bhoutan;Bután;Butão
BV|Bouvetinsel;Île Bouvet;Isla Bouvet;Isola Bouvet;Ilha Bouvet;Bouveteiland;Wyspa Bouveta;Bouvet Adası;Bouvetön;Pulau Bouvet
BW|Botsuana;Botsvana
BY|Biélorussie;Bielorrusia;Białoruś
BZ|Belice
CA|Kanada
CC|Cocos Islands;Kokosinseln;Îles Cocos;Islas Cocos;Isole Cocos (Keeling);Ilhas Cocos (Keeling);Cocoseilanden;Wyspy Kokosowe;Cocos (Keeling) Adaları;Kokosöarna;Kepulauan Cocos (Keeling)
CD|Kongo-Kinshasa;República Democrática del Congo;Demokratyczna Republika Konga;Kongo - Kinşasa
CF|Zentralafrikanische Republik;République centrafricaine;República Centroafricana;Repubblica Centrafricana;Centraal-Afrikaanse Republiek;Republika Środkowoafrykańska;Orta Afrika Cumhuriyeti;Centralafrikanska republiken;Republik Afrika Tengah
CG|Kongo-Brazzaville;Congo;República do Congo;Kongo;Kongo - Brazavil
CH|Schweiz;Suisse;Suiza;Svizzera;Suíça;Zwitserland;Szwajcaria;İsviçre;Swiss
CI|Costa d’Avorio;Costa do Marfim;Ivoorkust;Elfenbenskusten
CK|Cookinseln;Îles Cook;Islas Cook;Isole Cook;Ilhas Cook;Cookeilanden;Wyspy Cooka;Cook Adaları;Cooköarna;Kepulauan Cook
CL|Chili;Cile;Şili
CM|Kamerun;Cameroun;Camerún;Camarões;Kameroen
CN|Chine;Cina;Chiny;Çin;Kina;Tiongkok
CO|Kolumbien;Colombie;Kolumbia;Kolombiya;Kolombia
CR|Kostaryka;Kosta Rika
CU|Kuba
CV|Cabo Verde;Cap-Vert;Capo Verde;Kaapverdië;Republika Zielonego Przylądka;Kap Verde;Tanjung Verde
CW|Curazao
CX|Weihnachtsinsel;Île Christmas;Isla de Navidad;Isola Christmas;Ilha Christmas;Christmaseiland;Wyspa Bożego Narodzenia;Christmas Adası;Julön;Pulau Natal
CY|Zypern;Chypre;Chipre;Cipro;Cypr;Kıbrıs;Cypern;Siprus
CZ|Tschechien;Tchéquie;Chequia;Cechia;Tchéquia;Tsjechië;Czechy;Çekya;Tjeckien;Ceko
DE|Deutschland;Allemagne;Alemania;Germania;Alemanha;Duitsland;Niemcy;Almanya;Tyskland;Jerman
DJ|Dschibuti;Yibuti;Gibuti;Djibuti;Dżibuti;Cibuti;Jibuti
DK|Dänemark;Dinamarca;Danimarca;Denemarken;Dania;Danimarka;Danmark
DM|Dominique;Dominika
DO|Dominikanische Republik;République dominicaine;República Dominicana;Dominicaanse Republiek;Dominikana;Dominik Cumhuriyeti;Dominikanska republiken;Republik Dominika
DZ|Algerien;Algérie;Argelia;Algerije;Algieria;Cezayir;Algeriet;Aljazair
EC|Équateur;Equador;Ekwador;Ekvador;Ekuador
EE|Estland;Estonie;Estonya
EG|Ägypten;Égypte;Egipto;Egitto;Egipt;Mısır;Egypten;Mesir
EH|Westsahara;Sahara occidental;Sahara Occidentale;Saara Ocidental;Westelijke Sahara;Sahara Zachodnia;Batı Sahra;Västsahara;Sahara Barat
ER|Érythrée;Eritreia;Erytrea;Eritre
ES|Spanien;Espagne;España;Spagna;Espanha;Spanje;Hiszpania;İspanya;Spanyol
ET|Äthiopien;Éthiopie;Etiopía;Etiyopya;Etiopien
FI|Finlande;Finlandia;Finlandiya
FJ|Fidschi;Fidji;Fiyi;Figi;Fidżi
FK|Falklandinseln;Îles Malouines;Islas Malvinas;Isole Falkland;Ilhas Malvinas;Falklandeilanden;Falklandy;Falkland Adaları;Falklandsöarna;Kepulauan Falkland
FM|Mikronesien;Micronésie;Mikronezja;Mikronezya;Mikronesia
FO|Färöer;Îles Féroé;Islas Feroe;Isole Fær Øer;Ilhas Faroé;Faeröer;Wyspy Owcze;Faroe Adaları;Färöarna;Kepulauan Faroe
FR|Frankreich;Francia;França;Frankrijk;Francja;Fransa;Frankrike;Prancis
GA|Gabun;Gabão
GB|UK;Great Britain;Britain;England;Großbritannien;Angleterre;Inghilterra;Inglaterra;Vereinigtes Königreich;Royaume-Uni;Reino Unido;Regno Unito;Verenigd Koninkrijk;Wielka Brytania;Birleşik Krallık;Storbritannien;Inggris Raya
GD|Grenade;Granada
GE|Georgien;Géorgie;Gruzja;Gürcistan
GF|Französisch-Guayana;Guyane française;Guayana Francesa;Guyana Francese;Guiana Francesa;Frans-Guyana;Gujana Francuska;Fransız Guyanası;Franska Guyana;Guyana Prancis
GG|Guernesey
GH|Gana
GI|Gibilterra;Cebelitarık
GL|Grönland;Groenland;Groenlandia;Grenlandia
GM|Gambie;Gambiya
GN|Guinée;Gwinea;Gine
GP|Guadalupe;Guadalupa;Gwadelupa
GQ|Äquatorialguinea;Guinée équatoriale;Guinea Ecuatorial;Guinea Equatoriale;Guiné Equatorial;Gwinea Równikowa;Ekvator Ginesi;Ekvatorialguinea;Guinea Ekuatorial
GR|Griechenland;Grecia;Griekenland;Grecja;Yunanistan;Grekland;Yunani
GS|Südgeorgien und die Südlichen Sandwichinseln;Géorgie du Sud-et-les Îles Sandwich du Sud;Islas Georgia del Sur y Sandwich del Sur;Georgia del Sud e Sandwich Australi;Ilhas Geórgia do Sul e Sandwich do Sul;Zuid-Georgia en Zuidelijke Sandwicheilanden;Georgia Południowa i Sandwich Południowy;Güney Georgia ve Güney Sandwich Adaları;Sydgeorgien och Sydsandwichöarna;Georgia Selatan & Kep. Sandwich Selatan
GT|Gwatemala
GW|Guinée-Bissau;Gwinea Bissau;Gine-Bissau
GY|Guiana;Gujana
HK|Hong Kong;Sonderverwaltungsregion Hongkong;R.A.S. chinoise de Hong Kong;RAE de Hong Kong (China);RAS di Hong Kong;Hong Kong, RAE da China;Hongkong SAR van China;SRA Hongkong (Chiny);Çin Hong Kong ÖİB;Hongkong SAR;Hong Kong DAK Tiongkok
HM|Heard und McDonaldinseln;Îles Heard-et-MacDonald;Islas Heard y McDonald;Isole Heard e McDonald;Ilhas Heard e McDonald;Heard en McDonaldeilanden;Wyspy Heard i McDonalda;Heard Adası ve McDonald Adaları;Heardön och McDonaldöarna;Pulau Heard dan Kepulauan McDonald
HR|Kroatien;Croatie;Croacia;Croazia;Kroatië;Chorwacja;Hırvatistan;Kroasia
HU|Ungarn;Hongrie;Hungría;Ungheria;Hongarije;Węgry;Macaristan;Ungern;Hungaria
ID|Indonesien;Indonésie;Indonezja;Endonezya
IE|Irland;Irlande;Irlanda;Ierland;Irlandia
IL|Israele;Izrael;İsrail
IM|Île de Man;Isla de Man;Isola di Man;Ilha de Man;Wyspa Man;Man Adası;Pulau Man
IN|Indien;Inde;Indie;Hindistan
IO|Britisches Territorium im Indischen Ozean;Territoire britannique de l’océan Indien;Territorio Británico del Océano Índico;Territorio Britannico dell’Oceano Indiano;Território Britânico do Oceano Índico;Brits Indische Oceaanterritorium;Brytyjskie Terytorium Oceanu Indyjskiego;Britanya Hint Okyanusu Toprakları;Brittiska territoriet i Indiska oceanen;Wilayah Inggris di Samudra Hindia
IQ|Irak;Iraque
IR|Irã
IS|Island;Islande;Islandia;Islanda;IJsland;İzlanda
IT|Italien;Italie;Italia;Włochy;İtalya
JM|Jamaika;Jamaïque;Giamaica;Jamajka
JO|Jordanien;Jordanie;Jordania;Giordania;Ürdün;Yordania
JP|Japon;Giappone;Japão;Japonia;Japonya;Jepang
KE|Kenia;Quênia
KG|Kirgisistan;Kirghizstan;Kirguistán;Kirghizistan;Quirguistão;Kirgizië;Kirgistan;Kırgızistan;Kirgizistan;Kirgizstan
KH|Kambodscha;Cambodge;Camboya;Cambogia;Camboja;Cambodja;Kambodża;Kamboçya;Kambodja;Kamboja
KI|Quiribati
KM|Komoren;Comores;Comoras;Comore;Comoren;Komory;Komorlar;Komorerna;Komoro
KN|St. Kitts und Nevis;Saint-Christophe-et-Niévès;San Cristóbal y Nieves;Saint Kitts e Nevis;São Cristóvão e Névis;Saint Kitts i Nevis;Saint Kitts ve Nevis;S:t Kitts och Nevis;Saint Kitts dan Nevis
KP|Nordkorea;Corée du Nord;Corea del Norte;Corea del Nord;Coreia do Norte;Korea Północna;Kuzey Kore;Korea Utara
KR|Südkorea;Corée du Sud;Corea del Sur;Corea del Sud;Coreia do Sul;Zuid-Korea;Korea Południowa;Güney Kore;Sydkorea;Korea Selatan
KW|Koweït;Koeweit;Kuwejt;Kuveyt
KY|Kaimaninseln;Îles Caïmans;Islas Caimán;Isole Cayman;Ilhas Cayman;Kaaimaneilanden;Kajmany;Cayman Adaları;Caymanöarna;Kepulauan Cayman
KZ|Kasachstan;Kazajistán;Kazakistan;Cazaquistão;Kazachstan;Kazakstan
LB|Libanon;Liban;Líbano;Lübnan
LC|Sainte-Lucie;Santa Lucía;Saint Lucia
LR|Liberya
LS|Lesoto
LT|Litauen;Lituanie;Lituania;Litouwen;Litwa;Litvanya
LU|Luxemburg;Luxemburgo;Lussemburgo;Luksemburg
LV|Lettland;Lettonie;Letonia;Łotwa;Letonya
LY|Libyen;Libye;Libia;Libië
MA|Marokko;Maroc;Marruecos;Marocco;Marrocos;Fas;Marocko
MC|Monako
MD|Republik Moldau;Moldavie;Moldavia;Mołdawia;Moldavien
ME|Czarnogóra;Karadağ
MF|Saint-Martin;San Martín;São Martinho
MG|Madagaskar
MH|Marshallinseln;Îles Marshall;Islas Marshall;Isole Marshall;Ilhas Marshall;Marshalleilanden;Wyspy Marshalla;Marshall Adaları;Marshallöarna;Kepulauan Marshall
MK|Nordmazedonien;Macédoine du Nord;Macedonia del Norte;Macedonia del Nord;Macedônia do Norte;Noord-Macedonië;Macedonia Północna;Kuzey Makedonya;Nordmakedonien;Makedonia Utara
MM|Myanmar;Myanmar (Birmanie);Myanmar (Birmania);Mianmar (Birmânia);Myanmar (Birma);Mjanma (Birma)
MN|Mongolei;Mongolie;Moğolistan;Mongoliet
MO|Macao;Sonderverwaltungsregion Macau;R.A.S. chinoise de Macao;RAE de Macao (China);RAS di Macao;Macau, RAE da China;Macau SAR van China;SRA Makau (Chiny);Çin Makao ÖİB;Macao SAR;Makau DAK Tiongkok
MP|Nördliche Marianen;Îles Mariannes du Nord;Islas Marianas del Norte;Isole Marianne Settentrionali;Ilhas Marianas do Norte;Noordelijke Marianen;Mariany Północne;Kuzey Mariana Adaları;Nordmarianerna;Kepulauan Mariana Utara
MQ|Martinica;Martynika;Martinik
MR|Mauretanien;Mauritanie;Mauretania;Moritanya
MT|Malte
MU|Maurice;Mauricio
MV|Malediven;Maldivas;Maldive;Maldiven;Malediwy;Maldivler;Maldiverna;Maladewa
MW|Malaui;Malavi
MX|Mexiko;Mexique;Messico;Meksyk;Meksika;Meksiko
MY|Malaisie;Malasia;Maleisië;Malezja;Malezya
MZ|Mosambik;Mozambico;Moçambique;Mozambik
NA|Namibie;Namibya
NC|Neukaledonien;Nouvelle-Calédonie;Nueva Caledonia;Nuova Caledonia;Nova Caledônia;Nieuw-Caledonië;Nowa Kaledonia;Yeni Kaledonya;Nya Kaledonien;Kaledonia Baru
NE|Nijer
NF|Norfolkinsel;Île Norfolk;Isla Norfolk;Isola Norfolk;Ilha Norfolk;Norfolk;Norfolk Adası;Norfolkön;Kepulauan Norfolk
NG|Nijerya
NI|Nikaragua
NL|Holland;Holanda;Olanda;Niederlande;Pays-Bas;Países Bajos;Paesi Bassi;Países Baixos;Nederland;Holandia;Hollanda;Nederländerna;Belanda
NO|Norwegen;Norvège;Noruega;Norvegia;Norwegia;Norveç;Norge
NZ|Neuseeland;Nouvelle-Zélande;Nueva Zelanda;Nuova Zelanda;Nova Zelândia;Nieuw-Zeeland;Nowa Zelandia;Yeni Zelanda;Nya Zeeland;Selandia Baru
OM|Omã;Umman
PE|Pérou
PF|Französisch-Polynesien;Polynésie française;Polinesia Francesa;Polinesia Francese;Frans-Polynesië;Polinezja Francuska;Fransız Polinezyası;Franska Polynesien;Polinesia Prancis
PG|Papua-Neuguinea;Papouasie-Nouvelle-Guinée;Papúa Nueva Guinea;Papua Nuova Guinea;Papua-Nova Guiné;Papoea-Nieuw-Guinea;Papua-Nowa Gwinea;Papua Yeni Gine;Papua Nya Guinea;Papua Nugini
PH|Philippinen;Filipinas;Filippine;Filipijnen;Filipiny;Filipinler;Filippinerna;Filipina
PK|Paquistão
PL|Polen;Pologne;Polonia;Polska;Polonya;Polandia
PM|St. Pierre und Miquelon;Saint-Pierre-et-Miquelon;San Pedro y Miquelón;Saint-Pierre e Miquelon;São Pedro e Miquelão;Saint-Pierre en Miquelon;Saint-Pierre i Miquelon;Saint Pierre ve Miquelon;S:t Pierre och Miquelon;Saint Pierre dan Miquelon
PN|Pitcairn;Pitcairninseln;Îles Pitcairn;Islas Pitcairn;Isole Pitcairn;Ilhas Pitcairn;Pitcairneilanden;Pitcairn Adaları;Pitcairnöarna;Kepulauan Pitcairn
PR|Porto Rico;Portoryko;Porto Riko;Puerto Riko
PS|Palestine;Palästinensische Autonomiegebiete;Territoires palestiniens;Territorios Palestinos;Territori Palestinesi;Palestijnse gebieden;Terytoria Palestyńskie;Filistin Bölgeleri;Palestinska territorierna;Wilayah Palestina
PT|Portogallo;Portugalia;Portekiz
PW|Palaos
PY|Paraguai;Paragwaj
QA|Katar;Catar
RE|La Réunion;Riunione;Reunião
RO|Rumänien;Roumanie;Rumanía;Romênia;Roemenië;Rumunia;Romanya
RS|Serbien;Serbie;Sérvia;Servië;Sırbistan
RU|Russland;Russie;Rosja;Rusya;Ryssland
RW|Ruanda
SA|Saudi-Arabien;Arabie saoudite;Arabia Saudí;Arabia Saudita;Saoedi-Arabië;Arabia Saudyjska;Suudi Arabistan;Arab Saudi
SB|Salomonen;Îles Salomon;Islas Salomón;Isole Salomone;Ilhas Salomão;Salomonseilanden;Wyspy Salomona;Solomon Adaları;Salomonöarna;Kepulauan Solomon
SC|Seychellen;Seicheles;Seszele;Seyşeller;Seychellerna
SD|Soudan;Sudão;Soedan
SE|Schweden;Suède;Suecia;Svezia;Zweden;Szwecja;İsveç;Sverige;Swedia
SG|Singapur;Singapour;Singapura
SH|Sainte-Hélène;Santa Elena;Sant’Elena;Santa Helena;Sint-Helena;Wyspa Świętej Heleny;Saint Helena
SI|Slowenien;Slovénie;Eslovenia;Słowenia;Slovenya;Slovenien
SJ|Spitzbergen und Jan Mayen;Svalbard et Jan Mayen;Svalbard y Jan Mayen;Svalbard e Jan Mayen;Spitsbergen en Jan Mayen;Svalbard i Jan Mayen;Svalbard ve Jan Mayen;Svalbard och Jan Mayen;Kepulauan Svalbard dan Jan Mayen
SK|Slowakei;Slovaquie;Eslovaquia;Slovacchia;Slowakije;Słowacja;Slovakya;Slovakien
SL|Sierra Leona;Serra Leoa
SM|Saint-Marin
SO|Somalie;Somali
SR|Surinam
SS|Südsudan;Soudan du Sud;Sudán del Sur;Sudão do Sul;Zuid-Soedan;Sudan Południowy;Güney Sudan;Sydsudan;Sudan Selatan
ST|São Tomé und Príncipe;Sao Tomé-et-Principe;Santo Tomé y Príncipe;Sao Tomé en Principe;Wyspy Świętego Tomasza i Książęca;Sao Tome ve Principe;São Tomé och Príncipe;Sao Tome dan Principe
SV|Salvador;Salwador
SX|Saint-Martin (partie néerlandaise)
SY|Syrien;Syrie;Siria;Suriye;Suriah
SZ|Esuatini;Esvatini
TC|Turks- und Caicosinseln;Îles Turques-et-Caïques;Islas Turcas y Caicos;Isole Turks e Caicos;Ilhas Turcas e Caicos;Turks- en Caicoseilanden;Turks i Caicos;Turks ve Caicos Adaları;Turks- och Caicosöarna;Kepulauan Turks dan Caicos
TD|Tschad;Tchad;Ciad;Chade;Tsjaad;Czad;Çad
TF|Französische Süd- und Antarktisgebiete;Terres australes françaises;Territorios Australes Franceses;Terre Australi Francesi;Territórios Franceses do Sul;Franse Gebieden in de zuidelijke Indische Oceaan;Francuskie Terytoria Południowe i Antarktyczne;Fransız Güney Toprakları;Franska sydterritorierna;Wilayah Selatan Prancis
TH|Thaïlande;Tailandia;Thailandia;Tajlandia;Tayland
TJ|Tadschikistan;Tadjikistan;Tayikistán;Tagikistan;Tadjiquistão;Tadzjikistan;Tadżykistan;Tacikistan
TK|Tokelauöarna
TL|Timor oriental;Timor Est;Oost-Timor;Timor Wschodni
TM|Turcomenistão
TN|Tunesien;Tunisie;Túnez;Tunesië;Tunezja;Tunus;Tunisien
TR|Türkei;Turquie;Turquía;Turchia;Turkije;Turcja;Turkiet;Turki
TT|Trinidad und Tobago;Trinité-et-Tobago;Trinidad y Tobago;Trinidad e Tobago;Trinidad en Tobago;Trynidad i Tobago;Trinidad ve Tobago;Trinidad och Tobago;Trinidad dan Tobago
TW|Tajwan;Tayvan
TZ|Tansania;Tanzanie;Tanzanya
UA|Ucrania;Ucraina;Oekraïne;Ukraina;Ukrayna
UG|Ouganda;Oeganda
UM|Amerikanische Überseeinseln;Îles mineures éloignées des États-Unis;Islas menores alejadas de EE. UU.;Isole Minori Esterne degli Stati Uniti;Ilhas Menores Distantes dos EUA;Kleine afgelegen eilanden van de Verenigde Staten;Dalekie Wyspy Mniejsze Stanów Zjednoczonych;ABD Küçük Harici Adaları;USA:s yttre öar;Kepulauan Terluar AS
US|US;America;Amerika;Vereinigte Staaten;États-Unis;Estados Unidos;Stati Uniti;Verenigde Staten;Stany Zjednoczone;Amerika Birleşik Devletleri;USA;Amerika Serikat
UY|Uruguai;Urugwaj
UZ|Usbekistan;Ouzbékistan;Uzbequistão;Oezbekistan;Özbekistan
VA|Vatikanstadt;État de la Cité du Vatican;Ciudad del Vaticano;Città del Vaticano;Cidade do Vaticano;Vaticaanstad;Watykan;Vatikan;Vatikanstaten
VC|St. Vincent und die Grenadinen;Saint-Vincent-et-les Grenadines;San Vicente y las Granadinas;Saint Vincent e Grenadine;São Vicente e Granadinas;Saint Vincent en de Grenadines;Saint Vincent i Grenadyny;Saint Vincent ve Grenadinler;S:t Vincent och Grenadinerna;Saint Vincent dan Grenadine
VE|Wenezuela
VG|Britische Jungferninseln;Îles Vierges britanniques;Islas Vírgenes Británicas;Isole Vergini Britanniche;Ilhas Virgens Britânicas;Britse Maagdeneilanden;Brytyjskie Wyspy Dziewicze;Britanya Virjin Adaları;Brittiska Jungfruöarna;Kepulauan Virgin Britania Raya
VI|Amerikanische Jungferninseln;Îles Vierges des États-Unis;Islas Vírgenes de EE. UU.;Isole Vergini Americane;Ilhas Virgens Americanas;Amerikaanse Maagdeneilanden;Wyspy Dziewicze Stanów Zjednoczonych;ABD Virjin Adaları;Amerikanska Jungfruöarna;Kepulauan Virgin Amerika Serikat
VN|Vietnã;Wietnam
WF|Wallis und Futuna;Wallis-et-Futuna;Wallis y Futuna;Wallis e Futuna;Wallis en Futuna;Wallis i Futuna;Wallis ve Futuna;Wallis- och Futunaöarna;Kepulauan Wallis dan Futuna
YE|Jemen;Iêmen;Yaman
YT|Majotta
ZA|Südafrika;Afrique du Sud;Sudáfrica;África do Sul;Zuid-Afrika;Republika Południowej Afryki;Güney Afrika;Sydafrika;Afrika Selatan
ZM|Sambia;Zambie;Zambiya
ZW|Simbabwe;Zimbabue;Zimbabve$cn$, E'\n') as l,
       unnest(string_to_array(split_part(l, '|', 2), ';')) as n
on conflict do nothing;

with lines as (
  select split_part(l, '|', 1) as country_code,
         string_to_array(split_part(l, '|', 2), ';') as names
    from regexp_split_to_table($ex$DE|Köln;Cologne;Colonia;Colónia;Keulen;Kolonia;Koeln
DE|München;Munich;Monaco di Baviera;Múnich;Munique;Monachium;Muenchen
DE|Nürnberg;Nuremberg;Norimberga;Núremberg;Nuernberg
DE|Frankfurt am Main;Frankfurt;Francfort;Francoforte;Fráncfort
DE|Berlin;Berlino;Berlín;Berlim
DE|Hamburg;Hambourg;Amburgo;Hamburgo
DE|Düsseldorf;Duesseldorf;Dusseldorf
DE|Hannover;Hanover;Hanovre
DE|Braunschweig;Brunswick
DE|Aachen;Aix-la-Chapelle;Aquisgrana;Aquisgrán
DE|Regensburg;Ratisbon;Ratisbonne
DE|Leipzig;Lipsia
DE|Dresden;Dresde;Dresda
AT|Wien;Vienna;Vienne;Viena;Wiedeń;Bécs
AT|Salzburg;Salzburgo;Salisburgo
CH|Zürich;Zurich;Zurigo;Zúrich;Zuerich
CH|Genève;Geneva;Genf;Ginevra;Ginebra;Genebra
CH|Luzern;Lucerne;Lucerna
CH|Basel;Bâle;Basilea;Basle
CH|Bern;Berne;Berna
CZ|Praha;Prague;Prag;Praga
CZ|Brno;Brünn
PT|Lisboa;Lisbon;Lissabon;Lisbonne;Lisbona
PT|Porto;Oporto
IT|Roma;Rome;Rom
IT|Firenze;Florence;Florenz;Florencia
IT|Venezia;Venice;Venedig;Venise;Venecia;Veneza
IT|Milano;Milan;Mailand;Milán;Milão
IT|Napoli;Naples;Neapel;Nápoles
IT|Torino;Turin;Turín;Turim
IT|Genova;Genoa;Genua;Gênes;Génova
IT|Padova;Padua;Padoue
IT|Siracusa;Syracuse;Syrakus
IT|Mantova;Mantua
IT|Bolzano;Bozen
IT|Trento;Trient
PL|Warszawa;Warsaw;Warschau;Varsovie;Varsavia;Varsovia;Varsóvia
PL|Kraków;Cracow;Krakow;Krakau;Cracovie;Cracovia
PL|Gdańsk;Danzig;Gdansk
PL|Wrocław;Breslau;Wroclaw
PL|Poznań;Posen;Poznan
PL|Szczecin;Stettin
RU|Moscow;Moskva;Moskau;Moscou;Mosca;Moscú;Moskwa;Москва
RU|Saint Petersburg;Sankt-Peterburg;Sankt Petersburg;St. Petersburg;Saint-Pétersbourg;San Pietroburgo;San Petersburgo;Санкт-Петербург
BE|Brussels;Bruxelles;Brüssel;Brussel;Bruselas;Bruxelas;Bruksela
BE|Antwerpen;Antwerp;Anvers;Amberes;Anversa
BE|Gent;Ghent;Gand;Gante
BE|Brugge;Bruges;Brügge;Brujas
BE|Liège;Lüttich;Luik;Lieja
NL|The Hague;Den Haag;'s-Gravenhage;La Haye;L'Aia;La Haya;Haia
DK|København;Copenhagen;Kopenhagen;Copenhague;Copenaghen;Kopenhaga
SE|Göteborg;Gothenburg;Goteborg;Göteborg
SE|Stockholm;Stoccolma;Estocolmo;Sztokholm
GR|Athens;Athína;Athen;Athènes;Atene;Atenas;Ateny;Αθήνα
GR|Thessaloníki;Thessaloniki;Saloniki;Salonica;Salonique;Tesalónica;Θεσσαλονίκη
GR|Heraklion;Iraklio;Iraklion;Candia
GR|Chania;Chaniá;Hania;Canea
GR|Corfu;Kerkyra;Korfu;Corfou
ES|Sevilla;Seville;Séville;Siviglia
ES|Zaragoza;Saragossa;Saragosse
ES|A Coruña;La Coruña;Corunna;Coruna
ES|San Sebastián;Donostia;Saint-Sébastien
ES|Bilbao;Bilbo
ES|Palma;Palma de Mallorca;Palma de Majorque
ES|Valencia;València;Valence;Valencia
ES|Barcelona;Barcelone;Barcellona
ES|Cádiz;Cadiz;Cadix
FR|Paris;Parigi;París;Paryż
FR|Lyon;Lione;Lyons
FR|Marseille;Marseilles;Marsiglia;Marsella;Marselha
FR|Nice;Nizza;Niza
FR|Strasbourg;Straßburg;Strasburgo;Estrasburgo
FR|Toulouse;Tolosa
FR|Bordeaux;Burdeos
RO|Bucharest;București;Bukarest;Bucarest;Bucareste;Bukareszt
RO|Cluj-Napoca;Cluj;Klausenburg
RS|Belgrade;Beograd;Belgrad;Belgrado;Белград
UA|Kyiv;Kiev;Kiew;Kijów;Київ;Киев
UA|Lviv;Lwów;Lemberg;Lvov;Львів
UA|Odesa;Odessa;Одеса
HU|Budapest;Budapeszt
HR|Dubrovnik;Ragusa
HR|Split;Spalato
HR|Zagreb;Agram;Zagabria
SI|Ljubljana;Laibach;Lubiana
SK|Bratislava;Pressburg;Pozsony
LT|Vilnius;Wilno;Wilna
EE|Tallinn;Reval
LV|Riga;Rīga;Ryga
TR|Istanbul;İstanbul;Constantinople;Estambul;Stambuł
TR|Izmir;İzmir;Smyrna
TR|Antalya;Adalia
CN|Beijing;Peking;Pékin;Pechino;Pekín;Pequim;Pekin;北京
CN|Shanghai;Schanghai;Shanghái;上海
CN|Guangzhou;Canton;Kanton;广州
CN|Hong Kong;Hongkong;香港
CN|Xi'an;Xian;西安
VN|Ho Chi Minh City;Saigon;Sài Gòn;Thành phố Hồ Chí Minh;Ho-Chi-Minh-Stadt;HCMC
VN|Hanoi;Hà Nội;Ha Noi
VN|Da Nang;Đà Nẵng;Danang
VN|Hoi An;Hội An
VN|Hue;Huế
IN|Mumbai;Bombay
IN|Kolkata;Calcutta;Kalkutta
IN|Chennai;Madras
IN|Bengaluru;Bangalore
IN|Varanasi;Benares;Banaras
IN|Puducherry;Pondicherry
IN|Kochi;Cochin
IN|Thiruvananthapuram;Trivandrum
IN|New Delhi;Neu-Delhi;Nuova Delhi;Delhi
MX|Mexico City;Ciudad de México;Mexiko-Stadt;Mexico;Città del Messico;Cidade do México;CDMX
ZA|Cape Town;Kaapstad;Kapstadt;Le Cap;Città del Capo;Ciudad del Cabo;Cidade do Cabo
ZA|Johannesburg;Joburg;Jo'burg
EG|Cairo;Kairo;Le Caire;El Cairo;Il Cairo;القاهرة
MA|Marrakesh;Marrakech;Marrakesch;Marrakech;Marrakeche
MA|Fes;Fès;Fez
MA|Tangier;Tanger;Tangeri;Tânger
JP|Tokyo;Tokio;Tōkyō;東京
JP|Kyoto;Kyōto;Kioto;京都
JP|Osaka;Ōsaka;大阪
KR|Seoul;Séoul;Seul;서울
KR|Busan;Pusan;부산
TH|Bangkok;Krung Thep;Bangkoc;กรุงเทพ;กรุงเทพมหานคร
TH|Chiang Mai;Chiangmai;เชียงใหม่
MM|Yangon;Rangoon
KH|Phnom Penh;Pnom Penh;Phnom-Penh
KH|Siem Reap;Siemreap
ID|Jakarta;Djakarta;Batavia
ID|Yogyakarta;Jogja;Jogjakarta;Djokja
SG|Singapore;Singapur;Singapour;Cingapura;Singapura
PH|Manila;Manille
IL|Jerusalem;Jérusalem;Gerusalemme;Jerusalén;Al-Quds;ירושלים
IL|Tel Aviv;Tel Aviv-Yafo;Tel-Aviv;Jaffa
GE|Tbilisi;Tiflis;Tbilissi;თბილისი
AM|Yerevan;Jerewan;Erevan;Eriwan;Երևան
IS|Reykjavík;Reykjavik
FI|Helsinki;Helsingfors
NO|Bergen;Bjørgvin
CY|Nicosia;Lefkosia;Lefkoşa
MT|Valletta;La Valletta;La Valette
US|New York City;New York;NYC;Nueva York;Nova Iorque
US|Los Angeles
US|San Francisco
US|New Orleans;La Nouvelle-Orléans;Nueva Orleans
BR|São Paulo;Sao Paulo;San Paolo
BR|Rio de Janeiro;Rio
AR|Buenos Aires;Bs As
CO|Bogotá;Bogota
CO|Medellín;Medellin
CO|Cartagena;Cartagena de Indias
PE|Cusco;Cuzco;Qosqo
EC|Quito;San Francisco de Quito
CU|Havana;La Habana;Havanna;La Havane;L'Avana;Havana
GT|Antigua Guatemala;Antigua$ex$, E'\n') as l
),
city as (
  select distinct on (ln.names) ln.names, c.id, c.name
    from lines ln
    join public.cities c on c.country_code = ln.country_code
   where public.search_key(c.name) in (select public.search_key(n) from unnest(ln.names) n)
   order by ln.names, c.population desc nulls last
)
insert into public.city_names (city_id, name, key, source)
select distinct on (city.id, public.search_key(n)) city.id, n, public.search_key(n), 'manual'
  from city, unnest(city.names) n
 where public.search_key(n) <> public.search_key(city.name)
   and char_length(public.search_key(n)) >= 3
on conflict do nothing;
