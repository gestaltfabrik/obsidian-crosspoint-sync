import { App, Notice, PluginSettingTab, Setting } from "obsidian";
import type CrossPointPlugin from "./main";
import { DEFAULT_HIGHLIGHT_TEMPLATE, DEFAULT_NOTE_TEMPLATE } from "./render";
import { md5 } from "./md5";
import type { Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
	serverUrl: "",
	username: "",
	authKey: "",
	folder: "CrossPoint Clippings",
	groupByChapter: true,
	createOnlyIfClippings: true,
	filenameTemplate: "{{title}}",
	noteTemplate: DEFAULT_NOTE_TEMPLATE,
	highlightTemplate: DEFAULT_HIGHLIGHT_TEMPLATE,
	syncOnStartup: false,
	autoSyncIntervalMin: 0,
	includeTimestamps: false,
	includeBlockIds: false,
};

export class CrossPointSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: CrossPointPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.data.settings;
		const save = () => this.plugin.saveData_();

		new Setting(containerEl).setName("Connection").setHeading();

		new Setting(containerEl)
			.setName("Server URL")
			.setDesc("Your crosspoint-sync instance (hosted service or self-hosted). Sub-paths and ports are supported.")
			.addText((t) =>
				t.setPlaceholder("https://sync.crosspointreader.com").setValue(s.serverUrl).onChange(async (v) => {
					s.serverUrl = v.trim();
					await save();
				}),
			);

		new Setting(containerEl).setName("Username").addText((t) =>
			t.setValue(s.username).onChange(async (v) => {
				s.username = v.trim();
				await save();
			}),
		);

		new Setting(containerEl)
			.setName("Password")
			.setDesc("Only its MD5 hash (the auth key) is stored, never the password itself. Leave empty to keep the current key.")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setPlaceholder(s.authKey ? "•••••• (key stored)" : "").onChange(async (v) => {
					if (!v) return;
					s.authKey = md5(v);
					await save();
				});
			});

		new Setting(containerEl)
			.setName("Auth key (MD5)")
			.setDesc("Advanced: the 32-character hex MD5 of your password. An MD5 key is equivalent to a credential.")
			.addText((t) => {
				t.inputEl.type = "password";
				t.setValue(s.authKey).onChange(async (v) => {
					s.authKey = v.trim().toLowerCase();
					await save();
				});
			});

		new Setting(containerEl).setName("Test connection").addButton((b) =>
			b.setButtonText("Test").onClick(async () => {
				const r = await this.plugin.testConnection();
				new Notice(r);
			}),
		);

		new Setting(containerEl).setName("Notes").setHeading();

		new Setting(containerEl).setName("Folder").setDesc("Where book notes are created.").addText((t) =>
			t.setValue(s.folder).onChange(async (v) => {
				s.folder = v.trim();
				await save();
			}),
		);
		new Setting(containerEl).setName("Group by chapter").addToggle((t) =>
			t.setValue(s.groupByChapter).onChange(async (v) => {
				s.groupByChapter = v;
				await this.plugin.markAllDirty();
			}),
		);
		new Setting(containerEl).setName("Only create notes for books with highlights").addToggle((t) =>
			t.setValue(s.createOnlyIfClippings).onChange(async (v) => {
				s.createOnlyIfClippings = v;
				await save();
			}),
		);
		new Setting(containerEl)
			.setName("Add block ids")
			.setDesc("Adds a ^cp-… anchor to each highlight so you can link to it individually.")
			.addToggle((t) =>
				t.setValue(s.includeBlockIds).onChange(async (v) => {
					s.includeBlockIds = v;
					await this.plugin.markAllDirty();
				}),
			);
		new Setting(containerEl).setName("Include date and time").addToggle((t) =>
			t.setValue(s.includeTimestamps).onChange(async (v) => {
				s.includeTimestamps = v;
				await this.plugin.markAllDirty();
			}),
		);
		new Setting(containerEl)
			.setName("File name template")
			.setDesc("Variables: {{title}} {{author}} {{filename}} {{document}}")
			.addText((t) =>
				t.setValue(s.filenameTemplate).onChange(async (v) => {
					s.filenameTemplate = v || "{{title}}";
					await save();
				}),
			);
		new Setting(containerEl)
			.setName("Note template")
			.setDesc("Header of new notes. Variables: title, author, filename, document, coverUrl, lastSyncISO, clippingsCount. Use {{{clippings}}} where the managed zone goes.")
			.addTextArea((t) => {
				t.inputEl.rows = 10;
				t.setValue(s.noteTemplate).onChange(async (v) => {
					s.noteTemplate = v || DEFAULT_NOTE_TEMPLATE;
					await save();
				});
			});
		new Setting(containerEl)
			.setName("Highlight template")
			.setDesc("Variables: text, note, chapter, color, id, spine, page, createdDate, createdTime, blockId, createdISO, createdTimestamp, start_offset. Sections: {{#note}}…{{/note}}.")
			.addTextArea((t) => {
				t.inputEl.rows = 6;
				t.setValue(s.highlightTemplate).onChange(async (v) => {
					s.highlightTemplate = v || DEFAULT_HIGHLIGHT_TEMPLATE;
					await this.plugin.markAllDirty();
				});
			});

		new Setting(containerEl).setName("Synchronisation").setHeading();

		new Setting(containerEl).setName("Sync on startup").addToggle((t) =>
			t.setValue(s.syncOnStartup).onChange(async (v) => {
				s.syncOnStartup = v;
				await save();
			}),
		);
		new Setting(containerEl)
			.setName("Auto-sync interval (minutes)")
			.setDesc("Set to 0 to disable periodic sync.")
			.addText((t) =>
				t.setValue(String(s.autoSyncIntervalMin)).onChange(async (v) => {
					const n = Math.max(0, Math.floor(Number(v)));
					s.autoSyncIntervalMin = Number.isFinite(n) ? n : 0;
					await save();
					this.plugin.scheduleAutoSync();
				}),
			);
	}
}
