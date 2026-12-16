<p align="center">
  <img src="booxidian-logo.svg" width="112" height="112" alt="Booxidian logo">
</p>

<h1 align="center">Booxidian</h1>

<p align="center">
  <strong>Your Onyx Boox highlights, handwriting and annotations - in your vault, automatically.</strong>
</p>

<p align="center">
  <a href="https://github.com/webline/onyx-boox-sync/releases"><img src="https://img.shields.io/github/v/release/webline/onyx-boox-sync?sort=semver" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/platform-desktop%20%7C%20mobile-lightgrey" alt="Desktop and mobile">
</p>

<p align="center">
  <strong>English</strong> · <a href="docs/README.de.md">Deutsch</a>
</p>

---

Booxidian is an Obsidian plugin that watches a folder for **Onyx Boox** exports - reading-note highlights, handwriting PDFs, and annotated PDFs - and imports them into your vault automatically, without the manual rename-and-move dance.

Runs on desktop and, since 1.3.0, on mobile - including Obsidian on the Boox itself. Watching folders *outside* the vault needs Node's filesystem and is desktop-only; on mobile you import from inside the vault (watched vault subfolder, file menu or command). And the other way round, since 1.4.0: **export any note as an ePub** to read on the Boox. The plugin's UI and the notes it writes are available in **English and German** (auto-detected, overridable).


## Why this exists

The Onyx Boox export flow is tedious: tap through the table of contents, export to local storage, rename `.txt` to `.md`, move it into the vault, then trigger an extractor by hand. Booxidian removes the last three steps - point it at a folder, and every new export that lands there becomes notes.


## What it imports

| Boox export | What Booxidian makes of it |
| --- | --- |
| 📑 **Reading-note highlights** (`.txt` / `.md`) | Clean highlight notes - one per book, or one per book page in a subfolder. Handles both firmware layouts (V1 and V2). |
| ✍️ **Handwriting PDFs** | The pen strokes reconstructed to a **lossless SVG** vector (one folder per notebook under `handwriting/`), plus an optional **text transcription** (four engines - see below). |
| 🖍️ **Annotated PDFs** | The PDF copied into the vault + a companion note quoting each highlight verbatim, with `#page=N` deep-links back into the document. This includes **forms and handouts filled in by pen**: Booxidian recognizes the printed page under the ink and keeps it. |
| 📝 **Plain text notes** | Imported as-is. |

Everything is **deduplicated by content hash**, so re-scanning a folder never creates duplicates - and automatic scans stay quiet about files that are already in the vault. A **re-export of a book** that already has a note adds only the new highlights to that note instead of creating a second one.


## Screenshots

**Handwriting → lossless SVG + optional AI transcription.** The pen strokes are kept as a vector faksimile; the transcription sits above it for quick reading.

![Handwriting note: SVG faksimile with AI transcription](docs/screenshots/handwriting.png)

**Annotated PDFs become verbatim notes with page deep-links.** Each highlight from the source page (right) is quoted in the companion note (left), linked back with `#page=N`.

| Companion note | Source page |
| --- | --- |
| ![Companion note with page deep-links](docs/screenshots/highlights-note.png) | ![Highlighted source page](docs/screenshots/source-page.png) |

**Settings** - watch folder, auto-import and highlight template (left); handwriting provider, local endpoint and timeout (right).

| General | Handwriting → text |
| --- | --- |
| ![General settings](docs/screenshots/settings-general.png) | ![Transcription settings](docs/screenshots/settings-transcription.png) |


## Install

**From the Community Plugins browser** (once accepted): Settings → Community plugins → Browse → search **Booxidian** → Install → Enable.

**Manually:** download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/webline/onyx-boox-sync/releases) into
`<vault>/.obsidian/plugins/onyx-boox-sync/`, then enable the plugin in Settings → Community plugins.
(The PDF engine — including pdf.js's worker — is bundled into `main.js`.)


## Exporting a note from the Boox

Booxidian works on the **exported PDF**, so the one manual step is exporting your handwritten notebook in the right format. On the device, in **Notes** (*Notizen*):

1. **Long-press** the notebook (or open it) and choose **Share and Export** (*Teilen und Exportieren*).
2. **Format → Vector PDF** (*Vektor-PDF*). This is the choice that matters: a vector PDF carries the pen strokes as real vectors, which Booxidian reconstructs into a lossless SVG. **Do not** pick *Bitmap-PDF* (a flat raster image), *Single page (PNG)*, *TXT*, or *.note* — none of those can be turned back into vector handwriting or into highlight text.
3. **Layers** (*Ebenen*) **→ Visible** (*Sichtbar*) is the normal choice; it exports the layers you see. Pick **All** (*Alle*) only if you also want hidden layers.
4. **Size** (*Größe*) **→ Original** — keep the note's native page size; don't rescale to A4/A3.
5. **Export** it into the folder Booxidian watches (or **Share** it straight there).

> The `.note` format (Boox's own notebook format) is deliberately **not** supported — Booxidian reads the vector PDF instead.

Annotated reading PDFs and reading-note highlights are exported from the **reader** app, not the Notes app; drop those into the same watch folder.


## Getting your files from the Boox to your Mac

Pick whichever fits you and set it as the **external watch folder**:

- **Syncthing** - P2P, no cloud, two-way; the Boox writes exports straight into a folder that lands on the Mac. *(Recommended.)*
- **BooxDrop** - push files from the device to your Mac's browser, saving into a fixed download folder.
- **Cloud / sync folder** - have the Boox write exports into a Dropbox / iCloud folder that also syncs to the Mac.
- **USB / mounted device** - watch the mount point directly.

You can list **several watch folders**, one per line. Optionally, Booxidian **moves each file into an `imported/` subfolder** of its watch folder once it is in the vault, so the folder only ever shows what is new (with a two-way sync such as Syncthing, the move happens on the device too).

Alternatively, if you sync exports *into* your vault, set a **vault subfolder to watch** instead - this also works on mobile.


## Reading a note on the Boox (ePub export)

New in 1.4.0, and the other way round: **export any note as an ePub** and read it on the Boox. Run **"Export active note as ePub"** from the command palette, or right-click a note → **Export as ePub (Booxidian)**.

- **No Pandoc, nothing to install.** The note is rendered by Obsidian itself, so wikilinks, embedded notes, callouts, footnotes, tables, task lists and diagrams come out the way they look in reading view.
- **Made for e-ink.** No fonts, margins or line spacing are forced on the reader, so NeoReader's own settings stay in charge. Every top-level heading (`#`) starts a new chapter on a fresh page, and the table of contents is built from headings 1-3. Code wraps instead of running off the page.
- **You choose what goes in.** A dialog before the export lists the sections of the note; leave out what you do not need on the device. It also lets you change the title, add a **table of contents** with links at the start of the book, and start every section on a new page. Your choices are remembered, the section selection per note. If you would rather export right away, turn off **Ask before exporting**.
- **Wide tables are split.** A table with long texts would be squeezed into unreadable columns on a phone-sized Boox (Palma), so each row becomes its own block: the first cell as its title, the others below as "Column: value". Tables of short values stay tables. On a large device you can switch this off (**Split wide tables**).
- **Images travel with the book**, scaled to at most 1600 px, so everything is readable offline. Photos stored as PNG are converted to JPEG to keep the book small; screenshots and line art stay PNG. That includes drawings a plugin renders (**Excalidraw** embeds come along as vector graphics) and images the note loads from the web, such as **PlantUML** diagrams from their server - fetched in their light variant, even when you export from dark mode. You can switch web images off; they then become a short `[PlantUML diagram]` / `[image from host]` placeholder.
- **Formulas** become MathML, so they stay real, selectable text. **Diagrams** are kept as vector graphics with their colours fixed in place; a diagram exported from dark mode is turned light, so it does not end up as pale ink on dark boxes.
- **Links to other notes** become plain text, since they would lead nowhere on the device. Links to a heading in the same note still work.
- **Title, author and language** come from the frontmatter (`title`, `author` / `authors`, `lang`), otherwise from the file name and the plugin language.

ePubs are written to **`Boox/ePub`** in your vault (configurable). Exporting a note again replaces its ePub instead of adding a copy. On desktop you can also have every ePub **copied to a folder outside the vault** - for example the Syncthing folder that reaches your Boox - so it arrives on the device without another step. The output is ePub 3 with an ePub 2 table of contents for older firmware, and passes [EPUBCheck](https://github.com/w3c/epubcheck) without errors or warnings. The export runs locally; the only network traffic is fetching the web images a note shows (see [Privacy & network](#privacy--network)).


## Handwriting → text (optional, opt-in)

Handwriting is always saved as a lossless SVG. On top of that, Booxidian can **transcribe** it to text with one of four engines - off by default, and it only contacts anything once you enable it and provide your own key/endpoint. The plugin never ships a key.

- **Claude** or **OpenAI** - cloud vision models (your key).
- **Local** - an LM Studio / Ollama server on your own machine (OpenAI-compatible endpoint).
- **Apple Vision** - **entirely on-device** on macOS, no API key, nothing leaves your Mac.

Transcription runs in the background so it never stalls the import.

**What the model sees** depends on the page:

- **Notebook pages** - the handwriting alone, cropped to the ink first, so a short note gets the whole pixel budget instead of a mostly blank page.
- **Annotated documents and forms** - the printed page *with* your marks on it. The transcription then lists each entry next to the question or field it belongs to, and names the option a tick or cross selects (e.g. `- 2.4 How are requests handled?: ☒ by e-mail`). Without the printed context, ticks and short answers are meaningless fragments.

### Local models: speed, accuracy & reasoning

Local vision models vary a lot, and two knobs (under **Advanced**, collapsed by default) matter most:

- **Reasoning models (e.g. Qwen3) can time out.** They may *think* for minutes before answering - long enough to hit the per-page timeout. Booxidian suppresses this by default (**Advanced → Suppress thinking**, local only). For the model's *best* accuracy you can turn it off, but then raise **Advanced → Transcription timeout** to match. Most reliably, disable reasoning in the server itself - in LM Studio, load the model with thinking/reasoning off - since some models only partly honour the request-level flag.
- **Image detail is the biggest accuracy lever.** The page is vector, so a sharper render costs nothing but legibility. **Advanced → Image detail (max edge)** defaults to `2048`; raise it if a local model misreads messy handwriting. For cloud providers the opposite holds - they downscale past ~1568 px anyway, so a *smaller* value there simply saves tokens.

### Apple Vision & PDF2MACMD

> [!NOTE]
> **Optional - nice to have.** Booxidian works fully without this. It only adds a *free, on-device*
> transcription option on macOS. Skip it if the cloud or local engines already suit you.

Booxidian doesn't ship the on-device engine itself; it delegates to the companion **PDF2MACMD** plugin, which manages the signed native binary for you.

PDF2MACMD is **not** in the Community Plugins directory yet, so install it one of two ways:

- **Via [BRAT](https://github.com/TfTHacker/obsidian42-brat)** *(recommended)* - install the **BRAT** plugin from Community Plugins, then in BRAT → *Add Beta plugin* paste the repo:
  ```
  webline/pdf2macmd-obsidian
  ```
  BRAT installs it and keeps it updated.
- **Manually** - download the release assets from [`webline/pdf2macmd-obsidian`](https://github.com/webline/pdf2macmd-obsidian) into `<vault>/.obsidian/plugins/pdf2macmd/`.

Then:

1. Enable **PDF2MACMD** (macOS). It downloads its own signed binary - no separate installer.
2. In Booxidian's settings, under *Transcribe handwriting → Provider*, pick **Apple Vision**. The option only appears when PDF2MACMD (**0.2.0 or newer**) is detected, with a status line telling you whether the engine is ready.

On Windows/Linux the option simply doesn't show - the other three providers work as before.

_Trade-off: Apple Vision is fast, free and private, and excellent for clean handwriting and print; for messy handwriting a cloud vision model may still read ambiguous words better from context._


## Privacy & network

**Booxidian uploads nothing and phones no home.** Watching folders, parsing exports, writing notes and exporting ePubs all happen locally on your machine. There is no telemetry, no analytics, and no crash reporting.

The ePub export makes a request only when the note itself shows an image from the web (a PlantUML diagram rendered by its server, a linked picture): it downloads that image into the book, from the same address Obsidian already loads it from when you view the note. For PlantUML that address encodes the diagram's source - exactly as when the PlantUML plugin renders it. Turn off **Include web images** in the settings to keep the export fully offline.

Beyond that, the **only** thing that ever leaves your machine is optional handwriting transcription, and only when you enable it (off by default) and pick a **cloud** provider. Each request sends one rendered PNG image of the page, the model id you chose, and your own API key (as the authorization header) - nothing else. For a notebook page the image shows only your handwriting; for an **annotated document or form it shows the printed page as well**, because that is what the handwriting refers to - keep this in mind before sending confidential documents to a cloud provider, or use a local engine. One request is made per transcribed page; an idle plugin sends nothing.

| Provider | Where the image goes | Data sent |
| --- | --- | --- |
| **Apple Vision** | Nowhere - on-device (macOS) | Nothing leaves your Mac |
| **Local** | Your own server, default `http://localhost:1234/v1` | Stays on your machine / LAN, unless you point it at a remote endpoint |
| **Claude** | `https://api.anthropic.com/v1/messages` | Page image + model id + your Anthropic key |
| **OpenAI** | `https://api.openai.com/v1` (or your Azure / proxy override) | Page image + model id + your OpenAI key |

Your API keys are stored in the plugin's own settings (`data.json` in your vault) and are sent only to the provider you configured. **The plugin never ships a key of its own.** If you never enable transcription, or you use Apple Vision or a local server, no data ever leaves your machine - apart from the web images an exported note shows, as described above.

> [!NOTE]
> A static scan of the bundle counts ~12 potential network call sites - these are the request paths for the cloud providers above (Anthropic and OpenAI-compatible) and the web-image download of the ePub export, not calls that fire on their own. They only execute when you actively transcribe a page with a cloud engine, or export a note that shows web images.

**Access outside the vault (desktop only).** Obsidian's plugin check reports direct filesystem access, because folders outside the vault are only reachable through Node's `fs`. Booxidian uses it for the folders you enter in the settings, and nothing else: it reads exports from the watch folders, moves them to `imported/` there if you turn on archiving, and writes the extra ePub copy if you set a folder for it. On mobile this code is never loaded.


## The export format

Two firmware-dependent layouts, both handled:

- **V1** - blocks split by a dashed line; each carries `Time：`, `【Original Text】`, `【Annotations】`, `【Page Number】`. Chapter is the block's first line.
- **V2** - a header line with `<<Title>>Author`; each block starts with `<date> | Page No.: <n>`; chapter titles sit on their own blocks; the annotation follows `【Note】`.

The parser is pure and framework-free (`src/parser/`), so it can be unit-tested without Obsidian.


## Template placeholders

Used in the **Highlight template** setting:

| Placeholder | Meaning |
| --- | --- |
| `{{text}}` | the highlighted passage |
| `{{note}}` | your annotation (may be empty) |
| `{{page}}` | page number |
| `{{section}}` | chapter / section |
| `{{title}}` | book title |
| `{{authors}}` | author(s) |
| `{{date}}` | highlight timestamp |
| `{{#note}}…{{/note}}` | block shown only when a note exists |

**Additional frontmatter** (one setting, applied to every book note) takes book-level placeholders: `{{title}}`, `{{authors}}`, `{{count}}` (number of highlights) and `{{imported}}` (import date), e.g. `tags: [reading]`. With **Dataview fields** on (default), book notes also carry `pages` and `sections` as lists, so Dataview and Bases can query them.


## Development

```bash
npm install
npm run dev     # watch build → main.js
npm run build   # type-check + production bundle
npm test        # parser, OCR-input and importer tests (fake vault)
```

To try it in Obsidian, symlink or copy `main.js`, `manifest.json` and `styles.css`
into `<vault>/.obsidian/plugins/onyx-boox-sync/`, then enable it.


## Support

If Booxidian saves you the export dance, you can say thanks:

<a href="https://www.buymeacoffee.com/webline"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-%E2%98%95-yellow" alt="Buy me a coffee"></a>


## Credit

The Boox export format handling is a modernized, rewritten take on the parsing logic in
Akos Balasko's *Onyx Boox Annotation & Highlight Extractor* (MIT).


## License

**MIT** © Detlef Beyer - see [LICENSE](LICENSE).

The plugin bundles two permissively-licensed libraries for its PDF work: **pdf-lib** (MIT) reads
the document structure and annotations, and **pdf.js** (Apache-2.0) extracts the positioned text
under highlights (its worker is inlined into `main.js`). Both are attributed in [NOTICE](NOTICE).

---

<sub>Onyx and BOOX are trademarks of their respective owners. Booxidian is an independent, unofficial project and is not affiliated with or endorsed by Onyx International or Obsidian.md.</sub>
