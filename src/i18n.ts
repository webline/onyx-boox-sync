/*
 * Onyx Boox Sync — minimal i18n (EN + DE).
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 *
 * Obsidian has no plugin i18n API, so this is the common pattern: a `t(key)`
 * lookup over per-language tables. The active language defaults to Obsidian's own
 * display language (via getLanguage()) and can be overridden in settings.
 * English is the fallback for any missing key.
 */

import { getLanguage } from "obsidian";

export type Lang = "en" | "de";
export type LangPref = "auto" | Lang;

const EN = {
	// commands / ribbon / menu
	"cmd.scanNow": "Scan watch folder now",
	"cmd.importActive": "Import active file as Boox export",
	"cmd.retranscribe": "Re-transcribe active note",
	"ribbon.scan": "Scan Boox watch folder",
	"menu.import": "Import as Boox export",
	"menu.retranscribe": "Re-transcribe (Booxidian)",
	"cmd.exportEpub": "Export active note as ePub",
	"menu.exportEpub": "Export as ePub (Booxidian)",
	"notice.epubExporting": "Booxidian: building ePub for {name}…",
	"epub.diagram": "{lang} diagram",
	"epub.remoteImage": "image from {host}",
	"epub.image": "image",
	"notice.epubDone": "Booxidian: ePub saved to {path}.",
	"notice.epubDoneExternal": "Booxidian: ePub saved to {path} and copied to {external}.",
	"notice.epubSkippedImages": "Booxidian: {count} image(s) could not be included (unreachable or unsupported).",
	"notice.epubFailed": "Booxidian: ePub export failed ({error}).",
	"notice.epubExternalFailed": "Booxidian: ePub saved in the vault, but the copy to the external folder failed ({error}).",

	// notices
	"notice.noWatchFolder": "Booxidian: no watch folder set. Configure it in the plugin settings.",
	"notice.scanning": "Booxidian: scanning watch folder…",
	"notice.watchInactive": "Booxidian: watch folder inactive ({error}).",
	"notice.skipped": "Booxidian: skipped {label} ({reason}).",
	"notice.importedPdf": "Booxidian: imported {label} ({count} files).",
	"notice.importedNotes": "Booxidian: imported {count} note(s) from {label}.",
	"notice.historyCleared": "Booxidian: import history cleared.",
	"notice.txDone": "Booxidian: transcription done for {name}.",
	"notice.txFailed": "Booxidian: transcription failed for {name}.",
	"notice.retxNoBlocks": "Booxidian: no handwriting to re-transcribe in this note.",
	"notice.retxStarted": "Booxidian: re-transcribing {count} page(s)…",
	"notice.merged": "Booxidian: added {count} new highlight(s) to {name}.",
	"notice.scanDone": "Booxidian: scan finished — {imported} imported, {known} already in the vault, {other} skipped.",

	// skip reasons
	"reason.alreadyImported": "already imported",
	"reason.noAnnotations": "no highlights or handwriting found",
	"reason.noHighlights": "no highlights found",
	"reason.nothingNew": "no new highlights",
	"reason.parseError": "parse error: {msg}",

	// generated note content
	"note.pageHeading": "Page {n}",
	"note.pdfLink": "↗ Page {n} in the PDF",
	"note.txQuote": "Handwriting facsimile — AI transcription ({model}), verify against the original",
	"note.txPending": "Transcription in progress…",
	"note.txPendingBody": "The full text is being added in the background.",
	"note.txFailed": "Transcription failed ({error})",
	"note.txFailedBody": "The SVG above is the record; run 'Re-transcribe active note' to retry.",
	"note.ocrDraft": "Boox handwriting recognition (unreliable draft)",
	"note.ocrDraftBody": "The device recognized only part of the handwriting; verify against the image above.",
	"note.noPage": "no page",

	// settings — general
	"set.watchFolder.name": "External watch folders",
	"set.watchFolder.desc":
		"Absolute path(s) outside your vault to watch for exports (BooxDrop download folder, mounted device, or a sync folder) — one per line. Leave empty to disable.",
	"set.archive.name": "Move imported files to an archive subfolder",
	"set.archive.desc":
		"Once a file from a watch folder is in the vault, move it into a subfolder of that watch folder, so only new files remain. With a two-way sync (e.g. Syncthing) the move also happens on the device.",
	"set.archiveFolder.name": "Archive subfolder name",
	"set.archiveFolder.desc": "Created inside each watch folder.",
	"set.vaultSubfolder.name": "Vault subfolder to watch",
	"set.vaultSubfolder.desc":
		"Vault-relative folder to auto-import from (e.g. if you sync exports into the vault). Leave empty to disable.",
	"set.autoImport.name": "Auto-import new files",
	"set.autoImport.desc": "Import automatically when a matching file appears. If off, use the ribbon or command.",
	"set.pollInterval.name": "Polling interval (seconds)",
	"set.pollInterval.desc":
		"Periodically re-scan the watch folder as a fallback. Needed for Syncthing and similar, whose atomic-rename delivery the event watcher often misses. 0 = event-based only.",
	"set.importFolder.name": "Import folder",
	"set.importFolder.desc": "Vault-relative folder the generated notes are written to.",
	"set.pdfFolder.name": "PDF attachment folder",
	"set.pdfFolder.desc":
		"For annotated PDFs (Type 2): the vault-relative folder the source PDF is copied into, so page deep-links resolve.",
	"set.plainText.name": "Import plain text notes",
	"set.plainText.desc":
		"Import a .txt/.md with no highlight structure (e.g. an on-device OCR note) as a plain note, instead of skipping it.",
	"set.oneNote.name": "One note per book",
	"set.oneNote.desc": "On: one note per book with all highlights. Off: one note per book page, in a per-book subfolder.",
	"set.skipImported.name": "Skip already-imported files",
	"set.skipImported.desc": "Track imported exports by content hash so re-scanning does not create duplicates.",
	"set.merge.name": "Merge re-exports into the existing book note",
	"set.merge.desc":
		"When a book already has a note, append only highlights it does not contain yet, instead of creating a second note. Existing text is never changed. One-note-per-book mode only.",
	"set.dataview.name": "Dataview fields",
	"set.dataview.desc": "Add the book's pages and sections as lists to the note's frontmatter, so Dataview and Bases can query them.",
	"set.extraFm.name": "Additional frontmatter",
	"set.extraFm.desc":
		"Extra frontmatter lines for each book note, e.g. tags: [reading]. Placeholders: {{title}} {{authors}} {{count}} {{imported}}.",
	"set.template.name": "Highlight template",
	"set.template.desc":
		"Placeholders: {{text}} {{note}} {{page}} {{section}} {{title}} {{authors}} {{date}}. Conditionals: {{#note}}…{{/note}}.",
	"set.language.name": "Language",
	"set.language.desc": "Language for the plugin's messages and generated notes. Auto follows Obsidian's display language.",
	"set.language.auto": "Auto (Obsidian)",

	// settings — transcription
	"set.section.handwriting": "Handwriting → text",
	"set.transcribe.name": "Transcribe handwriting",
	"set.transcribe.desc":
		"For handwriting PDFs, send the rendered page to a vision model to get full text (runs in the background; the SVG stays as evidence). Off by default.",
	"set.provider.name": "Provider",
	"set.provider.desc":
		"Claude (Anthropic), OpenAI, or a local OpenAI-compatible server (LM Studio / Ollama — fully local). All need a vision-capable model.",
	"set.provider.anthropic": "Claude (Anthropic API)",
	"set.provider.openai": "OpenAI (cloud)",
	"set.provider.local": "Local (LM Studio / Ollama)",
	"set.provider.appleVision": "Apple Vision (on-device, macOS)",
	"set.appleVision.name": "Apple Vision status",
	"set.appleVision.checking": "Checking availability…",
	"set.appleVision.ready":
		"Ready — recognition runs on-device via the PDF2MACMD plugin. No API key, nothing leaves your Mac.",
	"set.appleVision.noBinary":
		"PDF2MACMD is installed but its OCR engine isn't ready yet. Open the PDF2MACMD settings to download/update the binary (needs version 0.2.0 or newer).",
	"set.appleVision.missing":
		"Requires the PDF2MACMD plugin (macOS). Install and enable it, then reopen these settings.",
	"set.apiKey.name": "Anthropic API key",
	"set.apiKey.desc": "Your own key. Stored in this vault's plugin data and sent only to api.anthropic.com.",
	"set.anthropicModel.name": "Anthropic model",
	"set.anthropicModel.desc": "Vision model used for handwriting recognition.",
	"set.openaiKey.name": "OpenAI API key",
	"set.openaiKey.desc": "Your own key. Stored in this vault's plugin data and sent only to the OpenAI base URL.",
	"set.openaiModel.name": "OpenAI model",
	"set.openaiModel.desc": "A vision-capable model, e.g. gpt-4o.",
	"set.openaiUrl.name": "OpenAI base URL (optional)",
	"set.openaiUrl.desc": "Override for Azure or a proxy. Leave empty for https://api.openai.com/v1.",
	"set.localUrl.name": "Local server URL",
	"set.localUrl.desc": "OpenAI-compatible endpoint. LM Studio default: http://localhost:1234/v1",
	"set.localKey.name": "Local API key (optional)",
	"set.localKey.desc": "Only if your server requires one (e.g. OpenRouter). Leave empty for LM Studio / Ollama.",
	"set.localModel.name": "Local model",
	"set.localModel.desc": "Must be a vision-capable model loaded in your server (e.g. a Qwen2.5-VL or MiniCPM-V build).",
	"set.txTimeout.name": "Transcription timeout (seconds)",
	"set.txTimeout.desc": "How long to wait for one page before giving up (30–1800). Raise it for a slow local model; dense pages can need a few minutes. Transcriptions run one at a time, so a batch import never floods the server.",
	"set.advanced.name": "Advanced",
	"set.advanced.desc": "Fine-tune image detail, local reasoning and the timeout. The defaults are good — expand only if you want to trade speed against accuracy or token cost.",
	"set.maxEdge.name": "Image detail (max edge, px)",
	"set.maxEdge.desc": "Longest edge the page is rendered to before the model reads it (512–4096). Higher = sharper handwriting and fewer mistakes, best for local models. Lower = fewer vision tokens and lower cost — cloud providers shrink images past ~1568 px anyway.",
	"set.suppressThinking.name": "Suppress thinking (local reasoning models)",
	"set.suppressThinking.desc": "Reasoning models (e.g. Qwen3) can spend minutes thinking before they answer — enough to hit the timeout. On is fast and safe; turn it off for the model's best accuracy and raise the timeout to match.",
	"set.section.epub": "ePub export",
	"set.epubFolder.name": "ePub export folder",
	"set.epubFolder.desc":
		"Vault-relative folder exported ePubs are written to. Exporting the same note again replaces its ePub.",
	"set.epubExternal.name": "Also copy ePubs to",
	"set.epubExternal.desc":
		"Optional absolute folder outside the vault, e.g. a Syncthing or cloud folder that reaches your Boox. Leave empty to keep ePubs in the vault only.",
	"set.epubRemote.name": "Include web images",
	"set.epubRemote.desc":
		"Copy images the note loads from the web (e.g. PlantUML diagrams from their server) into the ePub, so they are readable offline. Off: they appear as a short placeholder.",
	"set.epubTables.name": "Split wide tables",
	"set.epubTables.desc":
		"Tables with long texts become one block per row, readable on a phone-sized Boox (Palma). Tables of short values stay tables. Off: every table keeps its columns, e.g. for a 10-inch device.",
	"notice.epubStale": "Booxidian: the note has just changed. Please start the export again.",
	"epub.contents": "Contents",
	"epubDialog.heading": "Export as ePub",
	"epubDialog.title": "Title",
	"epubDialog.sections.name": "Sections",
	"epubDialog.sections.count": "{selected} of {total} selected",
	"epubDialog.all": "Select all",
	"epubDialog.none": "Select none",
	"epubDialog.toc.name": "Table of contents",
	"epubDialog.toc.desc": "A page with links to every section at the start of the book.",
	"epubDialog.sectionPages.name": "Start sections on a new page",
	"epubDialog.sectionPages.desc": "Every main section starts at the top of a page.",
	"epubDialog.cancel": "Cancel",
	"epubDialog.export": "Export",
	"set.epubDialog.name": "Ask before exporting",
	"set.epubDialog.desc": "Show a dialog to choose title, sections and options. Off: export right away with the last choices.",
	"set.reset.name": "Reset import history",
	"set.reset.desc": "Forget which files were imported ({count} tracked). Re-scanning will re-import them.",
	"set.reset.button": "Reset",

	"bmc.label": "Buy me a coffee",
};

type Key = keyof typeof EN;

const DE: Record<Key, string> = {
	"cmd.scanNow": "Überwachten Ordner jetzt scannen",
	"cmd.importActive": "Aktive Datei als Boox-Export importieren",
	"cmd.retranscribe": "Aktive Notiz neu transkribieren",
	"ribbon.scan": "Boox-Überwachungsordner scannen",
	"menu.import": "Als Boox-Export importieren",
	"menu.retranscribe": "Neu transkribieren (Booxidian)",
	"cmd.exportEpub": "Aktive Notiz als ePub exportieren",
	"menu.exportEpub": "Als ePub exportieren (Booxidian)",
	"notice.epubExporting": "Booxidian: erstelle ePub für {name} …",
	"epub.diagram": "{lang}-Diagramm",
	"epub.remoteImage": "Bild von {host}",
	"epub.image": "Bild",
	"notice.epubDone": "Booxidian: ePub gespeichert unter {path}.",
	"notice.epubDoneExternal": "Booxidian: ePub gespeichert unter {path} und nach {external} kopiert.",
	"notice.epubSkippedImages": "Booxidian: {count} Bild(er) konnten nicht übernommen werden (nicht erreichbar oder nicht unterstützt).",
	"notice.epubFailed": "Booxidian: ePub-Export fehlgeschlagen ({error}).",
	"notice.epubExternalFailed": "Booxidian: ePub im Vault gespeichert, aber die Kopie in den externen Ordner ist fehlgeschlagen ({error}).",

	"notice.noWatchFolder": "Booxidian: Kein Überwachungsordner gesetzt. In den Plugin-Einstellungen konfigurieren.",
	"notice.scanning": "Booxidian: Überwachungsordner wird gescannt…",
	"notice.watchInactive": "Booxidian: Überwachung inaktiv ({error}).",
	"notice.skipped": "Booxidian: {label} übersprungen ({reason}).",
	"notice.importedPdf": "Booxidian: {label} importiert ({count} Dateien).",
	"notice.importedNotes": "Booxidian: {count} Notiz(en) aus {label} importiert.",
	"notice.historyCleared": "Booxidian: Import-Historie gelöscht.",
	"notice.txDone": "Booxidian: Transkription fertig für {name}.",
	"notice.txFailed": "Booxidian: Transkription fehlgeschlagen für {name}.",
	"notice.retxNoBlocks": "Booxidian: In dieser Notiz gibt es keine Handschrift zum Neu-Transkribieren.",
	"notice.retxStarted": "Booxidian: {count} Seite(n) werden neu transkribiert…",
	"notice.merged": "Booxidian: {count} neue Markierung(en) zu {name} hinzugefügt.",
	"notice.scanDone": "Booxidian: Scan fertig — {imported} importiert, {known} schon im Vault, {other} übersprungen.",

	"reason.alreadyImported": "bereits importiert",
	"reason.noAnnotations": "keine Markierungen oder Handschrift gefunden",
	"reason.noHighlights": "keine Markierungen gefunden",
	"reason.nothingNew": "keine neuen Markierungen",
	"reason.parseError": "Parse-Fehler: {msg}",

	"note.pageHeading": "Seite {n}",
	"note.pdfLink": "↗ Seite {n} im PDF",
	"note.txQuote": "Handschrift-Faksimile — KI-Transkription ({model}), gegen das Original prüfen",
	"note.txPending": "Transkription läuft…",
	"note.txPendingBody": "Der Volltext wird im Hintergrund ergänzt.",
	"note.txFailed": "Transkription fehlgeschlagen ({error})",
	"note.txFailedBody": "Das SVG oben ist der Beleg; mit „Aktive Notiz neu transkribieren“ erneut versuchen.",
	"note.ocrDraft": "Boox-Handschrifterkennung (unzuverlässiger Entwurf)",
	"note.ocrDraftBody": "Das Gerät hat nur einen Teil der Handschrift erkannt; gegen das Bild oben prüfen.",
	"note.noPage": "ohne Seite",

	"set.watchFolder.name": "Externe Überwachungsordner",
	"set.watchFolder.desc":
		"Absolute(r) Pfad(e) außerhalb des Vaults, die auf Exporte überwacht werden (BooxDrop-Download-Ordner, eingebundenes Gerät oder ein Sync-Ordner) — einer pro Zeile. Leer lassen zum Deaktivieren.",
	"set.archive.name": "Importierte Dateien in einen Archiv-Unterordner verschieben",
	"set.archive.desc":
		"Sobald eine Datei aus einem Überwachungsordner im Vault ist, wird sie in einen Unterordner dieses Überwachungsordners verschoben, sodass nur Neues übrig bleibt. Bei Zwei-Wege-Sync (z. B. Syncthing) passiert das Verschieben auch auf dem Gerät.",
	"set.archiveFolder.name": "Name des Archiv-Unterordners",
	"set.archiveFolder.desc": "Wird in jedem Überwachungsordner angelegt.",
	"set.vaultSubfolder.name": "Zu überwachender Vault-Unterordner",
	"set.vaultSubfolder.desc":
		"Vault-relativer Ordner, aus dem automatisch importiert wird (z. B. wenn du Exporte in den Vault synchronisierst). Leer lassen zum Deaktivieren.",
	"set.autoImport.name": "Neue Dateien automatisch importieren",
	"set.autoImport.desc":
		"Automatisch importieren, sobald eine passende Datei erscheint. Wenn aus, per Ribbon oder Befehl importieren.",
	"set.pollInterval.name": "Abfrage-Intervall (Sekunden)",
	"set.pollInterval.desc":
		"Den Watch-Ordner regelmäßig zusätzlich abscannen. Nötig für Syncthing & Co., deren Zustellung per atomarem Umbenennen der Event-Watcher oft verpasst. 0 = nur ereignisbasiert.",
	"set.importFolder.name": "Import-Ordner",
	"set.importFolder.desc": "Vault-relativer Ordner, in den die erzeugten Notizen geschrieben werden.",
	"set.pdfFolder.name": "PDF-Anhang-Ordner",
	"set.pdfFolder.desc":
		"Für annotierte PDFs (Typ 2): der vault-relative Ordner, in den das Quell-PDF kopiert wird, damit die Seiten-Deeplinks funktionieren.",
	"set.plainText.name": "Reine Textnotizen importieren",
	"set.plainText.desc":
		"Eine .txt/.md ohne Highlight-Struktur (z. B. eine Geräte-OCR-Notiz) als einfache Notiz importieren, statt sie zu überspringen.",
	"set.oneNote.name": "Eine Notiz pro Buch",
	"set.oneNote.desc":
		"An: eine Notiz pro Buch mit allen Highlights. Aus: eine Notiz je Buchseite in einem Unterordner pro Buch.",
	"set.skipImported.name": "Bereits importierte Dateien überspringen",
	"set.skipImported.desc":
		"Importierte Exporte per Inhalts-Hash merken, damit erneutes Scannen keine Duplikate erzeugt.",
	"set.merge.name": "Neu-Exporte in die vorhandene Buchnotiz übernehmen",
	"set.merge.desc":
		"Hat ein Buch schon eine Notiz, werden nur die Markierungen angehängt, die dort noch fehlen, statt eine zweite Notiz anzulegen. Vorhandener Text wird nie verändert. Nur im Modus „Eine Notiz pro Buch“.",
	"set.dataview.name": "Dataview-Felder",
	"set.dataview.desc": "Seiten und Abschnitte des Buchs als Listen ins Frontmatter schreiben, damit Dataview und Bases sie abfragen können.",
	"set.extraFm.name": "Zusätzliches Frontmatter",
	"set.extraFm.desc":
		"Zusätzliche Frontmatter-Zeilen für jede Buchnotiz, z. B. tags: [lesen]. Platzhalter: {{title}} {{authors}} {{count}} {{imported}}.",
	"set.template.name": "Highlight-Vorlage",
	"set.template.desc":
		"Platzhalter: {{text}} {{note}} {{page}} {{section}} {{title}} {{authors}} {{date}}. Bedingungen: {{#note}}…{{/note}}.",
	"set.language.name": "Sprache",
	"set.language.desc": "Sprache für die Meldungen des Plugins und die erzeugten Notizen. Auto folgt Obsidians Anzeige-Sprache.",
	"set.language.auto": "Auto (Obsidian)",

	"set.section.handwriting": "Handschrift → Text",
	"set.transcribe.name": "Handschrift transkribieren",
	"set.transcribe.desc":
		"Bei Handschrift-PDFs die gerenderte Seite an ein Vision-Modell schicken, um Volltext zu erhalten (läuft im Hintergrund; das SVG bleibt als Beleg). Standardmäßig aus.",
	"set.provider.name": "Anbieter",
	"set.provider.desc":
		"Claude (Anthropic), OpenAI oder ein lokaler OpenAI-kompatibler Server (LM Studio / Ollama — komplett lokal). Alle brauchen ein vision-fähiges Modell.",
	"set.provider.anthropic": "Claude (Anthropic-API)",
	"set.provider.openai": "OpenAI (Cloud)",
	"set.provider.local": "Lokal (LM Studio / Ollama)",
	"set.provider.appleVision": "Apple Vision (on-device, macOS)",
	"set.appleVision.name": "Apple-Vision-Status",
	"set.appleVision.checking": "Verfügbarkeit wird geprüft …",
	"set.appleVision.ready":
		"Bereit — die Erkennung läuft on-device über das PDF2MACMD-Plugin. Kein API-Schlüssel, nichts verlässt den Mac.",
	"set.appleVision.noBinary":
		"PDF2MACMD ist installiert, aber die OCR-Engine ist noch nicht bereit. Öffne die PDF2MACMD-Einstellungen, um das Binary zu laden/aktualisieren (benötigt Version 0.2.0 oder neuer).",
	"set.appleVision.missing":
		"Benötigt das PDF2MACMD-Plugin (macOS). Installieren und aktivieren, dann diese Einstellungen erneut öffnen.",
	"set.apiKey.name": "Anthropic-API-Schlüssel",
	"set.apiKey.desc": "Dein eigener Schlüssel. In den Plugin-Daten dieses Vaults gespeichert und nur an api.anthropic.com gesendet.",
	"set.anthropicModel.name": "Anthropic-Modell",
	"set.anthropicModel.desc": "Vision-Modell für die Handschrifterkennung.",
	"set.openaiKey.name": "OpenAI-API-Schlüssel",
	"set.openaiKey.desc": "Dein eigener Schlüssel. In den Plugin-Daten dieses Vaults gespeichert und nur an die OpenAI-Basis-URL gesendet.",
	"set.openaiModel.name": "OpenAI-Modell",
	"set.openaiModel.desc": "Ein vision-fähiges Modell, z. B. gpt-4o.",
	"set.openaiUrl.name": "OpenAI-Basis-URL (optional)",
	"set.openaiUrl.desc": "Override für Azure oder einen Proxy. Leer lassen für https://api.openai.com/v1.",
	"set.localUrl.name": "Lokale Server-URL",
	"set.localUrl.desc": "OpenAI-kompatibler Endpunkt. LM-Studio-Standard: http://localhost:1234/v1",
	"set.localKey.name": "Lokaler API-Schlüssel (optional)",
	"set.localKey.desc": "Nur falls dein Server einen verlangt (z. B. OpenRouter). Für LM Studio / Ollama leer lassen.",
	"set.localModel.name": "Lokales Modell",
	"set.localModel.desc": "Muss ein vision-fähiges Modell sein, das im Server geladen ist (z. B. ein Qwen2.5-VL- oder MiniCPM-V-Build).",
	"set.txTimeout.name": "Transkriptions-Timeout (Sekunden)",
	"set.txTimeout.desc": "Wie lange pro Seite gewartet wird, bevor abgebrochen wird (30–1800). Für ein langsames lokales Modell höher setzen; dichte Seiten brauchen mitunter einige Minuten. Transkriptionen laufen einzeln nacheinander, ein Massen-Import flutet den Server also nicht.",
	"set.advanced.name": "Erweitert",
	"set.advanced.desc": "Bild-Detailgrad, lokales Reasoning und Timeout feinjustieren. Die Standardwerte passen — nur aufklappen, wenn du Tempo gegen Genauigkeit oder Token-Kosten abwägen willst.",
	"set.maxEdge.name": "Bild-Detailgrad (max. Kante, px)",
	"set.maxEdge.desc": "Längste Kante, auf die die Seite vor dem Modell gerendert wird (512–4096). Höher = schärfere Handschrift und weniger Fehler, ideal für lokale Modelle. Niedriger = weniger Vision-Tokens und geringere Kosten — Cloud-Anbieter verkleinern Bilder über ~1568 px ohnehin.",
	"set.suppressThinking.name": "Denken unterdrücken (lokale Reasoning-Modelle)",
	"set.suppressThinking.desc": "Reasoning-Modelle (z. B. Qwen3) denken mitunter minutenlang, bevor sie antworten — genug, um ins Timeout zu laufen. An ist schnell und sicher; für die beste Genauigkeit ausschalten und den Timeout entsprechend erhöhen.",
	"set.section.epub": "ePub-Export",
	"set.epubFolder.name": "Ordner für ePub-Exporte",
	"set.epubFolder.desc":
		"Vault-relativer Ordner für exportierte ePubs. Ein erneuter Export derselben Notiz ersetzt ihr ePub.",
	"set.epubExternal.name": "ePubs zusätzlich kopieren nach",
	"set.epubExternal.desc":
		"Optionaler absoluter Ordner außerhalb des Vaults, z. B. ein Syncthing- oder Cloud-Ordner, der auf dem Boox ankommt. Leer lassen, um ePubs nur im Vault abzulegen.",
	"set.epubRemote.name": "Bilder aus dem Netz übernehmen",
	"set.epubRemote.desc":
		"Bilder, die die Notiz aus dem Netz lädt (z. B. PlantUML-Diagramme vom Server), ins ePub kopieren, damit sie offline lesbar sind. Aus: Sie erscheinen als kurzer Platzhalter.",
	"set.epubTables.name": "Breite Tabellen auflösen",
	"set.epubTables.desc":
		"Tabellen mit langen Texten werden zu einem Block pro Zeile, lesbar auch auf einem Boox im Handyformat (Palma). Tabellen mit kurzen Werten bleiben Tabellen. Aus: Jede Tabelle behält ihre Spalten, z. B. für ein 10-Zoll-Gerät.",
	"notice.epubStale": "Booxidian: Die Notiz wurde gerade geändert. Bitte starte den Export noch einmal.",
	"epub.contents": "Inhalt",
	"epubDialog.heading": "Als ePub exportieren",
	"epubDialog.title": "Titel",
	"epubDialog.sections.name": "Abschnitte",
	"epubDialog.sections.count": "{selected} von {total} ausgewählt",
	"epubDialog.all": "Alle auswählen",
	"epubDialog.none": "Keine auswählen",
	"epubDialog.toc.name": "Inhaltsverzeichnis",
	"epubDialog.toc.desc": "Eine Seite mit Links zu allen Abschnitten am Anfang des Buchs.",
	"epubDialog.sectionPages.name": "Abschnitte auf neuer Seite beginnen",
	"epubDialog.sectionPages.desc": "Jeder Hauptabschnitt beginnt oben auf einer Seite.",
	"epubDialog.cancel": "Abbrechen",
	"epubDialog.export": "Exportieren",
	"set.epubDialog.name": "Vor dem Export nachfragen",
	"set.epubDialog.desc": "Zeigt einen Dialog für Titel, Abschnitte und Optionen. Aus: Der Export startet sofort mit der letzten Auswahl.",
	"set.reset.name": "Import-Historie zurücksetzen",
	"set.reset.desc": "Vergessen, welche Dateien importiert wurden ({count} erfasst). Erneutes Scannen importiert sie wieder.",
	"set.reset.button": "Zurücksetzen",

	"bmc.label": "Spendier mir einen Kaffee",
};

const TABLES: Record<Lang, Record<Key, string>> = { en: EN, de: DE };

let current: Lang = "en";

/** Detect Obsidian's display language via its public API; default to English. */
function detect(): Lang {
	try {
		return getLanguage().toLowerCase().startsWith("de") ? "de" : "en";
	} catch {
		return "en";
	}
}

/** Set the active language from the user preference ("auto" follows Obsidian). */
export function setLanguage(pref: LangPref): void {
	current = pref === "auto" ? detect() : pref;
}

/** The active UI language — the ePub export's fallback `dc:language`. */
export function currentLanguage(): Lang {
	return current;
}

/** Translate `key`, interpolating `{name}` placeholders from `vars`. */
export function t(key: Key, vars?: Record<string, string | number>): string {
	let s = TABLES[current][key] ?? EN[key] ?? key;
	if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
	return s;
}
