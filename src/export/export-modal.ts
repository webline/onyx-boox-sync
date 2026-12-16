/*
 * Booxidian — the dialog before an ePub export: title, sections, options.
 * Copyright (c) 2026 Detlef Beyer. MIT License.
 */

import { App, Modal, Setting } from "obsidian";
import { t } from "../i18n";
import { OutlineHeading, listedHeadings } from "./outline";

export interface ExportChoice {
	title: string;
	toc: boolean;
	sectionPages: boolean;
	stackWideTables: boolean;
	/** Keys of the sections to leave out (see OutlineHeading.key). */
	excluded: string[];
}

interface Row {
	heading: OutlineHeading;
	box: HTMLInputElement;
	parent: Row | null;
	/** The user's own choice; a section below an unchecked one is out regardless. */
	wanted: boolean;
}

export class EpubExportModal extends Modal {
	private readonly choice: ExportChoice;
	private rows: Row[] = [];
	private submitted = false;
	private exportButton: HTMLButtonElement | null = null;
	private countEl: HTMLElement | null = null;
	private resolve: (choice: ExportChoice | null) => void = () => undefined;

	constructor(app: App, private readonly outline: OutlineHeading[], initial: ExportChoice) {
		super(app);
		this.choice = { ...initial, excluded: [...initial.excluded] };
	}

	/** Open the dialog; resolves to null when it is closed without exporting. */
	ask(): Promise<ExportChoice | null> {
		return new Promise((resolve) => {
			this.resolve = resolve;
			this.open();
		});
	}

	onOpen(): void {
		this.setTitle(t("epubDialog.heading"));
		this.modalEl.addClass("booxidian-epub-modal");
		const fallbackTitle = this.choice.title;

		new Setting(this.contentEl).setName(t("epubDialog.title")).setClass("booxidian-epub-title").addText((text) =>
			text.setValue(this.choice.title).onChange((v) => {
				this.choice.title = v.trim() || fallbackTitle;
			})
		);

		const listed = listedHeadings(this.outline);
		if (listed.length > 1) this.renderSections(listed);

		if (listed.length > 1) {
			this.addToggle("epubDialog.toc", "toc");
			this.addToggle("epubDialog.sectionPages", "sectionPages");
		}
		this.addToggle("set.epubTables", "stackWideTables");

		new Setting(this.contentEl)
			.addButton((b) => b.setButtonText(t("epubDialog.cancel")).onClick(() => this.close()))
			.addButton((b) => {
				this.exportButton = b.buttonEl;
				b.setButtonText(t("epubDialog.export")).setCta().onClick(() => this.submit());
			});
		this.refresh();
	}

	onClose(): void {
		this.contentEl.empty();
		this.resolve(this.submitted ? this.choice : null);
	}

	private addToggle(
		key: "epubDialog.toc" | "epubDialog.sectionPages" | "set.epubTables",
		field: "toc" | "sectionPages" | "stackWideTables"
	): void {
		new Setting(this.contentEl)
			.setName(t(`${key}.name`))
			.setDesc(t(`${key}.desc`))
			.addToggle((toggle) => toggle.setValue(this.choice[field]).onChange((v) => (this.choice[field] = v)));
	}

	private renderSections(listed: OutlineHeading[]): void {
		const head = new Setting(this.contentEl)
			.setName(t("epubDialog.sections.name"))
			.addButton((b) => b.setButtonText(t("epubDialog.all")).onClick(() => this.setAll(true)))
			.addButton((b) => b.setButtonText(t("epubDialog.none")).onClick(() => this.setAll(false)));
		this.countEl = head.descEl;

		const list = this.contentEl.createDiv({
			cls: "booxidian-epub-sections",
			attr: { role: "group", "aria-label": t("epubDialog.sections.name") },
		});
		const main = Math.min(...listed.map((h) => h.level));
		const excluded = new Set(this.choice.excluded);
		let parent: Row | null = null;
		for (const heading of listed) {
			const isMain = heading.level === main;
			const label = list.createEl("label", { cls: isMain ? "" : "is-sub" });
			const box = label.createEl("input", { type: "checkbox" });
			label.createSpan({ text: heading.text || "…" });
			const row: Row = { heading, box, parent: isMain ? null : parent, wanted: !excluded.has(heading.key) };
			box.addEventListener("change", () => {
				row.wanted = box.checked;
				this.refresh();
			});
			this.rows.push(row);
			if (isMain) parent = row;
		}
	}

	private setAll(wanted: boolean): void {
		for (const row of this.rows) row.wanted = wanted;
		this.refresh();
	}

	private refresh(): void {
		for (const row of this.rows) {
			row.box.disabled = !!row.parent && !row.parent.wanted;
			row.box.checked = row.wanted && !row.box.disabled;
		}
		const selected = this.rows.filter((r) => r.box.checked).length;
		this.countEl?.setText(t("epubDialog.sections.count", { selected, total: this.rows.length }));
		if (this.exportButton) this.exportButton.disabled = this.rows.length > 0 && selected === 0;
	}

	private submit(): void {
		this.choice.excluded = this.rows.filter((r) => !r.wanted).map((r) => r.heading.key);
		this.submitted = true;
		this.close();
	}
}
