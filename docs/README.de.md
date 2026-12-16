<p align="center">
  <img src="../booxidian-logo.svg" width="112" height="112" alt="Booxidian Logo">
</p>

<h1 align="center">Booxidian</h1>

<p align="center">
  <strong>Deine Onyx-Boox-Markierungen, Handschrift und Anmerkungen - automatisch in deinem Vault.</strong>
</p>

<p align="center">
  <a href="../README.md">English</a> · <strong>Deutsch</strong>
</p>

---

Booxidian ist ein Obsidian-Plugin, das einen Ordner auf **Onyx-Boox**-Exporte überwacht - Lesenotiz-Markierungen, Handschrift-PDFs und annotierte PDFs - und sie automatisch in deinen Vault importiert, ohne das manuelle Umbenennen und Verschieben.

Läuft auf dem Desktop und seit 1.3.0 auch mobil - einschließlich Obsidian auf dem Boox selbst. Ordner *außerhalb* des Vaults zu überwachen braucht Nodes Dateisystem und bleibt dem Desktop vorbehalten; mobil importierst du aus dem Vault heraus (überwachter Vault-Unterordner, Dateimenü oder Befehl). Und seit 1.4.0 auch umgekehrt: **jede Notiz als ePub exportieren**, um sie auf dem Boox zu lesen. Die Oberfläche des Plugins und die erzeugten Notizen gibt es auf **Deutsch und Englisch** (automatisch erkannt, überschreibbar).


## Warum es das gibt

Der Onyx-Boox-Exportweg ist mühsam: durchs Inhaltsverzeichnis tippen, in den lokalen Speicher exportieren, `.txt` in `.md` umbenennen, in den Vault verschieben, dann von Hand einen Extractor anstoßen. Booxidian nimmt die letzten drei Schritte ab - richte es auf einen Ordner, und jeder neue Export, der dort landet, wird zu Notizen.


## Was es importiert

| Boox-Export | Was Booxidian daraus macht |
| --- | --- |
| 📑 **Lesenotiz-Markierungen** (`.txt` / `.md`) | Saubere Markierungs-Notizen - eine pro Buch oder eine pro Buchseite in einem Unterordner. Beide Firmware-Layouts (V1 und V2). |
| ✍️ **Handschrift-PDFs** | Die Stiftstriche als **verlustfreies SVG** rekonstruiert (ein Ordner pro Notizbuch unter `handwriting/`), plus optionale **Text-Transkription** (vier Engines - siehe unten). |
| 🖍️ **Annotierte PDFs** | Das PDF in den Vault kopiert + eine Begleitnotiz, die jede Markierung wortgenau zitiert, mit `#page=N`-Deeplinks zurück ins Dokument. Das gilt auch für **per Stift ausgefüllte Formulare und Handouts**: Booxidian erkennt die gedruckte Seite unter der Tinte und behält sie. |
| 📝 **Reine Textnotizen** | Werden unverändert importiert. |

Alles wird **per Content-Hash dedupliziert**, ein erneuter Scan erzeugt also nie Duplikate - und automatische Scans schweigen zu Dateien, die schon im Vault sind. Ein **erneuter Export eines Buchs**, das schon eine Notiz hat, ergänzt dort nur die neuen Markierungen, statt eine zweite Notiz anzulegen.


## Screenshots

**Handschrift → verlustfreies SVG + optionale KI-Transkription.** Die Stiftstriche bleiben als Vektor-Faksimile erhalten; die Transkription steht zum schnellen Lesen darüber.

![Handschrift-Notiz: SVG-Faksimile mit KI-Transkription](screenshots/handwriting.png)

**Annotierte PDFs werden zu wortgenauen Notizen mit Seiten-Deeplinks.** Jede Markierung der Quellseite (rechts) wird in der Begleitnotiz (links) zitiert und per `#page=N` zurückverlinkt.

| Begleitnotiz | Quellseite |
| --- | --- |
| ![Begleitnotiz mit Seiten-Deeplinks](screenshots/highlights-note.png) | ![Markierte Quellseite](screenshots/source-page.png) |

**Einstellungen** - Watch-Ordner, Auto-Import und Highlight-Vorlage (links); Handschrift-Anbieter, lokaler Endpunkt und Timeout (rechts).

| Allgemein | Handschrift → Text |
| --- | --- |
| ![Allgemeine Einstellungen](screenshots/settings-general.png) | ![Transkriptions-Einstellungen](screenshots/settings-transcription.png) |


## Installation

**Über den Community-Plugins-Browser** (sobald aufgenommen): Einstellungen → Community-Plugins → Durchsuchen → **Booxidian** suchen → Installieren → Aktivieren.

**Manuell:** `main.js`, `manifest.json` und `styles.css` aus dem [neuesten Release](https://github.com/webline/onyx-boox-sync/releases) nach
`<vault>/.obsidian/plugins/onyx-boox-sync/` laden, dann in Einstellungen → Community-Plugins aktivieren.
(Die PDF-Engine — inklusive des pdf.js-Workers — steckt in `main.js`.)


## Eine Notiz auf dem Boox exportieren

Booxidian arbeitet mit dem **exportierten PDF** - der eine manuelle Schritt ist also, deinen handschriftlichen Notizblock im richtigen Format zu exportieren. Auf dem Gerät, unter **Notizen**:

1. **Lange** auf den Notizblock tippen (oder ihn öffnen) und **Teilen und Exportieren** wählen.
2. **Format → Vektor-PDF.** Das ist die entscheidende Wahl: Ein Vektor-PDF enthält die Stiftzüge als echte Vektoren, aus denen Booxidian ein verlustfreies SVG rekonstruiert. **Nicht** *Bitmap-PDF* (ein flaches Rasterbild), *Einzelne Seite (PNG)*, *TXT* oder *.note* wählen - daraus lässt sich weder Vektor-Handschrift noch Highlight-Text zurückgewinnen.
3. **Ebenen → Sichtbar** ist der Normalfall; exportiert die Ebenen, die du siehst. **Alle** nur, wenn du auch ausgeblendete Ebenen willst.
4. **Größe → Original** - das native Seitenmaß behalten, nicht auf A4/A3 skalieren.
5. **Exportieren** in den von Booxidian überwachten Ordner (oder direkt dorthin **Teilen**).

> Das `.note`-Format (Boox' eigenes Notizformat) wird bewusst **nicht** unterstützt - Booxidian liest stattdessen das Vektor-PDF.

Annotierte Lese-PDFs und Lesenotiz-Highlights werden aus der **Reader**-App exportiert, nicht aus Notizen; leg auch die in denselben Überwachungsordner.


## Die Dateien vom Boox auf den Mac bekommen

Nimm, was zu dir passt, und setze es als **externen Überwachungsordner**:

- **Syncthing** - P2P, keine Cloud, bidirektional; der Boox schreibt Exporte direkt in einen Ordner, der auf dem Mac landet. *(Empfohlen.)*
- **BooxDrop** - Dateien vom Gerät in den Browser des Macs schieben, in einen festen Download-Ordner.
- **Cloud-/Sync-Ordner** - den Boox in einen Dropbox-/iCloud-Ordner schreiben lassen, der ebenfalls auf den Mac synchronisiert.
- **USB / eingebundenes Gerät** - den Mountpunkt direkt überwachen.

Du kannst **mehrere Überwachungsordner** angeben, einen pro Zeile. Auf Wunsch **verschiebt Booxidian jede Datei in einen Unterordner `imported/`** ihres Überwachungsordners, sobald sie im Vault ist - so zeigt der Ordner immer nur Neues (bei Zwei-Wege-Sync wie Syncthing passiert das Verschieben auch auf dem Gerät).

Alternativ, wenn du Exporte *in* deinen Vault synchronisierst, setze stattdessen einen **zu überwachenden Vault-Unterordner** - das funktioniert auch mobil.


## Eine Notiz auf dem Boox lesen (ePub-Export)

Neu in 1.4.0, und zwar in die andere Richtung: **jede Notiz als ePub exportieren** und auf dem Boox lesen. Führe **„Aktive Notiz als ePub exportieren“** aus der Befehlspalette aus, oder klicke eine Notiz mit rechts an → **Als ePub exportieren (Booxidian)**.

- **Kein Pandoc, nichts zu installieren.** Obsidian selbst rendert die Notiz, daher sehen Wikilinks, eingebettete Notizen, Callouts, Fußnoten, Tabellen, Aufgabenlisten und Diagramme so aus wie in der Leseansicht.
- **Für E-Ink gemacht.** Das ePub schreibt dem Reader weder Schrift noch Ränder noch Zeilenabstand vor, so bleiben die Einstellungen von NeoReader maßgeblich. Jede Überschrift erster Ebene (`#`) beginnt ein neues Kapitel auf einer neuen Seite, das Inhaltsverzeichnis entsteht aus den Überschriften 1-3. Code bricht um, statt über den Rand zu laufen.
- **Du bestimmst, was ins Buch kommt.** Ein Dialog vor dem Export listet die Abschnitte der Notiz; was du auf dem Gerät nicht brauchst, lässt du weg. Dort änderst du auch den Titel, ergänzt ein **Inhaltsverzeichnis** mit Links am Anfang des Buchs und lässt Abschnitte auf einer neuen Seite beginnen. Die Auswahl wird gemerkt, die der Abschnitte pro Notiz. Wenn du lieber sofort exportierst, schalte **Vor dem Export nachfragen** aus.
- **Breite Tabellen werden aufgelöst.** Eine Tabelle mit langen Texten würde auf einem Boox im Handyformat (Palma) in unlesbar schmale Spalten gequetscht. Darum wird jede Zeile zu einem eigenen Block: die erste Zelle als Titel, die übrigen darunter als „Spalte: Wert“. Tabellen mit kurzen Werten bleiben Tabellen. Auf einem großen Gerät lässt sich das abschalten (**Breite Tabellen auflösen**).
- **Bilder wandern mit ins Buch**, verkleinert auf höchstens 1600 px, damit alles auch offline lesbar ist. Als PNG gespeicherte Fotos werden zu JPEG, damit das Buch klein bleibt; Screenshots und Strichzeichnungen bleiben PNG. Das gilt auch für Zeichnungen, die ein Plugin rendert (eingebettete **Excalidraw**-Zeichnungen kommen als Vektorgrafik mit), und für Bilder, die die Notiz aus dem Netz lädt, etwa **PlantUML**-Diagramme vom Server - in der hellen Variante, auch wenn du aus dem Dark Mode exportierst. Bilder aus dem Netz lassen sich abschalten; dann erscheint ein kurzer Platzhalter `[PlantUML-Diagramm]` / `[Bild von Host]`.
- **Formeln** werden zu MathML und bleiben echter, markierbarer Text. **Diagramme** bleiben Vektorgrafiken mit fest eingetragenen Farben; ein Diagramm, das im Dark Mode exportiert wird, wird hell, damit keine blasse Schrift auf dunklen Kästen herauskommt.
- **Links auf andere Notizen** werden zu normalem Text, weil sie auf dem Gerät ins Leere führen würden. Links auf eine Überschrift derselben Notiz funktionieren weiter.
- **Titel, Autor und Sprache** kommen aus dem Frontmatter (`title`, `author` / `authors`, `lang`), sonst aus Dateiname und Plugin-Sprache.

ePubs landen im Vault unter **`Boox/ePub`** (einstellbar). Ein erneuter Export ersetzt das ePub der Notiz, statt eine Kopie anzulegen. Auf dem Desktop kann Booxidian jedes ePub zusätzlich **in einen Ordner außerhalb des Vaults kopieren** - etwa den Syncthing-Ordner, der auf dem Boox ankommt - dann ist es ohne weiteren Schritt auf dem Gerät. Ausgegeben wird ePub 3 mit einem ePub-2-Inhaltsverzeichnis für ältere Firmware; [EPUBCheck](https://github.com/w3c/epubcheck) meldet keine Fehler und keine Warnungen. Der Export läuft lokal; Netzwerkverkehr entsteht nur, wenn eine Notiz Bilder aus dem Netz zeigt (siehe [Datenschutz & Netzwerk](#datenschutz--netzwerk)).


## Handschrift → Text (optional, opt-in)

Handschrift wird immer als verlustfreies SVG gesichert. Darüber hinaus kann Booxidian sie mit einer von vier Engines zu Text **transkribieren** - standardmäßig aus, und es kontaktiert erst dann etwas, wenn du es aktivierst und deinen eigenen Key/Endpunkt hinterlegst. Das Plugin liefert nie einen Key mit.

- **Claude** oder **OpenAI** - Cloud-Vision-Modelle (dein Key).
- **Lokal** - ein LM-Studio-/Ollama-Server auf deinem Rechner (OpenAI-kompatibler Endpunkt).
- **Apple Vision** - **komplett on-device** auf macOS, kein API-Key, nichts verlässt deinen Mac.

Die Transkription läuft im Hintergrund und blockiert den Import nie.

**Was das Modell zu sehen bekommt**, hängt von der Seite ab:

- **Notizbuchseiten** - nur die Handschrift, vorher auf die Tinte zugeschnitten, damit eine kurze Notiz das ganze Pixelbudget bekommt statt einer fast leeren Seite.
- **Annotierte Dokumente und Formulare** - die gedruckte Seite *mit* deinen Markierungen. Die Transkription listet dann jeden Eintrag neben der Frage oder dem Feld, zu dem er gehört, und nennt die Option, die ein Haken oder Kreuz auswählt (z. B. `- 2.4 Wie laufen Anfragen?: ☒ per E-Mail`). Ohne den gedruckten Kontext sind Kreuze und kurze Antworten bedeutungslose Fragmente.

### Lokale Modelle: Tempo, Genauigkeit & Reasoning

Lokale Vision-Modelle unterscheiden sich stark; zwei Regler (unter **Erweitert**, standardmäßig zugeklappt) sind am wichtigsten:

- **Reasoning-Modelle (z. B. Qwen3) können ins Timeout laufen.** Sie *denken* mitunter minutenlang, bevor sie antworten - genug, um den Seiten-Timeout zu reißen. Booxidian unterdrückt das standardmäßig (**Erweitert → Denken unterdrücken**, nur bei *local*). Für die *beste* Genauigkeit kannst du es ausschalten, dann aber **Erweitert → Transkriptions-Timeout** passend erhöhen. Am verlässlichsten schaltest du das Reasoning direkt im Server ab - in LM Studio das Modell mit deaktiviertem Thinking/Reasoning laden -, da manche Modelle den Request-Flag nur teilweise beachten.
- **Der Bild-Detailgrad ist der stärkste Genauigkeitshebel.** Die Seite ist vektoriell, ein schärferes Rendern kostet also nichts außer Lesbarkeit. **Erweitert → Bild-Detailgrad (max. Kante)** steht auf `2048`; höher setzen, wenn ein lokales Modell krakelige Handschrift verliest. Bei Cloud-Anbietern ist es umgekehrt - sie verkleinern >~1568 px ohnehin, dort spart ein *kleinerer* Wert schlicht Tokens.

### Apple Vision & PDF2MACMD

> [!NOTE]
> **Optional - nice to have.** Booxidian funktioniert komplett ohne. Es ergänzt lediglich eine
> *kostenlose On-Device*-Transkription auf macOS. Weglassen, wenn dir Cloud oder lokal reichen.

Booxidian liefert die On-Device-Engine nicht selbst mit; es delegiert an das Begleit-Plugin **PDF2MACMD**, das die signierte native Binary für dich verwaltet.

PDF2MACMD ist **noch nicht** im Community-Verzeichnis, daher auf eine von zwei Arten installieren:

- **Über [BRAT](https://github.com/TfTHacker/obsidian42-brat)** *(empfohlen)* - das **BRAT**-Plugin aus den Community-Plugins installieren, dann in BRAT → *Add Beta plugin* das Repo einfügen:
  ```
  webline/pdf2macmd-obsidian
  ```
  BRAT installiert es und hält es aktuell.
- **Manuell** - die Release-Assets von [`webline/pdf2macmd-obsidian`](https://github.com/webline/pdf2macmd-obsidian) nach `<vault>/.obsidian/plugins/pdf2macmd/` laden.

Dann:

1. **PDF2MACMD** aktivieren (macOS). Es lädt seine eigene signierte Binary - kein separater Installer.
2. In Booxidians Einstellungen unter *Handschrift transkribieren → Anbieter* **Apple Vision** wählen. Die Option erscheint nur, wenn PDF2MACMD (**0.2.0 oder neuer**) erkannt wird, mit einer Statuszeile, ob die Engine bereit ist.

Unter Windows/Linux erscheint die Option schlicht nicht - die drei anderen Anbieter funktionieren wie gehabt.

_Abwägung: Apple Vision ist schnell, kostenlos und privat und exzellent bei sauberer Handschrift und Druck; bei krakeliger Handschrift liest ein Cloud-Vision-Modell mehrdeutige Wörter aus dem Kontext manchmal besser._


## Datenschutz & Netzwerk

**Booxidian lädt nichts hoch und funkt nirgends nach Hause.** Ordner überwachen, Exporte parsen, Notizen schreiben und ePubs exportieren passiert alles lokal auf deiner Maschine. Keine Telemetrie, keine Analytics, keine Absturzberichte.

Der ePub-Export stellt nur dann eine Anfrage, wenn die Notiz selbst ein Bild aus dem Netz zeigt (ein PlantUML-Diagramm, das der Server zeichnet, ein verlinktes Bild): Er lädt dieses Bild ins Buch, von derselben Adresse, die Obsidian beim Anzeigen der Notiz ohnehin abruft. Bei PlantUML steckt in dieser Adresse der Quelltext des Diagramms - genau wie beim Rendern durch das PlantUML-Plugin. Wer den Export komplett offline halten will, schaltet **Bilder aus dem Netz übernehmen** in den Einstellungen aus.

Darüber hinaus ist das **Einzige**, was deine Maschine je verlässt, die optionale Handschrift-Transkription, und auch nur, wenn du sie aktivierst (standardmäßig aus) und einen **Cloud**-Anbieter wählst. Jede Anfrage sendet ein gerendertes PNG der Seite, die von dir gewählte Modell-ID und deinen eigenen API-Key (als Authorization-Header) - sonst nichts. Bei einer Notizbuchseite zeigt das Bild nur deine Handschrift; bei einem **annotierten Dokument oder Formular zeigt es auch die gedruckte Seite**, weil sich die Handschrift darauf bezieht - denk daran, bevor du vertrauliche Dokumente an einen Cloud-Anbieter schickst, oder nimm eine lokale Engine. Es wird eine Anfrage pro transkribierter Seite gestellt; ein untätiges Plugin sendet nichts.

| Anbieter | Wohin das Bild geht | Gesendete Daten |
| --- | --- | --- |
| **Apple Vision** | Nirgendwohin - on-device (macOS) | Nichts verlässt deinen Mac |
| **Local** | Dein eigener Server, Standard `http://localhost:1234/v1` | Bleibt auf deiner Maschine / im LAN, außer du zeigst auf einen entfernten Endpunkt |
| **Claude** | `https://api.anthropic.com/v1/messages` | Seitenbild + Modell-ID + dein Anthropic-Key |
| **OpenAI** | `https://api.openai.com/v1` (oder dein Azure-/Proxy-Override) | Seitenbild + Modell-ID + dein OpenAI-Key |

Deine API-Keys liegen in den plugin-eigenen Einstellungen (`data.json` in deinem Vault) und werden nur an den von dir konfigurierten Anbieter gesendet. **Das Plugin liefert keinen eigenen Key mit.** Wenn du die Transkription nie aktivierst oder Apple Vision bzw. einen lokalen Server nutzt, verlassen keine Daten deine Maschine - abgesehen von den Bildern aus dem Netz, die eine exportierte Notiz zeigt (siehe oben).

> [!NOTE]
> Ein statischer Scan des Bundles zählt ~12 potenzielle Netzwerk-Aufrufstellen - das sind die Request-Pfade der obigen Cloud-Anbieter (Anthropic und OpenAI-kompatibel) und der Bild-Download des ePub-Exports, keine Aufrufe, die von selbst feuern. Sie werden nur ausgeführt, wenn du eine Seite aktiv mit einer Cloud-Engine transkribierst oder eine Notiz mit Bildern aus dem Netz exportierst.

**Zugriff außerhalb des Vaults (nur Desktop).** Obsidians Plugin-Prüfung meldet direkten Dateisystemzugriff, weil Ordner außerhalb des Vaults nur über Nodes `fs` erreichbar sind. Booxidian nutzt ihn nur für die Ordner, die du in den Einstellungen einträgst: Es liest Exporte aus den überwachten Ordnern, verschiebt sie dort nach `imported/`, wenn du das Archivieren einschaltest, und schreibt die zusätzliche ePub-Kopie, wenn du dafür einen Ordner angibst. Auf Mobilgeräten wird dieser Code nie geladen.


## Das Exportformat

Zwei firmwareabhängige Layouts, beide abgedeckt:

- **V1** - Blöcke durch eine gestrichelte Linie getrennt; jeder trägt `Time：`, `【Original Text】`, `【Annotations】`, `【Page Number】`. Das Kapitel ist die erste Zeile des Blocks.
- **V2** - eine Kopfzeile mit `<<Titel>>Autor`; jeder Block beginnt mit `<Datum> | Page No.: <n>`; Kapiteltitel stehen in eigenen Blöcken; die Anmerkung folgt auf `【Note】`.

Der Parser ist rein und framework-frei (`src/parser/`) und lässt sich damit ohne Obsidian unit-testen.


## Template-Platzhalter

Verwendet in der Einstellung **Highlight-Template**:

| Platzhalter | Bedeutung |
| --- | --- |
| `{{text}}` | die markierte Passage |
| `{{note}}` | deine Anmerkung (kann leer sein) |
| `{{page}}` | Seitenzahl |
| `{{section}}` | Kapitel / Abschnitt |
| `{{title}}` | Buchtitel |
| `{{authors}}` | Autor(en) |
| `{{date}}` | Zeitstempel der Markierung |
| `{{#note}}…{{/note}}` | Block, der nur bei vorhandener Anmerkung erscheint |

**Zusätzliches Frontmatter** (eine Einstellung, gilt für jede Buchnotiz) kennt Buch-Platzhalter: `{{title}}`, `{{authors}}`, `{{count}}` (Zahl der Markierungen) und `{{imported}}` (Importdatum), z. B. `tags: [lesen]`. Mit **Dataview-Feldern** (Standard: an) tragen Buchnotizen außerdem `pages` und `sections` als Listen, die Dataview und Bases abfragen können.


## Entwicklung

```bash
npm install
npm run dev     # Watch-Build → main.js
npm run build   # Typecheck + Production-Bundle
npm test        # Parser-, OCR-Eingabe- und Importer-Tests (Fake-Vault)
```


## Unterstützen

Wenn Booxidian dir den Export-Tanz erspart, kannst du Danke sagen:

<a href="https://www.buymeacoffee.com/webline"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-%E2%98%95-yellow" alt="Buy me a coffee"></a>


## Dank

Die Behandlung des Boox-Exportformats ist eine modernisierte, neu geschriebene Fassung der Parsing-Logik aus
Akos Balaskos *Onyx Boox Annotation & Highlight Extractor* (MIT).


## Lizenz

**MIT** © Detlef Beyer - siehe [LICENSE](../LICENSE).

Das Plugin bündelt zwei permissiv lizenzierte Bibliotheken für die PDF-Arbeit: **pdf-lib** (MIT) liest
Dokumentstruktur und Annotationen, **pdf.js** (Apache-2.0) extrahiert den positionierten Text
unter den Markierungen (der Worker ist in `main.js` inline). Beide sind in [NOTICE](../NOTICE) genannt.

---

<sub>Onyx und BOOX sind Marken ihrer jeweiligen Inhaber. Booxidian ist ein unabhängiges, inoffizielles Projekt und steht in keiner Verbindung zu Onyx International oder Obsidian.md.</sub>
